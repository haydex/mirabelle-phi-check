import React from "react";
import { Link } from "react-router-dom";

import { PillArrow } from "./PillArrow";
import { WorkflowArt } from "./WorkflowArt";
import { WORKFLOWS } from "./workflows";
import WorkflowRecent from "./WorkflowRecent";

import "./HomeWorkflows.css";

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
      <WorkflowRecent workflow={workflow} />
      <ul className="home-tile-routes" aria-labelledby={headingId}>
        {workflow.routes.map((route) => (
          <RoutePill key={route.to} workflow={workflow} route={route} />
        ))}
      </ul>
    </li>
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
    </section>
  );
}
