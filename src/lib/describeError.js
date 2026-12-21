/**
 * A short description of a thrown value that is safe to log.
 *
 * Console text gets pasted into tickets, and an error can carry PHI: a damaged
 * file's parsed DICOM dataset (every header value, and the pixels), a server's
 * reply, a file's URL, or a message quoting any of these. So this gives only
 * the value's type, its HTTP status or numeric code if it has one, and its
 * stack's frames, which are code locations. Never its message, detail, body,
 * cause, dataset, URL or image id: for what a request sent and got back, use
 * the Network tab in DevTools.
 *
 *   describeError(apiError)              // "ApiError HTTP 500\n    at …"
 *   describeError(new TypeError("…"))    // "TypeError\n    at …"
 *   describeError({ exception, dataSet }) // "Object"
 *   describeError("a message")           // "string"
 */

// A status or code above this is more likely an id or a value than a code.
const MAX_CODE = 999;

// A stack frame: Chrome's "    at load (url:1:2)", or Firefox and Safari's
// "load@url:1:2". Both end in a line and column, which a message line won't.
const FRAME_LINE = /^\s+at\s.*:\d+:\d+\)?$|^[^\s@]*@.*:\d+:\d+$/;

// The name an error class gives itself: "ApiError", or a DOMException's
// "AbortError". Anything else that's set as an error's name could be data.
const ERROR_NAME = /^[A-Z][A-Za-z]{0,60}Error$/;

/**
 * @param {unknown} value anything thrown, or a promise's rejection reason
 * @returns {string}
 */
export function describeError(value) {
  if (value === null) return "null";
  if (typeof value !== "object" && typeof value !== "function") {
    return typeof value;
  }
  try {
    const summary = [typeName(value), ...codesOf(value)].join(" ");
    return [summary, ...stackFrames(value)].join("\n");
  } catch {
    // Only a value whose properties throw when read (a revoked Proxy, say).
    return `unreadable ${typeof value}`;
  }
}

// An error's own name first: minifying renames classes, but an ApiError still
// calls itself that. Else the constructor's name, read from the prototype rather
// than the value: a server's JSON can have a "constructor" of its own.
export function typeName(value) {
  if (value instanceof Error && ERROR_NAME.test(value.name)) return value.name;
  const name = Object.getPrototypeOf(value)?.constructor?.name;
  return typeof name === "string" && name ? name : "Object";
}

// "HTTP 404" for a status (an ApiError's, an XMLHttpRequest's), and "code 20"
// for a numeric code (a DOMException's, which is 0 for the newer kinds).
function codesOf(value) {
  const { status, code } = value;
  const codes = [];
  if (isSmallNumber(status)) codes.push(`HTTP ${status}`);
  if (isSmallNumber(code) && code > 0) codes.push(`code ${code}`);
  return codes;
}

function isSmallNumber(number) {
  return Number.isInteger(number) && number >= 0 && number <= MAX_CODE;
}

// Chrome's stack starts with the error's name and message, and a message can
// run over several lines, so this cuts the message out and then keeps only the
// lines that are frames. Only an Error's: a server's JSON reply can have a
// "stack" of its own.
function stackFrames(value) {
  if (!(value instanceof Error)) return [];
  const { stack, message } = value;
  if (typeof stack !== "string") return [];
  const messageAt =
    typeof message === "string" && message ? stack.indexOf(message) : -1;
  const afterMessage =
    messageAt === -1 ? stack : stack.slice(messageAt + message.length);
  return afterMessage.split("\n").filter((line) => FRAME_LINE.test(line));
}

export default describeError;
