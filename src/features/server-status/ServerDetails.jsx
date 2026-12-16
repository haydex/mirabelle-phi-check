/**
 * What there is to say of Posda and of the Masker, under their rings: one of
 * the two on the card, where a press opens the panel (`onOpen`), and both in
 * the panel.
 */
import React from "react";

import { formatDuration } from "@/components/CacheSpeed";
import MaterialIcon from "@/components/MaterialIcon";
import { messages } from "@/lib/messages";

import CheckStrip from "./CheckStrip";
import { formatAge } from "./describeStatus";
import { TROUBLE_TONES } from "./measures";

const copy = messages.serverStatus;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function Details({ icon, name, qualifier, tone, notes, onOpen, children }) {
  return (
    <section
      className="cache-peek-details"
      data-tone={tone}
      aria-label={name}
      onClick={onOpen}
    >
      <div className="cache-peek-details-head">
        <MaterialIcon icon={icon} />
        <span className="cache-peek-name">
          {name}
          {qualifier && <small> {qualifier}</small>}
        </span>
        {onOpen && (
          <span className="cache-peek-open">
            {copy.card.details}
            <MaterialIcon icon="chevron_right" />
          </span>
        )}
      </div>
      {children}
      <div className="cache-peek-notes">
        {notes.filter(Boolean).map((note) => (
          <p key={note}>{note}</p>
        ))}
      </div>
    </section>
  );
}

/** How Posda is answering, with the strip of its last checks. */
export function PosdaDetails({ posda, checks, now, onOpen }) {
  const answers = checks.filter(({ ok }) => ok).map(({ ms }) => ms);
  const usual =
    answers.length > 1 &&
    copy.card.usualAnswer(formatDuration(median(answers)));
  return (
    <Details
      icon="database"
      name={copy.posda.name}
      qualifier={copy.card.posdaPart}
      tone={TROUBLE_TONES[posda.tone] ?? "posda"}
      notes={[posda.note || posda.state, usual]}
      onOpen={onOpen}
    >
      <CheckStrip checks={checks} now={now} />
    </Details>
  );
}

/**
 * How far the Masker is with the review. `explains`: also say what that is
 * judged by, where there is room for it.
 */
export function MaskerDetails({
  masker,
  reading,
  partId,
  onPart,
  onOpen,
  explains = false,
}) {
  const { counts, longestWait, basis } = copy.masker;
  const wait = masker.isCurrent ? reading.waitMs : null;
  return (
    <Details
      icon="ink_eraser"
      name={copy.masker.name}
      qualifier={masker.isCurrent && copy.card.reviewPart(reading.reviewId)}
      tone={TROUBLE_TONES[masker.tone] ?? "masker"}
      notes={[
        masker.note || masker.state,
        wait !== null && longestWait(formatAge(wait)),
        explains && masker.isCurrent && basis,
      ]}
      onOpen={onOpen}
    >
      {masker.isCurrent && (
        <div className="server-tiles">
          {Object.entries(counts).map(([id, label]) => (
            <span
              key={id}
              className="server-tile"
              data-part={id}
              data-on={id === partId ? "" : undefined}
              data-none={reading[id] === 0 ? "" : undefined}
              onPointerEnter={() => onPart(id)}
              onPointerLeave={() => onPart(null)}
            >
              <strong>{reading[id].toLocaleString("en-US")}</strong>
              <small>{label}</small>
            </span>
          ))}
        </div>
      )}
    </Details>
  );
}
