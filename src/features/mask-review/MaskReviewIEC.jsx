import React from "react";

import { useState, useEffect, useRef } from "react";
import { useSelector, useDispatch, useStore } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";

import {
  Enums,
  setMaskerReviewConfig,
  setStackConfig,
  setVolumeConfig,
  toggleLeftPanel,
  toggleRightPanel,
  reset,
} from "@/features/presentationSlice";

import {
  setTitle,
  setTitleDetail,
  setLoading,
  setOption,
} from "@/features/optionSlice";
import { useHotkeys } from "react-hotkeys-hook";
import { ONE_PRESS, useExamAction } from "@/hooks/useExamAction";
import { describeError } from "@/lib/describeError";
import { notify } from "@/lib/notify";
import { pauseExamDownloads } from "@/lib/examDownloads";
import { messages } from "@/lib/messages";

import { cache } from "@/engine";
import { ExamNotReadError, isNotOneVolume } from "@/engine/dicom/volumeLoader";
import {
  loadPlainStack,
  loadPlainVolume,
  unreadExamNotice,
} from "@/lib/examVolume";
import {
  getIECInfo,
  decacheVolume,
  removeCachedImages,
  showHeldVolumeProgress,
} from "@/utilities";
import { getDicomDetails } from "@/visualreview";
import { getMaskingDetails, setMaskingStatus } from "@/masking.js";
import { describeMaskingParameters } from "@/lib/maskingParameters";
import { usePreviousMaskOverlay } from "@/features/mask/usePreviousMaskOverlay";
import { maskStepTarget } from "@/features/mask/MaskReviewSwitch";
import { noteStepSwitch } from "@/features/mask/oneExamStep";
import { STEP_ICONS } from "@/lib/stepIcons";
import { examStartValue } from "@/features/settings/settingsStore";
import { examStartVolumeView } from "@/features/settings/toolDefaults";
import useReopenOnViewerChange from "@/hooks/useReopenOnViewerChange";

import LoadingSpinner from "@/components/LoadingSpinner";
import { VolumeView } from "@/features/volume-view";
import {
  HeldViewer,
  NativeStackView,
  NativeVolumeView,
} from "@/features/native-view";
import { StackView } from "@/features/stack-view";
import { ToolsPanel } from "@/features/tools";
import useCornerstoneToolGroups from "@/features/tools/useCornerstoneToolGroups";
import OperationsPanel from "@/components/OperationsPanel";
import NavigationPanel from "@/components/NavigationPanel";
import IecExplorer from "@/components/IecExplorer";
import FilterPanel from "@/components/FilterPanel";
import { DetailsPanel } from "@/features/details";
import { beginPhiCheck, scanExamForPhi, usePhiCheck } from "@/features/phi";

import RouteLayout from "@/components/RouteLayout";
import ViewportPlaceholder from "@/components/ViewportPlaceholder";
import ViewportGridPlaceholder from "@/components/ViewportGridPlaceholder";

import "./MaskReviewIEC.css";

/**
 * The button on "nothing to review yet": the same move as the header's
 * Mask | Review switch, to this exam's Mask step, where the mask it is
 * waiting for is made. Null off the mask routes.
 *
 * @param {string} pathname the router's own, without the app's base path
 */
function goToMaskAction(pathname, navigate) {
  const target = maskStepTarget(pathname);
  if (!target) return null;
  return {
    label: messages.viewport.goToMask,
    icon: STEP_ICONS.mask,
    onClick: () => {
      noteStepSwitch(target);
      navigate(target.paths.mask);
    },
  };
}

function transformDetails(details, maskingDetails) {
  return {
    IEC: details.image_equivalence_class_id,
    "Images in IEC": details.file_count,
    //'Processing Status': details.processing_status,
    "Review Status": details.review_status,
    "Masking Status": maskingDetails?.masking_status,
    ...describeMaskingParameters(maskingDetails?.masking_parameters),
    Modality: details.modality,
    "Patient ID": details.patient_id,
    "Series Instance UID": details.series_instance_uid,
    "Series Description": details.series_description,
    "Body Part Examined": details.body_part_examined,
    Path: details.path,
    download_path: `/papi/v1/masking/${details.image_equivalence_class_id}/reviewfiles/download`,
    download_name: `mask_review_${details.image_equivalence_class_id}.zip`,
  };
}

const isSameList = (a, b) =>
  a.length === b.length && a.every((item, index) => item === b[index]);

export default function MaskReviewIEC({
  iec,
  vr,
  noIecs,
  maskingStatus,
  dicomType,
  dicomTypeOptions,
  onNext = () => {},
  onPrevious = () => {},
  hasNext = true,
  hasPrevious = true,
}) {
  // const [showLeftPanel, setShowLeftPanel] = useState(true);
  // const [showRightPanel, setShowRightPanel] = useState(true);
  // const toggleLeftPanel = () => setShowLeftPanel(v => !v);
  // const toggleRightPanel = () => setShowRightPanel(v => !v);

  const dispatch = useDispatch();
  const store = useStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // Hide the filter panel in the mask review VR route UI while keeping the
  // implementation intact. To bring it back, flip this to `true` and restore
  // grid-rows-[auto,1fr,auto] in MaskReviewIEC.css.
  const showFilterPanel = true;

  const showLeftPanel = useSelector(
    (s) => s.presentation.panelConfig.open.left,
  );
  const showRightPanel = useSelector(
    (s) => s.presentation.panelConfig.open.right,
  );
  console.log(
    "showLeftPanel:",
    showLeftPanel,
    "showRightPanel:",
    showRightPanel,
  );
  const handleToggleLeft = () => dispatch(toggleLeftPanel());
  const handleToggleRight = () => dispatch(toggleRightPanel());

  const [volumeId, setVolumeId] = useState();
  const [imageIds, setImageIds] = useState();
  const [frameCounts, setFrameCounts] = useState();

  // Cornerstone's tool groups, which its panes and the Tools panel work
  // through. With the Native renderer chosen they are only made when an exam
  // needs Cornerstone (cornerstoneFor, in the load below).
  const { toolGroup, toolGroup3d, cornerstoneFor } =
    useCornerstoneToolGroups(iec);
  const preset3d = useSelector((state) => state.options.preset);
  const optionsDecimate = useSelector((state) => state.options.decimate);

  const [isInitialized, setIsInitialized] = useState(false);
  const [isErrored, setIsErrored] = useState(false);
  // The exam has no masked files to review (e.g. masking status "created").
  const [hasNoFrames, setHasNoFrames] = useState(false);

  const [volumetric, setVolumetric] = useState(true);
  // Whether the Native renderer loaded the exam on screen, and so draws it
  // (Settings > Viewing > Viewer). Cornerstone does otherwise.
  const [isNativeExam, setIsNativeExam] = useState(false);
  // Why the Native renderer couldn't read the exam on screen (one of its
  // loader's fixed phrases), while the curator hasn't asked for Cornerstone
  // to open it.
  const [unreadReason, setUnreadReason] = useState(null);
  // The exam the curator asked to open with Cornerstone, from that notice.
  const cornerstoneExamRef = useRef(null);
  // null until fetched — the layout shell renders before these arrive, so the
  // details panel gates on them instead of assuming they exist.
  const [details, setDetails] = useState(null);
  const [maskingDetails, setMaskingDetails] = useState(null);
  // Bumped by "Reload Image" to re-run the load effect after the cached exam
  // has been dropped, re-fetching any slices that failed to download.
  const [reloadToken, setReloadToken] = useState(0);
  const loadRequestRef = useRef(0);
  const toolOptionsExamRef = useRef(null);
  const sourceIndicesRef = useRef(null);

  // The submitted mask's amber overlay — the box these already-masked images
  // were masked with, drawn from the same masking_parameters the details
  // panel formats. Lets the reviewer check the applied blackout against the
  // stored geometry without leaving the route. Shared with the mask route.
  usePreviousMaskOverlay({
    isInitialized,
    volumetric,
    volumeId,
    imageIds,
    sourceIndices: sourceIndicesRef.current,
    maskingDetails,
  });

  let viewer;

  // Fire a resize event whenever the right and left panels toggle
  useEffect(() => {
    window.dispatchEvent(new Event("resize"));
  }, [showLeftPanel, showRightPanel]);

  // Load the volume into the cache
  useEffect(() => {
    if (!iec) return; // nothing to load when IEC is not selected
    console.log("MaskReviewIEC useEffect[iec]:", iec);
    const requestId = ++loadRequestRef.current;
    let isCancelled = false;
    const isStale = () => isCancelled || requestId !== loadRequestRef.current;

    const initialize = async () => {
      // Don't show the previous exam's details (or its context beside the
      // title) while the new ones are fetched — the layout shell stays
      // mounted across IEC navigation.
      setIsErrored(false);
      setUnreadReason(null);
      setDetails(null);
      setMaskingDetails(null);
      dispatch(setTitleDetail(null));
      // Spinner up from the very first moment. The VR route also sets it on
      // IEC navigation, but the single-exam route doesn't set it at all —
      // and either way the load below is what takes it down.
      dispatch(setLoading(true));
      beginPhiCheck(`iec-masked:${iec}`);

      let decimate_count = optionsDecimate;
      const requestedDecimateCount =
        decimate_count === 0
          ? 2000 // Maximum number of frames to load if decimate is set to 0 (no decimation)
          : decimate_count;

      let volumeId = `mask-review-${iec}-decimate-${decimate_count}`;
      // An exam still in memory from an earlier visit says at once how much
      // of it is here, so the indicator doesn't start again from nothing.
      showHeldVolumeProgress(volumeId);
      //let segmentationId = `mask-review-${iec}-seg`;

      // These go out together, so the load below starts one round trip after
      // navigation rather than three. The details are shown as soon as they're
      // in: the Details panel, and the PHI check of its rows, don't need the rest.
      const detailsRequest = getDicomDetails(iec).then((details) => {
        if (!isStale()) {
          setDetails(details);
          dispatch(
            setTitleDetail(
              [iec, details.modality, details.series_description]
                .filter(Boolean)
                .join(" · "),
            ),
          );
        }
        return details;
      });
      // The PHI check starts on the frames as soon as they're in, and learns from
      // the details what they are.
      const framesRequest = getIECInfo(iec, true, requestedDecimateCount).then(
        (info) => {
          if (!isStale()) {
            scanExamForPhi(`iec-masked:${iec}`, {
              imageIds: info.frames,
              frameCounts: info.frameCounts,
              examFacts: detailsRequest.then((details) => ({
                volumeId: details.volumetric ? volumeId : undefined,
                bodyPart: details.body_part_examined,
              })),
            });
          }
          return info;
        },
      );
      // The masked images load without the masking details, which only feed the
      // overlay and the details rows, so the load doesn't wait for them. A
      // failure is held, so it's never left unhandled, and still stops the
      // review once the load is under way, as it always has.
      const maskingRequest = getMaskingDetails(iec).then(
        (found) => ({ found }),
        (failure) => ({ failure }),
      );
      const showMaskingDetails = async () => {
        const { found, failure } = await maskingRequest;
        if (failure) throw failure;
        if (!isStale()) setMaskingDetails(found);
      };
      const [details, { frames, frameCounts, sourceIndices }] =
        await Promise.all([detailsRequest, framesRequest]);
      if (isStale()) {
        console.log("---------------> detail/info fetches cancelled");
        return;
      }

      const { volumetric } = details;
      sourceIndicesRef.current = sourceIndices;
      setImageIds(frames);
      setFrameCounts(frameCounts);

      setVolumeId(volumeId);
      setVolumetric(volumetric); // still update state
      //setSegmentationId(segmentationId);

      // Configure the UI for this exam type NOW — as soon as we know whether
      // it's a volume or a stack, and before the (slow) image load. This
      // fully populates the tools panel and operations bar behind the
      // spinner instead of leaving them empty until the load finishes.
      const configureStackPage = () => {
        dispatch(setTitle("Mask Stack Review"));
        dispatch(setStackConfig());
        dispatch(setOption({ key: "view", value: Enums.ViewOptions.STACK }));
      };

      // Every frame streams in the background: the first shows as soon
      // as it lands, scrolling doesn't wait on each one, and the
      // indicator counts them in. It comes down once every frame is in.
      const loadAsStack = async () => {
        const shownNatively = await loadPlainStack({
          imageIds: frames,
          onLoaded: () => {
            if (isStale()) return;
            dispatch(setLoading(false));
          },
          withCornerstone: cornerstoneExamRef.current === iec,
          cornerstoneFor,
        });
        if (isStale()) return;
        setIsNativeExam(shownNatively);
      };

      // An exam listed as a volume whose masked images don't make one (they
      // don't say where their slices lie, say) is shown as a stack instead.
      // The page is set up again for one, and the PHI check, which was
      // waiting for the volume, starts over on the images alone.
      const showAsStackInstead = async (reason) => {
        notify.info(messages.engine.shownAsStack(reason));
        setVolumetric(false);
        dispatch(reset());
        dispatch(setMaskerReviewConfig());
        configureStackPage();
        scanExamForPhi(`iec-masked:${iec}`, {
          imageIds: frames,
          frameCounts,
          bodyPart: details.body_part_examined,
        });
        await loadAsStack();
      };

      dispatch(reset());
      dispatch(setMaskerReviewConfig());
      if (volumetric) {
        dispatch(setTitle("Mask Volume Review"));
        dispatch(setVolumeConfig());
        dispatch(setOption({ key: "view", value: examStartVolumeView() }));
      } else {
        configureStackPage();
      }
      // Only for a new exam: its tool groups are new. Reloading this one, or changing
      // Decimate, keeps the tools the curator has chosen.
      if (toolOptionsExamRef.current !== iec) {
        toolOptionsExamRef.current = iec;
        dispatch(
          setOption({
            key: "leftClick",
            value: Enums.LeftClickOptions.WINDOW_LEVEL,
          }),
        );
        dispatch(
          setOption({ key: "rightClick", value: Enums.RightClickOptions.PAN }),
        );
        // The submitted mask's box starts at the Settings default, or as the
        // last exam had it when Settings carries it across the review.
        const { prevMaskOpacity, prevMaskVisible } = store.getState().options;
        dispatch(
          setOption({
            key: "prevMaskOpacity",
            value: examStartValue("prevMaskOpacity", {
              current: prevMaskOpacity,
            }),
          }),
        );
        dispatch(
          setOption({
            key: "prevMaskVisible",
            value: examStartValue("prevMaskVisible", {
              current: prevMaskVisible,
            }),
          }),
        );
      }

      // An exam that was never masked has no review files, so reviewfiles
      // comes back empty. There is nothing to load: sizing the cache for zero
      // frames reads an undefined imageId, and the viewer would mount on a
      // volume that was never created. Show an empty state instead.
      if (frames.length === 0) {
        await showMaskingDetails();
        if (isStale()) return;
        setHasNoFrames(true);
        dispatch(setLoading(false));
        return;
      }

      try {
        // for testing error handling
        if (volumetric) {
          // A new mask makes new masked images. A volume kept from an earlier
          // visit, by either viewer, would go on showing the old ones.
          const kept = cache.getVolume(volumeId);
          if (kept && !isSameList(kept.imageIds, frames)) {
            decacheVolume(volumeId);
          }
          // Previously visited exams stay cached (instant back-navigation),
          // and the least-recently-viewed ones go if this one wouldn't fit.
          // The completion callback, not the volume's creation, takes the
          // spinner down, once the pixel data has actually streamed in.
          try {
            const shownNatively = await loadPlainVolume({
              imageIds: frames,
              volumeId,
              onLoaded: () => {
                if (isStale()) return;
                dispatch(setLoading(false));
              },
              withCornerstone: cornerstoneExamRef.current === iec,
              cornerstoneFor,
            });
            if (isStale()) {
              console.log(
                "---------------> the masked volume's load cancelled",
              );
              return;
            }
            setIsNativeExam(shownNatively);
          } catch (error) {
            if (!isNotOneVolume(error)) throw error;
            if (isStale()) return;
            await showAsStackInstead(error.reason);
            if (isStale()) return;
          }
        } else {
          await loadAsStack();
          if (isStale()) return;
        }
        // throw new Error("This is a test error");
      } catch (error) {
        console.error(describeError(error));
        // A load abandoned by navigation may fail against torn-down state, or
        // lose a cache reservation the live exam has since taken — that's
        // expected, and must not flag the exam now on screen as errored.
        if (isCancelled || requestId !== loadRequestRef.current) return;
        // Not a failure: the Native renderer doesn't read this exam. The
        // page says why, and offers Cornerstone where it may read it.
        if (error instanceof ExamNotReadError) {
          setUnreadReason(error.reason);
          dispatch(setLoading(false));
          return;
        }
        notify.error(error, messages.errors.loadImage);
        setIsErrored(true);
        // The load never completes, so its completion callback won't take
        // the spinner down — clear it here.
        dispatch(setLoading(false));
      }

      if (isCancelled || requestId !== loadRequestRef.current) {
        console.log("---------------> initialization cancelled after loading");
        return;
      }

      // Volume and stack exams both take the spinner down once their frames
      // have streamed in (callbacks above).
      setIsInitialized(true);
      await showMaskingDetails();
    };

    setIsInitialized(false);
    setHasNoFrames(false);
    // Catch failures from awaits that run before the inner try (e.g. the
    // detail/info fetches), so a thrown ApiError surfaces as a toast and a
    // clean viewport instead of an unhandled promise rejection.
    initialize().catch((error) => {
      if (isCancelled || requestId !== loadRequestRef.current) return;
      console.error(describeError(error));
      notify.error(error, messages.errors.loadImage);
      setIsErrored(true);
      dispatch(setLoading(false));
    });

    return () => {
      isCancelled = true;
      // Leaving the exam: hold the rest of its download until it is
      // loaded again, so it doesn't compete with the next exam's.
      pauseExamDownloads();
      // Leaving mid-load: the completion callback for this exam is stale and
      // will never clear the spinner — don't leave it up. A follow-up load
      // turns it straight back on.
      dispatch(setLoading(false));
    };
  }, [iec, optionsDecimate, reloadToken]);

  // Drop the cached exam and load it again, retrying any slices that failed
  // to download (failed frames are never cached). Same as MaskIEC.
  function handleReload() {
    if (volumetric && volumeId) {
      decacheVolume(volumeId);
    } else if (imageIds?.length) {
      removeCachedImages(imageIds);
    }
    setReloadToken((token) => token + 1);
  }

  // Opens the exam on screen with Cornerstone, after the notice that the
  // Native renderer can't read it.
  function handleOpenWithCornerstone() {
    cornerstoneExamRef.current = iec;
    setReloadToken((token) => token + 1);
  }

  // Picking the other viewer in Settings opens this exam again with it,
  // whichever one the curator had asked for before.
  const nativeIsChosen = useReopenOnViewerChange(() => {
    cornerstoneExamRef.current = null;
    handleReload();
  });

  // The images aren't on screen, and so can't be judged, after a failed load
  // or while an exam the Native renderer can't read waits for the curator.
  const imagesNotShown = isErrored || Boolean(unreadReason);

  function handleFilterAction({
    maskingStatus: newMaskingStatus,
    dicomType: newDicomType,
  }) {
    navigate(
      `/mask/review/vr/${vr}/*/${newMaskingStatus || "All"}/${newDicomType || "All"}`,
    );
  }

  // Not the same pixels as the original exam: what was masked should be gone, so
  // this has its own flags, and anything flagged here survived the mask.
  usePhiCheck(
    iec ? `iec-masked:${iec}` : null,
    details ? transformDetails(details, maskingDetails) : null,
    imagesNotShown,
  );

  const runExamAction = useExamAction(iec);

  useHotkeys("a", () => handleOperationAction("accept mask"), ONE_PRESS);
  useHotkeys("r", () => handleOperationAction("reject mask"), ONE_PRESS);
  useHotkeys("s", () => handleOperationAction("skip mask"), ONE_PRESS);
  useHotkeys("n", () => handleOperationAction("nonmaskable mask"), ONE_PRESS);

  const MASK_REVIEW_MESSAGES = {
    "accept mask": messages.mask.accepted,
    "reject mask": messages.mask.rejected,
    "skip mask": messages.mask.skipped,
    "nonmaskable mask": messages.mask.notMaskable,
  };

  async function handleOperationAction(action) {
    const successMessage = MASK_REVIEW_MESSAGES[action];
    if (!successMessage) {
      console.warn(`Unknown action: ${action}`);
      return;
    }
    if (imagesNotShown && action === "accept mask") {
      notify.info(messages.errors.imagesNotSeen);
      return;
    }
    await runExamAction(async (isStillHere) => {
      try {
        await setMaskingStatus(iec, action);
        notify.success(successMessage);
        if (isStillHere()) onNext();
      } catch (error) {
        notify.error(error, messages.errors.saveStatus);
      }
    });
  }

  if (!iec) {
    return (
      <RouteLayout
        routeName="mask-review-vr"
        panels={{
          navigation: (
            <NavigationPanel
              onNext={onNext}
              onPrevious={onPrevious}
              hasNext={hasNext}
              hasPrevious={hasPrevious}
              currentId={iec}
              idLabel="IEC"
            />
          ),
          explorer: <IecExplorer />,
          // Empty cards hold the places of Tools and Details, so the columns
          // don't move when the first exam opens.
          tools: (
            <div className="side-panel">
              <div className="wrapper" />
            </div>
          ),
          details: (
            <div className="side-panel">
              <div className="wrapper" />
            </div>
          ),
        }}
        middlePanel={
          <>
            {showFilterPanel && vr && (
              <FilterPanel
                vr={vr}
                maskingStatus={maskingStatus}
                dicomType={dicomType}
                dicomTypeOptions={dicomTypeOptions}
                onAction={handleFilterAction}
              />
            )}
            {noIecs && (
              <ViewportPlaceholder message={messages.filters.noResults} />
            )}
          </>
        }
        showLeftPanel={showLeftPanel}
        showRightPanel={true}
      />
    );
  }

  // The layout shell (nav, tools panel, operations bar) renders immediately —
  // before the detail fetches and the image load — with the app-wide spinner
  // floating above it, exactly like MaskIEC. The viewer mounts once the
  // volume shell / frame list exists and its panes fill in as images stream.
  if (isErrored) {
    // Load failures are surfaced as a toast; keep the viewport itself clean
    // with a neutral placeholder so navigation still works.
    viewer = (
      <ViewportGridPlaceholder
        single={!volumetric}
        paneNote={messages.viewport.paneNote.failed}
      >
        <ViewportPlaceholder
          action={{ label: "Reload Image", onClick: handleReload }}
        />
      </ViewportGridPlaceholder>
    );
  } else if (unreadReason) {
    viewer = (
      <ViewportGridPlaceholder
        single={!volumetric}
        paneNote={messages.viewport.paneNote.unread}
      >
        <ViewportPlaceholder
          {...unreadExamNotice(unreadReason, handleOpenWithCornerstone)}
        />
      </ViewportGridPlaceholder>
    );
  } else if (hasNoFrames) {
    viewer = (
      // No pane notes: they would say the message four more times.
      <ViewportGridPlaceholder single={!volumetric}>
        <ViewportPlaceholder
          icon={STEP_ICONS.review}
          message={messages.viewport.noMaskedImages}
          detail={messages.viewport.noMaskedImagesDetail}
          action={goToMaskAction(pathname, navigate)}
        />
      </ViewportGridPlaceholder>
    );
  } else if (isInitialized && volumetric && isNativeExam) {
    viewer = (
      <NativeVolumeView
        volumeId={volumeId}
        preset3d={preset3d}
        modality={details?.modality}
      />
    );
  } else if (isInitialized && isNativeExam) {
    viewer = <NativeStackView frames={imageIds} />;
    // Cornerstone's viewers work through its tool groups, which exist once it
    // has been made ready for this exam.
  } else if (isInitialized && toolGroup) {
    if (volumetric) {
      console.log(">>>>> about to pass volumeId=", volumeId);
      viewer = (
        <VolumeView
          volumeId={volumeId}
          preset3d={preset3d}
          toolGroup={toolGroup}
          toolGroup3d={toolGroup3d}
          modality={details?.modality}
          onToggleLeftPanel={handleToggleLeft}
          onToggleRightPanel={handleToggleRight}
        />
      );
    } else {
      viewer = (
        <StackView
          toolGroup={toolGroup}
          frames={imageIds}
          onToggleLeftPanel={handleToggleLeft}
          onToggleRightPanel={handleToggleRight}
        />
      );
    }
  } else {
    // Images still loading: the viewer held from the last exam, or else the
    // empty viewport grid (a single pane for a stack, 2x2 for a volume) so
    // the layout is there from the first frame. volumetric defaults to true
    // before details arrive, so a volume shows four panes immediately.
    viewer = null;
  }

  // While the images load, the Native viewer stays on the page, waiting for
  // them (HeldViewer), instead of going away and being built again.
  viewer = (
    <HeldViewer
      viewer={viewer}
      volumetric={volumetric}
      placeholder={<ViewportGridPlaceholder single={!volumetric} />}
    />
  );

  return (
    <RouteLayout
      routeName={vr ? "mask-review-vr" : undefined}
      panels={{
        navigation: (
          <NavigationPanel
            onNext={onNext}
            onPrevious={onPrevious}
            hasNext={hasNext}
            hasPrevious={hasPrevious}
            currentId={iec}
            idLabel="IEC"
          />
        ),
        explorer: vr && <IecExplorer />,
        // With Cornerstone as the viewer, the shell renders before its tool
        // groups exist, and the Tools panel sets its tools up on them as it
        // mounts: until then an empty card holds its place, so its column
        // doesn't shut for a moment. With the Native renderer the panel
        // needs none, and takes them if an exam brings Cornerstone in.
        tools:
          (toolGroup && toolGroup3d) || nativeIsChosen ? (
            <ToolsPanel
              toolGroup={toolGroup}
              toolGroup3d={toolGroup3d}
              preset3d={preset3d}
              frameCounts={frameCounts}
              onPresetChange={
                (value) => dispatch(setOption({ key: "preset", value })) // ← dispatch changes
              }
            />
          ) : (
            <div className="side-panel">
              <div className="wrapper" />
            </div>
          ),
        // Null while the exam's details are on their way: the card stays where
        // it is, with its values blank.
        details: (
          <DetailsPanel
            details={details && transformDetails(details, maskingDetails)}
            onReload={handleReload}
            whoWhen={{
              reviewedBy: details?.update_user,
              reviewedAt: details?.update_date,
              vr,
            }}
          />
        ),
      }}
      middlePanel={
        <>
          {showFilterPanel && vr && (
            <FilterPanel
              vr={vr}
              maskingStatus={maskingStatus}
              dicomType={dicomType}
              dicomTypeOptions={dicomTypeOptions}
              onAction={handleFilterAction}
            />
          )}
          {viewer}
          <OperationsPanel onAction={handleOperationAction} />
        </>
      }
      showLeftPanel={showLeftPanel}
      showRightPanel={showRightPanel}
    />
  );
}
