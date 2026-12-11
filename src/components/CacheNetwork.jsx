/**
 * The Memory panel's Network tab: how fast exams come down from Posda and how
 * healthy the connection is (lib/networkSpeed), with the problems the banner
 * knows of (lib/connectionProblems) taking the lead while one lasts.
 *
 * Numbers only: no exam or address is named here.
 */
import React from "react";

import MaterialIcon from "@/components/MaterialIcon";
import { shownKind, useConnectionNotice } from "@/lib/connectionProblems";
import {
  TYPICAL_CT_BYTES,
  checkNow,
  formatSpeed,
  rateResponse,
  rateSpeed,
  responseShare,
  speedShare,
  timeToDownload,
  useNetwork,
} from "@/lib/networkSpeed";
import { loadAccount } from "@/lib/posdaSession";
import { isOneOf, useSavedChoice } from "@/lib/savedChoice";

import { formatMemory } from "./CachePanel";
import { formatDuration } from "./CacheSpeed";
import { HistoryLine, RingGauge, splitReading } from "./PerfCharts";

// Above this share of failed requests in a minute the link is Fair, and
// above the second, Poor.
const FAIR_FAILED_SHARE = 0.05;
const POOR_FAILED_SHARE = 0.25;

// While one of these lasts, it is the connection's health.
const PROBLEM_HEALTH = Object.freeze({
  offline: {
    rating: "heavy",
    label: "Offline",
    short: "Offline",
    isProblem: true,
    icon: "wifi_off",
    note: "This computer has lost its internet connection.",
  },
  unreachable: {
    rating: "heavy",
    label: "Can't reach Posda",
    short: "Unreachable",
    isProblem: true,
    icon: "vpn_lock",
    note: "Posda is out of reach. Is the VPN on?",
  },
  serverDown: {
    rating: "heavy",
    label: "Posda isn't answering",
    short: "Posda down",
    isProblem: true,
    icon: "cloud_off",
    note: "Posda is down or restarting.",
  },
  signedOut: {
    rating: "slow",
    label: "Signed out",
    short: "Signed out",
    isProblem: true,
    icon: "lock_person",
    note: "Posda asks you to sign in again.",
  },
  slow: {
    rating: "slow",
    label: "Waiting on Posda",
    short: "Waiting",
    isProblem: true,
    icon: "hourglass_top",
    note: "A request has waited over 10 seconds.",
  },
});

// The connection's health, by the worst of its measures.
const MEASURED_HEALTH = Object.freeze({
  fast: { label: "Healthy", icon: "verified", note: "Exams come down well." },
  good: { label: "Healthy", icon: "verified", note: "Exams come down well." },
  slow: {
    label: "Fair",
    icon: "network_check",
    note: "Exams take a while to come down.",
  },
  heavy: {
    label: "Poor",
    icon: "signal_cellular_connected_no_internet_4_bar",
    note: "Exams come down slowly, or requests fail.",
  },
});

const RATING_ORDER = ["fast", "good", "slow", "heavy"];

function rateFailures({ requestsLastMinute, failedLastMinute }) {
  if (requestsLastMinute === 0) return "fast";
  const share = failedLastMinute / requestsLastMinute;
  if (share > POOR_FAILED_SHARE) return "heavy";
  return share > FAIR_FAILED_SHARE ? "slow" : "fast";
}

const worstOf = (ratings) =>
  ratings.reduce((worst, rating) =>
    RATING_ORDER.indexOf(rating) > RATING_ORDER.indexOf(worst) ? rating : worst,
  );

/**
 * How healthy the connection is: a problem the banner knows of first, then
 * the worst of the speed, the response time and failed requests.
 *
 * @returns {{ rating: string, label: string, short?: string, icon: string,
 *   note: string, isProblem?: boolean }}
 */
export function describeHealth(network, notice) {
  const kind = network.online ? shownKind(notice) : "offline";
  if (kind) return PROBLEM_HEALTH[kind];
  const { mbps, responseMs } = network;
  if (mbps === null && responseMs === null) {
    return {
      rating: "none",
      label: "Not measured yet",
      icon: "network_check",
      note: "Measured as exams download from Posda.",
    };
  }
  const rating = worstOf(
    [
      mbps !== null && rateSpeed(mbps).id,
      responseMs !== null && rateResponse(responseMs).id,
      rateFailures(network),
    ].filter(Boolean),
  );
  return { rating, ...MEASURED_HEALTH[rating] };
}

/** The colour pair a rating's ring takes. */
export function toneOfRating(rating, calm) {
  if (rating === "slow" || rating === "heavy") return rating;
  return rating === "none" ? "none" : calm;
}

/** The word for a health or rating, with its mark, in its colour. */
export function RatingChip({ rating, label, icon }) {
  return (
    <span className="cache-rating" data-rating={rating}>
      <MaterialIcon icon={icon} />
      {label}
    </span>
  );
}

/** A speed's or response time's rating, as RatingChip takes it. */
export const chipOf = ({ id, label, icon }) => ({ rating: id, label, icon });

function speedTone(mbps, measuring) {
  if (mbps !== null) return toneOfRating(rateSpeed(mbps).id, "network");
  return measuring ? "network" : "none";
}

function SpeedRing({ mbps, measuring }) {
  const label =
    mbps === null
      ? `Download speed ${measuring ? "being measured" : "not measured"}`
      : `Download speed ${formatSpeed(mbps)}`;
  return (
    <RingGauge
      className="cache-net-ring"
      share={mbps === null ? null : speedShare(mbps)}
      tone={speedTone(mbps, measuring)}
      busy={measuring}
      thickness={9}
      ticks={[1 / 3, 2 / 3]}
      label={label}
    >
      {mbps === null ? (
        <MaterialIcon icon="network_check" />
      ) : (
        <SpeedReading mbps={mbps} />
      )}
    </RingGauge>
  );
}

function SpeedReading({ mbps }) {
  const [number, unit] = splitReading(formatSpeed(mbps));
  return (
    <>
      <strong>{number}</strong>
      <small>{unit}</small>
    </>
  );
}

function ResponseRing({ responseMs }) {
  const [number, unit] =
    responseMs === null
      ? ["–", "ms"]
      : splitReading(formatDuration(responseMs));
  return (
    <RingGauge
      className="cache-net-ring"
      share={responseMs === null ? null : responseShare(responseMs)}
      tone={
        responseMs === null
          ? "none"
          : toneOfRating(rateResponse(responseMs).id, "network")
      }
      thickness={9}
      label={
        responseMs === null
          ? "Response time not measured"
          : `Posda answers in ${formatDuration(responseMs)}`
      }
    >
      <strong>{number}</strong>
      <small>{unit}</small>
    </RingGauge>
  );
}

function Gauges({ network }) {
  const { mbps, responseMs, measuring } = network;
  return (
    <div className="cache-net-gauges">
      <div className="cache-net-gauge">
        <SpeedRing mbps={mbps} measuring={measuring} />
        <div>
          <h3>Download</h3>
          {mbps === null ? (
            <p>{measuring ? "Measuring…" : "Measured as exams download"}</p>
          ) : (
            <RatingChip {...chipOf(rateSpeed(mbps))} />
          )}
        </div>
      </div>
      <div className="cache-net-gauge">
        <ResponseRing responseMs={responseMs} />
        <div>
          <h3>Response time</h3>
          {responseMs === null ? (
            <p>Measured on every request</p>
          ) : (
            <RatingChip {...chipOf(rateResponse(responseMs))} />
          )}
        </div>
      </div>
    </div>
  );
}

const CHARTS = Object.freeze([
  {
    id: "speed",
    label: "Speed",
    value: (sample) => sample.mbps,
    format: formatSpeed,
    floor: 10,
    describe: "Download speed over the last two minutes",
  },
  {
    id: "response",
    label: "Response time",
    value: (sample) => sample.responseMs,
    format: formatDuration,
    floor: 200,
    describe: "Posda's response time over the last two minutes",
  },
]);

// The last two minutes of either measure, with a switch between them, which
// is kept in this browser.
function History({ history, now }) {
  const [chartId, setChartId] = useSavedChoice(
    "mirabelle.networkChart",
    CHARTS[0].id,
    isOneOf(CHARTS.map(({ id }) => id)),
  );
  const chart = CHARTS.find((each) => each.id === chartId);
  const points = history.map((sample) => ({
    at: sample.at,
    value: chart.value(sample),
  }));

  return (
    <section className="cache-net-history" aria-label="The last two minutes">
      <div className="cache-net-history-head">
        <h3>Last two minutes</h3>
        <div className="cache-net-switch" role="group" aria-label="Show">
          {CHARTS.map((each) => (
            <button
              key={each.id}
              type="button"
              aria-pressed={each.id === chartId}
              onClick={() => setChartId(each.id)}
            >
              {each.label}
            </button>
          ))}
        </div>
      </div>
      <HistoryLine
        points={points}
        format={chart.format}
        tone="network"
        now={now}
        floor={chart.floor}
        label={chart.describe}
        empty="Nothing downloaded in the last two minutes"
      />
    </section>
  );
}

function describeBrowser(browser) {
  if (!browser) return "This browser doesn't say";
  const parts = [
    browser.kind && browser.kind.toUpperCase(),
    `about ${formatSpeed(browser.mbps)}`,
    browser.roundTripMs !== null && `${browser.roundTripMs} ms round trip`,
    browser.saveData && "data saver on",
  ];
  return parts.filter(Boolean).join(" · ");
}

function Facts({ network }) {
  const { mbps, totalBytes, totalRequests, failedLastMinute } = network;
  const facts = [
    {
      icon: "deployed_code",
      name: "A review CT",
      detail: "300 slices, about 150 MB of files",
      value:
        mbps === null
          ? "–"
          : `about ${formatDuration(timeToDownload(TYPICAL_CT_BYTES, mbps))}`,
    },
    {
      icon: "download",
      name: "Downloaded",
      detail: `Since the page opened, in ${totalRequests.toLocaleString("en-US")} requests`,
      value: formatMemory(totalBytes),
    },
    {
      icon: failedLastMinute ? "error" : "task_alt",
      name: "Failed requests",
      detail: "In the last minute",
      value: failedLastMinute.toLocaleString("en-US"),
    },
    {
      icon: "router",
      name: "The browser's estimate",
      detail: describeBrowser(network.browser),
      value: null,
    },
  ];

  return (
    <ul className="cache-speed-facts">
      {facts.map((fact) => (
        <li key={fact.name}>
          <MaterialIcon icon={fact.icon} />
          <span className="cache-speed-fact-text">
            <span className="cache-speed-fact-name">{fact.name}</span>
            <span className="cache-speed-fact-detail">{fact.detail}</span>
          </span>
          {fact.value !== null && (
            <span className="cache-speed-fact-value">{fact.value}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function describeCheck(lastCheck, now) {
  if (!lastCheck) {
    return "Measured from the app's own downloads: nothing extra is sent.";
  }
  const ago = Math.round((now - lastCheck.at) / 1000);
  const when = ago < 5 ? "just now" : `${ago} s ago`;
  if (lastCheck.ms === null) return `Checked ${when}: Posda didn't answer.`;
  return `Checked ${when}: Posda answered in ${formatDuration(lastCheck.ms)}.`;
}

/**
 * @param {object} props
 * @param {number} props.now the time the panel last read its numbers
 */
export default function CacheNetwork({ now }) {
  const network = useNetwork();
  const notice = useConnectionNotice();
  const health = describeHealth(network, notice);

  return (
    <div className="cache-net">
      <section
        className="cache-net-health"
        data-rating={health.rating}
        aria-label="Connection health"
      >
        <span className="cache-net-health-icon">
          <MaterialIcon icon={health.icon} />
        </span>
        <span className="cache-net-health-text">
          <span className="cache-net-health-label">{health.label}</span>
          <span className="cache-net-health-note">{health.note}</span>
        </span>
      </section>
      <Gauges network={network} />
      <History history={network.history} now={now} />
      <Facts network={network} />
      <div className="cache-speed-measure-row">
        <p aria-live="polite">{describeCheck(network.lastCheck, now)}</p>
        <button
          type="button"
          className="cache-speed-measure"
          disabled={network.checking}
          title="Ask Posda for your account, the app's smallest request, and time the answer"
          onClick={() => checkNow(loadAccount)}
        >
          <MaterialIcon icon="network_check" />
          {network.checking ? "Checking…" : "Check now"}
        </button>
      </div>
    </div>
  );
}
