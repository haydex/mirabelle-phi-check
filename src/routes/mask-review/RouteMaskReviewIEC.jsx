import React, { useEffect } from "react";
import { useLoaderData } from "react-router-dom";
import { resetOptions } from "@/features/optionSlice";
import { redirectToReview } from "@/lib/examInReview";

import { Context } from "@/components/Context";
import useConfigState from "@/hooks/useConfigState";
import { getFiles, getIECInfo } from "@/utilities";
import { TASK_CONFIGS } from "@/config/config";

import { useDispatch, useSelector } from "react-redux";
import { setMaskerReviewConfig, reset } from "@/features/presentationSlice";
import MaskReviewIEC from "@/features/mask-review/MaskReviewIEC";

import "./RouteMaskReviewIEC.css";

export async function loader({ params }) {
  return (await redirectToReview("check", params.iec)) ?? { iec: params.iec };
}

export default function RouteMaskReviewIEC() {
  const dispatch = useDispatch();
  const { iec } = useLoaderData();

  useEffect(() => {
    dispatch(resetOptions());
    dispatch(reset());
    dispatch(setMaskerReviewConfig());
    // Again for each exam: a number typed in Navigation can go from one exam
    // on its own to another, with this page still up.
  }, [iec]);

  return <MaskReviewIEC iec={iec} />;
}
