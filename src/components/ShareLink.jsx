import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { messages } from "@/lib/messages";
import { notify } from "@/lib/notify";
import { anchorOf, placePopover } from "@/lib/placePopover";

import "./ShareLink.css";

const COPIED_FOR_MS = 1800;
// Time for the pointer to cross the gap from the button to the card.
const CLOSE_DELAY_MS = 220;

/** Copies this page's address and says so. Gives back whether it worked. */
async function copyPageLink() {
  try {
    await navigator.clipboard.writeText(window.location.href);
    notify.success(messages.navigation.linkCopied);
    return true;
  } catch (error) {
    notify.error(error, messages.navigation.linkNotCopied);
    return false;
  }
}

/** Copies the link. Its icon turns into a tick for a moment. */
function CopyButton() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), COPIED_FOR_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <button
      type="button"
      className="share-link__copy"
      data-tip={messages.navigation.copyLink}
      aria-label={messages.navigation.copyLink}
      onClick={async () => {
        if (await copyPageLink()) setCopied(true);
      }}
    >
      <MaterialIcon icon={copied ? "check" : "content_copy"} />
    </button>
  );
}

/**
 * The share button in Navigation's top right corner. Pointing at it, or
 * pressing it, shows the address of the exam on screen with a button at its
 * end that copies it. The card is an "auto" popover, so Escape or a press
 * elsewhere closes it; so does the pointer leaving both.
 */
export default function ShareLink() {
  // Read for its changes: the address shown is the window's own.
  useLocation();
  const buttonRef = useRef(null);
  const cardRef = useRef(null);
  const closeTimerRef = useRef(0);
  const [open, setOpen] = useState(false);
  useEffect(() => () => clearTimeout(closeTimerRef.current), []);

  const show = () => {
    clearTimeout(closeTimerRef.current);
    const card = cardRef.current;
    if (card.matches(":popover-open")) return;
    card.showPopover();
    placePopover(card, anchorOf(buttonRef.current));
  };
  const closeSoon = (event) => {
    // A finger leaves as it lifts: a press elsewhere closes it there.
    if (event.pointerType === "touch") return;
    clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      // Reached by keyboard, it stays until Escape.
      if (cardRef.current?.querySelector(":focus-visible")) return;
      cardRef.current?.hidePopover();
    }, CLOSE_DELAY_MS);
  };

  return (
    <div
      className="share-link"
      onPointerEnter={(event) => event.pointerType !== "touch" && show()}
      onPointerLeave={closeSoon}
    >
      <button
        ref={buttonRef}
        type="button"
        className="share-link__button"
        // The card says it: no tooltip over it.
        data-tip=""
        aria-label={messages.navigation.shareLink}
        aria-expanded={open}
        onClick={show}
      >
        <MaterialIcon icon="share" />
      </button>
      <div
        ref={cardRef}
        className="share-link__card"
        popover="auto"
        role="group"
        aria-label={messages.navigation.shareLink}
        onToggle={(event) => setOpen(event.newState === "open")}
      >
        <span className="share-link__details">
          <span className="share-link__name">
            {messages.navigation.shareLink}
          </span>
          <span className="share-link__address page-link">
            {window.location.href}
          </span>
        </span>
        <CopyButton />
      </div>
    </div>
  );
}
