/**
 * How fast the fruit is drawn, on the Studio's stage and floating on the
 * page: frames a second, and the time she takes to work out and paint one. A
 * screen shows at most its own refresh rate (60 on most, 120 on some), so the
 * time says how much room is left: at 60 frames a second a frame may take 16
 * ms, the page's other work included.
 *
 * The time is the script's alone. The browser then lays her picture down:
 * the 2D canvas some 2,000 strokes a frame, the graphics card's painter a few
 * dozen draws, so each line says which of the two is painting (auroraPainter)
 * and, after "GPU", how long the card itself took over a frame where the
 * browser tells it (auroraGl's cardTime; Chrome and Edge do). Few frames with
 * short times mean something else holds the card: an exam's own pictures.
 *
 * The floating fruit's line ends with what holds her frames back, if anything
 * does (auroraDrawing): the light drawing, or Auto's every other frame.
 *
 * Settings > 3D > Frame rate on 3D pictures hides both lines, with the label
 * on every other 3D picture (components/FrameRateTag).
 */
import React, { useEffect, useState } from "react";

import { useFrameRateShown } from "@/features/settings/settingsStore";

import { useAssistantLook } from "../assistantLook";

import { useFloatingDrawing } from "./auroraDrawing";
import { floatingFrames } from "./auroraFrames";

// Each line shows the last second's speed, twice a second.
const UPDATE_MS = 500;

const HINT =
  "Frames drawn a second on this stage, and the time she takes to draw one. Your screen's refresh rate is the most it can show.";
const CARD_HINT =
  "Painted by the graphics card (GPU): the time after it is how long the card took over one of her frames, where the browser tells it. It rises when the card is busy with the page's other pictures.";
const CANVAS_HINT =
  "Painted on the 2D canvas (2D): chosen in Motion > Painter, or the graphics card can't be used on this page.";
const FLOATING_HINT =
  "The floating assistant on the page: frames drawn a second, the time she takes to draw one, and how long the graphics card took over it (longer while the card is busy with an exam). She follows the screen up to 60 frames a second; Motion > Drawing says what gives her fewer.";

// What holds the floating fruit's frames back, by her drawing.
const DRAWING_TAGS = Object.freeze({
  full: "",
  half: " · half rate",
  light: " · Light",
});

const NO_SPEEDS = Object.freeze({ stage: null, floating: null });

const wholeOrTenth = (milliseconds) =>
  milliseconds < 10
    ? milliseconds.toFixed(1)
    : String(Math.round(milliseconds));

const speedText = ({ fps, work }) => `${fps} fps · ${wholeOrTenth(work)} ms`;

/** The floating fruit's speed, with the card's time when a card paints her. */
const floatingText = (speed) =>
  speed.card === null
    ? speedText(speed)
    : `${speedText(speed)} · ${cardText(speed)}`;

/** "GPU" with the card's own time over a frame, where that is known. */
const cardText = ({ card }) =>
  card === null ? "GPU" : `GPU ${wholeOrTenth(card)} ms`;

function Readout({ counter, still, onCard }) {
  const floats = useAssistantLook() === "aurora";
  const drawing = useFloatingDrawing();
  const [speeds, setSpeeds] = useState(NO_SPEEDS);

  useEffect(() => {
    const timer = setInterval(() => {
      const now = document.timeline.currentTime;
      setSpeeds({
        stage: counter.read(now),
        floating: floatingFrames.read(now),
      });
    }, UPDATE_MS);
    return () => clearInterval(timer);
  }, [counter]);

  const stage = still ? null : speeds.stage;
  const stageRest = still ? "Paused" : "… fps";
  return (
    <div className="aurora-studio-frame-rate">
      <p
        className={stage ? undefined : "is-resting"}
        title={`${HINT} ${onCard ? CARD_HINT : CANVAS_HINT}`}
      >
        {stage
          ? `${speedText(stage)} · ${onCard ? cardText(stage) : "2D"}`
          : stageRest}
      </p>
      {floats && (
        <p
          className={speeds.floating ? undefined : "is-resting"}
          title={FLOATING_HINT}
        >
          {speeds.floating
            ? `Floating: ${floatingText(speeds.floating)}${DRAWING_TAGS[drawing]}`
            : "Floating: resting"}
        </p>
      )}
    </div>
  );
}

/**
 * @param {object} props
 * @param {ReturnType<import("@/lib/frameCounter").createFrameCounter>} props.counter -
 *   The stage's frames.
 * @param {boolean} props.still - The stage is paused, or motion is reduced.
 * @param {boolean} props.onCard - The graphics card paints her, not the 2D
 *   canvas.
 */
export default function StageFrameRate({ counter, still, onCard }) {
  const isShown = useFrameRateShown();
  if (!isShown) return null;
  return <Readout counter={counter} still={still} onCard={onCard} />;
}
