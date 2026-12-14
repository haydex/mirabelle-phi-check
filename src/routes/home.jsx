import React, { useLayoutEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useDispatch } from "react-redux";

import MirabelleLogo from "@/components/MirabelleLogo";
import UamsLogo from "@/components/UamsLogo";
import { setTitle, setTitleDetail } from "@/features/optionSlice";
import HomeCharacter from "@/features/home-character/HomeCharacter";
import HomeExplorer from "@/features/home-workflows/HomeExplorer";
import HomeWorkflows from "@/features/home-workflows/HomeWorkflows";
import { useHomePalette } from "@/lib/homePalette";

import "./home.css";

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

function Tiles() {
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
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" />
    </svg>
  );
}

export default function Home() {
  const dispatch = useDispatch();
  const { style: paletteStyle } = useHomePalette();
  const workflowsHeading = useRef(null);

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
    <main id="home" aria-labelledby="home-heading" style={paletteStyle}>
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
            <div className="home-hero-actions">
              {/* The first way in: start from the images. */}
              <Link className="home-primary-button" to="/explore">
                <Tiles /> Explore images
              </Link>
              <button
                className="home-secondary-button"
                type="button"
                onClick={exploreWorkflows}
              >
                Choose a workflow <Arrow />
              </button>
            </div>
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

        <HomeExplorer />
        <HomeWorkflows headingRef={workflowsHeading} />

        <footer className="home-footer">
          <div className="home-footer-marks">
            <Link to="/" className="home-logo-link" aria-label="Mirabelle home">
              <MirabelleLogo />
            </Link>
            <div className="home-affiliation">
              <a
                className="home-uams-link"
                href="https://www.uams.edu/"
                aria-label="UAMS home"
              >
                <UamsLogo />
              </a>
              <strong>Biomedical Informatics</strong>
              <span>University of Arkansas for Medical Sciences</span>
            </div>
          </div>
          <div className="home-about">
            <section>
              <h2>How it works</h2>
              <p>
                Mirabelle opens DICOM and NIfTI exams from Posda in your
                browser. Curators review each exam in 2D and 3D, draw masks
                over anything that could identify a patient, and send those
                masks back to Posda, which applies them to the images.
              </p>
            </section>
            <section>
              <h2>Protecting PHI</h2>
              <p>
                Images come from Posda only while you are signed in, and
                Mirabelle sends them to no other service. Its automatic PHI
                checks run on this computer and only point out what to look
                at; a curator makes every decision. Treat anything on screen
                as protected health information until it has been cleared.
              </p>
            </section>
            <section>
              <h2>Copyright</h2>
              <p>
                © 2026 University of Arkansas for Medical Sciences, Department
                of Biomedical Informatics. Mirabelle is open source under the
                MIT License. UAMS and its logo are trademarks of the
                University of Arkansas for Medical Sciences.
              </p>
            </section>
          </div>
        </footer>
      </div>
    </main>
  );
}
