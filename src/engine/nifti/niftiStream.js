/**
 * Downloads a NIfTI file as a stream and hands its bytes on unzipped, in
 * order, however the network chunks them. The download can be paused and
 * carried on later from where it stopped.
 *
 * A gzipped file is told by its first two bytes, not its name, so a server
 * that unzips on the way works too. Unzipping is the browser's own
 * (DecompressionStream), which keeps its place across a pause.
 */

export const PAUSED = Symbol("paused");

/** The file couldn't be downloaded. Carries the reply's status only. */
export class NiftiDownloadError extends Error {
  constructor(status) {
    super(`Couldn't download the NIfTI file (HTTP ${status}).`);
    this.name = "NiftiDownloadError";
    this.status = status;
  }
}

const isGzip = (bytes) => bytes[0] === 0x1f && bytes[1] === 0x8b;

// The whole file's size: from Content-Range on a partial reply, else
// Content-Length.
function totalBytesOf(response, offset) {
  const length = Number(response.headers.get("Content-Length")) || undefined;
  if (response.status !== 206) return length;
  const size = Number(response.headers.get("Content-Range")?.split("/")[1]);
  return size || (length && offset + length);
}

/**
 * @param {string} url
 * @param {object} sink
 * @param {(bytes: Uint8Array) => void} sink.push Unzipped bytes, in order.
 * @param {(counts: { loaded: number, total?: number }) => void}
 *   [sink.onProgress] Downloaded bytes so far, and the file's size if known.
 * @returns {object} `read()`, `pause()`.
 */
export function createNiftiStream(url, { push, onProgress }) {
  let bytesRead = 0;
  let totalBytes;
  // A server that compresses replies on the fly ranges over the compressed
  // bytes, not the ones read here, so it is asked for the whole file again.
  let isRangeable = true;
  let controller = null;
  let isPausing = false;
  // Set at the first bytes: the unzipper's two ends, or null for a plain
  // file. Undefined until then.
  let unzipper;
  let unzipped = null;
  let unzipFailure = null;

  // Passes unzipped bytes on as they come out, until the unzipper is closed
  // or finds the file damaged.
  async function passOnUnzipped(readable) {
    const reader = readable.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        push(value);
      }
    } catch (error) {
      unzipFailure = error;
    }
  }

  async function take(bytes) {
    if (unzipper === undefined) {
      if (isGzip(bytes)) {
        const stream = new DecompressionStream("gzip");
        unzipper = stream.writable.getWriter();
        unzipped = passOnUnzipped(stream.readable);
      } else {
        unzipper = null;
      }
    }
    if (!unzipper) {
      push(bytes);
      return;
    }
    // A damaged file fails the write as well as the read: the read's
    // failure is the one kept.
    await unzipper.write(bytes).catch(() => {});
  }

  // No more bytes are coming. Returns why the unzipped stream stopped short
  // of its end, or null.
  async function end() {
    if (!unzipper) return null;
    await unzipper.close().catch(() => {});
    await unzipped;
    return unzipFailure ? "the compressed file is damaged or cut short" : null;
  }

  async function fetchRest(signal) {
    const headers = {};
    if (bytesRead > 0 && isRangeable) headers.Range = `bytes=${bytesRead}-`;
    const response = await fetch(url, { signal, headers });
    // The whole file was read before the pause.
    if (response.status === 416) return null;
    if (!response.ok) throw new NiftiDownloadError(response.status);
    const encoding = response.headers.get("Content-Encoding");
    isRangeable = !encoding || encoding === "identity";
    totalBytes = totalBytesOf(response, bytesRead) ?? totalBytes;
    return response;
  }

  async function readBody(response, shouldStop) {
    const reader = response.body.getReader();
    // Anything but a partial reply starts from the top of the file again.
    let toSkip = response.status === 206 ? 0 : bytesRead;
    while (!shouldStop() && !unzipFailure) {
      const { done, value } = await reader.read();
      if (done) return end();
      const skipped = Math.min(toSkip, value.length);
      toSkip -= skipped;
      if (skipped === value.length) continue;
      const bytes = value.subarray(skipped);
      bytesRead += bytes.length;
      await take(bytes);
      onProgress?.({ loaded: bytesRead, total: totalBytes });
    }
    return unzipFailure ? end() : null;
  }

  return {
    /**
     * Reads on from where the last read stopped.
     *
     * @param {() => boolean} [shouldStop] Asked between chunks: true ends
     *   the read early (the file's taker has had enough, or has failed).
     * @returns {Promise<string | null | symbol>} PAUSED when pause() stopped
     *   it. Otherwise why the file stopped unzipping before its end, or null
     *   if it unzipped whole.
     * @throws {NiftiDownloadError} and network errors.
     */
    async read(shouldStop = () => false) {
      isPausing = false;
      controller = new AbortController();
      try {
        const response = await fetchRest(controller.signal);
        return response ? await readBody(response, shouldStop) : await end();
      } catch (error) {
        if (isPausing) return PAUSED;
        throw error;
      } finally {
        // Stops the download after a pause or an error. Nothing to stop once
        // it has been read.
        controller.abort();
      }
    },

    pause() {
      isPausing = true;
      controller?.abort();
    },
  };
}
