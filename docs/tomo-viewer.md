# Tomosynthesis Viewer — Implementation Notes

Curators reviewing a digital breast tomosynthesis (DBT) stack can now look
through it in slabs, scan a page of slices at once, see the whole stack in one
picture, and compare it with another series.

**Audience:** developers touching the stack viewer. It builds on the
[stack slice browser](stack-slice-browser.md).

**Modules** (in `src/features/tomo-view/` unless noted):

| File | Responsibility |
|---|---|
| `TomoView.jsx` | The viewer: main pane, plus whichever of the parts below are chosen |
| `TomoControls.jsx` | The Tomosynthesis section of the tools panel |
| `slabImages.js` | Blends slices into slab images, through a Cornerstone image loader |
| `SliceMontage.jsx` | The page of slices |
| `TomoOverview.jsx`, `stackProjection.js` | The whole-stack picture and its depth rail |
| `LinkedSeriesPane.jsx`, `linkableSeries.js` | The second series, and finding one to suggest |
| `grayscaleCanvas.js` | Draws slices on plain canvases, for the montage and overview |
| `tomoHooks.js` | Following a viewport's slice and window, swapping in slabs, linked scrolling |
| `tomoOptions.js` | The choices and their defaults; which exams get the view |
| `src/components/StackViewport.jsx` | Gained `label`, `initialImageIdIndex` and `companion` |
| `src/utilities.js` | `loadStackAlongside`, for the second series |
| `src/features/phi/phiViewportMarks.js` | Shows flags from any slice blended into a slab |

---

## 1. Where it appears

A **Tomo** button in View mode, next to Stack, on the DICOM review routes only.
`isTomoStack` offers it for a stack exam with modality `MG` and more than one
slice. `/iecs/:iec/info` gives the modality but not the SOP class, and DBT's
storage classes use `MG`. A single-slice `MG` is a plain mammogram.

Stack stays the default. Once a curator chooses Tomo, later DBT exams in the queue
open in it (`options.tomoPreferred`), with the same layout, slab and overview
(`options.tomo`). Both survive `resetOptions`. The linked series doesn't: it
belongs to the exam on screen. Switching between Stack and Tomo keeps the slice.

The backend's `volumetric` flag decides whether an exam is a stack at all
(`consistent()` in oneposda's `util/models.py`). It's false for a single file, so a
multi-frame DBT file always arrives here. **DBT stored as separate files that all
have IOP and IPP is flagged volumetric, opens in the 4-pane volume view and isn't
offered Tomo.**

## 2. Design

The main pane is an ordinary `StackViewport` and is the source of truth. The
montage and overview follow its slice (`STACK_NEW_IMAGE`) and window/level
(`VOI_MODIFIED`), and act on it through `viewport.scroll`, like the wheel. So the
slice keys, scrollbar, counter, cine and tools work unchanged, and there's no second
copy of "which slice are we on".

## 3. Slab

Off, MIP, MinIP or Average, from 2 slices to the whole stack, centred on the current
slice and cut short at the ends of the stack. The pane's label names the slices
covered.

Each slab image has its own id, `tomoslab:<stack>/<mode>/<slices>/<centre>`. A
registered image loader blends it from the frames, and a metadata provider answers
for it with the centre frame's metadata. The viewport gets one id per slice, so
`viewport.setStack` is the only change it sees.

- **Why not a volume viewport's slab?** It needs the whole stack as one 3D texture.
  DBT frames are often larger than many GPUs allow for one (2048 is a common limit),
  and their frames don't always carry the geometry a volume needs.
- **Brightest on screen.** On a `MONOCHROME1` image low values display bright, so
  MIP keeps the lowest stored value there, and MinIP the highest.
- **Memory.** Each slab is as large as a frame, so only the last 16 are kept
  (`MAX_SLABS_KEPT`), and the rest are freed as new ones arrive and when the view
  closes. Otherwise a run through the stack would hold another copy of the exam per
  setting, and Cornerstone would evict source frames to make room.
- **Swapping.** `setStack` blanks the pane, so the first slab is blended before it's
  called (`showStack`). It keeps the zoom and pan by itself, and the window is put
  back. Slider moves wait 120 ms, so a drag only asks for where it settles.
- **Failed slices.** A neighbour that can't load is left out of the slab. If the
  centre slice can't load, the slab fails like a plain frame would, because its
  metadata comes from that slice.

## 4. Montage

The main pane narrows, and a grid of 4–25 thin slices replaces the thumbnail column.
The page is derived from the main pane's slice, so anything that moves the slice
turns the page, and turning a page is a scroll by one page. The column count that
gives the largest tiles is worked out from the grid's size.

Tiles aren't Cornerstone viewports, and don't use `renderToCanvasGPU`. Both would
upload a full-size texture per tile, on every move of a window/level drag. Instead
`grayscaleCanvas` shrinks a slice once (each cell averaging the pixels under it, so
small text fades rather than vanishing between samples), then repaints the small copy
through a lookup table built from the viewport's own properties. It implements
linear and sigmoid windows and inversion, and matches the main pane to within one
grey level on an inverted, sigmoid test image.

## 5. Overview

The brightest value at each point through the whole stack, in the main pane's window,
built a slice at a time as frames arrive so the page stays responsive. On its smaller
grid each cell keeps the brightest pixel under it, not an average, so a small bright
mark survives. It also records which slice each value came from, so clicking the
picture goes to that slice.

The rail beside it shows the current slice and the slab's extent. Clicking it goes to
that depth.

## 6. Linked series

A second `StackViewport` with `companion` set: no slice keys, and none of the exam's
PHI marks or ticks. Review decisions and the PHI scan stay with the exam under review.
It has its own window, and takes the same slab as the main pane.

- **Scrolling.** Either pane drives the other, by how far through the stack it is, as
  a thicker breast has more slices. `STACK_VIEWPORT_SCROLL` fires for `scroll()` but
  not `setImageIdIndex()`, so following with the latter stops the panes answering each
  other. "Scroll together" turns it off, to line up two panes by hand.
- **Choosing a series.** No endpoint lists a study's IECs, so `findLinkableSeries`
  combines series in the same frame of reference with the 12 IECs nearest this one in
  the visual review, kept if they're the same patient and modality. That's up to 14
  read requests, only when the Linked layout is open. This is a heuristic, so the panel
  also takes an IEC number. Nothing loads until a series is chosen.
- **Loading.** `loadStackAlongside` keeps both exams' downloads running (the exam on
  screen would otherwise be held), can't evict the exam on screen, and leaves the
  loading indicator to it.
- **Mount with `key={iec}`.** Keeping the component across a change of series renders
  the new IEC with the old frames for a moment, setting up a viewport that's torn down
  at once. The link then touched it, and the throw took down the viewer through the
  error boundary.

## 7. PHI check

The scan reads the frames, as before. A slab carries `slabImageIds`, so a flag on any
slice blended into it is bracketed on the slab, and choosing a flag goes to its slice.
Tiles show the same flag badge as thumbnails.

A slab doesn't replace looking at slices: MinIP and Average can fade burned-in text
that a thin slice shows clearly.

## 8. Speed

Measured on an invented 2394×2850 stack of 40 slices (546 MB), in headless Chrome with
software rendering, so a real GPU's uploads will be faster:

| Work | Time |
|---|---|
| Blend a 5-slice slab | 32 ms |
| Blend a 15-slice slab | 95 ms |
| Blend all 40 slices | 250 ms |
| Scroll to the next 5-slice slab, on screen | about 50 ms |
| Build the overview, in steps | 1.3 s |
| Montage page turn, longest task | 65 ms |
| Montage window change | no task over 50 ms |

Blending runs on the main thread. A thick slab at a high cine speed is where that
would show first.

## 9. Not changed, and known limits

- **Not yet checked on a real DBT exam.** Everything was tested on invented files with
  flat tags and uncompressed pixels. Real enhanced multi-frame files, with per-frame
  functional groups and compression, go through the same frame loading as the Stack
  view but haven't been run through this view.
- The mask and mask review routes, and non-`MG` stacks: no Tomo button.
- Slab thickness is in slices, not millimetres.
- Tiles always show thin slices, and can't be windowed directly. Window on the main
  pane.
- No keyboard shortcuts for the slab or layout.
- The linked pane has no thumbnails of its own, and Linked suggestions depend on the
  heuristic above, which hasn't been checked against real visual reviews.

## 10. Testing

Manual. No automated tests were added.

1. Open a multi-slice `MG` exam in DICOM review. It opens in Stack, with Stack and Tomo
   under View mode. Step to a later slice and press Tomo: it opens on the same slice.
2. Press MIP: the pane's label reads "MIP · slices a–b", and bright marks from those
   slices show together. Scroll with the wheel, the keys and thumbnails. Drag Slab
   thickness. Try MinIP and Average, and Off.
3. Adjust the window and zoom, change the slab, and check they stay.
4. Choose Montage. Click a tile, turn pages with the buttons and the wheel, change
   Slices per page. Window on the main pane: the tiles follow.
5. Turn on Whole stack overview. Click a bright mark: the pane goes to its slice. Click
   the rail.
6. Choose Linked and pick a series, or type an IEC number. Scroll either pane, and both
   move to the same depth. Turn off Scroll together. Press Play: both move.
7. Open an exam with a PHI flag. Scroll a slab onto the flagged slice from a few slices
   away: the bracket appears as the slice enters the slab. Only the main pane has marks.
8. Press Good: the status goes to the exam under review, the next opens in Tomo with
   the same settings, and the linked series is cleared.
9. Open a CT stack and a single-slice mammogram: no Tomo button. Open the same `MG` exam
   on a Mask route: no Tomo button.
