import React, { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { notify } from "@/lib/notify";
import { messages } from "@/lib/messages";

import { getFilesForNiftiVR } from "@/utilities";
import { resetOptions, setLoading, setOption } from "@/features/optionSlice";
import { setVisualReviewConfig, reset } from "@/features/presentationSlice";
import NiftiReviewVR from "@/features/nifti-review/NiftiReviewVR";
import IecExplorer from "@/components/IecExplorer";
import { IecExplorerContext } from "@/components/IecExplorerContext";
import NavigationPanel from "@/components/NavigationPanel";
import RouteLayout from "@/components/RouteLayout";
import ViewportPlaceholder from "@/components/ViewportPlaceholder";
import { rememberReviewOrder } from "@/features/nifti-review/niftiReviewOrder";
import { lastExamPath, useRememberLastExam } from "@/lib/lastExamInVr";

import "./RouteNiftiReviewVR.css";

export default function RouteNiftiReviewVR() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { vr, file } = useParams();
  useRememberLastExam("review/nifti", vr, file ?? null);

  const [fileList, setFileList] = useState(null);
  const [listFailed, setListFailed] = useState(false);

  useEffect(() => {
    let isCurrent = true;
    setFileList(null);
    setListFailed(false);
    dispatch(resetOptions());
    dispatch(reset());
    dispatch(setVisualReviewConfig());
    dispatch(setLoading(true));

    getFilesForNiftiVR(vr)
      .then((files) => {
        if (isCurrent) setFileList(rememberReviewOrder(vr, files));
      })
      .catch((error) => {
        if (!isCurrent) return;
        setListFailed(true);
        dispatch(setLoading(false));
        notify.error(error, messages.filters.loadFailed);
      });
    return () => {
      isCurrent = false;
    };
  }, [vr, dispatch]);

  // With no file in the address, go back to the file the curator was last on
  // in this VR if it's still listed, else to the first. It replaces the
  // address so that Back leaves the review rather than landing here again.
  useEffect(() => {
    if (!fileList) return;
    if (fileList.length === 0) {
      dispatch(setLoading(false));
      return;
    }
    if (file === undefined) {
      navigate(
        lastExamPath("review/nifti", vr, fileList) ??
          `/review/nifti/vr/${vr}/${fileList[0]}`,
        { replace: true },
      );
    }
  }, [vr, file, fileList, dispatch, navigate]);

  // calculate the next and previous IECs
  let nextFile = null;
  let previousFile = null;

  if (fileList && file) {
    const fileNumber = parseInt(file);
    const offset = fileList.indexOf(fileNumber);
    const nextOffset = offset + 1;
    const previousOffset = offset - 1;

    if (nextOffset < fileList.length) {
      nextFile = fileList[nextOffset];
    }

    if (previousOffset >= 0) {
      previousFile = fileList[previousOffset];
    }
  }

  const handleNext = () => {
    if (nextFile) {
      console.log("Navigating to next File:", nextFile);
      navigate(`/review/nifti/vr/${vr}/${nextFile}`);
    } else {
      notify.info(messages.navigation.noNext("file"));
    }
  };

  const handlePrevious = () => {
    if (previousFile) {
      navigate(`/review/nifti/vr/${vr}/${previousFile}`);
    } else {
      notify.info(messages.navigation.noPrevious("file"));
    }
  };

  // A tile of the file explorer: the same reset as next/previous (see
  // NiftiReviewVR). The file on screen is ignored, so clicking it doesn't
  // reset its tools.
  const handleSelectFile = (selectedFile) => {
    if (String(selectedFile) === String(file)) return;
    dispatch(resetOptions());
    dispatch(setOption({ key: "preset", value: null }));
    navigate(`/review/nifti/vr/${vr}/${selectedFile}`);
  };

  const hasFile =
    !listFailed && Boolean(fileList?.length) && file !== undefined;

  return (
    <IecExplorerContext.Provider
      value={{
        kind: "nifti",
        items: fileList,
        currentId: file ?? null,
        onSelect: handleSelectFile,
        idLabel: "File",
      }}
    >
      {hasFile ? (
        <NiftiReviewVR
          vr={vr}
          file={file}
          onNext={handleNext}
          onPrevious={handlePrevious}
          hasNext={Boolean(nextFile)}
          hasPrevious={Boolean(previousFile)}
        />
      ) : (
        <PageWithoutFile
          message={noFileMessage(listFailed, fileList?.length === 0)}
        />
      )}
    </IecExplorerContext.Provider>
  );
}

// Where a side panel will be, before there is anything to put in it.
const EMPTY_CARD = (
  <div className="side-panel">
    <div className="wrapper" />
  </div>
);

/** Why no file is on screen, or null while the list is on its way. */
function noFileMessage(listFailed, listEmpty) {
  if (listFailed) return messages.filters.loadFailed;
  if (listEmpty) return messages.viewport.noFiles;
  return null;
}

/**
 * The review's page while it has no file on screen: its list is on its way,
 * is empty, or couldn't be loaded. The same frame the DICOM routes show with
 * no exam (their pages' own), so the panels are already where they will be
 * when a file opens, and the page is never blank.
 */
function PageWithoutFile({ message }) {
  const showLeftPanel = useSelector(
    (state) => state.presentation.panelConfig.open.left,
  );
  return (
    <RouteLayout
      routeName="nifti-review-vr"
      panels={{
        navigation: (
          <NavigationPanel hasNext={false} hasPrevious={false} idLabel="File" />
        ),
        explorer: <IecExplorer />,
        tools: EMPTY_CARD,
        details: EMPTY_CARD,
      }}
      middlePanel={message && <ViewportPlaceholder message={message} />}
      showLeftPanel={showLeftPanel}
      showRightPanel={true}
    />
  );
}
