import { useEffect, useSyncExternalStore } from "react";

import {
  getOpenPart,
  holdPartReveal,
  subscribeOpenPart,
} from "./revealOnHover";

/**
 * The part of the page that is open from its icon right now ("tools",
 * "filters"…), or null. While `active`, the page follows the pointer for it.
 */
export default function useOpenPart(active = true) {
  useEffect(() => (active ? holdPartReveal() : undefined), [active]);
  return useSyncExternalStore(subscribeOpenPart, getOpenPart);
}
