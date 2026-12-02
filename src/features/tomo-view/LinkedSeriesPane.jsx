/**
 * A second series beside the one under review, for comparison. It's only looked
 * at: review decisions and the PHI check stay with the exam under review.
 *
 * Mount it with `key={iec}`. Its viewport is set up once per stack, and keeping
 * this component across a change of series would render the new IEC with the old
 * frames for a moment, setting up a viewport that's torn down at once.
 */
import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";

import StackViewport from "@/components/StackViewport";
import ViewportPlaceholder from "@/components/ViewportPlaceholder";
import NativeStackViewport from "@/features/native-view/NativeStackViewport";
import { setOption } from "@/features/optionSlice";
import { messages } from "@/lib/messages";
import { notify } from "@/lib/notify";
import {
  getIECInfo,
  loadStackAlongside,
  loadStackAlongsideNatively,
} from "@/utilities";
import { getDicomDetails } from "@/visualreview";

import { SLAB_MODE_LABELS, SlabMode } from "./tomoOptions";
import { useSlabStack } from "./tomoHooks";

// The most frames a load asks for when decimation is off (DicomReviewIEC too).
const UNDECIMATED_FRAME_LIMIT = 2000;

async function loadLinkedSeries(iec, decimate) {
  const [details, { frames }] = await Promise.all([
    getDicomDetails(iec),
    getIECInfo(iec, false, decimate || UNDECIMATED_FRAME_LIMIT),
  ]);
  if (frames.length === 0) {
    throw new Error(messages.tomo.linkedSeriesEmpty(iec));
  }
  const description = details.series_description ?? "";
  return { frames, description };
}

function paneLabel(iec, description, slabMode) {
  const series = [`IEC ${iec}`, description].filter(Boolean).join(" · ");
  return slabMode === SlabMode.OFF
    ? series
    : `${series} · ${SLAB_MODE_LABELS[slabMode]}`;
}

// Starts the second stack loading, with the engine that shows the exam.
// Resolves once it can be shown.
async function startLoading(frames, mainFrames, isNative) {
  if (isNative) await loadStackAlongsideNatively(frames, mainFrames);
  // Cornerstone's pane fetches what it shows as it mounts: not waited for.
  else loadStackAlongside(frames, mainFrames);
}

export default function LinkedSeriesPane({
  iec,
  mainFrames,
  toolGroup,
  renderingEngine,
  slabMode,
  slabSlices,
  onViewportReady,
  // Whether the Native renderer shows the exam, and so this series too.
  isNative = false,
}) {
  const dispatch = useDispatch();
  const decimate = useSelector((state) => state.options.decimate);
  const [series, setSeries] = useState(null);
  const [viewport, setViewport] = useState(null);

  useSlabStack(viewport, series?.frames, slabMode, slabSlices);

  useEffect(() => {
    let cancelled = false;
    loadLinkedSeries(iec, decimate)
      .then(async (loaded) => {
        if (cancelled) return;
        await startLoading(loaded.frames, mainFrames, isNative);
        if (cancelled) return;
        setSeries(loaded);
      })
      .catch((error) => {
        if (cancelled) return;
        notify.error(error, messages.tomo.linkedSeriesFailed);
        dispatch(setOption({ key: "tomoLinkedIec", value: null }));
      });
    return () => {
      cancelled = true;
    };
  }, [iec, decimate, mainFrames, isNative, dispatch]);

  useEffect(() => {
    onViewportReady(viewport);
    return () => onViewportReady(null);
  }, [viewport, onViewportReady]);

  if (!series) {
    return (
      <div className="tomo-linked-placeholder">
        <ViewportPlaceholder message={messages.tomo.linkedSeriesLoading} />
      </div>
    );
  }

  const label = paneLabel(iec, series.description, slabMode);
  if (isNative) {
    return (
      <NativeStackViewport
        frames={series.frames}
        viewportId="tomo-linked"
        label={label}
        companion
        onViewportReady={setViewport}
      />
    );
  }
  return (
    <StackViewport
      frames={series.frames}
      toolGroup={toolGroup}
      renderingEngine={renderingEngine}
      viewportId="tomo-linked"
      label={label}
      companion
      onViewportReady={setViewport}
    />
  );
}
