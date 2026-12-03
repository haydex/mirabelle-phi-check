/**
 * The title bar's account pill: who is signed in to Posda, with Sign out
 * under it. Signed out, it is the way back to the sign-in screen. Until Posda
 * has said who it is, it is a plain label.
 *
 * Every form keeps the id and the icon-then-word shape the bar's fitting,
 * Full screen and Safe Screenshot rules are written for.
 */
import React, { useEffect, useId, useRef, useState } from "react";

import MaterialIcon from "@/components/MaterialIcon";
import {
  ON_DEV_SERVER,
  openSignIn,
  useConnectionNotice,
} from "@/lib/connectionProblems";
import { messages } from "@/lib/messages";
import { loadAccount, signOutOfPosda, useAccount } from "@/lib/posdaSession";

import "./AccountMenu.css";

const copy = messages.account;

export default function AccountMenu() {
  const account = useAccount();
  const { problem } = useConnectionNotice();
  useEffect(() => {
    loadAccount();
  }, []);

  // A sign-in that has run out since Posda was asked counts as signed out.
  if (account === null || problem === "signedOut") return <SignInPill />;
  if (account === undefined) return <UnknownPill />;
  return <SignedInPill account={account} />;
}

function UnknownPill() {
  return (
    <div id="username" aria-label={copy.unknownLabel}>
      <MaterialIcon icon="account_circle" />
      <span>{copy.unknown}</span>
    </div>
  );
}

function SignInPill() {
  return (
    <button
      type="button"
      id="username"
      className="account-pill"
      onClick={openSignIn}
    >
      <MaterialIcon icon="login" />
      <span>{copy.signIn}</span>
    </button>
  );
}

function SignedInPill({ account }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const panelRef = useRef(null);
  const panelId = useId();
  useDismiss({ open, setOpen, buttonRef, panelRef });

  return (
    <>
      <button
        type="button"
        id="username"
        className="account-pill account-trigger"
        ref={buttonRef}
        title={copy.title}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
      >
        <MaterialIcon icon="account_circle" />
        <span>{account.username}</span>
        {/* Marks it as a menu, like the Memory button. */}
        <MaterialIcon
          icon={open ? "expand_less" : "expand_more"}
          className="account-chevron"
        />
      </button>
      {open && (
        <AccountPanel id={panelId} panelRef={panelRef} account={account} />
      )}
    </>
  );
}

// Closes on a press outside the pill and the panel, and on Escape, which also
// hands the focus back to the pill (as the Memory panel does).
function useDismiss({ open, setOpen, buttonRef, panelRef }) {
  useEffect(() => {
    if (!open) return undefined;
    const isInside = (target) =>
      buttonRef.current?.contains(target) || panelRef.current?.contains(target);
    const onPointerDown = (event) => {
      if (!isInside(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, setOpen, buttonRef, panelRef]);
}

function AccountPanel({ id, panelRef, account }) {
  return (
    <section
      id={id}
      ref={panelRef}
      className="account-panel"
      role="dialog"
      aria-label={copy.title}
    >
      <p className="account-panel__label">{copy.signedInAs}</p>
      <p className="account-panel__name">
        {account.fullName ?? account.username}
      </p>
      {account.fullName && (
        <p className="account-panel__username">{account.username}</p>
      )}
      <button
        type="button"
        className="account-panel__sign-out"
        onClick={signOutOfPosda}
      >
        <MaterialIcon icon="logout" />
        {copy.signOut}
      </button>
      <p className="account-panel__note">
        {ON_DEV_SERVER ? copy.devServer : copy.signOutNote}
      </p>
    </section>
  );
}
