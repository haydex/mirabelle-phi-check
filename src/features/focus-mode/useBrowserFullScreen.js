/**
 * True while the browser window itself fills the screen: the Fullscreen API,
 * Chrome's own full screen, or the macOS green button. Chrome hides its
 * toolbar (and its reload button) in those, so the header offers one.
 * The macOS green button doesn't set display-mode, so the window's size
 * against the screen's is the fallback.
 */
import { useEffect, useState } from "react";

const DISPLAY_MODE = "(display-mode: fullscreen)";

function fillsScreen() {
  if (document.fullscreenElement) return true;
  if (window.matchMedia?.(DISPLAY_MODE).matches) return true;
  return (
    window.innerWidth >= window.screen.width - 1 &&
    window.innerHeight >= window.screen.height - 1
  );
}

export default function useBrowserFullScreen() {
  const [fullScreen, setFullScreen] = useState(fillsScreen);

  useEffect(() => {
    const update = () => setFullScreen(fillsScreen());
    const query = window.matchMedia?.(DISPLAY_MODE);
    window.addEventListener("resize", update);
    document.addEventListener("fullscreenchange", update);
    query?.addEventListener?.("change", update);
    return () => {
      window.removeEventListener("resize", update);
      document.removeEventListener("fullscreenchange", update);
      query?.removeEventListener?.("change", update);
    };
  }, []);

  return fullScreen;
}
