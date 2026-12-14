/**
 * The sign-in screen: Posda's username and password, asked for inside
 * Mirabelle, so nobody has to leave for Posda's own page and then come back
 * and reload.
 *
 * It comes up by itself when a request first finds the curator signed out
 * (lib/connectionProblems). "Not now" puts it away to look at what is on
 * screen, and the banner's Sign in button brings it back.
 */
import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import DialogResizeGrip from "@/components/DialogResizeGrip";
import MaterialIcon from "@/components/MaterialIcon";
import MirabelleLogo from "@/components/MirabelleLogo";
import useMovableDialog from "@/hooks/useMovableDialog";
import {
  closeSignIn,
  hasAnyRequestWorked,
  ON_DEV_SERVER,
  POSDA_SIGN_IN_URL,
} from "@/lib/connectionProblems";
import { describeError } from "@/lib/describeError";
import { backdropClickCloses } from "@/lib/dialogMemory";
import { messages } from "@/lib/messages";
import { useNotifyWhenShown } from "@/lib/notificationLog";
import { notify } from "@/lib/notify";
import {
  loadAccount,
  signInErrorMessage,
  signInToPosda,
} from "@/lib/posdaSession";

import "./SignInDialog.css";

const copy = messages.signIn;

/**
 * @param {object} props
 * @param {import("@/lib/connectionProblems").ConnectionNotice} props.notice
 */
export default function SignInDialog({ notice }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  useShownAsModal(dialogRef);
  const { dragProps, gripProps } = useMovableDialog(dialogRef, "signIn");
  const pressedOutside = useRef(false);

  // A press and a release both outside the window: a drag or a text selection
  // that ends out there must not close it.
  function notePressOutside(event) {
    pressedOutside.current = isOutside(event, dialogRef.current);
  }

  function closeOnBackdropClick(event) {
    if (
      backdropClickCloses() &&
      pressedOutside.current &&
      isOutside(event, dialogRef.current)
    ) {
      closeSignIn();
    }
  }

  // In <body>, so no page layout (Focus mode hides the banner's row) can
  // hide it.
  return createPortal(
    <dialog
      ref={dialogRef}
      className="sign-in"
      aria-labelledby={titleId}
      onCancel={putAwayOnEscape}
      onMouseDown={notePressOutside}
      onClick={closeOnBackdropClick}
      // Typing here must not work the page's own shortcuts.
      onKeyDown={keepFromPage}
      onKeyUp={keepFromPage}
    >
      {/* No header bar here: it moves by its logo. */}
      <div className="sign-in__logo" {...dragProps}>
        <MirabelleLogo />
      </div>
      <h2 id={titleId} className="sign-in__title">
        {copy.title}
      </h2>
      <p className="sign-in__subtitle">{copy.subtitle}</p>
      <SignInForm notice={notice} />
      <SignInFooter />
      {/* Last, so the keyboard starts in the username field. */}
      <button
        type="button"
        className="sign-in__close"
        aria-label={copy.close}
        title={copy.close}
        onClick={closeSignIn}
      >
        <MaterialIcon icon="close" />
      </button>
      <DialogResizeGrip {...gripProps} />
    </dialog>,
    document.body,
  );
}

// A modal <dialog> keeps the keyboard inside itself and makes the page behind
// it inert, which a styled <div> would have to imitate.
function useShownAsModal(dialogRef) {
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, [dialogRef]);
}

// Escape asks the browser to close the dialog; closing is the store's to do.
function putAwayOnEscape(event) {
  event.preventDefault();
  closeSignIn();
}

// The window has padding, so the dialog itself is the target inside it too;
// only the pointer's place tells the backdrop apart.
function isOutside(event, dialog) {
  if (event.target !== dialog) return false;
  const box = dialog.getBoundingClientRect();
  return (
    event.clientX < box.left ||
    event.clientX > box.right ||
    event.clientY < box.top ||
    event.clientY > box.bottom
  );
}

function keepFromPage(event) {
  event.stopPropagation();
}

function SignInForm({ notice }) {
  const { pending, error, submit } = useSignIn(notice);
  const errorId = useId();
  const described = error ? errorId : undefined;

  return (
    <form className="sign-in__form" noValidate onSubmit={submit}>
      {notice.status === 403 && (
        <p className="sign-in__note">
          {messages.connection.signedOut.forbidden}
        </p>
      )}
      <UsernameField invalid={error !== null} describedBy={described} />
      <PasswordField invalid={error !== null} describedBy={described} />
      {error && (
        <p id={errorId} className="sign-in__error" role="alert">
          <MaterialIcon icon="error" />
          {error}
        </p>
      )}
      <button type="submit" className="sign-in__submit" disabled={pending}>
        {pending && <span className="sign-in__spinner" aria-hidden="true" />}
        {pending ? copy.submitting : copy.submit}
      </button>
    </form>
  );
}

/**
 * The form's state: whether Posda is being asked, and what went wrong last.
 *
 * The fields are read when the form is sent, not kept in state, so a password
 * manager's filled-in values count even where the browser fires no event for
 * them.
 */
function useSignIn(notice) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  useNotifyWhenShown(error);

  const submit = async (event) => {
    event.preventDefault();
    if (pending) return;
    const { username, password } = readFields(event.currentTarget);
    if (!username || !password) {
      setError(copy.missing);
      return;
    }
    // Read before signing in: that request getting through counts as one.
    const before = {
      nothingHadLoaded: !hasAnyRequestWorked(),
      changeFailed: notice.changeFailed,
    };
    setPending(true);
    setError(null);
    try {
      await signInToPosda(username, password);
    } catch (failure) {
      console.error("[SignIn]", describeError(failure));
      setError(signInErrorMessage(failure));
      setPending(false);
      return;
    }
    carryOnSignedIn(before);
  };

  return { pending, error, submit };
}

function readFields(form) {
  const fields = new FormData(form);
  return {
    username: String(fields.get("username") ?? "").trim(),
    password: String(fields.get("password") ?? ""),
  };
}

// With nothing loaded yet, the page starts over now that it can load, and this
// screen stays up until it does. With an exam already on screen the page
// stays as it is, so work that isn't saved yet is kept.
function carryOnSignedIn({ nothingHadLoaded, changeFailed }) {
  if (nothingHadLoaded) {
    window.location.reload();
    return;
  }
  closeSignIn();
  // The title bar's account pill shows who it is now.
  loadAccount();
  notify.success(changeFailed ? copy.doneRedoChange : copy.doneMayReload);
}

function UsernameField({ invalid, describedBy }) {
  const id = useId();
  return (
    <div className="sign-in__field">
      <label htmlFor={id}>{copy.username}</label>
      <div className="sign-in__input">
        <MaterialIcon icon="person" />
        <input
          id={id}
          name="username"
          type="text"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
      </div>
    </div>
  );
}

function PasswordField({ invalid, describedBy }) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="sign-in__field">
      <label htmlFor={id}>{copy.password}</label>
      <div className="sign-in__input">
        <MaterialIcon icon="lock" />
        <input
          id={id}
          name="password"
          type={shown ? "text" : "password"}
          autoComplete="current-password"
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
        <button
          type="button"
          className="sign-in__reveal"
          aria-pressed={shown}
          aria-label={shown ? copy.hidePassword : copy.showPassword}
          title={shown ? copy.hidePassword : copy.showPassword}
          onClick={() => setShown((wasShown) => !wasShown)}
        >
          <MaterialIcon icon={shown ? "visibility_off" : "visibility"} />
        </button>
      </div>
    </div>
  );
}

function SignInFooter() {
  return (
    <footer className="sign-in__footer">
      <p>{copy.help}</p>
      <a href={POSDA_SIGN_IN_URL} target="_blank" rel="noreferrer">
        {copy.posdaPage}
        <MaterialIcon icon="open_in_new" />
      </a>
      {ON_DEV_SERVER && <p className="sign-in__dev">{copy.devServer}</p>}
    </footer>
  );
}
