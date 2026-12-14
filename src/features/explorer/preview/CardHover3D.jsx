import React, { useEffect, useId, useRef, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import RendererTag from "@/components/RendererTag";
import { useNativeEngineChoice } from "@/features/settings/settingsStore";
import { describeError } from "@/lib/describeError";

import {
  startTurning,
  stopTurning,
  useCards3d,
  useTurningCard,
} from "./cards3d";
import { previewStyleFor } from "./ExamPreview";
import { createPreviewRenderer } from "./previewRenderer";
import { CARD, loadPreviewVolume, releaseCardDownloads } from "./previewVolume";

// The renderer tag's colours (RendererTag), as on the viewer's panes.
import "@/components/ViewportLabel.css";
import "./CardHover3D.css";

// The pointer rests on a card this long before its copy is asked for, so
// passing over a list asks for nothing.
const DWELL_MS = 450;
// It may leave the card this long (crossing a gap, say) before it stops.
const LEAVE_MS = 150;
// The picture follows arriving slices at most this often.
const REDRAW_MS = 160;
// A press that moves further than this turns the 3D, and is no click.
const DRAG_PX = 4;

const WAITING = { shown: false, share: 0, failed: false };

/**
 * The exam's small copy, drawn in 3D over the card's picture and turning by
 * itself; a drag turns it by hand. Drawn by the renderer Settings > Viewing >
 * Viewer names (previewRenderer.js), with its tag. The picture stays until
 * the first slices give the copy a shape. A stack of separate images, or a
 * copy that can't be made, leaves the picture as it was.
 */
function TurningCopy({ kind, id }) {
  const hostRef = useRef(null);
  const native = useNativeEngineChoice();
  const [state, setState] = useState(WAITING);
  const [engine, setEngine] = useState(null);
  const press = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    const stop = new AbortController();
    let renderer = null;
    let pending = null;
    let timer = null;
    const draw = () => {
      timer = null;
      const volume = pending;
      if (!volume.isSolid) {
        // Separate images have no 3D: the card keeps its picture.
        if (volume.done) setState({ ...WAITING, failed: true });
        return;
      }
      // Drawn once the renderer is made.
      if (!renderer) return;
      renderer.setVolume(volume);
      renderer.setStyle(previewStyleFor(volume));
      setState({
        shown: true,
        share: volume.done ? null : volume.arrived / volume.size[2],
        failed: false,
      });
    };
    createPreviewRenderer(host, { native, zoom: false }).then(
      (made) => {
        if (stop.signal.aborted) {
          made.dispose();
          return;
        }
        renderer = made;
        renderer.setAutoRotate(true);
        setEngine(made.engine);
        if (pending && timer === null) draw();
      },
      (error) => {
        if (stop.signal.aborted) return;
        console.warn("[CardHover3D] no 3D here:", describeError(error));
        setState({ ...WAITING, failed: true });
        stop.abort();
      },
    );
    loadPreviewVolume(kind, id, {
      signal: stop.signal,
      detail: CARD,
      onProgress: (volume) => {
        pending = volume;
        if (volume.done) {
          clearTimeout(timer);
          draw();
        } else if (timer === null) {
          timer = setTimeout(draw, REDRAW_MS);
        }
      },
    }).catch((error) => {
      if (stop.signal.aborted) return;
      console.warn(`[CardHover3D] no 3D for ${id}:`, describeError(error));
      setState({ ...WAITING, failed: true });
    });

    return () => {
      clearTimeout(timer);
      stop.abort();
      renderer?.dispose();
      setEngine(null);
      releaseCardDownloads();
    };
  }, [kind, id, native]);

  // A drag turns the 3D: it mustn't also choose or open the card. The
  // mouse's own press is held back too, or the card's link would be
  // dragged away instead.
  const onPointerDown = (event) => {
    press.current = { x: event.clientX, y: event.clientY, moved: false };
  };
  const onPointerMove = (event) => {
    const start = press.current;
    if (!start || start.moved) return;
    const distance = Math.hypot(
      event.clientX - start.x,
      event.clientY - start.y,
    );
    if (distance > DRAG_PX) start.moved = true;
  };
  const onClickCapture = (event) => {
    if (!press.current?.moved) return;
    event.preventDefault();
    event.stopPropagation();
    press.current = null;
  };

  if (state.failed) return null;
  return (
    <>
      {/* The renderer puts its own canvas in here. */}
      <span
        ref={hostRef}
        className={`card-3d__canvas${state.shown ? " is-shown" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onMouseDown={(event) => event.preventDefault()}
        onClickCapture={onClickCapture}
      />
      {state.shown && (
        <span className="card-3d__renderer">
          <RendererTag renderer={engine} />
        </span>
      )}
      {state.share !== null && (
        <span className="card-3d__bar">
          <span style={{ width: `${Math.max(6, state.share * 100)}%` }} />
        </span>
      )}
    </>
  );
}

/**
 * Over a card's picture: the exam in 3D, once the pointer has rested on the
 * card for a moment. Put it inside the element that holds the picture (it
 * listens there), after the picture and before what is drawn over it. One
 * card turns at a time (cards3d.js).
 *
 * @param {object} props
 * @param {string} props.kind the list's name in lib/iecExplorerData
 * @param {string} props.id the exam
 */
export default function CardHover3D({ kind, id }) {
  const token = useId();
  const markerRef = useRef(null);
  const turning = useTurningCard(token);

  useEffect(() => {
    const area = markerRef.current?.parentElement;
    if (!area) return undefined;
    let dwell = null;
    let leave = null;
    const enter = () => {
      clearTimeout(leave);
      if (dwell !== null) return;
      dwell = setTimeout(() => {
        dwell = null;
        startTurning(token);
      }, DWELL_MS);
    };
    const exit = () => {
      clearTimeout(dwell);
      dwell = null;
      leave = setTimeout(() => stopTurning(token), LEAVE_MS);
    };
    area.addEventListener("pointerenter", enter);
    area.addEventListener("pointerleave", exit);
    return () => {
      area.removeEventListener("pointerenter", enter);
      area.removeEventListener("pointerleave", exit);
      clearTimeout(dwell);
      clearTimeout(leave);
      stopTurning(token);
    };
  }, [token, kind, id]);

  return (
    <span ref={markerRef} className="card-3d" aria-hidden="true">
      {turning && <TurningCopy kind={kind} id={id} />}
    </span>
  );
}

/**
 * The switch for one list's cards: "3D", pressed while they turn in 3D
 * under the pointer.
 *
 * @param {object} props
 * @param {"home" | "library" | "review"} props.list
 */
export function Cards3dButton({ list }) {
  const [on, flip] = useCards3d(list);
  return (
    <button
      type="button"
      className="cards-3d-button"
      aria-pressed={on}
      title={
        on
          ? "Cards turn in 3D under the pointer. Click to stop."
          : "Turn a card in 3D when the pointer rests on it"
      }
      onClick={flip}
    >
      <MaterialIcon icon="view_in_ar" />
      3D
    </button>
  );
}
