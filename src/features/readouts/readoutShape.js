/**
 * What a side or bottom button reads out (Readout.jsx).
 *
 * @typedef {object} Readout
 * @property {string} value the number or short word under the icon
 * @property {string} [unit] a smaller word after it
 * @property {{value: string, unit?: string}} [below] a second line, for a
 *   pair too wide for one (the window's width over its level)
 * @property {number | null} [share] how far round the ring fills, 0 to 1;
 *   null leaves the ring empty
 * @property {string} [tone] the ring's colours (PerfCharts.css `data-tone`):
 *   memory, graphics, network, slow, heavy or none
 * @property {boolean} [busy] still being worked out: the ring spins or pulses
 * @property {boolean} [mark] a dot on the ring: this exam already has it
 * @property {string} tip the readout in words, for the tooltip
 */

/** A count as the bar shows it: 1,234 with the reader's separators. */
export const formatCount = (count) => count.toLocaleString();

/** How many of a whole a count is, 0 to 1, or null with no whole. */
export const shareOf = (count, whole) =>
  whole > 0 ? Math.min(count / whole, 1) : null;

export const plural = (count, one, many = `${one}s`) =>
  `${formatCount(count)} ${count === 1 ? one : many}`;
