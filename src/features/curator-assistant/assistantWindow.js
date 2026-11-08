const EDGE = 8;
const GAP = 12;
export const DEFAULT_WINDOW_SIZE = Object.freeze({ width: 440, height: 620 });

const limit = (value, minimum, maximum) =>
  Math.max(Math.min(minimum, maximum), Math.min(value, maximum));

// Local UI geometry only. No page contents or exam context are involved.
export function getAssistantWindowRect(
  logo,
  requested,
  viewport,
  attachment = null,
) {
  const maxWidth = Math.max(1, viewport.width - EDGE * 2);
  const maxHeight = Math.max(1, viewport.height - EDGE * 2);
  let width = limit(requested.width, 300, Math.min(800, maxWidth));
  let height = limit(requested.height, 260, Math.min(900, maxHeight));
  if (attachment) {
    const { placement } = attachment;
    const left =
      logo.x +
      attachment.x +
      (["left", "above"].includes(placement) ? attachment.width - width : 0);
    const top =
      logo.y +
      attachment.y +
      (placement === "above" ? attachment.height - height : 0);
    const separate =
      left + width <= logo.x ||
      left >= logo.x + logo.size ||
      top + height <= logo.y ||
      top >= logo.y + logo.size;
    if (
      left >= EDGE &&
      top >= EDGE &&
      left + width <= viewport.width - EDGE &&
      top + height <= viewport.height - EDGE &&
      separate
    ) {
      return {
        left,
        top,
        width,
        height,
        placement,
        maxWidth: Math.min(
          800,
          ["left", "above"].includes(placement)
            ? left + width - EDGE
            : viewport.width - left - EDGE,
        ),
        maxHeight: Math.min(
          900,
          placement === "above"
            ? top + height - EDGE
            : viewport.height - top - EDGE,
        ),
      };
    }
  }
  const leftSpace = Math.max(0, logo.x - GAP - EDGE);
  const rightSpace = Math.max(
    0,
    viewport.width - logo.x - logo.size - GAP - EDGE,
  );
  let placement;
  let left;
  let top;
  let resizeMaxWidth = maxWidth;
  let resizeMaxHeight = maxHeight;

  if (leftSpace >= width || rightSpace >= width) {
    placement = leftSpace >= width ? "left" : "right";
    left =
      placement === "left" ? logo.x - GAP - width : logo.x + logo.size + GAP;
    top = limit(logo.y, EDGE, viewport.height - height - EDGE);
    resizeMaxWidth = placement === "left" ? leftSpace : rightSpace;
  } else {
    const above = Math.max(1, logo.y - GAP - EDGE);
    const below = Math.max(
      1,
      viewport.height - logo.y - logo.size - GAP - EDGE,
    );
    placement = below >= above ? "below" : "above";
    resizeMaxHeight = placement === "below" ? below : above;
    height = Math.min(height, resizeMaxHeight);
    left = limit(logo.x, EDGE, viewport.width - width - EDGE);
    top =
      placement === "below" ? logo.y + logo.size + GAP : logo.y - GAP - height;
  }

  return {
    left,
    top,
    width,
    height,
    placement,
    maxWidth: Math.min(800, resizeMaxWidth),
    maxHeight: Math.min(900, resizeMaxHeight),
  };
}

export function resizeAssistantWindow(rect, width, height) {
  return {
    width: limit(Math.round(width), 300, rect.maxWidth),
    height: limit(Math.round(height), 260, rect.maxHeight),
  };
}
