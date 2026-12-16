/** What the server status's rings show, on the title bar's button and on the
 * card, so that the two always agree. */
import { formatDuration } from "@/components/CacheSpeed";
import { splitReading } from "@/components/PerfCharts";
import { messages } from "@/lib/messages";

import { quickness, worstTone } from "./describeStatus";

const copy = messages.serverStatus;

/** A status's tone as the ring's colours, where they are not its own. */
export const TROUBLE_TONES = { warning: "slow", danger: "heavy" };

// What shows in the ring when there is no answer to time.
const POSDA_ICONS = {
  signedOut: "lock",
  errors: "error",
  serverDown: "cloud_off",
  unreachable: "cloud_off",
  offline: "wifi_off",
};

/**
 * Posda's ring: fuller the quicker it answered last. With no answer to time,
 * trouble fills it and "not checked yet" leaves it empty.
 *
 * @param {import("./describeStatus").Description} posda
 * @param {import("./serverStatus").PosdaCheck | null} check the last one
 * @returns {{ share: number | null, tone: string, icon: string | null,
 *   number?: string, unit?: string }} `icon` in place of a number
 */
export function posdaMeasure(posda, check) {
  const tone = TROUBLE_TONES[posda.tone] ?? "posda";
  const icon = POSDA_ICONS[posda.kind];
  if (icon) return { share: 1, tone, icon };
  if (!check?.ok) return { share: null, tone, icon: "database" };
  const [number, unit] = splitReading(formatDuration(check.ms));
  return { share: quickness(check.ms), tone, icon: null, number, unit };
}

// The one in trouble in a word: which, and what.
function troubleMeasure(name, { state, tone }, ring) {
  return {
    name,
    value: state,
    short: { number: "!", unit: "" },
    icon: ring.icon ?? "warning",
    share: ring.share,
    tone: TROUBLE_TONES[tone],
  };
}

/**
 * The button's ring: how quickly Posda answers while all is well, else what
 * is wrong, with Posda's trouble before the Masker's when they are as bad.
 *
 * @param {import("./describeStatus").Description} posda
 * @param {import("./describeStatus").Description} masker
 * @param {import("./serverStatus").PosdaCheck | null} check
 * @returns {object} the props of ButtonMeasure
 */
export function buttonMeasure(posda, masker, check) {
  const ring = posdaMeasure(posda, check);
  const worst = worstTone([posda.tone, masker.tone]);
  if (TROUBLE_TONES[worst]) {
    return posda.tone === worst
      ? troubleMeasure(copy.posda.name, posda, ring)
      : troubleMeasure(copy.masker.name, masker, { share: 1 });
  }
  const { number = "–", unit = "" } = ring;
  return {
    name: copy.card.server,
    value: `${number} ${unit}`.trim(),
    short: { number, unit },
    icon: "dns",
    share: ring.share,
    tone: ring.tone,
    // Only the first check: later ones pass in a blink.
    busy: check === null,
  };
}
