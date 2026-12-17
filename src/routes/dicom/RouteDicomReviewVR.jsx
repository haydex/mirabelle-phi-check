import React, { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { notify } from "@/lib/notify";
import { messages } from "@/lib/messages";

import {
  getIECsForDicomVR,
  getFilteredIECsForDicomVR,
  getValuesForDicomVR,
} from "@/utilities";
import { resetOptions, setLoading, setOption } from "@/features/optionSlice";
import { setVisualReviewConfig, reset } from "@/features/presentationSlice";
import DicomReviewVR from "@/features/dicom-review/DicomReviewVR";
import { IecExplorerContext } from "@/components/IecExplorerContext";
import { lastExamPath, useRememberLastExam } from "@/lib/lastExamInVr";

import "./RouteDicomReviewVR.css";

export default function RouteDicomReviewVR() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const {
    vr,
    iec,
    reviewStatus: rawReviewStatus,
    dicomType: rawDicomType,
  } = useParams();
  const reviewStatus = rawReviewStatus || "All";
  const dicomType = rawDicomType || "All";
  useRememberLastExam("review/dicom", vr, iec && iec !== "*" ? iec : null);
  // The list is refetched on every IEC change (so filtered browsing reflects
  // work just submitted), but it must not be blanked while that is in flight:
  // next/previous are derived from it, and a null list mid-navigation looks
  // exactly like the ends of the list — the buttons dim and the hotkeys fire
  // the "no next/previous IEC" toast while the curator is still moving. Only a
  // genuinely different list (new VR or new filters) clears it, and a fetch
  // superseded by a later one is discarded rather than applied late.
  const listKey = `${vr}|${reviewStatus}|${dicomType}`;
  const listKeyRef = useRef(null);
  const listRequestRef = useRef(0);
  const examOnScreenRef = useRef(null);

  const [iecList, setIecList] = useState(null);
  const [dicomTypeOptions, setDicomTypeOptions] = useState([]);

  // Prefetch filter lists so UI can populate immediately
  useEffect(() => {
    let mounted = true;
    getValuesForDicomVR(vr)
      .then((values) => {
        if (!mounted) return;
        const list = Array.from(
          new Set(
            (values?.dicom_file_types || [])
              .map((it) => it?.dicom_file_type)
              .filter(Boolean),
          ),
        );
        setDicomTypeOptions(["All", ...list]);
      })
      .catch(() => setDicomTypeOptions(["All"]));
    return () => {
      mounted = false;
    };
  }, [vr]);

  // Only moving to another exam starts a load, and only a load takes the spinner down.
  // A list change that keeps the exam on screen (a filter, or Back) mustn't raise it,
  // or touch the curator's tools.
  useEffect(() => {
    if (examOnScreenRef.current !== iec) {
      // The page's controls are set up once, as it opens. After that each exam's
      // own load sets them up again in one step, once it knows the exam's type.
      // Emptied here too, they came and went on every move to another exam, and
      // the title bar and the panels jumped with them.
      if (examOnScreenRef.current === null) {
        dispatch(reset());
        dispatch(setVisualReviewConfig());
      }
      examOnScreenRef.current = iec;
      dispatch(resetOptions());
      dispatch(setLoading(true));
    }

    const requestId = ++listRequestRef.current;
    if (listKeyRef.current !== listKey) {
      listKeyRef.current = listKey;
      setIecList(null);
    }

    getFilteredIECsForDicomVR(vr, reviewStatus, dicomType)
      .then((iecs) => {
        if (requestId !== listRequestRef.current) return; // superseded
        setIecList(iecs);
        if (Array.isArray(iecs) && iecs.length === 0) {
          // An exam in the address opens even if the list leaves it out, and
          // its own load takes the spinner down.
          if (iec && iec !== "*") return;
          // No results: stop loading and notify
          dispatch(setLoading(false));
          notify.info(messages.filters.noResults);
          return;
        }
        // Opening the VR (no exam in the address) resumes at the exam the
        // curator was last on, if it's still in the VR. A filter change ("*")
        // starts at the first.
        const resumed = !iec && lastExamPath("review/dicom", vr, iecs);
        if (resumed) {
          navigate(resumed, { replace: true });
          return;
        }
        // If IEC is '*' or missing, redirect to the FIRST IEC from these fresh results
        if ((iec === "*" || !iec) && Array.isArray(iecs) && iecs.length > 0) {
          const firstIec = (() => {
            const item = iecs[0];
            if (!item) return null;
            if (typeof item === "string" || typeof item === "number")
              return String(item);
            return String(
              item.image_equivalence_class_id ??
                item.IEC ??
                item.id ??
                item.value,
            );
          })();

          if (firstIec) {
            navigate(
              [
                "/review",
                "dicom",
                "vr",
                vr,
                firstIec,
                reviewStatus,
                dicomType,
              ].join("/"),
              { replace: true },
            );
          }
        }
      })
      .catch((error) => {
        if (requestId !== listRequestRef.current) return; // superseded
        // A failed refresh keeps the list already shown, so next/previous
        // still work. A list that never loaded stays unloaded: empty, it would
        // read "No results" when the cause is the failure the toast or the
        // connection banner names.
        dispatch(setLoading(false));
        notify.error(error, messages.filters.loadFailed);
      });
  }, [vr, reviewStatus, dicomType, listKey, dispatch, iec, navigate]);

  // calculate the next and previous IECs (supports numbers or objects)
  const idOf = (item) => {
    if (item == null) return null;
    if (typeof item === "string" || typeof item === "number")
      return String(item);
    return String(
      item.image_equivalence_class_id ?? item.IEC ?? item.id ?? item.value,
    );
  };

  let nextIECId = null;
  let previousIECId = null;

  if (iecList && iec) {
    const currentId = String(iec);
    const offset = iecList.findIndex((it) => idOf(it) === currentId);
    const nextOffset = offset + 1;
    const previousOffset = offset - 1;

    if (nextOffset >= 0 && nextOffset < iecList.length) {
      nextIECId = idOf(iecList[nextOffset]);
    }

    if (previousOffset >= 0 && previousOffset < iecList.length) {
      previousIECId = idOf(iecList[previousOffset]);
    }
  }

  const handleNext = () => {
    if (nextIECId) {
      console.log("Navigating to next IEC:", nextIECId);
      navigate(
        `/review/dicom/vr/${vr}/${nextIECId}/${reviewStatus}/${dicomType}`,
      );
    } else {
      notify.info(messages.navigation.noNext("IEC"));
    }
  };

  const handlePrevious = () => {
    if (previousIECId) {
      navigate(
        `/review/dicom/vr/${vr}/${previousIECId}/${reviewStatus}/${dicomType}`,
      );
    } else {
      notify.info(messages.navigation.noPrevious("IEC"));
    }
  };

  // A tile of the IEC Explorer: the same reset as next/previous (see
  // DicomReviewVR). The exam on screen is ignored, so clicking it doesn't
  // reset its tools.
  const handleSelectIec = (selectedIec) => {
    if (String(selectedIec) === String(iec)) return;
    dispatch(resetOptions());
    dispatch(setOption({ key: "preset", value: null }));
    navigate(
      `/review/dicom/vr/${vr}/${selectedIec}/${reviewStatus}/${dicomType}`,
    );
  };

  // Always render the page; when IEC isn't resolved yet or list is empty, pass iec=null
  const resolvedIec = iec && iec !== "*" ? iec : null;
  const noIecs = Array.isArray(iecList) && iecList.length === 0;

  return (
    <IecExplorerContext.Provider
      value={{
        kind: "dicom-review",
        items: iecList,
        currentId: resolvedIec,
        onSelect: handleSelectIec,
      }}
    >
      <DicomReviewVR
        vr={vr}
        iec={resolvedIec}
        noIecs={noIecs}
        reviewStatus={reviewStatus}
        dicomType={dicomType}
        dicomTypeOptions={dicomTypeOptions}
        onNext={handleNext}
        onPrevious={handlePrevious}
        hasNext={Boolean(nextIECId)}
        hasPrevious={Boolean(previousIECId)}
      />
    </IecExplorerContext.Provider>
  );
}
