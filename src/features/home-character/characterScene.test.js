import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  createCharacterScene,
  loadAnatomyModel,
  prepareAnatomyModel,
} from "./characterScene";

const { rendererConstructor } = vi.hoisted(() => ({
  rendererConstructor: vi.fn(),
}));
vi.mock("three", async (importOriginal) => ({
  ...(await importOriginal()),
  // Real GLTF decoding, scene geometry, transforms and materials below are
  // exercised. Only GPU construction is replaced in this jsdom environment.
  WebGLRenderer: rendererConstructor,
}));

const binary = readFileSync(
  resolve(process.cwd(), "src/assets/home-skeleton.glb"),
);
function modelBuffer() {
  const buffer = new ArrayBuffer(binary.byteLength);
  new Uint8Array(buffer).set(binary);
  return buffer;
}

beforeEach(() => {
  rendererConstructor.mockImplementation(() => {
    throw new Error("WebGL is unavailable");
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => modelBuffer(),
    })),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  rendererConstructor.mockClear();
  document.body.replaceChildren();
});

it("decodes the shipped Blender GLB with the installed loader and retains anatomical detail", async () => {
  const model = await loadAnatomyModel();
  const bounds = new Box3().setFromObject(model.pivot);
  const size = bounds.getSize(new Vector3());
  const center = bounds.getCenter(new Vector3());
  const names = [];
  let vertices = 0;
  model.pivot.traverse((object) => {
    if (object.isMesh) {
      names.push(object.name.toLowerCase());
      vertices += object.geometry.getAttribute("position").count;
      expect(object.geometry.getAttribute("normal")).toBeTruthy();
    }
  });
  expect(names).toContain("skeleton");
  expect(names).toContain("body");
  expect(vertices).toBeGreaterThan(20000);
  const skin = model.pivot.getObjectByName("body");
  const skeleton = model.pivot.getObjectByName("skeleton");
  const skinBounds = new Box3().setFromObject(skin);
  const boneBounds = new Box3().setFromObject(skeleton);
  // A skin import-axis error is easy to miss from the front but separates the
  // layers during automatic rotation. Check their actual 3D depth alignment.
  expect(
    Math.abs(
      skinBounds.getCenter(new Vector3()).z -
        boneBounds.getCenter(new Vector3()).z,
    ),
  ).toBeLessThan(0.12);
  expect(size.y).toBeCloseTo(2, 5);
  expect(center.length()).toBeLessThan(0.0001);
  expect(fetch).toHaveBeenCalledWith(expect.any(String), {
    credentials: "same-origin",
    signal: undefined,
  });
});

it("centers a translated, scaled source without altering its anatomy", () => {
  const source = new Group();
  source.position.set(4, 7, -2);
  source.scale.setScalar(1.8);
  const mesh = new Mesh(
    new BoxGeometry(1, 4, 0.75),
    new MeshStandardMaterial(),
  );
  mesh.position.set(0.3, 2, 0);
  source.add(mesh);
  const model = prepareAnatomyModel(source);
  const size = model.bounds.getSize(new Vector3());
  expect(size.y).toBeCloseTo(2);
  expect(size.x / size.y).toBeCloseTo(0.25);
  expect(model.bounds.getCenter(new Vector3()).length()).toBeLessThan(0.0001);
});

it("rejects a model without drawable anatomy", () => {
  expect(() => prepareAnatomyModel(new Group())).toThrow("no geometry");
});

it("does not start an asset request after cancellation", async () => {
  const controller = new AbortController();
  controller.abort();
  await expect(
    loadAnatomyModel({ signal: controller.signal }),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).not.toHaveBeenCalled();
});

it("releases decoded geometry if navigation interrupts GLB decoding", async () => {
  const controller = new AbortController();
  const scene = new Group();
  const geometry = new BoxGeometry();
  const material = new MeshStandardMaterial();
  scene.add(new Mesh(geometry, material));
  const releaseGeometry = vi.spyOn(geometry, "dispose");
  const releaseMaterial = vi.spyOn(material, "dispose");
  vi.spyOn(GLTFLoader.prototype, "parseAsync").mockImplementationOnce(
    async () => {
      controller.abort();
      return { scene };
    },
  );
  await expect(
    loadAnatomyModel({ signal: controller.signal }),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(releaseGeometry).toHaveBeenCalledOnce();
  expect(releaseMaterial).toHaveBeenCalledOnce();
});

it("rejects missing local model responses", async () => {
  fetch.mockResolvedValueOnce({ ok: false, status: 404 });
  await expect(loadAnatomyModel()).rejects.toThrow("could not be loaded");
});

it("cleans up imported geometry when GPU setup fails before mounting", async () => {
  const releaseGeometry = vi.spyOn(BufferGeometry.prototype, "dispose");
  const container = document.createElement("div");
  document.body.append(container);
  await expect(createCharacterScene(container)).rejects.toThrow(
    "WebGL is unavailable",
  );
  expect(releaseGeometry).toHaveBeenCalled();
  expect(container.children).toHaveLength(0);
});
