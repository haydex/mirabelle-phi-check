import { useEffect, useRef, useState } from "react";

// Room kept between the panel and its button, and the window's edges.
const GAP = 8;

/**
 * A panel that opens under a title bar button (the activity log, the server
 * status): where it goes, and what closes it. The button gets `buttonRef` and
 * `toggle`, the panel `panelRef` and `placement` as its style.
 *
 * @param {{ onClose?: () => void }} [options] called as the panel closes
 */
export default function useHeaderPanel({ onClose } = {}) {
  const [placement, setPlacement] = useState(null);
  const open = placement !== null;
  const buttonRef = useRef(null);
  const panelRef = useRef(null);

  const close = () => {
    setPlacement(null);
    onClose?.();
  };
  const toggle = () => {
    if (open) close();
    else setPlacement(placeUnder(buttonRef.current));
  };
  useDismiss({ open, close, buttonRef, panelRef });
  useFollowButton({ open, setPlacement, buttonRef });

  return { open, placement, toggle, buttonRef, panelRef };
}

/**
 * Where the panel goes: under the button, its right edge on the button's, or
 * above it and from its left edge when Full screen's Dock has put the bar at
 * the bottom or on the left of the window. A button a layout has hidden has
 * no place to give (search can still press it): the placement is then empty,
 * and the panel's stylesheet places it.
 */
function placeUnder(button) {
  if (button.getClientRects().length === 0) return {};
  const rect = button.getBoundingClientRect();
  const placement = {};
  if (rect.top > window.innerHeight / 2) {
    placement.bottom = window.innerHeight - rect.top + GAP;
  } else {
    placement.top = rect.bottom + GAP;
  }
  if (rect.left < window.innerWidth / 2) {
    placement.left = Math.max(GAP, rect.left);
  } else {
    placement.right = Math.max(GAP, window.innerWidth - rect.right);
  }
  return placement;
}

// The button moves when the window is resized, and the panel goes with it.
function useFollowButton({ open, setPlacement, buttonRef }) {
  useEffect(() => {
    if (!open) return undefined;
    const onResize = () => setPlacement(placeUnder(buttonRef.current));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open, setPlacement, buttonRef]);
}

// Closes on a press outside the button and the panel, and on Escape, which
// also hands the focus back to the button (as the account menu does).
function useDismiss({ open, close, buttonRef, panelRef }) {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!open) return undefined;
    const isInside = (target) =>
      buttonRef.current?.contains(target) || panelRef.current?.contains(target);
    const onPointerDown = (event) => {
      if (!isInside(event.target)) closeRef.current();
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeRef.current();
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, buttonRef, panelRef]);
}
