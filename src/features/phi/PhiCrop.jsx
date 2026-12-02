import React, { useEffect, useRef, useState } from "react";
// From whichever engine loaded the image (src/engine).
import { cache } from "@/engine";

// A little of the surroundings, so a crop reads as part of the image.
const PAD_SHARE = 0.15;
const MIN_PAD_PX = 4;
// While the slice is out of the cache (back on an exam it was evicted from).
const RETRY_MS = 1000;

// A crop is flagged text, stretched to be legible. Chrome's menu on a canvas
// offers "Save image as" and "Copy image", which would give a sharp copy of it.
const blockSaving = (event) => event.preventDefault();

function paddedBox(box, columns, rows) {
  const pad = Math.max(
    MIN_PAD_PX,
    Math.round(Math.min(box.width, box.height) * PAD_SHARE),
  );
  const x = Math.max(box.x - pad, 0);
  const y = Math.max(box.y - pad, 0);
  return {
    x,
    y,
    width: Math.min(box.x + box.width + pad, columns) - x,
    height: Math.min(box.y + box.height + pad, rows) - y,
  };
}

// The brightest channel of a pixel, as the detector saw it.
function pixelLevel(pixels, offset, samples) {
  if (samples === 1) return pixels[offset];
  return Math.max(pixels[offset], pixels[offset + 1], pixels[offset + 2]);
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {object} source
 * @param {ArrayLike<number>} source.pixels
 * @param {number} source.columns
 * @param {number} source.rows
 * @param {boolean} [source.invert] shown inverted, as MONOCHROME1 images are
 * @param {{x: number, y: number, width: number, height: number}} crop
 */
function drawCrop(canvas, { pixels, columns, rows, invert }, crop) {
  const samples = pixels.length / (rows * columns);
  let low = Infinity;
  let high = -Infinity;
  for (let y = crop.y; y < crop.y + crop.height; y += 1) {
    for (let x = crop.x; x < crop.x + crop.width; x += 1) {
      const level = pixelLevel(pixels, (y * columns + x) * samples, samples);
      if (level < low) low = level;
      if (level > high) high = level;
    }
  }
  const scale = high > low ? 255 / (high - low) : 0;
  canvas.width = crop.width;
  canvas.height = crop.height;
  const context = canvas.getContext("2d");
  const output = context.createImageData(crop.width, crop.height);
  let out = 0;
  for (let y = crop.y; y < crop.y + crop.height; y += 1) {
    for (let x = crop.x; x < crop.x + crop.width; x += 1) {
      const level = pixelLevel(pixels, (y * columns + x) * samples, samples);
      const gray = (level - low) * scale;
      const shown = invert ? 255 - gray : gray;
      output.data[out] = shown;
      output.data[out + 1] = shown;
      output.data[out + 2] = shown;
      output.data[out + 3] = 255;
      out += 4;
    }
  }
  context.putImageData(output, 0, 0);
}

/**
 * The part of a slice that was flagged, stretched to its own contrast so faint
 * text is legible. Read from the viewer's cache; drawn on screen only.
 *
 * @param {object} props
 * @param {string} props.imageId
 * @param {{x: number, y: number, width: number, height: number}} props.box
 */
export function PhiSliceCrop({ imageId, box }) {
  const canvasRef = useRef(null);
  const [drawn, setDrawn] = useState(false);
  const { x, y, width, height } = box;

  useEffect(() => {
    let timer = null;
    const draw = () => {
      const image = cache.getImage(imageId);
      if (!image?.getPixelData) {
        timer = setTimeout(draw, RETRY_MS);
        return;
      }
      const { rows, columns, invert } = image;
      drawCrop(
        canvasRef.current,
        { pixels: image.getPixelData(), columns, rows, invert },
        paddedBox({ x, y, width, height }, columns, rows),
      );
      setDrawn(true);
    };
    draw();
    return () => clearTimeout(timer);
  }, [imageId, x, y, width, height]);

  return (
    <canvas
      ref={canvasRef}
      className={`phi-crop${drawn ? "" : " is-empty"}`}
      aria-hidden="true"
      draggable={false}
      onContextMenu={blockSaving}
    />
  );
}

/**
 * A flag's own picture, for what isn't on a slice: a flattened view or the 3D
 * pane's rendering.
 *
 * @param {object} props
 * @param {{pixels: ArrayLike<number>, columns: number, rows: number}} props.crop
 */
export function PhiPictureCrop({ crop }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    drawCrop(canvasRef.current, crop, {
      x: 0,
      y: 0,
      width: crop.columns,
      height: crop.rows,
    });
  }, [crop]);
  return (
    <canvas
      ref={canvasRef}
      className="phi-crop"
      aria-hidden="true"
      draggable={false}
      onContextMenu={blockSaving}
    />
  );
}
