import React, { useEffect, useLayoutEffect, useRef, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { messages } from "@/lib/messages";
import {
  isBoolean,
  readSavedChoice,
  saveChoice,
  useSavedChoice,
} from "@/lib/savedChoice";

const text = messages.safeScreenshot;

const MODES = [
  { id: "hidden", icon: "visibility_off" },
  { id: "blurred", icon: "blur_on" },
  { id: "everything", icon: "visibility" },
];
export const MODE_IDS = Object.freeze(MODES.map(({ id }) => id));
const TOOL_ICONS = { draw: "rectangle", edit: "edit" };
const SCREEN_GAP_PX = 8;
// Where the bar was dragged to, and whether its hints are shown, kept for
// this browser.
const OFFSET_STORAGE_KEY = "mirabelle.safeScreenshot.barOffset";
const HINTS_STORAGE_KEY = "mirabelle.safeScreenshot.hintsOpen";

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const isOffset = (value) =>
  Boolean(value) && Number.isFinite(value.x) && Number.isFinite(value.y);

/** How far the span `start`–`end` must move to sit inside 0–`size`. */
function shiftInside(start, end, size) {
  if (end > size - SCREEN_GAP_PX) {
    // Too big to fit: its start stays in view.
    return Math.max(size - SCREEN_GAP_PX - end, SCREEN_GAP_PX - start);
  }
  return start < SCREEN_GAP_PX ? SCREEN_GAP_PX - start : 0;
}

// The bar sits on top of the page, so it can be dragged off what's under it.
function useMovableBar(barRef) {
  const [offset, setOffset] = useState(() =>
    readSavedChoice(OFFSET_STORAGE_KEY, { x: 0, y: 0 }, isOffset),
  );
  const pressRef = useRef(null);

  // Back inside the window, where it was left in a larger one.
  useLayoutEffect(() => {
    const bar = barRef.current?.getBoundingClientRect();
    if (!bar) return;
    const dx = shiftInside(bar.left, bar.right, window.innerWidth);
    const dy = shiftInside(bar.top, bar.bottom, window.innerHeight);
    if (dx || dy) setOffset((was) => ({ x: was.x + dx, y: was.y + dy }));
  }, [barRef]);

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const bar = barRef.current.getBoundingClientRect();
    pressRef.current = {
      grabX: event.clientX - offset.x,
      grabY: event.clientY - offset.y,
      minX: offset.x - bar.left + SCREEN_GAP_PX,
      maxX: offset.x + window.innerWidth - bar.right - SCREEN_GAP_PX,
      minY: offset.y - bar.top + SCREEN_GAP_PX,
      maxY: offset.y + window.innerHeight - bar.bottom - SCREEN_GAP_PX,
    };
  };

  const onPointerMove = (event) => {
    const press = pressRef.current;
    if (!press) return;
    setOffset({
      x: clamp(event.clientX - press.grabX, press.minX, press.maxX),
      y: clamp(event.clientY - press.grabY, press.minY, press.maxY),
    });
  };

  const letGo = () => {
    if (!pressRef.current) return;
    pressRef.current = null;
    setOffset((latest) => {
      saveChoice(OFFSET_STORAGE_KEY, latest);
      return latest;
    });
  };

  return {
    offset,
    gripHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: letGo,
      onPointerCancel: letGo,
    },
  };
}

function ModePicker({ mode, onChange }) {
  return (
    <div
      className="safe-shot-modes"
      role="radiogroup"
      aria-label={text.modesLabel}
    >
      {MODES.map(({ id, icon }) => (
        <label key={id} className="safe-shot-mode" title={text.modes[id]}>
          <input
            type="radio"
            name="safe-shot-mode"
            value={id}
            aria-label={text.modes[id]}
            checked={mode === id}
            onChange={() => onChange(id)}
          />
          <span>
            <MaterialIcon icon={icon} />
          </span>
        </label>
      ))}
    </div>
  );
}

// An icon, named by its tooltip: the bar sits on the page it's picturing, so the
// less of it there is, the more of the page can be seen and drawn on.
function BarButton({ icon, label, isActive = false, ...buttonProps }) {
  return (
    <button
      type="button"
      className={`safe-shot-tool${isActive ? " is-active" : ""}`}
      title={label}
      aria-label={label}
      {...buttonProps}
    >
      <MaterialIcon icon={icon} />
    </button>
  );
}

function ToolButton({ tool, activeTool, onSelect }) {
  const isActive = tool === activeTool;
  return (
    <BarButton
      icon={TOOL_ICONS[tool]}
      label={text.tools[tool]}
      isActive={isActive}
      aria-pressed={isActive}
      onClick={() => onSelect(tool)}
    />
  );
}

function BoxColorOption({ color, isThemeColor, onChange, onMatchTheme }) {
  return (
    <>
      <label className="safe-shot-color" title={text.boxColor}>
        <input
          type="color"
          aria-label={text.boxColor}
          value={color}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {!isThemeColor && (
        <BarButton
          icon="format_color_reset"
          label={text.matchTheme}
          onClick={onMatchTheme}
        />
      )}
    </>
  );
}

function BarNotes({ notes }) {
  return (
    <div className="safe-shot-notes" role="status">
      {notes.map(({ note, icon, isWarning }) => (
        <p
          key={note}
          className={`safe-shot-note${isWarning ? " is-warning" : ""}`}
        >
          <MaterialIcon icon={icon} />
          <span>{note}</span>
        </p>
      ))}
    </div>
  );
}

/** What to show, the drawing tools, and the button that takes the picture. */
export default function SafeShotBar({
  mode,
  onModeChange,
  tool,
  onToolChange,
  canDelete,
  onDelete,
  canUndo,
  onUndo,
  canRedo,
  onRedo,
  boxesHidden,
  canToggleBoxes,
  onToggleBoxes,
  boxColor,
  isThemeColor,
  onBoxColorChange,
  onMatchTheme,
  notes,
  inert,
  canTake,
  onTake,
  onQuickCopy,
  onExit,
}) {
  const barRef = useRef(null);
  const takeRef = useRef(null);
  const { offset, gripHandlers } = useMovableBar(barRef);
  const [hintsOpen, setHintsOpen] = useSavedChoice(
    HINTS_STORAGE_KEY,
    false,
    isBoolean,
  );
  const isEverything = mode === "everything";
  const hasHints = notes.some(({ isHint }) => isHint);
  const shownNotes = hintsOpen ? notes : notes.filter(({ isHint }) => !isHint);

  useEffect(() => {
    if (!inert) takeRef.current?.focus();
  }, [inert]);

  return (
    <div
      className="safe-shot-bar"
      ref={barRef}
      style={{ translate: `${offset.x}px ${offset.y}px` }}
      role="dialog"
      aria-modal="true"
      aria-label={text.title}
      inert={inert}
    >
      <div className="safe-shot-bar-row">
        <div className="safe-shot-title" title={text.moveBar} {...gripHandlers}>
          <MaterialIcon icon="drag_indicator" className="safe-shot-grip" />
        </div>
        <ModePicker mode={mode} onChange={onModeChange} />
        <span className="safe-shot-divider" />
        <ToolButton tool="draw" activeTool={tool} onSelect={onToolChange} />
        {isEverything && (
          <ToolButton tool="edit" activeTool={tool} onSelect={onToolChange} />
        )}
        <BarButton
          icon="delete"
          label={text.deleteBox}
          disabled={!canDelete}
          onClick={onDelete}
        />
        <BarButton
          icon="undo"
          label={text.undo}
          disabled={!canUndo}
          onClick={onUndo}
        />
        <BarButton
          icon="redo"
          label={text.redo}
          disabled={!canRedo}
          onClick={onRedo}
        />
        <BarButton
          icon={boxesHidden ? "layers" : "layers_clear"}
          label={boxesHidden ? text.showBoxes : text.hideBoxes}
          isActive={boxesHidden}
          aria-pressed={boxesHidden}
          disabled={!canToggleBoxes}
          onClick={onToggleBoxes}
        />
        <BoxColorOption
          color={boxColor}
          isThemeColor={isThemeColor}
          onChange={onBoxColorChange}
          onMatchTheme={onMatchTheme}
        />
        <span className="safe-shot-divider" />
        <BarButton
          icon="info"
          label={text.hints}
          isActive={hintsOpen && hasHints}
          aria-pressed={hintsOpen}
          disabled={!hasHints}
          onClick={() => setHintsOpen((open) => !open)}
        />
        <div className="safe-shot-actions">
          <BarButton icon="close" label={text.exit} onClick={onExit} />
          <BarButton
            icon="content_copy"
            label={text.quickCopy}
            disabled={!canTake}
            onClick={onQuickCopy}
          />
          <button
            type="button"
            className="safe-shot-primary"
            ref={takeRef}
            title={text.take}
            aria-label={text.take}
            disabled={!canTake}
            onClick={onTake}
          >
            <MaterialIcon icon="photo_camera" />
          </button>
        </div>
      </div>
      <BarNotes notes={shownNotes} />
    </div>
  );
}
