/**
 * The order an MPEG-2 video's pictures are shown in, worked out from the
 * order they are stored in, and where decoding has to start to give each.
 *
 * A picture is one of three kinds. A whole picture (I) is compressed by
 * itself. A forward picture (P) leans on the whole or forward picture stored
 * before it. A between picture (B) leans on the two stored before it and is
 * shown between them, so before the one stored just before it. That is the
 * only reordering MPEG-2 has.
 */

const SEQUENCE_START = 0xb3;
const GROUP_START = 0xb8;
const PICTURE_START = 0x00;
const WHOLE = 1;
const FORWARD = 2;
const BETWEEN = 3;

/** The place of a stored piece that is never shown. */
export const NOT_SHOWN = -1;

const isPicture = (kind) =>
  kind === WHOLE || kind === FORWARD || kind === BETWEEN;

/**
 * What a compressed picture's headers say of it.
 *
 * @param {Uint8Array} data One compressed picture, with the headers that go
 *   before it.
 * @returns {{ kind: number, startsSequence: boolean,
 *   startsClosedGroup: boolean }} `kind` is 1 for a whole picture, 2 for a
 *   forward one, 3 for a between one, and 0 where no picture is found.
 *   `startsSequence` says a sequence header comes with it, which a decoder
 *   needs before anything else. `startsClosedGroup` says a group of pictures
 *   starts with it whose pictures lean on none before it.
 */
export function pictureFactsOf(data) {
  let startsSequence = false;
  let startsClosedGroup = false;
  const last = data.length - 8;
  for (let at = 0; at <= last; at += 1) {
    if (data[at] !== 0 || data[at + 1] !== 0 || data[at + 2] !== 1) continue;
    const code = data[at + 3];
    if (code === SEQUENCE_START) startsSequence = true;
    // After a group's start code come 25 bits of time, then the bit that
    // says it is closed.
    if (code === GROUP_START) startsClosedGroup = (data[at + 7] & 0x40) !== 0;
    // After a picture's start code come ten bits that count pictures, then
    // three that say its kind.
    if (code === PICTURE_START) {
      const kind = (data[at + 5] >> 3) & 7;
      return { kind, startsSequence, startsClosedGroup };
    }
  }
  return { kind: 0, startsSequence, startsClosedGroup };
}

/**
 * Each stored piece's place in the order shown. Some are never shown, as a
 * decoder never gives them: a piece that holds no picture, a picture before
 * the first whole one, and a between picture with nothing before the first
 * whole one to lean on (where a video starts in the middle of one), unless
 * its group says it leans on nothing earlier.
 *
 * @param {Array<{ kind: number, startsClosedGroup: boolean }>} pictures In
 *   the order stored.
 * @returns {Int32Array} For each, its place in the order shown, or NOT_SHOWN.
 */
export function shownPlaces(pictures) {
  const shownAt = new Int32Array(pictures.length).fill(NOT_SHOWN);
  // The whole or forward picture stored last: shown once the next one of
  // those comes, after the between pictures stored in the meantime.
  let held = -1;
  let next = 0;
  let wholeOrForwardSoFar = 0;
  let isInClosedGroup = false;
  pictures.forEach(({ kind, startsClosedGroup }, stored) => {
    const isBeforeFirstWhole = wholeOrForwardSoFar === 0 && kind !== WHOLE;
    if (!isPicture(kind) || isBeforeFirstWhole) return;
    if (kind === BETWEEN) {
      if (wholeOrForwardSoFar < 2 && !isInClosedGroup) return;
      shownAt[stored] = next;
      next += 1;
      return;
    }
    if (kind === WHOLE) isInClosedGroup = startsClosedGroup;
    if (held >= 0) {
      shownAt[held] = next;
      next += 1;
    }
    held = stored;
    wholeOrForwardSoFar += 1;
  });
  if (held >= 0) shownAt[held] = next;
  return shownAt;
}

/**
 * Where decoding has to start to give each picture: at the last whole
 * picture that comes with a sequence header, at or before everything the
 * picture leans on. A between picture leans on the two whole or forward
 * pictures before it, so it may need the start before the nearest one.
 *
 * @param {Array<{ kind: number, startsSequence: boolean }>} pictures In the
 *   order stored.
 * @returns {Int32Array} For each stored picture, the stored place to start
 *   decoding at.
 */
export function startingPlaces(pictures) {
  const startFor = new Int32Array(pictures.length);
  let start = 0;
  // The start in force at the last whole or forward picture, and at the one
  // before it.
  let startAtLast = 0;
  let startAtOneBefore = 0;
  pictures.forEach(({ kind, startsSequence }, stored) => {
    if (kind === BETWEEN) {
      startFor[stored] = startAtOneBefore;
      return;
    }
    if (kind === WHOLE && startsSequence) start = stored;
    startFor[stored] = start;
    if (!isPicture(kind)) return;
    startAtOneBefore = startAtLast;
    startAtLast = start;
  });
  return startFor;
}
