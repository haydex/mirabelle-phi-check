/**
 * The curator's sign-in to Posda, worked from inside Mirabelle: signing in,
 * who is signed in, and signing out.
 *
 * Posda's API trades a username and password for a token, and then takes that
 * token from the `logintoken` cookie on every request. It is the cookie
 * Posda's own sign-in page sets, written here the same way, so once it is
 * stored every request Mirabelle makes is signed in: nothing has to be
 * reloaded for it to take effect. Signing out forgets the cookie.
 *
 * The password goes to Posda once and is kept nowhere.
 */

import { useSyncExternalStore } from "react";

import requestJSON, { ApiError } from "./http";
import { problemOf } from "./connectionProblems";
import { describeError } from "./describeError";
import { messages } from "./messages";

const TOKEN_URL = "/papi/auth/token";
export const ACCOUNT_URL = "/papi/auth/users/me";

// Where Mirabelle is served: the router's basename (index.js).
const HOME_URL = "/mira/";

// How Posda answers a username or password it doesn't know.
const WRONG_DETAILS_STATUS = 400;

// As long as Posda's own page keeps it. Posda itself ends a sign-in that has
// gone an hour without a request.
const COOKIE_MAX_AGE_S = 365 * 24 * 60 * 60;

// ---------------------------------------------------------------------------
// Signing in.

/**
 * Sign in, so that the requests after this one are let through.
 *
 * @param {string} username
 * @param {string} password
 * @returns {Promise<void>}
 * @throws {ApiError} the details were wrong, or Posda couldn't be asked
 */
export async function signInToPosda(username, password) {
  const token = await requestToken(username, password);
  storeToken(token);
}

/**
 * What to tell the curator when signing in failed.
 *
 * @param {unknown} error what signInToPosda threw
 * @returns {string}
 */
export function signInErrorMessage(error) {
  if (error?.status === WRONG_DETAILS_STATUS) return messages.signIn.wrong;
  return messages.signIn.problems[problemOf(error)] ?? messages.signIn.failed;
}

async function requestToken(username, password) {
  // Posda's token endpoint takes a form, not JSON.
  const form = new URLSearchParams({
    grant_type: "password",
    username,
    password,
  });
  const reply = await requestJSON(
    TOKEN_URL,
    { method: "POST", body: form },
    // Nothing of the curator's is saved by signing in.
    { errorMessage: messages.signIn.failed, savesChanges: false },
  );
  return tokenIn(reply);
}

function tokenIn(reply) {
  const token = reply?.access_token;
  if (typeof token !== "string" || token === "") {
    throw new ApiError(messages.signIn.failed, {
      url: TOKEN_URL,
      detail: "Posda's reply had no token in it.",
    });
  }
  return token;
}

// Marked Secure wherever the page itself came over HTTPS, so the token is
// never sent in the clear from there.
function storeToken(token) {
  const secure = window.location.protocol === "https:" ? ";Secure" : "";
  document.cookie =
    `logintoken=${encodeURIComponent(token)};path=/` +
    `;max-age=${COOKIE_MAX_AGE_S};SameSite=Strict${secure}`;
}

// ---------------------------------------------------------------------------
// Signing out.

/**
 * Sign out in this browser, and leave for the home page with a fresh load, so
 * nothing of the exam on screen stays behind, shown or in memory.
 *
 * Posda's API has no way to end a sign-in, so the token is only forgotten
 * here. Posda drops it once it has gone an hour unused.
 */
export function signOutOfPosda() {
  forgetToken();
  window.location.assign(HOME_URL);
}

// The same path the cookie was stored under, or the browser keeps it.
function forgetToken() {
  document.cookie = "logintoken=;path=/;max-age=0;SameSite=Strict";
}

// ---------------------------------------------------------------------------
// Who is signed in.

/**
 * @typedef {object} Account
 * @property {string} username
 * @property {string | null} fullName
 */

// undefined: not known, because Posda hasn't answered or couldn't be asked.
// null: Posda says nobody is signed in.
/** @type {Account | null | undefined} */
let account;
const listeners = new Set();

function setAccount(next) {
  account = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Ask Posda who is signed in. Nobody being signed in also shows, like any
 * request Posda turns down, as the banner and the sign-in screen.
 *
 * @returns {Promise<void>}
 */
export async function loadAccount() {
  try {
    const user = await requestJSON(ACCOUNT_URL);
    setAccount({ username: user.username, fullName: user.full_name ?? null });
  } catch (error) {
    console.error("[Account]", describeError(error));
    setAccount(problemOf(error) === "signedOut" ? null : undefined);
  }
}

/** @returns {Account | null | undefined} */
export function useAccount() {
  return useSyncExternalStore(subscribe, () => account);
}
