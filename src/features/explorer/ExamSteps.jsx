import React from "react";
import { Link } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";

import { examInWorkflow, examLabel, viewerPathOf } from "./explorerPlaces";
import { rememberExplorerReturn } from "./explorerReturn";
import { WORKFLOW_LOOKS } from "./explorerTones";

import "./ExamSteps.css";

const STEPS = [
  { workflow: "review", label: "Review", does: "Review" },
  { workflow: "mask", label: "Mask", does: "Mask PHI in" },
];

/**
 * What to do with a DICOM exam, under its card: review it or mask it. Each
 * opens that viewer, whose close button comes back to `from`.
 *
 * @param {object} props
 * @param {object} props.place an exam's place (explorerPlaces.js)
 * @param {string} props.from the address the card is shown on
 */
export default function ExamSteps({ place, from }) {
  const name = `${examLabel(place.format)} ${place.id}`;
  return (
    <span className="exam-steps" role="group" aria-label={`Open ${name} to`}>
      {STEPS.map(({ workflow, label, does }) => {
        const target = examInWorkflow(place, workflow);
        const look = WORKFLOW_LOOKS[workflow];
        return (
          <Link
            key={workflow}
            to={viewerPathOf(target)}
            className={`exam-steps__step explorer-tone is-${look.tone}`}
            aria-label={`${does} ${name}`}
            title={`${does} this exam`}
            onClick={() => rememberExplorerReturn(target, from)}
          >
            <MaterialIcon icon={look.icon} />
            {label}
          </Link>
        );
      })}
    </span>
  );
}
