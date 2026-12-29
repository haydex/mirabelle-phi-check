/**
 * The title-bar search's results: five groups built from what is on the page
 * now. Each result says what it shows and what picking it does (`run`).
 *
 * Exams and Exam details come from the page (searchStore). Their words are
 * exam data and may hold PHI; HeaderSearch.css keeps them out of a safe
 * screenshot, and nothing here leaves the browser.
 */
import { examIdOf } from "@/components/IecExplorerContext";
import { ASSISTANT_TOPICS } from "@/features/curator-assistant/assistantKnowledge";
import { openAssistantTopic } from "@/features/curator-assistant/assistantEvents";
import { openShortcutSheet } from "@/features/shortcuts/ShortcutLayer";
import {
  canRunShortcut,
  isShortcutAvailable,
  runShortcut,
} from "@/features/shortcuts/shortcutRegistry";
import { SHORTCUTS, shortcutKeys } from "@/features/shortcuts/shortcuts";
import { peekRowInfo } from "@/lib/iecExplorerData";
import { PANEL_ICONS, PANEL_TITLES } from "@/lib/panelLayout";

import {
  flashElement,
  hasPanel,
  revealDetail,
  revealPanel,
} from "./revealOnPage";
import { getSearchSource } from "./searchStore";

const GROUP_LIMIT = 8;

// The search's own keys aren't offered as results.
const OWN_SHORTCUTS = new Set(["search.open", "search.slash"]);

/** Header controls, found by their trigger; offered only when on the page. */
const HEADER_SETTINGS = [
  {
    id: "appearance",
    label: "Appearance",
    icon: "palette",
    words: "theme dark light colour color text size scale background",
    trigger: ".appearance-trigger",
  },
  {
    id: "memory",
    label: "Memory",
    icon: "memory",
    words: "cache limit ram exam files kept ready free",
    trigger: '#cache-status [data-measure="memory"]',
  },
  {
    id: "graphics",
    label: "Graphics",
    icon: "speed",
    words: "gpu card speed performance 3d frame rate fps renderer",
    trigger: '#cache-status [data-measure="graphics"]',
  },
  {
    id: "network",
    label: "Network",
    icon: "network_check",
    words:
      "internet connection download speed bandwidth latency vpn health posda",
    trigger: '#cache-status [data-measure="network"]',
  },
  {
    id: "viewports",
    label: "Viewports",
    icon: "grid_view",
    words: "layout panes axial sagittal coronal 3d slice planes boxes",
    trigger: ".viewport-layout-trigger",
  },
  {
    id: "safe-shot",
    label: "Safe screenshot",
    icon: "photo_camera",
    words: "capture picture phi blur hide everything",
    trigger: ".safe-shot-trigger",
  },
  {
    // Found here even where a layout hides the pill itself (Simple, Full
    // screen), so signing out is always within reach.
    id: "account",
    label: "Account",
    icon: "account_circle",
    words: "sign out log out logout user posda",
    trigger: ".account-trigger",
  },
];

/** The words of a query, lower case. */
export function queryWords(query) {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * How well a result matches: -1 when a word is missing, else higher for a
 * label that starts with, or has a word starting with, what was typed.
 */
function rank(result, words) {
  if (!words.every((word) => result.haystack.includes(word))) return -1;
  const label = result.label.toLowerCase();
  const spaced = ` ${label}`;
  let score = 0;
  if (label === words.join(" ")) score += 100;
  if (label.startsWith(words[0])) score += 40;
  words.forEach((word) => {
    if (spaced.includes(` ${word}`)) score += 10;
    if (label.includes(word)) score += 5;
  });
  return score;
}

function best(results, words) {
  return results
    .map((result) => ({ result, score: rank(result, words) }))
    .filter(({ score }) => score >= 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, GROUP_LIMIT)
    .map(({ result }) => result);
}

function withHaystack(result, extra = "") {
  return {
    ...result,
    haystack: `${result.label} ${result.meta ?? ""} ${extra}`.toLowerCase(),
  };
}

function examResults() {
  const exams = getSearchSource("exams");
  if (!exams?.items) return [];
  const idLabel = exams.idLabel ?? (exams.kind === "nifti" ? "File" : "IEC");
  const current = exams.currentId == null ? null : String(exams.currentId);
  return exams.items.map((item) => {
    const id = examIdOf(item);
    const info = peekRowInfo(exams.kind, id);
    const status = info?.status ? String(info.status) : "";
    const meta = [id === current ? "Open now" : "", status, info?.secondary]
      .filter(Boolean)
      .join(" · ");
    return withHaystack({
      key: `exam:${id}`,
      icon: id === current ? "radio_button_checked" : "image",
      label: `${idLabel} ${id}`,
      meta,
      examText: true,
      run: () => exams.onSelect?.(id),
    });
  });
}

function pointAt(id) {
  const button = document.querySelector(`[data-shortcut="${id}"]`);
  if (!button) return;
  button.scrollIntoView({ block: "nearest" });
  button.focus({ preventScroll: true });
  flashElement(button);
}

/**
 * Every shortcut that applies here. Picking one runs it as its key would,
 * except the ones bound by the review pages (decisions, mask actions): those
 * are never run from a list, only pointed at, as the shortcut sheet does.
 */
function actionResults() {
  return Object.entries(SHORTCUTS)
    .filter(([id]) => !OWN_SHORTCUTS.has(id) && isShortcutAvailable(id))
    .map(([id, shortcut]) =>
      withHaystack({
        key: `action:${id}`,
        icon: shortcut.external ? "ads_click" : "bolt",
        label: shortcut.label,
        meta: shortcut.group,
        keys: shortcutKeys(id).slice(0, 2),
        run: () =>
          !shortcut.external && canRunShortcut(id)
            ? runShortcut(id)
            : pointAt(id),
      }),
    );
}

function settingResults(dispatch) {
  const settings = HEADER_SETTINGS.filter(({ trigger }) =>
    document.querySelector(trigger),
  ).map(({ id, label, icon, words, trigger }) =>
    withHaystack(
      {
        key: `setting:${id}`,
        icon,
        label,
        meta: "Setting",
        run: () => document.querySelector(trigger)?.click(),
      },
      words,
    ),
  );
  const sheet = withHaystack(
    {
      key: "setting:shortcuts",
      icon: "keyboard",
      label: "Keyboard shortcuts",
      meta: "Setting",
      run: openShortcutSheet,
    },
    "keys hotkeys",
  );
  const panels = Object.keys(PANEL_TITLES)
    .filter(hasPanel)
    .map((id) =>
      withHaystack(
        {
          key: `panel:${id}`,
          icon: PANEL_ICONS[id],
          label: `${PANEL_TITLES[id]} panel`,
          meta: "Panel",
          run: () => {
            const frame = revealPanel(id, dispatch);
            if (frame) flashElement(frame);
          },
        },
        // The IEC Explorer is in the Navigation card.
        id === "navigation"
          ? "show open side explorer thumbnails"
          : "show open side",
      ),
    );
  return [...settings, sheet, ...panels];
}

function helpResults() {
  return ASSISTANT_TOPICS.map((topic) =>
    withHaystack(
      {
        key: `help:${topic.id}`,
        icon: "help",
        label: topic.label,
        meta: "Help",
        run: () => openAssistantTopic(topic.id),
      },
      topic.keywords.join(" "),
    ),
  );
}

function detailText(value) {
  if (value == null || value === "") return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function detailResults(dispatch) {
  const entries = getSearchSource("details") ?? [];
  return entries
    .map(([key, value]) => [key, detailText(value)])
    .filter(([, text]) => text)
    .map(([key, text]) =>
      withHaystack({
        key: `detail:${key}`,
        icon: "info",
        label: key,
        meta: text,
        examText: true,
        run: () => revealDetail(key, dispatch),
      }),
    );
}

/** The groups that have results for `query`, in the order they show. */
export function searchGroups(query, { dispatch }) {
  const words = queryWords(query);
  if (words.length === 0) return [];
  return [
    { id: "exams", title: "Exams in this review", results: examResults() },
    { id: "actions", title: "Tools and actions", results: actionResults() },
    {
      id: "settings",
      title: "Settings and panels",
      results: settingResults(dispatch),
    },
    { id: "help", title: "Help", results: helpResults() },
    { id: "details", title: "Exam details", results: detailResults(dispatch) },
  ]
    .map((group) => ({ ...group, results: best(group.results, words) }))
    .filter((group) => group.results.length > 0);
}
