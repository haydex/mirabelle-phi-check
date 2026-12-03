/**
 * The shapes the native 3D pane draws before the volume: a mask box's edges
 * (lines) and a SEG's segments (surfaces).
 *
 * They are drawn into a picture of their own, with how deep each pixel lies.
 * The ray march reads both: a ray stops at a shape, so the volume in front
 * covers it, air lets it through, and the volume behind it isn't drawn. That
 * is how Cornerstone's 3D pane treats geometry too.
 */
import { linkProgram, newTexture, uniformsOf } from "../gl/glHelpers";
import { SHAPE_FRAGMENT_SHADER, SHAPE_VERTEX_SHADER } from "./rayMarchShader";

const POSITION = 0;
const NORMAL = 1;
// For a shape with no normals of its own (a line): any direction will do.
const NO_NORMAL = [0, 0, 1];
const UNLIT = Object.freeze({
  ambient: 1,
  diffuse: 0,
  specular: 0,
  specularPower: 1,
});

export const SHAPE_MODES = Object.freeze({
  lines: "lines",
  surface: "surface",
});

/**
 * @param {WebGL2RenderingContext} gl
 */
export function createShapePass(gl) {
  const program = linkProgram(gl, SHAPE_VERTEX_SHADER, SHAPE_FRAGMENT_SHADER, [
    "aPosition",
    "aNormal",
  ]);
  const set = uniformsOf(gl, program);
  const shapes = new Map();
  let target = null;

  function fillBuffer(kind, data) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(kind, buffer);
    gl.bufferData(kind, data, gl.STATIC_DRAW);
    return buffer;
  }

  function vertexInput(place, data) {
    const buffer = fillBuffer(gl.ARRAY_BUFFER, data);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0);
    return buffer;
  }

  function release(shape) {
    shape.buffers.forEach((buffer) => gl.deleteBuffer(buffer));
    gl.deleteVertexArray(shape.vertexArray);
  }

  // The picture and depths the shapes are drawn into, at the frame's size.
  function targetOf(width, height) {
    if (!target) {
      target = {
        colours: newTexture(gl, gl.TEXTURE_2D, gl.NEAREST),
        depths: newTexture(gl, gl.TEXTURE_2D, gl.NEAREST),
        framebuffer: gl.createFramebuffer(),
        width: 0,
        height: 0,
      };
    }
    if (target.width === width && target.height === height) return target;

    gl.bindTexture(gl.TEXTURE_2D, target.colours);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.bindTexture(gl.TEXTURE_2D, target.depths);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.DEPTH_COMPONENT24,
      width,
      height,
      0,
      gl.DEPTH_COMPONENT,
      gl.UNSIGNED_INT,
      null,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      target.colours,
      0,
    );
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_2D,
      target.depths,
      0,
    );
    target.width = width;
    target.height = height;
    return target;
  }

  function drawShape(shape) {
    const { ambient, diffuse, specular, specularPower } = shape.shading;
    set.vector("uColour", shape.colour);
    set.flag("uLit", shape.mode === SHAPE_MODES.surface);
    set.four("uShading", [ambient, diffuse, specular, specularPower]);
    gl.bindVertexArray(shape.vertexArray);
    if (shape.mode === SHAPE_MODES.lines) {
      gl.drawArrays(gl.LINES, 0, shape.count);
    } else {
      gl.drawElements(gl.TRIANGLES, shape.count, gl.UNSIGNED_INT, 0);
    }
  }

  return {
    /**
     * Add a shape, or replace the one with this key.
     *
     * @param {string} key
     * @param {object} shape
     * @param {string} shape.mode One of SHAPE_MODES.
     * @param {Float32Array} shape.positions Patient positions, three numbers
     *   each: a line's two ends in turn, or a surface's corners.
     * @param {Float32Array} [shape.normals] A surface's direction at each
     *   corner.
     * @param {Uint32Array} [shape.triangles] A surface's triangles, as three
     *   corner numbers each.
     */
    setShape(key, { mode, positions, normals, triangles }) {
      const previous = shapes.get(key);
      if (previous) release(previous);
      const vertexArray = gl.createVertexArray();
      gl.bindVertexArray(vertexArray);
      const buffers = [vertexInput(POSITION, positions)];
      if (normals) buffers.push(vertexInput(NORMAL, normals));
      else gl.vertexAttrib3f(NORMAL, ...NO_NORMAL);
      if (triangles) {
        buffers.push(fillBuffer(gl.ELEMENT_ARRAY_BUFFER, triangles));
      }
      gl.bindVertexArray(null);
      shapes.set(key, {
        mode,
        vertexArray,
        buffers,
        count: triangles ? triangles.length : positions.length / 3,
        colour: previous?.colour ?? [1, 1, 1],
        visible: previous?.visible ?? true,
        shading: previous?.shading ?? UNLIT,
      });
    },

    /** Change how a shape looks. Nothing is uploaded. */
    styleShape(key, { colour, visible, shading }) {
      const shape = shapes.get(key);
      if (!shape) return;
      if (colour) shape.colour = [...colour];
      if (visible !== undefined) shape.visible = visible;
      if (shading) shape.shading = shading;
    },

    removeShape(key) {
      const shape = shapes.get(key);
      if (!shape) return;
      release(shape);
      shapes.delete(key);
    },

    /** Take every shape away. */
    clear() {
      shapes.forEach(release);
      shapes.clear();
    },

    hasVisible() {
      for (const shape of shapes.values()) if (shape.visible) return true;
      return false;
    },

    /**
     * Draw the visible shapes into their own picture.
     *
     * @param {number} width
     * @param {number} height
     * @param {object} view
     * @param {number[][]} view.toPicture Three rows that take a patient
     *   position to the picture's x, y and depth.
     * @param {number[]} view.viewer The direction to the viewer.
     * @param {number[]} shift How far this frame's rays are shifted within
     *   the pixel, in picture units: the shapes shift with them.
     * @returns {{ colours: WebGLTexture, depths: WebGLTexture }}
     */
    draw(width, height, { toPicture, viewer }, shift) {
      const { framebuffer, colours, depths } = targetOf(width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.viewport(0, 0, width, height);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.useProgram(program);
      toPicture.forEach((row, index) => set.four(`uToPicture[${index}]`, row));
      set.vector("uViewer", viewer);
      set.pair("uPictureShift", shift);
      for (const shape of shapes.values()) {
        if (shape.visible) drawShape(shape);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
      return { colours, depths };
    },
  };
}
