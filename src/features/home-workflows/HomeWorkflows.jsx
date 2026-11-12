import React from "react";
import { Link } from "react-router-dom";

import { ExplorerArt, WorkflowArt } from "./WorkflowArt";
import { WORKFLOWS } from "./workflows";

import "./HomeWorkflows.css";

function PillArrow() {
  return (
    <span className="home-pill-arrow" aria-hidden="true">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M7 17 17 7M9 7h8v8" />
      </svg>
    </span>
  );
}

function RoutePill({ workflow, route }) {
  return (
    <li>
      <Link
        to={route.to}
        className="home-pill"
        aria-label={`${workflow.title}: ${route.label} (${route.detail}) example`}
      >
        {route.label}
        <PillArrow />
      </Link>
    </li>
  );
}

function WorkflowTile({ workflow, number }) {
  const headingId = `home-workflow-${workflow.id}`;
  const classes = [
    "home-tile",
    `home-tile--${workflow.picture}`,
    workflow.wide && "home-tile--wide",
  ];
  return (
    <li
      className={classes.filter(Boolean).join(" ")}
      data-curator-target={workflow.target}
    >
      <div className="home-tile-art" aria-hidden="true">
        <WorkflowArt kind={workflow.picture} />
      </div>
      <div className="home-tile-copy">
        <span className="home-tile-number" aria-hidden="true">
          {String(number).padStart(2, "0")}
        </span>
        <h3 id={headingId}>{workflow.title}</h3>
        <p>{workflow.description}</p>
      </div>
      <ul className="home-tile-routes" aria-labelledby={headingId}>
        {workflow.routes.map((route) => (
          <RoutePill key={route.to} workflow={workflow} route={route} />
        ))}
      </ul>
    </li>
  );
}

/** The other way in: start from the images, not from a workflow. */
function ExplorerTile() {
  return (
    <div className="home-tile home-tile--explore">
      <div className="home-tile-art" aria-hidden="true">
        <ExplorerArt />
      </div>
      <div className="home-tile-copy">
        <span className="home-tile-number" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          >
            <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
            <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
            <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
            <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
          </svg>
        </span>
        <h3 id="home-explorer-heading">Explorer</h3>
        <p>Browse every review as pictures, then open any exam.</p>
      </div>
      <div className="home-tile-routes">
        <Link
          to="/explore"
          className="home-pill"
          aria-describedby="home-explorer-heading"
        >
          Open Explorer
          <PillArrow />
        </Link>
      </div>
    </div>
  );
}

/**
 * The home page's way into every route: one tile per workflow, in curation
 * order, each with a button for every kind of example it can open.
 * `headingRef` lets the hero's button scroll here and focus the heading.
 */
export default function HomeWorkflows({ headingRef }) {
  return (
    <section
      className="home-workflows"
      aria-labelledby="home-workflows-heading"
    >
      <div className="home-section-heading">
        <div>
          <span className="home-eyebrow">
            <span aria-hidden="true">+</span> Workflows
          </span>
          <h2 id="home-workflows-heading" tabIndex={-1} ref={headingRef}>
            From first look
            <br />
            <span>to final check.</span>
          </h2>
        </div>
        <p>
          Four workflows follow an exam through curation. Open any of them on an
          example.
        </p>
      </div>
      <ol className="home-tiles">
        {WORKFLOWS.map((workflow, index) => (
          <WorkflowTile
            key={workflow.id}
            workflow={workflow}
            number={index + 1}
          />
        ))}
      </ol>
      <ExplorerTile />
    </section>
  );
}
