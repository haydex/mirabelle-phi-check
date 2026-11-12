/**
 * A NIfTI file's middle slice, drawn for the IEC Explorer's thumbnails.
 *
 * A .nii.gz can't be read from the middle, so the file is streamed, unzipped as
 * it arrives, and the download is stopped as soon as the middle slice is in:
 * about half of what opening the file costs. A very large file stops
 * earlier, at the last slice within MAX_BYTES_READ. Gzip is told by the
 * file's first bytes, not its name or details, so a server that unzips on the
 * way works too.
 *
 * The slice is shown the way radiologists read it, from the file's own
 * orientation: the patient's right on the left, anterior or superior up.
 *
 * Single-file NIfTI-1 and NIfTI-2 (magic "n+1" or "n+2"), in either byte
 * order, as the viewer's loader reads them.
 */
import { describeError } from "@/lib/describeError";

const NIFTI1_HEADER_BYTES = 348;
const NIFTI2_HEADER_BYTES = 540;
// The header is followed by 4 bytes saying whether extensions follow, so the
// image data starts at least this far past it.
const EXTENSION_FLAG_BYTES = 4;
// Unzipped bytes read at most: a 512 × 512 int16 CT of 480 slices reaches its
// middle within this, and a longer one stops before it.
const MAX_BYTES_READ = 128 * 1024 * 1024;
// Values outside these shares of the slice are clipped, so a few hot voxels
// don't leave the rest of the picture dark.
const LOW_SHARE = 0.005;
const HIGH_SHARE = 0.995;
const HISTOGRAM_BINS = 1024;

// NIfTI datatype codes the thumbnails can draw.
const VOXEL_TYPES = {
  2: { bytes: 1, read: (view, offset) => view.getUint8(offset) },
  4: {
    bytes: 2,
    read: (view, offset, little) => view.getInt16(offset, little),
  },
  8: {
    bytes: 4,
    read: (view, offset, little) => view.getInt32(offset, little),
  },
  16: {
    bytes: 4,
    read: (view, offset, little) => view.getFloat32(offset, little),
  },
  64: {
    bytes: 8,
    read: (view, offset, little) => view.getFloat64(offset, little),
  },
  256: { bytes: 1, read: (view, offset) => view.getInt8(offset) },
  512: {
    bytes: 2,
    read: (view, offset, little) => view.getUint16(offset, little),
  },
  768: {
    bytes: 4,
    read: (view, offset, little) => view.getUint32(offset, little),
  },
};

// The screen's right and down for each plane, in NIfTI's world (RAS+: +x the
// patient's right, +y anterior, +z superior). Axial and coronal put the
// patient's right on the left; sagittal puts anterior on the left.
const SCREEN_AXES = {
  sagittal: { right: [0, -1, 0], down: [0, 0, -1] },
  coronal: { right: [-1, 0, 0], down: [0, 0, -1] },
  axial: { right: [-1, 0, 0], down: [0, -1, 0] },
};
// The plane a slice lies in, by the world axis its stacking direction follows.
const PLANE_BY_NORMAL = ["sagittal", "coronal", "axial"];

/**
 * Why a thumbnail couldn't be drawn, in words safe to show a curator: they
 * describe the file's format or the request, never its content.
 */
export class NiftiThumbnailError extends Error {
  constructor(message) {
    super(message);
    this.name = "NiftiThumbnailError";
  }
}

/**
 * Draw the middle slice of the NIfTI file at `url` into `canvas`, fitted and
 * centred on black.
 *
 * @param {HTMLCanvasElement} canvas drawn at its width and height
 * @param {string} url
 * @returns {Promise<{picture: {pixels: Float32Array, width: number,
 *   height: number}, header: {magic: string, description: string,
 *   aux_file: string, intent_name: string, db_name: string,
 *   vox_offset: number}}>} the slice as drawn, and the header's free text as
 *   nifti-reader-js names it, for the PHI check's NIfTI rules; rejects if the
 *   file can't be read, with a NiftiThumbnailError when the reason is known
 */
export async function drawNiftiMiddleSlice(canvas, url) {
  const reader = (await openUnzippedStream(url)).getReader();
  try {
    const cursor = streamCursor(reader);
    const header = await readHeader(cursor);
    const sliceBytes = header.columns * header.rows * header.voxel.bytes;
    const slice = sliceToRead(header, sliceBytes);
    await cursor.skip(
      header.voxOffset - header.headerBytes + slice * sliceBytes,
    );
    const values = decodeSlice(await cursor.read(sliceBytes), header);
    const layout = screenLayout(header.axes);
    const picture = orientSlice(values, header, layout);
    const spacing = layout.transposed
      ? [header.spacing[1], header.spacing[0]]
      : header.spacing;
    paintPicture(canvas, picture, spacing);
    return { picture, header: header.text };
  } finally {
    // Stops the download: the rest of the file isn't needed.
    reader.cancel().catch((error) => {
      console.warn(
        "[niftiThumbnail] couldn't stop the download:",
        describeError(error),
      );
    });
  }
}

// The preview reads the whole file, so it stops well past any real scan.
const MAX_PREVIEW_BYTES = 4 * 1024 * 1024 * 1024;

/**
 * Read a NIfTI file from start to end, keeping about `maxSlices` of its
 * slices, evenly spaced, for the Explorer's 3D preview. The file is streamed
 * and unzipped as it arrives, and the slices not kept are let go, so memory
 * stays small however large the file is.
 *
 * `onGrid` is called once the header is read, with the grid as the file
 * stores it: `{ columns, rows, kept, slices, spacing, axes }`, where `axes`
 * is the world direction of each voxel axis (RAS+) and `spacing` the size of
 * a kept voxel in millimetres. `onSlice` is called for each kept slice with
 * `{ index, sliceNumber, values, paint }`: `values` are the slice's voxels
 * in file order, and `paint(canvas)` draws it as a thumbnail is drawn.
 *
 * @param {string} url
 * @param {object} options
 * @param {number} options.maxSlices
 * @param {AbortSignal} [options.signal] stops the download
 * @param {(grid: object) => void} options.onGrid
 * @param {(slice: object) => void} options.onSlice
 * @returns {Promise<void>} resolves when the last kept slice has been given
 */
export async function streamNiftiSlices(
  url,
  { maxSlices, signal, onGrid, onSlice },
) {
  const reader = (await openUnzippedStream(url, signal)).getReader();
  try {
    const cursor = streamCursor(reader);
    const header = await readHeader(cursor);
    const sliceBytes = header.columns * header.rows * header.voxel.bytes;
    const affordable = Math.floor(MAX_PREVIEW_BYTES / sliceBytes);
    const slices = Math.min(header.slices, affordable);
    if (slices < 1) {
      throw new NiftiThumbnailError("A slice is too large for a preview");
    }
    const every = Math.max(1, Math.ceil(slices / maxSlices));
    const kept = Math.ceil(slices / every);
    const [spacingI, spacingJ, spacingK] = header.spacing;
    onGrid({
      columns: header.columns,
      rows: header.rows,
      kept,
      slices: header.slices,
      spacing: [spacingI, spacingJ, spacingK * every],
      axes: header.axes,
    });

    const layout = screenLayout(header.axes);
    const pictureSpacing = layout.transposed
      ? [spacingJ, spacingI]
      : [spacingI, spacingJ];
    await cursor.skip(header.voxOffset - header.headerBytes);
    for (let slice = 0; slice < slices; slice += 1) {
      if (slice % every !== 0) {
        await cursor.skip(sliceBytes);
        continue;
      }
      const values = decodeSlice(await cursor.read(sliceBytes), header);
      onSlice({
        index: slice / every,
        sliceNumber: slice + 1,
        values,
        paint: (canvas) =>
          paintPicture(
            canvas,
            orientSlice(values, header, layout),
            pictureSpacing,
          ),
      });
    }
  } finally {
    // Stops the download if it was left early (an error, or the curator
    // moving on).
    reader.cancel().catch((error) => {
      console.warn(
        "[niftiThumbnail] couldn't stop the download:",
        describeError(error),
      );
    });
  }
}

// ————— Reading —————

async function openUnzippedStream(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new NiftiThumbnailError(`HTTP ${response.status}`);
  if (!response.body) {
    throw new NiftiThumbnailError("The response has no body");
  }
  const raw = response.body.getReader();
  const first = await readFirstBytes(raw, 2);
  const isGzip = first[0] === 0x1f && first[1] === 0x8b;
  // The first bytes were taken to look at; put them back in front.
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(first);
    },
    async pull(controller) {
      const { done, value } = await raw.read();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    cancel(reason) {
      return raw.cancel(reason);
    },
  });
  return isGzip ? body.pipeThrough(new DecompressionStream("gzip")) : body;
}

// At least `count` bytes from the start of the stream (fewer if it ends).
async function readFirstBytes(raw, count) {
  const chunks = [];
  let length = 0;
  while (length < count) {
    const { done, value } = await raw.read();
    if (done) break;
    chunks.push(value);
    length += value.length;
  }
  if (length === 0) throw new NiftiThumbnailError("The file is empty");
  if (chunks.length === 1) return chunks[0];
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

// Reads a byte stream in order: exact counts, or skipping without keeping.
function streamCursor(reader) {
  let chunk = new Uint8Array(0);
  let offset = 0;

  async function nextChunk() {
    const { done, value } = await reader.read();
    if (done) {
      throw new NiftiThumbnailError("The file ended before its middle slice");
    }
    chunk = value;
    offset = 0;
  }

  return {
    async skip(count) {
      let remaining = count;
      while (remaining > 0) {
        if (offset >= chunk.length) await nextChunk();
        const step = Math.min(remaining, chunk.length - offset);
        offset += step;
        remaining -= step;
      }
    },
    async read(count) {
      const bytes = new Uint8Array(count);
      let filled = 0;
      while (filled < count) {
        if (offset >= chunk.length) await nextChunk();
        const step = Math.min(count - filled, chunk.length - offset);
        bytes.set(chunk.subarray(offset, offset + step), filled);
        offset += step;
        filled += step;
      }
      return bytes;
    },
  };
}

// NIfTI-1 or NIfTI-2, told by the header size its first four bytes give, in
// whichever byte order makes sense of them.
async function readHeader(cursor) {
  const start = await cursor.read(NIFTI1_HEADER_BYTES);
  const view = new DataView(start.buffer);
  const byteOrderFor = (size) =>
    [true, false].find((little) => view.getInt32(0, little) === size);
  const nifti1Order = byteOrderFor(NIFTI1_HEADER_BYTES);
  if (nifti1Order !== undefined) return readNifti1Header(start, nifti1Order);
  const nifti2Order = byteOrderFor(NIFTI2_HEADER_BYTES);
  if (nifti2Order === undefined) {
    throw new NiftiThumbnailError("Not a NIfTI file");
  }
  const bytes = new Uint8Array(NIFTI2_HEADER_BYTES);
  bytes.set(start);
  bytes.set(
    await cursor.read(NIFTI2_HEADER_BYTES - NIFTI1_HEADER_BYTES),
    NIFTI1_HEADER_BYTES,
  );
  return readNifti2Header(bytes, nifti2Order);
}

function readNifti1Header(bytes, little) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  requireSingleFile(bytes.subarray(344, 347), "n+1");
  const int16 = (at) => view.getInt16(at, little);
  const float32 = (at) => view.getFloat32(at, little);
  return describeGrid({
    little,
    headerBytes: NIFTI1_HEADER_BYTES,
    text: {
      magic: "n+1",
      db_name: textField(bytes, 4, 18),
      description: textField(bytes, 148, 80),
      aux_file: textField(bytes, 228, 24),
      intent_name: textField(bytes, 328, 16),
    },
    dims: [0, 1, 2, 3].map((index) => int16(40 + 2 * index)),
    datatype: int16(70),
    spacing: [1, 2, 3].map((index) => float32(76 + 4 * index)),
    voxOffset: float32(108),
    orientation: {
      sformCode: int16(254),
      qformCode: int16(252),
      srow: [280, 296, 312].map((at) =>
        [0, 1, 2].map((column) => float32(at + 4 * column)),
      ),
      quaternion: [256, 260, 264].map(float32),
      qfac: float32(76),
    },
  });
}

function readNifti2Header(bytes, little) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  requireSingleFile(bytes.subarray(4, 7), "n+2");
  const int64 = (at) => Number(view.getBigInt64(at, little));
  const float64 = (at) => view.getFloat64(at, little);
  return describeGrid({
    little,
    headerBytes: NIFTI2_HEADER_BYTES,
    text: {
      magic: "n+2",
      db_name: "",
      description: textField(bytes, 240, 80),
      aux_file: textField(bytes, 320, 24),
      intent_name: textField(bytes, 508, 16),
    },
    dims: [0, 1, 2, 3].map((index) => int64(16 + 8 * index)),
    datatype: view.getInt16(12, little),
    spacing: [1, 2, 3].map((index) => float64(104 + 8 * index)),
    voxOffset: int64(168),
    orientation: {
      sformCode: view.getInt32(348, little),
      qformCode: view.getInt32(344, little),
      srow: [400, 432, 464].map((at) =>
        [0, 1, 2].map((column) => float64(at + 8 * column)),
      ),
      quaternion: [352, 360, 368].map(float64),
      qfac: float64(104),
    },
  });
}

// A fixed-width text field, up to its first NUL.
function textField(bytes, at, length) {
  const field = bytes.subarray(at, at + length);
  const end = field.indexOf(0);
  return String.fromCharCode(
    ...(end < 0 ? field : field.subarray(0, end)),
  ).trim();
}

// A header-only pair (.hdr with .img) has its pixels in another file.
function requireSingleFile(magicBytes, expected) {
  const magic = String.fromCharCode(...magicBytes).replace(/[^ -~]/g, "?");
  if (magic !== expected) {
    throw new NiftiThumbnailError(`Unsupported NIfTI layout "${magic}"`);
  }
}

function describeGrid({
  little,
  headerBytes,
  text,
  dims: [dimensions, ...sizes],
  datatype,
  spacing,
  voxOffset,
  orientation,
}) {
  const voxel = VOXEL_TYPES[datatype];
  if (!voxel) {
    throw new NiftiThumbnailError(`Unsupported NIfTI data type ${datatype}`);
  }
  const [columns, rows, slices] = sizes.map((size, index) =>
    index < dimensions ? Math.max(1, size) : 1,
  );
  return {
    little,
    headerBytes,
    columns,
    rows,
    slices,
    voxel,
    spacing: spacing.map((value) => Math.abs(value) || 1),
    voxOffset: Math.max(
      headerBytes + EXTENSION_FLAG_BYTES,
      Math.floor(voxOffset),
    ),
    axes: voxelAxes(orientation),
    text: { ...text, vox_offset: voxOffset },
  };
}

// The world direction each voxel axis (i, j, k) runs in: the sform if set,
// else the qform, else the plain grid the standard falls back to.
function voxelAxes({ sformCode, qformCode, srow, quaternion, qfac }) {
  if (sformCode > 0) {
    return [0, 1, 2].map((axis) => srow.map((row) => row[axis]));
  }
  if (qformCode > 0) return quaternionAxes(quaternion, qfac);
  return [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
}

function quaternionAxes([b, c, d], qfac) {
  const a = Math.sqrt(Math.max(0, 1 - b * b - c * c - d * d));
  // pixdim[0] is -1 when the slices run the other way.
  const kSign = qfac < 0 ? -1 : 1;
  const rotation = [
    [a * a + b * b - c * c - d * d, 2 * (b * c - a * d), 2 * (b * d + a * c)],
    [2 * (b * c + a * d), a * a + c * c - b * b - d * d, 2 * (c * d - a * b)],
    [2 * (b * d - a * c), 2 * (c * d + a * b), a * a + d * d - b * b - c * c],
  ];
  return [0, 1, 2].map((axis) =>
    rotation.map((row) => row[axis] * (axis === 2 ? kSign : 1)),
  );
}

// The middle slice, or the last one within MAX_BYTES_READ of the start.
function sliceToRead({ slices, voxOffset }, sliceBytes) {
  if (sliceBytes > MAX_BYTES_READ) {
    throw new NiftiThumbnailError("A slice is too large for a thumbnail");
  }
  const middle = Math.floor(slices / 2);
  const lastAffordable =
    Math.floor((MAX_BYTES_READ - voxOffset) / sliceBytes) - 1;
  return Math.max(0, Math.min(middle, lastAffordable));
}

function decodeSlice(bytes, { columns, rows, voxel, little }) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const values = new Float32Array(columns * rows);
  for (let index = 0; index < values.length; index += 1) {
    values[index] = voxel.read(view, index * voxel.bytes, little);
  }
  return values;
}

// ————— Orienting —————

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function strongestAxis(vector) {
  const sizes = vector.map(Math.abs);
  return sizes.indexOf(Math.max(...sizes));
}

// Which voxel axis runs across the screen, and which ways both run.
function screenLayout([iAxis, jAxis, kAxis]) {
  const { right, down } = SCREEN_AXES[PLANE_BY_NORMAL[strongestAxis(kAxis)]];
  const iAcross = Math.abs(dot(iAxis, right)) >= Math.abs(dot(jAxis, right));
  const across = iAcross ? iAxis : jAxis;
  const upDown = iAcross ? jAxis : iAxis;
  return {
    transposed: !iAcross,
    flipX: dot(across, right) < 0,
    flipY: dot(upDown, down) < 0,
  };
}

// The slice's values in screen order, rows top to bottom.
function orientSlice(values, { columns, rows }, { transposed, flipX, flipY }) {
  const width = transposed ? rows : columns;
  const height = transposed ? columns : rows;
  const pixels = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const along = flipY ? height - 1 - y : y;
    for (let x = 0; x < width; x += 1) {
      const across = flipX ? width - 1 - x : x;
      const i = transposed ? along : across;
      const j = transposed ? across : along;
      pixels[y * width + x] = values[j * columns + i];
    }
  }
  return { pixels, width, height };
}

// ————— Drawing —————

// The values shown from black to white: the slice's own spread, clipped.
function displayRange(pixels) {
  let min = Infinity;
  let max = -Infinity;
  for (const value of pixels) {
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  if (!(max > min)) return { low: min, high: min + 1 };
  const bins = new Uint32Array(HISTOGRAM_BINS);
  const perBin = (HISTOGRAM_BINS - 1) / (max - min);
  let count = 0;
  for (const value of pixels) {
    if (!Number.isFinite(value)) continue;
    bins[Math.round((value - min) * perBin)] += 1;
    count += 1;
  }
  const valueAtShare = (share) => {
    let seen = 0;
    for (let bin = 0; bin < bins.length; bin += 1) {
      seen += bins[bin];
      if (seen >= share * count) return min + bin / perBin;
    }
    return max;
  };
  const low = valueAtShare(LOW_SHARE);
  const high = valueAtShare(HIGH_SHARE);
  return high > low ? { low, high } : { low: min, high: max };
}

function grayImage({ pixels, width, height }) {
  const { low, high } = displayRange(pixels);
  const image = new ImageData(width, height);
  for (let index = 0; index < pixels.length; index += 1) {
    const value = pixels[index];
    const share = Number.isFinite(value) ? (value - low) / (high - low) : 0;
    const level = Math.round(Math.min(1, Math.max(0, share)) * 255);
    image.data.fill(level, index * 4, index * 4 + 3);
    image.data[index * 4 + 3] = 255;
  }
  return image;
}

// Fits the picture to the canvas by its size in millimetres, centred on
// black.
function paintPicture(canvas, picture, [spacingX, spacingY]) {
  const source = document.createElement("canvas");
  source.width = picture.width;
  source.height = picture.height;
  source.getContext("2d").putImageData(grayImage(picture), 0, 0);

  const widthMm = picture.width * spacingX;
  const heightMm = picture.height * spacingY;
  const scale = Math.min(canvas.width / widthMm, canvas.height / heightMm);
  const drawWidth = widthMm * scale;
  const drawHeight = heightMm * scale;
  const left = (canvas.width - drawWidth) / 2;
  const top = (canvas.height - drawHeight) / 2;

  const context = canvas.getContext("2d");
  context.fillStyle = "#000";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(source, left, top, drawWidth, drawHeight);
}
