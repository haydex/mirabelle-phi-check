/**
 * The Memory, Graphics and Network panel. Memory: how much the cached exams
 * hold, the limit on it, and the cached exams themselves, each of which can
 * be freed. Graphics: how fast the graphics card draws the 3D view
 * (CacheSpeed). Network: how fast exams come down from Posda and how healthy
 * the connection is (CacheNetwork).
 *
 * Each of the header's three buttons (CacheStatus) opens it with its own
 * measure alone, under that button. Settings lays it in whole, as three tabs.
 *
 * An exam stays cached after the curator leaves it so that going back is
 * instant (the exam cache in utilities.js). Memory here starts at what is
 * lightest on the computer, for curators on low-spec computers: the Low limit
 * (lib/cacheSizing) and the switches that save it (lib/savingOptions). A curator with
 * memory to spare raises the limit; anyone can see what is using it.
 *
 * Under a safe screenshot only buttons, labels and headings stay readable
 * (features/safe-screenshot). So an exam's number and its size go in plain
 * elements here, never in a button, a label or a heading.
 */
import React, { useEffect, useId, useState, useSyncExternalStore } from "react";
import { Link } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import {
  examLabel,
  placeOfViewerPath,
  walkOf,
} from "@/features/explorer/explorerPlaces";
import {
  AUTO_LIMIT,
  MEMORY_LEVELS,
  getMemoryLimit,
  setMemoryLimit,
  subscribeMemoryLimit,
} from "@/lib/cacheSizing";
import {
  browserShareBytes,
  canMeasureAppMemory,
  getAppMemoryReading,
  isWholeAppCounted,
} from "@/lib/appMemory";
import { useDialogScroll } from "@/lib/dialogMemory";
import { examMemoryInUse } from "@/lib/examMemory";
import { pruneLoadedExams } from "@/lib/loadedExams";
import { isOneOf, readSavedChoice, saveChoice } from "@/lib/savedChoice";
import {
  areSavingDefaults,
  getSavingOptions,
  resetSavingOptions,
  setSavingOption,
  subscribeSavingOptions,
} from "@/lib/savingOptions";
import { freeCachedExam, freeUnusedExams, listCachedExams } from "@/utilities";

import CacheNetwork from "./CacheNetwork";
import CacheSpeed from "./CacheSpeed";
import { RingParts, splitReading } from "./PerfCharts";

import "./CachePanel.css";

const POLL_MS = 1000;
const ONE_MB = 1024 ** 2;
const ONE_GB = 1024 ** 3;
const ONE_MINUTE_MS = 60_000;

const TABS = Object.freeze([
  {
    id: "memory",
    label: "Memory",
    icon: "memory",
    note: "Exams you have opened stay ready, so going back is instant.",
  },
  {
    id: "graphics",
    label: "Graphics",
    icon: "speed",
    note: "How fast this computer's graphics card draws the 3D view.",
  },
  {
    id: "network",
    label: "Network",
    icon: "network_check",
    note: "Download speed from Posda, and the connection's health.",
  },
]);
// The tab the panel was on when it was last closed, kept in this browser: a
// curator watching the graphics numbers comes back to them.
const LAST_TAB_KEY = "mirabelle.memoryPanel.tab";
let lastTabId = readSavedChoice(
  LAST_TAB_KEY,
  TABS[0].id,
  isOneOf(TABS.map(({ id }) => id)),
);
const TAB_KEYS = Object.freeze({
  ArrowLeft: -1,
  ArrowRight: 1,
});
const ALL_TABS_TITLE = "Memory, graphics and network";
// Lets go of the place the stylesheet gives the panel, for the button's.
const NO_PLACE = Object.freeze({
  top: "auto",
  right: "auto",
  bottom: "auto",
  left: "auto",
});

// The panel's place as its style: under its button (useHeaderPanel). With
// none, or an empty one (a layout has hidden the button, and search opened
// the panel), it stays where the stylesheet puts it.
function styleOfPlacement(placement) {
  const isPlaced = placement && Object.keys(placement).length > 0;
  return isPlaced ? { ...NO_PLACE, ...placement } : undefined;
}

const LEVEL_NOTES = Object.freeze({
  low: "The default, and the least memory: for low-spec computers, such as a laptop with 8 GB or less. A few exams stay ready.",
  medium: "For most computers. A handful of exams stay ready.",
  high: "For computers with 16 GB of memory or more.",
  extra: "For workstations with 32 GB of memory or more.",
  max: "For workstations with 64 GB of memory or more. The most a browser tab can use, whatever the computer has.",
});

/** A number of bytes for reading: "640 MB", "1.4 GB". */
export function formatMemory(bytes) {
  if (bytes >= ONE_GB) return `${(bytes / ONE_GB).toFixed(1)} GB`;
  if (bytes > 0 && bytes < ONE_MB / 2) return "under 1 MB";
  return `${Math.round(Math.max(bytes, 0) / ONE_MB)} MB`;
}

function formatAgo(timestamp, now) {
  if (timestamp === null) return null;
  const minutes = Math.floor((now - timestamp) / ONE_MINUTE_MS);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ago`;
}

const SWITCHES = Object.freeze([
  {
    key: "dropFiles",
    title: "Free downloaded files",
    note: "Keep only each file's header once its image is decoded: about a third less memory for each exam. A file is downloaded again if it's needed.",
  },
  {
    key: "restAnimations",
    title: "Rest the assistant button",
    note: "It floats a few times, then stays still.",
  },
  {
    key: "limitTurning",
    title: "Limit the 3D view's turning to 30 frames a second",
    note: "Less work for a slow computer, but less smooth. Off, the view turns at your screen's full rate.",
  },
  {
    key: "countWholeApp",
    title: "Count the whole app against the limit",
    note: "The limit covers everything Mirabelle's tab uses, as Chrome counts it, not only the exams kept ready, so fewer exams stay ready. The browser's own share can't be measured from a page, so it's estimated.",
    unavailableNote:
      "This browser can't measure the whole app (Chrome and Edge can), so only the exams kept ready are counted.",
  },
]);

// The limits on offer, from the least memory up. A limit saved from outside
// this panel, which matches none of them, is listed as it is so the choice
// shown is the true one.
function limitOptions({ choice, autoGb }) {
  const options = [
    ...MEMORY_LEVELS.map((level) => ({ ...level, choice: level.gb })),
    { id: "auto", label: "Auto", gb: autoGb, choice: AUTO_LIMIT },
  ];
  const isListed = options.some((option) => option.choice === choice);
  if (isListed) return options;
  return [...options, { id: "custom", label: "Custom", gb: choice, choice }];
}

function limitNote(option, { autoGb, autoKnowsMemory }) {
  if (option.id !== "auto") {
    return LEVEL_NOTES[option.id] ?? "Set outside this panel.";
  }
  return autoKnowsMemory
    ? `Chosen from this computer's memory: ${autoGb} GB.`
    : `This browser doesn't say how much memory the computer has, so Auto is ${autoGb} GB.`;
}

// What a cached exam is called, from the address it was opened at. Nothing
// read from the exam itself.
function describeExam({ kind, path }) {
  const place = path ? placeOfViewerPath(path) : null;
  const view = kind === "volume" ? "3D volume" : "2D stack";
  if (!place?.examId) {
    return { name: kind === "volume" ? "Volume" : "Linked series", view };
  }
  return {
    name: `${examLabel(place.format)} ${place.examId}`,
    workflow: walkOf(place.format, place.workflow)?.title ?? null,
    view,
  };
}

// What's counted against the limit: the cached exams, and with the whole app
// counted, what the app holds besides them (`app`, null before the first
// reading) and the browser's estimated share (`browser`, null when the whole
// app isn't counted).
function readUsage() {
  const exams = examMemoryInUse();
  const isCounted = isWholeAppCounted();
  const reading = isCounted ? getAppMemoryReading() : null;
  const app = reading?.appBytes ?? null;
  const browser = isCounted ? browserShareBytes() : null;
  return {
    ...exams,
    app,
    browser,
    appMeasuredAt: reading?.at ?? null,
    total: exams.total + (app ?? 0) + (browser ?? 0),
  };
}

function readCache() {
  return {
    usage: readUsage(),
    exams: listCachedExams(),
    now: Date.now(),
  };
}

// The cache as it is now, read again every second while the panel is open,
// and at once after `refresh`.
function useCache() {
  const [state, setState] = useState(readCache);
  useEffect(() => {
    const timer = setInterval(() => setState(readCache()), POLL_MS);
    return () => clearInterval(timer);
  }, []);
  return [state, () => setState(readCache())];
}

// The parts of the memory ring and its legend, in the order they go round.
function usageParts(usage, exams, limit) {
  const onScreenBytes = exams
    .filter((exam) => exam.inUse)
    .reduce((sum, exam) => sum + exam.bytes, 0);
  const appBytes = usage.app ?? 0;
  const browserBytes = usage.browser ?? 0;
  const keptBytes = Math.max(
    usage.total - appBytes - browserBytes - onScreenBytes,
    0,
  );
  const isOver = usage.total > limit.limitBytes;
  return [
    {
      id: isOver ? "over" : "on-screen",
      label: "On screen",
      bytes: onScreenBytes,
    },
    { id: "kept", label: "Kept ready", bytes: keptBytes },
    usage.app !== null && {
      id: "app",
      label: "Mirabelle itself",
      bytes: appBytes,
    },
    usage.browser !== null && {
      id: "browser",
      label: "Browser, estimated",
      bytes: browserBytes,
    },
  ].filter(Boolean);
}

// How much is in use, as a ring cut into what holds it, with a legend beside
// it. Pointing at a part, on the ring or in the legend, lights it on both.
function UsageMeter({ usage, exams, limit }) {
  const [activeId, setActiveId] = useState(null);
  const { limitBytes, limitGb } = limit;
  const scaleBytes = Math.max(limitBytes, usage.total);
  const isOver = usage.total > limitBytes;
  const parts = usageParts(usage, exams, limit).map((part) => ({
    ...part,
    share: part.bytes / scaleBytes,
  }));
  const freeBytes = Math.max(limitBytes - usage.total, 0);
  const active = parts.find((part) => part.id === activeId);
  const [number, unit] = splitReading(
    formatMemory(active ? active.bytes : usage.total),
  );

  return (
    <section className="cache-usage" aria-label="Memory in use">
      <div
        className="cache-usage-ring"
        role="progressbar"
        aria-label={
          usage.app === null
            ? "Memory used by cached exams"
            : "Memory used by Mirabelle"
        }
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round((usage.total / scaleBytes) * 100)}
      >
        <RingParts
          parts={parts}
          activeId={activeId}
          onActivate={setActiveId}
          thickness={11}
        >
          <strong>{number}</strong>
          <small>
            {unit} {active ? active.label.toLowerCase() : `of ${limitGb} GB`}
          </small>
        </RingParts>
      </div>
      <ul className="cache-legend">
        {parts.map((part) => (
          <li
            key={part.id}
            className={`cache-legend-part perf-part-${part.id}`}
            data-on={part.id === activeId ? "" : undefined}
            onPointerEnter={() => setActiveId(part.id)}
            onPointerLeave={() => setActiveId(null)}
          >
            <span className="cache-legend-name">{part.label}</span>
            <span className="cache-legend-value">
              {formatMemory(part.bytes)}
            </span>
          </li>
        ))}
        <li className="cache-legend-part cache-legend-free">
          <span className="cache-legend-name">Room left</span>
          <span className="cache-legend-value">{formatMemory(freeBytes)}</span>
        </li>
      </ul>
      {isOver && (
        <p className="cache-over-note" role="status">
          <MaterialIcon icon="info" />
          <span>
            The exam on screen needs more than the limit. It stays loaded, and
            nothing else is kept.
          </span>
        </p>
      )}
    </section>
  );
}

function LimitChoice({ limit, panelId }) {
  const options = limitOptions(limit);
  const chosen = options.find((option) => option.choice === limit.choice);

  return (
    <fieldset className="cache-limit">
      <legend>Memory limit</legend>
      <div className="cache-limit-options">
        {options.map((option) => (
          <label key={option.id} className="cache-limit-option">
            <input
              type="radio"
              name={`${panelId}-limit`}
              value={option.id}
              checked={option === chosen}
              onChange={() => setMemoryLimit(option.choice)}
            />
            <span>
              {option.label}
              <small>{option.gb} GB</small>
            </span>
          </label>
        ))}
      </div>
      <p className="cache-note" aria-live="polite">
        {limitNote(chosen, limit)} The exam on screen always loads, whatever the
        limit.
      </p>
    </fieldset>
  );
}

function SavingSwitches({ options }) {
  return (
    <fieldset className="cache-switches">
      <legend>Lighter on the computer</legend>
      {SWITCHES.map(({ key, title, note, unavailableNote }) => (
        <label key={key} className="cache-switch">
          <span className="cache-switch-text">
            <span className="cache-switch-title">{title}</span>
            <span className="cache-switch-note">
              {unavailableNote && !canMeasureAppMemory()
                ? unavailableNote
                : note}
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            name={key}
            checked={options[key]}
            disabled={Boolean(unavailableNote) && !canMeasureAppMemory()}
            onChange={(event) => setSavingOption(key, event.target.checked)}
          />
          <span className="cache-switch-track" aria-hidden="true" />
        </label>
      ))}
    </fieldset>
  );
}

function CachedExam({ exam, now, onFree, onOpen }) {
  const { name, workflow, view } = describeExam(exam);
  // Its 3D texture is kept too: back on it, the 3D picture is there at once.
  const ready3d = exam.has3dReady && !exam.inUse ? "3D ready" : null;
  const detail = [workflow, view, ready3d, formatAgo(exam.lastVisited, now)]
    .filter(Boolean)
    .join(" · ");
  const canOpen = Boolean(exam.path) && !exam.inUse;

  return (
    <li className={`cache-exam${exam.inUse ? " is-on-screen" : ""}`}>
      <MaterialIcon
        icon={exam.kind === "volume" ? "deployed_code" : "layers"}
        className="cache-exam-icon"
      />
      <div className="cache-exam-text">
        {canOpen ? (
          <Link className="cache-exam-name" to={exam.path} onClick={onOpen}>
            {name}
          </Link>
        ) : (
          <span className="cache-exam-name">{name}</span>
        )}
        <span className="cache-exam-detail">{detail}</span>
      </div>
      <span className="cache-exam-size">{formatMemory(exam.bytes)}</span>
      {exam.inUse ? (
        <span className="cache-exam-state">On screen</span>
      ) : (
        <button
          type="button"
          className="cache-exam-free"
          title="Free this exam's memory. It downloads again when reopened."
          onClick={() => onFree(exam.key)}
        >
          Free
        </button>
      )}
    </li>
  );
}

function CachedExams({ exams, now, onFree, onFreeAll, onOpen }) {
  const freeable = exams.filter((exam) => !exam.inUse);

  return (
    <section className="cache-exams" aria-label="Cached exams">
      <div className="cache-exams-heading">
        <h3>Exams kept ready</h3>
        <span className="cache-exams-count">{exams.length}</span>
        <button
          type="button"
          className="cache-free-all"
          disabled={freeable.length === 0}
          title="Free every exam that isn't on screen"
          onClick={onFreeAll}
        >
          Free all
        </button>
      </div>
      {exams.length === 0 ? (
        <p className="cache-empty">
          Nothing yet. An exam you open stays ready here, so going back to it is
          instant.
        </p>
      ) : (
        <ul className="cache-exam-list">
          {exams.map((exam) => (
            <CachedExam
              key={exam.key}
              exam={exam}
              now={now}
              onFree={onFree}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

// The panel's tabs. The arrow keys move between them, as in Appearance.
function PanelTabs({ panelId, tabId, onChoose }) {
  const onKeyDown = (event) => {
    const step = TAB_KEYS[event.key];
    if (!step) return;
    event.preventDefault();
    const index = TABS.findIndex((tab) => tab.id === tabId);
    const next = TABS[(index + step + TABS.length) % TABS.length];
    onChoose(next.id);
    document.getElementById(`${panelId}-tab-${next.id}`)?.focus();
  };

  return (
    <div className="cache-tabs" role="tablist" aria-label={ALL_TABS_TITLE}>
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${panelId}-tab-${tab.id}`}
          aria-controls={`${panelId}-body`}
          aria-selected={tab.id === tabId}
          tabIndex={tab.id === tabId ? 0 : -1}
          onClick={() => onChoose(tab.id)}
          onKeyDown={onKeyDown}
        >
          <MaterialIcon icon={tab.icon} />
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/**
 * @param {object} props
 * @param {string} props.id the panel's element id, which its button controls
 * @param {{ current: HTMLElement | null }} props.panelRef
 * @param {string | null} [props.tabId] the tab to open on (a search in
 *   Settings chooses one); otherwise the one it was on last
 * @param {string | null} [props.only] this measure alone, named in the
 *   heading and without the tabs (a header button's panel)
 * @param {object | null} [props.placement] where it goes, from
 *   useHeaderPanel; none when laid into Settings
 * @param {string | null} [props.scrollName] keeps each tab's scroll place
 *   under this name; none when laid into Settings, which scrolls for it
 * @param {() => void} props.onClose
 */
export default function CachePanel({
  id,
  panelRef,
  tabId: openOn,
  only = null,
  placement = null,
  scrollName = null,
  onClose,
}) {
  const limit = useSyncExternalStore(subscribeMemoryLimit, getMemoryLimit);
  const savingOptions = useSyncExternalStore(
    subscribeSavingOptions,
    getSavingOptions,
  );
  const [{ usage, exams, now }, refresh] = useCache();
  const [chosenTabId, setTabId] = useState(() => {
    if (openOn) {
      lastTabId = openOn;
      saveChoice(LAST_TAB_KEY, lastTabId);
    }
    return lastTabId;
  });
  // A button's panel leaves the tab remembered for Settings as it was.
  const tabId = only ?? chosenTabId;
  const tab = TABS.find((each) => each.id === tabId);
  const title = only ? tab.label : ALL_TABS_TITLE;
  useDialogScroll(panelRef, scrollName, tabId);
  const chooseTab = (chosen) => {
    lastTabId = chosen;
    saveChoice(LAST_TAB_KEY, lastTabId);
    setTabId(chosen);
  };
  const isAllDefault = limit.isDefault && areSavingDefaults(savingOptions);
  const titleId = useId();

  // The Explorer marks cached exams on its tiles; freed ones lose the mark.
  const afterFreeing = () => {
    pruneLoadedExams();
    refresh();
  };
  const freeOne = (key) => {
    freeCachedExam(key);
    afterFreeing();
  };
  const freeAll = () => {
    freeUnusedExams();
    afterFreeing();
  };
  const resetToDefaults = () => {
    setMemoryLimit(null);
    resetSavingOptions();
  };
  // A lower limit evicts at once (trimExamCache), and freeing files shrinks
  // the exams, so show what is left.
  useEffect(refresh, [limit, savingOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      className="cache-panel"
      id={id}
      role="dialog"
      aria-labelledby={titleId}
      ref={panelRef}
      style={styleOfPlacement(placement)}
    >
      <div className="cache-panel-heading">
        <div>
          <h2 id={titleId}>{title}</h2>
          <p>{tab.note}</p>
        </div>
        <button
          type="button"
          className="cache-panel-close"
          aria-label={`Close ${title.toLowerCase()}`}
          onClick={onClose}
        >
          <MaterialIcon icon="close" />
        </button>
      </div>
      {!only && <PanelTabs panelId={id} tabId={tabId} onChoose={chooseTab} />}

      <div
        role={only ? undefined : "tabpanel"}
        id={`${id}-body`}
        aria-labelledby={only ? undefined : `${id}-tab-${tabId}`}
      >
        {tabId === "network" && <CacheNetwork now={now} />}
        {tabId === "graphics" && (
          <CacheSpeed
            now={now}
            textures={formatMemory(usage.graphics)}
            readyExams={exams.filter((exam) => exam.has3dReady).length}
          />
        )}
        {tabId === "memory" && (
          <>
            <UsageMeter usage={usage} exams={exams} limit={limit} />
            <LimitChoice limit={limit} panelId={id} />
            <SavingSwitches options={savingOptions} />
            <CachedExams
              exams={exams}
              now={now}
              onFree={freeOne}
              onFreeAll={freeAll}
              onOpen={onClose}
            />
            <p className="cache-breakdown">
              Counted: decoded images {formatMemory(usage.pixels)}, downloaded
              files {formatMemory(usage.files)}, 3D textures{" "}
              {formatMemory(usage.graphics)}
              {usage.app !== null &&
                `, Mirabelle itself ${formatMemory(usage.app)} (measured ${formatAgo(
                  usage.appMeasuredAt,
                  now,
                )})`}
              {usage.app === null &&
                isWholeAppCounted() &&
                ", Mirabelle itself (measuring…)"}
              {usage.browser !== null &&
                `, the browser's own share, estimated ${formatMemory(usage.browser)}`}
              .
            </p>
            <div className="cache-footer">
              <p className="cache-saved">
                <MaterialIcon icon="check_circle" /> Saved in this browser
              </p>
              <button
                type="button"
                className="cache-reset"
                disabled={isAllDefault}
                title="Back to Mirabelle's default limit and switches"
                onClick={resetToDefaults}
              >
                Reset to defaults
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
