/**
 * Draws one cut of a volume (or one image) into a 2D pane's canvas, with a
 * WebGL 2 context of its own.
 *
 * The values are kept as they are (full floats, one a voxel) and turned into
 * greys for the screen only at the last step, in the shader. So changing the
 * window, zooming or panning never touches the values again, and what is on
 * screen is always the exact voxels, blended the plain way between
 * neighbours.
 *
 * A colour image is kept as its red, green and blue bytes instead, and the
 * window is applied to each of the three.
 *
 * Label layers (what a SEG marks) are drawn over the picture: each voxel of
 * the cut carries a segment's number, never blended with its neighbours, and
 * shows in that segment's colour.
 */
import { linkProgram, newTexture, uniformsOf } from "../gl/glHelpers";

const CONTEXT_OPTIONS = Object.freeze({
  alpha: false,
  antialias: false,
  depth: false,
  stencil: false,
});

const VERTEX_SHADER = /* glsl */ `#version 300 es
out vec2 vPicture;

void main() {
  // Three corners that cover the picture, from the vertex number alone.
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vPicture = corner * 2.0 - 1.0;
  gl_Position = vec4(vPicture, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;

in vec2 vPicture;
out vec4 outColour;

uniform sampler2D uValues;
// Whether the values are colours (red, green and blue, each 0 to 1) and not
// one measurement a voxel.
uniform bool uColour;
// The cut's size in voxels.
uniform vec2 uSize;
// Which voxel of the cut is at the middle of the picture, and how many
// voxels it is from there to the picture's right and top edges.
uniform vec2 uMiddle;
uniform vec2 uToRight;
uniform vec2 uToTop;
// The values shown as black and as white.
uniform vec2 uWindow;
uniform bool uInvert;
// Blend between neighbouring voxels, or show each as a square.
uniform bool uSmooth;
uniform vec3 uBackground;

// Stands for "no slice here yet".
const float NOT_LOADED = -1.0e38;

// A voxel's value in the first of the three, or its colour in all of them.
vec3 valueAt(vec2 voxel) {
  ivec2 last = ivec2(uSize) - 1;
  return texelFetch(uValues, clamp(ivec2(voxel), ivec2(0), last), 0).rgb;
}

// The value at a place between voxel centres, or NOT_LOADED if any of the
// voxels around it hasn't arrived.
vec3 blendedAt(vec2 place) {
  vec2 corner = floor(place);
  vec2 share = place - corner;
  vec3 a = valueAt(corner);
  vec3 b = valueAt(corner + vec2(1.0, 0.0));
  vec3 c = valueAt(corner + vec2(0.0, 1.0));
  vec3 d = valueAt(corner + vec2(1.0, 1.0));
  if (min(min(a.r, b.r), min(c.r, d.r)) < NOT_LOADED) return vec3(-3.0e38);
  return mix(mix(a, b, share.x), mix(c, d, share.x), share.y);
}

void main() {
  vec2 place = uMiddle + vPicture.x * uToRight + vPicture.y * uToTop;
  // The picture runs to the outer voxels' far edges, as Cornerstone's does:
  // past their centres, the outer voxels' own values carry on.
  bool inside = all(greaterThanEqual(place, vec2(-0.5)))
    && all(lessThanEqual(place, uSize - 0.5));
  vec3 value = inside
    ? (uSmooth ? blendedAt(place) : valueAt(floor(place + 0.5)))
    : vec3(-3.0e38);
  if (value.r < NOT_LOADED) {
    outColour = vec4(uBackground, 1.0);
    return;
  }
  // Colours are held as 0 to 1, and windowed as the 0 to 255 they stand for.
  vec3 measured = uColour ? value * 255.0 : vec3(value.r);
  vec3 shown =
    clamp((measured - uWindow.x) / (uWindow.y - uWindow.x), 0.0, 1.0);
  outColour = vec4(uInvert ? 1.0 - shown : shown, 1.0);
}
`;

const LABEL_FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;

in vec2 vPicture;
out vec4 outColour;

// One segment number a voxel of the cut (0 for none).
uniform sampler2D uLabels;
// Each segment's colour, in a row. One that isn't shown has no opacity.
uniform sampler2D uColours;
uniform vec2 uSize;
uniform vec2 uMiddle;
uniform vec2 uToRight;
uniform vec2 uToTop;
// How strong the fill is, from 0 to 1.
uniform float uFill;
uniform bool uOutline;
// The outline's width, as a share of the picture's half width and height.
uniform vec2 uOutlineReach;

vec4 colourOf(float segment) {
  int last = textureSize(uColours, 0).x - 1;
  return texelFetch(uColours, ivec2(min(int(segment), last), 0), 0);
}

// The segment shown at a place in the cut, or 0.
float shownAt(vec2 place) {
  bool inside = all(greaterThanEqual(place, vec2(-0.5)))
    && all(lessThanEqual(place, uSize - 0.5));
  if (!inside) return 0.0;
  ivec2 last = ivec2(uSize) - 1;
  ivec2 voxel = clamp(ivec2(floor(place + 0.5)), ivec2(0), last);
  float segment = texelFetch(uLabels, voxel, 0).r;
  if (segment < 0.5) return 0.0;
  return colourOf(segment).a > 0.0 ? segment : 0.0;
}

void main() {
  vec2 place = uMiddle + vPicture.x * uToRight + vPicture.y * uToTop;
  float segment = shownAt(place);
  if (segment < 0.5) discard;
  float opacity = uFill;
  if (uOutline) {
    // On the segment's edge: a little way off, another segment or none.
    vec2 across = uToRight * uOutlineReach.x;
    vec2 down = uToTop * uOutlineReach.y;
    bool onEdge = shownAt(place + across) != segment
      || shownAt(place - across) != segment
      || shownAt(place + down) != segment
      || shownAt(place - down) != segment;
    if (onEdge) opacity = 1.0;
  }
  if (opacity <= 0.0) discard;
  outColour = vec4(colourOf(segment).rgb, opacity);
}
`;

const LABELS_UNIT = 1;
const COLOURS_UNIT = 2;
// How wide a segment's outline is drawn, in the canvas's own pixels: what
// Cornerstone draws, whatever the screen's density.
const OUTLINE_PIXELS = 3;

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {object | null} Null when the browser can't give a WebGL 2
 *   context.
 */
export function createSliceRenderer(canvas) {
  const gl = canvas.getContext("webgl2", CONTEXT_OPTIONS);
  if (!gl) return null;

  const program = linkProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);
  const set = uniformsOf(gl, program);
  const triangle = gl.createVertexArray();
  const values = newTexture(gl, gl.TEXTURE_2D, gl.NEAREST);
  let valuesSize = [0, 0];
  // Whether the texture holds colours now, and not one value a voxel.
  let holdsColours = false;
  let pictureBytes = new Uint8Array(0);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
  gl.useProgram(program);
  set.whole("uValues", 0);

  // The label layers held, by the name the pane gave each: its labels and
  // colours as textures, and the cut's size.
  const labelLayers = new Map();
  let labelProgram = null;
  let setLabel = null;

  // Made the first time a layer is drawn: most exams have none.
  function switchToLabelProgram() {
    if (!labelProgram) {
      labelProgram = linkProgram(gl, VERTEX_SHADER, LABEL_FRAGMENT_SHADER);
      setLabel = uniformsOf(gl, labelProgram);
    }
    gl.useProgram(labelProgram);
    setLabel.whole("uLabels", LABELS_UNIT);
    setLabel.whole("uColours", COLOURS_UNIT);
  }

  function labelLayerOf(key) {
    if (!labelLayers.has(key)) {
      labelLayers.set(key, {
        labels: newTexture(gl, gl.TEXTURE_2D, gl.NEAREST),
        colours: newTexture(gl, gl.TEXTURE_2D, gl.NEAREST),
        size: [0, 0],
      });
    }
    return labelLayers.get(key);
  }

  function drawLabelLayer(frame, { key, fill, outline }) {
    const layer = labelLayers.get(key);
    if (!layer || layer.size[0] === 0) return;
    gl.activeTexture(gl.TEXTURE0 + LABELS_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, layer.labels);
    gl.activeTexture(gl.TEXTURE0 + COLOURS_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, layer.colours);
    setLabel.pair("uSize", layer.size);
    setLabel.pair("uMiddle", frame.middle);
    setLabel.pair("uToRight", frame.toRight);
    setLabel.pair("uToTop", frame.toTop);
    setLabel.number("uFill", fill);
    setLabel.flag("uOutline", outline);
    setLabel.pair("uOutlineReach", [
      (2 * OUTLINE_PIXELS) / canvas.width,
      (2 * OUTLINE_PIXELS) / canvas.height,
    ]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Over the picture just drawn, each layer through its own opacity.
  function drawLabelLayers(frame) {
    if (!frame.overlays?.length) return;
    switchToLabelProgram();
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );
    frame.overlays.forEach((overlay) => drawLabelLayer(frame, overlay));
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
  }

  function drawInto(framebuffer, frame) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, values);
    set.pair("uSize", valuesSize);
    set.flag("uColour", holdsColours);
    set.pair("uMiddle", frame.middle);
    set.pair("uToRight", frame.toRight);
    set.pair("uToTop", frame.toTop);
    set.pair("uWindow", [frame.window.lower, frame.window.upper]);
    set.flag("uInvert", frame.invert);
    set.flag("uSmooth", frame.smooth);
    set.vector("uBackground", frame.background);
    gl.bindVertexArray(triangle);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawLabelLayers(frame);
  }

  return {
    /**
     * The picture to draw from now on.
     *
     * @param {Float32Array} picture Its values, row by row.
     * @param {number} width
     * @param {number} height
     */
    setValues(picture, width, height) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, values);
      const [oldWidth, oldHeight] = valuesSize;
      if (!holdsColours && oldWidth === width && oldHeight === height) {
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          0,
          0,
          width,
          height,
          gl.RED,
          gl.FLOAT,
          picture,
          0,
        );
        return;
      }
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R32F,
        width,
        height,
        0,
        gl.RED,
        gl.FLOAT,
        picture,
        0,
      );
      valuesSize = [width, height];
      holdsColours = false;
    },

    /**
     * A colour picture to draw from now on.
     *
     * @param {Uint8Array | Uint8ClampedArray} colours Red, green and blue
     *   for each pixel in turn, row by row.
     * @param {number} width
     * @param {number} height
     */
    setColours(colours, width, height) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, values);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGB8,
        width,
        height,
        0,
        gl.RGB,
        gl.UNSIGNED_BYTE,
        new Uint8Array(colours.buffer, colours.byteOffset, width * height * 3),
        0,
      );
      valuesSize = [width, height];
      holdsColours = true;
    },

    hasValues: () => valuesSize[0] > 0,

    /**
     * A label layer's cut, to draw over the picture from now on.
     *
     * @param {string} key The layer's name, as the frame's overlays name it.
     * @param {Float32Array} labels A segment's number for each voxel of the
     *   cut, row by row.
     * @param {number} width
     * @param {number} height
     */
    setLabels(key, labels, width, height) {
      const layer = labelLayerOf(key);
      gl.activeTexture(gl.TEXTURE0 + LABELS_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, layer.labels);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R32F,
        width,
        height,
        0,
        gl.RED,
        gl.FLOAT,
        labels,
        0,
      );
      layer.size = [width, height];
      gl.activeTexture(gl.TEXTURE0);
    },

    /**
     * @param {string} key The layer's name.
     * @param {Uint8Array} colours Red, green, blue and opacity for each
     *   segment number in turn, from 0. No opacity hides a segment.
     */
    setLabelColours(key, colours) {
      const layer = labelLayerOf(key);
      gl.activeTexture(gl.TEXTURE0 + COLOURS_UNIT);
      gl.bindTexture(gl.TEXTURE_2D, layer.colours);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        colours.length / 4,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        colours,
        0,
      );
      gl.activeTexture(gl.TEXTURE0);
    },

    /** Let a label layer's textures go. */
    dropLabels(key) {
      const layer = labelLayers.get(key);
      if (!layer) return;
      gl.deleteTexture(layer.labels);
      gl.deleteTexture(layer.colours);
      labelLayers.delete(key);
    },

    /**
     * @param {object} frame Where the cut sits in the picture, its window
     *   and the colour around it (see frameOf in slicePane.js), and
     *   `overlays`: the label layers to draw over it, each
     *   { key, fill, outline }.
     */
    draw(frame) {
      drawInto(null, frame);
    },

    /** Fill the picture with one colour: there is nothing to draw. */
    clear([red, green, blue]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(red, green, blue, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    },

    /**
     * What `frame` draws, read back as rows of pixels from the top. Only
     * right after a draw of the same frame: it reads the canvas.
     *
     * @returns {{ data: Uint8ClampedArray, width: number, height: number }}
     */
    readPicture(frame) {
      const { width, height } = canvas;
      const rowBytes = width * 4;
      const data = new Uint8ClampedArray(rowBytes * height);
      if (pictureBytes.length !== data.length) {
        pictureBytes = new Uint8Array(data.length);
      }
      drawInto(null, frame);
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
      // Browsers allow only so many WebGL contexts: give this one back.
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
