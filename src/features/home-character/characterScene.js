// A locally hosted, Blender-prepared anatomical mesh. This scene is deliberately
// independent of medical-image rendering and never reads exam or patient data.
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BackSide,
  Box3,
  BoxGeometry,
  Color,
  DirectionalLight,
  EdgesGeometry,
  Group,
  HalfFloatType,
  HemisphereLight,
  LineDashedMaterial,
  LineSegments,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

import {
  cappedPixelRatio,
  getGraphicsProfile,
  subscribeGraphics,
} from "@/lib/graphicsQuality";

const skeletonUrl = new URL("../../assets/home-skeleton.glb", import.meta.url)
  .href;

const ANATOMY_HEIGHT = 2;
const CYAN = new Color("#39e1e5");

/** Preserve the page's studio backdrop through the bloom render targets. */
const TransparentBloomShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec3 radiance = texture2D(tDiffuse, vUv).rgb;
      float peak = max(max(radiance.r, radiance.g), radiance.b);
      float alpha = smoothstep(0.004, 0.32, peak);
      gl_FragColor = vec4(radiance, alpha);
    }
  `,
};

/**
 * On a light page, keying alpha from brightness turns the faint skin into a
 * dark silhouette. Use the render's own coverage instead: translucent layers
 * drawn over the transparent clear color are scaled by it, so divide it out.
 */
const CoverageShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: TransparentBloomShader.vertexShader,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      float alpha = clamp(texel.a, 0.0, 1.0);
      gl_FragColor = vec4(texel.rgb / max(alpha, 0.001), alpha);
    }
  `,
};

function shellMaterial() {
  return new ShaderMaterial({
    uniforms: {
      glowColor: { value: new Color("#10d8df") },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldPosition = world.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: `
      uniform vec3 glowColor;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;
      void main() {
        vec3 eye = normalize(cameraPosition - vWorldPosition);
        float rim = pow(1.0 - abs(dot(normalize(vWorldNormal), eye)), 2.8);
        gl_FragColor = vec4(glowColor * (0.12 + rim * 0.95), 0.018 + rim * 0.18);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: BackSide,
    blending: AdditiveBlending,
  });
}

function bodyMesh(object) {
  let current = object;
  while (current) {
    if (/^(?:body|skin)(?:$|[_. -])/i.test(current.name)) return true;
    current = current.parent;
  }
  return false;
}

function materialsOf(material) {
  return Array.isArray(material) ? material : [material];
}

/** Collect imported resources before replacing authored display materials. */
function resourcesOf(root) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (!object.material) return;
    for (const material of materialsOf(object.material)) {
      if (!material) continue;
      materials.add(material);
      for (const value of Object.values(material)) {
        if (value?.isTexture) textures.add(value);
      }
    }
  });
  return { geometries, materials, textures };
}

function disposeResources(resources) {
  resources.geometries.forEach((geometry) => geometry.dispose());
  resources.materials.forEach((material) => material.dispose());
  resources.textures.forEach((texture) => {
    texture.dispose();
    texture.source?.data?.close?.();
  });
}

/**
 * Normalize Blender's anatomical export by its bounds, not file-specific units.
 * A centered pivot keeps rotation stable even with asymmetric source meshes.
 */
export function prepareAnatomyModel(root) {
  root.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(root);
  if (bounds.isEmpty()) throw new Error("The anatomical model has no geometry");
  const size = bounds.getSize(new Vector3());
  if (![size.x, size.y, size.z].every(Number.isFinite) || size.y <= 0)
    throw new Error("The anatomical model has invalid bounds");
  const center = bounds.getCenter(new Vector3());
  const scale = ANATOMY_HEIGHT / size.y;
  const pivot = new Group();
  root.scale.multiplyScalar(scale);
  root.position.multiplyScalar(scale).sub(center.multiplyScalar(scale));
  pivot.add(root);
  pivot.updateMatrixWorld(true);
  return {
    pivot,
    bounds: new Box3().setFromObject(pivot),
    resources: resourcesOf(root),
  };
}

/**
 * Fetch and parse only the local self-contained GLB. Aborting or navigating away
 * releases its geometry even when decoding finishes after the request aborts.
 */
export async function loadAnatomyModel({ signal, url = skeletonUrl } = {}) {
  signal?.throwIfAborted();
  const response = await fetch(url, { signal, credentials: "same-origin" });
  if (!response.ok) throw new Error("The anatomical model could not be loaded");
  const buffer = await response.arrayBuffer();
  signal?.throwIfAborted();
  const gltf = await new GLTFLoader().parseAsync(buffer, "");
  if (signal?.aborted) {
    disposeResources(resourcesOf(gltf.scene));
    signal.throwIfAborted();
  }
  try {
    return prepareAnatomyModel(gltf.scene);
  } catch (error) {
    disposeResources(resourcesOf(gltf.scene));
    throw error;
  }
}

/**
 * @param {HTMLElement} container
 * @param {object} [options]
 * @param {(error: Error) => void} [options.onUnavailable]
 * @param {AbortSignal} [options.signal]
 * @param {() => void} [options.onDrawn] - Told of each frame drawn.
 */
export async function createCharacterScene(
  container,
  { onUnavailable, signal, onDrawn } = {},
) {
  const model = await loadAnatomyModel({ signal });
  let renderer;
  let composer;
  let renderTarget;
  let renderFrame = null;
  let hasRendered = false;
  let disposed = false;
  const passes = [];
  let stopFollowingGraphics = () => {};
  const resources = model.resources;
  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 0.01, 50);
  const pivot = model.pivot;
  scene.add(pivot);

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopFollowingGraphics();
    if (renderFrame !== null) cancelAnimationFrame(renderFrame);
    signal?.removeEventListener("abort", dispose);
    if (renderer) {
      renderer.domElement.removeEventListener("webglcontextlost", contextLost);
      renderer.domElement.remove();
    }
    passes.forEach((pass) => pass.dispose?.());
    if (composer) composer.dispose();
    else renderTarget?.dispose();
    disposeResources(resources);
    scene.clear();
    renderer?.dispose();
    renderer?.forceContextLoss();
  }

  function contextLost(event) {
    event.preventDefault();
    if (!disposed) {
      onUnavailable?.(new Error("3D preview context lost"));
      dispose();
    }
  }

  function renderNow() {
    renderFrame = null;
    if (disposed) return;
    try {
      composer.render();
      hasRendered = true;
      onDrawn?.();
    } catch (error) {
      onUnavailable?.(error);
      dispose();
    }
  }

  function requestRender() {
    if (disposed || renderFrame !== null) return;
    renderFrame = requestAnimationFrame(renderNow);
  }

  try {
    signal?.throwIfAborted();
    renderer = new WebGLRenderer({
      alpha: true,
      antialias: false,
      premultipliedAlpha: false,
      powerPreference: "low-power",
    });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
    let profile = getGraphicsProfile();
    renderer.setPixelRatio(cappedPixelRatio(Math.min(profile.pixelRatio, 1.6)));
    renderer.domElement.setAttribute("aria-hidden", "true");
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.addEventListener("webglcontextlost", contextLost);
    container.append(renderer.domElement);

    const boneMaterial = new MeshStandardMaterial({
      color: "#3bd1d7",
      emissive: "#087885",
      emissiveIntensity: 0.32,
      roughness: 0.32,
      metalness: 0.16,
    });
    const bodyMaterial = shellMaterial();
    const bodyFillMaterial = new MeshStandardMaterial({
      color: "#20bbc7",
      emissive: "#0fb6c9",
      emissiveIntensity: 0.1,
      opacity: 0.065,
      transparent: true,
      depthWrite: false,
      roughness: 0.34,
      metalness: 0.08,
    });
    resources.materials.add(boneMaterial);
    resources.materials.add(bodyMaterial);
    resources.materials.add(bodyFillMaterial);
    const meshes = [];
    pivot.traverse((object) => {
      if (object.isMesh) meshes.push(object);
    });
    for (const object of meshes) {
      const skin = bodyMesh(object);
      object.material = skin ? bodyFillMaterial : boneMaterial;
      object.renderOrder = skin ? 1 : 0;
      // Blender exports smooth normals; keep its anatomical contours intact.
      object.frustumCulled = true;
      if (skin) {
        // A second, shared-geometry skin layer gives the genuine body contour
        // a soft rim while the very light front fill preserves skeletal detail.
        const contour = object.clone(false);
        contour.name = `${object.name}-rim`;
        contour.material = bodyMaterial;
        contour.renderOrder = 2;
        object.parent.add(contour);
      }
    }

    scene.add(new HemisphereLight("#b5ffff", "#021019", 1.0));
    const key = new DirectionalLight("#c4ffff", 1.9);
    key.position.set(-2.5, 3.5, 4);
    scene.add(key);
    const rim = new DirectionalLight("#07d4e0", 2.5);
    rim.position.set(3, 1.7, -2.5);
    scene.add(rim);
    const fill = new DirectionalLight("#0b72a3", 0.75);
    fill.position.set(-3, -0.6, -1);
    scene.add(fill);

    const cube = new BoxGeometry(0.28, 0.31, 0.27);
    const maskGeometry = new EdgesGeometry(cube);
    cube.dispose();
    const maskMaterial = new LineDashedMaterial({
      color: CYAN,
      dashSize: 0.034,
      gapSize: 0.022,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    });
    const mask = new LineSegments(maskGeometry, maskMaterial);
    mask.computeLineDistances();
    mask.position.set(0, 1.2, 0);
    mask.renderOrder = 3;
    pivot.add(mask);
    resources.geometries.add(maskGeometry);
    resources.materials.add(maskMaterial);

    renderTarget = new WebGLRenderTarget(1, 1, {
      type: HalfFloatType,
      samples: Math.min(profile.samples, renderer.capabilities.maxSamples),
    });
    composer = new EffectComposer(renderer, renderTarget);
    const render = new RenderPass(scene, camera);
    const bloom = new UnrealBloomPass(new Vector2(1, 1), 0.35, 0.45, 0.82);
    const output = new OutputPass();
    const matte = new ShaderPass(TransparentBloomShader);
    const coverage = new ShaderPass(CoverageShader);
    coverage.enabled = false;
    // This Three.js release leaves the bright-area material to the caller.
    resources.materials.add(bloom.materialHighPassFilter);
    passes.push(render, bloom, coverage, output, matte);
    passes.forEach((pass) => composer.addPass(pass));

    let currentView = { yaw: -0.3, pitch: 0.04, zoom: 1 };
    function setView(view) {
      if (disposed) return;
      currentView = view;
      pivot.rotation.set(view.pitch, view.yaw, 0);
      const aspect = camera.aspect;
      const width = model.bounds.getSize(new Vector3()).x;
      const height = Math.max(1.55, (width / Math.max(aspect, 0.45)) * 1.05);
      const distance = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
      camera.position.set(0, 0.64, distance / view.zoom);
      camera.lookAt(0, 0.64, 0);
      camera.updateProjectionMatrix();
      requestRender();
    }

    function resize() {
      if (disposed) return;
      const { width, height } = container.getBoundingClientRect();
      const safeWidth = Math.max(1, width);
      const safeHeight = Math.max(1, height);
      renderer.setSize(safeWidth, safeHeight, false);
      composer.setSize(safeWidth, safeHeight);
      camera.aspect = safeWidth / safeHeight;
      setView(currentView);
      // Resizing empties the canvas. Waiting for the next animation frame to
      // redraw would show that empty canvas for one frame, so redraw now. The
      // very first frame still waits, until the page theme has been applied.
      if (hasRendered) {
        if (renderFrame !== null) cancelAnimationFrame(renderFrame);
        renderNow();
      }
    }

    let lightTheme = false;
    function applyLook() {
      bloom.enabled = !lightTheme && profile.glow;
      matte.enabled = !lightTheme;
      coverage.enabled = lightTheme;
    }
    applyLook();
    stopFollowingGraphics = subscribeGraphics(() => {
      profile = getGraphicsProfile();
      renderer.setPixelRatio(
        cappedPixelRatio(Math.min(profile.pixelRatio, 1.6)),
      );
      const samples = Math.min(
        profile.samples,
        renderer.capabilities.maxSamples,
      );
      for (const target of [composer.renderTarget1, composer.renderTarget2]) {
        if (target.samples === samples) continue;
        target.samples = samples;
        target.dispose();
      }
      applyLook();
      resize();
      requestRender();
    });

    resize();
    signal?.addEventListener("abort", dispose, { once: true });
    return {
      setView,
      resize,
      dispose,
      setMaskVisible(visible) {
        mask.visible = visible;
        requestRender();
      },
      // Anatomy is art-directed cyan, so a gray UI theme cannot wash it out.
      // Glow and the brightness matte suit the dark stage; a light page
      // composites by coverage so the figure blends into it.
      setColors(theme) {
        lightTheme = theme === "light";
        applyLook();
        requestRender();
      },
    };
  } catch (error) {
    try {
      dispose();
    } catch {
      /* Preserve the original initialization failure. */
    }
    throw error;
  }
}
