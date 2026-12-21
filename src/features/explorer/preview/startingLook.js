/**
 * How a preview copy (previewVolume.js) is first drawn in 3D, before the
 * curator has chosen anything: as a surface or a projection, and where its
 * surface lies. Shared by the preview (ExamPreview) and the exam pictures'
 * 3D pane (fourViewPicture.js), so the two start alike.
 */

// CT thresholds, as shares of its fixed range (-1024 to 2048 HU).
export const CT_SKIN = 0.236; // about -300 HU
export const CT_BONE = 0.415; // about 250 HU

/**
 * Where a copy's values split into background and body: Otsu's threshold
 * over what has arrived, as a share of the copy's range.
 */
function bodyThreshold(volume) {
  const BINS = 64;
  const bins = new Float64Array(BINS);
  const [low, high] = volume.range;
  const perBin = (BINS - 1) / (high - low || 1);
  const [width, height] = volume.size;
  const sliceLength = width * height;
  let count = 0;
  volume.filled.forEach((arrived, slice) => {
    if (!arrived) return;
    const end = (slice + 1) * sliceLength;
    for (let index = slice * sliceLength; index < end; index += 1) {
      const bin = Math.round((volume.values[index] - low) * perBin);
      bins[Math.min(BINS - 1, Math.max(0, bin))] += 1;
      count += 1;
    }
  });
  if (count === 0) return 0.3;
  let total = 0;
  bins.forEach((amount, bin) => {
    total += amount * bin;
  });
  let best = 0;
  let bestSpread = -1;
  let below = 0;
  let belowSum = 0;
  for (let bin = 0; bin < BINS - 1; bin += 1) {
    below += bins[bin];
    belowSum += bins[bin] * bin;
    const above = count - below;
    if (below === 0 || above === 0) continue;
    const gap = belowSum / below - (total - belowSum) / above;
    const spread = below * above * gap * gap;
    if (spread > bestSpread) {
      bestSpread = spread;
      best = bin;
    }
  }
  return Math.min(0.7, Math.max(0.08, (best + 0.5) / BINS));
}

export function startingThreshold(volume) {
  return volume.modality === "CT" ? CT_SKIN : bodyThreshold(volume);
}

// A projection suits scans whose bright spots are the point.
export function lookFor(preference, volume) {
  if (preference !== "auto") return preference;
  return ["PT", "NM"].includes(volume?.modality) ? "mip" : "surface";
}
