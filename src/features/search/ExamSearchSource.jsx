import { useContext } from "react";

import { IecExplorerContext } from "@/components/IecExplorerContext";

import { useSearchSource } from "./searchStore";

/**
 * Hands the review's exam list (the one the IEC Explorer shows) to the
 * title-bar search. Rendered inside the review routes' explorer provider.
 */
export default function ExamSearchSource() {
  useSearchSource("exams", useContext(IecExplorerContext));
  return null;
}
