/** What the server status says in words, icons and tones. */
import { shownKind } from "@/lib/connectionProblems";
import { messages } from "@/lib/messages";

import { maskerState } from "./maskerReading";

const copy = messages.serverStatus;

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_HOURS = 24;
// The account is a tiny answer: one that takes this long means a slow server.
const SLUGGISH_MS = 3000;

/** @typedef {"ok" | "none" | "warning" | "danger"} Tone */
/**
 * @typedef {{ kind: string, state: string, note: string, tone: Tone }}
 *   Description `kind` is its key in the tones below
 */

// From nothing to say to the most pressing.
const TONE_ORDER = ["none", "ok", "warning", "danger"];

const POSDA_TONES = {
  unread: "none",
  working: "ok",
  sluggish: "warning",
  slow: "warning",
  signedOut: "warning",
  errors: "danger",
  serverDown: "danger",
  unreachable: "danger",
  offline: "danger",
};

const MASKER_TONES = {
  noReview: "none",
  unread: "none",
  unreadable: "none",
  idle: "none",
  working: "ok",
  waiting: "ok",
  stalled: "warning",
  failing: "warning",
};

function posdaKind(posda, notice) {
  const problem = shownKind(notice);
  if (problem) return problem;
  if (!posda) return "unread";
  if (posda.status >= 500) return "errors";
  if (!posda.ok) return "unread";
  return posda.ms > SLUGGISH_MS ? "sluggish" : "working";
}

/**
 * @param {import("./serverStatus").ServerStatus["posda"]} posda
 * @param {import("@/lib/connectionProblems").ConnectionNotice} notice a
 *   problem any request ran into comes before the last check
 * @returns {Description}
 */
export function describePosda(posda, notice) {
  const kind = posdaKind(posda, notice);
  return { kind, ...copy.posda[kind], tone: POSDA_TONES[kind] };
}

// The last reading is no longer to go by once Posda has stopped answering.
function maskerKind({ posda, reviewId, masker, maskerUnreadable }) {
  if (!reviewId) return "noReview";
  if (maskerUnreadable || posda?.ok === false) return "unreadable";
  return masker ? maskerState(masker) : "unread";
}

/**
 * @param {import("./serverStatus").ServerStatus} status
 * @returns {Description & { isCurrent: boolean }} `isCurrent`: the reading's
 *   counts can be shown
 */
export function describeMasker(status) {
  const kind = maskerKind(status);
  const { state, note } = copy.masker[kind];
  return {
    kind,
    state,
    note:
      typeof note === "function"
        ? note(formatAge(status.masker.stillMs))
        : note,
    tone: MASKER_TONES[kind],
    isCurrent: status.masker !== null && kind !== "unreadable",
  };
}

// How far round its ring an answer's speed reaches: all the way at
// QUICKEST_MS, empty at SLOWEST_MS, on a log scale between.
const QUICKEST_MS = 30;
const SLOWEST_MS = 10_000;

/**
 * How quick an answer was, 0 to 1.
 *
 * @param {number} ms
 */
export function quickness(ms) {
  const along = Math.log(ms / QUICKEST_MS) / Math.log(SLOWEST_MS / QUICKEST_MS);
  return Math.min(Math.max(1 - along, 0.04), 1);
}

/**
 * A check's colours: Posda's own, amber for a slow answer or a sign-in that
 * has run out, red for none.
 *
 * @param {import("./serverStatus").PosdaCheck} check
 * @returns {"posda" | "slow" | "heavy"}
 */
export function checkTone({ ok, ms, status }) {
  if (ok) return ms > SLUGGISH_MS ? "slow" : "posda";
  return status === 401 ? "slow" : "heavy";
}

/** The most pressing of some tones, for the button's mark. */
export function worstTone(tones) {
  return tones.reduce((worst, tone) =>
    TONE_ORDER.indexOf(tone) > TONE_ORDER.indexOf(worst) ? tone : worst,
  );
}

/** A length of time in words: "under a minute", "25 min", "3 h", "2 days". */
export function formatAge(ms) {
  const minutes = Math.floor(ms / MINUTE_MS);
  if (minutes < 1) return "under a minute";
  if (minutes < HOUR_MINUTES) return `${minutes} min`;
  const hours = Math.floor(minutes / HOUR_MINUTES);
  if (hours < DAY_HOURS) return `${hours} h`;
  const days = Math.floor(hours / DAY_HOURS);
  return days === 1 ? "1 day" : `${days} days`;
}
