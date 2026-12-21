import React from "react";

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";
import { useNavigate } from "react-router-dom";

import {
  Enums,
  setVisualReviewConfig,
  setStackConfig,
  setTomoConfig,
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
import { describeError } from "@/lib/describeError";
import { notify } from "@/lib/notify";
import { pauseExamDownloads } from "@/lib/examDownloads";
import { messages } from "@/lib/messages";
import { useHotkeys } from "react-hotkeys-hook";
import { ONE_PRESS, useExamAction } from "@/hooks/useExamAction";
import {
  cornerstoneTools,
  isCornerstoneStarted,
  needCornerstone,
} from "@/engine/cornerstoneLink";

import createImageIdsAndCacheMetaData from "@/lib/createImageIdsAndCacheMetaData";
import {
  loadVolumeAndSegmentation,
  getOtherIECsForFOR,
  getImageIdsFromIEC,
  loadStackSegmentation,
  loadVolumeAsync,
  loadVolumeNativelyAsync,
  loadVolumeSegmentation,
  loadSEGSegmentation,
  loadSEGSegmentationNatively,
  getFiles,
  fetchFileAsArrayBuffer,
  getIECInfo,
  decacheVolume,
  removeCachedImages,
  showHeldVolumeProgress,
} from "@/utilities";
import { cache } from "@/engine";
import { ExamNotReadError, isNotOneVolume } from "@/engine/dicom/volumeLoader";
import { removeAllLabelLayers } from "@/engine/labels/labelLayers";
import {
  loadPlainStack,
  loadPlainVolume,
  unreadExamNotice,
} from "@/lib/examVolume";
import {
  getDicomDetails,
  setDicomStatus,
  setMaskingFlag,
} from "@/visualreview";
import { getMaskingDetails } from "@/masking.js";
import { describeMaskingParameters } from "@/lib/maskingParameters";

import Header from "@/components/Header";

import LoadingSpinner from "@/components/LoadingSpinner";
import { VolumeView } from "@/features/volume-view";
import {
  HeldViewer,
  NativeStackView,
  NativeVolumeView,
} from "@/features/native-view";
import { usesNativeEngine } from "@/features/settings/settingsStore";
import useReopenOnViewerChange from "@/hooks/useReopenOnViewerChange";
import { StackView } from "@/features/stack-view";
import { TomoControls, TomoView, isTomoStack } from "@/features/tomo-view";
import { ToolsPanel } from "@/features/tools";
import { examStartVolumeView } from "@/features/settings/toolDefaults";
import OperationsPanel from "@/components/OperationsPanel";
import NavigationPanel from "@/components/NavigationPanel";
import IecExplorer from "@/components/IecExplorer";
import FilterPanel from "@/components/FilterPanel";
import { DetailsPanel } from "@/features/details";
import { beginPhiCheck, scanExamForPhi, usePhiCheck } from "@/features/phi";
import { useAutoMaskBoxes } from "@/features/auto-mask/useAutoMask";
import { SegPanel, closeSegments, openSegments } from "@/features/seg";
import ViewportPlaceholder from "@/components/ViewportPlaceholder";

import { Context } from "@/components/Context.js";
import RouteLayout from "@/components/RouteLayout";
import ViewportGridPlaceholder from "@/components/ViewportGridPlaceholder";

import "./DicomReviewIEC.css";

// Cornerstone's own, reached through engine/cornerstoneLink: a stand-in until
// it is loaded.
const { ToolGroupManager } = cornerstoneTools;

function transformDetails(details, maskingDetails, imageId) {
  let ret = {
    IEC: details.image_equivalence_class_id,
    "Images in IEC": details.file_count,
    //'Processing Status': details.processing_status,
    "Review Status": details.review_status,
    // The masking record, when this IEC has one — the same rows the mask
    // routes show, so an exam reads the same wherever it's opened. An IEC
    // that has never been masked has no status and no parameters, and these
    // rows simply don't appear.
    "Masking Status": maskingDetails?.masking_status,
    ...describeMaskingParameters(maskingDetails?.masking_parameters),
    Modality: details.modality,
    "Patient ID": details.patient_id,
    "Series Instance UID": details.series_instance_uid,
    "Series Description": details.series_description,
    "Body Part Examined": details.body_part_examined,
    Path: details.path,
    download_path: details.download_path,
    download_name: details.download_name,
  };
  if (imageId) {
    ret["Current Image ID"] = imageId;
  }

  return ret;
}

// The exam's own frame list, asked for before it's known whether it's needed: a
// SEG with a base series loads that series' frames instead. So a failure waits
// here, rather than rejecting with nobody listening, and only counts if these
// turn out to be the frames to load.
function requestOwnFrames(iec, decimateCount, onFrames) {
  return getIECInfo(iec, false, decimateCount)
    .then((info) => {
      onFrames(info);
      return info;
    })
    .catch((error) => {
      // Only the error's kind: the server's reply it carries can hold PHI.
      console.warn(
        "[DicomReviewIEC] couldn't list this exam's frames:",
        error?.name,
        error?.status,
      );
      return { failure: error };
    });
}

export default function DicomReviewIEC({
  iec,
  vr,
  noIecs,
  reviewStatus,
  dicomType,
  dicomTypeOptions,
  onNext = () => {},
  onPrevious = () => {},
  hasNext = true,
  hasPrevious = true,
  routeName,
}) {
  console.log("[DicomReviewIEC] rendering, iec:", iec);

  // const [showLeftPanel, setShowLeftPanel] = useState(true);
  // const [showRightPanel, setShowRightPanel] = useState(true);
  // const toggleLeftPanel = () => setShowLeftPanel(v => !v);
  // const toggleRightPanel = () => setShowRightPanel(v => !v);

  const dispatch = useDispatch();
  const navigate = useNavigate();

  const showLeftPanel = useSelector(
    (s) => s.presentation.panelConfig.open.left,
  );
  const showRightPanel = useSelector(
    (s) => s.presentation.panelConfig.open.right,
  );
  console.log(
    "DicomReviewIEC: showLeftPanel:",
    showLeftPanel,
    "showRightPanel:",
    showRightPanel,
  );
  const handleToggleLeft = () => dispatch(toggleLeftPanel());
  const handleToggleRight = () => dispatch(toggleRightPanel());

  const optionsView = useSelector((state) => state.options.view);
  const tomoPreferred = useSelector((state) => state.options.tomoPreferred);
  const currentImageId = useSelector((state) => state.options.currentImageId);
  const [volumeId, setVolumeId] = useState();
  const [segmentationId, setSegmentationId] = useState();
  const [imageIds, setImageIds] = useState();
  const [frameCounts, setFrameCounts] = useState();

  const [toolGroup, setToolGroup] = useState();
  const [toolGroup3d, setToolGroup3d] = useState();
  const preset3d = useSelector((state) => state.options.preset);
  const optionsDecimate = useSelector((state) => state.options.decimate);

  const [isInitialized, setIsInitialized] = useState(false);
  const [isErrored, setIsErrored] = useState(false);

  const [volumetric, setVolumetric] = useState(true);
  // Whether Mirabelle's own engine loaded the exam on screen, and so draws it
  // (Settings > Viewing > Viewer). Cornerstone does otherwise.
  const [isNativeExam, setIsNativeExam] = useState(false);
  // Why Mirabelle's own loader couldn't read the exam on screen (one of its
  // fixed phrases), while the curator hasn't asked for Cornerstone to open it.
  const [unreadReason, setUnreadReason] = useState(null);
  // The exam the curator asked to open with Cornerstone, from that notice.
  const cornerstoneExamRef = useRef(null);
  // null until fetched — the layout shell renders before the details arrive,
  // so the details panel gates on them instead of assuming they exist.
  const [details, setDetails] = useState(null);
  const [maskingDetails, setMaskingDetails] = useState(null);

  const [isSeg, setIsSeg] = useState(false);
  const [segBaseIEC, setSegBaseIEC] = useState(false);
  // Bumped by "Reload Image" to re-run the load effect after the cached exam
  // has been dropped, re-fetching any slices that failed to download.
  const [reloadToken, setReloadToken] = useState(0);
  const loadRequestRef = useRef(0);
  const toolOptionsExamRef = useRef(null);
  // Each loaded frame's slice in the full series, for boxes added on the Mask
  // page (see useAutoMaskBoxes below).
  const sourceIndicesRef = useRef(null);

  // Factor out the idea of "force stack view" from options
  // so we can use it as a useEffect dependency, and it
  // will only trigger a change when the "force stack view"
  // status changes. That is, it will NOT trigger an update
  // when view changes to something else (like projection).
  //const forceStackView = optionsView === 'stack';

  let viewer;

  // Fire a resize event whenever the right and left panels toggle
  useEffect(() => {
    window.dispatchEvent(new Event("resize"));
  }, [showLeftPanel, showRightPanel]);

  // Cornerstone's tool groups, which its panes and the Tools panel work
  // through. Only made once Cornerstone is there: with the Mirabelle engine
  // it isn't, until an exam needs it (cornerstoneFor, in the load below).
  // (Its rendering engine "re1" is made by its own start-up.)
  const makeToolGroups = () => {
    if (ToolGroupManager.getToolGroup("toolGroup2d")) return;
    let toolGroup = ToolGroupManager.createToolGroup("toolGroup2d");
    let toolGroup3d = ToolGroupManager.createToolGroup("toolGroup3d");

    setToolGroup(toolGroup);
    setToolGroup3d(toolGroup3d);

    // TODO: this is for debug use only
    window.ToolGroupManager = ToolGroupManager;
    window.toolGroup2d = toolGroup;
  };

  useLayoutEffect(() => {
    if (isCornerstoneStarted()) makeToolGroups();

    // Teardown function
    return () => {
      if (!isCornerstoneStarted()) return;
      ToolGroupManager.destroyToolGroup("toolGroup2d");
      ToolGroupManager.destroyToolGroup("toolGroup3d");
      // Do not delete the RenderingEngine here, it needs
      // to stay, for now
    };
  }, [iec]);

  useLayoutEffect(() => {
    if (!iec) return; // nothing to load when IEC is not selected
    console.log("DicomReviewIEC useEffect[iec]:", iec);
    const requestId = ++loadRequestRef.current;
    let isCancelled = false;
    const isStale = () => isCancelled || requestId !== loadRequestRef.current;
    let segLoadingId;
    const dismissSegLoading = () => {
      if (segLoadingId) notify.dismiss(segLoadingId);
      segLoadingId = undefined;
    };
    const showDetails = (shown) => {
      setDetails(shown);
      dispatch(
        setTitleDetail(
          [
            iec,
            shown.segBaseModality || shown.modality,
            shown.series_description,
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      );
    };

    // Gets Cornerstone ready for this exam: loaded and started if it isn't
    // (with the Mirabelle engine it isn't until something needs it), and its
    // tool groups made. `reason` goes on the version line.
    const cornerstoneFor = async (reason) => {
      await needCornerstone(reason);
      if (!isStale()) makeToolGroups();
    };

    const initialize = async () => {
      // Don't show the previous exam's details (or SEG panel, or its context
      // beside the title) while the new ones are fetched — the layout shell
      // stays mounted across navigation.
      setIsErrored(false);
      setUnreadReason(null);
      setDetails(null);
      setMaskingDetails(null);
      setIsSeg(false);
      closeSegments();
      dispatch(setTitleDetail(null));
      // Spinner up from the very first moment. The VR route also sets it on
      // IEC navigation, but the single-exam route doesn't set it at all —
      // and either way the load below is what takes it down.
      dispatch(setLoading(true));
      beginPhiCheck(`iec:${iec}`);

      let decimate_count = optionsDecimate;
      const requestedDecimateCount =
        decimate_count === 0
          ? 2000 // Maximum number of frames to load if decimate is set to 0 (no decimation)
          : decimate_count;

      let volumeId = `dicom-review-${iec}-decimate-${decimate_count}`;
      let segmentationId = `dicom-review-${iec}-seg`;
      // An exam still in memory from an earlier visit says at once how much
      // of it is here, so the indicator doesn't start again from nothing.
      showHeldVolumeProgress(volumeId);

      // These go out together, so the load below starts one round trip after
      // navigation rather than three.
      const detailsRequest = getDicomDetails(iec);
      let isKnownSeg = false;
      // The PHI check starts on these frames as soon as they're in. A SEG shows
      // other frames, so its scan starts further down instead.
      const ownFrames = requestOwnFrames(
        iec,
        requestedDecimateCount,
        ({ frames, frameCounts }) => {
          if (isStale() || isKnownSeg) return;
          scanExamForPhi(`iec:${iec}`, {
            imageIds: frames,
            frameCounts,
            examFacts: detailsRequest.then((details) =>
              details.modality === "SEG"
                ? null
                : {
                    volumeId: details.volumetric ? volumeId : undefined,
                    bodyPart: details.body_part_examined,
                  },
            ),
          });
        },
      );
      // Auxiliary to this route (it only feeds the details rows), so nothing
      // waits for it, and a masking-endpoint failure must not take down the
      // review of the exam itself. The submitted-mask overlay is deliberately
      // NOT mounted here: it belongs to the mask and mask-review routes only.
      getMaskingDetails(iec)
        .then((found) => {
          if (!isStale()) setMaskingDetails(found);
        })
        .catch((error) => {
          console.warn(
            "[DicomReviewIEC] no masking details:",
            error?.name,
            error?.status,
          );
        });

      const details = await detailsRequest;
      if (isStale()) {
        console.log("---------------> getDicomDetails cancelled");
        return;
      }
      let { modality, volumetric } = details;
      isKnownSeg = modality === "SEG";
      // Shown as soon as they're in: the Details panel, and the PHI check of its
      // rows, don't need the frames.
      setIsSeg(isKnownSeg);
      showDetails(details);

      let isSeg = false;
      let segBaseIEC = null;
      let segBaseDetails = null;
      let segBaseModality = modality;

      if (modality === "SEG") {
        isSeg = true;
        const iecList = await getOtherIECsForFOR(iec);
        if (isStale()) return;
        if (iecList.length > 0) {
          segBaseIEC = iecList[0].image_equivalence_class_id;
          segBaseDetails = await getDicomDetails(segBaseIEC);
          if (isStale()) return;
          volumetric = segBaseDetails.volumetric;
          segBaseModality = segBaseDetails.modality;
        }
      }

      // A SEG is rendered as a volume with its mask overlaid whenever we have
      // a base image series to attach it to — regardless of that series'
      // `volumetric` flag. Only plain (non-SEG) series follow their own flag.
      const hasSegBase = isSeg && segBaseIEC != null;
      const renderAsVolume = hasSegBase || (!isSeg && volumetric);

      // A SEG with no base image series can't be overlaid onto anything, so
      // fall back to showing the segmentation's own frames as a stack and let
      // the user know why.
      if (isSeg && !hasSegBase) {
        notify.info(messages.info.segNoBaseImage(iec));
      }

      //if (optionsView === 'stack') {
      //  console.log("DicomReviewIEC: forcing stack view");
      //  volumetric = false; // force stack view
      //}

      if (isSeg && segBaseDetails) {
        showDetails({ ...details, segBaseModality });
      }

      // Load the base image series' frames for a SEG with a base; otherwise
      // (plain series, or a SEG without a base) load the IEC's own frames.
      const framesInfo =
        segBaseIEC != null
          ? await getIECInfo(segBaseIEC, false, requestedDecimateCount)
          : await ownFrames;
      // A run superseded by fast navigation must stop before the load below:
      // makeRoomForExam stamps this exam as most-recently-used and evicts to
      // fit it, so an abandoned run resuming here can evict the volume the
      // live run just created ("imageVolume ... does not exist").
      if (isCancelled || requestId !== loadRequestRef.current) {
        console.log("---------------> getIECInfo cancelled");
        return;
      }
      if (framesInfo.failure) throw framesInfo.failure;
      const { frames, frameCounts, sourceIndices } = framesInfo;

      let imageIds = frames;
      sourceIndicesRef.current = sourceIndices;
      setImageIds(imageIds);
      setFrameCounts(frameCounts);
      if (isSeg) {
        scanExamForPhi(`iec:${iec}`, {
          imageIds,
          volumeId: renderAsVolume ? volumeId : undefined,
          frameCounts,
          bodyPart: details.body_part_examined,
        });
      }

      setVolumeId(volumeId);
      setVolumetric(renderAsVolume); // still update state
      setSegmentationId(segmentationId);

      const configureStackPage = () => {
        dispatch(setTitle("DICOM Stack Review"));
        dispatch(setStackConfig());
        const offerTomo = isTomoStack(details.modality, imageIds.length);
        if (offerTomo) dispatch(setTomoConfig());
        dispatch(
          setOption({
            key: "view",
            value:
              offerTomo && tomoPreferred
                ? Enums.ViewOptions.TOMO
                : Enums.ViewOptions.STACK,
          }),
        );
      };

      // Every frame streams in the background: the first shows as soon
      // as it lands, scrolling doesn't wait on each one, and the
      // indicator counts them in. It comes down once every frame is in.
      const loadAsStack = async () => {
        const shownNatively = await loadPlainStack({
          imageIds,
          onLoaded: () => {
            if (isCancelled || requestId !== loadRequestRef.current) return;
            dispatch(setLoading(false));
          },
          withCornerstone: cornerstoneExamRef.current === iec,
          cornerstoneFor,
        });
        if (isStale()) return;
        setIsNativeExam(shownNatively);
      };

      // An exam listed as a volume whose images don't make one (they don't
      // say where their slices lie, say) is shown as a stack instead. The
      // page is set up again for one, and the PHI check, which was waiting
      // for the volume, starts over on the images alone.
      const showAsStackInstead = async (reason) => {
        notify.info(messages.engine.shownAsStack(reason));
        setVolumetric(false);
        dispatch(reset());
        dispatch(setVisualReviewConfig());
        configureStackPage();
        scanExamForPhi(`iec:${iec}`, {
          imageIds,
          frameCounts,
          bodyPart: details.body_part_examined,
        });
        await loadAsStack();
      };

      // Configure the UI for this exam type NOW — as soon as we know whether
      // it's a volume or a stack, and before the (slow) image load. This
      // fully populates the tools panel and operations bar behind the
      // spinner instead of leaving them empty until the load finishes.
      dispatch(reset());
      dispatch(setVisualReviewConfig());
      if (renderAsVolume) {
        dispatch(setTitle("DICOM Volume Review"));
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
      }

      try {
        if (renderAsVolume) {
          if (!isSeg) {
            try {
              // Resolves once the volume shell exists — the viewer mounts and
              // the pixel data streams into it. The completion callback (the
              // images have actually arrived) takes the spinner down.
              const shownNatively = await loadPlainVolume({
                imageIds,
                volumeId,
                segmentationId,
                onLoaded: () => {
                  if (isCancelled || requestId !== loadRequestRef.current)
                    return;
                  dispatch(setLoading(false));
                },
                withCornerstone: cornerstoneExamRef.current === iec,
                cornerstoneFor,
              });
              if (isCancelled || requestId !== loadRequestRef.current) return;
              setIsNativeExam(shownNatively);
            } catch (error) {
              if (!isNotOneVolume(error)) throw error;
              if (isStale()) return;
              await showAsStackInstead(error.reason);
              if (isStale()) return;
            }
          } else {
            // With the Native renderer its own loader reads the base series
            // and the SEG becomes label layers over it. Otherwise, or when
            // the curator asked for it, Cornerstone does both.
            const isNativeSeg =
              usesNativeEngine() && cornerstoneExamRef.current !== iec;
            setIsNativeExam(isNativeSeg);
            if (!isNativeSeg) {
              await cornerstoneFor(
                usesNativeEngine()
                  ? messages.engine.neededFor.askedForExam
                  : messages.engine.neededFor.chosenEngine,
              );
              if (isStale()) return;
            }
            segLoadingId = notify.loading(messages.loading.segVolume);
            // this version of loadVolume only resolves when the volume
            // has been fully loaded.
            // TODO: We should instead use the normal version and provide
            // a callback that will load the segmentation. Currently
            // this doesn't work because the Segments panel and the panes
            // take the segments as they mount.
            if (isNativeSeg) await loadVolumeNativelyAsync(imageIds, volumeId);
            else await loadVolumeAsync(imageIds, volumeId, segmentationId);
            if (isStale()) return;

            const segFileIds = await getFiles(iec);
            if (isStale()) return;
            if (segFileIds.length > 1) {
              const error = new Error(messages.errors.multipleSegImages(iec));
              // Toasts show a detail the app wrote, never an error's message.
              error.userDetail = error.message;
              throw error;
            }

            const data = await fetchFileAsArrayBuffer(segFileIds[0]);
            if (isStale()) return;

            const segSegments = isNativeSeg
              ? loadSEGSegmentationNatively(
                  data,
                  cache.getVolume(volumeId),
                  segmentationId,
                )
              : await loadSEGSegmentation(data, imageIds, segmentationId);
            if (isStale()) return;
            // Before the panes mount: they take the Segments panel's
            // choices, and the 3D pane its shapes, from here.
            openSegments({
              segmentationIds: segSegments.segmentationIds,
              segments: segSegments.segments,
              volumeId,
            });

            dismissSegLoading();
          }
        } else {
          await loadAsStack();
          if (isStale()) return;
        }
      } catch (error) {
        console.error(describeError(error));
        dismissSegLoading();
        // A load abandoned by navigation may fail against torn-down state, or
        // lose a cache reservation the live exam has since taken — that's
        // expected, and must not flag the exam now on screen as errored.
        if (isCancelled || requestId !== loadRequestRef.current) return;
        // Not a failure: Mirabelle's own loader doesn't read this exam. The
        // page says why, and offers Cornerstone where it may read it.
        if (error instanceof ExamNotReadError) {
          setUnreadReason(error.reason);
          dispatch(setLoading(false));
          return;
        }
        // Surface load failures as a toast and keep the viewport clean
        // (a neutral placeholder is rendered instead of an error card).
        notify.error(error, messages.errors.loadImage);
        setIsErrored(true);
        // The load never completes, so nothing else will take the app-wide
        // spinner down — clear it here or it sits over the error view forever.
        dispatch(setLoading(false));
        return;
      }

      setIsInitialized(true);
      // Plain volumes and stacks take the spinner down once their frames
      // have streamed in (callbacks above). SEG volumes are fully loaded by
      // this point (loadVolumeAsync) — clear it here for those.
      if (renderAsVolume && isSeg) {
        dispatch(setLoading(false));
      }
    };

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

    // Return initialized to false when unmounting
    // so we don't try to draw the next volume before it's loaded!
    return () => {
      isCancelled = true;
      dismissSegLoading();
      // Leaving the exam: hold the rest of its download until it is
      // loaded again, so it doesn't compete with the next exam's.
      pauseExamDownloads();
      setIsInitialized(false);
      // Leaving mid-load: the completion callback for this exam is stale and
      // will never clear the spinner — don't leave it up. A follow-up load
      // turns it straight back on.
      dispatch(setLoading(false));
      if (isCornerstoneStarted()) {
        cornerstoneTools.segmentation.removeAllSegmentations();
        cornerstoneTools.segmentation.removeAllSegmentationRepresentations();
      }
      // The Native renderer's copy of a SEG, which the panes stop drawing.
      removeAllLabelLayers();
      closeSegments();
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

  // Opens the exam on screen with Cornerstone, after the notice that
  // Mirabelle's own loader can't read it.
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
  // or while an exam Mirabelle can't read waits for the curator's choice.
  const imagesNotShown = isErrored || Boolean(unreadReason);

  usePhiCheck(
    iec ? `iec:${iec}` : null,
    details ? transformDetails(details, maskingDetails) : null,
    imagesNotShown,
  );

  // The auto-mask mode's boxes, as a preview: this page doesn't save masks. Its
  // switch is in the stack view's slice column, so that's where they show.
  const showsStackView = !volumetric && optionsView !== Enums.ViewOptions.TOMO;
  useAutoMaskBoxes({
    iec,
    volumetric: false,
    imageIds: showsStackView ? imageIds : undefined,
    sourceIndices: sourceIndicesRef.current,
    preview: true,
  });

  const runExamAction = useExamAction(iec);

  useHotkeys("g", () => handleOperationsAction("good"), ONE_PRESS);
  useHotkeys("b", () => handleOperationsAction("bad"), ONE_PRESS);
  useHotkeys("l", () => handleOperationsAction("blank"), ONE_PRESS);
  useHotkeys("s", () => handleOperationsAction("scout"), ONE_PRESS);
  useHotkeys("o", () => handleOperationsAction("other"), ONE_PRESS);
  useHotkeys("f", () => handleOperationsAction("flag"), ONE_PRESS);

  const DICOM_STATUS_LABELS = {
    good: "Good",
    bad: "Bad",
    blank: "Blank",
    scout: "Scout",
    other: "Other",
  };

  async function saveOperation(action) {
    if (action === "flag") {
      await setDicomStatus(iec, "Flagged");
      await setMaskingFlag(iec);
      notify.success(messages.status.flaggedForMasking);
      return;
    }
    const label = DICOM_STATUS_LABELS[action];
    await setDicomStatus(iec, label);
    notify.success(messages.status.set(label));
  }

  async function handleOperationsAction(action) {
    if (action !== "flag" && !DICOM_STATUS_LABELS[action]) {
      console.warn("Unknown action:", action);
      return;
    }
    if (imagesNotShown && action === "good") {
      notify.info(messages.errors.imagesNotSeen);
      return;
    }
    await runExamAction(async (isStillHere) => {
      try {
        await saveOperation(action);
        if (isStillHere()) onNext();
      } catch (error) {
        notify.error(error, messages.errors.saveStatus);
      }
    });
  }

  async function handleFilterAction({
    reviewStatus: newStatus,
    dicomType: newType,
  }) {
    navigate(
      `/review/dicom/vr/${vr}/*/${newStatus || "All"}/${newType || "All"}`,
    );
  }

  // When IEC is not selected yet, render full app with controls and message
  if (!iec) {
    return (
      <RouteLayout
        routeName={routeName}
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
          tools: (toolGroup || nativeIsChosen) && (
            <ToolsPanel
              toolGroup={toolGroup}
              toolGroup3d={toolGroup3d}
              preset3d={preset3d}
              onPresetChange={(value) =>
                dispatch(setOption({ key: "preset", value }))
              }
            />
          ),
          details: (
            <div className="side-panel">
              <div className="wrapper" />
            </div>
          ),
        }}
        middlePanel={
          <>
            {vr && (
              <FilterPanel
                vr={vr}
                reviewStatus={reviewStatus}
                dicomType={dicomType}
                dicomTypeOptions={dicomTypeOptions}
                onAction={({ reviewStatus: s, dicomType: t }) =>
                  navigate(
                    [
                      "/review",
                      "dicom",
                      "vr",
                      vr,
                      "*",
                      s || "All",
                      t || "All",
                    ].join("/"),
                  )
                }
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
    // with a neutral placeholder, and the page around it so navigation works.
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
  } else if (isInitialized && volumetric && isNativeExam) {
    viewer = (
      <NativeVolumeView
        volumeId={volumeId}
        preset3d={preset3d}
        modality={details?.segBaseModality || details?.modality}
      />
    );
  } else if (isInitialized && isNativeExam) {
    viewer =
      optionsView === Enums.ViewOptions.TOMO ? (
        <TomoView frames={imageIds} initialImageId={currentImageId} isNative />
      ) : (
        <NativeStackView
          frames={imageIds}
          initialImageId={currentImageId}
          showAutoMaskToggle
        />
      );
    // Cornerstone's viewers work through its tool groups, which exist once it
    // has been made ready for this exam.
  } else if (isInitialized && toolGroup) {
    if (volumetric) {
      viewer = (
        <VolumeView
          volumeId={volumeId}
          segmentationId={segmentationId}
          preset3d={preset3d}
          toolGroup={toolGroup}
          toolGroup3d={toolGroup3d}
          modality={details?.segBaseModality || details?.modality}
          onToggleLeftPanel={handleToggleLeft}
          onToggleRightPanel={handleToggleRight}
        />
      );
    } else if (optionsView === Enums.ViewOptions.TOMO) {
      viewer = (
        <TomoView
          toolGroup={toolGroup}
          frames={imageIds}
          initialImageId={currentImageId}
        />
      );
    } else {
      viewer = (
        <StackView
          toolGroup={toolGroup}
          frames={imageIds}
          initialImageId={currentImageId}
          showAutoMaskToggle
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
      // topPanel={
      //   // showTopPanel ?
      //   <>
      //     {vr && <FilterPanel />}
      //   </>
      //   // : null
      // }
      routeName={routeName}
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
        // Until the tool groups exist, an empty card holds Tools' place, so
        // its column doesn't shut for a moment.
        tools:
          toolGroup || nativeIsChosen ? (
            <ToolsPanel
              toolGroup={toolGroup}
              toolGroup3d={toolGroup3d}
              preset3d={preset3d}
              frameCounts={frameCounts}
              onPresetChange={
                (value) => dispatch(setOption({ key: "preset", value })) // ← dispatch changes
              }
            >
              {optionsView === Enums.ViewOptions.TOMO && imageIds && (
                <TomoControls
                  iec={iec}
                  details={details}
                  sliceCount={imageIds.length}
                />
              )}
            </ToolsPanel>
          ) : (
            <div className="side-panel">
              <div className="wrapper" />
            </div>
          ),
        seg: details && isSeg && (
          <SegPanel loading={!isInitialized && !isErrored} />
        ),
        // Null while the exam's details are on their way: the card stays where
        // it is, with its values blank.
        details: (
          <DetailsPanel
            details={
              details &&
              transformDetails(details, maskingDetails, currentImageId)
            }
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
          {vr && (
            <FilterPanel
              vr={vr}
              reviewStatus={reviewStatus}
              dicomType={dicomType}
              dicomTypeOptions={dicomTypeOptions}
              onAction={handleFilterAction}
            />
          )}
          {viewer}
          <OperationsPanel onAction={handleOperationsAction} />
        </>
      }
      showLeftPanel={showLeftPanel}
      showRightPanel={showRightPanel}
    />
  );
}
