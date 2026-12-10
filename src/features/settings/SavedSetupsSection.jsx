/**
 * Settings > Saved setups: save the theme, screen layout and settings by name,
 * put a saved one back, and carry them to another computer as a file. The
 * store and the file format are in savedSetups.js.
 */
import React, { useId, useRef, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { describeError } from "@/lib/describeError";

import {
  ALL_PART_IDS,
  MAX_NAME_LENGTH,
  SETUP_PARTS,
  SetupError,
  applyReloads,
  applySetup,
  deleteSetup,
  exportCurrent,
  exportSetup,
  findSetupByName,
  importSetupFile,
  partsLabel,
  saveSetup,
  useSavedSetups,
} from "./savedSetups";

import "./SavedSetups.css";

const exportedText = (fileName) =>
  `Exported ${fileName}. Your browser saves it in Downloads unless it asks where.`;

/** "theme, screen layout and settings" */
function partsPhrase(partIds) {
  const words = SETUP_PARTS.filter(({ id }) => partIds.includes(id)).map(
    ({ label }) => label.toLowerCase(),
  );
  return words.length > 1
    ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`
    : words[0];
}

function failureText(error) {
  if (error instanceof SetupError) return error.message;
  console.warn("[SavedSetups] unexpected failure:", describeError(error));
  return "That didn't work. Try again, or reload the page.";
}

/** Runs `action` and shows what it returns, or why it failed. */
function report(onStatus, action) {
  try {
    onStatus({ tone: "done", text: action() });
  } catch (error) {
    onStatus({ tone: "error", text: failureText(error) });
  }
}

function PartChoices({ chosen, onChange }) {
  const toggle = (id, on) =>
    onChange(
      ALL_PART_IDS.filter((part) => (part === id ? on : chosen.includes(part))),
    );
  return (
    <fieldset className="setups-parts">
      <legend>Include</legend>
      {SETUP_PARTS.map(({ id, label, icon, hint }) => (
        <label key={id} className="setups-part">
          <input
            type="checkbox"
            checked={chosen.includes(id)}
            onChange={(event) => toggle(id, event.target.checked)}
          />
          <MaterialIcon icon={icon} />
          <span className="setups-part-text">
            <span className="setups-part-label">{label}</span>
            <span className="setups-part-hint">{hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function SaveCurrent({ onStatus }) {
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState(ALL_PART_IDS);
  const nameId = useId();
  const replaces = name.trim() ? findSetupByName(name) : null;

  const save = (event) => {
    event.preventDefault();
    report(onStatus, () => {
      const setup = saveSetup(name, chosen);
      setName("");
      return replaces ? `Replaced “${setup.name}”.` : `Saved “${setup.name}”.`;
    });
  };

  return (
    <form className="setups-card" onSubmit={save}>
      <h4>Save what you have now</h4>
      <label className="setups-name-label" htmlFor={nameId}>
        Name
      </label>
      <input
        id={nameId}
        className="settings-text setups-name"
        type="text"
        value={name}
        maxLength={MAX_NAME_LENGTH}
        placeholder="For example: Night reading"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => setName(event.target.value)}
      />
      <PartChoices chosen={chosen} onChange={setChosen} />
      <div className="setups-actions">
        <button
          type="submit"
          className="settings-reset setups-primary"
          disabled={!name.trim() || chosen.length === 0}
        >
          <MaterialIcon icon="bookmark_add" />
          {replaces ? `Replace “${replaces.name}”` : "Save"}
        </button>
        <button
          type="button"
          className="settings-reset"
          disabled={chosen.length === 0}
          onClick={() =>
            report(onStatus, () => exportedText(exportCurrent(name, chosen)))
          }
        >
          <MaterialIcon icon="download" />
          Export to a file
        </button>
      </div>
    </form>
  );
}

function ConfirmRow({ setup, action, onClose, onStatus }) {
  const applying = action === "apply";
  const reloads = applyReloads(setup);
  const question = applying
    ? `Replace your ${partsPhrase(setup.parts)} with this setup${reloads ? ", then reload the page" : ""}?`
    : "Delete this saved setup? Files you exported keep it.";

  const confirm = () =>
    report(onStatus, () => {
      if (applying) {
        applySetup(setup);
        onClose();
        return reloads
          ? `Reloading with “${setup.name}”…`
          : `Applied “${setup.name}”.`;
      }
      deleteSetup(setup.id);
      onClose();
      return `Deleted “${setup.name}”.`;
    });

  return (
    <div className="setups-confirm" role="group" aria-label={question}>
      <span>{question}</span>
      <button
        type="button"
        className={`settings-reset ${applying ? "setups-primary" : "setups-danger"}`}
        autoFocus
        onClick={confirm}
      >
        {applying ? "Apply" : "Delete"}
      </button>
      <button type="button" className="settings-reset" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}

function SetupItem({ setup, asking, onAsk, onStatus }) {
  const savedAt = setup.builtIn
    ? "Built in"
    : new Date(setup.savedAt).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
  return (
    <li className="setups-item">
      <div className="setups-item-row">
        <div className="setups-item-text">
          <span className="setups-item-name">{setup.name}</span>
          <span className="setups-item-detail">
            {partsLabel(setup.parts)} · {savedAt}
          </span>
        </div>
        <div className="setups-item-actions">
          <button
            type="button"
            className="settings-reset"
            aria-pressed={asking === "apply"}
            onClick={() => onAsk("apply")}
          >
            Apply
          </button>
          <button
            type="button"
            className="settings-reset"
            onClick={() =>
              report(onStatus, () => exportedText(exportSetup(setup)))
            }
          >
            Export
          </button>
          {!setup.builtIn && (
            <button
              type="button"
              className="setups-icon-button"
              aria-label={`Delete ${setup.name}`}
              data-tip="Delete"
              aria-pressed={asking === "delete"}
              onClick={() => onAsk("delete")}
            >
              <MaterialIcon icon="delete" />
            </button>
          )}
        </div>
      </div>
      {asking && (
        <ConfirmRow
          setup={setup}
          action={asking}
          onClose={() => onAsk(null)}
          onStatus={onStatus}
        />
      )}
    </li>
  );
}

function ImportButton({ onStatus }) {
  const inputRef = useRef(null);
  const onFile = (event) => {
    const [file] = event.target.files;
    // Empty, so choosing the same file again still counts as a change.
    event.target.value = "";
    if (!file) return;
    importSetupFile(file).then(
      (setup) =>
        onStatus({
          tone: "done",
          text: `Added “${setup.name}” (${partsLabel(setup.parts)}). Press Apply to use it.`,
        }),
      (error) => onStatus({ tone: "error", text: failureText(error) }),
    );
  };
  return (
    <>
      <button
        type="button"
        className="settings-reset"
        onClick={() => inputRef.current?.click()}
      >
        <MaterialIcon icon="upload_file" />
        Import a file…
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={onFile}
      />
    </>
  );
}

// Always in the page, so screen readers hear each new message.
function Status({ status }) {
  return (
    <p
      className="setups-status"
      data-tone={status?.tone}
      role="status"
      aria-live="polite"
    >
      {status && (
        <>
          <MaterialIcon
            icon={status.tone === "error" ? "error" : "check_circle"}
          />
          {status.text}
        </>
      )}
    </p>
  );
}

export default function SavedSetupsSection() {
  const setups = useSavedSetups();
  const [status, setStatus] = useState(null);
  // The setup waiting for a second press, and for what: { id, action }.
  const [asking, setAsking] = useState(null);
  const listHeadingId = useId();

  return (
    <div className="setups">
      <SaveCurrent onStatus={setStatus} />
      <Status status={status} />
      <section className="setups-card" aria-labelledby={listHeadingId}>
        <div className="setups-card-heading">
          <h4 id={listHeadingId}>Saved in this browser</h4>
          <ImportButton onStatus={setStatus} />
        </div>
        {setups.length === 0 ? (
          <p className="setups-empty">
            Nothing saved yet. Save what you have now, or import a file exported
            from Mirabelle on another computer.
          </p>
        ) : (
          <ul className="setups-list">
            {setups.map((setup) => (
              <SetupItem
                key={setup.id}
                setup={setup}
                asking={asking?.id === setup.id ? asking.action : null}
                onAsk={(action) =>
                  setAsking(action && { id: setup.id, action })
                }
                onStatus={setStatus}
              />
            ))}
          </ul>
        )}
      </section>
      <p className="setups-note">
        <MaterialIcon icon="shield" />A setup holds only how Mirabelle looks and
        starts. It never holds exams, reviews or patient data.
      </p>
    </div>
  );
}
