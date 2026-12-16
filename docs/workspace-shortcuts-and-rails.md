# Rails, Full Screen Styles, Shortcuts and Tooltips — Implementation Notes

How the review pages help a curator find a control and work from the keyboard:
hidden side panels fold into icon rails, Full screen has five styles, every
shortcut lives in one catalog and shows on its button, and one tooltip serves
the whole app.

**Branch:** `phi-check`

**Audience:** developers touching the page layout, the header, the Tools panel
or any keyboard shortcut.

**Modules:**

| File | Responsibility |
|---|---|
| [src/components/PanelRail.jsx](../src/components/PanelRail.jsx) | The rail of icons a hidden column shows, and `RailIcon` |
| [src/components/PanelRail.css](../src/components/PanelRail.css) | The rail, and the panel an icon opens beside it |
| [src/components/RouteLayout.jsx](../src/components/RouteLayout.jsx) | Decides which columns are rails; marks the open panel |
| [src/features/focus-mode/revealOnHover.js](../src/features/focus-mode/revealOnHover.js) | Follows the pointer: which part is open, pinning, timing |
| [src/features/focus-mode/FocusEdgeHandles.jsx](../src/features/focus-mode/FocusEdgeHandles.jsx) | The edge tabs of the Auto-hide style |
| [src/features/focus-mode/focusStore.js](../src/features/focus-mode/focusStore.js) | Which Full screen style is on, for RouteLayout |
| [src/features/focus-mode/paneInsets.js](../src/features/focus-mode/paneInsets.js) | Moves each pane's own controls out from under what covers it |
| [src/features/focus-mode/focusMode.css](../src/features/focus-mode/focusMode.css) | The Clear, Floating, Auto-hide and Icons layouts, and the overlay grid |
| [src/features/focus-mode/focusDock.css](../src/features/focus-mode/focusDock.css) | The Dock layout |
| [src/features/shortcuts/shortcuts.js](../src/features/shortcuts/shortcuts.js) | The catalog of every shortcut |
| [src/features/shortcuts/useShortcut.js](../src/features/shortcuts/useShortcut.js) | Binds a catalog entry; `ShortcutBinding` for lists |
| [src/features/shortcuts/keyFeedback.js](../src/features/shortcuts/keyFeedback.js) | The flash on a button, and the note for a key press |
| [src/features/shortcuts/tooltips.js](../src/features/shortcuts/tooltips.js) | The app-wide tooltip |
| [src/features/shortcuts/ShortcutSheet.jsx](../src/features/shortcuts/ShortcutSheet.jsx) | The searchable list of shortcuts (`?`) |
| [src/features/shortcuts/ShortcutLayer.jsx](../src/features/shortcuts/ShortcutLayer.jsx) | Mounts all of it once, in `AppLayout` |
| [src/features/tools/ToolsSection.jsx](../src/features/tools/ToolsSection.jsx) | A foldable section of the Tools panel |

---

## 1. Rails

On screens wider than 1100 px, a column the curator has hidden is no longer
0 px wide. `RouteLayout` gives it `.collapsed.is-rail` and it shows
`PanelRail`: one icon for each panel docked in that column.

- Resting the pointer on an icon for 110 ms opens its panel beside the rail,
  over the images (`.dock-frame.is-open`). Nothing is resized, so Cornerstone
  doesn't re-render.
- The panel is as tall as its content, up to the column. Navigation with
  the explorer open in it takes the full height, because the grid sizes
  itself from the height it is given.
- A click on an icon pins the panel until a click elsewhere. Esc closes it.
  Enter or Space on an icon moves focus into the panel.
- The panel hides 400 ms after the pointer leaves.

One tracker serves the page (`holdPartReveal`). It writes the open part on
`<html data-open-part>`, and `useOpenPart` gives it to React. Panels are never
remounted: the dock's portals stay as they are, only their frame's position
changes.

A railed column is not `inert` and has `aria-hidden="false"`. Narrow screens
keep their drawers and never show a rail.

## 2. Full screen styles

`FocusModeToggle` sets `<html data-focus-mode>` to one of five styles. The
four that lay controls over the images also get `data-focus-overlay`.

| Style | What it does |
|---|---|
| `clear` | The normal layout made compact: a 44 px header, both columns as rails, Filters behind a rail icon. Nothing lies over the images. |
| `floating` | Header, panels and bars stay on screen over the images. |
| `auto-hide` | They hide until the pointer reaches their edge of the screen, or the tab on it. |
| `icons` | They fold into icons over the images. |
| `dock` (default) | They gather into one dock of icons in the middle of each edge: the header on top, the panels' icons left and right, the review actions at the bottom. |

In `auto-hide`, `FocusEdgeHandles` puts a small tab on each edge that has
controls behind it, so there is something to see and point at. A tab counts as
part of its side in `revealOnHover.js` (`EDGE_PARTS`): pointing at it, or
reaching it with Tab, shows that side. While its side is showing the tab turns
see-through but keeps its box.

`clear`, `icons` and `dock` fold both columns whatever the curator chose
(`RAIL_STYLES`). The four overlay styles leave something over the panes all
the time (in `auto-hide`, the edge tabs; in `dock`, the docks), so `paneInsets.js` measures how far each cover reaches into each pane and
writes `--pane-inset-top/right/bottom/left` on it. `focusMode.css` moves the
pane's name, expand button, slice bar, slice counter and PHI notes in by that
much. The pictures are never moved.

### Dock

`focusDock.css` holds the whole layout. It builds on the overlay grid in
`focusMode.css`, so it is imported after it.

- **Top.** The header is as wide as what it holds and sits in the middle.
  The page title is hidden from sight (screen readers keep it); the
  Mask | Review switch and the PHI chip stay whole.
- **Sides.** Each column runs the full height of the screen, so its rail
  sits in the middle of the edge. A panel opens beside its dock, centred on
  it, and keeps clear of the top and bottom docks (`--dock-clear`). The
  slice browser waits behind the Slices icon (`FOLDED_PARTS.dock`).
- **Bottom.** The review actions stay on screen, centred.

The two bars become icons through their own fit levels, not through rules
of their own: `useFitLevel` takes a `minLevel`, and `Header` and
`OperationsPanel` pass `dockFitLevel(style, 4)` from `focusStore.js`. The
exam filters fold for every style in `FILTER_FOLD_STYLES`. A bar that is
still too full moves up its remaining levels as usual.

**Adding something to a pane's corner:** give it a rule beside the other
`--pane-inset-*` rules in `focusMode.css`, or it will sit under the header in
the Floating style.

## 3. Shortcuts

`shortcuts.js` is the only place a key is written down. Each entry has a
group, a label and its keys in react-hotkeys-hook's syntax.

- **`external` entries** are bound where their action lives: the review
  decisions, next and previous exam, the PHI keys, undo and redo. They are in
  the catalog so their buttons can show the key and the sheet can list them.
  Change such a key in both places.
- **Everything else** is bound with `useShortcut(id, handler)`. A handler may
  return a short phrase for the note ("Selection hidden"), or `false` to say
  nothing happened.

A button carries its shortcut with `{...shortcutProps(id)}`. That sets
`data-shortcut` (for the tooltip, the sheet and the flash) and `data-keys`,
which CSS draws on the button with `attr()`. The key adds no width, so no bar
wraps because of it.

`MaterialButtonSet` binds a button's shortcut itself when its config has a
`shortcut` id, so a tool or a view gets a key by adding one line in
`toolsConfig.js`.

`ShortcutLayer` also hands the keyboard back to the page after the mouse has
worked a slider, a checkbox, a list, the slice bar or a review button.
react-hotkeys-hook ignores keys while those have focus, which used to leave
the review keys dead until a click elsewhere.

## 4. Tooltips

`tooltips.js` shows one tooltip for whatever control is under the pointer. Its
text is the control's `data-tip`, else its `title`, else, for a button that is
only an icon, its `aria-label`. The `title` is set aside while the tooltip
shows and put back afterwards.

- **Don't change a tool button's `title`** to say more. Test drivers find
  buttons by it. Put the longer text in `tip` (`MaterialButtonSet` renders it
  as `data-tip`).
- Explorer tiles, slice thumbnails, details rows and PHI flags keep the
  browser's own tooltip. Their titles can hold exam text, and the app's
  tooltip is an element on the page that a capture could include.
- No tooltip shows while a safe screenshot is open, and none shows for a rail
  icon whose panel is open.

## 5. Tools sections

Each section of the Tools panel is a `ToolsSection`. Its heading folds it, and
the folded ids are kept in localStorage `mirabelle.toolsFolded`. A folded
section's controls stay mounted and hidden, so their shortcuts keep working
and the mouse tools keep their state. Mask comes before Display.

## 6. Testing

No unit tests were added. The behaviour was checked on synthetic exams in
headless Chrome, with every backend call mocked.

1. Hide a column with its title-bar button or `[` / `]` (`\` hides all four
   sides). Its icons float over the images; rest on an
   icon and its panel opens over the images without resizing them.
2. Enter Full screen (`Shift+F`) and step through the styles (`Shift+S`). In
   Floating and Icons, every pane's name and expand button is visible and
   clickable.
3. Press `?`. The sheet lists the keys for the page; type a name and press
   Enter to run it.
4. Fold the Tools panel away and press `H`. A note says Pan is on the right
   button.
5. Drag an opacity slider, then press a review key. It works without a click
   elsewhere first.
