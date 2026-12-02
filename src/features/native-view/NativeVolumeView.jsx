/**
 * A volume exam shown by Mirabelle's own engine: the three planes and the 3D
 * pane, in the same grid as VolumeView, with no Cornerstone viewport, tool
 * or rendering engine behind them.
 *
 * The exam has to have been read by Mirabelle's own loader
 * (engine/dicom/volumeLoader). One it can't read is opened through
 * Cornerstone, and VolumeView shows it.
 */
import React, { useEffect, useMemo } from "react";
import { useSelector } from "react-redux";

import { NativeVolumeViewport3d } from "@/features/native-3d";
import { Enums } from "@/features/presentationSlice";
import PaneGrid, { usePaneGrid } from "@/features/volume-view/PaneGrid";

import { createSliceGroup } from "@/engine/slice/sliceGroup";

import NativeVolumeViewport from "./NativeVolumeViewport";

// Each plane's colour where the other two draw it as a crosshair line: the
// colours the Cornerstone crosshairs had.
const LINE_COLOURS = Object.freeze({
  axial2d: "rgb(200, 0, 0)",
  sagittal2d: "rgb(200, 200, 0)",
  coronal2d: "rgb(0, 200, 0)",
});

/**
 * @param {object} props
 * @param {string} props.volumeId A volume of Mirabelle's own loader.
 * @param {string} [props.preset3d] The 3D pane's preset.
 * @param {string} [props.modality] The exam's modality, for the 3D preset.
 * @param {string} [props.segmentationId] The Mask page's selection: with
 *   one, the Select tool draws mask rectangles on the three planes.
 */
export default function NativeVolumeView({
  volumeId,
  preset3d,
  modality,
  segmentationId,
}) {
  const grid = usePaneGrid();
  // Keeps the three planes in step: one window, and the crosshairs.
  const group = useMemo(() => createSliceGroup(), []);
  useEffect(() => () => group.dispose(), [group]);

  const leftClick = useSelector((state) => state.options.leftClick);
  useEffect(() => {
    group.setCrosshairsShown(leftClick === Enums.LeftClickOptions.CROSSHAIRS);
  }, [group, leftClick]);

  // The panes fit themselves to their new boxes. Only a pane left full size
  // has to be put back in the grid.
  useEffect(() => {
    grid.collapseExpandedPane();
  }, [grid.arrangement]);

  const plane = (viewportId, orientation) => (
    <NativeVolumeViewport
      key={viewportId}
      viewportId={viewportId}
      volumeId={volumeId}
      orientation={orientation}
      group={group}
      lineColour={LINE_COLOURS[viewportId]}
      segmentationId={segmentationId}
    />
  );

  return (
    <PaneGrid grid={grid}>
      {plane("axial2d", "AXIAL")}
      <NativeVolumeViewport3d
        key="coronal3d"
        viewportId="coronal3d"
        volumeId={volumeId}
        preset3d={preset3d}
        modality={modality}
      />
      {plane("coronal2d", "CORONAL")}
      {plane("sagittal2d", "SAGITTAL")}
    </PaneGrid>
  );
}
