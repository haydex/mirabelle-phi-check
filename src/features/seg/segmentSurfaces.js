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

import vtkActor from "@kitware/vtk.js/Rendering/Core/Actor";
import vtkMapper from "@kitware/vtk.js/Rendering/Core/Mapper";
import vtkPolyData from "@kitware/vtk.js/Common/DataModel/PolyData";
import vtkCellArray from "@kitware/vtk.js/Common/Core/CellArray";
import vtkDataArray from "@kitware/vtk.js/Common/Core/DataArray";

import { describeError } from "@/lib/describeError";

import {
  getSegmentMeshes,
  getSegmentState,
  subscribe,
  watchShapes,
} from "./segmentStore";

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

/**
 * Keeps a 3D viewport's segment shapes in step with the Segments panel: adds
 * each shape as it is built, and follows show, hide, remove and colour.
 * @returns {() => void} detach
 */
export function attachSegmentSurfaces(viewport) {
  // What this viewport has, by the shape's key in the store.
  const drawn = new Map();

  const removeGone = (meshes) => {
    const gone = [...drawn.keys()].filter((key) => !meshes.has(key));
    if (gone.length === 0) return false;
    viewport.removeActors(gone.map((key) => drawn.get(key).uid));
    gone.forEach((key) => drawn.delete(key));
    return true;
  };

  // A shape is only given to the viewport once it has to be seen.
  const drawMesh = (key, mesh, segment, visible) => {
    let entry = drawn.get(key);
    let changed = false;
    if (!entry) {
      if (!visible) return false;
      entry = {
        uid: `${ACTOR_UID_PREFIX}${key}`,
        actor: actorOfMesh(mesh),
        visible: true,
        color: null,
      };
      viewport.addActor({ uid: entry.uid, actor: entry.actor });
      drawn.set(key, entry);
      changed = true;
    }
    if (entry.visible !== visible) {
      entry.actor.setVisibility(visible);
      entry.visible = visible;
      changed = true;
    }
    if (segment && entry.color !== segment.color) {
      const [red, green, blue] = segment.color;
      entry.actor.getProperty().setColor(red / 255, green / 255, blue / 255);
      entry.color = segment.color;
      changed = true;
    }
    return changed;
  };

  const sync = () => {
    if (!isLive(viewport)) return;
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
    if (!isLive(viewport)) return;
    try {
      viewport.removeActors([...drawn.values()].map((entry) => entry.uid));
    } catch (error) {
      console.warn(
        "[segmentSurfaces] couldn't clear the 3D segments:",
        describeError(error),
      );
    }
    drawn.clear();
  };
}
