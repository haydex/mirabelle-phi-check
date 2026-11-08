/**
 * A page of consecutive slices at once, beside the main pane. The main pane's
 * slice decides the page, so everything that moves it pages the grid too, and
 * paging just moves it. The tiles use the main pane's window/level, and show
 * thin slices even while the main pane shows slabs.
 */
import React, { memo, useEffect, useRef, useState } from "react";
import { imageLoader } from "@cornerstonejs/core";

import MaterialIcon from "@/components/MaterialIcon";
import { usePhiSnapshot } from "@/features/phi";
import { describeError } from "@/lib/describeError";
import { messages } from "@/lib/messages";

import { fitWithin, paintGrayscale, shrinkFrame } from "./grayscaleCanvas";
import { showSlice, useElementSize } from "./tomoHooks";

// Wheel travel that turns one page. A trackpad sends many small events.
const WHEEL_PER_PAGE = 100;

// Px between tiles; matches the stylesheet's gap.
const TILE_GAP = 6;

// The column count that makes the tiles largest.
function bestColumnCount(tiles, box, aspect) {
  let bestColumns = 1;
  let bestWidth = 0;
  for (let columns = 1; columns <= tiles; columns++) {
    const rows = Math.ceil(tiles / columns);
    const cellWidth = (box.width - TILE_GAP * (columns - 1)) / columns;
    const cellHeight = (box.height - TILE_GAP * (rows - 1)) / rows;
    const tileWidth = Math.min(cellWidth, cellHeight / aspect);
    if (tileWidth > bestWidth) {
      bestWidth = tileWidth;
      bestColumns = columns;
    }
  }
  return bestColumns;
}

// Height/width of the slices, which a stack's slices share.
function sliceAspect(viewport) {
  const image = viewport?.getCornerstoneImage();
  return image?.rows && image?.columns ? image.rows / image.columns : 1;
}

export default function SliceMontage({
  viewport,
  frames,
  activeIndex,
  tilesPerPage,
  mapping,
}) {
  const [gridRef, box] = useElementSize();
  const wheelTravelRef = useRef(0);
  const { sliceFlags, sliceOfImage, marksVisible } = usePhiSnapshot();

  const pageStart = Math.floor(activeIndex / tilesPerPage) * tilesPerPage;
  const pageFrames = frames.slice(pageStart, pageStart + tilesPerPage);
  const pageEnd = pageStart + pageFrames.length;

  const columns = box
    ? bestColumnCount(tilesPerPage, box, sliceAspect(viewport))
    : 1;
  const rows = Math.ceil(tilesPerPage / columns);
  const tileBox = box && {
    width: (box.width - TILE_GAP * (columns - 1)) / columns,
    height: (box.height - TILE_GAP * (rows - 1)) / rows,
  };

  // scroll() stops at the ends of the stack, so this can't page off them.
  const turnPage = (direction) => viewport?.scroll(direction * tilesPerPage);

  const handleWheel = (event) => {
    wheelTravelRef.current += event.deltaY;
    if (Math.abs(wheelTravelRef.current) < WHEEL_PER_PAGE) return;
    turnPage(Math.sign(wheelTravelRef.current));
    wheelTravelRef.current = 0;
  };

  return (
    <div className="tomo-montage">
      <div className="tomo-montage-bar">
        <button
          type="button"
          className="tomo-montage-turn"
          disabled={pageStart === 0}
          onClick={() => turnPage(-1)}
          title="Previous page"
          aria-label="Previous page"
        >
          <MaterialIcon icon="chevron_left" />
        </button>
        <span className="tomo-montage-range">
          Slices {pageStart + 1}–{pageEnd} of {frames.length}
        </span>
        <button
          type="button"
          className="tomo-montage-turn"
          disabled={pageEnd === frames.length}
          onClick={() => turnPage(1)}
          title="Next page"
          aria-label="Next page"
        >
          <MaterialIcon icon="chevron_right" />
        </button>
      </div>
      <div
        ref={gridRef}
        className="tomo-montage-grid"
        style={{
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
        }}
        onWheel={handleWheel}
      >
        {tileBox &&
          viewport &&
          pageFrames.map((imageId, position) => (
            <MontageTile
              // By position: a tile keeps its picture until the next page's is
              // ready, rather than flashing black on every page turn.
              key={position}
              imageId={imageId}
              index={pageStart + position}
              active={pageStart + position === activeIndex}
              boxWidth={tileBox.width}
              boxHeight={tileBox.height}
              mapping={mapping}
              onSelect={(index) => showSlice(viewport, index)}
              phiFlag={
                marksVisible
                  ? sliceFlags.get(sliceOfImage.get(imageId))
                  : undefined
              }
            />
          ))}
      </div>
    </div>
  );
}

const MontageTile = memo(function MontageTile({
  imageId,
  index,
  active,
  boxWidth,
  boxHeight,
  mapping,
  onSelect,
  phiFlag,
}) {
  const canvasRef = useRef(null);
  const [shrunk, setShrunk] = useState(null);

  useEffect(() => {
    let cancelled = false;
    imageLoader
      .loadAndCacheImage(imageId)
      .then((image) => {
        if (cancelled) return;
        const { width, height } = fitWithin(
          image.columns,
          image.rows,
          boxWidth * devicePixelRatio,
          boxHeight * devicePixelRatio,
        );
        setShrunk((current) =>
          // A smaller tile only scales this picture down.
          current?.imageId === imageId && current.width >= width
            ? current
            : {
                imageId,
                ...shrinkFrame(
                  image.getPixelData(),
                  image.columns,
                  image.rows,
                  width,
                  height,
                ),
              },
        );
      })
      .catch((error) => {
        console.warn(
          "[SliceMontage] couldn't draw a slice",
          index,
          describeError(error),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [imageId, index, boxWidth, boxHeight]);

  useEffect(() => {
    if (shrunk && mapping) paintGrayscale(canvasRef.current, shrunk, mapping);
  }, [shrunk, mapping]);

  const title = phiFlag
    ? `Slice ${index + 1}. ${messages.phi.thumbnail.flagged}`
    : `Slice ${index + 1}`;

  return (
    <button
      type="button"
      className={`slice-thumbnail tomo-tile ${active ? "is-active" : ""}${phiFlag ? ` has-phi phi-tone-${phiFlag}` : ""}`}
      onClick={() => onSelect(index)}
      title={title}
      aria-label={title}
      aria-current={active}
    >
      <canvas ref={canvasRef} width={0} height={0} />
      <span className="slice-thumbnail-number">{index + 1}</span>
      {phiFlag && (
        <span className="slice-thumbnail-phi" aria-hidden="true">
          <MaterialIcon icon="priority_high" />
        </span>
      )}
    </button>
  );
});
