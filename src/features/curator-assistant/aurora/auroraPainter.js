/**
 * Gives a canvas the context that paints Aurora on it: the graphics card's
 * (auroraGl), or the canvas's own 2D one.
 *
 * A canvas keeps the kind of context it first gave, so a host that changes
 * painter gives its <canvas> a new key (auroraDrawing's useCardPainter says
 * which) and lets go of the old one here.
 *
 * Apart from auroraDrawing so that the floating fruit loads the graphics
 * card's painter with her scene, not with the page.
 */

import { noteCardGone } from "./auroraDrawing";
import { createGlCanvas } from "./auroraGl";

const contexts = new WeakMap();

function openContext(canvas, onCard) {
  if (onCard) {
    const card = createGlCanvas(canvas, { onLost: noteCardGone });
    if (card) return card;
    noteCardGone();
  }
  // Null when the canvas gave the graphics card's context first: its host is
  // about to replace it, on hearing that the card is gone.
  return canvas.getContext("2d");
}

/**
 * The context to paint Aurora with on `canvas`, the same one each time, or
 * null for a canvas that is about to be replaced.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {boolean} onCard - Paint on the graphics card when it can.
 */
export function auroraContext(canvas, onCard) {
  if (!contexts.has(canvas)) contexts.set(canvas, openContext(canvas, onCard));
  return contexts.get(canvas);
}

/**
 * Gives back the graphics card's context of a canvas that has left the page:
 * a browser holds only so many (16 in Chrome) and drops the oldest for a new
 * one, which could be a viewer's. Asked a moment later, so a canvas that is
 * only being drawn again keeps its context.
 */
export function releaseAuroraContext(canvas) {
  setTimeout(() => {
    if (canvas.isConnected) return;
    contexts.get(canvas)?.release?.();
    contexts.delete(canvas);
  });
}
