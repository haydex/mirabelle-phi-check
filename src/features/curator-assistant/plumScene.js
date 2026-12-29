// The assistant's 3D mirabelle: the Blender model in src/assets/mirabelle-plum.glb
// drawn with three.js on its own small canvas. It never reads exam or patient data.
import {
  Box3,
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  LatheGeometry,
  Matrix3,
  Mesh,
  NeutralToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const modelUrl = new URL("../../assets/mirabelle-plum.glb", import.meta.url)
  .href;

/**
 * The canvas is this many times the launcher's size, so the plum's body fills
 * about nine tenths of the launcher and the stem has room at every rotation.
 * AssistantLauncher.css and the poster image are framed with the same number.
 */
export const PLUM_CANVAS_SCALE = 1.4;

// A long lens, as in product photography: little distortion on a round fruit.
const FIELD_OF_VIEW = 22;
const FRAME_MARGIN = 1.03;

// The model's textures are 4096 px. At the largest launcher on a 3x screen one
// texel of a 2048 px copy still covers less than one screen pixel, so the
// picture is the same and the graphics memory is 67 MB instead of 268 MB.
const MAX_TEXTURE_SIZE = 2048;

// Draw at twice the screen's density (edges and speckles stay crisp while the
// plum turns), up to these limits.
const SUPERSAMPLING = 2;
const MAX_PIXEL_RATIO = 4;
const MAX_CANVAS_PIXELS = 1280;

// Stem up, tipped toward the viewer, turned to show the cleft and the blush.
const RESTING_PITCH = 0.3;
const RESTING_YAW = 0.55;

const INTRO_TURN_MS = 1500;
const SPIN_MS = 520;
// A released drag keeps turning and loses 63% of its speed in this time.
const GLIDE_FADE_MS = 340;
const GLIDE_STOP_SPEED = 0.00015; // radians per millisecond

const SCREEN_UP = new Vector3(0, 1, 0);
const SCREEN_RIGHT = new Vector3(1, 0, 0);

// The stone the model doesn't have, as parts of the body's size: a mirabelle's
// is about half the fruit's height, a third of its width and flatter still.
const STONE_LENGTH = 0.5;
const STONE_WIDTH = 0.34;
const STONE_THICKNESS = 0.24;
const STONE_PROFILE_STEPS = 40;
const STONE_SEGMENTS = 48;
// The kernel inside the stone's shell, as a part of the stone's size.
const KERNEL_SCALE = 0.62;

// See-through: the skin keeps this much of its cover where it faces the
// viewer, and all of it at the rim, so the plum keeps its outline.
const SEE_THROUGH_COVER = 0.28;

/**
 * The X-ray view's materials, colours as on a lightbox: the skin a dark film
 * with a bright rim, the stone bone white, the stem a little dimmer.
 * `edgeWidth` is how quickly the rim colour gives way to the core's.
 */
const XRAY_LOOKS = Object.freeze({
  skin: {
    core: "#0e1c2b",
    edge: "#b9dcff",
    coreAlpha: 0.84,
    edgeAlpha: 1,
    edgeWidth: 2.6,
  },
  // The shell shows as a bright outline round a fainter middle, where the
  // kernel shows through.
  stone: {
    core: "#c9dbee",
    edge: "#ffffff",
    coreAlpha: 0.5,
    edgeAlpha: 1,
    edgeWidth: 1.3,
  },
  kernel: {
    core: "#eef5ff",
    edge: "#7f9fc2",
    coreAlpha: 0.85,
    edgeAlpha: 0.35,
    edgeWidth: 1.2,
  },
  stem: {
    core: "#d6e6f5",
    edge: "#6d93ba",
    coreAlpha: 1,
    edgeAlpha: 1,
    edgeWidth: 1.4,
  },
});

/**
 * The logo's golds. In linear RGB this takes the model's pale skin #F3CE5D to
 * #F7C948, its mid tone #EEAE41 to #F5B31E and its blush #E18F3F to #E8961A.
 * Fitted by least squares and held near the identity, so the speckles and the
 * cleft keep their relation to the skin around them.
 */
const GOLD_GRADE = new Matrix3().set(
  1.0816,
  -0.0455,
  -0.0178,
  0.0556,
  0.9068,
  -0.043,
  -0.0344,
  -0.0235,
  0.997,
);

function materialsOf(material) {
  return Array.isArray(material) ? material : [material];
}

function meshesOf(root) {
  const meshes = [];
  root.traverse((object) => {
    if (object.isMesh) meshes.push(object);
  });
  return meshes;
}

function texturesOf(material) {
  return Object.values(material).filter((value) => value?.isTexture);
}

/** Everything the model holds on the graphics card, for one release. */
function resourcesOf(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  for (const mesh of meshesOf(root)) {
    geometries.add(mesh.geometry);
    for (const material of materialsOf(mesh.material)) {
      materials.add(material);
      texturesOf(material).forEach((texture) => textures.add(texture));
    }
  }
  return { geometries, materials, textures };
}

function disposeResources(resources) {
  resources.geometries.forEach((geometry) => geometry.dispose());
  resources.materials.forEach((material) => material.dispose());
  resources.textures.forEach((texture) => {
    texture.dispose();
    texture.image?.close?.();
  });
}

function boundingSphereOf(mesh) {
  mesh.geometry.computeBoundingSphere();
  return mesh.geometry.boundingSphere.clone().applyMatrix4(mesh.matrixWorld);
}

/** The body is the largest mesh; the plum turns about its centre. */
function bodyOf(meshes) {
  return meshes.reduce((largest, mesh) =>
    boundingSphereOf(mesh).radius > boundingSphereOf(largest).radius
      ? mesh
      : largest,
  );
}

/** The farthest any point of the model gets from the centre it turns about. */
function reachFrom(center, meshes) {
  const point = new Vector3();
  let farthest = 0;
  for (const mesh of meshes) {
    const positions = mesh.geometry.getAttribute("position");
    for (let index = 0; index < positions.count; index += 1) {
      point
        .fromBufferAttribute(positions, index)
        .applyMatrix4(mesh.matrixWorld);
      farthest = Math.max(farthest, point.distanceToSquared(center));
    }
  }
  return Math.sqrt(farthest);
}

/**
 * Put the model in a pivot at the body's centre, so it turns in place.
 *
 * @returns {{ pivot: Group, body: object, bodySize: Vector3, meshes: object[],
 *   reach: number, resources: object }}
 */
export function preparePlumModel(root) {
  root.updateMatrixWorld(true);
  const meshes = meshesOf(root);
  if (meshes.length === 0) throw new Error("The plum model has no geometry");
  const body = bodyOf(meshes);
  const center = boundingSphereOf(body).center;
  const bodySize = new Box3().setFromObject(body).getSize(new Vector3());
  const reach = reachFrom(center, meshes);
  if (!Number.isFinite(reach) || reach <= 0)
    throw new Error("The plum model has invalid bounds");
  const pivot = new Group();
  root.position.sub(center);
  pivot.add(root);
  return {
    pivot,
    body,
    bodySize,
    meshes,
    reach,
    resources: resourcesOf(root),
  };
}

/** Replace a texture's picture by a copy no larger than the size limit. */
async function fitTexture(texture) {
  const image = texture.image;
  const largest = Math.max(image?.width ?? 0, image?.height ?? 0);
  if (largest <= MAX_TEXTURE_SIZE || typeof createImageBitmap !== "function")
    return;
  const scale = MAX_TEXTURE_SIZE / largest;
  texture.image = await createImageBitmap(image, {
    resizeWidth: Math.round(image.width * scale),
    resizeHeight: Math.round(image.height * scale),
    resizeQuality: "high",
  });
  texture.needsUpdate = true;
  image.close?.();
}

async function loadPlumModel(signal) {
  signal?.throwIfAborted();
  const response = await fetch(modelUrl, {
    signal,
    credentials: "same-origin",
  });
  if (!response.ok)
    throw new Error(`The plum model could not be loaded (${response.status})`);
  const buffer = await response.arrayBuffer();
  signal?.throwIfAborted();
  const gltf = await new GLTFLoader().parseAsync(buffer, "");
  const resources = resourcesOf(gltf.scene);
  try {
    await Promise.all([...resources.textures].map(fitTexture));
    signal?.throwIfAborted();
    return preparePlumModel(gltf.scene);
  } catch (error) {
    disposeResources(resources);
    throw error;
  }
}

/**
 * Recolour the skin in the shader, after the texture is read. See-through,
 * the skin also thins where it faces the viewer, so the stone shows inside.
 */
function gradeToLogoGold(material, { seeThrough = false } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.plumGrade = { value: GOLD_GRADE };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform mat3 plumGrade;",
      )
      .replace(
        "#include <map_fragment>",
        "#include <map_fragment>\ndiffuseColor.rgb = max(plumGrade * diffuseColor.rgb, 0.0);",
      );
    if (!seeThrough) return;
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `float plumFacing = abs(dot(normalize(normal), normalize(vViewPosition)));
diffuseColor.a *= mix(1.0, ${SEE_THROUGH_COVER.toFixed(2)}, plumFacing * plumFacing);
#include <opaque_fragment>`,
    );
  };
  material.customProgramCacheKey = () =>
    seeThrough ? "plum-logo-gold-see-through" : "plum-logo-gold";
}

// Brighter where the surface turns away from the viewer, as an X-ray shows a
// shell's rim: the ray crosses more of it there.
const XRAY_VERTEX_SHADER = /* glsl */ `
varying vec3 vXrayNormal;
varying vec3 vXrayView;
void main() {
  vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
  vXrayNormal = normalize(normalMatrix * normal);
  vXrayView = -viewPosition.xyz;
  gl_Position = projectionMatrix * viewPosition;
}
`;

const XRAY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 coreColor;
uniform vec3 edgeColor;
uniform float coreAlpha;
uniform float edgeAlpha;
uniform float edgeWidth;
varying vec3 vXrayNormal;
varying vec3 vXrayView;
void main() {
  float facing = abs(dot(normalize(vXrayNormal), normalize(vXrayView)));
  float edge = pow(1.0 - facing, edgeWidth);
  gl_FragColor = vec4(
    mix(coreColor, edgeColor, edge),
    mix(coreAlpha, edgeAlpha, edge)
  );
  #include <colorspace_fragment>
}
`;

/** @param {keyof typeof XRAY_LOOKS} part */
function xrayMaterial(part) {
  const look = XRAY_LOOKS[part];
  const opaque = look.coreAlpha === 1 && look.edgeAlpha === 1;
  return new ShaderMaterial({
    name: `plum-xray-${part}`,
    uniforms: {
      coreColor: { value: new Color(look.core) },
      edgeColor: { value: new Color(look.edge) },
      coreAlpha: { value: look.coreAlpha },
      edgeAlpha: { value: look.edgeAlpha },
      edgeWidth: { value: look.edgeWidth },
    },
    vertexShader: XRAY_VERTEX_SHADER,
    fragmentShader: XRAY_FRAGMENT_SHADER,
    transparent: !opaque,
    // The film lets the stone show through.
    depthWrite: part !== "skin",
    toneMapped: false,
  });
}

// Drawn first to last, so each shows through the one drawn after it.
// See-through, the gold skin lies over the stone; on the X-ray film the stone
// lies over the skin, as bone shows on a film.
const DRAWING_ORDER = Object.freeze({
  inside: { kernel: 1, stone: 2, skin: 3 },
  film: { skin: 1, kernel: 2, stone: 3 },
});

/**
 * The stone, in the body's frame and centred where the plum turns: rounder
 * underneath, a little pointed toward the stem, and flattened.
 */
function makeStoneGeometry(bodySize) {
  const length = bodySize.y * STONE_LENGTH;
  const halfWidth = (bodySize.x * STONE_WIDTH) / 2;
  const profile = [];
  for (let step = 0; step <= STONE_PROFILE_STEPS; step += 1) {
    const along = step / STONE_PROFILE_STEPS; // 0 underneath, 1 at the stem end
    const radius =
      halfWidth * Math.sin(Math.PI * along) ** 0.6 * (1.06 - 0.12 * along);
    profile.push(new Vector2(radius, (along - 0.5) * length));
  }
  const geometry = new LatheGeometry(profile, STONE_SEGMENTS);
  geometry.scale(1, 1, STONE_THICKNESS / STONE_WIDTH);
  return geometry;
}

/**
 * Everything the two X-ray views add, made the first time one is shown: the
 * stone and its kernel, the X-ray materials and a see-through copy of the
 * skin. The kernel is a child of the stone, so it shows and hides with it.
 */
function makeXrayParts(model) {
  const stone = new Mesh(
    makeStoneGeometry(model.bodySize),
    xrayMaterial("stone"),
  );
  const kernel = new Mesh(
    stone.geometry
      .clone()
      .scale(KERNEL_SCALE, KERNEL_SCALE, KERNEL_SCALE * 0.9),
    xrayMaterial("kernel"),
  );
  stone.add(kernel);
  stone.visible = false;
  model.pivot.add(stone);
  // Both sides of the skin, so the inside of its far side shows too: the
  // browser draws the far side first, and none of it behind the stone.
  const seeThrough = materialsOf(model.body.material).map((material) => {
    const copy = material.clone();
    gradeToLogoGold(copy, { seeThrough: true });
    copy.transparent = true;
    copy.depthWrite = false;
    copy.side = DoubleSide;
    return copy;
  });
  const skinFilm = xrayMaterial("skin");
  const stemFilm = xrayMaterial("stem");
  return {
    stone,
    seeThrough: Array.isArray(model.body.material) ? seeThrough : seeThrough[0],
    skinFilm,
    stemFilm,
    kernel,
    dispose() {
      stone.removeFromParent();
      for (const part of [stone, kernel]) {
        part.geometry.dispose();
        part.material.dispose();
      }
      seeThrough.forEach((material) => material.dispose());
      skinFilm.dispose();
      stemFilm.dispose();
    },
  };
}

/** A waxed, studio-lit skin: a clear coat gives the fruit its highlight. */
function polishSkin(material) {
  material.clearcoat = 0.4;
  material.clearcoatRoughness = 0.3;
}

function sharpenTextures(resources, renderer) {
  const anisotropy = renderer.capabilities.getMaxAnisotropy();
  resources.textures.forEach((texture) => {
    texture.anisotropy = anisotropy;
  });
}

function addStudioLights(scene) {
  const key = new DirectionalLight("#fff3dc", 2.9);
  key.position.set(-1.4, 1.9, 2.2);
  const rim = new DirectionalLight("#ffd28a", 1.3);
  rim.position.set(2.2, 0.9, -1.6);
  const fill = new DirectionalLight("#ffe9c4", 0.3);
  fill.position.set(1.2, -0.8, 1.8);
  scene.add(key, rim, fill);
}

function restingOrientation() {
  const pitch = new Quaternion().setFromAxisAngle(SCREEN_RIGHT, RESTING_PITCH);
  const yaw = new Quaternion().setFromAxisAngle(SCREEN_UP, RESTING_YAW);
  return pitch.multiply(yaw);
}

function easeOutCubic(progress) {
  return 1 - (1 - progress) ** 3;
}

function pixelRatioFor(cssSize) {
  const screen = window.devicePixelRatio || 1;
  const wanted = Math.min(screen * SUPERSAMPLING, MAX_PIXEL_RATIO);
  return Math.max(screen, Math.min(wanted, MAX_CANVAS_PIXELS / cssSize));
}

/**
 * Load the model and draw it in `container`, whose width is the canvas size.
 * Frames are drawn only when something changes: a turn, a glide or a resize.
 *
 * @param {HTMLElement} container
 * @param {object} [options]
 * @param {AbortSignal} [options.signal]
 * @param {(error: Error) => void} [options.onUnavailable]
 * @param {() => void} [options.onDrawn] - Told of each frame drawn.
 */
export async function createPlumScene(
  container,
  { signal, onUnavailable, onDrawn } = {},
) {
  const model = await loadPlumModel(signal);
  const scene = new Scene();
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.001, 10);
  const resting = restingOrientation();
  const turn = new Quaternion();
  const tilt = new Quaternion();
  let renderer;
  let environment;
  let frame = null;
  let motion = null;
  let lastTick = 0;
  let disposed = false;
  // Made the first time an X-ray view is chosen; each mesh's own material.
  let xray = null;
  const ownMaterials = new Map(
    model.meshes.map((mesh) => [mesh, mesh.material]),
  );

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (frame !== null) cancelAnimationFrame(frame);
    signal?.removeEventListener("abort", dispose);
    xray?.dispose();
    disposeResources(model.resources);
    environment?.dispose();
    scene.clear();
    if (!renderer) return;
    renderer.domElement.removeEventListener("webglcontextlost", contextLost);
    renderer.domElement.remove();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  function fail(error) {
    if (disposed) return;
    dispose();
    onUnavailable?.(error);
  }

  function contextLost(event) {
    event.preventDefault();
    fail(new Error("The plum's 3D context was lost"));
  }

  function draw() {
    if (disposed) return;
    try {
      renderer.render(scene, camera);
      onDrawn?.();
    } catch (error) {
      fail(error);
    }
  }

  function tick(now) {
    frame = null;
    if (disposed) return;
    const elapsed = Math.min(now - lastTick, 64);
    lastTick = now;
    if (motion && !motion(elapsed)) motion = null;
    draw();
    if (motion) frame = requestAnimationFrame(tick);
  }

  function animate(step) {
    motion = step;
    if (frame !== null) return;
    lastTick = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function stop() {
    motion = null;
  }

  function turnBy(yaw, pitch) {
    turn.setFromAxisAngle(SCREEN_UP, yaw);
    tilt.setFromAxisAngle(SCREEN_RIGHT, pitch);
    model.pivot.quaternion.premultiply(turn.multiply(tilt)).normalize();
  }

  /** The skin, stem and stone for one X-ray view (see XRAY_VIEWS). */
  function dressFor(view) {
    xray ??= makeXrayParts(model);
    for (const mesh of model.meshes) {
      const own = ownMaterials.get(mesh);
      if (view === "off") mesh.material = own;
      else if (mesh === model.body)
        mesh.material = view === "film" ? xray.skinFilm : xray.seeThrough;
      else mesh.material = view === "film" ? xray.stemFilm : own;
    }
    xray.stone.visible = view !== "off";
    if (view === "off") {
      model.body.renderOrder = 0;
      return;
    }
    const order = DRAWING_ORDER[view];
    model.body.renderOrder = order.skin;
    xray.stone.renderOrder = order.stone;
    xray.kernel.renderOrder = order.kernel;
  }

  function frameCamera() {
    const halfAngle = (FIELD_OF_VIEW * Math.PI) / 360;
    const distance = (model.reach * FRAME_MARGIN) / Math.sin(halfAngle);
    camera.position.set(0, 0, distance);
    camera.near = distance - model.reach * 1.2;
    camera.far = distance + model.reach * 1.2;
    camera.updateProjectionMatrix();
  }

  try {
    signal?.throwIfAborted();
    renderer = new WebGLRenderer({ alpha: true, antialias: true });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    // Keeps the skin's gold as painted; filmic curves wash yellows out.
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.addEventListener("webglcontextlost", contextLost);

    const studio = new RoomEnvironment();
    const prefilter = new PMREMGenerator(renderer);
    environment = prefilter.fromScene(studio, 0.03);
    prefilter.dispose();
    studio.dispose();
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.42;
    addStudioLights(scene);

    materialsOf(model.body.material).forEach((material) => {
      gradeToLogoGold(material);
      polishSkin(material);
    });
    sharpenTextures(model.resources, renderer);
    model.pivot.quaternion.copy(resting);
    scene.add(model.pivot);
    frameCamera();

    const api = {
      /** Match the canvas to the container and redraw before the next paint. */
      resize() {
        if (disposed) return;
        const cssSize = Math.max(1, container.clientWidth);
        renderer.setPixelRatio(pixelRatioFor(cssSize));
        renderer.setSize(cssSize, cssSize, false);
        draw();
      },
      /** Turn about the screen's vertical (yaw) and horizontal (pitch) axes. */
      rotateBy(yaw, pitch) {
        if (disposed) return;
        stop();
        turnBy(yaw, pitch);
        draw();
      },
      /** Keep turning at this speed (radians per millisecond), slowing down. */
      glide(yawSpeed, pitchSpeed) {
        if (disposed) return;
        let yaw = yawSpeed;
        let pitch = pitchSpeed;
        animate((elapsed) => {
          turnBy(yaw * elapsed, pitch * elapsed);
          const kept = Math.exp(-elapsed / GLIDE_FADE_MS);
          yaw *= kept;
          pitch *= kept;
          return Math.hypot(yaw, pitch) > GLIDE_STOP_SPEED;
        });
      },
      /** One full turn about the stem, ending in the resting pose. */
      turnOnce() {
        if (disposed) return;
        let spent = 0;
        animate((elapsed) => {
          spent += elapsed;
          const progress = Math.min(spent / INTRO_TURN_MS, 1);
          const angle = (easeOutCubic(progress) - 1) * Math.PI * 2;
          turn.setFromAxisAngle(SCREEN_UP, angle);
          model.pivot.quaternion.copy(resting).multiply(turn);
          return progress < 1;
        });
      },
      /** Turn by this angle about the screen's vertical axis, easing out. */
      spin(yaw) {
        if (disposed) return;
        let spent = 0;
        let turned = 0;
        animate((elapsed) => {
          spent += elapsed;
          const progress = Math.min(spent / SPIN_MS, 1);
          const reached = easeOutCubic(progress) * yaw;
          turnBy(reached - turned, 0);
          turned = reached;
          return progress < 1;
        });
      },
      stop,
      /**
       * Show the plum as it is ("off"), see-through with its stone inside
       * ("inside"), or as an X-ray ("film"). New shaders are compiled off the
       * main thread where the browser can, so the page doesn't stall.
       */
      setXray(view) {
        if (disposed || (view === "off" && !xray)) return;
        dressFor(view);
        renderer.compileAsync(scene, camera).then(draw, fail);
      },
      resetOrientation() {
        if (disposed) return;
        stop();
        model.pivot.quaternion.copy(resting);
        draw();
      },
      dispose,
    };

    renderer.compile(scene, camera);
    container.append(renderer.domElement);
    api.resize();
    signal?.addEventListener("abort", dispose, { once: true });
    return api;
  } catch (error) {
    dispose();
    throw error;
  }
}
