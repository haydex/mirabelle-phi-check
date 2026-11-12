/**
 * Draws an exam's preview copy (previewVolume.js) in 3D: a box the size of
 * the scan, with a ray marched through it for every pixel. Two looks: a
 * shaded surface where the values first reach a threshold, and a maximum
 * intensity projection. The curator turns it by dragging and zooms with the
 * wheel (three's OrbitControls).
 *
 * It is the Explorer's own and shares nothing with the viewer's rendering:
 * its own WebGL context, given back when the preview closes (`dispose`).
 */
import {
  BackSide,
  BoxGeometry,
  Color,
  Data3DTexture,
  GLSL3,
  LinearFilter,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

import { filledSliceFor } from "./previewVolume";

const FIELD_OF_VIEW = 28;
// Where the camera starts: in front of the patient, a little to their left
// and above, so the first look already reads as a solid.
const START_DIRECTION = new Vector3(0.42, 0.22, 1).normalize();
const MAX_PIXEL_RATIO = 2;

export const MODES = Object.freeze({ surface: 0, mip: 1 });

/**
 * The colours a preview can be drawn in. `tint` is the surface's own colour
 * and `rim` the light along its edges; `map` picks the projection's ramp in
 * the shader (0 grey, 1 ice, 2 hot).
 */
export const PALETTES = Object.freeze({
  natural: { label: "Natural", tint: "#efe4cf", rim: "#9fd9ff", map: 0 },
  glow: { label: "Glow", tint: "#6fe3ea", rim: "#d8ffff", map: 1 },
  heat: { label: "Heat", tint: "#ffb169", rim: "#fff1c9", map: 2 },
  violet: { label: "Violet", tint: "#c3a6ff", rim: "#f3e8ff", map: 3 },
});

const VERTEX_SHADER = /* glsl */ `
  out vec3 vOrigin;
  out vec3 vDirection;

  void main() {
    // The camera and the ray, in the box's own space (-0.5 to 0.5 a side).
    vOrigin = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
    vDirection = position - vOrigin;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;
  precision highp sampler3D;

  uniform mat4 modelViewMatrix;
  uniform mat3 normalMatrix;
  uniform sampler3D uVolume;
  uniform vec3 uVoxels;
  uniform float uThreshold;
  uniform vec2 uWindow;
  uniform int uMode;
  uniform int uMap;
  uniform vec3 uTint;
  uniform vec3 uRim;

  in vec3 vOrigin;
  in vec3 vDirection;
  out vec4 outColor;

  const int MAX_STEPS = 420;

  float valueAt(vec3 point) {
    return texture(uVolume, point + 0.5).r;
  }

  // Where the ray enters and leaves the box.
  vec2 crossBox(vec3 origin, vec3 direction) {
    vec3 rate = 1.0 / direction;
    vec3 near = (vec3(-0.5) - origin) * rate;
    vec3 far = (vec3(0.5) - origin) * rate;
    vec3 first = min(near, far);
    vec3 last = max(near, far);
    return vec2(
      max(max(first.x, first.y), first.z),
      min(min(last.x, last.y), last.z)
    );
  }

  // Which way the values rise at a point: the surface faces the other way.
  // Measured a voxel and a half to each side, which smooths the steps a
  // coarse copy would otherwise show as facets.
  vec3 slopeAt(vec3 point) {
    vec3 reach = 1.5 / uVoxels;
    return vec3(
      valueAt(point + vec3(reach.x, 0.0, 0.0)) - valueAt(point - vec3(reach.x, 0.0, 0.0)),
      valueAt(point + vec3(0.0, reach.y, 0.0)) - valueAt(point - vec3(0.0, reach.y, 0.0)),
      valueAt(point + vec3(0.0, 0.0, reach.z)) - valueAt(point - vec3(0.0, 0.0, reach.z))
    ) * uVoxels / 3.0;
  }

  vec3 ramp(float share) {
    if (uMap == 1) {
      return mix(vec3(0.0, 0.05, 0.08), vec3(0.45, 0.93, 0.96), share)
        + vec3(0.55, 0.12, 0.1) * smoothstep(0.7, 1.0, share);
    }
    if (uMap == 2) {
      return clamp(vec3(share * 3.0, share * 3.0 - 1.0, share * 3.0 - 2.0), 0.0, 1.0);
    }
    if (uMap == 3) {
      return mix(vec3(0.05, 0.02, 0.12), vec3(0.78, 0.66, 1.0), share)
        + vec3(0.22, 0.34, 0.0) * smoothstep(0.75, 1.0, share);
    }
    return vec3(share);
  }

  // The face of the box a point lies on, pointing out of it.
  vec3 faceAt(vec3 point) {
    vec3 away = abs(point);
    if (away.x >= away.y && away.x >= away.z) return vec3(sign(point.x), 0.0, 0.0);
    if (away.y >= away.z) return vec3(0.0, sign(point.y), 0.0);
    return vec3(0.0, 0.0, sign(point.z));
  }

  // With cut, the ray met the surface as it entered the box: the scan ends
  // there, inside a body, so what shows is the flat face of the box.
  vec3 shade(vec3 point, float depth, bool cut) {
    vec3 slope = slopeAt(point);
    bool level = cut || dot(slope, slope) < 0.000001;
    vec3 normal = normalize(normalMatrix * (level ? faceAt(point) : -slope));
    vec3 toEye = normalize(-(modelViewMatrix * vec4(point, 1.0)).xyz);
    if (dot(normal, toEye) < 0.0) normal = -normal;
    // A light over the viewer's shoulder, so turning the scan moves the shading.
    vec3 light = normalize(toEye + vec3(0.3, 0.42, 0.1));
    float facing = max(dot(normal, toEye), 0.0);
    float lit = 0.2 + 0.8 * max(dot(normal, light), 0.0);
    float shine = pow(max(dot(normal, normalize(light + toEye)), 0.0), 28.0);
    vec3 color = uTint * lit + vec3(0.22) * shine;
    color += uRim * pow(1.0 - facing, 3.0) * 0.55;
    // Further in is a little darker, which separates what overlaps.
    return color * mix(1.0, 0.68, depth);
  }

  void main() {
    vec3 direction = normalize(vDirection);
    vec2 span = crossBox(vOrigin, direction);
    span.x = max(span.x, 0.0);
    if (span.x >= span.y) discard;

    float longest = max(max(uVoxels.x, uVoxels.y), uVoxels.z);
    float stride = 1.0 / (longest * 1.6);
    // A different start for each pixel hides the steps as fine grain.
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    float along = span.x + stride * grain;

    if (uMode == 1) {
      float most = 0.0;
      for (int count = 0; count < MAX_STEPS; count++) {
        if (along > span.y) break;
        most = max(most, valueAt(vOrigin + direction * along));
        along += stride;
      }
      float share = smoothstep(uWindow.x, uWindow.y, most);
      outColor = vec4(ramp(share), 1.0);
      return;
    }

    for (int count = 0; count < MAX_STEPS; count++) {
      if (along > span.y) break;
      if (valueAt(vOrigin + direction * along) >= uThreshold) {
        // Halve back to the surface itself.
        float before = along - stride;
        float after = along;
        for (int refine = 0; refine < 5; refine++) {
          float middle = 0.5 * (before + after);
          if (valueAt(vOrigin + direction * middle) >= uThreshold) after = middle;
          else before = middle;
        }
        float depth = (after - span.x) / max(span.y - span.x, 0.0001);
        bool cut = after - span.x < stride * 1.01;
        outColor = vec4(shade(vOrigin + direction * after, depth, cut), 1.0);
        return;
      }
      along += stride;
    }
    discard;
  }
`;

// Patient space (LPS: left, posterior, superior) to the scene's (x to the
// viewer's right, y up, z towards the viewer). Looking at the patient from
// the front, their left is on the viewer's right and their head is up.
const toScene = ([left, posterior, superior]) =>
  new Vector3(left, superior, -posterior);

// The letter for the patient direction a scene direction points along.
function directionLetter(direction) {
  const towards = [
    [direction.x, "L", "R"],
    [-direction.z, "P", "A"],
    [direction.y, "S", "I"],
  ];
  const [amount, positive, negative] = towards.reduce((best, axis) =>
    Math.abs(axis[0]) > Math.abs(best[0]) ? axis : best,
  );
  return amount >= 0 ? positive : negative;
}

/** The copy's values as the texture's bytes, 0 to 255 across its range. */
function textureBytes(volume, bytes) {
  const [width, height, depth] = volume.size;
  const sliceLength = width * height;
  const [low, high] = volume.range;
  const perLevel = 255 / (high - low || 1);
  for (let slice = 0; slice < depth; slice += 1) {
    const from = filledSliceFor(volume.filled, slice);
    const target = slice * sliceLength;
    if (from < 0) {
      bytes.fill(0, target, target + sliceLength);
      continue;
    }
    const source = from * sliceLength;
    for (let index = 0; index < sliceLength; index += 1) {
      const level = (volume.values[source + index] - low) * perLevel;
      bytes[target + index] = level < 0 ? 0 : level > 255 ? 255 : level;
    }
  }
  return bytes;
}

/**
 * Start drawing into `canvas`. Throws if the browser can't give a WebGL 2
 * context. `onOrientation({ left, right, top, bottom })` is told which
 * patient direction each edge of the picture faces, whenever that changes.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} [options]
 * @param {(edges: object) => void} [options.onOrientation]
 */
export function createVolumeRenderer(canvas, { onOrientation } = {}) {
  const renderer = new WebGLRenderer({ canvas, antialias: false });
  renderer.setPixelRatio(
    Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
  );
  renderer.setClearColor(new Color("#000000"), 1);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.01, 50);
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    side: BackSide,
    uniforms: {
      uVolume: { value: null },
      uVoxels: { value: new Vector3(1, 1, 1) },
      uThreshold: { value: 0.3 },
      uWindow: { value: new Vector2(0.05, 0.9) },
      uMode: { value: MODES.surface },
      uMap: { value: 0 },
      uTint: { value: new Color(PALETTES.natural.tint) },
      uRim: { value: new Color(PALETTES.natural.rim) },
    },
  });
  const geometry = new BoxGeometry(1, 1, 1);
  const box = new Mesh(geometry, material);
  box.matrixAutoUpdate = false;
  box.visible = false;
  scene.add(box);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.rotateSpeed = 0.9;
  controls.zoomSpeed = 0.9;
  controls.autoRotateSpeed = 2.2;

  let texture = null;
  let bytes = null;
  let fitDistance = 4;
  let frame = 0;
  let disposed = false;
  let edges = "";

  function reportOrientation() {
    if (!onOrientation) return;
    const right = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const next = {
      right: directionLetter(right),
      left: directionLetter(right.clone().negate()),
      top: directionLetter(up),
      bottom: directionLetter(up.clone().negate()),
    };
    const key = Object.values(next).join("");
    if (key === edges) return;
    edges = key;
    onOrientation(next);
  }

  function draw() {
    frame = 0;
    if (disposed) return;
    const moved = controls.update();
    renderer.render(scene, camera);
    reportOrientation();
    // Easing after a drag, or turning by itself, wants another frame.
    if (moved || controls.autoRotate) requestDraw();
  }

  function requestDraw() {
    if (!frame && !disposed) frame = requestAnimationFrame(draw);
  }

  controls.addEventListener("change", requestDraw);

  function placeCamera() {
    camera.position.copy(START_DIRECTION).multiplyScalar(fitDistance);
    camera.up.set(0, 1, 0);
    controls.target.set(0, 0, 0);
    controls.minDistance = fitDistance * 0.3;
    controls.maxDistance = fitDistance * 3;
    camera.lookAt(0, 0, 0);
    controls.update();
  }

  // The box takes the scan's shape and the way it lies in the patient.
  function shapeBox(volume) {
    const extent = volume.size.map(
      (count, axis) => count * volume.spacing[axis],
    );
    const largest = Math.max(...extent);
    const sides = volume.axes.map((axis, index) =>
      toScene(axis).multiplyScalar(extent[index] / largest),
    );
    box.matrix.copy(new Matrix4().makeBasis(sides[0], sides[1], sides[2]));
    box.matrixWorldNeedsUpdate = true;
    const radius = 0.5 * Math.hypot(...extent.map((side) => side / largest));
    const halfAngle = (FIELD_OF_VIEW * Math.PI) / 360;
    return (radius / Math.sin(halfAngle)) * 1.04;
  }

  return {
    /**
     * Show a preview copy, or show it again with more of its slices in. The
     * view is kept unless the copy is a different scan's.
     */
    setVolume(volume) {
      const [width, height, depth] = volume.size;
      const length = width * height * depth;
      const isNewScan = !texture || bytes.length !== length;
      if (isNewScan) {
        texture?.dispose();
        bytes = new Uint8Array(length);
        texture = new Data3DTexture(bytes, width, height, depth);
        texture.format = RedFormat;
        texture.type = UnsignedByteType;
        texture.minFilter = LinearFilter;
        texture.magFilter = LinearFilter;
        texture.unpackAlignment = 1;
        material.uniforms.uVolume.value = texture;
        material.uniforms.uVoxels.value.set(width, height, depth);
      }
      textureBytes(volume, bytes);
      texture.needsUpdate = true;
      const distance = shapeBox(volume);
      box.visible = true;
      // The shape settles as slices arrive; the view follows until then.
      if (isNewScan || Math.abs(distance - fitDistance) > 1e-3) {
        const zoom = isNewScan
          ? 1
          : camera.position.length() / (fitDistance || 1);
        fitDistance = distance;
        if (isNewScan) placeCamera();
        else camera.position.setLength(fitDistance * zoom);
        controls.minDistance = fitDistance * 0.3;
        controls.maxDistance = fitDistance * 3;
      }
      requestDraw();
    },

    /** Empty the picture (no exam chosen). */
    clear() {
      box.visible = false;
      requestDraw();
    },

    /**
     * @param {object} style
     * @param {"surface" | "mip"} style.mode
     * @param {number} style.threshold 0 to 1 across the copy's range
     * @param {number} style.brightness 0 to 1: how soon the projection whitens
     * @param {keyof PALETTES} style.palette
     */
    setStyle({ mode, threshold, brightness, palette }) {
      const colours = PALETTES[palette] ?? PALETTES.natural;
      material.uniforms.uMode.value = MODES[mode] ?? MODES.surface;
      material.uniforms.uThreshold.value = threshold;
      material.uniforms.uWindow.value.set(0.04, 1.02 - 0.9 * brightness);
      material.uniforms.uMap.value = colours.map;
      material.uniforms.uTint.value.set(colours.tint);
      material.uniforms.uRim.value.set(colours.rim);
      requestDraw();
    },

    setAutoRotate(turning) {
      controls.autoRotate = turning;
      requestDraw();
    },

    resetView() {
      placeCamera();
      requestDraw();
    },

    /** Zoom by a factor: below 1 comes closer. */
    zoomBy(factor) {
      const distance = Math.min(
        controls.maxDistance,
        Math.max(controls.minDistance, camera.position.length() * factor),
      );
      camera.position.setLength(distance);
      requestDraw();
    },

    /** Turn about the patient's long axis, in degrees. */
    turnBy(degrees) {
      camera.position.applyAxisAngle(
        new Vector3(0, 1, 0),
        (degrees * Math.PI) / 180,
      );
      requestDraw();
    },

    resize(width, height) {
      if (width < 1 || height < 1) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      // Sizing clears the canvas, so it's drawn again at once: a frame later
      // would show as a flash of black while the panel is dragged wider.
      cancelAnimationFrame(frame);
      draw();
    },

    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      controls.removeEventListener("change", requestDraw);
      controls.dispose();
      texture?.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      // Browsers allow only so many WebGL contexts, and the viewer needs its
      // own: this one is given back at once.
      renderer.forceContextLoss();
    },
  };
}
