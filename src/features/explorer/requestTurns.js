/**
 * Lets the Explorer's own requests through a few at a time.
 *
 * A screenful of cards wants dozens of answers at once, and Posda can list
 * over a thousand reviews. Sent together they would queue inside the
 * browser, where a long wait counts as a slow connection
 * (lib/connectionProblems) and holds up the pictures. Here each waits its
 * turn before it is sent: what the curator just opened first ("urgent"),
 * then cards in the order they came into view ("normal"), then background
 * reading ("background").
 */
const REQUESTS_AT_ONCE = 3;

const waiting = { urgent: [], normal: [], background: [] };
let sent = 0;

function nextWaiting() {
  return (
    waiting.urgent.shift() ??
    waiting.normal.shift() ??
    waiting.background.shift() ??
    null
  );
}

function sendWaiting() {
  while (sent < REQUESTS_AT_ONCE) {
    const next = nextWaiting();
    if (!next) return;
    sent += 1;
    Promise.resolve()
      .then(next.send)
      .then(next.resolve, next.reject)
      .finally(() => {
        sent -= 1;
        sendWaiting();
      });
  }
}

/**
 * Send a request when its turn comes.
 *
 * @template T
 * @param {() => Promise<T>} send makes the request
 * @param {"urgent" | "normal" | "background"} [priority]
 * @returns {Promise<T>} what `send()` resolves to, or its rejection
 */
export function inTurn(send, priority = "normal") {
  return new Promise((resolve, reject) => {
    waiting[priority].push({ send, resolve, reject });
    sendWaiting();
  });
}
