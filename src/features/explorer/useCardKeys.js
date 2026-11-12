import useShortcut from "@/features/shortcuts/useShortcut";

const CARDS = "a.place-card";
// Cards whose tops are this close are in the same row.
const SAME_ROW_PX = 4;

function middleOf(box) {
  return box.left + box.width / 2;
}

/**
 * The card in the nearest row above (`direction` -1) or below (1) `from`,
 * the one most nearly straight above or below it. Null at the grid's edge.
 * Sections each have a grid of their own, so this goes by where the cards
 * are on screen, not by their order.
 */
function cardAcross(cards, from, direction) {
  const here = from.getBoundingClientRect();
  const beyond = cards
    .map((card) => ({ card, box: card.getBoundingClientRect() }))
    .filter(({ box }) =>
      direction > 0
        ? box.top >= here.bottom - SAME_ROW_PX
        : box.bottom <= here.top + SAME_ROW_PX,
    );
  if (beyond.length === 0) return null;
  const rowDistance = ({ box }) => Math.abs(box.top - here.top);
  const nearest = Math.min(...beyond.map(rowDistance));
  const sideways = ({ box }) => Math.abs(middleOf(box) - middleOf(here));
  return beyond
    .filter((entry) => rowDistance(entry) - nearest <= SAME_ROW_PX)
    .reduce((best, entry) => (sideways(entry) < sideways(best) ? entry : best))
    .card;
}

/**
 * The keyboard for the library's cards: the arrows move from card to card
 * (across sections too), Home and End go to the first and last. Enter then
 * opens the card, as it does any link. Bound through the shortcut catalog,
 * so the ? sheet lists the keys.
 *
 * @param {{ current: HTMLElement | null }} containerRef what holds the cards
 */
export default function useCardKeys(containerRef) {
  const cards = () => [
    ...(containerRef.current?.querySelectorAll(CARDS) ?? []),
  ];
  const focusedCard = () => document.activeElement?.closest?.(CARDS) ?? null;
  const focusCard = (card) => {
    if (!card) return;
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: "nearest" });
  };
  // A move shows on the page; a note for every step would be noise, so each
  // handler returns false.
  const moveAlong = (step) => () => {
    const all = cards();
    const index = all.indexOf(focusedCard());
    // With no card focused yet, any arrow goes to the first.
    focusCard(all[index < 0 ? 0 : index + step]);
    return false;
  };
  const moveAcross = (direction) => () => {
    const all = cards();
    const from = focusedCard();
    focusCard(from ? cardAcross(all, from, direction) : all[0]);
    return false;
  };
  const moveTo = (pick) => () => {
    focusCard(pick(cards()));
    return false;
  };

  useShortcut("explorer.left", moveAlong(-1));
  useShortcut("explorer.right", moveAlong(1));
  useShortcut("explorer.up", moveAcross(-1));
  useShortcut("explorer.down", moveAcross(1));
  useShortcut(
    "explorer.first",
    moveTo((all) => all[0]),
  );
  useShortcut(
    "explorer.last",
    moveTo((all) => all.at(-1)),
  );
}
