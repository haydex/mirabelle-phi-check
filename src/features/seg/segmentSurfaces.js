/**
 * Draws a SEG's segments in the 3D pane, as solid shapes in their colours.
 *
 * The shapes are ordinary geometry beside the volume, so the volume hides
 * whatever of them lies behind tissue it draws as solid. That is why the
 * Segments panel fades the body while segments are shown (see segmentStore).
 * They are kept solid themselves: the volume stops drawing at geometry of any
 * opacity, so a see-through shape would show the background, not the body
 * behind it (lib/maskBox has the long version).
 */

import { vtk } from "@/engine/cornerstoneLink";

import { describeError } from "@/lib/describeError";

import {
  getSegmentMeshes,
  getSegmentState,
  subscribe,
  watchShapes,
} from "./segmentStore";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const { vtkActor } = vtk;
const { vtkMapper } = vtk;
const { vtkPolyData } = vtk;
const { vtkCellArray } = vtk;
const { vtkDataArray } = vtk;

const ACTOR_UID_PREFIX = "segment-shape:";

// Mostly matte, like the volume's own presets, with enough of a highlight for
// a shape's curve to read.
const SHADING = { ambient: 0.25, diffuse: 0.8, specular: 0.15, power: 18 };

function actorOfMesh(mesh) {
  const polyData = vtkPolyData.newInstance();
  polyData.getPoints().setData(mesh.points, 3);
  polyData.setPolys(vtkCellArray.newInstance({ values: mesh.polys }));
  polyData.getPointData().setNormals(
    vtkDataArray.newInstance({
      name: "Normals",
      numberOfComponents: 3,
      values: mesh.normals,
    }),
  );

  const mapper = vtkMapper.newInstance({ scalarVisibility: false });
  mapper.setInputData(polyData);

  const actor = vtkActor.newInstance();
  actor.setMapper(mapper);
  const property = actor.getProperty();
  property.setAmbient(SHADING.ambient);
  property.setDiffuse(SHADING.diffuse);
  property.setSpecular(SHADING.specular);
  property.setSpecularPower(SHADING.power);
  return actor;
}

const isLive = (viewport) =>
  viewport.getRenderingEngine()?.getViewport(viewport.id) === viewport;

// How Cornerstone's 3D viewport holds the shapes: as vtk actors.
function vtkShapes(viewport) {
  const actors = new Map();
  return {
    isLive: () => isLive(viewport),
    add(key, mesh) {
      const entry = {
        uid: `${ACTOR_UID_PREFIX}${key}`,
        actor: actorOfMesh(mesh),
      };
      viewport.addActor(entry);
      actors.set(key, entry);
    },
    setVisible: (key, visible) => actors.get(key).actor.setVisibility(visible),
    setColour(key, [red, green, blue]) {
      const property = actors.get(key).actor.getProperty();
      property.setColor(red / 255, green / 255, blue / 255);
    },
    remove(keys) {
      viewport.removeActors(keys.map((key) => actors.get(key).uid));
      keys.forEach((key) => actors.delete(key));
    },
  };
}

// A surface's triangles as three corner numbers each, from vtk's cells (a
// count, then that many corner numbers).
function trianglesOf(polys) {
  const triangles = [];
  for (let cell = 0; cell < polys.length; cell += polys[cell] + 1) {
    for (let corner = 2; corner < polys[cell]; corner += 1) {
      triangles.push(
        polys[cell + 1],
        polys[cell + corner],
        polys[cell + corner + 1],
      );
    }
  }
  return Uint32Array.from(triangles);
}

const isNativePane = (viewport) => typeof viewport.setSurface === "function";

// How the native 3D pane (features/native-3d) holds them: as its own
// surfaces, drawn inside its volume the same way.
function nativeShapes(pane) {
  return {
    isLive: () => !pane.isDisposed(),
    add(key, mesh) {
      pane.setSurface(key, {
        points: mesh.points,
        normals: mesh.normals,
        triangles: trianglesOf(mesh.polys),
        colour: [1, 1, 1],
        shading: {
          ambient: SHADING.ambient,
          diffuse: SHADING.diffuse,
          specular: SHADING.specular,
          specularPower: SHADING.power,
        },
      });
    },
    setVisible: (key, visible) => pane.styleSurface(key, { visible }),
    setColour: (key, [red, green, blue]) =>
      pane.styleSurface(key, { colour: [red / 255, green / 255, blue / 255] }),
    remove: (keys) => keys.forEach((key) => pane.removeSurface(key)),
  };
}

/**
 * Keeps a 3D pane's segment shapes in step with the Segments panel: adds
 * each shape as it is built, and follows show, hide, remove and colour.
 * @param {object} viewport Cornerstone's 3D viewport, or the native 3D pane.
 * @returns {() => void} detach
 */
export function attachSegmentSurfaces(viewport) {
  const shapes = isNativePane(viewport)
    ? nativeShapes(viewport)
    : vtkShapes(viewport);
  // What this pane has, by the shape's key in the store.
  const drawn = new Map();

  const removeGone = (meshes) => {
    const gone = [...drawn.keys()].filter((key) => !meshes.has(key));
    if (gone.length === 0) return false;
    shapes.remove(gone);
    gone.forEach((key) => drawn.delete(key));
    return true;
  };

  // A shape is only given to the pane once it has to be seen.
  const drawMesh = (key, mesh, segment, visible) => {
    let entry = drawn.get(key);
    let changed = false;
    if (!entry) {
      if (!visible) return false;
      shapes.add(key, mesh);
      entry = { visible: true, color: null };
      drawn.set(key, entry);
      changed = true;
    }
    if (entry.visible !== visible) {
      shapes.setVisible(key, visible);
      entry.visible = visible;
      changed = true;
    }
    if (segment && entry.color !== segment.color) {
      shapes.setColour(key, segment.color);
      entry.color = segment.color;
      changed = true;
    }
    return changed;
  };

  const sync = () => {
    if (!shapes.isLive()) return;
    const { segments, look } = getSegmentState();
    const meshes = getSegmentMeshes();
    const segmentOf = new Map(
      segments.map((segment) => [segment.index, segment]),
    );

    let changed = removeGone(meshes);
    for (const [key, mesh] of meshes) {
      const segment = segmentOf.get(mesh.index);
      const visible = Boolean(
        look.shownIn3d && segment?.visible && !segment.removed,
      );
      if (drawMesh(key, mesh, segment, visible)) changed = true;
    }
    // Drawing the volume is slow, so only when something here changed.
    if (changed) viewport.render();
  };

  const syncSafely = () => {
    try {
      sync();
    } catch (error) {
      console.warn(
        "[segmentSurfaces] couldn't update the 3D segments:",
        describeError(error),
      );
    }
  };

  const stopWatching = watchShapes();
  const unsubscribe = subscribe(syncSafely);
  syncSafely();

  return () => {
    unsubscribe();
    stopWatching();
    if (!shapes.isLive()) return;
    try {
      shapes.remove([...drawn.keys()]);
    } catch (error) {
      console.warn(
        "[segmentSurfaces] couldn't clear the 3D segments:",
        describeError(error),
      );
    }
    drawn.clear();
  };
}
