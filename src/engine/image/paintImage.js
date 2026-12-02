/**
 * Paints one image into a plain 2D canvas, fitted to it: for thumbnails and
 * other small pictures that need no pane. Greys go through the image's own
 * window, colours as they are.
 */
import { windowAsRange } from "../window";

const BLACK = "#000";

// The image's values as screen pixels, keeping every `stride`th one: a
// thumbnail of a large radiograph needs a small share of them.
function screenPixels(image, stride) {
  const { rows, columns } = image;
  const width = Math.ceil(columns / stride);
  const height = Math.ceil(rows / stride);
  const values = image.getPixelData();
  const out = new Uint8ClampedArray(width * height * 4);
  const { lower, upper } = windowAsRange(image.windowWidth, image.windowCenter);
  const spread = upper - lower || 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = y * stride * columns + x * stride;
      const to = (y * width + x) * 4;
      if (image.color) {
        out[to] = values[from * 3];
        out[to + 1] = values[from * 3 + 1];
        out[to + 2] = values[from * 3 + 2];
      } else {
        const grey = ((values[from] - lower) / spread) * 255;
        const shown = image.invert ? 255 - grey : grey;
        out[to] = shown;
        out[to + 1] = shown;
        out[to + 2] = shown;
      }
      out[to + 3] = 255;
    }
  }
  return new ImageData(out, width, height);
}

/**
 * @param {HTMLCanvasElement} canvas Painted at its own width and height.
 * @param {object} image An image of either engine, in the shape Cornerstone
 *   gives its own (rows, columns, getPixelData, windowWidth, ...).
 */
export function paintImageToCanvas(canvas, image) {
  const { rows, columns } = image;
  // A pixel isn't always square: the picture keeps the scan's proportions.
  const widthMm = columns * (image.columnPixelSpacing || 1);
  const heightMm = rows * (image.rowPixelSpacing || 1);
  const fit = Math.min(canvas.width / widthMm, canvas.height / heightMm);
  const shownWidth = widthMm * fit;
  const shownHeight = heightMm * fit;
  const stride = Math.max(
    1,
    Math.floor(Math.min(columns / shownWidth, rows / shownHeight)),
  );

  const picture = screenPixels(image, stride);
  const holder = document.createElement("canvas");
  holder.width = picture.width;
  holder.height = picture.height;
  holder.getContext("2d").putImageData(picture, 0, 0);

  const context = canvas.getContext("2d");
  context.fillStyle = BLACK;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(
    holder,
    (canvas.width - shownWidth) / 2,
    (canvas.height - shownHeight) / 2,
    shownWidth,
    shownHeight,
  );
}
