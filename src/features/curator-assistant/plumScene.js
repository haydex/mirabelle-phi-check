// The assistant's 3D mirabelle: the Blender model in src/assets/mirabelle-plum.glb
// drawn with three.js on its own small canvas. It never reads exam or patient data.
import {
  DirectionalLight,
  Group,
  Matrix3,
  NeutralToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  Scene,
  SRGBColorSpace,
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
 * @returns {{ pivot: Group, body: object, reach: number, resources: object }}
 */
export function preparePlumModel(root) {
  root.updateMatrixWorld(true);
  const meshes = meshesOf(root);
  if (meshes.length === 0) throw new Error("The plum model has no geometry");
  const body = bodyOf(meshes);
  const center = boundingSphereOf(body).center;
  const reach = reachFrom(center, meshes);
  if (!Number.isFinite(reach) || reach <= 0)
    throw new Error("The plum model has invalid bounds");
  const pivot = new Group();
  root.position.sub(center);
  pivot.add(root);
  return { pivot, body, reach, resources: resourcesOf(root) };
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

/** Recolour the skin in the shader, after the texture is read. */
function gradeToLogoGold(material) {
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
  };
  material.customProgramCacheKey = () => "plum-logo-gold";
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
 * @param {{ signal?: AbortSignal, onUnavailable?: (error: Error) => void }} [options]
 */
export async function createPlumScene(
  container,
  { signal, onUnavailable } = {},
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

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (frame !== null) cancelAnimationFrame(frame);
    signal?.removeEventListener("abort", dispose);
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
