/**
 * The card under the title bar's server status button while the pointer rests
 * on it, or the keyboard's focus is on it: the way to Posda and the Masker
 * (ServerWay.jsx) and the details of the ring pointed at. Pressing it opens
 * the panel, which shows the same with both details. "Check now" checks
 * without leaving the card.
 *
 * It looks like the Memory button's card (CachePeek.jsx) and shares its
 * classes (CachePanel.css), so a safe screenshot hides this one as well.
 */
import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { formatWhen } from "@/components/CacheSpeed";
import MaterialIcon from "@/components/MaterialIcon";
import { placeByButton } from "@/hooks/useHoverCard";
import { messages } from "@/lib/messages";

import { MaskerDetails, PosdaDetails } from "./ServerDetails";
import ServerWay from "./ServerWay";
import { TROUBLE_TONES } from "./measures";
import { checkServer } from "./serverStatus";
import useNow from "./useNow";

const copy = messages.serverStatus;

function CheckNow({ check, checking, now }) {
  const onClick = (event) => {
    // A press anywhere else on the card opens the panel.
    event.stopPropagation();
    checkServer();
  };
  return (
    <div className="server-peek-foot">
      <span>
        {check ? copy.card.checked(formatWhen(check.at, now)) : copy.notChecked}
      </span>
      {/* Out of the Tab order, as the card is not in it: the panel has the
          same button. The focus stays where it is, or the card would go. */}
      <button
        type="button"
        tabIndex={-1}
        disabled={checking}
        data-checking={checking ? "" : undefined}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
      >
        <MaterialIcon icon="refresh" />
        {checking ? copy.checking : copy.checkNow}
      </button>
    </div>
  );
}

// The Masker's details show first only when it is the one in trouble.
function firstToShow(posda, masker) {
  const isPosdaFine = !TROUBLE_TONES[posda.tone];
  return isPosdaFine && TROUBLE_TONES[masker.tone] ? "masker" : "posda";
}

/**
 * @param {object} props
 * @param {string} props.id the card's element id, which describes the button
 * @param {{ current: HTMLElement | null }} props.buttonRef
 * @param {import("./serverStatus").ServerStatus} props.status
 * @param {import("./describeStatus").Description} props.posda
 * @param {import("./describeStatus").Description & { isCurrent: boolean }}
 *   props.masker
 * @param {() => void} props.onOpen opens the panel
 * @param {object} props.hoverHandlers keep the card up while the pointer is
 *   on it (useHoverCard)
 */
export default function ServerPeek({
  id,
  buttonRef,
  status,
  posda,
  masker,
  onOpen,
  hoverHandlers,
}) {
  const cardRef = useRef(null);
  const now = useNow();
  const [pointedId, setPointedId] = useState(null);
  const [partId, setPartId] = useState(null);
  const activeId = pointedId ?? firstToShow(posda, masker);

  // Its words can change its height, so it is placed after every drawing.
  useLayoutEffect(() => {
    if (cardRef.current && buttonRef.current) {
      placeByButton(cardRef.current, buttonRef.current);
    }
  });

  return createPortal(
    <div
      className="cache-peek server-peek server-view"
      id={id}
      role="tooltip"
      ref={cardRef}
      {...hoverHandlers}
    >
      <ServerWay
        status={status}
        posda={posda}
        masker={masker}
        activeId={activeId}
        onPoint={setPointedId}
        partId={partId}
        onPart={setPartId}
        onOpen={onOpen}
      />
      {activeId === "posda" ? (
        <PosdaDetails
          posda={posda}
          checks={status.checks}
          now={now}
          onOpen={onOpen}
        />
      ) : (
        <MaskerDetails
          masker={masker}
          reading={status.masker}
          partId={partId}
          onPart={setPartId}
          onOpen={onOpen}
        />
      )}
      <CheckNow check={status.posda} checking={status.checking} now={now} />
    </div>,
    document.body,
  );
}
