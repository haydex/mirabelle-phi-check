import React, { useState, useEffect } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { NEXT_EXAM_TAB } from "@/hooks/useExamAction";
import { useDispatch } from "react-redux";
import { resetOptions, setOption } from "@/features/optionSlice";
import DicomReviewIEC from "@/features/dicom-review/DicomReviewIEC";

import "./DicomReviewVR.css";

export default function DicomReviewVR({
  vr,
  iec,
  noIecs,
  reviewStatus,
  dicomType,
  dicomTypeOptions,
  onNext,
  onPrevious,
  hasNext,
  hasPrevious,
}) {
  const dispatch = useDispatch();
  useHotkeys("tab", handleNext, NEXT_EXAM_TAB);
  useHotkeys("right", handleNext);
  useHotkeys("left", handlePrevious);

  // Reset preset to force recalculation for the exam being moved to. With nowhere to
  // move to, this exam stays on screen and nothing would set its options again.
  function resetOptionsForNewExam() {
    dispatch(resetOptions());
    dispatch(setOption({ key: "preset", value: null }));
  }

  function handleNext() {
    if (hasNext) resetOptionsForNewExam();
    onNext();
  }

  function handlePrevious() {
    if (hasPrevious) resetOptionsForNewExam();
    onPrevious();
  }

  // When there are no IECs or IEC isn't selected yet, show a message in the middle panel
  return (
    <DicomReviewIEC
      routeName="dicom-review-vr"
      vr={vr}
      iec={iec}
      noIecs={noIecs}
      reviewStatus={reviewStatus}
      dicomType={dicomType}
      dicomTypeOptions={dicomTypeOptions}
      onNext={handleNext}
      onPrevious={handlePrevious}
      hasNext={hasNext}
      hasPrevious={hasPrevious}
    />
  );
}
