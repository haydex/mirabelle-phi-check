import React, { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";

import { ExplorerCard } from "@/components/IecExplorer";
import MaterialIcon from "@/components/MaterialIcon";
import { shortcutProps, useShortcut } from "@/features/shortcuts";
import { describeError } from "@/lib/describeError";
import { getRowInfo, peekRowInfo } from "@/lib/iecExplorerData";
import { lastExamId } from "@/lib/lastExamInVr";
import { whoWhenLine } from "@/lib/whoWhen";

import ExamFacts, { ExamPhiFlag } from "./ExamFacts";
import ExplorerGlyph from "./ExplorerGlyph";
import ExplorerKeys, { KeyHintsButton, useKeyHints } from "./ExplorerKeys";
import {
  WORKFLOWS_OF,
  examLabel,
  explorerPathOf,
  numberId,
  viewerPathOf,
  walkOf,
} from "./explorerPlaces";
import { rememberExplorerReturn } from "./explorerReturn";
import { FORMAT_LOOKS, SCOPE_ICONS, WORKFLOW_LOOKS } from "./explorerTones";
import ExamPreview from "./preview/ExamPreview";
import PreviewFrame from "./PreviewFrame";
import { recordRecentPlace } from "./recentPlaces";
import {
  forgetReviewCounts,
  getExamIds,
  getMaskingCounts,
  getReviewActivity,
  getReviewCounts,
  getReviewCreated,
  peekExamIds,
} from "./reviewDirectory";
import { reviewedShare, usePromised } from "./reviewSummary";
import Segmented from "./Segmented";

import "./Explorer.css";

const LIBRARY = "/explore";

const EMPTY_MESSAGES = {
  "dicom:review": "This review has no exams.",
  "dicom:mask": "No exams in this review are flagged for masking.",
  "dicom:check": "No exams in this review are flagged for masking.",
  // Posda lists only the files nobody has rated yet.
  "nifti:review": "No files in this review are waiting to be rated.",
};

// Each workflow's tab: its name and the key that goes to it.
const TABS = {
  review: { label: "Review", shortcut: "explorer.review" },
  mask: { label: "Mask", shortcut: "explorer.mask" },
  check: { label: "Check masks", shortcut: "explorer.check" },
};

const WIDE_KEY = "mirabelle.explorerPreviewWide";

/**
 * A review's exams: the list as it last loaded, at once, and a fresh one as
 * soon as it arrives. `failed` says the fresh one didn't; `retry` asks again.
 */
function useExamList(place) {
  const [ids, setIds] = useState(() => peekExamIds(place));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    setIds(peekExamIds(place));
    setFailed(false);
    getExamIds(place, { fresh: true }).then(
      (fresh) => {
        if (current) setIds(fresh);
      },
      (error) => {
        if (!current) return;
        console.warn(
          "[ExplorerReview] the list didn't load:",
          describeError(error),
        );
        setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [place, attempt]);

  return { ids, failed, retry: () => setAttempt((count) => count + 1) };
}

// The exam chosen on each list, so it is still chosen when the curator comes
// back from the library. This session only.
const chosenExams = new Map();

/**
 * The exam chosen on this list. It starts at `startWith` (an exam asked for
 * in the address, or the one last open in the viewer), else at the one
 * chosen here before.
 */
function useChosenExam(memoryKey, startWith) {
  const starting = () => startWith ?? chosenExams.get(memoryKey) ?? null;
  const [choice, setChoice] = useState(() => ({
    list: memoryKey,
    id: starting(),
  }));
  // Another tab is another list, with a choice of its own.
  const id = choice.list === memoryKey ? choice.id : starting();
  const choose = (next) => {
    chosenExams.set(memoryKey, next);
    setChoice({ list: memoryKey, id: next });
  };
  return [id, choose];
}

// Whether the preview was showing, so it still is when the curator comes
// back from the viewer. This session only.
let previewWasShown = false;

/** Whether the chosen exam's preview shows, and what shows or closes it. */
function usePreviewShown() {
  const [shown, setShown] = useState(previewWasShown);
  const show = (next) => {
    previewWasShown = next;
    setShown(next);
  };
  return [shown, show];
}

/**
 * Whether the preview has its larger size: remembered in this browser, and
 * shared with the library's preview.
 */
export function useWidePreview() {
  const [wide, setWide] = useState(() => {
    try {
      return localStorage.getItem(WIDE_KEY) === "1";
    } catch (error) {
      console.warn(
        "[ExplorerReview] couldn't read the preview's size:",
        describeError(error),
      );
      return false;
    }
  });
  const flip = () => {
    setWide((was) => {
      try {
        localStorage.setItem(WIDE_KEY, was ? "0" : "1");
      } catch (error) {
        // Private mode or a full quota: the size just lasts this visit.
        console.warn(
          "[ExplorerReview] couldn't save the preview's size:",
          describeError(error),
        );
      }
      return !was;
    });
  };
  return [wide, flip];
}

/** The chosen exam's row: what is remembered at once, then what Posda says. */
function useRowInfo(kind, id) {
  const fetched = usePromised(
    () => (id ? getRowInfo(kind, id, { urgent: true }) : null),
    [kind, id],
  );
  return fetched ?? (id ? peekRowInfo(kind, id) : null);
}

function ListMessage({ icon, tone, children, onRetry }) {
  return (
    <div className="explorer-message" role="status">
      <ExplorerGlyph icon={icon} tone={tone} size="large" />
      <p>{children}</p>
      {onRetry && (
        <button type="button" onClick={onRetry}>
          <MaterialIcon icon="refresh" />
          Try again
        </button>
      )}
    </div>
  );
}

function GridSkeleton() {
  return (
    <div className="explorer-skeleton" aria-hidden="true">
      {Array.from({ length: 18 }, (_, index) => (
        <span key={index} />
      ))}
    </div>
  );
}

/**
 * How far along the review is, as a thin bar under the top row. Its words
 * are its tooltip.
 */
function ReviewProgress({ counts }) {
  const share = reviewedShare(counts);
  if (share == null) return null;
  return (
    <span
      className="explorer-progress"
      title={`${counts.reviewed.toLocaleString()} of ${counts.exams.toLocaleString()} reviewed`}
    >
      <span style={{ width: `${share * 100}%` }} />
    </span>
  );
}

/**
 * One review: its exams as a grid of thumbnails across the page. A click,
 * Enter or the preview's button opens an exam in the workflow's viewer, whose
 * Close button comes back here. The button in a thumbnail's corner shows the
 * exam's preview, which then follows the choice as the arrows move it.
 *
 * @param {object} props
 * @param {"dicom" | "nifti"} props.format
 * @param {string} props.vr the review's number
 * @param {"review" | "mask" | "check"} props.workflow
 */
export default function ExplorerReview({ format, vr, workflow }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const place = useMemo(
    () => ({ scope: "vr", format, workflow, id: vr }),
    [format, workflow, vr],
  );
  const walk = walkOf(format, workflow);
  const here = explorerPathOf(place);
  const memoryKey = `explore:${format}:${workflow}:${vr}`;
  const idLabel = examLabel(format);
  const { ids, failed, retry } = useExamList(place);
  const [wide, flipWide] = useWidePreview();
  const [previewShown, showPreview] = usePreviewShown();
  const [hintsShown, flipHints] = useKeyHints();

  // The exam to start on: one asked for in the address (a search result),
  // else the one the curator was last on in the viewer.
  const lastId = lastExamId(walk.page, vr);
  const [chosen, choose] = useChosenExam(
    memoryKey,
    numberId(searchParams.get("exam")) ?? lastId,
  );

  // Coming back from the viewer usually means an exam was just rated, so
  // its row and the review's counts are asked for again. A layout effect:
  // it has to run before the grid below asks for the row itself.
  useLayoutEffect(() => {
    forgetReviewCounts(format, vr);
    if (!lastId) return;
    getRowInfo(walk.kind, lastId, { fresh: true, urgent: true }).catch(() => {
      // Logged by the data layer; the tile keeps what it showed before.
    });
  }, [format, vr, walk.kind, lastId]);

  useEffect(() => {
    recordRecentPlace(place);
  }, [place]);

  const counts = usePromised(
    () => getReviewCounts(format, vr, { urgent: true }),
    [format, vr],
  );
  const masking = usePromised(
    () => (format === "dicom" ? getMaskingCounts(vr) : null),
    [format, vr],
  );
  const activity = usePromised(
    () => (format === "dicom" ? getReviewActivity(vr, { urgent: true }) : null),
    [format, vr],
  );
  // Who scheduled it and when; Posda tells only for DICOM reviews.
  const created = usePromised(
    () => (format === "dicom" ? getReviewCreated(vr, { urgent: true }) : null),
    [format, vr],
  );
  const createdLine = whoWhenLine({ verb: "Created", ...created });

  const listed = Array.isArray(ids);
  const canOpen = listed && ids.length > 0;
  // An exam chosen before the list arrives is shown; one the list turns out
  // not to hold (it was rated away, or another tab's) is not.
  const shownExam = chosen && (!listed || ids.includes(chosen)) ? chosen : null;
  const previewed = previewShown ? shownExam : null;
  const info = useRowInfo(walk.kind, previewed);

  const openExam = (examId) => {
    rememberExplorerReturn(place, here);
    navigate(viewerPathOf(place, examId));
  };
  const goToTab = (name) =>
    navigate(explorerPathOf({ ...place, workflow: name }), { replace: true });
  const workflows = WORKFLOWS_OF[format];
  const tabKey = (name) => () => {
    if (!workflows.includes(name) || name === workflow) return false;
    goToTab(name);
    return `${TABS[name].label} tab`;
  };
  const previewExam = (examId) => {
    choose(examId);
    showPreview(true);
  };
  // Closing it leaves the exam chosen, so it can be brought back.
  const togglePreview = () => {
    if (!shownExam) return false;
    showPreview(!previewShown);
    return previewShown ? "Preview closed" : "Preview shown";
  };

  useShortcut("explorer.review", tabKey("review"));
  useShortcut("explorer.mask", tabKey("mask"));
  useShortcut("explorer.check", tabKey("check"));
  useShortcut("explorer.resume", () => openExam(null), { enabled: canOpen });
  useShortcut("explorer.close", () => navigate(LIBRARY));
  useShortcut("panel.right", togglePreview);

  const tabCount = (name) => (name === "review" ? null : masking?.flagged);
  return (
    <main id="explorer" className="explorer explorer--review">
      <div className="explorer-main">
        <header className="explorer-top">
          <Link
            className="explorer-crumb safe-shot-ui"
            to={LIBRARY}
            title="Back to the library"
            {...shortcutProps("explorer.close")}
          >
            <MaterialIcon icon="arrow_back" />
            Explorer
          </Link>
          <MaterialIcon icon="chevron_right" className="explorer-crumb__next" />
          <p className="explorer-top__name">
            <ExplorerGlyph
              icon={SCOPE_ICONS.vr}
              tone={FORMAT_LOOKS[format].tone}
              title={`${FORMAT_LOOKS[format].label} review`}
            />
            <span className="explorer-top__review">
              {format === "nifti" ? "NIfTI VR" : "VR"}
              <span className="explorer-id">{vr}</span>
            </span>
            {activity && (
              <span className="explorer-top__activity">{activity}</span>
            )}
            {createdLine && (
              <span className="explorer-top__activity explorer-top__byline">
                <MaterialIcon icon="person" />
                {createdLine}
              </span>
            )}
          </p>
          {workflows.length > 1 && (
            <Segmented
              label="Workflow"
              className="explorer-tabs"
              items={workflows.map((name) => ({
                id: name,
                label: TABS[name].label,
                icon: WORKFLOW_LOOKS[name].icon,
                tone: WORKFLOW_LOOKS[name].tone,
                count: tabCount(name),
                active: name === workflow,
                title: `${walkOf(format, name).title}: ${
                  name === "review"
                    ? "every exam of the review"
                    : "the exams flagged for masking"
                }`,
                onClick: () => goToTab(name),
                shortcut: TABS[name].shortcut,
              }))}
            />
          )}
          <button
            type="button"
            className="explorer-primary"
            disabled={!canOpen}
            title={
              lastId
                ? `Open the viewer at the ${idLabel} you were last on`
                : `Open the viewer at the first ${idLabel}`
            }
            onClick={() => openExam(null)}
            {...shortcutProps("explorer.resume")}
          >
            <MaterialIcon icon="play_arrow" />
            {lastId ? "Resume" : "Start"}
          </button>
          {!hintsShown && <KeyHintsButton onShow={flipHints} />}
          {workflow === "review" && <ReviewProgress counts={counts} />}
        </header>

        <section className="explorer-grid" aria-label={`${walk.title} exams`}>
          {!listed && !failed && <GridSkeleton />}
          {!listed && failed && (
            <ListMessage icon="cloud_off" tone="amber" onRetry={retry}>
              This review&apos;s list didn&apos;t load.
            </ListMessage>
          )}
          {listed && ids.length === 0 && (
            <ListMessage icon="inbox" tone="green">
              {EMPTY_MESSAGES[`${format}:${workflow}`]}
            </ListMessage>
          )}
          {canOpen && (
            <ExplorerCard
              // A tab is another list: its own search and filters.
              key={memoryKey}
              layout="page"
              memoryKey={memoryKey}
              kind={walk.kind}
              items={ids}
              currentId={shownExam}
              onSelect={choose}
              onOpen={openExam}
              onPreview={previewExam}
              idLabel={idLabel}
            />
          )}
        </section>

        {hintsShown && (
          <ExplorerKeys
            page="review"
            tabs={workflows.length > 1}
            onHide={flipHints}
          />
        )}
      </div>

      {previewed && (
        <PreviewFrame
          examId={previewed}
          wide={wide}
          onToggleWide={flipWide}
          onClose={togglePreview}
        >
          <ExamPreview
            kind={walk.kind}
            id={previewed}
            volumetric={info?.volumetric}
            modality={info?.modality}
          >
            <ExamPhiFlag
              kind={walk.kind}
              id={previewed}
              bodyPart={info?.bodyPart}
              onOpen={openExam}
            />
          </ExamPreview>
          <ExamFacts
            kind={walk.kind}
            id={previewed}
            info={info}
            idLabel={idLabel}
            onOpen={openExam}
          />
        </PreviewFrame>
      )}
    </main>
  );
}
