/**
 * What sits behind the floating Aurora fruit: a backdrop that parts it from
 * a busy picture (dark plate, blur, darken, colour out), and a lens the size
 * of its body that bends what is behind it, seen through a see-through body.
 *
 * Both follow the body on every frame (placeBackdrop), as the reaction
 * symbol does. The bend is an SVG displacement filter used as a
 * backdrop-filter, which only Chromium browsers draw; elsewhere the lens
 * only frosts.
 */
import React, { useId } from "react";

import { backdropPaint, lookColors, withAlpha } from "./auroraLook";

const LENS_MAP_PIXELS = 128;
const lensMaps = new Map();

const BENDS =
  typeof navigator !== "undefined" && /Chrome\//.test(navigator.userAgent);

/**
 * How far one point of the lens looks away from itself, -1 to 1 each way,
 * at (x, y) from its centre (the rim at 1). Toward the centre magnifies.
 */
function lensOffset(lens, x, y, r) {
  if (r === 0) return [0, 0];
  const out = (amount) => [(x / r) * amount, (y / r) * amount];
  switch (lens) {
    case "concave":
      return out(1.6 * r * (1 - r * r));
    case "edge": {
      const rim = Math.max(0, (r - 0.55) / 0.45);
      return out(-rim * rim);
    }
    case "ripple":
      return out(0.55 * Math.sin(r * 4 * Math.PI) * (1 - r * r));
    default:
      return out(-r * (0.6 + 0.4 * r * r));
  }
}

/** The lens's displacement picture (red: across, green: down), made once. */
function lensMap(lens) {
  if (lensMaps.has(lens)) return lensMaps.get(lens);
  const side = LENS_MAP_PIXELS;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const context = canvas.getContext("2d");
  const image = context.createImageData(side, side);
  for (let py = 0; py < side; py++) {
    for (let px = 0; px < side; px++) {
      const x = ((px + 0.5) / side) * 2 - 1;
      const y = ((py + 0.5) / side) * 2 - 1;
      const r = Math.hypot(x, y);
      const [dx, dy] = r <= 1 ? lensOffset(lens, x, y, r) : [0, 0];
      const o = (py * side + px) * 4;
      image.data[o] = 128 + 127 * dx;
      image.data[o + 1] = 128 + 127 * dy;
      image.data[o + 2] = 128;
      image.data[o + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const url = canvas.toDataURL();
  lensMaps.set(lens, url);
  return url;
}

// Keeps one colour channel of a displaced picture.
const CHANNEL_ONLY = Object.freeze({
  r: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
  g: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
  b: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
});

/** The lens's SVG filter: one bend, or three for a colour fringe. */
function LensFilter({ id, look, side }) {
  const scale = (look.refraction / 100) * side * 0.5;
  const spread = (look.fringe / 100) * 0.35;
  const bend = (result, amount) => (
    <feDisplacementMap
      in="SourceGraphic"
      in2="map"
      scale={amount}
      xChannelSelector="R"
      yChannelSelector="G"
      result={result}
    />
  );
  return (
    <filter
      id={id}
      x="0"
      y="0"
      width="100%"
      height="100%"
      colorInterpolationFilters="sRGB"
    >
      <feImage
        href={lensMap(look.lens)}
        x="0"
        y="0"
        width={side}
        height={side}
        preserveAspectRatio="none"
        result="map"
      />
      {spread === 0 ? (
        bend("bent", scale)
      ) : (
        <>
          {bend("bentR", scale * (1 + spread))}
          {bend("bentG", scale)}
          {bend("bentB", scale * (1 - spread))}
          {["r", "g", "b"].map((channel) => (
            <feColorMatrix
              key={channel}
              in={`bent${channel.toUpperCase()}`}
              type="matrix"
              values={CHANNEL_ONLY[channel]}
              result={`only${channel}`}
            />
          ))}
          <feComposite
            in="onlyr"
            in2="onlyg"
            operator="arithmetic"
            k2="1"
            k3="1"
            result="rg"
          />
          <feComposite
            in="rg"
            in2="onlyb"
            operator="arithmetic"
            k2="1"
            k3="1"
          />
        </>
      )}
    </filter>
  );
}

// The plate's soft edge, as a mask, for its shape at `soft` (0 to 1).
function plateMask(shape, soft) {
  if (shape === "shadow") {
    return `radial-gradient(closest-side, #000 ${Math.round(45 - soft * 40)}%, transparent)`;
  }
  if (shape === "circle") {
    return `radial-gradient(closest-side, #000 ${Math.round(100 - soft * 60)}%, transparent)`;
  }
  const edge = `${Math.round(soft * 30)}%`;
  const fade = (to) =>
    `linear-gradient(${to}, transparent, #000 ${edge}, #000 calc(100% - ${edge}), transparent)`;
  return `${fade("to right")}, ${fade("to bottom")}`;
}

const PLATE_CORNERS = Object.freeze({
  shadow: "50%",
  circle: "50%",
  rounded: "28%",
  square: "6%",
});

function behindFilter(look) {
  const parts = [];
  if (look.backdropBlur) parts.push(`blur(${look.backdropBlur}px)`);
  if (look.backdropDim) parts.push(`brightness(${1 - look.backdropDim / 100})`);
  if (look.backdropMute) parts.push(`grayscale(${look.backdropMute / 100})`);
  return parts.length ? parts.join(" ") : "none";
}

function plateStyle(look, side) {
  const soft = look.backdropSoftness / 100;
  const mask = plateMask(look.backdrop, soft);
  const filter = behindFilter(look);
  const rim = lookColors(look).mid;
  return {
    width: side,
    height: side,
    borderRadius: PLATE_CORNERS[look.backdrop],
    background: backdropPaint(look, look.backdropAlpha / 100),
    backdropFilter: filter,
    WebkitBackdropFilter: filter,
    maskImage: mask,
    WebkitMaskImage: mask,
    maskComposite: "intersect",
    WebkitMaskComposite: "source-in",
    border:
      look.backdropRim === "none" ? 0 : `1.5px solid ${withAlpha(rim, 0.75)}`,
    boxShadow:
      look.backdropRim === "glow"
        ? `inset 0 0 ${Math.round(side * 0.12)}px ${withAlpha(rim, 0.6)}`
        : "none",
  };
}

/** Whether the lens shows: a see-through body that bends or frosts. */
export function lensShows(look) {
  return look.clarity > 0 && (look.refraction > 0 || look.frost > 0);
}

/**
 * The backdrop and the lens, sized for a body `radius` CSS pixels across at
 * rest; placeBackdrop moves them with it.
 *
 * @param {object} props
 * @param {object} props.look - The Aurora look.
 * @param {number} props.radius - The body's radius at rest, in CSS pixels.
 * @param {boolean} props.awake - Pointer or keyboard on the fruit.
 * @param {React.Ref} props.plateRef
 * @param {React.Ref} props.lensRef
 */
export default function FruitBackdrop({
  look,
  radius,
  awake,
  plateRef,
  lensRef,
}) {
  const filterId = `aurora-lens-${useId().replace(/[^a-z0-9]/gi, "")}`;
  const plateShows = look.backdrop !== "none";
  const lensSide = Math.round(radius * 2);
  const lensOn = lensShows(look);
  const bends = lensOn && BENDS && look.refraction > 0;
  const frost = look.frost ? `blur(${look.frost}px)` : "";
  const lensFilter =
    [bends ? `url(#${filterId})` : "", frost].filter(Boolean).join(" ") ||
    "none";
  return (
    <>
      {plateShows && (
        <span
          ref={plateRef}
          className="aurora-fruit-plate"
          data-hover-only={look.backdropShow === "hover" ? "" : undefined}
          data-awake={awake ? "" : undefined}
          data-radius={radius}
          style={plateStyle(
            look,
            Math.round(radius * 2 * (look.backdropSize / 100)),
          )}
        />
      )}
      {lensOn && (
        <span
          ref={lensRef}
          className="aurora-fruit-lens"
          data-radius={radius}
          style={{
            width: lensSide,
            height: lensSide,
            backdropFilter: lensFilter,
            WebkitBackdropFilter: lensFilter,
          }}
        />
      )}
      {bends && (
        <svg
          className="aurora-fruit-filters"
          aria-hidden="true"
          focusable="false"
        >
          <LensFilter id={filterId} look={look} side={lensSide} />
        </svg>
      )}
    </>
  );
}

/**
 * Puts the backdrop and lens on the body where the scene drew it
 * (scene.bodyPlacement), scaled from the radius they were sized for.
 */
export function placeBackdrop(nodes, place) {
  for (const node of nodes) {
    if (!node) continue;
    const scale = place.radius / Number(node.dataset.radius || place.radius);
    node.style.transform = `translate(${place.left}px, ${place.top}px) translate(-50%, -50%) scale(${scale})`;
  }
}
