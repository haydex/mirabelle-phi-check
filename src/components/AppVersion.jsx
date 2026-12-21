/**
 * The Mirabelle Info card, a side panel of its own (in the right column
 * until a curator moves it, see lib/panelLayout), folded away by its title
 * like the other panels. It answers, in rows with icons:
 * - which version of Mirabelle this is, and of Cornerstone (from its
 *   package file, so shown even when Cornerstone isn't loaded);
 * - what Settings > Viewing > Viewer is set to (Native renderer or
 *   Cornerstone);
 * - on this page, what draws the 3D view, what draws the 2D views, and what
 *   loaded the exam;
 * - whether Cornerstone is loaded, and if so, what needed it, or that it
 *   was shut down when the curator picked the Native renderer.
 *
 * Everything it says about the page is read from the page (the panes that
 * are on it, the volume store, Cornerstone's own cache), so it can't claim
 * more than is true.
 */
import React, { useEffect, useReducer, useRef, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import {
  CORNERSTONE_VERSION,
  RendererSwitchReveal,
  switchViewerHandlers,
} from "@/components/RendererTag";
import { EVENTS, eventTarget, getViewports } from "@/engine";
import {
  cornerstoneIfStarted,
  cornerstonePackagesIfLoaded,
  cornerstoneReasons,
  isCornerstoneShutDown,
  watchCornerstone,
} from "@/engine/cornerstoneLink";
import { Enums } from "@/engine/enums";
import { getVolume as getNativeVolume } from "@/engine/nativeStore";
import { nativePanes, watchNativePanes } from "@/engine/panes";
import {
  useSettings,
  usesNativeEngine,
} from "@/features/settings/settingsStore";
import { messages } from "@/lib/messages";
import { PANEL_ICONS } from "@/lib/panelLayout";

import packageInfo from "../../package.json";

const text = messages.appVersion;

const NATIVE = "native";
const CORNERSTONE = "cornerstone";
const FOLDED_KEY = "mirabelle.appInfo.folded";

// The exam the Native renderer's own panes are showing, if its own loader
// read it: how many images it has, and how many of them Cornerstone holds.
function nativeExamFacts() {
  const volumeId = nativePanes()
    .map((pane) => pane.getVolumeId?.())
    .find(Boolean);
  const volume = volumeId ? getNativeVolume(volumeId) : null;
  if (!volume) return null;
  const cache = cornerstoneIfStarted()?.core?.cache;
  return {
    images: volume.imageIds.length,
    inCornerstone: volume.imageIds.filter((imageId) => cache?.getImage(imageId))
      .length,
  };
}

// Which renderers draw `panes`: the Native renderer, Cornerstone, or both.
function renderersOf(panes, ownPanes) {
  const renderers = [];
  if (panes.some((pane) => ownPanes.has(pane))) renderers.push(NATIVE);
  if (panes.some((pane) => !ownPanes.has(pane))) renderers.push(CORNERSTONE);
  return renderers;
}

// What draws and loads the exam on this page, from the panes that are on it.
// Panes hidden at 1 px still count: they are drawn.
function pageFacts(cornerstoneLoaded) {
  const ownPanes = new Set(nativePanes());
  const panes = getViewports().filter((pane) => pane.element?.isConnected);
  const is3d = (pane) => pane.type === Enums.ViewportType.VOLUME_3D;
  const exam = nativeExamFacts();
  // The Native renderer's 3D pane can show a volume Cornerstone loaded (an
  // exam opened with Cornerstone): the exam is native only when its own
  // store holds it, as a volume, or as the stack one of its own stack panes
  // shows (those only ever show what its own loader read).
  const showsOwnStack = [...ownPanes].some(
    (pane) => pane.type === Enums.ViewportType.STACK && pane.hasVolume?.(),
  );
  const loadedNatively = Boolean(exam) || showsOwnStack || !cornerstoneLoaded;
  return {
    exam,
    hasPanes: panes.length > 0,
    view3d: renderersOf(panes.filter(is3d), ownPanes),
    views2d: renderersOf(
      panes.filter((pane) => !is3d(pane)),
      ownPanes,
    ),
    loading: [loadedNatively ? NATIVE : CORNERSTONE],
  };
}

// Draws the card again when the panes change, an exam finishes loading, or
// Cornerstone is asked for.
function useEngineChanges() {
  const [, redraw] = useReducer((count) => count + 1, 0);
  useEffect(() => {
    const stopWatchingPanes = watchNativePanes(redraw);
    const stopWatchingCornerstone = watchCornerstone(redraw);
    const events = [
      EVENTS.IMAGE_VOLUME_LOADING_COMPLETED,
      EVENTS.ELEMENT_ENABLED,
      EVENTS.ELEMENT_DISABLED,
    ];
    events.forEach((type) => eventTarget.addEventListener(type, redraw));
    return () => {
      stopWatchingPanes();
      stopWatchingCornerstone();
      events.forEach((type) => eventTarget.removeEventListener(type, redraw));
    };
  }, []);
}

/**
 * The facts for the rows about this page. Between exams no pane is on the
 * page for a moment: the rows then keep the last exam's shape, marked
 * `isWaiting` so that their values are hidden. Gone and back again for every
 * exam, they made the card grow and shrink and moved the ones above it.
 */
function useSteadyPageFacts(facts) {
  const lastFacts = useRef(null);
  useEffect(() => {
    if (facts.hasPanes) lastFacts.current = facts;
  });
  if (facts.hasPanes || !lastFacts.current) return facts;
  return { ...lastFacts.current, isWaiting: true };
}

const capitalised = (phrase) =>
  phrase.charAt(0).toUpperCase() + phrase.slice(1);

function RendererChip({ renderer }) {
  const isNative = renderer === NATIVE;
  return (
    <span
      className={`engine-chip engine-chip--${renderer}`}
      {...switchViewerHandlers(renderer)}
      data-tip={isNative ? text.nativeChipHint : text.cornerstoneChipHint}
    >
      <span className="engine-chip__current">
        <MaterialIcon icon={isNative ? "bolt" : "extension"} />
        {isNative ? text.native : text.cornerstone}
      </span>
      <RendererSwitchReveal
        otherLabel={isNative ? text.cornerstone : text.native}
      />
    </span>
  );
}

function EngineRow({ icon, label, renderers, isWaiting = false }) {
  return (
    <div className={`engine-row${isWaiting ? " is-waiting" : ""}`}>
      <MaterialIcon icon={icon} className="engine-row-icon" />
      <span className="engine-row-label">{label}</span>
      <span className="engine-row-value">
        {renderers.map((renderer) => (
          <RendererChip key={renderer} renderer={renderer} />
        ))}
      </span>
    </div>
  );
}

function PageRows({ facts }) {
  if (!facts.hasPanes) return null;
  return (
    <>
      <div className="engine-heading">{text.onThisPage}</div>
      {facts.view3d.length > 0 && (
        <EngineRow
          icon="view_in_ar"
          label={text.view3d}
          renderers={facts.view3d}
          isWaiting={facts.isWaiting}
        />
      )}
      {facts.views2d.length > 0 && (
        <EngineRow
          icon="grid_view"
          label={text.views2d}
          renderers={facts.views2d}
          isWaiting={facts.isWaiting}
        />
      )}
      <EngineRow
        icon="download"
        label={text.loading}
        renderers={facts.loading}
        isWaiting={facts.isWaiting}
      />
    </>
  );
}

// Cornerstone isn't running: it was never loaded on this page, or it has
// been shut down since.
function CornerstoneAway({ title, detail }) {
  return (
    <div className="engine-status engine-status--clear">
      <MaterialIcon icon="check_circle" className="engine-status-icon" />
      <div>
        <div className="engine-status-title">{title}</div>
        <div className="engine-status-detail">{detail}</div>
      </div>
    </div>
  );
}

function CornerstoneLoaded({ version, reasons, exam }) {
  return (
    <div className="engine-status engine-status--loaded">
      <MaterialIcon icon="extension" className="engine-status-icon" />
      <div>
        <div className="engine-status-title">
          {text.cornerstoneLoaded(version)}
        </div>
        {reasons.length > 0 && (
          <div className="engine-status-detail">
            {text.neededBy}:
            <ul className="engine-reasons">
              {reasons.map((reason) => (
                <li key={reason}>{capitalised(reason)}</li>
              ))}
            </ul>
          </div>
        )}
        {exam && (
          <div className="engine-status-detail">
            {text.examImagesInCornerstone(exam)}
          </div>
        )}
      </div>
    </div>
  );
}

function CornerstoneStatus({ cornerstone, exam }) {
  if (!cornerstone) {
    return (
      <CornerstoneAway
        title={text.cornerstoneNotLoaded}
        detail={text.nothingUsesCornerstone}
      />
    );
  }
  if (isCornerstoneShutDown()) {
    return (
      <CornerstoneAway
        title={text.cornerstoneShutDown}
        detail={text.shutDownDetail}
      />
    );
  }
  return (
    <CornerstoneLoaded
      version={cornerstone.version}
      reasons={cornerstoneReasons()}
      exam={exam}
    />
  );
}

// The card's rows under its version line.
function EngineCardRows({ chosen, facts, steadyFacts, cornerstone }) {
  return (
    <>
      <div className="engine-row">
        <MaterialIcon icon="tag" className="engine-row-icon" />
        <span className="engine-row-label">{text.mirabelleVersion}</span>
        <span className="engine-row-value">v{packageInfo.version}</span>
      </div>
      <div className="engine-row">
        <MaterialIcon icon="extension" className="engine-row-icon" />
        <span className="engine-row-label">{text.cornerstoneVersion}</span>
        <span className="engine-row-value">v{CORNERSTONE_VERSION}</span>
      </div>
      <EngineRow icon="tune" label={text.viewerSetting} renderers={[chosen]} />
      <PageRows facts={steadyFacts} />
      <div className="engine-divider" />
      <CornerstoneStatus cornerstone={cornerstone} exam={facts.exam} />
    </>
  );
}

// Whether the card is folded under its title, remembered in this browser
// for every exam and page, like the Tools sections.
function useFolded() {
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(FOLDED_KEY) === "1";
    } catch (error) {
      console.warn(
        "[AppVersion] Couldn't read whether the card is folded:",
        error,
      );
      return false;
    }
  });
  const toggleFolded = () => {
    setFolded((wasFolded) => {
      try {
        localStorage.setItem(FOLDED_KEY, wasFolded ? "0" : "1");
      } catch (error) {
        console.warn(
          "[AppVersion] Couldn't save whether the card is folded:",
          error,
        );
      }
      return !wasFolded;
    });
  };
  return [folded, toggleFolded];
}

const rendererName = (renderer) =>
  renderer === NATIVE ? text.native : text.cornerstone;

// One fact of the folded row: an icon and a short value, the row's full
// wording in its tip.
function FoldedFact({ icon, tip, status, children }) {
  const statusClass = status ? ` engine-fact--${status}` : "";
  return (
    <span className={`engine-fact${statusClass}`} data-tip={tip}>
      <MaterialIcon icon={icon} className="engine-row-icon" />
      {children}
    </span>
  );
}

function RendererFact({ icon, label, renderers, isWaiting = false }) {
  return (
    <FoldedFact
      icon={icon}
      status={isWaiting ? "waiting" : undefined}
      tip={
        isWaiting
          ? label
          : `${label}: ${renderers.map(rendererName).join(" and ")}`
      }
    >
      {renderers.map((renderer) => (
        <span
          key={renderer}
          className={`engine-chip engine-chip--${renderer} engine-chip--icon`}
        >
          <MaterialIcon icon={renderer === NATIVE ? "bolt" : "extension"} />
        </span>
      ))}
    </FoldedFact>
  );
}

// Whether Cornerstone runs: the icons of the card's status line, in colour.
function CornerstoneFact({ cornerstone }) {
  if (!cornerstone) {
    return (
      <FoldedFact
        icon="check_circle"
        status="clear"
        tip={text.cornerstoneNotLoaded}
      />
    );
  }
  if (isCornerstoneShutDown()) {
    return (
      <FoldedFact
        icon="check_circle"
        status="clear"
        tip={text.cornerstoneShutDown}
      />
    );
  }
  return (
    <FoldedFact
      icon="extension"
      status="loaded"
      tip={text.cornerstoneLoaded(cornerstone.version)}
    />
  );
}

// Folded, the card keeps every row as an icon with a short value, so the
// versions and what draws the page stay in sight.
function FoldedFacts({ chosen, facts, cornerstone }) {
  return (
    <div className="engine-facts">
      <FoldedFact
        icon="tag"
        tip={`${text.mirabelleVersion}: v${packageInfo.version}`}
      >
        {packageInfo.version}
      </FoldedFact>
      <FoldedFact
        icon="extension"
        tip={`${text.cornerstoneVersion}: v${CORNERSTONE_VERSION}`}
      >
        {CORNERSTONE_VERSION}
      </FoldedFact>
      <RendererFact
        icon="tune"
        label={text.viewerSetting}
        renderers={[chosen]}
      />
      {facts.hasPanes && facts.view3d.length > 0 && (
        <RendererFact
          icon="view_in_ar"
          label={text.view3d}
          renderers={facts.view3d}
          isWaiting={facts.isWaiting}
        />
      )}
      {facts.hasPanes && facts.views2d.length > 0 && (
        <RendererFact
          icon="grid_view"
          label={text.views2d}
          renderers={facts.views2d}
          isWaiting={facts.isWaiting}
        />
      )}
      {facts.hasPanes && (
        <RendererFact
          icon="download"
          label={text.loading}
          renderers={facts.loading}
          isWaiting={facts.isWaiting}
        />
      )}
      <CornerstoneFact cornerstone={cornerstone} />
    </div>
  );
}

function FoldTitle({ folded, onToggle }) {
  return (
    <h2 id="title" className="engine-panel-title">
      <button
        type="button"
        className="engine-fold"
        aria-expanded={!folded}
        aria-controls="engine-card"
        data-tip={
          folded ? `Show ${text.panelTitle}` : `Fold ${text.panelTitle} away`
        }
        onClick={onToggle}
      >
        <MaterialIcon icon={PANEL_ICONS.info} />
        <span>{text.panelTitle}</span>
        <MaterialIcon icon="expand_more" className="engine-fold-chevron" />
      </button>
    </h2>
  );
}

export default function AppVersion() {
  // Read so the card follows the settings as soon as they change.
  useSettings();
  useEngineChanges();
  const [folded, toggleFolded] = useFolded();
  const cornerstone = cornerstonePackagesIfLoaded()?.core;
  // Shut down, it loads no exam: its code is all that is left of it.
  const cornerstoneInUse = Boolean(cornerstone) && !isCornerstoneShutDown();
  const facts = pageFacts(cornerstoneInUse);
  const steadyFacts = useSteadyPageFacts(facts);
  const chosen = usesNativeEngine() ? NATIVE : CORNERSTONE;

  return (
    <>
      <FoldTitle folded={folded} onToggle={toggleFolded} />
      <div id="engine-card" className="engine-card wrapper" hidden={folded}>
        <EngineCardRows
          chosen={chosen}
          facts={facts}
          steadyFacts={steadyFacts}
          cornerstone={cornerstone}
        />
      </div>
      {folded && (
        <FoldedFacts
          chosen={chosen}
          facts={steadyFacts}
          cornerstone={cornerstone}
        />
      )}
    </>
  );
}
