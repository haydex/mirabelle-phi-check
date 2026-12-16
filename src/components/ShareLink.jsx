import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

import MaterialIcon from "@/components/MaterialIcon";
import { inProduction, productionUrlOf } from "@/components/ProductionLink";
import { messages } from "@/lib/messages";
import { notify } from "@/lib/notify";
import { anchorOf, placePopover } from "@/lib/placePopover";

import "./ShareLink.css";

const COPIED_FOR_MS = 1800;
// Time for the pointer to cross the gap from the button to the card.
const CLOSE_DELAY_MS = 220;

/** Copies the address and says so. Gives back whether it worked. */
async function copyLink(address) {
  try {
    await navigator.clipboard.writeText(address);
    notify.success(messages.navigation.linkCopied);
    return true;
  } catch (error) {
    notify.error(error, messages.navigation.linkNotCopied);
    return false;
  }
}

/** Copies the link. Its icon turns into a tick for a moment. */
function CopyButton({ address }) {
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
        if (await copyLink(address)) setCopied(true);
      }}
    >
      <MaterialIcon icon={copied ? "check" : "content_copy"} />
    </button>
  );
}

/**
 * An icon button with a card that shows an address: the address opens in a new
 * tab, and a button at its end copies it. Pointing at the icon shows the card.
 * Pressing it does too, or with `opens`, goes straight to the address. The
 * card is an "auto" popover, so Escape or a press elsewhere closes it; so does
 * the pointer leaving both.
 */
function LinkCard({ label, icon, address, opens = false, triggerClass }) {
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

  const Trigger = opens ? "a" : "button";
  const triggerProps = opens
    ? { href: address, target: "_blank", rel: "noopener noreferrer" }
    : { type: "button", onClick: show };

  return (
    <div
      className="share-link"
      onPointerEnter={(event) => event.pointerType !== "touch" && show()}
      onPointerLeave={closeSoon}
    >
      <Trigger
        ref={buttonRef}
        {...triggerProps}
        className={triggerClass}
        // The card says it: no tooltip over it.
        data-tip=""
        aria-label={label}
        aria-expanded={open}
      >
        <MaterialIcon icon={icon} />
      </Trigger>
      <div
        ref={cardRef}
        className="share-link__card"
        popover="auto"
        role="group"
        aria-label={label}
        onToggle={(event) => setOpen(event.newState === "open")}
      >
        <span className="share-link__details">
          <span className="share-link__name">{label}</span>
          <a
            className="share-link__address page-link"
            href={address}
            target="_blank"
            rel="noopener noreferrer"
            // It reads as the address: no tooltip over it.
            data-tip=""
          >
            {address}
          </a>
        </span>
        <CopyButton address={address} />
      </div>
    </div>
  );
}

/** The title bar's share button: the address of the page on screen. */
export default function ShareLink() {
  // Read for its changes: the address shown is the window's own.
  useLocation();
  return (
    <LinkCard
      label={messages.navigation.shareLink}
      icon="share"
      address={window.location.href}
      // It looks like the gear in every style, so it shares the gear's class.
      triggerClass="settings-button"
    />
  );
}

/**
 * The button in Navigation's top right corner: the same exam in production
 * Mirabelle. Not shown in production itself, where it would only reopen the
 * page.
 */
export function ProductionLinkCard() {
  const { pathname, search } = useLocation();
  const url = productionUrlOf(pathname);
  if (!url || inProduction()) return null;
  return (
    <LinkCard
      label={messages.navigation.openInProduction}
      icon="open_in_new"
      // `search` carries the frame count (`?decimate=N`), which production
      // reads too.
      address={`${url}${search}`}
      opens
      triggerClass="share-link__button"
    />
  );
}
