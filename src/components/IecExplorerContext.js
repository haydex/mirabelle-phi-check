import { createContext } from "react";

/**
 * What the IEC Explorer shows, set by each VR route around its page:
 * `{ kind, items, currentId, onSelect, idLabel }`. `kind` is "dicom-review",
 * "mask", "mask-review" or "nifti" (see lib/iecExplorerData.js); `items` is
 * the route's list, null while it loads. Without a provider, there's no
 * explorer.
 */
export const IecExplorerContext = createContext(null);

/**
 * An item of `items` as an exam id. The list endpoints return bare ids today;
 * richer items are read the way the DICOM review route's idOf reads them.
 *
 * @returns {string | null}
 */
export function examIdOf(item) {
  if (item == null) return null;
  if (typeof item === "object") {
    return String(
      item.image_equivalence_class_id ?? item.IEC ?? item.id ?? item.value,
    );
  }
  return String(item);
}
