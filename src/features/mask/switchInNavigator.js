import { useLayoutEffect, useSyncExternalStore } from "react";

/**
 * Where the whole review's Mask | Review switch (MaskReviewSwitch) stands in
 * the title bar: leading the Navigation group while that group is there
 * (NavigationPanel, in Full screen and wherever else it moves into the bar),
 * else where the page title would be (Header). The group says when it shows
 * the switch, and the header leaves its own out, so the bar never has two.
 */
let navigatorsWithSwitch = 0;
const listeners = new Set();

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function isInNavigator() {
  return navigatorsWithSwitch > 0;
}

function countNavigator(change) {
  navigatorsWithSwitch += change;
  listeners.forEach((listener) => listener());
}

/**
 * For the title bar's Navigation group: says the switch is in it for as long
 * as `shown` holds. A count, not a flag, because a page's group can come
 * before the last page's has gone.
 *
 * @param {boolean} shown
 */
export function useSwitchInNavigator(shown) {
  useLayoutEffect(() => {
    if (!shown) return undefined;
    countNavigator(1);
    return () => countNavigator(-1);
  }, [shown]);
}

/** Whether the title bar's Navigation group is showing the switch. */
export function useIsSwitchInNavigator() {
  return useSyncExternalStore(subscribe, isInNavigator);
}
