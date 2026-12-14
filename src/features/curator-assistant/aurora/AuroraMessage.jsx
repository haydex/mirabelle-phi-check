/**
 * The words by the Aurora fruit, in the look's style, font, size and palette:
 * the floating assistant's greeting, and the Studio's preview of it.
 *
 * Its moving touches (the words writing themselves out, the shimmer, the
 * sparkles) run only while `playing`, so a message left showing costs
 * nothing once the pointer has gone. AuroraMessage.css draws every style;
 * the look's own colours, shape, border and tail are laid over the style.
 */
import React from "react";

import { messageColor, messageFontStack, withAlpha } from "./auroraLook";

import "./AuroraMessage.css";

/** The words' own colour as CSS variables, or none for the style's. */
function inkVariables(look) {
  const ink = messageColor(look, look.messageInk, look.messageInkColor);
  return ink ? { "--msg-ink": ink } : {};
}

/**
 * The bubble's own background, and the plain colour its tail takes, or none
 * for the style's. The blend's tail takes the palette's middle colour.
 */
function fillVariables(look) {
  const alpha = look.messageFillAlpha / 100;
  if (look.messageFill === "gradient") {
    const [start, center, end] = look.colors.map((hex) =>
      withAlpha(hex, alpha),
    );
    return {
      "--msg-fill": `linear-gradient(115deg, ${start}, ${center}, ${end})`,
      "--msg-tail": center,
    };
  }
  const fill = messageColor(look, look.messageFill, look.messageFillColor);
  if (!fill) return {};
  return {
    "--msg-fill": withAlpha(fill, alpha),
    "--msg-tail": withAlpha(fill, alpha),
  };
}

function messageClasses(look, className) {
  const own = (key, prefix) =>
    look[key] !== "style" && `${prefix}-${look[key]}`;
  return [
    "aurora-message",
    `is-${look.messageStyle}`,
    look.messageBold && "is-bold",
    look.messageItalic && "is-italic",
    look.messageType && "is-typing",
    look.messageLines === "one" && "is-one-line",
    `align-${look.messageAlign}`,
    own("messageShape", "shape"),
    own("messageBorder", "border"),
    look.messageInk !== "style" && "has-ink",
    own("messageInk", "ink"),
    look.messageFill !== "style" && "has-fill",
    own("messageFill", "fill"),
    look.messageTail !== "none" && `tail-${look.messageTail}`,
    className,
  ].filter(Boolean);
}

/**
 * @param {object} props
 * @param {object} props.look - The Aurora look (auroraStore).
 * @param {boolean} [props.playing] - Shown and looked at: animate it.
 * @param {string} [props.text] - Words in place of the look's own.
 * @param {"below"|"above"|"left"|"right"} [props.side] - Where it is from
 *   the fruit, so the tail points back at it.
 * @param {string} [props.className]
 * @param {React.Ref} [props.ref]
 */
export default function AuroraMessage({
  look,
  playing = false,
  text = look.messageText,
  side = look.messagePlace,
  className = "",
  ref,
}) {
  const words = text.trim();
  if (!words) return null;
  const [start, center, end] = look.colors;
  return (
    <span
      ref={ref}
      className={messageClasses(look, className).join(" ")}
      data-side={side}
      data-playing={playing ? "" : undefined}
      style={{
        "--msg-a": start,
        "--msg-b": center,
        "--msg-c": end,
        "--msg-font": messageFontStack(look),
        "--msg-scale": look.messageSize / 100,
        "--msg-chars": words.length,
        "--msg-width": `${look.messageWidth}px`,
        "--msg-gap": `${look.messageGap}px`,
        ...inkVariables(look),
        ...fillVariables(look),
      }}
    >
      <span className="aurora-message-rim" aria-hidden="true" />
      {look.messageTail !== "none" && (
        <span className="aurora-message-tail" aria-hidden="true" />
      )}
      <span className="aurora-message-text">
        <span className="aurora-message-ink">{words}</span>
      </span>
    </span>
  );
}
