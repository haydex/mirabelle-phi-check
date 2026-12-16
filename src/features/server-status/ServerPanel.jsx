/**
 * The server status panel, under its title bar button: the card's rings
 * (ServerPeek.jsx), with the details of Posda and of the Masker both open
 * under them. Pointing at either lights its ring.
 */
import React, { useState } from "react";

import { messages } from "@/lib/messages";

import { MaskerDetails, PosdaDetails } from "./ServerDetails";
import ServerWay from "./ServerWay";
import { checkServer } from "./serverStatus";
import useNow from "./useNow";

const copy = messages.serverStatus;

function PanelHead({ checking }) {
  return (
    <div className="notifications-panel__head">
      <h2 className="notifications-panel__title">{copy.title}</h2>
      <button
        type="button"
        className="notifications-panel__clear"
        disabled={checking}
        onClick={checkServer}
      >
        {checking ? copy.checking : copy.checkNow}
      </button>
    </div>
  );
}

function describeCheck(posda) {
  if (!posda) return copy.notChecked;
  const time = new Date(posda.at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  return copy.checkedAt(time);
}

/**
 * @param {object} props
 * @param {string} props.id
 * @param {{ current: HTMLElement | null }} props.panelRef
 * @param {React.CSSProperties} props.placement
 * @param {import("./serverStatus").ServerStatus} props.status
 * @param {import("./describeStatus").Description} props.posda
 * @param {import("./describeStatus").Description & { isCurrent: boolean }}
 *   props.masker
 */
export default function ServerPanel({
  id,
  panelRef,
  placement,
  status,
  posda,
  masker,
}) {
  const now = useNow();
  const [pointedId, setPointedId] = useState(null);
  const [partId, setPartId] = useState(null);

  return (
    <section
      id={id}
      ref={panelRef}
      className="notifications-panel server-status-panel server-view"
      style={placement}
      role="dialog"
      aria-label={copy.title}
    >
      <PanelHead checking={status.checking} />
      {/* Only a change of state is read out, not every check's numbers. */}
      <p className="sr-only" aria-live="polite">
        {copy.buttonLabel(posda.state, masker.state)}
      </p>
      <div
        className="server-status-body"
        onPointerLeave={() => setPointedId(null)}
      >
        <ServerWay
          status={status}
          posda={posda}
          masker={masker}
          activeId={pointedId}
          onPoint={setPointedId}
          partId={partId}
          onPart={setPartId}
        />
        <div onPointerEnter={() => setPointedId("posda")}>
          <PosdaDetails posda={posda} checks={status.checks} now={now} />
        </div>
        <div onPointerEnter={() => setPointedId("masker")}>
          <MaskerDetails
            masker={masker}
            reading={status.masker}
            partId={partId}
            onPart={setPartId}
            explains
          />
        </div>
      </div>
      <p className="server-status-foot">{describeCheck(status.posda)}</p>
    </section>
  );
}
