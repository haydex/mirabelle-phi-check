import { createContext } from "react";

/**
 * What the IEC Explorer shows, set by each VR route around its page:
 * `{ kind, items, currentId, onSelect, idLabel }`. `kind` is "dicom-review",
 * "mask", "mask-review" or "nifti" (see lib/iecExplorerData.js); `items` is
 * the route's list, null while it loads. Without a provider, there's no
 * explorer.
 */
export const IecExplorerContext = createContext(null);
