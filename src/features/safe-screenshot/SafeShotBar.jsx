import React, { useEffect, useRef, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { messages } from "@/lib/messages";

const text = messages.safeScreenshot;

const MODES = [
  { id: "hidden", icon: "visibility_off" },
  { id: "blurred", icon: "blur_on" },
  { id: "everything", icon: "visibility" },
];
const TOOL_ICONS = { draw: "rectangle", edit: "edit" };
const SCREEN_GAP_PX = 8;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

// The bar sits on top of the page, so it can be dragged off what's under it.
function useMovableBar(barRef) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const pressRef = useRef(null);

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
    pressRef.current = null;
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
        <label key={id} className="safe-shot-mode">
          <input
            type="radio"
            name="safe-shot-mode"
            value={id}
            checked={mode === id}
            onChange={() => onChange(id)}
          />
          <span>
            <MaterialIcon icon={icon} />
            {text.modes[id]}
          </span>
        </label>
      ))}
    </div>
  );
}

function ToolButton({ tool, activeTool, onSelect }) {
  const isActive = tool === activeTool;
  return (
    <button
      type="button"
      className={`safe-shot-tool${isActive ? " is-active" : ""}`}
      aria-pressed={isActive}
      onClick={() => onSelect(tool)}
    >
      <MaterialIcon icon={TOOL_ICONS[tool]} />
      {text.tools[tool]}
    </button>
  );
}

function EdgesOption({ checked, onChange }) {
  return (
    <label className="safe-shot-check">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {text.blackOutEdges}
    </label>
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
  blackOutEdges,
  onBlackOutEdgesChange,
  notes,
  inert,
  canTake,
  onTake,
  onExit,
}) {
  const barRef = useRef(null);
  const takeRef = useRef(null);
  const { offset, gripHandlers } = useMovableBar(barRef);
  const isEverything = mode === "everything";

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
          <MaterialIcon icon="photo_camera" className="safe-shot-camera" />
          {text.title}
        </div>
        <ModePicker mode={mode} onChange={onModeChange} />
        <div className="safe-shot-actions">
          <button type="button" onClick={onExit}>
            {text.exit}
          </button>
          <button
            type="button"
            className="safe-shot-primary"
            ref={takeRef}
            disabled={!canTake}
            onClick={onTake}
          >
            <MaterialIcon icon="photo_camera" />
            {text.take}
          </button>
        </div>
      </div>
      <div className="safe-shot-bar-row safe-shot-tools">
        <ToolButton tool="draw" activeTool={tool} onSelect={onToolChange} />
        {isEverything && (
          <ToolButton tool="edit" activeTool={tool} onSelect={onToolChange} />
        )}
        <button
          type="button"
          className="safe-shot-tool"
          disabled={!canDelete}
          onClick={onDelete}
        >
          <MaterialIcon icon="delete" />
          {text.deleteBox}
        </button>
        <button
          type="button"
          className="safe-shot-tool"
          disabled={!canUndo}
          onClick={onUndo}
        >
          <MaterialIcon icon="undo" />
          {text.undo}
        </button>
        {isEverything && (
          <EdgesOption
            checked={blackOutEdges}
            onChange={onBlackOutEdgesChange}
          />
        )}
      </div>
      <BarNotes notes={notes} />
    </div>
  );
}
