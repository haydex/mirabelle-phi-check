import React from "react";
import { Link } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { ExplorerArt } from "@/features/home-workflows/WorkflowArt";
import { shortcutProps } from "@/features/shortcuts";

import ExplorerGlyph from "./ExplorerGlyph";
import { examLabel, viewerPathOf, walkOf } from "./explorerPlaces";
import { rememberExplorerReturn } from "./explorerReturn";
import { WORKFLOW_LOOKS } from "./explorerTones";

// What the Explorer is for, in three steps.
const STEPS = [
  { icon: "search", tone: "blue", label: "Find" },
  { icon: "view_in_ar", tone: "violet", label: "Look in 3D" },
  { icon: "open_in_new", tone: "green", label: "Open in the viewer" },
];

/**
 * The way back into the viewer at the place opened last: a review resumes
 * at the exam the curator was on. Its number is from the address, and kept
 * out of the words a safe screenshot shows.
 */
function ResumeLink({ place, from }) {
  const walk = walkOf(place.format, place.workflow);
  const look = WORKFLOW_LOOKS[place.workflow];
  const name = place.scope === "vr" ? "VR" : examLabel(place.format);
  return (
    <Link
      className={`explorer-resume explorer-tone is-${look.tone}`}
      to={viewerPathOf(place)}
      onClick={() => rememberExplorerReturn(place, from)}
      {...shortcutProps("explorer.resume")}
    >
      <MaterialIcon icon="play_arrow" />
      <span className="explorer-resume__words">
        <span className="safe-shot-ui">Resume {walk.title}</span>
        <span className="explorer-resume__place">
          {name}
          <span className="explorer-id">{place.id}</span>
        </span>
      </span>
    </Link>
  );
}

/**
 * The head of the library: the Explorer's picture from the home page, what
 * the page is for, and the way back to where the curator last was. It
 * scrolls away with the cards, so it costs the pictures no room.
 *
 * @param {object} props
 * @param {object | null} props.latest the place opened last, if any
 * @param {string} props.from the Explorer address this is shown on
 */
export default function ExplorerIntro({ latest, from }) {
  return (
    <section className="explorer-intro">
      <span className="explorer-intro__art" aria-hidden="true">
        <ExplorerArt />
      </span>
      <div className="explorer-intro__words">
        <h1>Explorer</h1>
        <ol className="explorer-intro__steps safe-shot-ui">
          {STEPS.map((step) => (
            <li key={step.label}>
              <ExplorerGlyph icon={step.icon} tone={step.tone} />
              {step.label}
            </li>
          ))}
        </ol>
      </div>
      {latest && <ResumeLink place={latest} from={from} />}
    </section>
  );
}
