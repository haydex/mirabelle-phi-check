import { useEffect, useState } from "react";

import { describeError } from "@/lib/describeError";
import { getOpenReviewIds } from "./reviewDirectory";

/** The reviews Posda still tracks as unfinished: null until they load. */
export default function useOpenReviews() {
  const [state, setState] = useState({ ids: null, failed: false });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setState({ ids: null, failed: false });
    getOpenReviewIds().then(
      (ids) => {
        if (current) setState({ ids, failed: false });
      },
      (error) => {
        if (!current) return;
        console.warn(
          "[useOpenReviews] Posda's open reviews didn't load:",
          describeError(error),
        );
        setState({ ids: null, failed: true });
      },
    );
    return () => {
      current = false;
    };
  }, [attempt]);

  return { ...state, retry: () => setAttempt((count) => count + 1) };
}
