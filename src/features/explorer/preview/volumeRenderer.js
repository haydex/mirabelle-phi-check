/**
 * Draws an exam's preview copy (previewVolume.js) in 3D: a box the size of
 * the scan, with a ray marched through it for every pixel. Two looks: a
 * shaded surface where the values first reach a threshold, and a maximum
 * intensity projection. The curator turns it by dragging and zooms with the
 * wheel (three's OrbitControls). A SEG's segments, when given, show solid in
 * their own colours, with the surface faded over them.
 *
 * It is the Explorer's own and shares nothing with the viewer's rendering:
 * its own WebGL context, given back when the preview closes (`dispose`).
 */
import {
  BackSide,
  BoxGeometry,
  BufferGeometry,
  Color,
  Data3DTexture,
  Float32BufferAttribute,
  GLSL3,
  Group,
  LineBasicMaterial,
  LineSegments,
  LinearFilter,
  Matrix4,
  Mesh,
  NearestFilter,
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

import { describeError } from "@/lib/describeError";
import {
  cappedPixelRatio,
  getGraphicsProfile,
  subscribeGraphics,
} from "@/lib/graphicsQuality";

import { filledSliceFor } from "./previewVolume";

const FIELD_OF_VIEW = 28;
// Where the camera starts: in front of the patient, a little to their left
// and above, so the first look already reads as a solid.
const START_DIRECTION = new Vector3(0.42, 0.22, 1).normalize();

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

// How many segments' colours the shader holds; more share the last.
const SEGMENT_COLORS = 32;

const FRAGMENT_SHADER = /* glsl */ `
  #define SEGMENT_COLORS ${SEGMENT_COLORS}
  // How much of the surface shows over the segments, and how strongly a
  // segment tints the projection.
  #define BODY_FADE 0.3
  #define SEGMENT_TINT 0.55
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
  // The SEG's segments: whether there are any, where they are (smooth, for
  // their surface), and which segment each voxel is in (its colour).
  uniform bool uHasSegments;
  // Graphics quality: steps per voxel, and the longest side counted.
  uniform float uDetail;
  uniform float uMaxVoxels;
  uniform sampler3D uSegmentMask;
  uniform sampler3D uSegmentLabels;
  uniform vec3 uSegmentColors[SEGMENT_COLORS];

  in vec3 vOrigin;
  in vec3 vDirection;
  out vec4 outColor;

  // Enough for a sharp copy crossed corner to corner (see main).
  const int MAX_STEPS = 640;

  float valueAt(vec3 point) {
    return texture(uVolume, point + 0.5).r;
  }

  float segmentAt(vec3 point) {
    return texture(uSegmentMask, point + 0.5).r;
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

  vec3 segmentSlopeAt(vec3 point) {
    vec3 reach = 1.5 / uVoxels;
    return vec3(
      segmentAt(point + vec3(reach.x, 0.0, 0.0)) - segmentAt(point - vec3(reach.x, 0.0, 0.0)),
      segmentAt(point + vec3(0.0, reach.y, 0.0)) - segmentAt(point - vec3(0.0, reach.y, 0.0)),
      segmentAt(point + vec3(0.0, 0.0, reach.z)) - segmentAt(point - vec3(0.0, 0.0, reach.z))
    ) * uVoxels / 3.0;
  }

  // The colour of the segment a ray has just entered. Its smooth edge can lie
  // a little before the first voxel marked, so the look goes a few voxels on.
  vec3 segmentColorAt(vec3 point, vec3 direction) {
    vec3 voxel = direction / uVoxels;
    for (int ahead = 0; ahead < 4; ahead++) {
      float label = texture(uSegmentLabels, point + voxel * float(ahead) + 0.5).r;
      int index = int(label * 255.0 + 0.5);
      if (index > 0) return uSegmentColors[min(index, SEGMENT_COLORS) - 1];
    }
    return uSegmentColors[0];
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
  vec3 shade(vec3 point, vec3 slope, float depth, bool cut, vec3 tint) {
    bool level = cut || dot(slope, slope) < 0.000001;
    vec3 normal = normalize(normalMatrix * (level ? faceAt(point) : -slope));
    vec3 toEye = normalize(-(modelViewMatrix * vec4(point, 1.0)).xyz);
    if (dot(normal, toEye) < 0.0) normal = -normal;
    // A light over the viewer's shoulder, so turning the scan moves the shading.
    vec3 light = normalize(toEye + vec3(0.3, 0.42, 0.1));
    float facing = max(dot(normal, toEye), 0.0);
    float lit = 0.2 + 0.8 * max(dot(normal, light), 0.0);
    float shine = pow(max(dot(normal, normalize(light + toEye)), 0.0), 28.0);
    vec3 color = tint * lit + vec3(0.22) * shine;
    color += uRim * pow(1.0 - facing, 3.0) * 0.55;
    // Further in is a little darker, which separates what overlaps.
    return color * mix(1.0, 0.68, depth);
  }

  // Where along the ray, between before and after, a surface is met.
  float refineValue(vec3 direction, float before, float after) {
    for (int refine = 0; refine < 5; refine++) {
      float middle = 0.5 * (before + after);
      if (valueAt(vOrigin + direction * middle) >= uThreshold) after = middle;
      else before = middle;
    }
    return after;
  }

  float refineSegment(vec3 direction, float before, float after) {
    for (int refine = 0; refine < 5; refine++) {
      float middle = 0.5 * (before + after);
      if (segmentAt(vOrigin + direction * middle) >= 0.5) after = middle;
      else before = middle;
    }
    return after;
  }

  // The surface faded, and the segments solid inside it: each time the ray
  // enters the body a faint layer is laid down, until it meets a segment.
  vec4 throughSegments(vec3 direction, vec2 span, float along, float stride) {
    vec3 color = vec3(0.0);
    float cover = 0.0;
    bool inside = false;
    for (int count = 0; count < MAX_STEPS; count++) {
      if (along > span.y || cover > 0.97) break;
      vec3 point = vOrigin + direction * along;
      float depthShare = (along - span.x) / max(span.y - span.x, 0.0001);
      bool cut = along - span.x < stride * 1.01;
      if (segmentAt(point) >= 0.5) {
        float at = cut ? along : refineSegment(direction, along - stride, along);
        vec3 hit = vOrigin + direction * at;
        vec3 tint = segmentColorAt(hit, direction);
        color += (1.0 - cover) * shade(hit, segmentSlopeAt(hit), depthShare, cut, tint);
        cover = 1.0;
        break;
      }
      bool body = valueAt(point) >= uThreshold;
      if (body && !inside) {
        float at = cut ? along : refineValue(direction, along - stride, along);
        vec3 hit = vOrigin + direction * at;
        float layer = (1.0 - cover) * BODY_FADE;
        color += layer * shade(hit, slopeAt(hit), depthShare, cut, uTint);
        cover += layer;
      }
      inside = body;
      along += stride;
    }
    return vec4(color, cover);
  }

  void main() {
    vec3 direction = normalize(vDirection);
    vec2 span = crossBox(vOrigin, direction);
    span.x = max(span.x, 0.0);
    if (span.x >= span.y) discard;

    // Steps finer than a voxel, but no finer than a 200-voxel side needs:
    // a sharp copy's 256 would cost a third more for no visible gain.
    float longest = min(max(max(uVoxels.x, uVoxels.y), uVoxels.z), uMaxVoxels);
    float stride = 1.0 / (longest * uDetail);
    // A different start for each pixel hides the steps as fine grain.
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    float along = span.x + stride * grain;

    if (uMode == 1) {
      float most = 0.0;
      // The first segment the ray passes through tints the projection.
      bool crossed = false;
      vec3 segmentTint = vec3(0.0);
      for (int count = 0; count < MAX_STEPS; count++) {
        if (along > span.y) break;
        vec3 point = vOrigin + direction * along;
        most = max(most, valueAt(point));
        if (uHasSegments && !crossed && segmentAt(point) >= 0.5) {
          crossed = true;
          segmentTint = segmentColorAt(point, direction);
        }
        along += stride;
      }
      float share = smoothstep(uWindow.x, uWindow.y, most);
      vec3 projected = ramp(share);
      if (crossed) projected = mix(projected, segmentTint, SEGMENT_TINT);
      outColor = vec4(projected, 1.0);
      return;
    }

    if (uHasSegments) {
      vec4 seen = throughSegments(direction, span, along, stride);
      if (seen.a <= 0.0) discard;
      // Over the black background, what isn't covered stays black.
      outColor = vec4(seen.rgb, 1.0);
      return;
    }

    for (int count = 0; count < MAX_STEPS; count++) {
      if (along > span.y) break;
      if (valueAt(vOrigin + direction * along) >= uThreshold) {
        // Halve back to the surface itself.
        float after = refineValue(direction, along - stride, along);
        float depth = (after - span.x) / max(span.y - span.x, 0.0001);
        bool cut = after - span.x < stride * 1.01;
        vec3 hit = vOrigin + direction * after;
        outColor = vec4(shade(hit, slopeAt(hit), depth, cut, uTint), 1.0);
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

// ————— Lines over the picture: the flat views' cuts and the boxes —————

// A box's twelve edges, between shares of the copy's extent (box space runs
// -0.5 to 0.5 along each voxel axis).
function boxEdges(min, max) {
  const corner = (bits) =>
    [0, 1, 2].map((axis) => (bits & (1 << axis) ? max[axis] : min[axis]) - 0.5);
  const edges = [];
  for (let bits = 0; bits < 8; bits += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      if (bits & (1 << axis)) continue;
      edges.push(...corner(bits), ...corner(bits | (1 << axis)));
    }
  }
  return edges;
}

// A cut across voxel axis `axis` at `share`, as a frame round the box.
function cutEdges(axis, share) {
  const [first, second] = [0, 1, 2].filter((other) => other !== axis);
  const point = (a, b) => {
    const at = [0, 0, 0];
    at[axis] = share - 0.5;
    at[first] = a - 0.5;
    at[second] = b - 0.5;
    return at;
  };
  const corners = [point(0, 0), point(1, 0), point(1, 1), point(0, 1)];
  return corners.flatMap((corner, index) => [
    ...corner,
    ...corners[(index + 1) % 4],
  ]);
}

function linesOf(points, color, opacity) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  const material = new LineBasicMaterial({
    color,
    transparent: true,
    opacity,
    // Drawn over the picture: a cut or a box behind the surface still shows.
    depthTest: false,
  });
  const lines = new LineSegments(geometry, material);
  lines.renderOrder = 1;
  return lines;
}

function emptyGroup(group) {
  for (const child of [...group.children]) {
    group.remove(child);
    child.geometry.dispose();
    child.material.dispose();
  }
}

// A byte a voxel, sampled as `filter` does.
function byteTexture(data, [width, height, depth], filter) {
  const texture = new Data3DTexture(data, width, height, depth);
  texture.format = RedFormat;
  texture.type = UnsignedByteType;
  texture.minFilter = filter;
  texture.magFilter = filter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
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
 * @param {boolean} [options.zoom] false: only turning, no zoom or move
 */
export function createVolumeRenderer(
  canvas,
  { onOrientation, zoom = true } = {},
) {
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: "low-power",
  });
  let profile = getGraphicsProfile();
  renderer.setPixelRatio(cappedPixelRatio(profile.pixelRatio));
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
      uHasSegments: { value: false },
      uDetail: { value: profile.volumeDetail },
      uMaxVoxels: { value: profile.volumeVoxels },
      uSegmentMask: { value: null },
      uSegmentLabels: { value: null },
      uSegmentColors: {
        value: Array.from({ length: SEGMENT_COLORS }, () => new Color()),
      },
    },
  });
  const geometry = new BoxGeometry(1, 1, 1);
  const box = new Mesh(geometry, material);
  box.matrixAutoUpdate = false;
  box.visible = false;
  scene.add(box);
  // The flat views' cuts and the boxes, in the box's own space.
  const guides = new Group();
  guides.matrixAutoUpdate = false;
  guides.visible = false;
  scene.add(guides);

  // The shaders are made in the background (the browser's parallel shader
  // compile), and nothing is drawn until they are ready. Made on the first
  // draw instead, they held the page up for a quarter of a second on an
  // M2 Max, and longer on older graphics cards. Every cut and box shares the
  // shader of this line, kept out of the scene so it is never drawn.
  let shadersReady = false;
  const shaderLine = linesOf([0, 0, 0, 0, 0, 0], "#000000", 1);
  Promise.all([
    renderer.compileAsync(scene, camera),
    renderer.compileAsync(shaderLine, camera, scene),
  ])
    .catch((error) => {
      console.warn(
        "[volumeRenderer] shaders not made ahead:",
        describeError(error),
      );
    })
    .finally(() => {
      shadersReady = true;
      requestDraw();
    });

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.rotateSpeed = 0.9;
  controls.zoomSpeed = 0.9;
  controls.autoRotateSpeed = 2.2;
  // On a card the wheel scrolls the page, and a right drag does nothing.
  controls.enableZoom = zoom;
  controls.enablePan = zoom;

  let texture = null;
  let bytes = null;
  let segmentTextures = [];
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

  let lastDrawn = 0;
  let sharpTimer = 0;
  let dragging = false;

  // While the picture moves it is drawn with fewer pixels; once it rests,
  // it is drawn sharp again.
  function applyRatio(cap) {
    const ratio = cappedPixelRatio(cap);
    if (renderer.getPixelRatio() === ratio) return;
    const size = renderer.getSize(new Vector2());
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
  }

  function sharpenLater() {
    clearTimeout(sharpTimer);
    sharpTimer = setTimeout(() => {
      if (disposed || controls.autoRotate || dragging) return;
      applyRatio(profile.pixelRatio);
      requestDraw();
    }, 180);
  }

  function draw(now = performance.now()) {
    frame = 0;
    if (disposed || !shadersReady) return;
    // Turning by itself is held to the profile's frame rate.
    if (
      controls.autoRotate &&
      !dragging &&
      now - lastDrawn < 1000 / profile.fps - 2
    ) {
      requestDraw();
      return;
    }
    // Turning by itself goes by the time passed, so a capped frame rate
    // doesn't slow it down.
    const seconds = lastDrawn ? Math.min(0.1, (now - lastDrawn) / 1000) : 0;
    lastDrawn = now;
    const moved = controls.update(seconds);
    const moving = moved || controls.autoRotate || dragging;
    applyRatio(moving ? profile.movingRatio : profile.pixelRatio);
    renderer.render(scene, camera);
    reportOrientation();
    // Easing after a drag, or turning by itself, wants another frame.
    if (moved || controls.autoRotate) requestDraw();
    else sharpenLater();
  }

  function requestDraw() {
    if (!frame && !disposed) frame = requestAnimationFrame(draw);
  }

  const onStart = () => {
    dragging = true;
  };
  const onEnd = () => {
    dragging = false;
    requestDraw();
  };
  controls.addEventListener("start", onStart);
  controls.addEventListener("end", onEnd);

  const stopFollowingGraphics = subscribeGraphics(() => {
    profile = getGraphicsProfile();
    material.uniforms.uDetail.value = profile.volumeDetail;
    material.uniforms.uMaxVoxels.value = profile.volumeVoxels;
    applyRatio(profile.pixelRatio);
    requestDraw();
  });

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
    guides.matrix.copy(box.matrix);
    guides.matrixWorldNeedsUpdate = true;
    const radius = 0.5 * Math.hypot(...extent.map((side) => side / largest));
    const halfAngle = (FIELD_OF_VIEW * Math.PI) / 360;
    return (radius / Math.sin(halfAngle)) * 1.04;
  }

  return {
    /**
     * Show a preview copy, or show it again with more of its slices in. The
     * view is kept unless the copy is a different scan's; `sameScan` says a
     * copy of another size is still the scan on screen (its sharper copy).
     */
    setVolume(volume, { sameScan = false } = {}) {
      const [width, height, depth] = volume.size;
      const length = width * height * depth;
      const resized = !texture || bytes.length !== length;
      const isNewScan = resized && !sameScan;
      if (resized) {
        texture?.dispose();
        bytes = new Uint8Array(length);
        texture = byteTexture(bytes, volume.size, LinearFilter);
        material.uniforms.uVolume.value = texture;
        material.uniforms.uVoxels.value.set(width, height, depth);
      }
      textureBytes(volume, bytes);
      texture.needsUpdate = true;
      const distance = shapeBox(volume);
      box.visible = true;
      guides.visible = true;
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
      guides.visible = false;
      requestDraw();
    },

    /**
     * Lines over the picture: each flat view's cut (`cuts`: its voxel axis,
     * the share it is at, and its colour) and the boxes it outlines
     * (`boxes`: `min`, `max` as shares of each voxel axis, and `color`).
     */
    setGuides({ cuts = [], boxes = [] }) {
      emptyGroup(guides);
      for (const cut of cuts) {
        guides.add(linesOf(cutEdges(cut.axis, cut.share), cut.color, 0.75));
      }
      for (const outline of boxes) {
        guides.add(
          linesOf(boxEdges(outline.min, outline.max), outline.color, 0.95),
        );
      }
      guides.visible = box.visible;
      requestDraw();
    },

    /**
     * A SEG's segments on the copy shown (previewSegments' segLabelsFor:
     * `labels`, a byte a voxel, and `colors`), or null for none.
     */
    setSegments(segments) {
      for (const made of segmentTextures) made.dispose();
      segmentTextures = [];
      const { uniforms } = material;
      uniforms.uHasSegments.value = Boolean(segments);
      uniforms.uSegmentMask.value = null;
      uniforms.uSegmentLabels.value = null;
      if (segments) {
        const { labels, colors, volume } = segments;
        const mask = labels.map((label) => (label ? 255 : 0));
        const maskTexture = byteTexture(mask, volume.size, LinearFilter);
        const labelTexture = byteTexture(labels, volume.size, NearestFilter);
        segmentTextures = [maskTexture, labelTexture];
        uniforms.uSegmentMask.value = maskTexture;
        uniforms.uSegmentLabels.value = labelTexture;
        uniforms.uSegmentColors.value.forEach((color, index) => {
          const [red, green, blue] = colors[Math.min(index, colors.length - 1)];
          color.setRGB(red, green, blue);
        });
      }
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
      clearTimeout(sharpTimer);
      stopFollowingGraphics();
      controls.removeEventListener("change", requestDraw);
      controls.removeEventListener("start", onStart);
      controls.removeEventListener("end", onEnd);
      controls.dispose();
      emptyGroup(guides);
      shaderLine.geometry.dispose();
      shaderLine.material.dispose();
      texture?.dispose();
      for (const made of segmentTextures) made.dispose();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      // Browsers allow only so many WebGL contexts, and the viewer needs its
      // own: this one is given back at once.
      renderer.forceContextLoss();
    },
  };
}
