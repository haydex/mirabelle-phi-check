/**
 * The few WebGL 2 steps both of the native 3D pane's passes need: building a
 * shader program, naming its uniforms and making a texture.
 */

/** The native renderer can't start or can't hold this volume. */
export class NativeRendererError extends Error {
  constructor(message) {
    super(message);
    this.name = "NativeRendererError";
  }
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new NativeRendererError(`The 3D shader didn't compile: ${log}`);
  }
  return shader;
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {string} vertexSource
 * @param {string} fragmentSource
 * @param {string[]} [attributes] Vertex inputs, numbered in this order.
 * @throws {NativeRendererError} when a shader doesn't compile or link.
 */
export function linkProgram(gl, vertexSource, fragmentSource, attributes = []) {
  const program = gl.createProgram();
  const shaders = [
    compileShader(gl, gl.VERTEX_SHADER, vertexSource),
    compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource),
  ];
  shaders.forEach((shader) => gl.attachShader(program, shader));
  attributes.forEach((name, index) =>
    gl.bindAttribLocation(program, index, name),
  );
  gl.linkProgram(program);
  shaders.forEach((shader) => gl.deleteShader(shader));
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new NativeRendererError(`The 3D shader didn't link: ${log}`);
  }
  return program;
}

/**
 * Sets a program's uniforms by name, looking each place up once. The program
 * has to be the one in use when a value is set.
 */
export function uniformsOf(gl, program) {
  const places = new Map();
  const placeOf = (name) => {
    if (!places.has(name)) {
      places.set(name, gl.getUniformLocation(program, name));
    }
    return places.get(name);
  };
  return {
    number: (name, value) => gl.uniform1f(placeOf(name), value),
    whole: (name, value) => gl.uniform1i(placeOf(name), value),
    flag: (name, value) => gl.uniform1i(placeOf(name), value ? 1 : 0),
    pair: (name, [x, y]) => gl.uniform2f(placeOf(name), x, y),
    vector: (name, [x, y, z]) => gl.uniform3f(placeOf(name), x, y, z),
    four: (name, [x, y, z, w]) => gl.uniform4f(placeOf(name), x, y, z, w),
  };
}

/** A new texture, bound, that isn't repeated past its edges. */
export function newTexture(gl, target, filter) {
  const texture = gl.createTexture();
  gl.bindTexture(target, texture);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (target === gl.TEXTURE_3D) {
    gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  }
  return texture;
}
