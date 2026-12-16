# Hiding the Sides of the Page — Implementation Notes

A curator can hide any side of an exam page: the title bar, the left and right
panels, and the review actions. A hidden side leaves the page's layout, so the
images take its room, and its buttons float over them as a bar, the same as in
Full screen's Dock style. With all four hidden the images fill the window.

**Audience:** developers touching the title bar, the panels or the viewer
layout.

| File | Responsibility |
|---|---|
| [src/components/SidePanelToggles.jsx](../src/components/SidePanelToggles.jsx) | The title bar's buttons: fold left, fold right, and the menu for all four sides |
| [src/lib/shownSides.js](../src/lib/shownSides.js) | The four sides, and how they were last left |
| [src/features/focus-mode/sideDocks.js](../src/features/focus-mode/sideDocks.js) | Works out which sides are docks and names them in `<html data-docks>` |
| [src/features/focus-mode/sideDocks.css](../src/features/focus-mode/sideDocks.css) | Places the hidden sides in the normal window |
| [src/features/focus-mode/focusDock.css](../src/features/focus-mode/focusDock.css) | What a floating bar looks like, here and in Full screen |
| [src/lib/dockLook.js](../src/lib/dockLook.js) | Appearance > Floating bars: the looks, the sliders, the CSS variables |
| [src/features/focus-mode/dockLens.js](../src/features/focus-mode/dockLens.js) | Refraction at the bars' edges |

## Behaviour

- The two side buttons are a window with that side marked; the arrow points the
  way the panels will go. The third button opens a menu with a switch for each
  side, *Hide all sides*, and a way to the settings.
- Keys: `[` and `]` for the side panels, `\` for all four sides.
- **Settings > Panels** says how each side starts: last used (the default),
  shown or hidden. A change there applies at once.
- The sides stay as they are from one exam to the next.
- Pointing at an icon on a side bar opens its panel beside it. With the title
  bar and Navigation's column both hidden, the title bar also has Navigation's
  buttons; the whole card still opens from its icon.
- Only on exam pages, and only wider than 1100px. Narrower screens have
  drawers, and ignore what is hidden.

`presentation.panelConfig.open` holds `{ top, left, right, bottom }`.
`store.js` saves it under `mirabelle.sidePanelsOpen`; values saved before the
top and bottom could be hidden have only left and right, and a missing side
reads as shown.

## Spacing

Every button in a floating bar is `--dock-icon` (36px) with `--dock-pad` (6px)
on all four sides, so the four bars are equally thick and the gap at a bar's
ends is the gap along its edges. The bar's corners are the buttons' corners
plus that gap, so both curve together: half circles with Appearance's round
corners. A new control in the title bar has to fit in 36px, or it makes the
whole bar thicker than the others.

The panels' cards follow the same rule with 14px, and Navigation's coloured box
takes its corners from the card around it.

## Floating bars: the look

**Settings > Panels** and **Appearance > Floating bars** set the same
preferences, which are part of the theme and travel with saved setups.

| Look | Opacity | Blur | Reflection | Refraction |
|---|---|---|---|---|
| Solid | 100% | 0 | 0 | 0 |
| Standard (default) | 94% | 18px | 0 | 0 |
| Frosted | 56% | 22px | 40% | 0 |
| Liquid glass | 38% | 4px | 80% | 70% |

- The colour is the theme's, the accent or the curator's own. It is mixed with
  the theme's surface, so the icons stay readable.
- As a bar gets clearer, its icons get a stronger soft edge in the surface's
  colour, for bright images.
- **Refraction** is an SVG displacement filter in `backdrop-filter`, which only
  Chromium browsers support. Elsewhere the slider does nothing. Each bar has a
  filter of its own, drawn again when the bar changes size; at 0 there is none.
- The system's *Reduce transparency* setting makes the bars solid.

## Why not on the images

The fold buttons used to be ‹ › tabs on the viewer's left and right edges. They
covered part of the edge panes, next to the slice scrollbar, and every Full
screen style needed its own rules to place or hide them.
