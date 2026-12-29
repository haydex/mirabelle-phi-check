/**
 * Reads the colours the Aurora painters write ("#rgb", "#rrggbb",
 * "#rrggbbaa", "rgb(...)", "rgba(...)") into red, green, blue and alpha, each
 * 0 to 1 and not multiplied by the alpha: the graphics-card painter
 * (auroraGl.js) has no 2D context to read them for it.
 */

const HEX_DIGITS = "0123456789abcdef";
const NUMBER = /-?[\d.]+(?:e[-+]?\d+)?/gi;
// Colours read before, by their text. Some are written afresh each frame
// (a star's alpha), so the list is emptied when it grows long.
const MOST_KNOWN = 4096;
const known = new Map();
let warned = false;

const hexPair = (text, at) =>
  (HEX_DIGITS.indexOf(text[at]) * 16 + HEX_DIGITS.indexOf(text[at + 1])) / 255;

const hexDigit = (text, at) => (HEX_DIGITS.indexOf(text[at]) * 17) / 255;

function readHex(text) {
  if (text.length === 4 || text.length === 5) {
    return [
      hexDigit(text, 1),
      hexDigit(text, 2),
      hexDigit(text, 3),
      text.length === 5 ? hexDigit(text, 4) : 1,
    ];
  }
  return [
    hexPair(text, 1),
    hexPair(text, 3),
    hexPair(text, 5),
    text.length === 9 ? hexPair(text, 7) : 1,
  ];
}

function readColor(color) {
  const text = String(color).trim().toLowerCase();
  if (text[0] === "#") return readHex(text);
  if (text.startsWith("rgb")) {
    const [red, green, blue, alpha = 1] = text.match(NUMBER).map(Number);
    return [red / 255, green / 255, blue / 255, alpha];
  }
  if (text !== "transparent" && !warned) {
    warned = true;
    console.warn(`[assistant] Aurora can't read the colour ${text}`);
  }
  return [0, 0, 0, 0];
}

/**
 * @param {string} color
 * @param {number[]} out - Takes the four numbers, and is returned.
 */
export function parseColor(color, out) {
  let read = known.get(color);
  if (!read) {
    read = readColor(color);
    if (known.size >= MOST_KNOWN) known.clear();
    known.set(color, read);
  }
  out[0] = read[0];
  out[1] = read[1];
  out[2] = read[2];
  out[3] = read[3];
  return out;
}
