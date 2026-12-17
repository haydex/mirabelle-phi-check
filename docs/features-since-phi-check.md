# Features since the PHI Check started

Work from **4 November 2026** (first PHI Check commit, `1d62d26`) to
**10 December 2026** (`7e0d8cb`): 163 commits.

- **Branches:** `phi-check` (up to 1 Dec, `3738271`) and
  `phi-check-native-renderer`, which continues it. Both are pushed to the private
  repo (`private`), and neither is merged into `main`.
- **Not committed yet:** a separate **Masks** dock panel for the mask box list
  (`MaskBoxPanel.jsx`, plus edits to `panelLayout.js`, `RouteLayout.jsx`,
  `PhiPanel.jsx`, `autoMask.css` and `appearance.js`).

Dates show when each feature was first committed. Later changes are listed with it.

---

## 1. PHI protection

### PHI Check (4 Nov, reworked 8 Nov)
- Scans each exam in the browser as it loads. It flags burned-in text, places
  where a face could show in a head volume, text visible in the 3D view,
  identifiers and free text in DICOM and NIfTI headers, and names and dates in
  file names.
- Flags appear in the PHI Check panel (with crops), as brackets on the 2D panes,
  boxes that turn with the 3D pane, scrollbar ticks, thumbnail badges, Details
  rows and the DICOM dump.
- Keys: **J** goes to the next flag, **X** and **P** decide it, **M** hides the
  marks. Decisions are saved in the browser, hold no PHI, and never change a
  review's status.
- It never says an exam is clean. It reports only what it scanned and found.
- Detector improvements:
  - Text reading, line and shape models, and a patient map (8 Nov).
  - Finds skulls in bent heads, heads cut off above the jaw (from the teeth),
    and stacks cut sideways (8–10 Nov).
  - Reads stitched and soft lettering. A label switch marks text as not PHI
    (12 Nov).
  - Fixed "snowball" text regions that merged look-alikes across slices.
- **PHI? filter** in the slice browser and "Tt" badges on tiles (10 Nov).
- 9 Dec: the header chip and review-bar hint were removed. The panel ring spins
  until the scan reports a percentage.

### PHI detector benchmark (8 Nov)
- Scores the detector on public TCIA MIDI-B matched pairs, which provide real
  ground truth. The repo holds only the scripts; data and results are
  git-ignored.

### Safe Screenshot (8 Nov)
- A camera button with three modes: **Hide all**, **Blur images**, **Everything**.
- Draw, move, resize or delete black boxes by hand, including the automatic ones
  (10 Nov). The sharing bar can be moved.

### PHI leak audit (5–8 Nov)
- Removed an app screenshot that could show PHI. Console logs from connection
  errors keep only an error's type, status and stack.

---

## 2. Masking

- **Mask undo/redo** for the selection box on the Mask page (10 Nov).
- **Auto PHI masks**: PHI Check flags become mask boxes for curators to check,
  remove or add to. Posda stores one box per exam, so **Accept** saves only when
  one box is left (10 Nov).
- **Single | Multi** mask mode. Auto PHI masks needs Multi (24 Nov).
- **Result preview** paints the mask's effect inside the 2D boxes (24 Nov).
- **Per-box colours**: each drawn box gets its own colour on every pane and in
  3D. On a volume, a second rectangle drawn from another pane gives a flat box
  depth (18 Nov).
- **Naming**: boxes are called "Mask 1", "Mask 2" and so on, and can be renamed.
  Each box has hide and bin icons, plus a **Remove all** button. Renames are undo
  steps (24 Nov, renamed from "Box N" on 2 Dec).
- **Drag to move** boxes and their labels. Handles resize them. Boxes can be
  reordered in the list with a grip (3 Dec).
- The submitted mask is called **"Previous mask"** (amber) and no longer
  pre-fills the green selection.
- **Unsaved-work prompt**: the browser asks before a reload or a closed tab
  drops unaccepted mask drafts.
- **Mask | Review switch**: an always-visible switch on mask pages (since 16 Dec
  one pill with a sliding knob, pink on Mask and blue on Review), plus a
  *Review mask* link in the header (12–18 Nov).
- Fixes:
  - Stack masks use Imager Pixel Spacing when a header has both spacings, so
    the blackout on magnification mammograms lands where the box was drawn
    (18 Nov).
  - A drawn rectangle no longer keeps following the pointer after the mouse
    button is released (2 Dec).
- **In progress (uncommitted):** the box list moves into its own **Masks** dock
  panel.

---

## 3. Viewers and rendering

### Native renderer (1–3 Dec)
- Mirabelle's own WebGL 2 engine (`src/engine`). Choose it under
  **Settings > Viewing > Viewer**: Native or Cornerstone.
- It reads:
  - Uncompressed and RLE DICOM, multi-frame files, and single-file, colour and
    unplaced volumes.
  - Compressed DICOM: JPEG, JPEG-LS, JPEG 2000, HTJ2K and JPEG XL, decoded in
    workers with `dcmjs-codecs`.
  - **Video**: H.264 and HEVC through WebCodecs, MPEG-2 through an FFmpeg
    WebAssembly build kept in `vendor/libav`, plus MP4, transport-stream and
    bare-stream wrappers, with interlaced fields joined.
  - **SEG** exams, with a fast direct bit reader and 3D shapes built in a worker.
- Every page runs on it, including the PHI Check, thumbnails, view memory and
  Safe Screenshot.
- When Native is chosen, Cornerstone shuts down and frees its memory.
- Each pane's name carries a tag, green "Native" or amber "Cornerstone".
- Switching the Viewer setting reopens the exam on screen.
- Memory and speed: slices are no longer held three times (SEG exam 344 → 144 MB),
  the 3D pane takes longer ray steps through see-through looks, and segments no
  longer dim as the view refines.

### Cornerstone 3.33.5 → 5.26.0 (2 Dec)
- vtk.js 32 → 36. The fixes were for behaviour that changed while names stayed
  the same: 3D mask boxes, preset names, SEG segment gaps and missing Pixel
  Spacing.

### Other viewers
- **Tomography (DBT) viewer** (8 Nov). Tested on invented data only.
- **SEG Segments panel**: show or hide, "only this one", colour, go to, and
  remove/restore per segment. The body opens **faded**, so segments show
  through in 3D (28 Nov).
- **3D layer presets**: clothes, hair, muscle and skeleton.

### Exam speed (3 Dec)
- Coming back to an exam joins a load that is still running instead of
  restarting it.
- The cache no longer evicts held exams to make room based on a guessed exam size.
- A held exam's 3D texture is kept, so the 3D pane shows at once on return.
- The load percentage shows as soon as an exam is reopened.
- The 3D view no longer jumps when its pane is resized (24 Nov).

---

## 4. Viewports and panes

- **Viewports button**: choose which panes a volume opens with (10 Nov).
- **Arrange viewports by dragging**: drag a pane's name to move or swap it, and
  drag the line between panes to resize them (25 Nov).
- **Active viewport** setting. Exams open with the 3D pane active (3 Dec).
- **Per-exam view memory**: each exam keeps its own view, layout and full-size
  pane, and **Reset** restores the default (10–12 Nov). Each pane's slice
  survives Reload and a change of Viewer (3 Dec).
- **Pane corner buttons**: fit to screen, camera reset, and turn/pause for the
  self-turning 3D pane (12 Nov).
- **Slice hover strip**: hovering over the pane scrollbar shows slice
  thumbnails, and clicking one jumps to it. The strip can be dragged wider or
  narrower (12 and 24 Nov).
- **Lazy slice thumbnails**: the nearest slices render first and far ones are
  emptied. The default height is 180 px.
- The right mouse button pans instead of zooming (12 Nov).

---

## 5. Navigation and reviews

- **IEC Explorer**: a thumbnail grid of a visual review's IECs, with PHI text
  flags (8 Nov). Since 9 Dec it lives in the Navigation card, folded by default.
  An **order** button sorts the grid by review order, recently opened, recently
  reviewed, or size; Previous and Next keep the review's order. Each picture
  shows the exam's size in memory (16 Dec).
- **Explorer page** (`/explore`): a library, a review grid and a 3D preview
  (12 Nov).
- **VR resume**: a VR reopens at the last exam. Adds **First** and **Last**
  buttons (Shift+←/→) (12 Nov).
- **VR slideshow**: Play/Pause between Previous and Next, starting paused,
  shortcut **Shift+P**. Adds a *Move on while loading* option (25 Nov, 9 Dec).
- **Title-bar filters + search**: filters sit inline in the title bar.
  **Ctrl/⌘K** searches exams, tools, settings and help (16 Nov).
- In Full screen, exam navigation moves into the title bar (28 Nov).
- The title bar's **strip of exam numbers** has every exam in the review: scroll
  it with the wheel or a trackpad, click a number to open it, and point at one
  to see its picture, place and status (16 Dec).
- **Navigation layout: Search first**, and the **exam list track**: an
  "Exam N of M" bar coloured by each exam's status. Scrub, click or use the
  wheel on it (9 Dec).
- **Navigation layout: Exam slider**, the default: the exam slider sits in
  the Navigation box, the IEC Explorer under it. Browsers that saved another
  layout move to it once; a choice made since is kept (15 Dec).
- **Navigation pictures** (*Appearance*): **Large picture**, the default, shows
  the open exam with its number and its review's on it, and its place in the
  list in the upper left corner; **Film strip** leaves it out. Both have
  a **strip of all the review's exams**, each with its place in the list and its
  number, to scroll through and open from (15 Dec).
- **Search from the numbers**: the exam number in Navigation finds exams by
  number, place in the list or series, and the review number finds reviews
  opened lately, or any by its number. What is open stays named under the
  field (15 Dec).
- A **share** button in Navigation with the page's address to copy (15 Dec).
- **DICOM dump**: the Details panel opens the full dump in a modal, and the
  dump page now scrolls to the end (25 Nov, 4 Dec).

---

## 6. Workspace shell

- **Movable panels**: drag side panels between columns, reorder and resize them
  (8 Nov).
- **Focus mode / Full screen**: five styles. **Dock** is the default (24 Nov).
  Panels fold into icon rails, and Auto-hide has edge tabs.
- **Keyboard shortcuts**: a shortcut catalog, a **?** sheet and key hints on
  tooltips (10 Nov).
- **Tools** grouped into foldable sections, with Reset controls (10 Nov).
- **Fit levels + Simple layout**: bars drop labels step by step instead of
  overflowing. *Appearance > Layout: Simple* hides secondary items (18 Nov).
- **Settings dialog** (title-bar gear): tool defaults, each lasting for this
  exam or the whole review. Has a search field that highlights and scrolls to
  matches (24 Nov, 1 Dec, 9 Dec).
- **Saved setups**: save theme, layout and settings by name, and export or
  import them as `.json`. Your export is the built-in **"Mirabelle default"**
  (8–9 Dec).
- **Movable dialogs**: four dialogs can be dragged and resized, over a blurred
  background (9 Dec).
- **Activity log** (formerly the notifications bell): collects every toast,
  banner, pane note and error page (8–9 Dec).
- **Server status** (title bar): whether Posda and its database answer, and
  how the Masker is doing on the review on screen: waiting, being masked,
  failed, or possibly stuck. Checked every minute while the curator is active.
  The Masker doesn't report its own state, so it is judged by the review's
  exams (15 Dec). The button is a ring beside the Memory ones: how quickly
  Posda answers, or what is wrong. On hover, a card shows the way from you to
  Posda to the Masker, the last 30 checks and *Check now*; a click opens the
  same with every detail (16 Dec).
- **Hidden sides**: the title bar, the side panels and the review actions can
  each be hidden, or all at once (`\`). Their buttons then float over the images
  as in Full screen's Dock style. Settings > Panels says what starts hidden
  (16 Dec).
- **Floating bars**: their color, opacity, blur, reflection and refraction, with
  four ready-made looks from Solid to Liquid glass (16 Dec).
- **Mirabelle Info** card: its own dock panel, resizable, shown as an icon row
  when folded (9 Dec).
- **Panel scrolling**: panels fade where content continues, round up/down
  arrows, and *Scroll bars: Always* by default (8–9 Dec).

---

## 7. Appearance

- Theme and colours, with a viewport background of **Black / Blend / Custom**
  for 2D and 3D (8 Nov, 2 Dec).
- **Motion layer**: all interface motion lives in one file (`src/motion.css`),
  scaled by `--motion-scale`. It never moves images or masks (8 Nov).
- **Borders**: a 0–100% opacity slider. Sliders are restyled with round ends
  (1 Dec).
- **Viewport outlines**: pane and container borders, active pane outline, image
  frame outline and corners, and the colour behind viewports, each with custom
  colour and thickness (2–3 Dec).
- **Navigation panel** colour and text colour/weight, and **renderer tag**
  styling (3 Dec).
- **Panel colors**: a tint per side panel, with strength, items, outline and
  title options (9 Dec).
- **Theme radius tokens**: corners come from panel, group, control and small
  tokens. Chosen items are shown with a fill, not an outline (9 Dec).
- **Floating layers** (menus, modals, popovers) always cast a shadow (9 Dec).
- **Glass style**: Apple-style frosted panels, with side panels in menus. Off
  by default (10 Dec).

---

## 8. Connection, sign-in and memory

- **Connection errors**: sign-in, VPN and Posda-down pages, plus a slim, neutral
  banner that floats over the page. The connection page rechecks Posda every
  10 s (8 Nov → 8 Dec).
- **In-app sign-in** screen and an account pill with **Sign out** (24 Nov).
- **Memory panel**: an exam memory limit (Low by default) with three switches,
  counted against the whole tab (12 Nov).
  - **Graphics** tab: frame time with ratings (4 Dec).
  - **Network** tab and coloured rings: speed and health, taken only from the
    app's own Posda requests, with no test download (9 Dec).
  - The title-bar Memory button shows the same measures in a hover card.

---

## 9. Home page and brand

- **Logo**: the three-plum "Cluster, stem" mark with a Lexend wordmark
  (16 Nov). It has no face. Full screen shows only the plums.
- **Home anatomy figure**: a Z-Anatomy skeleton (CC BY-SA 4.0), with a light
  mode that drops the glows (8 Nov).
- **Workflow tiles** with X-ray/CT-style scans of the model (12 Nov).
- **Footer**: an inline UAMS logo and an about section (24 Nov).
- **Curator assistant**: your 3D plum model (three.js). It can be dragged,
  turned, resized, reset and hidden (8 and 28 Nov).

---

## 10. Maintenance

- CI moved to `actions/checkout` v7. Tests updated for the current app and
  Node 24. Lint errors cleared (28 Nov).
- The source map and docs were updated for the native engine and Cornerstone
  5.26.0.

---

## Checked only on invented data

These have not been checked on real exams:

- PHI Check thresholds are tuned on synthetic images plus the public TCIA
  benchmark.
- IEC Explorer, the Tomo viewer and Auto PHI masks were tested on invented data
  or a mocked backend.
- The native video decoding (H.264, HEVC, MPEG-2) was checked on conformance
  streams and invented videos only.
- You have not yet seen the Glass style, the exam list track, the Activity log
  sources or the DICOM dump modal running.
