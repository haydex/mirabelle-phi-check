/**
 * Works out surfaces off the page's thread (surfaceBuilder.js hands it the
 * blocks, surfaceNets.js is the method).
 *
 * A job is { id, voxels, size, place }. The answer is
 * { id, points, triangles, normals }, or { id, failed: true }. Nothing of a
 * failure is sent back but that it happened.
 */
import { surfaceOfBlock } from "./surfaceNets";

self.onmessage = ({ data: job }) => {
  try {
    const surface = surfaceOfBlock(job.voxels, job.size, job.place);
    const { points, triangles, normals } = surface;
    // Each array is handed over whole, without another copy.
    self.postMessage({ id: job.id, points, triangles, normals }, [
      points.buffer,
      triangles.buffer,
      normals.buffer,
    ]);
  } catch (error) {
    // Only the kind of error is noted, here in the worker's own console.
    console.warn("[engine] a surface wasn't built:", error?.name);
    self.postMessage({ id: job.id, failed: true });
  }
};
