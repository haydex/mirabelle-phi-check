import useShortcut from "@/features/shortcuts/useShortcut";

// A focused control other than a tile takes Enter for itself (a tab, a
// filter): opening the chosen exam as well would be a surprise.
function enterBelongsElsewhere() {
  const focused = document.activeElement;
  if (!(focused instanceof Element)) return false;
  return Boolean(
    focused.closest("button, a[href], [role='tab']") &&
    !focused.closest(".iec-tile"),
  );
}

// Enter on a focused tile means that tile, even before the click that
// follows the key has chosen it.
function focusedTileId() {
  return document.activeElement?.closest?.(".iec-tile")?.dataset.examId ?? null;
}

/**
 * The keyboard for the Explorer's grid when it is the page: the arrows move
 * the choice along the grid, Home and End go to its ends, Enter opens the
 * chosen exam and / goes to the search box. Bound through the shortcut
 * catalog, so the ? sheet lists them. Off (`enabled` false) in a side panel,
 * where the arrows belong to the viewer.
 *
 * @param {object} grid
 * @param {boolean} grid.enabled
 * @param {string[]} grid.ids the exams showing, in order
 * @param {string | null} grid.current the chosen one
 * @param {number} grid.columns tiles in a row
 * @param {(id: string) => void} grid.onSelect
 * @param {(id: string) => void} [grid.onOpen]
 * @param {{ current: HTMLInputElement | null }} grid.searchRef
 */
export default function useGridKeys({
  enabled,
  ids,
  current,
  columns,
  onSelect,
  onOpen,
  searchRef,
}) {
  const chooseBy = (step) => () => {
    const index = ids.indexOf(current);
    // With nothing chosen yet, any arrow chooses the first.
    const target = index < 0 ? 0 : index + step;
    if (target >= 0 && target < ids.length && ids[target] !== current) {
      onSelect(ids[target]);
    }
    // The grid shows the move; a note for every step would be noise.
    return false;
  };
  const chooseAt = (indexOf) => () => {
    if (ids.length > 0) onSelect(ids[indexOf()]);
    return false;
  };
  const openChosen = () => {
    if (enterBelongsElsewhere()) return false;
    const id = focusedTileId() ?? current;
    if (id != null && ids.includes(id)) onOpen?.(id);
    return false;
  };
  const goToSearch = () => {
    searchRef.current?.focus();
    searchRef.current?.select();
    return false;
  };

  useShortcut("explorer.left", chooseBy(-1), { enabled });
  useShortcut("explorer.right", chooseBy(1), { enabled });
  useShortcut("explorer.up", chooseBy(-columns), { enabled });
  useShortcut("explorer.down", chooseBy(columns), { enabled });
  useShortcut(
    "explorer.first",
    chooseAt(() => 0),
    { enabled },
  );
  useShortcut(
    "explorer.last",
    chooseAt(() => ids.length - 1),
    { enabled },
  );
  useShortcut("explorer.open", openChosen, {
    enabled: enabled && Boolean(onOpen),
  });
  useShortcut("explorer.search", goToSearch, { enabled });
}
