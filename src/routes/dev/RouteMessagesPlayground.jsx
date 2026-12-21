import React, { useState } from "react";
import { Link } from "react-router-dom";

import { notify } from "@/lib/notify";
import { messages } from "@/lib/messages";
import { ApiError } from "@/lib/http";
import {
  openSignIn,
  reportConnectionProblem,
  reportConnectionWorks,
  watchForSlowRequest,
} from "@/lib/connectionProblems";
import ErrorState, {
  NotFoundState,
  ViewerFailedState,
} from "@/components/ErrorState";
import ConnectionPage from "@/components/ConnectionPage";
import ViewportPlaceholder from "@/components/ViewportPlaceholder";

import "./RouteMessagesPlayground.css";

/**
 * Developer playground for visually testing every toast, message, and error UI
 * in both color schemes — no backend required.
 *
 * Route: /mira/dev/messages
 */

// A button that fires a notification when clicked.
function FireButton({ label, onClick }) {
  return (
    <button type="button" className="pg-btn" onClick={onClick}>
      {label}
    </button>
  );
}

// Throws during render so we can demonstrate the router's error fallback.
function Boom() {
  throw new Error("💥 Playground test render error");
}

const SUCCESS = [
  ["Status set", () => notify.success(messages.status.set("Good"))],
  [
    "Flagged for masking",
    () => notify.success(messages.status.flaggedForMasking),
  ],
  ["Mask accepted", () => notify.success(messages.mask.accepted)],
  ["Mask rejected", () => notify.success(messages.mask.rejected)],
  ["Mask skipped", () => notify.success(messages.mask.skipped)],
  ["Not maskable", () => notify.success(messages.mask.notMaskable)],
  ["Selection expanded", () => notify.success(messages.mask.expanded)],
  ["Submitted for masking", () => notify.success(messages.mask.submitted)],
  [
    "Submitted (last IEC)",
    () => {
      notify.success(messages.mask.submitted);
      notify.info(messages.navigation.noNext("IEC"), { keepPrevious: true });
    },
  ],
];

const ERRORS = [
  ["Generic", () => notify.error(messages.errors.generic)],
  [
    // Nobody catches this, so it arrives the way a background failure does.
    "Unexpected (background)",
    () => void Promise.reject(new TypeError("playground")),
  ],
  ["Load image", () => notify.error(messages.errors.loadImage)],
  ["Save status", () => notify.error(messages.errors.saveStatus)],
  ["Submit mask", () => notify.error(messages.errors.submitMask)],
  ["Network", () => notify.error(messages.errors.network)],
  ["Download failed", () => notify.error(messages.errors.downloadFailed)],
  ["Missing NIfTI file", () => notify.error(messages.errors.missingNiftiFile)],
  [
    "Multiple SEG images",
    () => notify.error(messages.errors.multipleSegImages(123456)),
  ],
];

const VALIDATION_NAV = [
  [
    "Empty selection",
    () => notify.info(messages.maskValidation.emptySelection),
  ],
  ["Not a box", () => notify.info(messages.maskValidation.notABox)],
  ["No next (IEC)", () => notify.info(messages.navigation.noNext("IEC"))],
  [
    "No previous (file)",
    () => notify.info(messages.navigation.noPrevious("file")),
  ],
  ["No filter results", () => notify.info(messages.filters.noResults)],
  ["List load failed", () => notify.error(messages.filters.loadFailed)],
];

// Demonstrates how notify.error resolves the message from different throwables.
const THROWABLES = [
  [
    "ApiError (message + detail)",
    () =>
      notify.error(
        new ApiError(messages.errors.saveStatus, {
          status: 500,
          detail:
            "Internal Server Error: could not write status for IEC 1117950",
        }),
      ),
  ],
  [
    "Raw Error (uses fallback)",
    () =>
      notify.error(
        new Error("internal: socket hang up"),
        messages.errors.network,
      ),
  ],
  ["Bare string", () => notify.error("A plain string message.")],
];

// Failures as requestJSON throws them, through notify.error like real ones: the
// banner under the header shows, plus a toast only when a save failed.
const CONNECTION = [
  [
    "Not signed in (401)",
    () =>
      notify.error(new ApiError(messages.filters.loadFailed, { status: 401 })),
  ],
  [
    "Not signed in (403)",
    () =>
      notify.error(new ApiError(messages.errors.loadImage, { status: 403 })),
  ],
  [
    "Save fails, not signed in",
    () =>
      notify.error(
        new ApiError(messages.errors.saveStatus, {
          status: 401,
          savesChanges: true,
        }),
      ),
  ],
  [
    "Can't reach Posda (VPN)",
    () =>
      notify.error(
        new ApiError(messages.errors.loadImage, {
          status: 504,
          problem: "unreachable",
        }),
      ),
  ],
  [
    "Posda not responding (502)",
    () =>
      notify.error(new ApiError(messages.errors.loadImage, { status: 502 })),
  ],
  ["Offline", () => reportConnectionProblem("offline")],
  [
    // Opened by hand: on the dev server it doesn't come up by itself.
    "Sign-in screen",
    () => {
      reportConnectionProblem("signedOut", { status: 401 });
      openSignIn();
    },
  ],
  [
    "Slow request (shows at 10 s, ends at 25 s)",
    () => {
      const requestEnded = watchForSlowRequest();
      setTimeout(requestEnded, 25_000);
    },
  ],
  ["A request gets through", () => reportConnectionWorks()],
];

function Section({ title, children }) {
  return (
    <section className="pg-section">
      <h2 className="pg-section__title">{title}</h2>
      {children}
    </section>
  );
}

function ButtonGrid({ items }) {
  return (
    <div className="pg-grid">
      {items.map(([label, onClick]) => (
        <FireButton key={label} label={label} onClick={onClick} />
      ))}
    </div>
  );
}

export default function RouteMessagesPlayground() {
  const [boom, setBoom] = useState(false);

  if (boom) {
    // Caught by AppLayout's ErrorBoundary -> CrashState, under the header.
    return <Boom />;
  }

  return (
    <div className="pg">
      <header className="pg-header">
        <h1 className="pg-title">Messages &amp; Errors Playground</h1>
        <p className="pg-hint">
          Use Appearance in the header to preview these components in any
          palette and in Light, Dark, or System mode.
        </p>
      </header>

      <Section title="Success">
        <ButtonGrid items={SUCCESS} />
      </Section>

      <Section title="Errors">
        <ButtonGrid items={ERRORS} />
      </Section>

      <Section title="Connection problems (banner under the header)">
        <ButtonGrid items={CONNECTION} />
      </Section>

      <Section title="Validation & navigation">
        <ButtonGrid items={VALIDATION_NAV} />
      </Section>

      <Section title="Info & loading">
        <div className="pg-grid">
          <FireButton
            label="Info"
            onClick={() => notify.info("Heads up — this is an info toast.")}
          />
          <FireButton
            label="Loading → success (2.5s)"
            onClick={() => {
              const id = notify.loading(messages.loading.segVolume);
              setTimeout(() => {
                notify.dismiss(id);
                notify.success(messages.mask.submitted);
              }, 2500);
            }}
          />
          <FireButton label="Dismiss all" onClick={() => notify.dismiss()} />
        </div>
      </Section>

      <Section title="Error resolution (notify.error inputs)">
        <ButtonGrid items={THROWABLES} />
      </Section>

      <Section title="In-view components">
        <div className="pg-previews">
          <div className="pg-preview">
            <div className="pg-preview__caption">ViewportPlaceholder</div>
            <div className="pg-preview__stage">
              <ViewportPlaceholder />
            </div>
          </div>
          <div className="pg-preview">
            <div className="pg-preview__caption">
              ErrorState (with detail + retry)
            </div>
            <div className="pg-preview__stage">
              <ErrorState
                detail="TypeError: Cannot read properties of undefined (reading 'frames')"
                onRetry={() => notify.info("Retry clicked.")}
              />
            </div>
          </div>
        </div>
      </Section>

      <Section title="Full-page fallback">
        <p className="pg-hint">
          Throws a render error, caught by the error boundary around every page
          (CrashState, under the header). Use Back or any link to leave it.
        </p>
        <div className="pg-grid">
          <button
            type="button"
            className="pg-btn pg-btn--danger"
            onClick={() => setBoom(true)}
          >
            Trigger render error
          </button>
          <Link className="pg-btn" to="/no-such-page">
            Open a page that doesn’t exist
          </Link>
        </div>
        <div className="pg-previews">
          {["unreachable", "serverDown", "signedOut", "offline"].map((kind) => (
            <div className="pg-preview" key={kind}>
              <div className="pg-preview__caption">
                ConnectionPage: {kind} (nothing has loaded)
              </div>
              <div className="pg-preview__stage">
                <ConnectionPage kind={kind} />
              </div>
            </div>
          ))}
          <div className="pg-preview">
            <div className="pg-preview__caption">NotFoundState</div>
            <div className="pg-preview__stage">
              <NotFoundState />
            </div>
          </div>
          <div className="pg-preview">
            <div className="pg-preview__caption">
              ViewerFailedState (the viewer can’t start)
            </div>
            <div className="pg-preview__stage">
              <ViewerFailedState />
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
}
