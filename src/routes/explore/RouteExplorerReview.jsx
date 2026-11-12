import React from "react";
import { useParams } from "react-router-dom";

import { NotFoundState } from "@/components/ErrorState";
import { ExplorerReview, hasWorkflow, numberId } from "@/features/explorer";

import { useExplorerPage } from "./RouteExplorer";

/**
 * One review in the Explorer: /explore/dicom/:vr, with /mask or /check for
 * the exams flagged for masking, and /explore/nifti/:vr. An address that
 * names no review this way is "Page not found".
 */
export default function RouteExplorerReview({ format }) {
  useExplorerPage();
  const { vr, workflow = "review" } = useParams();
  const reviewNumber = numberId(vr);
  if (!reviewNumber || !hasWorkflow(format, workflow)) {
    return <NotFoundState />;
  }
  return (
    <ExplorerReview format={format} vr={reviewNumber} workflow={workflow} />
  );
}
