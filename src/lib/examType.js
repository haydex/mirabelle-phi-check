/**
 * How an exam opens in the viewer, as a word and an icon for the Explorer's
 * tiles, cards and facts: a volume, a stack of slices, a tomosynthesis stack
 * or a segmentation. Read from an exam's row (lib/iecExplorerData), so it
 * follows the same `volumetric` flag the viewer goes by.
 */
import { isTomoStack } from "@/features/tomo-view/tomoOptions";

const EXAM_TYPES = Object.freeze({
  volume: {
    label: "Volume",
    icon: "deployed_code",
    title: "Volume (3D)",
    is3d: true,
  },
  stack: { label: "Stack", icon: "layers", title: "Stack (2D series)" },
  tomo: {
    label: "Tomo",
    icon: "filter_none",
    title: "Tomosynthesis stack",
  },
  seg: { label: "Segments", icon: "category", title: "Segmentation" },
});

/**
 * An exam's type, or null while its row isn't known.
 *
 * @param {{ volumetric?: boolean, modality?: string, count?: number } | null} info
 * @returns {{ label: string, icon: string, title: string, is3d?: boolean } | null}
 */
export function examTypeOf(info) {
  if (info?.volumetric == null) return null;
  // A SEG opens over the series it segments, whatever its own flag says.
  if (info.modality === "SEG") return EXAM_TYPES.seg;
  if (info.volumetric) return EXAM_TYPES.volume;
  if (isTomoStack(info.modality ?? null, info.count ?? 0)) {
    return EXAM_TYPES.tomo;
  }
  return EXAM_TYPES.stack;
}
