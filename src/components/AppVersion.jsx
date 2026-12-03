/**
 * The version card under the Tools panel. It answers, in rows with icons:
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
import React, { useEffect, useReducer } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { CORNERSTONE_VERSION } from "@/components/RendererTag";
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

import packageInfo from "../../package.json";

const text = messages.appVersion;

const NATIVE = "native";
const CORNERSTONE = "cornerstone";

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

const capitalised = (phrase) =>
  phrase.charAt(0).toUpperCase() + phrase.slice(1);

function RendererChip({ renderer }) {
  const isNative = renderer === NATIVE;
  return (
    <span className={`engine-chip engine-chip--${renderer}`}>
      <MaterialIcon icon={isNative ? "bolt" : "extension"} />
      {isNative ? text.native : text.cornerstone}
    </span>
  );
}

function EngineRow({ icon, label, renderers }) {
  return (
    <div className="engine-row">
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
        />
      )}
      {facts.views2d.length > 0 && (
        <EngineRow
          icon="grid_view"
          label={text.views2d}
          renderers={facts.views2d}
        />
      )}
      <EngineRow
        icon="download"
        label={text.loading}
        renderers={facts.loading}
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

export default function AppVersion() {
  // Read so the card follows the settings as soon as they change.
  useSettings();
  useEngineChanges();
  const cornerstone = cornerstonePackagesIfLoaded()?.core;
  // Shut down, it loads no exam: its code is all that is left of it.
  const cornerstoneInUse = Boolean(cornerstone) && !isCornerstoneShutDown();
  const facts = pageFacts(cornerstoneInUse);
  const chosen = usesNativeEngine() ? NATIVE : CORNERSTONE;

  return (
    <div className="engine-card">
      <div className="engine-title">Mirabelle v{packageInfo.version}</div>
      <div className="engine-row">
        <MaterialIcon icon="extension" className="engine-row-icon" />
        <span className="engine-row-label">{text.cornerstoneVersion}</span>
        <span className="engine-row-value">v{CORNERSTONE_VERSION}</span>
      </div>
      <EngineRow icon="tune" label={text.viewerSetting} renderers={[chosen]} />
      <PageRows facts={facts} />
      <div className="engine-divider" />
      <CornerstoneStatus cornerstone={cornerstone} exam={facts.exam} />
    </div>
  );
}
