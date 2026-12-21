import { useEffect, useState } from "react";

import useFourViews from "@/hooks/useFourViews";
import {
  getCachedThumbnail,
  getThumbnailFailure,
  requestThumbnail,
} from "@/lib/iecExplorerData";

// How long an exam stays in view before its thumbnail is asked for, so
// scrolling past doesn't ask for every one.
const THUMBNAIL_DELAY_MS = 150;

/**
 * An exam's thumbnail, asked for once it has been wanted for `delayMs`. A
 * change of `retryKey` asks again. The exam can change under the same
 * component (the list bar's picture), so an answer counts only for the exam
 * it was asked for. `atOnce` is for the exam on screen: no delay, and no
 * waiting for the pictures asked for before it.
 *
 * A volume's thumbnail is its middle image first, then its four views in
 * one square once those are drawn (hooks/useFourViews).
 */
export default function useExamThumbnail(
  kind,
  id,
  { retryKey, delayMs = THUMBNAIL_DELAY_MS, atOnce = false } = {},
) {
  const key = `${kind}:${id}`;
  // The last answer, and which exam it was for.
  const [answer, setAnswer] = useState(null);
  const own = answer?.key === key ? answer : null;
  const src = own?.src ?? getCachedThumbnail(kind, id);
  const failure = src ? null : (own?.failure ?? getThumbnailFailure(kind, id));

  useEffect(() => {
    if (getCachedThumbnail(kind, id)) return undefined;
    let release = null;
    const onReady = (dataUrl, reason) => {
      if (dataUrl || reason) {
        setAnswer({ key: `${kind}:${id}`, src: dataUrl, failure: reason });
      }
    };
    const ask = () => {
      release = requestThumbnail(kind, id, onReady, { atOnce });
    };
    const timer = setTimeout(ask, atOnce ? 0 : delayMs);
    return () => {
      clearTimeout(timer);
      release?.();
    };
  }, [kind, id, retryKey, delayMs, atOnce]);

  const fourViews = useFourViews(kind, id, Boolean(src));
  return { src: fourViews ?? src, failure };
}
