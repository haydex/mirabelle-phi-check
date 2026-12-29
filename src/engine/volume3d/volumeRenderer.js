/**
 * The native 3D pane's drawing side: a WebGL 2 context of its own that holds
 * the volume as one texture and draws it with the ray march shaders
 * (rayMarchShader.js). It knows nothing of cameras or presets. It is handed
 * numbers and draws them.
 *
 * It draws straight into the canvas the curator sees, every pixel of it. A
 * view left still can be refined: many frames, each with its rays started a
 * little differently, are averaged into a picture with neither the grain nor
 * the jagged edges of a single one. A view that moves can be drawn with
 * fewer pixels and stretched over the canvas, where the pane asks for that
 * (draw's `sideShare`): a slow graphics card then keeps up with the view.
 *
 * It outlives its pane (paneRenderers.js), and it keeps the volume of every
 * exam it is asked to keep, each as a texture of its own, for as long as the
 * exam is in memory. Shown again, such an exam has nothing to send.
 */
import {
  NativeRendererError,
  linkProgram,
  newTexture,
  uniformsOf,
} from "../gl/glHelpers";
import {
  FRAGMENT_SHADER,
  MASK_BOX_COUNT,
  VERTEX_SHADER,
} from "./rayMarchShader";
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
// And as the colour a slice of the texture is cleared to.
const NOT_LOADED_COLOUR = new Float32Array([NOT_LOADED, 0, 0, 0]);
// Slices filled per upload when a new texture is cleared by sending a fill.
const FILL_SLICES = 8;
// A single frame: rays start where the pixel's own grain says, mid-pixel.
const PLAIN_SAMPLE = Object.freeze({ phase: 0, shift: [0, 0] });
// Spreads the refining frames' starting depths evenly, whatever their count.
const GOLDEN_STEP = 0.6180339887498949;
const BLACK = Object.freeze([0, 0, 0]);
// How often whenReady looks whether the graphics card is done.
const FINISHED_CHECK_MS = 2;

// The graphics card as the browser names it, where it says.
function graphicsCardOf(gl) {
  const names = gl.getExtension("WEBGL_debug_renderer_info");
  const name = names
    ? gl.getParameter(names.UNMASKED_RENDERER_WEBGL)
    : gl.getParameter(gl.RENDERER);
  return typeof name === "string" && name ? name : null;
}

// A volume texture: half floats take 2 bytes a voxel, full floats 4.
const bytesOf = ({ columns, rows, slices, wide }) =>
  columns * rows * slices * (wide ? 4 : 2);

const hasShape = (texture, [columns, rows, slices], wide) =>
  texture.columns === columns &&
  texture.rows === rows &&
  texture.slices === slices &&
  texture.wide === wide;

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

  // What hears that the browser gave the context back: the pane, and panes
  // come and go while this stays (park, adopt).
  let afterRestore = onRestored;
  let program = null;
  let set = null;
  let triangle = null;
  let shapes = null;
  // The volume being drawn: its texture, size, and the slices it was sent.
  let volume = null;
  // The volumes kept for their exams, by what holds each exam in memory: the
  // one being drawn, when it is kept, and those of exams drawn before.
  const kept = new Map();
  let occupied = null;
  let colours = null;
  let opacities = null;
  // The refined picture as it builds up, and a picture drawn out of sight to
  // be read back. Each is { texture, framebuffer, width, height } once used.
  let refined = null;
  let offscreen = null;
  // A frame drawn with fewer pixels than the canvas has, before it is
  // stretched over it (drawPlain). The same four parts, once used.
  let smaller = null;
  let canRefine = false;
  // The browser's clock for the graphics card's work, where it has one.
  let clock = null;
  // Stands in for the shapes' picture while there are no shapes: a program's
  // texture inputs all need something bound, used or not.
  let blank = null;
  let lost = false;
  // How many times the browser has taken the context.
  let losses = 0;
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
    clock = gl.getExtension("EXT_disjoint_timer_query_webgl2");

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

  // Clears the new texture where it is, on the graphics card, a slice at a
  // time. Nothing is sent, so it takes next to no time here (0.2 ms for 300
  // slices, where sending a fill took 35 ms). Not every graphics card can
  // draw into this kind of texture: false then, with nothing cleared.
  function clearOnGraphicsCard(made) {
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    let cleared = true;
    for (let slice = 0; slice < made.slices; slice += 1) {
      gl.framebufferTextureLayer(
        gl.FRAMEBUFFER,
        gl.COLOR_ATTACHMENT0,
        made.texture,
        0,
        slice,
      );
      // The same answer for every slice, so the first one's is enough.
      const canDraw =
        slice > 0 ||
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      if (!canDraw) {
        cleared = false;
        break;
      }
      gl.clearBufferfv(gl.COLOR, 0, NOT_LOADED_COLOUR);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(framebuffer);
    return cleared;
  }

  // `made` is the texture bound to the volume's unit, which the fill is sent
  // to.
  function clearNewVolume(made) {
    if (clearOnGraphicsCard(made)) return;
    const { columns, rows, slices, wide } = made;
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

  // Sends the bytes of some layers of bricks, out of every brick's.
  function sendOccupiedLayers(bytes, first, last) {
    const [across, down] = occupied.counts;
    gl.activeTexture(gl.TEXTURE0 + UNITS.occupied);
    gl.bindTexture(gl.TEXTURE_3D, occupied.texture);
    gl.texSubImage3D(
      gl.TEXTURE_3D,
      0,
      0,
      0,
      first,
      across,
      down,
      last - first + 1,
      gl.RED,
      gl.UNSIGNED_BYTE,
      bytes,
      first * across * down,
    );
  }

  // Lets go of the volume being drawn. Its texture stays when it is kept for
  // its exam.
  function letVolumeGo() {
    const isKept = volume && kept.get(volume.keptFor) === volume;
    if (volume && !isKept) gl.deleteTexture(volume.texture);
    if (occupied) gl.deleteTexture(occupied.texture);
    volume = null;
    occupied = null;
  }

  // A new volume texture, cleared to "not loaded".
  function newVolume([columns, rows, slices], wide) {
    // Clear old errors, so the checks below are about this allocation.
    gl.getError();
    gl.activeTexture(gl.TEXTURE0 + UNITS.volume);
    const made = {
      texture: newTexture(gl, gl.TEXTURE_3D, gl.LINEAR),
      columns,
      rows,
      slices,
      wide,
      // The slices it has been sent. The others still read "not loaded".
      sent: new Uint8Array(slices),
      keptFor: null,
    };
    const format = wide ? gl.R32F : gl.R16F;
    gl.texStorage3D(gl.TEXTURE_3D, 1, format, columns, rows, slices);
    let hasRoom = gl.getError() === gl.NO_ERROR;
    if (hasRoom) {
      clearNewVolume(made);
      // Some graphics cards only say there was no room once it is written to.
      hasRoom = gl.getError() === gl.NO_ERROR;
    }
    if (hasRoom) return made;
    gl.deleteTexture(made.texture);
    throw new NativeRendererError(
      "The graphics card has no room for this volume",
    );
  }

  // Frees the textures kept for exams that aren't being drawn. Whether there
  // were any.
  function forgetOthers() {
    let hadAny = false;
    for (const [keptFor, other] of kept) {
      if (other === volume) continue;
      gl.deleteTexture(other.texture);
      kept.delete(keptFor);
      hadAny = true;
    }
    return hadAny;
  }

  // A new volume texture. With no room for it, the textures kept for other
  // exams go and it is tried once more: they only save a moment, and the
  // pane would otherwise settle for a coarser volume.
  function newVolumeMakingRoom(dimensions, wide) {
    try {
      return newVolume(dimensions, wide);
    } catch (error) {
      const canRetry = error instanceof NativeRendererError && forgetOthers();
      if (!canRetry) throw error;
      return newVolume(dimensions, wide);
    }
  }

  function releasePicture(picture) {
    if (!picture) return;
    gl.deleteTexture(picture.texture);
    gl.deleteFramebuffer(picture.framebuffer);
  }

  function fillCanvas([red, green, blue]) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(red, green, blue, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  // The canvas's size with `sideShare` of its pixels along each side.
  const sizeAt = (sideShare) => ({
    width: Math.max(1, Math.round(canvas.width * sideShare)),
    height: Math.max(1, Math.round(canvas.height * sideShare)),
  });

  // A picture to draw into instead of the canvas, of the canvas's size unless
  // another is given, made or resized as needed. `fractions` makes it hold
  // more than whole levels.
  function pictureTarget(existing, fractions, size = canvas) {
    const { width, height } = size;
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

  // Puts a picture on the canvas. One smaller than the canvas is stretched
  // over it, which takes a `filter` that blends between its pixels.
  function showOnCanvas({ framebuffer, width, height }, filter = gl.NEAREST) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(
      0,
      0,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
      gl.COLOR_BUFFER_BIT,
      filter,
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

  // One frame, into the canvas (null) or a picture, at the canvas's size
  // unless the picture's own is given. With a `share`, the frame is mixed
  // into what the picture holds, counting for that much of it. The shapes'
  // own picture is never mixed: it is drawn whole first, or the shapes would
  // dim as a still view is refined.
  function drawInto(framebuffer, frame, sample, share = 1, size = canvas) {
    const { width, height } = size;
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

  // A plain frame on the canvas. With a `sideShare` under 1 it is drawn with
  // that share of the canvas's pixels along each side and stretched over the
  // canvas: at a half, a quarter of the rays, and a softer picture.
  function drawPlain(frame, sideShare) {
    if (sideShare >= 1) {
      drawInto(null, frame, PLAIN_SAMPLE);
      return;
    }
    smaller = pictureTarget(smaller, false, sizeAt(sideShare));
    drawInto(smaller.framebuffer, frame, PLAIN_SAMPLE, 1, smaller);
    showOnCanvas(smaller, gl.LINEAR);
  }

  // `boxes` are the ones on show, in the order their glass is laid.
  function setMaskBoxUniforms(boxes) {
    const count = Math.min(boxes.length, MASK_BOX_COUNT);
    set.whole("uMaskBoxCount", count);
    for (let index = 0; index < count; index += 1) {
      const box = boxes[index];
      const name = (part) => `uMaskBoxes[${index}].${part}`;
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
    set.flag("uMaximum", Boolean(frame.maximum));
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

  // Waits until the graphics card has finished what it was sent. Reading a
  // pixel back is the one call that waits.
  function finish() {
    if (lost) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, onePixel);
  }

  // Draws a plain frame and waits for it: how long the graphics card took
  // over it, in milliseconds. What the card was still busy with is waited for
  // first, so that it isn't counted. Then what the waiting itself takes with
  // nothing left to wait for is timed, and taken off: several milliseconds
  // while another program holds the card, whatever the frame's size (7 of
  // them beside a virtual computer, for a frame of 1.5). The page is held for
  // as long as all three take.
  function drawWaiting(frame, sideShare) {
    finish();
    const start = performance.now();
    finish();
    const asked = performance.now();
    drawPlain(frame, sideShare);
    finish();
    const waitedMs = asked - start;
    return Math.max(0, performance.now() - asked - waitedMs);
  }

  // Looks every so often whether `isReady`, and answers true once it is. The
  // page stays free meanwhile. False if the browser takes the context first:
  // nothing asked of a context outlives it.
  function whenReady(isReady) {
    gl.flush();
    const lossesThen = losses;
    return new Promise((resolve) => {
      const look = () => {
        if (disposed || losses !== lossesThen) resolve(false);
        else if (isReady()) resolve(true);
        else setTimeout(look, FINISHED_CHECK_MS);
      };
      // The browser only learns what the graphics card has done between two
      // turns of the page, so the first look is on the next one.
      setTimeout(look, 0);
    });
  }

  // As finish, with the page free meanwhile (see whenReady).
  async function finished() {
    const mark = lost ? null : gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!mark) return false;
    const isFinished = await whenReady(
      () => gl.clientWaitSync(mark, 0, 0) !== gl.TIMEOUT_EXPIRED,
    );
    if (isFinished) gl.deleteSync(mark);
    return isFinished;
  }

  function onContextLost(event) {
    // Without this the browser never gives the context back.
    event.preventDefault();
    lost = true;
    losses += 1;
    // Every texture went with the context, the kept ones too.
    kept.clear();
    volume = null;
    occupied = null;
  }

  function onContextRestored() {
    lost = false;
    refined = null;
    offscreen = null;
    smaller = null;
    build();
    afterRestore?.();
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
    /** The graphics card's name as the browser gives it, or null. */
    graphicsCard: graphicsCardOf(gl),

    /**
     * Make room for a volume, cleared to "not loaded", or bring back the one
     * kept for `keptFor` with the slices it was sent.
     *
     * @param {number[]} dimensions Voxels across, down and deep.
     * @param {number[]} brickCounts Bricks across, down and deep.
     * @param {boolean} wide Full floats (4 bytes a voxel) instead of half.
     * @param {object} [keptFor] What holds the exam in memory. With it, the
     *   texture stays after another volume takes its place here, until
     *   forgetVolume is called for it.
     * @throws {NativeRendererError} when the graphics card has no room.
     */
    allocateVolume(dimensions, brickCounts, wide, keptFor = null) {
      if (lost) return;
      const held = keptFor ? kept.get(keptFor) : null;
      const again = held && hasShape(held, dimensions, wide) ? held : null;
      letVolumeGo();
      // Kept at another size (the graphics card had less room then): it is
      // made again.
      if (held && !again) {
        gl.deleteTexture(held.texture);
        kept.delete(keptFor);
      }
      volume = again ?? newVolumeMakingRoom(dimensions, wide);
      volume.keptFor = keptFor;
      if (keptFor) kept.set(keptFor, volume);

      gl.activeTexture(gl.TEXTURE0 + UNITS.occupied);
      occupied = {
        texture: newTexture(gl, gl.TEXTURE_3D, gl.NEAREST),
        counts: [...brickCounts],
      };
      gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R8, ...brickCounts);
    },

    /**
     * One slice's values, row by row: as floats, or for a volume that isn't
     * wide as half floats' bits in a Uint16Array, which is far quicker (see
     * halfFloats.js).
     */
    uploadSlice(slice, values) {
      if (lost || !volume) return;
      const isHalfFloats = values instanceof Uint16Array;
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
        isHalfFloats ? gl.HALF_FLOAT : gl.FLOAT,
        values,
      );
      volume.sent[slice] = 1;
    },

    /**
     * Whether the volume being drawn holds this slice: sent now, or when its
     * exam was drawn before, for a texture that was kept.
     */
    hasSlice: (slice) => Boolean(volume?.sent[slice]),

    /** Bytes of every volume texture here: the one drawn and those kept. */
    volumeBytes() {
      const textures = new Set(kept.values());
      if (volume) textures.add(volume);
      let bytes = 0;
      textures.forEach((texture) => {
        bytes += bytesOf(texture);
      });
      return bytes;
    },

    /** Bytes of the texture kept for an exam, or 0 when there is none. */
    volumeBytesOf(keptFor) {
      const texture = kept.get(keptFor);
      return texture ? bytesOf(texture) : 0;
    },

    /**
     * Stop keeping an exam's texture. It is freed at once, unless it is the
     * one being drawn: that one goes when another volume takes its place.
     *
     * @param {object} keptFor What allocateVolume was given.
     * @returns {boolean} Whether memory was freed.
     */
    forgetVolume(keptFor) {
      const texture = kept.get(keptFor);
      if (!texture) return false;
      kept.delete(keptFor);
      if (texture === volume) return false;
      gl.deleteTexture(texture.texture);
      return true;
    },

    /** A byte per brick: 0 where a ray can jump over it. */
    setOccupied(bytes) {
      if (lost || !occupied) return;
      sendOccupiedLayers(bytes, 0, occupied.counts[2] - 1);
    },

    /**
     * The same for some layers of bricks only, front to back from `first` up
     * to and with `last`: the others stay as they were sent. `bytes` is still
     * every brick's.
     */
    setOccupiedLayers(bytes, first, last) {
      if (lost || !occupied) return;
      sendOccupiedLayers(bytes, first, last);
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
     * Draw one frame into the canvas, at full sampling.
     *
     * @param {object} frame The ray, box, tables' ranges, light, shapes' view
     *   and mask boxes (see frameOf in volumePane.js).
     * @param {number} [sideShare] Under 1, the frame is drawn with that share
     *   of the canvas's pixels along each side and stretched over the canvas
     *   (see movingSize.js). Without it, every pixel of the canvas.
     */
    draw(frame, sideShare = 1) {
      if (lost || !volume) return;
      drawPlain(frame, sideShare);
    },

    /**
     * As draw, waiting here until the graphics card has finished the frame.
     * Every browser can tell how long a frame takes that way, but the page is
     * held for a little longer than that: it is for a frame now and then.
     *
     * @param {object} frame As for draw.
     * @param {number} [sideShare] As for draw.
     * @returns {number|null} How long the graphics card took, in
     *   milliseconds. Null when nothing was drawn.
     */
    drawWaited(frame, sideShare = 1) {
      if (lost || !volume) return null;
      return drawWaiting(frame, sideShare);
    },

    /**
     * As draw, and tell `done` how long the graphics card took over it, in
     * milliseconds. Where the browser has a clock for that (Chrome does), the
     * page goes on and hears of it a few frames later. Elsewhere the only way
     * to know is to wait here until the frame is finished.
     *
     * @param {object} frame As for draw.
     * @param {(frameMs: number) => void} done
     */
    async drawTimed(frame, done) {
      if (lost || !volume) return;
      if (!clock) {
        finish();
        const start = performance.now();
        drawInto(null, frame, PLAIN_SAMPLE);
        finish();
        done(performance.now() - start);
        return;
      }
      const query = gl.createQuery();
      gl.beginQuery(clock.TIME_ELAPSED_EXT, query);
      drawInto(null, frame, PLAIN_SAMPLE);
      gl.endQuery(clock.TIME_ELAPSED_EXT);
      const isKnown = await whenReady(() =>
        gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE),
      );
      if (!isKnown) return;
      const nanoseconds = gl.getQueryParameter(query, gl.QUERY_RESULT);
      gl.deleteQuery(query);
      // The clock says when something upset it, and the time is wrong then.
      if (!gl.getParameter(clock.GPU_DISJOINT_EXT)) done(nanoseconds / 1e6);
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
    clear(colour) {
      if (!lost) fillCanvas(colour);
    },

    /** Wait here until the graphics card has finished what it was sent. */
    finish,

    /**
     * Call `done` once the graphics card has finished what it was sent so
     * far, without waiting here for it as finish does: the page stays free
     * meanwhile. Never called if the browser takes the context first.
     *
     * @param {() => void} done
     */
    whenFinished(done) {
      finished().then((isFinished) => isFinished && done());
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

    /**
     * Draw one frame into the canvas and copy it there, for pictureReader.js
     * to read. The copy costs next to nothing and waits for nothing. What the
     * canvas is to show has to be drawn over it before the page's turn ends
     * (draw, showRefined): nobody sees this frame then.
     *
     * @param {object} frame As for draw.
     * @returns {VideoFrame | null} To be closed by whoever reads it. null
     *   while there is nothing to draw with, or the browser won't copy it.
     */
    drawCopy(frame) {
      if (lost || !volume) return null;
      drawInto(null, frame, PLAIN_SAMPLE);
      try {
        return new VideoFrame(canvas, { timestamp: 0 });
      } catch (error) {
        console.warn("[volumeRenderer] couldn't copy the picture:", error);
        return null;
      }
    },

    /** Put the refined picture back on the canvas, after drawCopy. */
    showRefined() {
      if (!lost && refined) showOnCanvas(refined);
    },

    /** Whether the browser has taken the context away for now. */
    isLost: () => lost,

    /**
     * Its pane is gone and another will take it (paneRenderers.js). Nothing
     * of the old pane's is left but the volumes kept for their exams.
     */
    park() {
      afterRestore = null;
      if (lost) return;
      letVolumeGo();
      shapes.clear();
      releasePicture(refined);
      releasePicture(offscreen);
      releasePicture(smaller);
      refined = null;
      offscreen = null;
      smaller = null;
      // The next pane's exam mustn't open on this one's last picture.
      fillCanvas(BLACK);
    },

    /**
     * A new pane has taken it.
     *
     * @param {object} [options]
     * @param {() => void} [options.onRestored] As for createVolumeRenderer.
     */
    adopt({ onRestored: restored } = {}) {
      afterRestore = restored;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      kept.clear();
      volume = null;
      occupied = null;
      // Browsers allow only so many WebGL contexts, and Cornerstone needs
      // its own: this one is given back at once.
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
