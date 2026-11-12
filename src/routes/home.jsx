import React, { useLayoutEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { useDispatch } from "react-redux";

import MirabelleLogo from "@/components/MirabelleLogo";
import { setTitle, setTitleDetail } from "@/features/optionSlice";
import HomeCharacter from "@/features/home-character/HomeCharacter";
import HomeWorkflows from "@/features/home-workflows/HomeWorkflows";
import uamsLogo from "@/assets/uams-logo.svg";
import uamsLogoLight from "@/assets/uams-logo-light.svg";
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
  const { style: paletteStyle, lightBackground } = useHomePalette();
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
              <button
                className="home-primary-button"
                type="button"
                onClick={exploreWorkflows}
              >
                Choose a workflow <Arrow />
              </button>
              {/* The other way in: start from the images, not a workflow. */}
              <Link className="home-secondary-button" to="/explore">
                <Tiles /> Explore images
              </Link>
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

        <HomeWorkflows headingRef={workflowsHeading} />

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
