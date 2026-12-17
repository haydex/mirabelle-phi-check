import React, { useEffect } from "react";
import { useLoaderData } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";

import DicomReviewIEC from "@/features/dicom-review/DicomReviewIEC";

import { setVisualReviewConfig, reset } from "@/features/presentationSlice";
import { resetOptions } from "@/features/optionSlice";
import { redirectToReview } from "@/lib/examInReview";

import "./RouteDicomReviewIEC.css";

export async function loader({ params }) {
  return (await redirectToReview("review", params.iec)) ?? { iec: params.iec };
}

export default function RouteDicomReviewIEC() {
  const dispatch = useDispatch();
  const viewState = useSelector((state) => state.options.view);

  let { iec } = useLoaderData();

  useEffect(() => {
    // Once, as the page opens: after that each exam's own load sets the controls
    // up again in one step, so they don't come and go between exams.
    dispatch(reset());
    dispatch(setVisualReviewConfig());
  }, [dispatch]);

  useEffect(() => {
    console.log("[RouteDicomReviewIEC] useEffect running, iec=", iec);
    dispatch(resetOptions());
    // Again for each exam: a number typed in Navigation can go from one exam
    // on its own to another, with this page still up.
  }, [iec]);

  return <DicomReviewIEC iec={iec} />;
}
