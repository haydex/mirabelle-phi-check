/**
 * Telling what kind of scan a volume is from its values, for a volume that
 * comes with no modality (a NIfTI file), so the 3D pane can pick a preset.
 * Shared by both 3D panes: Cornerstone's and the native one.
 */
import { EVENTS, eventTarget } from "@/engine";
import { describeError } from "@/lib/describeError";

// Enough voxels to tell what kind of values a volume holds.
const MAX_SAMPLED_VOXELS = 200_000;

export function sampledVoxels(volume) {
  const [columns, rows, slices] = volume.dimensions;
  const voxels = columns * rows * slices;
  const stride = Math.max(1, Math.ceil(Math.cbrt(voxels / MAX_SAMPLED_VOXELS)));
  const values = [];
  for (let k = 0; k < slices; k += stride) {
    for (let j = 0; j < rows; j += stride) {
      for (let i = 0; i < columns; i += stride) {
        values.push(volume.voxelManager.getAtIJK(i, j, k));
      }
    }
  }
  return values;
}

export function whenVolumeLoaded(volumeId, onLoaded) {
  const completedEvent = EVENTS.IMAGE_VOLUME_LOADING_COMPLETED;
  const stopListening = () =>
    eventTarget.removeEventListener(completedEvent, onCompleted);
  const onCompleted = (evt) => {
    if (evt.detail?.volumeId !== volumeId) return;
    stopListening();
    onLoaded();
  };
  eventTarget.addEventListener(completedEvent, onCompleted);
  return stopListening;
}

export function detectModalityFromImageData(imageData) {
  if (!imageData) {
    console.log(
      "No image data available for modality detection, defaulting to MR",
    );
    return "MR";
  }

  try {
    const values = Array.from(imageData).filter(
      (v) => !isNaN(v) && isFinite(v),
    );
    if (values.length === 0) {
      console.log("No valid image values found, defaulting to MR");
      return "MR";
    }

    values.sort((a, b) => a - b);
    const min = values[0];
    const max = values[values.length - 1];
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    const range = max - min;

    // Calculate some additional statistics for better detection
    const negativeCount = values.filter((v) => v < 0).length;
    const negativePercentage = negativeCount / values.length;

    console.log(
      `Image data analysis - Range: ${min}-${max} (${range}), Mean: ${mean.toFixed(2)}, Negative: ${(negativePercentage * 100).toFixed(1)}%`,
    );

    // CT characteristics:
    // - Has significant negative values (air ~-1000 HU)
    // - Wide range including high positive values (bone 400-3000+ HU)
    // - Typically ranges from -1000 to +3000 or more
    if (negativePercentage > 0.05 && min < -200 && max > 1000 && range > 2000) {
      console.log("Detected CT based on Hounsfield Unit characteristics");
      return "CT";
    }

    // PET characteristics:
    // - Typically all positive values (SUV units)
    // - Narrow range, usually 0-50 SUV, rarely exceeds 100
    // - Mean typically in low single digits for most tissues
    if (min >= 0 && max < 100 && mean > 0.05 && mean < 20 && range < 100) {
      console.log("Detected PET based on SUV-like characteristics");
      return "PT";
    }

    // MR characteristics:
    // - Arbitrary positive intensities (sequence dependent)
    // - Usually 0 to several thousand
    // - No negative values (or very few due to noise)
    // - Wide variation depending on sequence parameters
    if (negativePercentage < 0.01 && min >= 0 && max > 100) {
      // Further distinguish between PET and MR based on typical ranges
      if (max > 1000 || (max > 500 && mean > 50)) {
        console.log("Detected MR based on typical intensity characteristics");
        return "MR";
      }
    }

    // Edge cases and additional heuristics

    // Very high dynamic range suggests CT with contrast or metal artifacts
    if (range > 5000) {
      console.log("Detected CT based on very high dynamic range");
      return "CT";
    }

    // Very low range with positive values suggests PET
    if (min >= 0 && range < 50 && max < 50) {
      console.log("Detected PET based on low dynamic range");
      return "PT";
    }

    // Default fallback based on most common characteristics
    if (negativePercentage > 0.01) {
      console.log("Defaulting to CT due to presence of negative values");
      return "CT";
    } else {
      console.log("Defaulting to MR for positive-only intensity range");
      return "MR";
    }
  } catch (error) {
    console.warn(
      "Error analyzing image data for modality detection:",
      describeError(error),
    );
    return "MR"; // Safe default
  }
}
