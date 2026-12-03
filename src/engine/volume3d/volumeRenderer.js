/**
 * The native 3D pane's drawing side: a WebGL 2 context of its own that holds
 * the volume as one texture and draws it with the ray march shaders
 * (rayMarchShader.js). It knows nothing of cameras or presets. It is handed
 * numbers and draws them.
 *
 * It draws straight into the canvas the curator sees, every pixel of it,
 * whether the view moves or not. A view left still can be refined: many
 * frames, each with its rays started a little differently, are averaged into
 * a picture with neither the grain nor the jagged edges of a single one.
 */
import {
  NativeRendererError,
  linkProgram,
  newTexture,
  uniformsOf,
} from "../gl/glHelpers";
import { FRAGMENT_SHADER, VERTEX_SHADER } from "./rayMarchShader";
import { createShapePass } from "./shapePass";
import { TABLE_SIZE } from "./transferTables";

export { NativeRendererError };

const CONTEXT_OPTIONS = Object.freeze({
  alpha: false,
  antialias: false,
  depth: false,
  stencil: false,
  powerPreference: "high-performance",
});

// Stands for "no slice here yet". It is far below any value a curve shows, so
// slices still to arrive are clear instead of a block of water.
export const NOT_LOADED = -32768;
// The same number as a half float's bits, to fill a new texture quickly.
const NOT_LOADED_HALF_FLOAT = 0xf800;
// Half floats end here: a larger value would be stored as infinity.
export const HALF_FLOAT_LIMIT = 65504;
// Slices filled per upload when a new texture is cleared.
const FILL_SLICES = 8;
// The previous mask's box and the selection's.
const MASK_BOX_COUNT = 2;
// A single frame: rays start where the pixel's own grain says, mid-pixel.
const PLAIN_SAMPLE = Object.freeze({ phase: 0, shift: [0, 0] });
// Spreads the refining frames' starting depths evenly, whatever their count.
const GOLDEN_STEP = 0.6180339887498949;

// The `index`th number of the sequence that fills 0 to 1 evenly in `base`.
function evenlySpread(index, base) {
  let share = 0;
  let digit = 1 / base;
  for (let rest = index; rest > 0; rest = Math.floor(rest / base)) {
    share += (rest % base) * digit;
    digit /= base;
  }
  return share;
}

const UNITS = Object.freeze({
  volume: 0,
  occupied: 1,
  colours: 2,
  opacities: 3,
  shapeColours: 4,
  shapeDepths: 5,
  // For making and sizing textures, so the ones above stay where they are.
  scratch: 6,
});

/**
 * Start drawing into `canvas`.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} [options]
 * @param {() => void} [options.onRestored] Called after the browser took the
 *   context away and gave it back: everything has to be sent again.
 * @throws {NativeRendererError} when the browser can't give a WebGL 2 context.
 */
export function createVolumeRenderer(canvas, { onRestored } = {}) {
  const gl = canvas.getContext("webgl2", CONTEXT_OPTIONS);
  if (!gl) {
    throw new NativeRendererError(
      "This browser can't give the 3D pane a WebGL 2 context",
    );
  }

  let program = null;
  let set = null;
  let triangle = null;
  let shapes = null;
  let volume = null;
  let occupied = null;
  let colours = null;
  let opacities = null;
  // The refined picture as it builds up, and a picture drawn out of sight to
  // be read back. Each is { texture, framebuffer, width, height } once used.
  let refined = null;
  let offscreen = null;
  let canRefine = false;
  // Stands in for the shapes' picture while there are no shapes: a program's
  // texture inputs all need something bound, used or not.
  let blank = null;
  let lost = false;
  let disposed = false;
  const onePixel = new Uint8Array(4);
  let pictureBytes = new Uint8Array(0);

  function build() {
    program = linkProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
    set = uniformsOf(gl, program);
    triangle = gl.createVertexArray();
    shapes = createShapePass(gl);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
    // Averaging frames needs a picture that holds fractions, and drawing
    // into one of those is an extra not every graphics card has.
    canRefine = Boolean(
      gl.getExtension("EXT_color_buffer_float") ||
      gl.getExtension("EXT_color_buffer_half_float"),
    );

    gl.activeTexture(gl.TEXTURE0 + UNITS.colours);
    colours = newTexture(gl, gl.TEXTURE_2D, gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, TABLE_SIZE, 1);

    gl.activeTexture(gl.TEXTURE0 + UNITS.opacities);
    opacities = newTexture(gl, gl.TEXTURE_2D, gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, TABLE_SIZE, 1);

    gl.activeTexture(gl.TEXTURE0 + UNITS.scratch);
    blank = newTexture(gl, gl.TEXTURE_2D, gl.NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);

    gl.useProgram(program);
    set.whole("uVolume", UNITS.volume);
    set.whole("uOccupied", UNITS.occupied);
    set.whole("uColours", UNITS.colours);
    set.whole("uOpacities", UNITS.opacities);
    set.whole("uShapeColours", UNITS.shapeColours);
    set.whole("uShapeDepths", UNITS.shapeDepths);
  }

  function clearNewVolume() {
    const { columns, rows, slices, wide } = volume;
    const sliceLength = columns * rows;
    const blank = wide
      ? new Float32Array(sliceLength * FILL_SLICES).fill(NOT_LOADED)
      : new Uint16Array(sliceLength * FILL_SLICES).fill(NOT_LOADED_HALF_FLOAT);
    const type = wide ? gl.FLOAT : gl.HALF_FLOAT;
    for (let first = 0; first < slices; first += FILL_SLICES) {
      const count = Math.min(FILL_SLICES, slices - first);
      gl.texSubImage3D(
        gl.TEXTURE_3D,
        0,
        0,
        0,
        first,
        columns,
        rows,
        count,
        gl.RED,
        type,
        blank,
      );
    }
  }

  function releaseVolume() {
    if (volume) gl.deleteTexture(volume.texture);
    if (occupied) gl.deleteTexture(occupied.texture);
    volume = null;
    occupied = null;
  }

  // A picture of the canvas's size to draw into instead of the canvas, made
  // or resized as needed. `fractions` makes it hold more than whole levels.
  function pictureTarget(existing, fractions) {
    const { width, height } = canvas;
    gl.activeTexture(gl.TEXTURE0 + UNITS.scratch);
    const target = existing ?? {
      texture: newTexture(gl, gl.TEXTURE_2D, gl.NEAREST),
      framebuffer: gl.createFramebuffer(),
      width: 0,
      height: 0,
    };
    if (target.width === width && target.height === height) return target;
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      fractions ? gl.RGBA16F : gl.RGBA8,
      width,
      height,
      0,
      gl.RGBA,
      fractions ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE,
      null,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      target.texture,
      0,
    );
    target.width = width;
    target.height = height;
    return target;
  }

  function showOnCanvas({ framebuffer, width, height }) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(
      0,
      0,
      width,
      height,
      0,
      0,
      width,
      height,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    );
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  }

  // The `index`th of a still view's refining frames: where along its first
  // step each ray starts, and where in the pixel, in picture units.
  function refiningSample(index) {
    if (index === 0) return PLAIN_SAMPLE;
    return {
      phase: (index * GOLDEN_STEP) % 1,
      shift: [
        (2 * (evenlySpread(index, 2) - 0.5)) / canvas.width,
        (2 * (evenlySpread(index, 3) - 0.5)) / canvas.height,
      ],
    };
  }

  // One frame at full size, into the canvas (null) or a picture. With a
  // `share`, the frame is mixed into what the picture holds, counting for
  // that much of it. The shapes' own picture is never mixed: it is drawn
  // whole first, or the shapes would dim as a still view is refined.
  function drawInto(framebuffer, frame, sample, share = 1) {
    const { width, height } = canvas;
    gl.activeTexture(gl.TEXTURE0 + UNITS.scratch);
    const shapePicture = shapes.hasVisible()
      ? shapes.draw(width, height, frame.shapeView, sample.shift)
      : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    bindTextures(shapePicture);
    setFrameUniforms(frame, Boolean(shapePicture));
    set.number("uGrainPhase", sample.phase);
    set.pair("uPictureShift", sample.shift);
    gl.bindVertexArray(triangle);
    if (share < 1) {
      gl.enable(gl.BLEND);
      gl.blendColor(0, 0, 0, share);
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  function setMaskBoxUniforms(boxes) {
    set.flag("uAnyMaskBox", boxes.some(Boolean));
    for (let index = 0; index < MASK_BOX_COUNT; index += 1) {
      const box = boxes[index];
      const name = (part) => `uMaskBoxes[${index}].${part}`;
      set.flag(name("shown"), Boolean(box));
      if (!box) continue;
      set.vector(name("low"), box.low);
      set.vector(name("high"), box.high);
      set.vector(name("shell"), box.shell);
      set.vector(name("edge"), box.edge);
      set.vector(name("colour"), box.colour);
      set.vector(name("faceShade"), box.faceShade);
      set.number(name("alpha"), box.alpha);
      set.number(name("coreAlpha"), box.coreAlpha);
      set.number(name("edgeBoost"), box.edgeBoost);
    }
  }

  function setFrameUniforms(frame, hasShapes) {
    set.vector("uRayStart", frame.rayStart);
    set.vector("uRayRight", frame.rayRight);
    set.vector("uRayUp", frame.rayUp);
    set.vector("uRayPerMm", frame.rayPerMm);
    set.vector(
      "uMmPerRay",
      frame.rayPerMm.map((share) => 1 / share),
    );
    set.vector("uBoxLow", frame.boxLow);
    set.vector("uBoxHigh", frame.boxHigh);
    set.number("uStepMm", frame.stepMm);
    set.number("uStretch", frame.stretch);
    set.vector("uBrick", frame.brick);
    set.vector("uBrickCount", occupied.counts);
    set.vector("uVoxel", frame.voxel);
    set.vector("uVoxelMm", frame.voxelMm);
    set.pair("uColourRange", frame.colourRange);
    set.pair("uOpacityRange", frame.opacityRange);
    set.vector("uLight", frame.light);
    set.vector("uViewer", frame.viewer);
    const { shade, ambient, diffuse, specular, specularPower } = frame.shading;
    set.four("uShading", [ambient, diffuse, specular, specularPower]);
    set.flag("uShade", shade);
    set.vector("uBackground", frame.background);
    set.flag("uHasShapes", hasShapes);
    set.pair("uShapeSpan", frame.shapeSpan);
    setMaskBoxUniforms(frame.maskBoxes);
  }

  function bindTextures(shapePicture) {
    gl.activeTexture(gl.TEXTURE0 + UNITS.volume);
    gl.bindTexture(gl.TEXTURE_3D, volume.texture);
    gl.activeTexture(gl.TEXTURE0 + UNITS.occupied);
    gl.bindTexture(gl.TEXTURE_3D, occupied.texture);
    gl.activeTexture(gl.TEXTURE0 + UNITS.colours);
    gl.bindTexture(gl.TEXTURE_2D, colours);
    gl.activeTexture(gl.TEXTURE0 + UNITS.opacities);
    gl.bindTexture(gl.TEXTURE_2D, opacities);
    gl.activeTexture(gl.TEXTURE0 + UNITS.shapeColours);
    gl.bindTexture(gl.TEXTURE_2D, shapePicture?.colours ?? blank);
    gl.activeTexture(gl.TEXTURE0 + UNITS.shapeDepths);
    gl.bindTexture(gl.TEXTURE_2D, shapePicture?.depths ?? blank);
  }

  function onContextLost(event) {
    // Without this the browser never gives the context back.
    event.preventDefault();
    lost = true;
  }

  function onContextRestored() {
    lost = false;
    volume = null;
    occupied = null;
    refined = null;
    offscreen = null;
    build();
    onRestored?.();
  }

  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  build();

  return {
    /** The longest side a volume texture can have on this graphics card. */
    maxVolumeSide: gl.getParameter(gl.MAX_3D_TEXTURE_SIZE),
    /** Whether full floats can be blended between voxels here. */
    canBlendFloats: Boolean(gl.getExtension("OES_texture_float_linear")),
    /** Whether a still view can be refined here (see refine). */
    canRefine: () => canRefine && !lost,

    /**
     * Make room for a volume, cleared to "not loaded".
     *
     * @param {number[]} dimensions Voxels across, down and deep.
     * @param {number[]} brickCounts Bricks across, down and deep.
     * @param {boolean} wide Full floats (4 bytes a voxel) instead of half.
     * @throws {NativeRendererError} when the graphics card has no room.
     */
    allocateVolume([columns, rows, slices], brickCounts, wide) {
      if (lost) return;
      releaseVolume();
      // Clear old errors, so the check below is about this allocation.
      gl.getError();
      gl.activeTexture(gl.TEXTURE0 + UNITS.volume);
      volume = {
        texture: newTexture(gl, gl.TEXTURE_3D, gl.LINEAR),
        columns,
        rows,
        slices,
        wide,
      };
      const format = wide ? gl.R32F : gl.R16F;
      gl.texStorage3D(gl.TEXTURE_3D, 1, format, columns, rows, slices);
      if (gl.getError() !== gl.NO_ERROR) {
        releaseVolume();
        throw new NativeRendererError(
          "The graphics card has no room for this volume",
        );
      }
      clearNewVolume();
      // Some graphics cards only say there was no room once it is written to.
      if (gl.getError() !== gl.NO_ERROR) {
        releaseVolume();
        throw new NativeRendererError(
          "The graphics card has no room for this volume",
        );
      }

      gl.activeTexture(gl.TEXTURE0 + UNITS.occupied);
      occupied = {
        texture: newTexture(gl, gl.TEXTURE_3D, gl.NEAREST),
        counts: [...brickCounts],
      };
      gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R8, ...brickCounts);
    },

    /** One slice's values, as floats, row by row. */
    uploadSlice(slice, values) {
      if (lost || !volume) return;
      gl.activeTexture(gl.TEXTURE0 + UNITS.volume);
      gl.bindTexture(gl.TEXTURE_3D, volume.texture);
      gl.texSubImage3D(
        gl.TEXTURE_3D,
        0,
        0,
        0,
        slice,
        volume.columns,
        volume.rows,
        1,
        gl.RED,
        gl.FLOAT,
        values,
      );
    },

    /** A byte per brick: 0 where a ray can jump over it. */
    setOccupied(bytes) {
      if (lost || !occupied) return;
      const [across, down, deep] = occupied.counts;
      gl.activeTexture(gl.TEXTURE0 + UNITS.occupied);
      gl.bindTexture(gl.TEXTURE_3D, occupied.texture);
      gl.texSubImage3D(
        gl.TEXTURE_3D,
        0,
        0,
        0,
        0,
        across,
        down,
        deep,
        gl.RED,
        gl.UNSIGNED_BYTE,
        bytes,
      );
    },

    setColours(bytes) {
      if (lost) return;
      gl.activeTexture(gl.TEXTURE0 + UNITS.colours);
      gl.bindTexture(gl.TEXTURE_2D, colours);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        TABLE_SIZE,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        bytes,
      );
    },

    setOpacities(values) {
      if (lost) return;
      gl.activeTexture(gl.TEXTURE0 + UNITS.opacities);
      gl.bindTexture(gl.TEXTURE_2D, opacities);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        TABLE_SIZE,
        1,
        gl.RED,
        gl.FLOAT,
        values,
      );
    },

    /** Add or replace a shape drawn before the volume (see shapePass.js). */
    setShape(key, shape) {
      if (lost) return;
      gl.activeTexture(gl.TEXTURE0 + UNITS.scratch);
      shapes.setShape(key, shape);
    },

    styleShape(key, style) {
      if (!lost) shapes.styleShape(key, style);
    },

    removeShape(key) {
      if (!lost) shapes.removeShape(key);
    },

    /**
     * Draw one frame into the canvas, at full size and full sampling.
     *
     * @param {object} frame The ray, box, tables' ranges, light, shapes' view
     *   and mask boxes (see frameOf in volumePane.js).
     */
    draw(frame) {
      if (lost || !volume) return;
      drawInto(null, frame, PLAIN_SAMPLE);
    },

    /**
     * Add one more frame to the refined picture of a still view, and show
     * the picture so far. Frame 0 starts it again and looks like a plain
     * frame. Each later one counts as much as each one before it.
     *
     * @param {object} frame As for draw. The same for every frame of a view.
     * @param {number} index How many frames the picture already holds.
     */
    refine(frame, index) {
      if (lost || !volume || !canRefine) return;
      refined = pictureTarget(refined, true);
      const sample = refiningSample(index);
      drawInto(refined.framebuffer, frame, sample, 1 / (index + 1));
      showOnCanvas(refined);
    },

    /** Fill the picture with one colour: there is no volume to draw. */
    clear([red, green, blue]) {
      if (lost) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(red, green, blue, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },

    /**
     * Wait until the graphics card has finished what it was sent. Reading a
     * pixel back is the one call that waits, which is how a frame is timed.
     */
    finish() {
      if (lost) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, onePixel);
    },

    /**
     * A plain frame drawn out of sight and read back, as rows of pixels from
     * the top. The canvas keeps what it shows.
     *
     * @param {object | null} frame As for draw, or null for a blank picture.
     * @returns {{ data: Uint8ClampedArray, width: number, height: number }}
     */
    readPicture(frame) {
      const { width, height } = canvas;
      const rowBytes = width * 4;
      const data = new Uint8ClampedArray(rowBytes * height);
      if (lost || !volume || !frame) return { data, width, height };
      if (pictureBytes.length !== data.length) {
        pictureBytes = new Uint8Array(data.length);
      }
      offscreen = pictureTarget(offscreen, false);
      drawInto(offscreen.framebuffer, frame, PLAIN_SAMPLE);
      gl.readPixels(
        0,
        0,
        width,
        height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pictureBytes,
      );
      // The graphics card counts rows from the bottom.
      for (let row = 0; row < height; row += 1) {
        const from = (height - 1 - row) * rowBytes;
        data.set(pictureBytes.subarray(from, from + rowBytes), row * rowBytes);
      }
      return { data, width, height };
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      // Browsers allow only so many WebGL contexts, and Cornerstone needs
      // its own: this one is given back at once.
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
