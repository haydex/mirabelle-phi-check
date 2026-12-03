# Responsive layouts

Mirabelle uses the same routes and exam state on phones, tablets, and desktop
screens. No separate mobile URL or installation is needed. Interface size in
Appearance remains a saved preference: Standard (100%), Large (115%), or Extra
large (130%).

## Layout rules

| Available space | Behavior |
| --- | --- |
| Above 1100 CSS pixels wide | Tools and Details use side panels. The viewer expands when a panel is closed. |
| Up to 1100 pixels wide | Tools and Details open one drawer at a time. Close with its close button, the backdrop, or Escape. The drawer scrolls independently; its close button stays visible. |
| Up to 760 pixels wide | The header places the logo and actions above the title and PHI status. Appearance opens within the available screen width. |
| At least 480 pixels wide and up to 500 pixels high | A compact, single-row header preserves space in landscape. |
| Up to 600 pixels wide in portrait | The four volume viewports form a vertical, scrollable list. Use the clear strip beside the panes to scroll without starting an image gesture. Expanding a viewport uses the available viewer area. |
| Up to 900 pixels wide in portrait | Tomosynthesis comparison panes stack vertically; the overview follows them. |
| Up to 900 pixels wide in landscape | Tomosynthesis panes can scroll horizontally to keep each image usable. |

The home page keeps the existing example routes in a two-column workflow grid,
changing to one column at phone widths. Example links have at least 44-pixel touch
targets. Touch screens also receive larger imaging and panel controls. Header,
drawer, and app padding account for device safe areas; dynamic viewport units
follow changes in browser chrome and orientation.

## Touch controls

The Tools panel labels the active one-finger and two-finger tools on touch
screens. One finger uses the selected primary tool. Two fingers use the selected
zoom or pan tool. Slice-position rails provide a direct way to scrub a stack
without a mouse wheel. Mask selection supports drawing and dragging its box or
resize handles.

Interrupted mask gestures must restore the committed selection. A second finger,
`pointercancel`, loss of window focus, or removal of the overlay must end a box
drag without submitting new bounds. Taps and interrupted rectangle draws must
leave the labelmap unchanged.

The `@cornerstonejs/tools` 5.26.0 dependency patch handles native `touchcancel`:
it ends the interrupted interaction using cached touch points, clears press/tap
timers and document listeners, and resets its shared gesture state. The scissors
adapter discards a cancelled end before the base tool can paint, so the next
gesture starts cleanly without committing an interrupted selection.

## Verification matrix

Browser spot checks covered the developer home, a loaded DICOM volume review,
and its Details drawer at 390×844. Automated tests cover tool bindings, slice
scrubbing, drawer rotation, and mask-gesture cancellation. The broader matrix
below and physical-device verification remain pending; these are expected checks,
not a claim that every device has passed.

| Screen class | CSS viewport examples | Main checks |
| --- | --- | --- |
| Small phone | 320×568, 360×640 | Header actions and PHI status fit; all drawer content is reachable; no page-width overflow. |
| Current phone | 390×844, 430×932 | Scroll portrait volume panes; expand and restore each pane; open filters, review actions, Details, and Appearance. |
| Phone landscape | 568×320, 667×375, 844×390 | Keep images usable in short height; reach review actions; scroll overflowing panes; respect notches and bottom inset. |
| iPad and tablet portrait | 768×1024, 820×1180, 1024×1366 | Drawer navigation; touch controls; keyboard focus and dismissal; image resize after drawer changes. |
| iPad and tablet landscape | 1024×768, 1180×820, 1366×1024 | Drawer or desktop panels according to width; two-finger gestures; resize and rotation while a panel is open. |
| Laptop and desktop | 1280×720, 1440×900, 1920×1080 | Side-panel collapse; four-pane view; review actions; mouse and keyboard behavior. |
| Breakpoint boundaries | 600/601, 760/761, 900/901, 1100/1101 pixels wide | No hidden controls, stale open drawer, lost focus, or zero-sized viewport when crossing a breakpoint. |

Repeat the layout checks at all three interface sizes. Include long exam titles,
an active PHI status chip, and both light and dark modes. Exercise volume, stack,
NIfTI, mask creation/review, DICOM review, and tomosynthesis routes. A loaded exam
is necessary to verify Cornerstone gestures and rendering; an empty or failed
backend request only verifies the surrounding interface.

Useful automated checks include drawer focus restoration, Escape/backdrop
closure, reset when returning to desktop width, pointer identity filtering, and
cancellation without committing a selection. DOM tests do not verify CSS layout,
WebGL output, browser gesture arbitration, or Safari safe-area behavior. Confirm
those in a browser and on a touch device, including Safari on iPhone/iPad and a
Chromium browser on Android.
