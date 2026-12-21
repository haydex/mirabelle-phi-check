import { useEffect, useSyncExternalStore } from "react";

import {
  getFourViews,
  requestFourViews,
  subscribeFourViews,
} from "@/features/explorer/preview/fourViewStore";
import { useFourViewPictures } from "@/features/settings/settingsStore";

/**
 * An exam's four-view picture (Axial, 3D, Coronal, Sagittal in one square),
 * or null until it is drawn, for an exam that has none (a stack, a single
 * image), and with Settings > Viewing > Exam pictures on "Middle image".
 *
 * It is asked for only while `wanted`: once the exam's usual thumbnail
 * shows, which is the cheap picture and stays up until this one replaces it.
 *
 * @param {string} kind the list's kind (lib/iecExplorerData)
 * @param {string} id
 * @param {boolean} wanted
 * @returns {string | null} a data URL
 */
export default function useFourViews(kind, id, wanted) {
  const chosen = useFourViewPictures();
  const asks = chosen && wanted;
  const picture = useSyncExternalStore(subscribeFourViews, () =>
    getFourViews(kind, id),
  );

  useEffect(() => {
    if (!asks) return undefined;
    return requestFourViews(kind, id);
  }, [kind, id, asks]);

  return chosen ? picture : null;
}
