import React from "react";

import { SCAN } from "./scanGeometry";

// The pictures on the home page's tiles show what each workflow looks at,
// made from the home figure's own model (a body and skeleton with no head)
// the way a scanner would see it: the figure from the front as an X-ray, a
// slice through its chest as a CT, and its chest as a block.
// tools/home-workflow-art makes those three, and scanGeometry.js with where
// they sit in the model; this file places them in viewer panes and draws
// the lines, boxes and marks on top. No exam is read, and the head is a
// plain shape.
const FRONT_URL = new URL("../../assets/home-scan-front.webp", import.meta.url)
  .href;
const SLICE_URL = new URL("../../assets/home-scan-slice.webp", import.meta.url)
  .href;
const VOLUME_URL = new URL(
  "../../assets/home-scan-volume.webp",
  import.meta.url,
).href;

const LINE = "#39e1e5";
const PALE = "#d6fcfd";
const INK = "#041318";

// A line that grows and shrinks with its picture...
const stroke = {
  fill: "none",
  stroke: PALE,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};
// ...and one a single pixel wide however large its picture is drawn.
const hair = { ...stroke, strokeWidth: 1, vectorEffect: "non-scaling-stroke" };

/** What every picture shares: the panes' ground and edge, the tick's fill,
    the shadow under whatever lies on a pane, and a soft light. The ids are
    the picture's own, because ids are the whole page's. */
function Shared({ id }) {
  return (
    <defs>
      <linearGradient id={`${id}-ground`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#0e262e" />
        <stop offset="1" stopColor="#08161b" />
      </linearGradient>
      <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#a4f1f4" stopOpacity="0.62" />
        <stop offset="1" stopColor={LINE} stopOpacity="0.2" />
      </linearGradient>
      <linearGradient id={`${id}-accent`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#7df3f6" />
        <stop offset="1" stopColor="#1fb9c3" />
      </linearGradient>
      <filter id={`${id}-lift`} x="-40%" y="-40%" width="180%" height="190%">
        <feDropShadow
          dx="0"
          dy="10"
          stdDeviation="11"
          floodColor="#00070a"
          floodOpacity="0.62"
        />
      </filter>
      <filter id={`${id}-soft`} x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="5" />
      </filter>
    </defs>
  );
}

/** A viewer pane: what is drawn in it is cut to its rounded edge. A `lifted`
    pane lies on another and casts a shadow on it; a `dim` one has a fainter
    edge. */
function Pane({ id, name, x, y, width, height, lifted, dim, children }) {
  const box = { x, y, width, height, rx: 14 };
  const clip = `${id}-${name}`;
  return (
    <g filter={lifted ? `url(#${id}-lift)` : undefined}>
      <clipPath id={clip}>
        <rect {...box} />
      </clipPath>
      <rect {...box} fill={`url(#${id}-ground)`} />
      <g clipPath={`url(#${clip})`}>{children}</g>
      <rect
        {...box}
        {...hair}
        stroke={`url(#${id}-edge)`}
        strokeOpacity={dim ? 0.55 : 1}
      />
    </g>
  );
}

const FRONT = SCAN.front;

/** The figure from the front, `scale` picture units to one of the model's,
    with the point of its midline at height `level` put at (`x`, `y`). */
function FrontView({ x, y, level, scale }) {
  return (
    <image
      href={FRONT_URL}
      x={x - (FRONT.width / 2) * scale}
      y={y - (FRONT.top - level) * scale}
      width={FRONT.width * scale}
      height={FRONT.height * scale}
    />
  );
}

/** The slice through the chest, centred on (`x`, `y`). */
function ChestSlice({ x, y, scale }) {
  const width = SCAN.slice.width * scale;
  const height = SCAN.slice.height * scale;
  return (
    <image
      href={SLICE_URL}
      x={x - width / 2}
      y={y - height / 2}
      width={width}
      height={height}
    />
  );
}

// Review DICOM: the pane with the figure in it, from the height at its top
// edge down, and the pane with the slice, which lies on a stack of others.
const SCOUT = { x: 92, y: 14, width: 150, height: 240 };
const SCOUT_SCALE = 300;
const SCOUT_TOP = 1.84;
const SLICE_PANE = { x: 202, y: 166, width: 172, height: 134 };
const SLICE_SCALE = 356;
const STACK_STEP = 11;
const STACK_TOP = SLICE_PANE.y - 2 * STACK_STEP;

/** Where the slice is taken: a line across the figure at its height, led
    round to the stack. */
function SliceLevel({ id }) {
  const left = SCOUT.x;
  const right = SCOUT.x + SCOUT.width;
  const y = SCOUT.y + (SCOUT_TOP - SCAN.slice.level) * SCOUT_SCALE;
  const turn = right + 33;
  return (
    <>
      <rect
        x={left}
        y={y - 5}
        width={SCOUT.width}
        height="10"
        fill={LINE}
        opacity="0.5"
        filter={`url(#${id}-soft)`}
      />
      <path d={`M${left} ${y}H${right}`} {...stroke} strokeWidth="1.5" />
      <path
        d={`M${left} ${y - 4.5}l6 4.5-6 4.5zM${right} ${y - 4.5}l-6 4.5 6 4.5z`}
        fill={PALE}
      />
      <path
        d={`M${right} ${y}H${turn - 9}a9 9 0 0 1 9 9V${STACK_TOP}`}
        {...hair}
        strokeOpacity="0.5"
      />
      <circle cx={turn} cy={STACK_TOP} r="2.6" fill={PALE} />
    </>
  );
}

/** The slice on top of its stack, with the bar that scrolls through it. */
function SliceStack({ id }) {
  const shown = SCAN.slice.width * SLICE_SCALE;
  const bar = {
    x: SLICE_PANE.x + SLICE_PANE.width - 11,
    width: 2.5,
    rx: 1.25,
    fill: PALE,
  };
  const track = { y: SLICE_PANE.y + 18, height: SLICE_PANE.height - 36 };
  return (
    <>
      {[2, 1].map((behind) => (
        <Pane
          key={behind}
          id={id}
          name={`behind-${behind}`}
          {...SLICE_PANE}
          x={SLICE_PANE.x + behind * STACK_STEP}
          y={SLICE_PANE.y - behind * STACK_STEP}
          lifted
          dim
        />
      ))}
      <Pane id={id} name="slice" {...SLICE_PANE} lifted>
        <ChestSlice
          x={SLICE_PANE.x + 6 + shown / 2}
          y={SLICE_PANE.y + SLICE_PANE.height / 2}
          scale={SLICE_SCALE}
        />
        <rect {...bar} {...track} opacity="0.14" />
        <rect
          {...bar}
          y={track.y + track.height * 0.34}
          height="24"
          opacity="0.8"
        />
      </Pane>
    </>
  );
}

/** Review DICOM: the figure with the level of a slice marked on it, and
    that slice on top of its stack. */
function SlicesArt({ id }) {
  return (
    <>
      <Pane id={id} name="scout" {...SCOUT}>
        <FrontView
          x={SCOUT.x + SCOUT.width / 2}
          y={SCOUT.y}
          level={SCOUT_TOP}
          scale={SCOUT_SCALE}
        />
      </Pane>
      <SliceLevel id={id} />
      <SliceStack id={id} />
    </>
  );
}

// Review NIfTI: how wide the block's picture is drawn, and its left edge. It
// keeps clear of the right edge of its tile, which is the narrower kind.
const VOLUME_WIDTH = 318;
const VOLUME_LEFT = 70;

/** Review NIfTI: the chest as a volume in its box, with the plane of one
    slice through it. The lines are in the picture's own pixels. */
function VolumeArt() {
  const frame = SCAN.volume;
  const [width, height] = frame.size;
  const scale = VOLUME_WIDTH / width;
  const top = (360 - height * scale) / 2 - 2;
  return (
    <g transform={`translate(${VOLUME_LEFT} ${top}) scale(${scale})`}>
      <path d={frame.box.back} {...hair} strokeOpacity="0.2" />
      <path
        d={frame.plane}
        {...hair}
        fill={LINE}
        fillOpacity="0.055"
        strokeOpacity="0.2"
      />
      <image href={VOLUME_URL} width={width} height={height} />
      <path d={frame.ends} {...hair} strokeOpacity="0.4" />
      <path d={frame.outline} {...hair} strokeWidth="1.4" />
      <path d={frame.box.front} {...hair} strokeOpacity="0.46" />
      {frame.box.corners.map(([x, y]) => (
        <circle key={`${x} ${y}`} cx={x} cy={y} r="5" fill={PALE} />
      ))}
    </g>
  );
}

// The pane the mask pictures share, from the height at its top edge down,
// and the box over the figure's head.
const PORTRAIT = { x: 140, y: 50, width: 200, height: 260 };
const PORTRAIT_SCALE = 320;
const PORTRAIT_TOP = 2.08;
const portraitY = (level) =>
  PORTRAIT.y + (PORTRAIT_TOP - level) * PORTRAIT_SCALE;
const HEAD_BOX = { x: 204, y: portraitY(2.03), width: 72, height: 80, rx: 3 };
const HEAD_BOX_RIGHT = HEAD_BOX.x + HEAD_BOX.width;
const HEAD_BOX_BOTTOM = HEAD_BOX.y + HEAD_BOX.height;

/** The figure's head and shoulders in a pane. */
function Portrait({ id, children }) {
  return (
    <>
      <Pane id={id} name="portrait" {...PORTRAIT}>
        <FrontView
          x={PORTRAIT.x + PORTRAIT.width / 2}
          y={PORTRAIT.y}
          level={PORTRAIT_TOP}
          scale={PORTRAIT_SCALE}
        />
      </Pane>
      {children}
    </>
  );
}

/** Mask PHI: a box being drawn over the head, by its corner. */
function MaskArt({ id }) {
  const corners = [
    [HEAD_BOX.x, HEAD_BOX.y],
    [HEAD_BOX_RIGHT, HEAD_BOX.y],
    [HEAD_BOX.x, HEAD_BOX_BOTTOM],
    [HEAD_BOX_RIGHT, HEAD_BOX_BOTTOM],
  ];
  return (
    <Portrait id={id}>
      <rect
        {...HEAD_BOX}
        {...stroke}
        strokeWidth="1.4"
        strokeDasharray="5 4"
        strokeLinecap="butt"
        fill={LINE}
        fillOpacity="0.1"
      />
      {corners.map(([x, y]) => (
        <rect
          key={`${x} ${y}`}
          x={x - 3.5}
          y={y - 3.5}
          width="7"
          height="7"
          rx="1.5"
          fill={INK}
          stroke={PALE}
          strokeWidth="1.4"
        />
      ))}
      <path
        transform={`translate(${HEAD_BOX_RIGHT + 3} ${HEAD_BOX_BOTTOM + 3})`}
        d="M0 0v17l4.6-4.1 3 6.7 2.8-1.2-2.9-6.6h5.9z"
        fill="#fff"
        stroke={INK}
        strokeWidth="1.1"
        strokeLinejoin="round"
        filter={`url(#${id}-lift)`}
      />
    </Portrait>
  );
}

/** A tick in a disc, for a mask that passed, centred on (`cx`, `cy`). */
function Tick({ id, cx, cy }) {
  return (
    <>
      <circle
        cx={cx}
        cy={cy}
        r="24"
        fill={LINE}
        opacity="0.45"
        filter={`url(#${id}-soft)`}
      />
      <circle cx={cx} cy={cy} r="27" fill="#071318" />
      <circle cx={cx} cy={cy} r="22.5" fill={`url(#${id}-accent)`} />
      <path
        transform={`translate(${cx} ${cy})`}
        d="M-9.5 .8l6.4 6.4L9.8-6.3"
        {...stroke}
        stroke={INK}
        strokeWidth="4.2"
      />
    </>
  );
}

/** Check masks: the head blacked out, and a tick on the pane's corner. */
function CheckArt({ id }) {
  return (
    <Portrait id={id}>
      <rect {...HEAD_BOX} fill="#000" />
      <rect {...HEAD_BOX} {...hair} stroke={LINE} strokeOpacity="0.7" />
      <Tick
        id={id}
        cx={PORTRAIT.x + PORTRAIT.width - 6}
        cy={PORTRAIT.y + PORTRAIT.height - 10}
      />
    </Portrait>
  );
}

const ART = {
  slices: SlicesArt,
  volume: VolumeArt,
  mask: MaskArt,
  check: CheckArt,
};

/** The picture for one workflow tile, in a 4:3 box. */
export function WorkflowArt({ kind }) {
  const Art = ART[kind];
  const id = `home-art-${kind}`;
  return (
    <svg viewBox="0 0 480 360" focusable="false">
      <Shared id={id} />
      <Art id={id} />
    </svg>
  );
}

// What each of the Explorer's thumbnails shows: a part of the figure (the
// point of the model at its middle, and how large), or the chest slice.
// From the top left: a knee, the chest, the slice, the pelvis, a hand, a
// shoulder, the neck and a foot.
const THUMBNAILS = [
  { x: 0.09, level: 0.52, scale: 480 },
  { x: 0, level: 1.47, scale: 215 },
  { slice: true },
  { x: 0, level: 1.13, scale: 400 },
  { x: 0.33, level: 0.9, scale: 460 },
  { x: 0.2, level: 1.6, scale: 400 },
  { x: 0, level: 1.69, scale: 430 },
  { x: 0.09, level: 0.08, scale: 480 },
];
const CHOSEN = 1;
const CELL = 96;
const GAP = 20;
const GRID_LEFT = (640 - (CELL * 4 + GAP * 3)) / 2;
const GRID_TOP = (360 - (CELL * 2 + GAP)) / 2;
const MAGNIFIED = 1.9;

/** Where the Explorer's thumbnail number `index` has its top left corner. */
function cellPlace(index) {
  return {
    x: GRID_LEFT + (index % 4) * (CELL + GAP),
    y: GRID_TOP + Math.floor(index / 4) * (CELL + GAP),
  };
}

/** What a thumbnail shows, with its middle at (`x`, `y`). */
function Thumbnail({ view, x, y }) {
  if (view.slice) return <ChestSlice x={x} y={y} scale={212} />;
  return (
    <FrontView
      x={x - view.x * view.scale}
      y={y}
      level={view.level}
      scale={view.scale}
    />
  );
}

/** One of the Explorer's thumbnails in its pane; the chosen one is brighter
    and has a ring round it. */
function Cell({ id, index, view }) {
  const { x, y } = cellPlace(index);
  const chosen = index === CHOSEN;
  return (
    <g opacity={chosen ? 1 : 0.84}>
      <Pane
        id={id}
        name={`cell-${index}`}
        x={x}
        y={y}
        width={CELL}
        height={CELL}
        dim={!chosen}
      >
        <Thumbnail view={view} x={x + CELL / 2} y={y + CELL / 2} />
      </Pane>
      {chosen && (
        <rect
          x={x - 4}
          y={y - 4}
          width={CELL + 8}
          height={CELL + 8}
          rx="18"
          {...hair}
          stroke={LINE}
          strokeWidth="1.5"
        />
      )}
    </g>
  );
}

/** A magnifier over the chosen thumbnail, showing it larger. */
function Magnifier({ id }) {
  const cell = cellPlace(CHOSEN);
  const lens = { cx: cell.x + CELL - 22, cy: cell.y + CELL - 18, r: 30 };
  const handle = `M${lens.cx + lens.r * 0.72} ${lens.cy + lens.r * 0.72}l17 17`;
  const larger = `translate(${lens.cx} ${lens.cy}) scale(${MAGNIFIED}) translate(${-lens.cx} ${-lens.cy})`;
  return (
    <>
      <clipPath id={`${id}-lens`}>
        <circle {...lens} />
      </clipPath>
      <path d={handle} {...stroke} stroke={INK} strokeWidth="9" />
      <path d={handle} {...stroke} strokeWidth="5" />
      <g filter={`url(#${id}-lift)`}>
        <circle {...lens} fill="#0b1f26" />
        <g clipPath={`url(#${id}-lens)`}>
          <g transform={larger}>
            <Thumbnail
              view={THUMBNAILS[CHOSEN]}
              x={cell.x + CELL / 2}
              y={cell.y + CELL / 2}
            />
          </g>
        </g>
        <circle {...lens} {...stroke} strokeWidth="2.4" />
      </g>
      <path
        d={`M${lens.cx - 19} ${lens.cy - 9}a21 21 0 0 1 12-11.5`}
        {...stroke}
        stroke="#fff"
        strokeOpacity="0.5"
        strokeWidth="1.6"
      />
    </>
  );
}

/** The Explorer's picture: a grid of exams, one picked out under a
    magnifier, in a 16:9 box. */
export function ExplorerArt() {
  const id = "home-art-explorer";
  return (
    <svg viewBox="0 0 640 360" focusable="false">
      <Shared id={id} />
      {THUMBNAILS.map((view, index) => (
        <Cell key={index} id={id} index={index} view={view} />
      ))}
      <Magnifier id={id} />
    </svg>
  );
}
