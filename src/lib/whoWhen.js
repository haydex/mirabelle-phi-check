/**
 * Who did something in Posda and when, written the same way everywhere in
 * Mirabelle: "Created by jsmith · 3 Dec 2026".
 *
 * Posda writes times two ways, both without a time zone (its server's own):
 * "2026-12-03 02:22:05 PM" (an IEC's last review) and
 * "2026-12-03T14:22:05.123" (when a review was scheduled). Either is read
 * as this browser's local time.
 *
 * Only staff usernames and times pass through here, never anything read
 * from an exam.
 */

const TWELVE_HOUR =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i;
const ISO_LOCAL =
  /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/;

function localDate(year, month, day, hours = 0, minutes = 0, seconds = 0) {
  const date = new Date(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hours),
    Number(minutes),
    Number(seconds ?? 0),
  );
  return Number.isNaN(date.getTime()) ? null : date;
}

function fromTwelveHour(match) {
  const [, year, month, day, hours, minutes, seconds, half] = match;
  const pm = half.toUpperCase() === "PM";
  const hours24 = (Number(hours) % 12) + (pm ? 12 : 0);
  return localDate(year, month, day, hours24, minutes, seconds);
}

/**
 * A time as Posda writes it, as a Date, or null when it can't be read.
 *
 * @param {string | null | undefined} text
 * @returns {Date | null}
 */
export function parsePosdaTime(text) {
  if (typeof text !== "string" || text.trim() === "") return null;
  const value = text.trim();
  const twelveHour = TWELVE_HOUR.exec(value);
  if (twelveHour) return fromTwelveHour(twelveHour);
  const isoLocal = ISO_LOCAL.exec(value);
  if (isoLocal) return localDate(...isoLocal.slice(1));
  // An ISO time with its zone ("…Z", "…+00:00"): the browser reads those.
  const zoned = new Date(value);
  return Number.isNaN(zoned.getTime()) ? null : zoned;
}

const DAY = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const DAY_THIS_YEAR = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
});
const DAY_AND_TIME = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** "3 Dec 2026", or "3 Dec" when `short` and it's this year. */
export function formatDay(date, { short = false } = {}) {
  if (!date) return null;
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return (short && thisYear ? DAY_THIS_YEAR : DAY).format(date);
}

/** "3 Dec 2026, 2:22 PM". */
export function formatDayAndTime(date) {
  return date ? DAY_AND_TIME.format(date) : null;
}

/**
 * One line: "<verb> by <who> · <day>", with whichever of the two is known,
 * or null when neither is.
 *
 * @param {{ verb: string, who?: string | null, when?: string | null, short?: boolean }} options
 */
export function whoWhenLine({ verb, who, when, short = false }) {
  const day = formatDay(parsePosdaTime(when), { short });
  if (!who && !day) return null;
  if (who && day) return `${verb} by ${who} · ${day}`;
  return who ? `${verb} by ${who}` : `${verb} ${day}`;
}

/** The same, shorter: "<who> · <day>", for tight places. */
export function whoWhenShort({ who, when }) {
  const day = formatDay(parsePosdaTime(when), { short: true });
  return [who, day].filter(Boolean).join(" · ") || null;
}
