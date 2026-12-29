/**
 * The size the native 3D pane draws a moving view at (volumePane.js): the
 * share of the canvas's pixels along each side.
 *
 * A frame costs a graphics card as many rays as it has pixels, and a slow
 * card can need several screen frames for one of the pane's. While the view
 * turns or is dragged that is all the curator gets: a view that jerks, and a
 * page that jerks with it, since all else on it waits for the same card. So
 * such a view is drawn with fewer pixels while it moves and stretched over
 * the canvas: a softer picture, and several times as many of them. How small
 * it may get is asked for (setLeast): never under half its size along a
 * side, or never under a third, where a frame is a ninth of the work. A view
 * at rest is always drawn in full, as is every frame on a card that keeps up.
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
 * frames without a test: one size smaller when they come slowly, down to
 * the least asked for, and the next larger one tried when they come on time,
 * since there is no other way to learn how much the card can do, or that the
 * view has become easier. A larger size that slows the frames is given up,
 * and larger ones then wait, longer each time, so that a view at the edge of
 * two sizes is not for ever changing between them.
 *
 * The size is kept here and not by the pane, which lasts only as long as its
 * exam is on screen: the next exam's view starts moving at the size the last
 * one ended on, instead of finding it out again over its first frames. One
 * is kept for each kind of 3D picture (movingSizeOf): the viewer's pane and
 * the Explorer's preview differ in size, and what one of them needs says
 * nothing of the other.
 *
 * All of the above ends at the largest size the card can just keep up with,
 * which is a card working flat out for as long as the view turns: a hot
 * laptop, a loud fan, and nothing left for the rest of the page. Where a
 * light view is asked for (setLight), the size leaves the card room instead,
 * in two ways:
 *
 * - The pane times a few of its moving frames a second, by waiting for the
 *   card to finish one (noteFrameCost), and a frame is to take no more than
 *   half the time between two of the screen's frames. A view that takes more
 *   gets smaller without having to be late first, which is the only way a
 *   quick card is ever relieved, and a larger size is not tried while it
 *   would take more. A view that turns is heavier from some sides than from
 *   others, so the size that took too much is not gone back to for a while
 *   either: the size settles on what the heaviest side allows, instead of
 *   following the turn up and down. A frame takes longer when something else
 *   holds the card, so the lowest of the latest times is what counts. These
 *   times only ever make a view smaller or keep it from growing: late frames
 *   are acted on as above whatever a frame is timed at.
 * - A size that proved too much by its late frames is remembered for a
 *   while, and the view rests two sizes under it, at about half the work of
 *   the largest size that would keep up. That goes by the screen's frames
 *   alone, and holds where the times say too little.
 *
 * An earlier way is gone: with frames late at full size, but by too little
 * for the test above to tell why, the view was tried two sizes down to see
 * whether the late ones went. A page that drops one frame in ten by itself
 * passed for a slow card that way in 166 of 200 made-up runs, and its view
 * was kept small for over a third of the time. Timing a frame tells the two
 * apart without guessing.
 */

// The sizes a moving view is drawn at, the largest first.
const SIDE_SHARES = Object.freeze([1, 0.85, 0.7, 0.6, 0.5, 0.4, 1 / 3]);
// The size the test is made at, and the least a view gets unless less is
// asked for: the user's first limit (2026-12-28).
const HALF = 0.5;
// The least there is. The user's limit for the setting's Fastest, chosen
// later that day when a half was still too slow for their zoomed view.
const THIRD = SIDE_SHARES[SIDE_SHARES.length - 1];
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
// A light view's frame is to take the graphics card no more than this share
// of the time between two of the screen's frames.
const LIGHT_BUDGET_SHARE = 0.5;
// It is made smaller once a frame takes this much more than that. Between
// the two it stays: a view at the edge of two sizes is not changed for ever.
const OVER_BUDGET = 1.15;
// What a frame takes is known from this many timed at one size, and is the
// lowest of the latest few, none older than this: a second and a half of
// them where four are timed a second, and all three where a heavy view's are
// timed a second apart. Beside a virtual computer that held the card, four
// in a row came out half as long again as they were.
const FEWEST_COSTS = 3;
const COSTS_KEPT = 6;
const COST_KNOWN_FOR_MS = 3000;
// A size that proved too much for the card is taken to be so for this long:
// as long as a larger size ever waits to be tried again.
const TOO_MUCH_FOR_MS = LONGEST_GROW_WAIT_MS;

const nextLarger = (share) =>
  SIDE_SHARES[Math.max(0, SIDE_SHARES.indexOf(share) - 1)];
const nextSmaller = (share) =>
  SIDE_SHARES[Math.min(SIDE_SHARES.length - 1, SIDE_SHARES.indexOf(share) + 1)];
// Where a light view rests when `share` proved too much: two sizes under it,
// about half the work of the size between them, which may be the largest the
// card keeps up with.
const restingUnder = (share) => nextSmaller(nextSmaller(share));

// The least size a view may be held to: a half unless less is `wanted`, and
// then the largest size that is not over it.
function leastFor(wanted) {
  if (!(wanted < HALF)) return HALF;
  return SIDE_SHARES.find((share) => share <= wanted) ?? THIRD;
}

const sumOf = (gaps) => gaps.reduce((sum, gapMs) => sum + gapMs, 0);
// The time between two of the screen's frames, going by the gaps between
// some that came: the one a quarter of the way up. A late frame comes two or
// more of the screen's frames after the one before, so the middle gap would
// only do while most are on time.
function screenFrameMs(gaps) {
  const sorted = [...gaps].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 4)];
}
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
 * A size for moving views, and the rule that changes it. A pane uses the
 * one of its kind (movingSizeOf). Another can be made to try the rule away
 * from a pane.
 */
export function createMovingSize() {
  let share = 1;
  // The least it may get to (setLeast).
  let least = HALF;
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
  // Whether the size is to leave the card room (setLight).
  let light = false;
  // The size that last proved too much for the card, as { share, until },
  // and the one whose frames last took more than their share of it.
  let tooMuch = null;
  let overBudget = null;
  // What frames at this size were timed at, as { costMs, at }.
  let costs = [];

  // A size is judged by its own frames, so the gaps start again with it, and
  // so does what its frames take.
  function change(to) {
    share = to;
    gaps = [];
    costs = [];
    inFlight = FRAMES_IN_FLIGHT;
  }

  function noteTooMuch(size, now) {
    if (light) tooMuch = { share: size, until: now + TOO_MUCH_FOR_MS };
  }

  // What a frame at this size takes the card, or null where that isn't
  // known: the lowest of the latest times.
  function frameCost(now) {
    const latest = costs.filter(({ at }) => now - at < COST_KNOWN_FOR_MS);
    if (latest.length < FEWEST_COSTS) return null;
    return Math.min(...latest.map(({ costMs }) => costMs));
  }

  // What a light view's frame may take: its share of the time between two
  // of the screen's frames. Any time at all before there are gaps to go by.
  const budgetMs = () =>
    gaps.length > 0 ? screenFrameMs(gaps) * LIGHT_BUDGET_SHARE : Infinity;

  // A light view whose frames take the card more than their share, whether
  // or not they come on time: the largest size they would fit in, be that
  // one size smaller or several. A larger one waits until what a frame takes
  // there is known. Whether the size changed.
  function trimToBudget(now) {
    if (!light || share <= least) return false;
    const costMs = frameCost(now);
    if (costMs === null) return false;
    const budget = budgetMs();
    if (costMs <= budget * OVER_BUDGET) return false;
    const fits = (size) => costMs * (size / share) ** 2 <= budget;
    const fitting = SIDE_SHARES.find((size) => size < share && fits(size));
    overBudget = { share, until: now + TOO_MUCH_FOR_MS };
    change(Math.max(least, fitting ?? least));
    mayGrowAt = Math.max(mayGrowAt, now + GROW_WAIT_MS);
    return true;
  }

  // Whether a light view may try a larger size: not one within a size of
  // what proved too much a while ago, nor the one whose frames took more
  // than their share a while ago, nor one whose frames would, going by what
  // they take now and the pixels there are more of.
  function leavesRoom(larger, now) {
    if (!light) return true;
    const isNearTooMuch =
      tooMuch && now < tooMuch.until && larger > restingUnder(tooMuch.share);
    const wasOverBudget =
      overBudget && now < overBudget.until && larger >= overBudget.share;
    if (isNearTooMuch || wasOverBudget) return false;
    const costMs = frameCost(now);
    return costMs === null || costMs * (larger / share) ** 2 <= budgetMs();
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
    change(HALF);
  }

  // The pixels weren't why: full size stays, untested for a while.
  function keepFullSize(now) {
    if (share !== 1) change(1);
    mayTestAt = now + testWaitMs;
    testWaitMs = Math.min(testWaitMs * 2, LONGEST_TEST_WAIT_MS);
    trial = null;
  }

  // The pixels were why: half size, with larger ones tried from there, and
  // smaller ones gone to if its frames are late too.
  function keepHalfSize(now) {
    if (share !== HALF) change(HALF);
    noteTooMuch(1, now);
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

  // Where one size smaller would not be enough: a half at once from above
  // it, and the least there may be from there.
  const farSmaller = () => (share > HALF ? HALF : least);

  // Late frames where the pixels are known to be why: one size smaller, or
  // further at once when one size would not be enough. A light view goes to
  // where it rests under a size that is too much. Never under the least.
  function makeSmaller(late, now) {
    noteTooMuch(share, now);
    if (share <= least) return;
    const smaller = isMostlyLate(late) ? farSmaller() : nextSmaller(share);
    const to = light ? Math.min(smaller, restingUnder(share)) : smaller;
    change(Math.max(least, to));
    holdLargerSizes(now);
  }

  function tryLarger(now) {
    if (share >= 1 || now < mayGrowAt) return;
    const larger = nextLarger(share);
    if (!leavesRoom(larger, now)) return;
    trial = { kind: "larger", from: share, at: now };
    change(larger);
  }

  // The larger size on trial was too much. Back to the size before, or for
  // a light view to the one under it: the size before may be the largest the
  // card keeps up with, and it is to do less than that.
  function giveUpLarger(now) {
    noteTooMuch(share, now);
    const back = light ? Math.min(trial.from, restingUnder(share)) : trial.from;
    change(Math.max(least, back));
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

  // With nothing on trial: a smaller size for a light view whose frames
  // take more than their share. Otherwise a larger size when the frames come
  // on time. When they are late, a smaller one where the pixels are known to
  // be why, and the test at full size if they are late enough to be slow.
  function judgeSteady(now) {
    const pace = latestPace(gaps);
    if (!pace || trimToBudget(now)) return;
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
    /** The share of each side a moving view is drawn at now: a third to 1. */
    share: () => share,

    /**
     * How small a moving view may get: half its size along a side, which it
     * starts with, or less where less is asked for, down to a third. A view
     * that is smaller than a new least goes up to it at once.
     *
     * @param {number} wanted The least share of each side.
     */
    setLeast(wanted) {
      least = leastFor(wanted);
      // A larger size on trial from one that is no longer allowed stays:
      // there is nothing to go back to.
      if (trial?.kind === "larger" && trial.from < least) trial = null;
      if (share < least) change(least);
    },

    /**
     * Whether the size is to leave the graphics card room, instead of being
     * the largest it can just keep up with (see the top of this file).
     *
     * @param {boolean} isLight
     */
    setLight(isLight) {
      light = Boolean(isLight);
      if (light) return;
      tooMuch = null;
      overBudget = null;
    },

    /**
     * Note how long the graphics card took over a moving frame, as the pane
     * found by waiting for it. Only a light view goes by it.
     *
     * @param {number} costMs
     * @param {number} drawnShare The size that frame was drawn at. One from
     *   before the size changed says nothing of the size now.
     * @param {number} now When it was learnt, in milliseconds.
     */
    noteFrameCost(costMs, drawnShare, now) {
      if (!(costMs >= 0) || drawnShare !== share) return;
      costs.push({ costMs, at: now });
      if (costs.length > COSTS_KEPT) costs.shift();
    },

    /**
     * Note how far apart two of the screen's frames came, with a moving
     * frame of the pane drawn just before them.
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

// The size of each kind of 3D picture, by the kind's name.
const sizes = new Map();

/**
 * The size that 3D pictures of one kind draw their moving views at: all of a
 * kind share it, one after another.
 *
 * @param {string} kind What draws: the viewer's 3D pane, the Explorer's
 *   preview.
 * @returns {ReturnType<typeof createMovingSize>}
 */
export function movingSizeOf(kind) {
  if (!sizes.has(kind)) sizes.set(kind, createMovingSize());
  return sizes.get(kind);
}

// Watching the screen's frames, while any pane draws moving ones.
let watching = 0;
// When the screen's last frame started, and the one before it.
let lastFrameAt = 0;
let frameBeforeAt = 0;
let lastMovedAt = 0;
// When each size's latest moving frames were drawn: those of the screen's
// last two frames, and of the one now on its way.
const drawnLately = new Map();

// Each size is told of the gap that ends with this frame of the screen's,
// if it drew in either of the two frames before: a frame the card is slow
// over holds up the screen's next frame or the one after. Measured in Chrome
// on a Mac with a view drawn on every third screen frame, as a picture that
// turns at its own pace is: the long gap was the second after the draw,
// every time. A size that drew in this frame alone is not told: a pane may
// draw ahead of this in a frame or after it, and the gap was over before
// either.
function watchFrame(now) {
  watching = 0;
  const gapMs = lastFrameAt ? now - lastFrameAt : 0;
  drawnLately.forEach((drawnAt, size) => {
    const recent = drawnAt.filter((at) => at >= frameBeforeAt);
    if (gapMs && recent.some((at) => at < now)) size.noteScreenGap(gapMs, now);
    if (recent.length > 0) drawnLately.set(size, recent);
    else drawnLately.delete(size);
  });
  frameBeforeAt = lastFrameAt;
  lastFrameAt = now;
  if (now - lastMovedAt < WATCHED_AFTER_MS) {
    watching = requestAnimationFrame(watchFrame);
  } else {
    lastFrameAt = 0;
    frameBeforeAt = 0;
  }
}

/**
 * A pane has drawn a moving frame at the size `size.share()` gave. The
 * screen's frames are watched from here until every view has been still for
 * a while, and the size goes by how they come.
 *
 * @param {ReturnType<typeof createMovingSize>} size The pane's
 *   (movingSizeOf).
 * @param {boolean} isSettled Whether the frame took in nothing new. One that
 *   did (a slice of an exam still loading) says nothing of what a frame
 *   takes, so the gaps after it don't count.
 */
export function noteMovingFrame(size, isSettled) {
  lastMovedAt = performance.now();
  if (isSettled) {
    drawnLately.set(size, [...(drawnLately.get(size) ?? []), lastMovedAt]);
  } else {
    drawnLately.delete(size);
  }
  if (!watching) watching = requestAnimationFrame(watchFrame);
}
