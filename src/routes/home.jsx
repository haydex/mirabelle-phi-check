import React, {
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Link } from "react-router-dom";
import { useDispatch } from "react-redux";

import MirabelleLogo from "@/components/MirabelleLogo";
import { setTitle, setTitleDetail } from "@/features/optionSlice";
import HomeCharacter from "@/features/home-character/HomeCharacter";
import uamsLogo from "@/assets/uams-logo.svg";
import uamsLogoLight from "@/assets/uams-logo-light.svg";
import {
  getAppearance,
  getAppearanceColors,
  getContrastRatio,
  subscribeAppearance,
} from "@/lib/appearance";

import "./home.css";

// Static assistant destinations; never derive these markers from exam data.
const CURATOR_WORKFLOW_TARGETS = Object.freeze({
  mask: "workflow-mask",
  check: "workflow-mask-review",
  dicom: "workflow-dicom",
  nifti: "workflow-nifti",
});

const workflows = [
  {
    id: "mask",
    title: "Create a mask",
    category: "De-identification",
    description: "Choose an example to create a mask in 2D or 3D.",
    examples: [
      { label: "Volume", detail: "IEC", to: "/mask/iec/1117950" },
      { label: "Stack", detail: "IEC", to: "/mask/iec/1167702" },
      { label: "Visual Review", detail: "VR", to: "/mask/vr/1336" },
    ],
  },
  {
    id: "check",
    title: "Review a mask",
    category: "Quality assurance",
    description: "Choose an example to inspect an applied mask.",
    examples: [
      { label: "Volume", detail: "IEC", to: "/mask/review/iec/1117950" },
      { label: "Stack", detail: "IEC", to: "/mask/review/iec/1167702" },
      { label: "Visual Review", detail: "VR", to: "/mask/review/vr/1336" },
    ],
  },
  {
    id: "dicom",
    title: "Inspect DICOM",
    category: "Visual review",
    description: "Choose an example to explore DICOM images and segmentations.",
    examples: [
      { label: "Volume", detail: "IEC", to: "/review/dicom/iec/1117950" },
      { label: "Stack", detail: "IEC", to: "/review/dicom/iec/1167702" },
      { label: "Segmentation", detail: "SEG", to: "/review/dicom/iec/1220008" },
      { label: "Visual Review", detail: "VR", to: "/review/dicom/vr/1515" },
    ],
  },
  {
    id: "nifti",
    title: "Explore NIfTI",
    category: "Visual review",
    description: "Choose an example to open a NIfTI image or rendered volume.",
    examples: [
      {
        label: "Image file",
        detail: "NIfTI",
        to: "/review/nifti/file/155149761",
      },
      { label: "Visual Review", detail: "VR", to: "/review/nifti/vr/1" },
    ],
  },
];

function Arrow() {
  return (
    <svg
      className="home-arrow"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 12h15m-6-6 6 6-6 6" />
    </svg>
  );
}

function WorkflowIcon({ type }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {type === "mask" && (
        <>
          <rect x="5" y="5" width="14" height="14" rx="3" />
          <path d="M3 8V3h5m8 0h5v5M3 16v5h5m8 0h5v-5M9 9h6v6H9Z" />
        </>
      )}
      {type === "check" && (
        <>
          <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z" />
          <path d="m8 12 3 3 5-6" />
        </>
      )}
      {type === "dicom" && (
        <>
          <rect x="3" y="3" width="18" height="18" rx="4" />
          <path d="M7 9V7h2m6 0h2v2M7 15v2h2m6 0h2v-2M9 12h6m-3-3v6" />
        </>
      )}
      {type === "nifti" && (
        <>
          <path d="m12 3 9 5-9 5-9-5Zm-9 9 9 5 9-5m-18 5 9 5 9-5" />
        </>
      )}
    </svg>
  );
}

export default function Home() {
  const dispatch = useDispatch();
  const appearance = useSyncExternalStore(
    subscribeAppearance,
    getAppearance,
    getAppearance,
  );
  // Dark mode keeps the anatomy stage's own studio palette; light mode follows
  // the chosen theme so the page matches the header and the rest of the app.
  const custom =
    appearance.resolvedTheme === "light"
      ? getAppearanceColors(appearance)
      : appearance.customColors;
  const background = custom.background ?? "#11161b";
  const accent = custom.accent ?? "#2f6fe4";
  const lightBackground =
    getContrastRatio(background, "#000000") >
    getContrastRatio(background, "#ffffff");
  const workflowsHeading = useRef(null);
  const [activeWorkflow, setActiveWorkflow] = useState("mask");

  useLayoutEffect(() => {
    dispatch(setTitle("Home"));
    // Exam routes leave context beside the title; clear it on the homepage.
    dispatch(setTitleDetail(null));
  }, [dispatch]);

  function exploreWorkflows() {
    workflowsHeading.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "start",
    });
    workflowsHeading.current?.focus({ preventScroll: true });
  }

  return (
    <main
      id="home"
      aria-labelledby="home-heading"
      style={{
        "--home-bg": background,
        "--home-surface": custom.panel ?? "#1b232b",
        "--home-text": custom.text ?? (lightBackground ? "#18222c" : "#f2f5f8"),
        "--home-muted":
          custom.muted ?? (lightBackground ? "#53616e" : "#a8b6c2"),
        "--home-accent": accent,
        "--home-on-accent":
          getContrastRatio(accent, "#ffffff") >
          getContrastRatio(accent, "#000000")
            ? "#ffffff"
            : "#000000",
        "--home-border": custom.border ?? "#35424d",
        "--home-secondary": custom.secondary ?? "#77dce4",
      }}
    >
      <div className="home-page">
        <section className="home-hero" aria-labelledby="home-heading">
          <div className="home-hero-copy">
            <span className="home-eyebrow">
              <span aria-hidden="true">+</span> Medical imaging workspace
            </span>
            <h1 id="home-heading">
              Medical imaging.
              <br />
              <span>Privacy in focus.</span>
            </h1>
            <p>
              View DICOM and NIfTI images, create precise masks, and review
              results in one workspace.
            </p>
            <button
              className="home-primary-button"
              type="button"
              onClick={exploreWorkflows}
            >
              Choose a workflow <Arrow />
            </button>
            <div className="home-formats">
              <span>DICOM</span>
              <span>NIfTI</span>
              <span>2D & 3D</span>
            </div>
          </div>
          <figure className="home-hero-art">
            <div className="home-art-backdrop" aria-hidden="true" />
            <HomeCharacter />
          </figure>
        </section>

        <section
          className="home-workflows"
          aria-labelledby="home-workflows-heading"
        >
          <div className="home-section-heading">
            <h2
              id="home-workflows-heading"
              tabIndex={-1}
              ref={workflowsHeading}
            >
              Choose your workflow
            </h2>
            <p>Open an example to get started.</p>
          </div>
          <div className="home-workflow-options">
            {workflows.map((workflow) => (
              <button
                className={`home-workflow-option ${activeWorkflow === workflow.id ? "home-workflow-option--active" : ""}`}
                type="button"
                key={workflow.id}
                id={`home-${workflow.id}-toggle`}
                data-curator-target={CURATOR_WORKFLOW_TARGETS[workflow.id]}
                aria-label={workflow.title}
                aria-expanded={activeWorkflow === workflow.id}
                aria-controls={`home-${workflow.id}-examples`}
                onClick={() => setActiveWorkflow(workflow.id)}
              >
                <span
                  className={`home-workflow-icon home-workflow-icon--${workflow.id}`}
                >
                  <WorkflowIcon type={workflow.id} />
                </span>
                <span className="home-workflow-label">
                  <span>{workflow.category}</span>
                  <strong>{workflow.title}</strong>
                </span>
                <Arrow />
              </button>
            ))}
          </div>
          <div className="home-examples">
            {workflows.map((workflow) => (
              <section
                key={workflow.id}
                id={`home-${workflow.id}-examples`}
                className="home-example-panel"
                aria-labelledby={`home-${workflow.id}-toggle`}
                hidden={activeWorkflow !== workflow.id}
              >
                <div className="home-example-introduction">
                  <h3>{workflow.title}</h3>
                  <p>{workflow.description}</p>
                </div>
                <nav aria-label={`${workflow.title} examples`}>
                  <ul>
                    {workflow.examples.map((example) => (
                      <li key={example.to}>
                        <Link
                          to={example.to}
                          aria-label={`${workflow.title}: ${example.label} (${example.detail}) example`}
                        >
                          <span>
                            {example.label}
                            <small>{example.detail}</small>
                          </span>
                          <Arrow />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              </section>
            ))}
          </div>
        </section>

        <footer className="home-footer">
          <Link to="/" className="home-logo-link" aria-label="Mirabelle home">
            <MirabelleLogo />
          </Link>
          <div>
            <a
              className="home-uams-link"
              href="https://www.uams.edu/"
              aria-label="UAMS home"
            >
              <img
                src={lightBackground ? uamsLogo : uamsLogoLight}
                alt="UAMS"
                width="153"
                height="40"
              />
            </a>
            <strong>UAMS · Biomedical Informatics</strong>
            <span>University of Arkansas for Medical Sciences</span>
          </div>
        </footer>
      </div>
    </main>
  );
}
