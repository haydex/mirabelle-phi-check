import React, { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { notify } from "@/lib/notify";
import { messages } from "@/lib/messages";

import MaskVR from "@/features/mask/MaskVR";
import { IecExplorerContext } from "@/components/IecExplorerContext";
import { useWalkedNeighbours } from "@/components/explorerShown";
import { lastExamPath, useRememberLastExam } from "@/lib/lastExamInVr";
import { nextExamAddress, useWalkingStep } from "@/features/mask/oneExamStep";
import { resetOptions, setLoading, setOption } from "@/features/optionSlice";
import { openExamPage } from "@/features/presentationSlice";
import { keepExamList, keptExamList } from "@/features/mask/stepExamList";
import { getFilteredIECsForMaskVR, getValuesForMaskVR } from "@/utilities";

import "./RouteMaskVR.css";

export default function RouteMaskVR() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const {
    vr,
    iec,
    maskingStatus: rawMaskingStatus,
    dicomType: rawDicomType,
  } = useParams();
  const maskingStatus = rawMaskingStatus || "All";
  const dicomType = rawDicomType || "All";
  useRememberLastExam("mask", vr, iec && iec !== "*" ? iec : null);
  useWalkingStep("mask", vr, iec && iec !== "*" ? iec : null);

  // The list is refetched on every IEC change (so filtered browsing reflects
  // work just submitted), but it must not be blanked while that is in flight:
  // next/previous are derived from it, and a null list mid-navigation looks
  // exactly like the ends of the list — the buttons dim and the hotkeys fire
  // the "no next/previous IEC" toast while the curator is still moving. Only a
  // genuinely different list (new VR or new filters) clears it, and a fetch
  // superseded by a later one is discarded rather than applied late.
  const listKey = `${vr}|${maskingStatus}|${dicomType}`;
  const listKeyRef = useRef(null);
  const listRequestRef = useRef(0);
  const examOnScreenRef = useRef(null);

  const [iecList, setIecList] = useState(() => keptExamList(listKey));
  const [dicomTypeOptions, setDicomTypeOptions] = useState(["All"]);

  // Prefetch image-type options once per VR so the dropdown is populated
  // immediately and survives IEC navigation (avoids the per-mount fetch flicker).
  useEffect(() => {
    let mounted = true;
    getValuesForMaskVR(vr)
      .then((values) => {
        if (!mounted) return;
        const types = Array.from(
          new Set(
            (values?.dicom_file_types || [])
              .map((it) => it?.dicom_file_type)
              .filter(Boolean),
          ),
        );
        setDicomTypeOptions(["All", ...types]);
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
        dispatch(openExamPage("mask"));
      }
      examOnScreenRef.current = iec;
      dispatch(resetOptions());
      dispatch(setLoading(true));
    }

    const requestId = ++listRequestRef.current;
    if (listKeyRef.current !== listKey) {
      listKeyRef.current = listKey;
      setIecList(keptExamList(listKey));
    }

    getFilteredIECsForMaskVR(vr, maskingStatus, dicomType)
      .then((iecs) => {
        if (requestId !== listRequestRef.current) return; // superseded
        setIecList(iecs);
        keepExamList(listKey, iecs);
        if (Array.isArray(iecs) && iecs.length === 0) {
          // An exam in the address opens even if the list leaves it out, and
          // its own load takes the spinner down.
          if (iec && iec !== "*") return;
          dispatch(setLoading(false));
          notify.info(messages.filters.noResults);
          return;
        }
        // Opening the VR (no exam in the address) resumes at the exam the
        // curator was last on, if it's still in the VR. A filter change ("*")
        // starts at the first.
        const resumed = !iec && lastExamPath("mask", vr, iecs);
        if (resumed) {
          navigate(resumed, { replace: true });
          return;
        }
        if ((iec === "*" || !iec) && Array.isArray(iecs) && iecs.length > 0) {
          const first = { step: "mask", vr, toIec: iecs[0] };
          navigate(nextExamAddress({ ...first, maskingStatus, dicomType }), {
            replace: true,
          });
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vr, maskingStatus, dicomType, listKey, dispatch, iec, navigate]);

  // Next and Previous walk the exams as the explorer shows them (its search,
  // filters and order), so the keys and the buttons agree with the strip.
  const { next: nextIEC, previous: previousIEC } = useWalkedNeighbours(
    "mask",
    iecList,
    iec,
  );

  // Reset the per-exam tool options only when actually moving to another exam.
  // On the last exam there is nowhere to go, and resetting there (e.g. Decimate
  // back to 0) would reload the exam and wipe the mask just submitted.
  const resetExamOptions = () => {
    dispatch(resetOptions());
    dispatch(setOption({ key: "preset", value: null }));
  };

  // Another exam opens on this step, or with the Mask | Review switch set
  // to Each exam, on the step that exam keeps.
  const examAddress = (toIec) =>
    nextExamAddress({
      step: "mask",
      vr,
      toIec,
      maskingStatus,
      dicomType,
    });

  const handleNext = () => {
    if (nextIEC) {
      resetExamOptions();
      navigate(examAddress(nextIEC));
    } else {
      notify.info(messages.navigation.noNext("IEC"));
    }
  };

  const handlePrevious = () => {
    if (previousIEC) {
      resetExamOptions();
      navigate(examAddress(previousIEC));
    } else {
      notify.info(messages.navigation.noPrevious("IEC"));
    }
  };

  // A tile of the IEC Explorer. The exam on screen is ignored: resetting its
  // options would reload it, as above.
  const handleSelectIec = (selectedIec) => {
    if (String(selectedIec) === String(iec)) return;
    resetExamOptions();
    navigate(examAddress(selectedIec));
  };

  const resolvedIec = iec && iec !== "*" ? iec : null;
  const noIecs = Array.isArray(iecList) && iecList.length === 0;

  return (
    <IecExplorerContext.Provider
      value={{
        kind: "mask",
        items: iecList,
        currentId: resolvedIec,
        onSelect: handleSelectIec,
      }}
    >
      <MaskVR
        vr={vr}
        iec={resolvedIec}
        noIecs={noIecs}
        maskingStatus={maskingStatus}
        dicomType={dicomType}
        dicomTypeOptions={dicomTypeOptions}
        onNext={handleNext}
        onPrevious={handlePrevious}
        hasNext={Boolean(nextIEC)}
        hasPrevious={Boolean(previousIEC)}
      />
    </IecExplorerContext.Provider>
  );
}
