import { useEffect, useState } from "react";

const TICK_MS = 1000;

/** The time, every second, for "23 s ago" and the like. */
export default function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  // A check that has just ended is newer than the last tick.
  return Math.max(now, Date.now());
}
