/**
 * The size the native 3D pane draws a moving view at (volumePane.js): the
 * share of the canvas's pixels along each side.
 *
 * A frame costs a graphics card as many rays as it has pixels, and a slow
 * card can need several screen frames for one of the pane's. While the view
 * turns or is dragged that is all the curator gets: a view that jerks, and a
 * page that jerks with it, since all else on it waits for the same card. So
 * such a view is drawn with fewer pixels while it moves and stretched over
 * the canvas: a softer picture, and several times as many of them. It is
 * never under half its size along a side, and a view at rest is always drawn
 * in full, as is every frame on a card that keeps up.
 *
 * What it goes by is how the page's own screen frames come while the view
 * moves: at the screen's rate, the card keeps up and nothing changes. The
 * graphics card's clock (volumeRenderer's drawTimed) is not used. It reads
 * several times too long often enough to pass a quick card for a slow one
 * (a frame of 1.4 ms timed at over 15 ms a quarter of the time, up to four
 * times in a row, in Chrome on a Mac), and some browsers have none.
 *
 * Screen frames that come slowly are not proof that the pane's pixels are
 * why: the page may be busy, or something else may hold the graphics card.
 * So at full size it is put to the test. The view goes to half size, where
 * a frame is a quarter of the work, and then back to full. Only if the
 * frames came sooner at half size, and slowly again on going back, were the
 * pixels why, and the view stays at half size. Otherwise it stays in full,
 * and the test is not made again for a while, longer each time.
 *
 * Below full size the pixels are known to be why, and the size follows the
 * frames without a test: one size smaller when they come slowly, and the
 * next larger one tried when they come on time, since there is no other way
 * to learn how much the card can do, or that the view has become easier. A
 * larger size that slows the frames is given up, and larger ones then wait,
 * longer each time, so that a view at the edge of two sizes is not for ever
 * changing between them.
 *
 * The size is kept here and not by the pane, which lasts only as long as its
 * exam is on screen: the next exam's view starts moving at the size the last
 * one ended on, instead of finding it out again over its first frames.
 */

// The sizes a moving view is drawn at, the largest first. A half is the
// least: the user's limit (2026-12-28).
const SIDE_SHARES = Object.freeze([1, 0.85, 0.7, 0.6, 0.5]);
const SMALLEST_SHARE = SIDE_SHARES[SIDE_SHARES.length - 1];
// A screen frame that comes later than this after the one before is late:
// they are 16.7 ms apart at 60 a second, and 20 ms at 50.
const LATE_GAP_MS = 22;
// Frames come on time while no more than this share of them are late, or
// while they are no further apart on average than this: 54 a second. Either
// will do: a screen at 50 a second passes the first, and one whose frames
// come unevenly, as in a virtual computer, the second.
const LATE_SHARE_ON_TIME = 0.2;
const ON_TIME_GAP_MS = 18.5;
// Frames are slow when more than that share are late and they are also
// further apart on average than this: under 42 a second. Both, since one
// long gap raises the average, and uneven frames have late ones, without
// the card being slow. Well short of on time, so that a page which drops a
// frame in every few by itself is not taken for a slow card.
const SLOW_GAP_MS = 24;
// Frames this far apart on average are nearly all late, and one size
// smaller would not be enough.
const MOSTLY_LATE_GAP_MS = 30;
// A size is judged by the latest screen frames that span this long, and by
// no fewer than this many.
const JUDGED_OVER_MS = 400;
const FEWEST_GAPS = 4;
// Frames that are nearly all late are acted on after that long. With fewer
// late they must have been so for this long: a few dropped frames that
// happen to come close together are the page having been busy.
const LASTING_OVER_MS = 1000;
// A size on trial that is too much shows it sooner than that, and on fewer
// frames: they are slow from the first.
const TRIAL_JUDGED_OVER_MS = 150;
const FEWEST_TRIAL_GAPS = 2;
// The gaps kept: a second of them on a screen at 60 frames a second, and
// all that a quicker screen is judged by.
const GAPS_KEPT = 64;
// A gap longer than this is the page having been away, not a slow frame.
const LONGEST_GAP_MS = 1000;
// The first frames shown after the size changes were made at the size
// before, and say nothing of the new one.
const FRAMES_IN_FLIGHT = 2;
// In the test, frames come sooner at half size when they are no more than
// this share of as far apart as at full size. With a quarter of the work
// they are when the pixels are why, and as far apart as in full when not.
const SOONER_GAP_SHARE = 0.7;
// At this share it is plain at once, without waiting for the trial's end.
const FAR_SOONER_GAP_SHARE = 0.5;
// When the pixels weren't why, the test is not made again for this long,
// doubling each time up to the longest. Not long: frames that are slow for
// another reason now may be slow for this one a moment later.
const TEST_WAIT_MS = 5000;
const LONGEST_TEST_WAIT_MS = 30_000;
// A larger size is tried after this long, and after twice as long each time
// the view had to be made smaller, up to the longest. A larger size that is
// kept halves the wait again.
const GROW_WAIT_MS = 3000;
const LONGEST_GROW_WAIT_MS = 30_000;
// A size on trial is kept only after this long of frames on time.
const TRIAL_MS = 1000;
// For this long after the view was last under full size, the pixels are
// still taken to be why its frames are slow.
const KNOWN_FOR_MS = 60_000;
// The screen's frames are watched for this long after the last moving frame.
const WATCHED_AFTER_MS = 1000;

const nextLarger = (share) =>
  SIDE_SHARES[Math.max(0, SIDE_SHARES.indexOf(share) - 1)];
const nextSmaller = (share) =>
  SIDE_SHARES[Math.min(SIDE_SHARES.length - 1, SIDE_SHARES.indexOf(share) + 1)];

const sumOf = (gaps) => gaps.reduce((sum, gapMs) => sum + gapMs, 0);
const isMostlyLate = (pace) => pace.isSlow && pace.meanMs > MOSTLY_LATE_GAP_MS;

// How frames that came these gaps apart did: how far apart on average,
// whether they were on time, and whether they were slow. Frames that are
// neither are left as they are.
function paceOfGaps(judged) {
  const late = judged.filter((gapMs) => gapMs > LATE_GAP_MS).length;
  const meanMs = sumOf(judged) / judged.length;
  // One late frame alone is always few: a stall, not a slow card.
  const hasFewLate = late <= Math.max(1, judged.length * LATE_SHARE_ON_TIME);
  return {
    meanMs,
    isOnTime: hasFewLate || meanMs <= ON_TIME_GAP_MS,
    isSlow: !hasFewLate && meanMs > SLOW_GAP_MS,
  };
}

// How many of the latest gaps span `overMs`. 0 while there are too few of
// them to judge by.
function countSpanning(gaps, overMs) {
  let spannedMs = 0;
  let count = 0;
  while (count < gaps.length && (spannedMs < overMs || count < FEWEST_GAPS)) {
    count += 1;
    spannedMs += gaps[gaps.length - count];
  }
  const isEnough =
    count >= FEWEST_GAPS && (spannedMs >= overMs || count === GAPS_KEPT);
  return isEnough ? count : 0;
}

// The pace of the latest frames, over `overMs`. Null while there are too
// few to tell.
function latestPace(gaps, overMs = JUDGED_OVER_MS) {
  const count = countSpanning(gaps, overMs);
  return count ? paceOfGaps(gaps.slice(-count)) : null;
}

// The pace of all the frames kept, which are those since the size changed.
// Null until they span `overMs` and are no fewer than `fewest`.
function paceSoFar(gaps, overMs, fewest) {
  const isEnough =
    gaps.length >= fewest &&
    (sumOf(gaps) >= overMs || gaps.length === GAPS_KEPT);
  return isEnough ? paceOfGaps(gaps) : null;
}

/**
 * A size for moving views, and the rule that changes it. The pane uses the
 * shared one below. Another can be made to try the rule away from a pane.
 */
export function createMovingSize() {
  let share = 1;
  // The gaps between the screen's frames since the size last changed.
  let gaps = [];
  let inFlight = 0;
  // What is on trial, if anything is: its `kind`, and `at`, when it began.
  // The test's two steps have `gapMs`, how far apart the frames came in the
  // step before. A larger size has `from`, the size it is tried from.
  let trial = null;
  let testWaitMs = TEST_WAIT_MS;
  let growWaitMs = GROW_WAIT_MS;
  let mayTestAt = 0;
  let mayGrowAt = 0;
  let knownUntil = 0;

  // A size is judged by its own frames, so the gaps start again with it.
  function change(to) {
    share = to;
    gaps = [];
    inFlight = FRAMES_IN_FLIGHT;
  }

  // Larger sizes wait, twice as long each time the view had to get smaller.
  function holdLargerSizes(now) {
    mayGrowAt = now + growWaitMs;
    growWaitMs = Math.min(growWaitMs * 2, LONGEST_GROW_WAIT_MS);
  }

  // Full size, and slow frames. Half size, to see whether they come sooner
  // with it.
  function testHalfSize(pace, now) {
    if (now < mayTestAt) return;
    // The latest few say best how slow it has got: frames from before the
    // view grew heavy would make it look less than it is.
    const latest = latestPace(gaps, TRIAL_JUDGED_OVER_MS);
    const gapMs = Math.max(pace.meanMs, latest?.meanMs ?? 0);
    trial = { kind: "half", gapMs, at: now };
    change(SMALLEST_SHARE);
  }

  // The pixels weren't why: full size stays, untested for a while.
  function keepFullSize(now) {
    if (share !== 1) change(1);
    mayTestAt = now + testWaitMs;
    testWaitMs = Math.min(testWaitMs * 2, LONGEST_TEST_WAIT_MS);
    trial = null;
  }

  // The pixels were why: half size, with larger ones tried from there.
  function keepHalfSize(now) {
    if (share !== SMALLEST_SHARE) change(SMALLEST_SHARE);
    testWaitMs = TEST_WAIT_MS;
    growWaitMs = GROW_WAIT_MS;
    mayGrowAt = now + growWaitMs;
    trial = null;
  }

  // Half size on trial. If the frames come no sooner than they did, the
  // pixels weren't why. If they do, full size is tried once more.
  function judgeHalfSize(now) {
    const pace = latestPace(gaps);
    if (!pace) return;
    if (pace.meanMs > trial.gapMs * SOONER_GAP_SHARE) {
      keepFullSize(now);
      return;
    }
    trial = { kind: "full again", gapMs: pace.meanMs, at: now };
    change(1);
  }

  // Back at full size. As much later again as half size was sooner, and
  // the pixels are why: plain from the first few frames when they are far
  // later, and judged at the trial's end otherwise, since a card can take
  // a moment to fall behind. If they are not later, the frames were slow by
  // something else's doing, which had passed by the time of the half size.
  function judgeFullSizeAgain(now) {
    const first = paceSoFar(gaps, TRIAL_JUDGED_OVER_MS, FEWEST_TRIAL_GAPS);
    if (first && trial.gapMs <= first.meanMs * FAR_SOONER_GAP_SHARE) {
      keepHalfSize(now);
      return;
    }
    if (now - trial.at < TRIAL_MS) return;
    const pace = latestPace(gaps);
    if (!pace) return;
    if (trial.gapMs <= pace.meanMs * SOONER_GAP_SHARE) keepHalfSize(now);
    else keepFullSize(now);
  }

  // Late frames where the pixels are known to be why: one size smaller, or
  // half at once when one size would not be enough.
  function makeSmaller(late, now) {
    if (share <= SMALLEST_SHARE) return;
    change(isMostlyLate(late) ? SMALLEST_SHARE : nextSmaller(share));
    holdLargerSizes(now);
  }

  function tryLarger(now) {
    if (share >= 1 || now < mayGrowAt) return;
    trial = { kind: "larger", from: share, at: now };
    change(nextLarger(share));
  }

  function giveUpLarger(now) {
    change(trial.from);
    holdLargerSizes(now);
    trial = null;
  }

  // The larger size on trial, judged by all its frames so far: given up as
  // soon as they are slow, and at the trial's end unless they came on time.
  // Kept otherwise, and the next larger one may be tried at once: a view
  // that has become easy gets its pixels back quickly.
  function judgeLarger(now) {
    const first = paceSoFar(gaps, TRIAL_JUDGED_OVER_MS, FEWEST_TRIAL_GAPS);
    if (first?.isSlow) {
      giveUpLarger(now);
      return;
    }
    if (now - trial.at < TRIAL_MS) return;
    const pace = paceSoFar(gaps, JUDGED_OVER_MS, FEWEST_GAPS);
    if (!pace) return;
    if (!pace.isOnTime) {
      giveUpLarger(now);
      return;
    }
    growWaitMs = Math.max(GROW_WAIT_MS, growWaitMs / 2);
    mayGrowAt = now;
    trial = null;
  }

  // The pace of frames that are late, once that is plain enough to act
  // on: at once when nearly all are late, and when they have been late for
  // a while otherwise. Null until then.
  function latePaceToActOn(pace) {
    if (isMostlyLate(pace)) return pace;
    const lasting = latestPace(gaps, LASTING_OVER_MS);
    return lasting && !lasting.isOnTime ? lasting : null;
  }

  // With nothing on trial: a larger size when the frames come on time.
  // When they are late, a smaller one where the pixels are known to be
  // why, and the test at full size if they are late enough to be slow.
  function judgeSteady(now) {
    const pace = latestPace(gaps);
    if (!pace) return;
    if (pace.isOnTime) {
      tryLarger(now);
      return;
    }
    const late = latePaceToActOn(pace);
    if (!late) return;
    if (now < knownUntil) makeSmaller(late, now);
    else if (late.isSlow) testHalfSize(late, now);
  }

  function judgeTrial(now) {
    if (trial.kind === "larger") judgeLarger(now);
    else if (trial.kind === "half") judgeHalfSize(now);
    else judgeFullSizeAgain(now);
  }

  return {
    /** The share of each side a moving view is drawn at now: 0.5 to 1. */
    share: () => share,

    /**
     * Note how far apart two of the screen's frames came, with a moving
     * frame of the pane drawn between them.
     *
     * @param {number} gapMs
     * @param {number} now When the later one came, in milliseconds.
     */
    noteScreenGap(gapMs, now) {
      if (!(gapMs > 0) || gapMs > LONGEST_GAP_MS) return;
      if (inFlight > 0) {
        inFlight -= 1;
        return;
      }
      gaps.push(gapMs);
      if (gaps.length > GAPS_KEPT) gaps.shift();
      if (trial) judgeTrial(now);
      else {
        if (share < 1) knownUntil = now + KNOWN_FOR_MS;
        judgeSteady(now);
      }
    },
  };
}

/** The size the viewer's 3D pane draws its moving view at. */
export const movingSize = createMovingSize();

// Watching the screen's frames, while the pane draws moving ones.
let watching = 0;
let lastFrameAt = 0;
let lastMovedAt = 0;
let hasMovedSince = false;

function watchFrame(now) {
  watching = 0;
  if (lastFrameAt && hasMovedSince) {
    movingSize.noteScreenGap(now - lastFrameAt, now);
  }
  hasMovedSince = false;
  lastFrameAt = now;
  if (now - lastMovedAt < WATCHED_AFTER_MS) {
    watching = requestAnimationFrame(watchFrame);
  } else {
    lastFrameAt = 0;
  }
}

/**
 * The pane has drawn a moving frame at the size share() gave. The screen's
 * frames are watched from here until the view has been still for a while,
 * and the size goes by how they come.
 *
 * @param {boolean} isSettled Whether the frame took in nothing new. One that
 *   did (a slice of an exam still loading) says nothing of what a frame
 *   takes, so the gap after it doesn't count.
 */
export function noteMovingFrame(isSettled) {
  lastMovedAt = performance.now();
  if (isSettled) hasMovedSince = true;
  if (!watching) watching = requestAnimationFrame(watchFrame);
}
