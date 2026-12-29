import { useEffect, useRef, useState } from "react";

// How long the pointer rests on the button before its card shows: long
// enough that crossing the title bar doesn't flash it.
const SHOW_DELAY_MS = 250;
// How long the card stays once the pointer has left the button or the card:
// long enough to cross the gap between them.
const LINGER_MS = 220;
// How long after a card has gone the next button's card needs no rest.
const WARM_MS = 400;
// The gap between the button and the card, and the least between the card
// and the window's edge.
const GAP_PX = 8;
const EDGE_PX = 6;

// The card that is up (the setter that takes it down), and when the last one
// went. One card shows at a time, and with the pointer moving from a button
// to its neighbour the next card takes the place at once: the buttons sit
// side by side and are read one after the other.
const cardUp = { set: null, wentAt: -Infinity };

/**
 * Whether the card under a title bar button shows (Memory, Graphics, Network,
 * Server status), and the handlers that decide it, for the button and for
 * the card.
 *
 * It is up once the pointer has rested on the button, or the Tab key has
 * brought the focus to it. It goes a moment after the pointer leaves both (so
 * it can cross onto the card), when the focus leaves, at a press (the panel
 * opens then) and at Escape. A finger has no hover, and its tap opens the
 * panel, which shows the same and more.
 *
 * @returns {[boolean, object, object]} shown, the button's handlers, the card's
 */
export default function useHoverCard() {
  const [shown, setShown] = useState(false);
  const timer = useRef(0);

  const show = () => {
    clearTimeout(timer.current);
    if (cardUp.set && cardUp.set !== setShown) cardUp.set(false);
    cardUp.set = setShown;
    setShown(true);
  };
  const hide = () => {
    clearTimeout(timer.current);
    if (cardUp.set === setShown) {
      cardUp.set = null;
      cardUp.wentAt = performance.now();
    }
    setShown(false);
  };
  const showSoon = () => {
    clearTimeout(timer.current);
    const isWarm =
      cardUp.set !== null || performance.now() - cardUp.wentAt < WARM_MS;
    timer.current = setTimeout(show, isWarm ? 0 : SHOW_DELAY_MS);
  };
  const hideSoon = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(hide, LINGER_MS);
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      if (cardUp.set === setShown) cardUp.set = null;
    },
    [],
  );
  const stay = () => clearTimeout(timer.current);
  const buttonHandlers = {
    onPointerEnter: (event) => {
      if (event.pointerType !== "touch") showSoon();
    },
    onPointerLeave: hideSoon,
    onPointerDown: hide,
    onBlur: hide,
    onKeyDown: hide,
    // The Tab key is let go on the button it has moved the focus to.
    onKeyUp: (event) => {
      if (event.key === "Tab") show();
    },
  };
  // A press on the card opens the panel (its parts' own handlers run first).
  const cardHandlers = {
    onPointerEnter: stay,
    onPointerLeave: hideSoon,
    onClick: hide,
  };
  return [shown, buttonHandlers, cardHandlers];
}

/**
 * Put a card under its button with its right edge on the button's, or above
 * it where there is no room below (a title bar docked at the foot of the
 * window), and always inside the window.
 *
 * @param {HTMLElement} card
 * @param {HTMLElement} button
 */
export function placeByButton(card, button) {
  const box = button.getBoundingClientRect();
  const { width, height } = card.getBoundingClientRect();
  const fitsBelow =
    box.bottom + GAP_PX + height + EDGE_PX <= window.innerHeight;
  const fitsAbove = box.top - GAP_PX - height - EDGE_PX >= 0;
  const top =
    fitsBelow || !fitsAbove ? box.bottom + GAP_PX : box.top - GAP_PX - height;
  const furthestLeft = window.innerWidth - width - EDGE_PX;
  const left = Math.max(EDGE_PX, Math.min(box.right - width, furthestLeft));
  card.style.top = `${Math.round(top)}px`;
  card.style.left = `${Math.round(left)}px`;
}
