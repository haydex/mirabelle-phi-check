import React from "react";
import { useNavigate } from "react-router-dom";

import { getRowInfo, peekRowInfo } from "@/lib/iecExplorerData";

import ExamFacts, { ExamPhiFlag } from "./ExamFacts";
import { examLabel, viewerPathOf, walkOf } from "./explorerPlaces";
import { rememberExplorerReturn } from "./explorerReturn";
import ExamPreview from "./preview/ExamPreview";
import { usePromised } from "./reviewSummary";

import "./LibraryPreview.css";

/**
 * The library's preview of the image chosen among its cards: the same 3D
 * preview and facts as a review's page has beside its grid, in a column at
 * the page's right. Its Open button, a double click on the card or Enter
 * opens the image in its viewer, whose Close comes back to the library.
 *
 * @param {object} props
 * @param {object} props.place the chosen image (a place of scope "exam")
 * @param {string} props.from the library's address
 * @param {boolean} props.wide whether the preview has the wider column
 * @param {() => void} props.onToggleWide
 * @param {() => void} props.onClose
 */
export default function LibraryPreview({
  place,
  from,
  wide,
  onToggleWide,
  onClose,
}) {
  const navigate = useNavigate();
  const { kind } = walkOf(place.format, place.workflow);
  const fetched = usePromised(
    () => getRowInfo(kind, place.id, { urgent: true }),
    [kind, place.id],
  );
  const info = fetched ?? peekRowInfo(kind, place.id);
  const open = () => {
    rememberExplorerReturn(place, from);
    navigate(viewerPathOf(place));
  };
  return (
    <aside className="explorer-side" aria-label="Preview">
      <ExamPreview
        kind={kind}
        id={place.id}
        volumetric={info?.volumetric}
        modality={info?.modality}
        expanded={wide}
        onToggleExpanded={onToggleWide}
        onClose={onClose}
      >
        <ExamPhiFlag
          kind={kind}
          id={place.id}
          bodyPart={info?.bodyPart}
          onOpen={open}
        />
      </ExamPreview>
      <ExamFacts
        kind={kind}
        id={place.id}
        info={info}
        idLabel={examLabel(place.format)}
        onOpen={open}
      />
    </aside>
  );
}
