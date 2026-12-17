import React, { useEffect } from "react";
import { useLoaderData } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { resetOptions } from "@/features/optionSlice";
import { redirectToReview } from "@/lib/examInReview";

import MaskIEC from "@/features/mask/MaskIEC";

// import { getDetails } from '@/masking.js';

import { setMaskerConfig, reset } from "@/features/presentationSlice";

import "./RouteMaskIEC.css";

export async function loader({ params }) {
  // const details = await getDetails(params.iec);
  // return { details, iec: params.iec };

  return (await redirectToReview("mask", params.iec)) ?? { iec: params.iec };
}

export default function RouteMaskIEC() {
  const dispatch = useDispatch();
  const viewState = useSelector((state) => state.options.view);

  let { iec } = useLoaderData();

  useEffect(() => {
    // Once, as the page opens: after that each exam's own load sets the controls
    // up again in one step, so they don't come and go between exams.
    dispatch(reset());
    dispatch(setMaskerConfig());
  }, [dispatch]);

  useEffect(() => {
    dispatch(resetOptions());
    // Again for each exam: a number typed in Navigation can go from one exam
    // on its own to another, with this page still up.
  }, [iec]);

  return <MaskIEC iec={iec} />;
}
