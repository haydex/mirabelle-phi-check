/**
 * Reads the video track of an MP4 file: how the decoder is to be set up,
 * and where each compressed picture ("sample") lies, in the order they are
 * decoded and the order they are shown.
 *
 * An MP4 file is boxes inside boxes, each a length, a four-letter name and
 * its contents. The track's tables say how big each sample is, which chunk
 * of the file it is in, when it is shown and which ones decoding can start
 * at. Only a file that lists its samples in those tables is read: one that
 * spreads them over "moof" boxes, as a stream sent live does, is not.
 */

import { h264ColoursSaid } from "./h264Colours";
import { h264SetIsInterlaced } from "./h264Order";
import { withFieldsJoined } from "./mp4Fields";

const SAMPLE_ENTRY_HEADER = 8;
// A video sample entry's own fields, before the boxes inside it.
const VISUAL_ENTRY_FIELDS = 78;
// The numbers a colour box names colours by, as the decoder names them.
const PRIMARIES = {
  1: "bt709",
  5: "bt470bg",
  6: "smpte170m",
  9: "bt2020",
  12: "smpte432",
};
const TRANSFERS = {
  1: "bt709",
  6: "smpte170m",
  8: "linear",
  13: "iec61966-2-1",
  16: "pq",
  18: "hlg",
};
const MATRICES = {
  0: "rgb",
  1: "bt709",
  5: "bt470bg",
  6: "smpte170m",
  9: "bt2020-ncl",
};
// The boxes that say how the decoder is set up, by the kind of video.
const CONFIG_BOX = { h264: "avcC", hevc: "hvcC" };
const ENTRY_NAMES = {
  h264: ["avc1", "avc3"],
  hevc: ["hvc1", "hev1"],
};

const nameAt = (view, at) =>
  String.fromCharCode(
    view.getUint8(at),
    view.getUint8(at + 1),
    view.getUint8(at + 2),
    view.getUint8(at + 3),
  );

// The boxes between two places: each one's name and where its contents
// start and end. A box cut short, or bytes past the last box, end the list.
function boxesBetween(view, from, to) {
  const boxes = [];
  let at = from;
  while (at + 8 <= to) {
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1 && at + 16 <= to) {
      size = Number(view.getBigUint64(at + 8));
      header = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < header || at + size > to) break;
    boxes.push({
      name: nameAt(view, at + 4),
      start: at + header,
      end: at + size,
    });
    at += size;
  }
  return boxes;
}

const boxesIn = (view, box) => boxesBetween(view, box.start, box.end);
const named = (boxes, name) => boxes.find((box) => box.name === name);

// The box at the end of a path of names, each inside the one before.
function boxAlong(view, box, path) {
  let found = box;
  for (const name of path) {
    found = found && named(boxesIn(view, found), name);
  }
  return found ?? null;
}

// A track is the video's if its handler says "vide".
function isVideoTrack(view, track) {
  const handler = boxAlong(view, track, ["mdia", "hdlr"]);
  return Boolean(handler) && nameAt(view, handler.start + 8) === "vide";
}

// A table's rows as lists of numbers: `width` unsigned 32-bit numbers a
// row, after the table's version and its count of rows.
function tableRows(view, table, width) {
  const count = view.getUint32(table.start + 4);
  const rows = [];
  for (let row = 0; row < count; row += 1) {
    const at = table.start + 8 + row * width * 4;
    if (at + width * 4 > table.end) break;
    rows.push(
      Array.from({ length: width }, (_, field) =>
        view.getUint32(at + field * 4),
      ),
    );
  }
  return rows;
}

// Each sample's size: one size for all, or a size each.
function sampleSizes(view, table) {
  const sizeOfAll = view.getUint32(table.start + 4);
  const count = view.getUint32(table.start + 8);
  return Array.from({ length: count }, (_, sample) =>
    sizeOfAll === 0 ? view.getUint32(table.start + 12 + sample * 4) : sizeOfAll,
  );
}

// Where each chunk of samples starts in the file: 32-bit places ("stco")
// or 64-bit ones ("co64").
function chunkStarts(view, tables) {
  const narrow = named(tables, "stco");
  if (narrow) return tableRows(view, narrow, 1).map(([start]) => start);
  const wide = named(tables, "co64");
  if (!wide) return null;
  const count = view.getUint32(wide.start + 4);
  return Array.from({ length: count }, (_, chunk) =>
    Number(view.getBigUint64(wide.start + 8 + chunk * 8)),
  );
}

// How many samples a chunk holds: `runs` says it for the first chunk of
// each run of chunks alike (counted from 1).
function samplesInChunk(runs, chunkNumber) {
  let count = 0;
  for (const [firstChunk, samples] of runs) {
    if (firstChunk > chunkNumber) break;
    count = samples;
  }
  return count;
}

// Where each sample starts: the samples of a chunk lie one after another
// from the chunk's start.
function sampleStarts(sizes, starts, runs) {
  const offsets = [];
  starts.forEach((chunkStart, chunk) => {
    let at = chunkStart;
    const inChunk = samplesInChunk(runs, chunk + 1);
    for (let i = 0; i < inChunk && offsets.length < sizes.length; i += 1) {
      offsets.push(at);
      at += sizes[offsets.length - 1];
    }
  });
  return offsets;
}

// A table of runs ("this many samples, each with this number") spread out
// to a number a sample.
function spreadRuns(rows, count, asSigned = false) {
  const each = [];
  for (const [samples, number] of rows) {
    const value = asSigned ? number | 0 : number;
    for (let i = 0; i < samples && each.length < count; i += 1)
      each.push(value);
  }
  while (each.length < count) each.push(each[each.length - 1] ?? 0);
  return each;
}

// Each sample's place in the order they are shown: a sample is decoded at
// the sum of the times before it, and shown that much later than its own
// row of the second table says.
function shownOrder(view, tables, count) {
  const durations = spreadRuns(
    tableRows(view, named(tables, "stts"), 2),
    count,
  );
  const laterBy = named(tables, "ctts");
  const delays = laterBy
    ? spreadRuns(tableRows(view, laterBy, 2), count, true)
    : new Array(count).fill(0);
  let decodedAt = 0;
  const shownTimes = durations.map((duration, sample) => {
    const shown = decodedAt + delays[sample];
    decodedAt += duration;
    return shown;
  });
  const byShown = shownTimes
    .map((_, sample) => sample)
    .sort((a, b) => shownTimes[a] - shownTimes[b] || a - b);
  const shownAt = new Array(count);
  byShown.forEach((sample, place) => {
    shownAt[sample] = place;
  });
  return shownAt;
}

// The samples decoding can start at (counted from 1 in the file). A track
// without the table can start at any.
function keySamples(view, tables, count) {
  const table = named(tables, "stss");
  if (!table) return new Set(Array.from({ length: count }, (_, i) => i));
  return new Set(tableRows(view, table, 1).map(([number]) => number - 1));
}

const hex = (byte) => byte.toString(16).padStart(2, "0");

function reversedBits(number) {
  let reversed = 0;
  for (let bit = 0; bit < 32; bit += 1) {
    reversed = (reversed << 1) | ((number >>> bit) & 1);
  }
  return reversed >>> 0;
}

// The decoder's name for an H.264 stream: its profile, what it holds
// itself to, and its level, as the set-up record's second to fourth bytes.
const h264Codec = (record) =>
  `avc1.${hex(record[1])}${hex(record[2])}${hex(record[3])}`;

// The same for HEVC, spelt as ISO/IEC 14496-15 spells it: the profile, the
// profiles it is compatible with (bits reversed), the tier and level, and
// the constraint bytes up to the last that isn't zero.
function hevcCodec(record, entryName) {
  const space = ["", "A", "B", "C"][record[1] >> 6];
  const tier = (record[1] >> 5) & 1 ? "H" : "L";
  const profile = record[1] & 0x1f;
  const compatible = new DataView(
    record.buffer,
    record.byteOffset + 2,
    4,
  ).getUint32(0);
  const constraints = [...record.subarray(6, 12)];
  while (constraints.length > 0 && constraints[constraints.length - 1] === 0) {
    constraints.pop();
  }
  return [
    entryName,
    `${space}${profile}`,
    reversedBits(compatible).toString(16),
    `${tier}${record[12]}`,
    ...constraints.map((byte) => byte.toString(16)),
  ].join(".");
}

// What the file's colour box names the colours as, in the decoder's words.
// Null without the box, or where it names one the decoder has no word for.
function coloursNamedBy(view, box) {
  if (!box || box.end - box.start < 10) return null;
  const way = nameAt(view, box.start);
  if (way !== "nclx" && way !== "nclc") return null;
  const saysRange = way === "nclx" && box.end - box.start > 10;
  const colours = {
    primaries: PRIMARIES[view.getUint16(box.start + 4)],
    transfer: TRANSFERS[view.getUint16(box.start + 6)],
    matrix: MATRICES[view.getUint16(box.start + 8)],
    fullRange: saysRange && view.getUint8(box.start + 10) >> 7 === 1,
  };
  const hasWords = colours.primaries && colours.transfer && colours.matrix;
  return hasWords ? colours : null;
}

// The first sequence parameter set in an H.264 set-up record: after six
// bytes, a two-byte length and the set.
function firstSequenceSet(record) {
  const count = record[5] & 0x1f;
  if (count === 0 || record.length < 9) return null;
  const length = (record[6] << 8) | record[7];
  return record.subarray(8, 8 + length);
}

// What an H.264 track says of its colours: the stream itself, and for one
// that names none, the file's colour box.
function h264Colours(view, record, colourBox) {
  const set = firstSequenceSet(record);
  const said = set ? h264ColoursSaid(set) : null;
  if (!said || said.described) return said;
  const fromFile = coloursNamedBy(view, colourBox);
  return fromFile ? { ...said, named: fromFile } : said;
}

// How the decoder is set up, from the track's sample entry: the entry for
// this kind of video, and the set-up record in the box inside it. With what
// the track says of its colours (see videoStream.js).
function sampleEntry(view, bytes, tables, kind) {
  const described = named(tables, "stsd");
  if (!described) return null;
  const [entry] = boxesBetween(view, described.start + 8, described.end);
  if (!entry || !ENTRY_NAMES[kind].includes(entry.name)) return null;
  const fieldsStart = entry.start + SAMPLE_ENTRY_HEADER;
  const inside = boxesBetween(
    view,
    entry.start + VISUAL_ENTRY_FIELDS,
    entry.end,
  );
  const box = named(inside, CONFIG_BOX[kind]);
  if (!box || box.end - box.start < 13) return null;
  const record = bytes.subarray(box.start, box.end);
  const isH264 = kind === "h264";
  const set = isH264 ? firstSequenceSet(record) : null;
  return {
    config: {
      codec: isH264 ? h264Codec(record) : hevcCodec(record, entry.name),
      description: record,
      codedWidth: view.getUint16(fieldsStart + 16),
      codedHeight: view.getUint16(fieldsStart + 18),
    },
    colours: isH264 ? h264Colours(view, record, named(inside, "colr")) : null,
    isInterlaced: set !== null && h264SetIsInterlaced(set),
  };
}

// An interlaced video's samples with each frame's two fields as one sample
// (see mp4Fields.js). Null, with a warning, for samples that can't be read
// as far as that needs: which of them make one frame isn't known then.
function withWholeFrames(samples, bytes, record) {
  try {
    return withFieldsJoined(samples, bytes, record);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    console.warn("[engine] a video's fields weren't read:", error.message);
    return null;
  }
}

/**
 * @param {Uint8Array} bytes The whole file.
 * @param {"h264" | "hevc"} kind What its pictures are compressed as.
 * @returns {import("./videoStream").VideoStream | null} Null for a file
 *   whose video track isn't laid out as read here.
 */
export function readMp4Track(bytes, kind) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const movie = named(boxesBetween(view, 0, bytes.byteLength), "moov");
  if (!movie) return null;
  const inMovie = boxesIn(view, movie);
  // "mvex" says more samples follow in "moof" boxes: the tables would give
  // the first of the video only, as if that were all of it.
  if (named(inMovie, "mvex")) return null;
  const track = inMovie
    .filter((box) => box.name === "trak")
    .find((box) => isVideoTrack(view, box));
  const tableBox = track && boxAlong(view, track, ["mdia", "minf", "stbl"]);
  if (!tableBox) return null;
  const tables = boxesIn(view, tableBox);

  const entry = sampleEntry(view, bytes, tables, kind);
  const sizeTable = named(tables, "stsz");
  const runTable = named(tables, "stsc");
  const starts = chunkStarts(view, tables);
  const hasTables =
    entry && sizeTable && runTable && starts && named(tables, "stts");
  if (!hasTables) return null;

  const sizes = sampleSizes(view, sizeTable);
  const offsets = sampleStarts(sizes, starts, tableRows(view, runTable, 3));
  // Samples the tables don't place, or place past the file's end, mean a
  // file cut short or one this doesn't read.
  const isWhole =
    offsets.length === sizes.length &&
    offsets.every((offset, i) => offset + sizes[i] <= bytes.byteLength);
  if (!isWhole) return null;

  const shownAt = shownOrder(view, tables, sizes.length);
  const keys = keySamples(view, tables, sizes.length);
  const stored = sizes.map((size, sample) => ({
    offset: offsets[sample],
    size,
    isKey: keys.has(sample),
    isRestartPoint: keys.has(sample),
    shownAt: shownAt[sample],
  }));
  const samples = entry.isInterlaced
    ? withWholeFrames(stored, bytes, entry.config.description)
    : stored;
  if (!samples) return null;
  return {
    config: entry.config,
    colours: entry.colours,
    isInterlaced: entry.isInterlaced,
    samples,
  };
}
