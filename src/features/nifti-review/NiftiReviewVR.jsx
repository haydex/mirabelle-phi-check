import React, { useState, useEffect } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { NEXT_EXAM_TAB } from "@/hooks/useExamAction";
import { useDispatch } from "react-redux";
import { resetOptions, setOption } from "@/features/optionSlice";
import NiftiReviewFile from "@/features/nifti-review/NiftiReviewFile";

import "./NiftiReviewVR.css";

export default function NiftiReviewVR({
  vr,
  file,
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

  return (
    <>
      {file && (
        <NiftiReviewFile
          // routeName="nifti-review-vr"
          vr={vr}
          file={file}
          onNext={handleNext}
          onPrevious={handlePrevious}
          hasNext={hasNext}
          hasPrevious={hasPrevious}
        />
      )}
    </>
  );
}
