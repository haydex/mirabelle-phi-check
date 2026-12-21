import React from "react";

import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useSelector, useDispatch } from "react-redux";

import {
  Enums,
  setVisualReviewConfig,
  setVolumeConfig,
  setNiftiConfig,
  toggleLeftPanel,
  toggleRightPanel,
  reset,
} from "@/features/presentationSlice";

import { setTitle, setLoading, setOption } from "@/features/optionSlice";
import { describeError } from "@/lib/describeError";
import { notify } from "@/lib/notify";
import { startLoadingProgress } from "@/lib/loadingProgress";
import { messages } from "@/lib/messages";
import { useHotkeys } from "react-hotkeys-hook";
import { ONE_PRESS, useExamAction } from "@/hooks/useExamAction";

import {
  niftiVolumeLoader,
  cornerstone,
  cornerstoneTools,
  isCornerstoneStarted,
} from "@/engine/cornerstoneLink";
import {
  loadNativeNifti,
  pauseNativeNifti,
} from "@/engine/nifti/niftiVolumeLoader";
import { pixelCeilingBytes } from "@/lib/cacheSizing";
import {
  toAbsoluteURL,
  startVolumeLoad,
  decacheVolume,
  makeRoomForExam,
} from "@/utilities";
import { getNiftiDetails, setNiftiStatus } from "@/visualreview";
import { watchNiftiTruncation, truncationError } from "./niftiTruncation";
import {
  watchNiftiFileRead,
  watchNiftiDownloadProgress,
  takeNiftiLoadFailure,
  forgetNiftiFileRead,
  niftiLoadFailureMessage,
} from "./niftiFileRead";
import { windowNiftiWhileLoading } from "./niftiLoadingWindow";

import Header from "@/components/Header";

import LoadingSpinner from "@/components/LoadingSpinner";
import { VolumeView } from "@/features/volume-view";
import { HeldViewer, NativeVolumeView } from "@/features/native-view";
import { usesNativeEngine } from "@/features/settings/settingsStore";
import useReopenOnViewerChange from "@/hooks/useReopenOnViewerChange";
import { ToolsPanel } from "@/features/tools";
import useCornerstoneToolGroups from "@/features/tools/useCornerstoneToolGroups";
import { examStartVolumeView } from "@/features/settings/toolDefaults";
import OperationsPanel from "@/components/OperationsPanel";
import NavigationPanel from "@/components/NavigationPanel";
import IecExplorer from "@/components/IecExplorer";
import FilterPanel from "@/components/FilterPanel";
import { DetailsPanel } from "@/features/details";
import { beginPhiCheck, scanExamForPhi, usePhiCheck } from "@/features/phi";
import ViewportPlaceholder from "@/components/ViewportPlaceholder";

import { Context } from "@/components/Context.js";
import RouteLayout from "@/components/RouteLayout";
import ViewportGridPlaceholder from "@/components/ViewportGridPlaceholder";

import "./NiftiReviewFile.css";

// Cornerstone's own, reached through engine/cornerstoneLink: stand-ins until
// it is loaded.
const {
  createNiftiImageIdsAndCacheMetadata,
  pauseNiftiFileLoad,
  resumeNiftiFileLoad,
} = niftiVolumeLoader;
const { volumeLoader } = cornerstone;

// Saved under the file's id, like mask review's mask_review_<iec>.zip: the
// import name can hold PHI. Only its ending is kept, to say if it's gzipped.
function niftiDownloadName(details) {
  const isUncompressed = /\.nii$/i.test(details.import_name ?? "");
  return `nifti_${details.file_id}${isUncompressed ? ".nii" : ".nii.gz"}`;
}

function transformDetails(details) {
  if (!details) {
    return {};
  }

  return {
    "File ID": details.file_id,
    "Import File Name": details.import_name,
    "Import File Path": details.import_path,
    "Posda File Path": details.posda_path,
    download_path: details.download_path,
    download_name: niftiDownloadName(details),
  };
}

export default function NiftiReviewFile({
  file,
  vr,
  onNext = () => {},
  onPrevious = () => {},
  hasNext = true,
  hasPrevious = true,
  routeName,
}) {
  console.log("[NiftiReviewFile] rendering, file:", file);

  // const [showLeftPanel, setShowLeftPanel] = useState(true);
  // const [showRightPanel, setShowRightPanel] = useState(true);
  // const toggleLeftPanel = () => setShowLeftPanel(v => !v);
  // const toggleRightPanel = () => setShowRightPanel(v => !v);

  const dispatch = useDispatch();

  const showLeftPanel = useSelector(
    (s) => s.presentation.panelConfig.open.left,
  );
  const showRightPanel = useSelector(
    (s) => s.presentation.panelConfig.open.right,
  );
  console.log(
    "NiftiReviewFile: showLeftPanel:",
    showLeftPanel,
    "showRightPanel:",
    showRightPanel,
  );
  const handleToggleLeft = () => dispatch(toggleLeftPanel());
  const handleToggleRight = () => dispatch(toggleRightPanel());

  const optionsView = useSelector((state) => state.options.view);
  const currentImageId = useSelector((state) => state.options.currentImageId);

  const [volumeId, setVolumeId] = useState();
  const [segmentationId, setSegmentationId] = useState();
  const [imageIds, setImageIds] = useState();
  // Whether the Native renderer loaded the file on screen, and so draws it
  // (Settings > Viewing > Viewer). Cornerstone does otherwise.
  const [isNativeExam, setIsNativeExam] = useState(false);

  // Cornerstone's tool groups: null with the Native renderer, which has no
  // need of them (or of Cornerstone) for a NIfTI file.
  const { toolGroup, toolGroup3d, cornerstoneFor } =
    useCornerstoneToolGroups(file);
  const preset3d = useSelector((state) => state.options.preset);

  const [isInitialized, setIsInitialized] = useState(false);
  const [isErrored, setIsErrored] = useState(false);

  const [volumetric, setVolumetric] = useState(true);
  // null until fetched — the layout shell renders before the details arrive,
  // so the details panel gates on them instead of assuming they exist.
  const [details, setDetails] = useState(null);
  // Bumped by "Reload Image" to re-run the load effect after the cached file
  // has been dropped. The ref tells that run to also forget how the file last
  // loaded, so it waits for the new download.
  const [reloadToken, setReloadToken] = useState(0);
  const isReloadingRef = useRef(false);
  const loadRequestRef = useRef(0);
  const toolOptionsExamRef = useRef(null);

  let viewer;

  // Fire a resize event whenever the right and left panels toggle
  useEffect(() => {
    window.dispatchEvent(new Event("resize"));
  }, [showLeftPanel, showRightPanel]);

  useEffect(() => {
    console.log("NiftiReviewFile useEffect[file]:", file);
    const requestId = ++loadRequestRef.current;
    let isCancelled = false;
    // True once a newer file load has started (rapid navigation) or the
    // effect was cleaned up. Checked after EVERY await so a stale run can't
    // set state or clear the spinner for the wrong file.
    const isStale = () => isCancelled || requestId !== loadRequestRef.current;
    let stopWatchingTruncation = () => {};
    let stopWatchingFileRead = () => {};
    let stopWatchingProgress = () => {};
    let stopLoadingWindow = () => {};
    let pauseDownload = () => {};
    // Slices show as they stream in, but the spinner stays up until every
    // slice is in the volume AND the whole file has been read: only then is
    // it known whether the file is damaged.
    let volumeLoaded = false;
    let fileRead = false;
    const finishLoadingWhenDone = () => {
      if (volumeLoaded && fileRead) dispatch(setLoading(false));
    };

    const initialize = async () => {
      setIsErrored(false);
      // Don't show the previous file's details while the new ones are
      // fetched — the layout shell stays mounted across navigation.
      setDetails(null);
      // Spinner up from the very first moment. The VR route also sets it on
      // navigation, but the single-file route doesn't set it at all — and
      // either way the load below is what takes it down.
      dispatch(setLoading(true));
      beginPhiCheck(`nifti:${file}`);

      // Configure the UI NOW — before the (slow) image load — so the tools
      // panel and operations bar are fully populated behind the spinner
      // instead of appearing only when the load finishes.
      dispatch(setTitle("Nifti File Review"));
      dispatch(reset());
      dispatch(setVisualReviewConfig());
      dispatch(setVolumeConfig());
      dispatch(setNiftiConfig());
      dispatch(setOption({ key: "view", value: examStartVolumeView() }));
      // Only for a new exam: its tool groups are new. Reloading this one, or changing
      // Decimate, keeps the tools the curator has chosen.
      if (toolOptionsExamRef.current !== file) {
        toolOptionsExamRef.current = file;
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

      let volumeId = `vol-${file}`;
      let segmentationId = `vol-${file}-seg`;

      try {
        const details = await getNiftiDetails(file);
        if (isStale()) return;
        setDetails(details);

        if (details.download_path === undefined) {
          notify.imageError(messages.errors.missingNiftiFile);
          setIsErrored(true);
          dispatch(setLoading(false));
          return;
        }

        let rel_url = details.download_path;
        if (details.is_zipped) {
          rel_url += ".gz";
        }
        const url = toAbsoluteURL(rel_url);
        // The Native renderer reads the file itself. Cornerstone, when it is
        // the Viewer chosen, is made ready first.
        const isNative = usesNativeEngine();
        if (!isNative) {
          await cornerstoneFor(messages.engine.neededFor.chosenEngine);
          if (isStale()) return;
        }
        setIsNativeExam(isNative);
        // Carry on with this file's download if it was paused when the
        // curator last left it; leaving pauses it again (cleanup below).
        if (isNative) {
          pauseDownload = () => pauseNativeNifti(url);
        } else {
          resumeNiftiFileLoad(url);
          pauseDownload = () => pauseNiftiFileLoad(url);
        }
        if (isReloadingRef.current) {
          isReloadingRef.current = false;
          forgetNiftiFileRead(url);
        }
        // Revisiting a file that failed: drop its empty cached volume so it
        // downloads again instead of showing blank. Before watching the read
        // below, which would otherwise replay the old failure. (The Native
        // renderer lets a failed volume go by itself.)
        if (
          takeNiftiLoadFailure(url) &&
          !isNative &&
          cornerstone.cache.getVolume(volumeId)
        ) {
          cornerstone.cache.removeVolumeLoadObject(volumeId);
        }
        stopWatchingTruncation = watchNiftiTruncation(url, (detail) => {
          if (isStale()) return;
          notify.imageError(
            truncationError(detail, messages.errors.truncatedNifti),
          );
        });
        // The pixel-data load below fails outside this try/catch, so a
        // failure is reported here: say why, and swap the viewer for the
        // placeholder.
        stopWatchingFileRead = watchNiftiFileRead(url, ({ error }) => {
          if (isStale()) return;
          if (error) {
            notify.error(error, niftiLoadFailureMessage(error));
            setIsErrored(true);
            dispatch(setLoading(false));
            return;
          }
          fileRead = true;
          finishLoadingWhenDone();
        });
        // The indicator shows the download, not frames: for a 4D file every
        // frame is in long before the file has been read to its end.
        const reportProgress = startLoadingProgress({
          what: "NIfTI file",
          unit: "bytes",
        });
        stopWatchingProgress = watchNiftiDownloadProgress(
          url,
          (percent, bytes) => {
            if (isStale()) return;
            reportProgress(percent, bytes);
          },
        );
        if (isNative) {
          // The same steps as below, by the Native renderer's own loader:
          // it reads the header, and gives the image ids before any slice.
          await loadNativeNifti(volumeId, url, {
            maxBytes: pixelCeilingBytes(),
            onImageIds: (imageIds) => {
              if (isStale()) return;
              setImageIds(imageIds);
              scanExamForPhi(`nifti:${file}`, { imageIds, volumeId });
              stopLoadingWindow = windowNiftiWhileLoading(imageIds, volumeId);
              makeRoomForExam(imageIds, [volumeId]);
            },
            onLoaded: () => {
              if (isStale()) return;
              volumeLoaded = true;
              finishLoadingWhenDone();
            },
          });
          if (isStale()) return;
          setIsInitialized(true);
          setVolumeId(volumeId);
          setSegmentationId(segmentationId);
          return;
        }
        // A file visited before still has its volume, and its image ids still
        // have their metadata: reuse them rather than downloading the start
        // of the file again only to read its header, which waited on the
        // server at every visit.
        const imageIds =
          cornerstone.cache.getVolume(volumeId)?.imageIds ??
          (await createNiftiImageIdsAndCacheMetadata({ url }));
        if (isStale()) return;
        setImageIds(imageIds);
        scanExamForPhi(`nifti:${file}`, { imageIds, volumeId });
        // Before the viewer mounts: otherwise Cornerstone draws nothing until
        // the middle slice is in, half of the first volume.
        stopLoadingWindow = windowNiftiWhileLoading(imageIds, volumeId);
        // As for a DICOM exam: this file is now the most recently viewed, and
        // the least recently viewed exams make way if it wouldn't fit the
        // memory limit.
        makeRoomForExam(imageIds, [volumeId, segmentationId]);
        let volume = cornerstone.cache.getVolume(volumeId);
        if (!volume) {
          volume = await volumeLoader.createAndCacheVolume(volumeId, {
            imageIds,
          });
          if (isStale()) return;
        }
        try {
          // The completion callback — not the volume-shell creation above —
          // counts toward taking the spinner down, once the pixel data has
          // actually streamed in.
          startVolumeLoad(
            volume,
            () => {
              if (isStale()) return;
              volumeLoaded = true;
              finishLoadingWhenDone();
            },
            { reportProgress: false },
          );
        } catch (error) {
          console.log("exiting initialize early");
          console.log(describeError(error));
          dispatch(setLoading(false));
          return;
        }
      } catch (error) {
        console.error(describeError(error));
        if (isStale()) return;
        notify.error(error, messages.errors.loadImage);
        setIsErrored(true);
        dispatch(setLoading(false));
        return;
      }

      // The viewer mounts now — slices fill in as they stream; the spinner
      // stays up until the whole file has been read. On a cached revisit both
      // have already happened and the spinner is down.
      setIsInitialized(true);
      setVolumeId(volumeId);
      setSegmentationId(segmentationId);
    };

    initialize();

    // Return initialized to false when unmounting
    // so we don't try to draw the next volume before it's loaded!
    return () => {
      isCancelled = true;
      stopWatchingTruncation();
      stopWatchingFileRead();
      stopWatchingProgress();
      stopLoadingWindow();
      pauseDownload();
      setIsInitialized(false);
      // Leaving mid-load: the completion callback for this file is stale and
      // will never clear the spinner — don't leave it up. A follow-up load
      // turns it straight back on.
      dispatch(setLoading(false));
      if (isCornerstoneStarted()) {
        cornerstoneTools.segmentation.removeAllSegmentations();
        cornerstoneTools.segmentation.removeAllSegmentationRepresentations();
      }
    };
  }, [file, reloadToken]);

  // Drop the cached file and load it again from the server.
  function handleReload() {
    if (volumeId) {
      decacheVolume(volumeId);
    }
    isReloadingRef.current = true;
    setReloadToken((token) => token + 1);
  }

  // Picking the other viewer in Settings opens this file again with it.
  const nativeIsChosen = useReopenOnViewerChange(handleReload);

  usePhiCheck(
    file ? `nifti:${file}` : null,
    details ? transformDetails(details) : null,
    isErrored,
  );

  const runExamAction = useExamAction(file);

  useHotkeys("g", () => handleOperationsAction("good"), ONE_PRESS);
  useHotkeys("b", () => handleOperationsAction("bad"), ONE_PRESS);
  useHotkeys("l", () => handleOperationsAction("blank"), ONE_PRESS);
  useHotkeys("s", () => handleOperationsAction("scout"), ONE_PRESS);
  useHotkeys("o", () => handleOperationsAction("other"), ONE_PRESS);

  const NIFTI_STATUS_LABELS = {
    good: "Good",
    bad: "Bad",
    blank: "Blank",
    scout: "Scout",
    other: "Other",
  };

  async function handleOperationsAction(action) {
    const label = NIFTI_STATUS_LABELS[action];
    if (!label) {
      console.warn("Unknown action:", action);
      return;
    }
    if (isErrored && action === "good") {
      notify.info(messages.errors.imagesNotSeen);
      return;
    }
    await runExamAction(async (isStillHere) => {
      try {
        await setNiftiStatus(file, label);
        notify.success(messages.status.set(label));
        if (isStillHere()) onNext();
      } catch (error) {
        notify.error(error, messages.errors.saveStatus);
      }
    });
  }

  async function handleFilterAction(action) {
    let a = "a";
  }

  // The layout shell (nav, tools panel, operations bar) renders immediately —
  // before the detail fetch and the image load — with the app-wide spinner
  // floating above it, exactly like the mask route. The viewer mounts once
  // the volume shell exists and fills in as the images stream.
  if (isErrored) {
    // Load failures are surfaced as a toast; keep the viewport itself clean
    // with a neutral placeholder so navigation still works.
    viewer = (
      <ViewportGridPlaceholder paneNote={messages.viewport.paneNote.failed}>
        <ViewportPlaceholder
          action={{ label: "Reload Image", onClick: handleReload }}
        />
      </ViewportGridPlaceholder>
    );
  } else if (isInitialized && isNativeExam) {
    viewer = (
      <NativeVolumeView
        volumeId={volumeId}
        preset3d={preset3d}
        modality={null}
      />
    );
    // Cornerstone's viewer works through its tool groups.
  } else if (isInitialized && toolGroup) {
    viewer = (
      <VolumeView
        volumeId={volumeId}
        segmentationId={segmentationId}
        preset3d={preset3d}
        toolGroup={toolGroup}
        toolGroup3d={toolGroup3d}
        modality={null}
        onToggleLeftPanel={handleToggleLeft}
        onToggleRightPanel={handleToggleRight}
      />
    );
  }
  // Images still loading: the Native viewer held from the last file, waiting
  // for them (HeldViewer), or else the empty 2x2 viewport grid so the layout
  // is there from the first frame.
  viewer = (
    <HeldViewer
      viewer={viewer}
      volumetric
      placeholder={<ViewportGridPlaceholder />}
    />
  );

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
            currentId={file}
            idLabel="File"
          />
        ),
        explorer: vr && <IecExplorer />,
        // The shell renders before the effect that creates the tool groups
        // has run — ToolsPanel calls toolGroup.addTool on mount, so it must
        // not mount until they exist. Until then an empty card holds its
        // place, so its column doesn't shut for a moment.
        tools:
          (toolGroup && toolGroup3d) || nativeIsChosen ? (
            <ToolsPanel
              toolGroup={toolGroup}
              toolGroup3d={toolGroup3d}
              preset3d={preset3d}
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
            details={details && transformDetails(details)}
            onReload={handleReload}
          />
        ),
      }}
      middlePanel={
        <>
          {/* {vr &&
            <FilterPanel
              onAction={handleFilterAction}
            />
          } */}
          {viewer}
          <OperationsPanel onAction={handleOperationsAction} />
        </>
      }
      showLeftPanel={showLeftPanel}
      showRightPanel={showRightPanel}
    />
  );
}
