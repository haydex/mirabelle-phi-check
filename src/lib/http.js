/**
 * Thin fetch wrapper that normalizes HTTP and network failures.
 *
 * Every API call in Mirabelle should go through `requestJSON` so that:
 *   - non-2xx responses become a thrown `ApiError` (instead of silently
 *     parsing an error body as if it were a success),
 *   - network failures become an `ApiError` with a friendly message,
 *   - callers get a consistent `error.userMessage` to show the user,
 *   - not being signed in, Posda being out of reach and the like show in the
 *     connection banner (connectionProblems.js), which clears once a request
 *     gets through again.
 */

import { messages } from "./messages";
import {
  problemFromResponse,
  problemWithoutResponse,
  reportConnectionWorks,
  reportProblemOf,
  watchForSlowRequest,
} from "./connectionProblems";
import { countRequest } from "./requestActivity";

export class ApiError extends Error {
  /**
   * @param {string} userMessage  Friendly message safe to show the user.
   * @param {object} [opts]
   * @param {number} [opts.status] HTTP status code, if any.
   * @param {string} [opts.url]    Request URL, for logging.
   * @param {string} [opts.detail] Raw server detail, for logging.
   * @param {Error}  [opts.cause]  Underlying error, if any.
   * @param {string | null} [opts.problem] The connection problem behind it
   *   (connectionProblems.js). Worked out from `status` when not given.
   * @param {boolean} [opts.savesChanges] The request was saving something, so
   *   its failure gets a toast even when the banner explains the cause.
   */
  constructor(
    userMessage,
    { status, url, detail, cause, problem, savesChanges = false } = {},
  ) {
    super(userMessage);
    this.name = "ApiError";
    this.userMessage = userMessage;
    this.status = status;
    this.url = url;
    this.detail = detail;
    this.problem =
      problem === undefined ? problemFromResponse(status) : problem;
    this.savesChanges = savesChanges;
    if (cause) this.cause = cause;
  }
}

/**
 * The server detail worth keeping from a failed response. Gateway errors
 * (nginx 502/503/504) come back as an HTML error page, which is noise in a
 * toast, so those keep just the status text ("Bad Gateway").
 */
function errorDetail(response, body) {
  const isHtmlPage = /^\s*<(!doctype|html)/i.test(body);
  return isHtmlPage ? response.statusText : body;
}

// Only a GET is sure to save nothing. A POST that only reads says so itself.
function savesChangesByDefault(options) {
  const method = (options?.method ?? "GET").toUpperCase();
  return method !== "GET" && method !== "HEAD";
}

// Sent on to a sign-in page, which came back where the JSON should be.
function isSignInPage(response) {
  const type = response.headers.get("content-type") ?? "";
  return response.redirected && type.includes("text/html");
}

/**
 * Fetch JSON from the API, throwing an `ApiError` on any failure.
 *
 * @param {string} url
 * @param {RequestInit} [options]
 * @param {object} [config]
 * @param {string} [config.errorMessage] Friendly message for non-2xx responses.
 * @param {boolean} [config.savesChanges] Whether the request saves anything.
 *   True for anything but a GET unless given; a POST that only reads (a filter
 *   sent as its body) passes false.
 * @param {boolean} [config.quiet] A background check, such as a status poll:
 *   left out of the progress line along the top of the window.
 * @returns {Promise<any>} Parsed JSON body.
 */
export async function requestJSON(
  url,
  options,
  { errorMessage, savesChanges, quiet = false } = {},
) {
  const request = {
    url,
    friendly: errorMessage || messages.errors.generic,
    savesChanges: savesChanges ?? savesChangesByDefault(options),
  };
  const requestEnded = watchForSlowRequest();
  const progressEnded = quiet ? () => {} : countRequest(url);
  try {
    const body = await fetchJSON(request, options);
    reportConnectionWorks();
    return body;
  } catch (error) {
    reportProblemOf(error);
    throw error;
  } finally {
    requestEnded();
    progressEnded();
  }
}

async function fetchJSON({ url, friendly, savesChanges }, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch (cause) {
    // fetch only rejects when no response came back: offline, Posda out of
    // reach, or a request cancelled on purpose.
    const cancelled = cause?.name === "AbortError";
    throw new ApiError(friendly, {
      url,
      cause,
      problem: cancelled ? null : problemWithoutResponse(),
      savesChanges,
    });
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new ApiError(friendly, {
      status: response.status,
      url,
      detail: errorDetail(response, body),
      problem: problemFromResponse(response.status, body),
      savesChanges,
    });
  }

  try {
    return await response.json();
  } catch (cause) {
    throw new ApiError(friendly, {
      status: response.status,
      url,
      detail: "Response was not valid JSON.",
      cause,
      problem: isSignInPage(response) ? "signedOut" : null,
      savesChanges,
    });
  }
}

export default requestJSON;
