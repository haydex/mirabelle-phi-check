import React, { useEffect, useState } from "react";
import { Toaster } from "react-hot-toast";

import "./notifications.css";

// Space between the title bar's lower edge (or the window's top) and a toast.
const GAP_PX = 10;

// A title bar is never taller than this. Anything more means the measurement
// caught something else (a header stretched over the page), so toasts fall
// back to the window's top.
const MAX_HEADER_BOTTOM_PX = 200;

function measureHeaderBottom() {
  const header = document.getElementById("header");
  if (!header) return 0;
  const { bottom } = header.getBoundingClientRect();
  // Off screen (a hidden title bar in Full screen) reads as zero or less.
  if (bottom <= 0 || bottom > MAX_HEADER_BOTTOM_PX) return 0;
  return Math.round(bottom);
}

/**
 * Where the title bar ends, in pixels from the window's top, so toasts can
 * sit under it rather than over its buttons and exam numbers. Zero while the
 * title bar is hidden.
 *
 * The bar moves without changing size when Full screen or a dock style is
 * switched (attributes on <html>), and slides in and out when hidden, so
 * those are watched as well as its size.
 *
 * @returns {number}
 */
function useHeaderBottom() {
  const [bottom, setBottom] = useState(0);

  useEffect(() => {
    const header = document.getElementById("header");
    const measure = () => setBottom(measureHeaderBottom());
    measure();
    if (!header) return undefined;

    const sizeObserver = new ResizeObserver(measure);
    sizeObserver.observe(header);
    const modeObserver = new MutationObserver(measure);
    modeObserver.observe(document.documentElement, { attributes: true });
    header.addEventListener("transitionend", measure);
    window.addEventListener("resize", measure);

    return () => {
      sizeObserver.disconnect();
      modeObserver.disconnect();
      header.removeEventListener("transitionend", measure);
      window.removeEventListener("resize", measure);
    };
  }, []);

  return bottom;
}

/**
 * The app's one toast container. Toasts drop in centred just under the title
 * bar and float over the page, so nothing moves when one comes or goes.
 *
 * Colours come from CSS variables that follow the theme (notifications.css);
 * notify.js adds each kind's class name, icon and buttons.
 */
export default function AppToaster() {
  const headerBottom = useHeaderBottom();

  return (
    <Toaster
      position="top-center"
      containerClassName="app-toaster"
      containerStyle={{ top: headerBottom + GAP_PX }}
      toastOptions={{
        style: {
          background: "var(--toast-bg)",
          color: "var(--toast-fg)",
          boxShadow: "var(--toast-shadow)",
          borderRadius: "var(--ui-radius-control)",
          padding: "10px 12px 10px 14px",
          maxWidth: "460px",
          fontSize: "0.95rem",
          lineHeight: "1.4",
        },
        success: {
          iconTheme: {
            primary: "var(--toast-success)",
            secondary: "var(--toast-bg)",
          },
        },
        error: {
          ariaProps: { role: "alert", "aria-live": "assertive" },
        },
      }}
    />
  );
}
