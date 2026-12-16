/**
 * What the two numbers in the Navigation panel find while one is typed over
 * (components/NavigationNumber): the exams of the open review, or the reviews
 * opened lately in this browser. Nothing here asks Posda: series are the ones
 * the IEC Explorer has already read.
 */
import { formatDay } from "@/lib/whoWhen";
import { peekRowInfo } from "@/lib/iecExplorerData";
import { numberIn } from "@/lib/openByNumber";

const MOST_RESULTS = 6;

// What an exam matched by, best first.
const BY_NUMBER = 0;
const BY_PLACE = 1;
const BY_PART = 2;

function examMatch(id, place, series, words, number) {
  if (id === number) return BY_NUMBER;
  if (String(place) === number) return BY_PLACE;
  return `${id} ${series}`.toLowerCase().includes(words) ? BY_PART : null;
}

/**
 * The review's exams that match: by number or a part of it, by place in the
 * list ("601"), or by series.
 *
 * @param {{ kind: string, ids: string[], text: string }} options
 * @returns {{ results: { id: string, line: string, kind: string }[],
 *   inExplorer: boolean }} `inExplorer`: the explorer's own search finds more
 *   than one of them
 */
export function findExams({ kind, ids, text }) {
  const words = text.trim().toLowerCase();
  if (!words) return { results: [], inExplorer: false };
  const number = numberIn(text);
  const total = ids.length.toLocaleString();
  const found = [];
  ids.forEach((id, index) => {
    const series = peekRowInfo(kind, id)?.secondary ?? "";
    const match = examMatch(id, index + 1, series, words, number);
    if (match === null) return;
    const place = `${(index + 1).toLocaleString()} of ${total}`;
    found.push({
      id,
      kind,
      match,
      line: [place, series].filter(Boolean).join(" · "),
    });
  });
  const inExplorer = found.filter(({ match }) => match !== BY_PLACE).length > 1;
  // A stable sort: those that match alike stay in list order.
  found.sort((a, b) => a.match - b.match);
  return { results: found.slice(0, MOST_RESULTS), inExplorer };
}

/**
 * The reviews opened lately whose number holds what is typed; all of them
 * before anything is.
 *
 * @param {{ recent: object[], format: string, current: string | null,
 *   text: string }} options `recent` as features/explorer/recentPlaces has it
 */
export function findReviews({ recent, format, current, text }) {
  const number = numberIn(text);
  if (text.trim() && !number) return { results: [], inExplorer: false };
  const results = recent
    .filter(
      (place) =>
        place.scope === "vr" &&
        place.format === format &&
        place.id !== current &&
        place.id.includes(number ?? ""),
    )
    .slice(0, MOST_RESULTS)
    .map(({ id, at }) => ({
      id,
      line: at ? `Opened ${formatDay(new Date(at), { short: true })}` : "",
    }));
  return { results, inExplorer: false };
}

// The IEC Explorer's search, while one is on the page.
let searchInExplorer = null;

/** The IEC Explorer takes searches from here until the returned call. */
export function offerExplorerSearch(search) {
  searchInExplorer = search;
  return () => {
    if (searchInExplorer === search) searchInExplorer = null;
  };
}

/** Opens the IEC Explorer on what matches. */
export function showInExplorer(text) {
  searchInExplorer?.(text);
}
