import { useContext, useMemo } from "react";
import { useSelector } from "react-redux";

import { IecExplorerContext, examIdOf } from "@/components/IecExplorerContext";
import { useSegments } from "@/features/seg/segmentStore";
import { useNativeEngineChoice } from "@/features/settings/settingsStore";
import useExamFacts from "@/hooks/useExamFacts";

import { formatCount, plural, shareOf } from "./readoutShape";
import { useReviewTally } from "./reviewTally";
import useMaskReadouts from "./useMaskReadouts";
import usePaneReadouts from "./usePaneReadouts";
import usePhiReadout from "./usePhiReadout";

const currentIdOf = (explorer) =>
  explorer?.currentId == null ? null : String(explorer.currentId);

/** Details: the exam's modality and number of images; it fills as it loads. */
function useDetailsReadout(explorer) {
  const facts = useExamFacts(explorer?.kind ?? null, currentIdOf(explorer));
  const loading = useSelector((state) => state.options.loading);
  const progress = useSelector((state) => state.options.loadingProgress);
  const words = [facts.modality, facts.images, facts.size].filter(Boolean);
  return {
    value: facts.modality ?? "–",
    unit: facts.count == null ? undefined : formatCount(facts.count),
    share: loading ? (progress == null ? null : progress / 100) : 1,
    tone: "memory",
    busy: loading,
    tip: words.length ? words.join(" · ") : "Not known yet",
  };
}

/** Navigation: where this exam is in the review; the ring, how much is done. */
function useNavigationReadout(explorer) {
  const tally = useReviewTally();
  const ids = useMemo(
    () => (Array.isArray(explorer?.items) ? explorer.items.map(examIdOf) : []),
    [explorer?.items],
  );
  if (ids.length === 0) return null;
  const at = ids.indexOf(currentIdOf(explorer)) + 1;
  const counted = tally.kind === explorer.kind;
  const finished = counted
    ? Object.values(tally.counts).reduce((sum, count) => sum + count, 0)
    : 0;
  return {
    value: at > 0 ? formatCount(at) : "–",
    unit: `/${formatCount(ids.length)}`,
    share: counted ? shareOf(finished, ids.length) : null,
    tone: "network",
    tip: `exam ${formatCount(at)} of ${formatCount(ids.length)}${
      counted ? ` · ${formatCount(finished)} done` : ""
    }`,
  };
}

/** Segments: how many are drawn, of how many. */
function useSegmentsReadout() {
  const { open, segments } = useSegments();
  if (!open) return null;
  const kept = segments.filter((segment) => !segment.removed);
  const drawn = kept.filter((segment) => segment.visible).length;
  return {
    value: formatCount(drawn),
    unit: `/${formatCount(kept.length)}`,
    share: shareOf(drawn, kept.length),
    tone: "graphics",
    tip: `${plural(drawn, "segment")} shown of ${formatCount(kept.length)}`,
  };
}

/** Mirabelle Info: which viewer draws the images. */
function useInfoReadout() {
  const native = useNativeEngineChoice();
  return {
    value: native ? "Native" : "CS",
    share: null,
    tone: "graphics",
    tip: native ? "Viewer: Native renderer" : "Viewer: Cornerstone",
  };
}

/**
 * What each side panel's icon reads out on a rail, by panel id
 * (lib/panelLayout), plus the Slices icon's slice number and the window and
 * zoom for the mouse tools under Tools (RailTools, by tool id). Tools itself
 * has none.
 *
 * @returns {Record<string, import("./readoutShape").Readout | null>}
 */
export default function usePanelReadouts() {
  const explorer = useContext(IecExplorerContext);
  const phi = usePhiReadout();
  const { masks } = useMaskReadouts();
  const details = useDetailsReadout(explorer);
  const navigation = useNavigationReadout(explorer);
  const seg = useSegmentsReadout();
  const info = useInfoReadout();
  const pane = usePaneReadouts();
  return {
    phi,
    masks,
    details,
    navigation,
    seg,
    info,
    slices: pane.slices,
    window: pane.window,
    zoom: pane.zoom,
  };
}
