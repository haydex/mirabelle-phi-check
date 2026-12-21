# IEC Explorer — Implementation Notes

A searchable grid of the review's exams with a thumbnail each, in its own
card under Navigation on every VR route. Thumbnails with text that could be
PHI are flagged. Brought back from the local `all-features-explorers` branch
(commit `923b65a`, which grew out of the `iec-list` queue). This version is
restyled, resizable and faster, and draws NIfTI files too.

**Audience:** developers working on the VR routes or the exam cache.

**Modules:**

| File | Responsibility |
|---|---|
| [src/components/IecExplorer.jsx](../src/components/IecExplorer.jsx) | The card: search, filters, tile sizes, the windowed grid |
| [src/components/IecExplorerContext.js](../src/components/IecExplorerContext.js) | What each route shows in it |
| [src/lib/iecExplorerData.js](../src/lib/iecExplorerData.js) | Tile details (remembered in the browser), thumbnails and why one failed, size estimates |
| [src/lib/thumbnailText.js](../src/lib/thumbnailText.js) | Whether each thumbnail shows text that could be PHI |
| [src/lib/tilePhi.js](../src/lib/tilePhi.js) | A tile's PHI flag: the viewer's check, a head's header, text on the thumbnail |
| [src/lib/niftiThumbnail.js](../src/lib/niftiThumbnail.js) | A NIfTI file's middle slice, read only that far, turned as radiologists read it |
| [src/lib/loadedExams.js](../src/lib/loadedExams.js) | Which exams are wholly in the image cache |
| [src/lib/examDownloads.js](../src/lib/examDownloads.js) | `isExamFile`, for the thumbnails |
| [src/lib/renderImageToCanvas.js](../src/lib/renderImageToCanvas.js) | Draws a DICOM thumbnail (shared with the slice browser) |
| [src/hooks/useExamThumbnail.js](../src/hooks/useExamThumbnail.js), [useFourViews.js](../src/hooks/useFourViews.js) | An exam's picture for whatever shows one: the middle image, then a volume's four views |
| [src/features/explorer/preview/fourViewStore.js](../src/features/explorer/preview/fourViewStore.js) | The four-view pictures made this session, and the queue that makes them |
| [src/features/explorer/preview/fourViewPicture.js](../src/features/explorer/preview/fourViewPicture.js), [solidPicture.js](../src/features/explorer/preview/solidPicture.js) | Draws the four views in one square; the 3D one, a ray a pixel |

The text check reuses the PHI Check's detector
([burnedInText.worker.js](../src/features/phi/burnedInText.worker.js), in a
worker of its own so tiles never wait behind the exam on screen's scan), its
on-device reader (`readTextKind` in
[textReading.js](../src/features/phi/textReading.js)) and its grading
(`LIKELY_SCORE` in [textRegions.js](../src/features/phi/textRegions.js)).

**Wiring.** Each of the four VR routes (DICOM review, Mask, Mask Review,
NIfTI) wraps its page in `IecExplorerContext.Provider` with its list, the
open exam and a select handler. Each page passes `<IecExplorer />` to
`RouteLayout` as `explorer`, and `RouteLayout` puts it in the Navigation card,
under the buttons. Nothing is passed through the VR wrappers or the
exam components, which stay unchanged. A route with no provider has no
explorer.

---

## 1. Where it sits, and why

The explorer is part of the Navigation card, under Previous and Next. Both
answer the same question, which exam to go to next, and a page has both or
neither. The viewer and the right column keep their room.

- **Desktop (wider than 1100 px).** The explorer starts folded: its title
  row, the done count and the progress line under the buttons. Opened (click
  its title), the card shares the column's spare height with Tools, half
  each by default, and Tools scrolls inside if it runs short. The card is one
  of the side panels curators can move and resize
  (`components/PanelDock.jsx`): drag the line under it to change the split,
  or its grip to move it, even to the other column. The fold and the tile
  size are remembered in this browser (`mirabelle.iecExplorer.folded`,
  `.tileSize`), and the card's place and height with the rest of the panel
  layout (`mirabelle.panelLayout`). A layout saved while the explorer was a
  panel of its own gives its height to the Navigation card.
- **Narrow screens (1100 px and below).** The explorer sits in the Tools
  drawer with a grid of its own height (up to 55% of the screen) that scrolls
  inside the drawer. Choosing a tile closes the drawer, as Previous and Next
  do.

## 2. What curators see

- **Tiles.** Each tile shows the middle frame's thumbnail with the id and
  image count over its foot. A status dot sits top left: amber is pending,
  green done, grey skipped. Badges top right mark possible PHI (below), an
  unsubmitted mask selection (brush) and an exam wholly in the cache
  (check). Beneath sit the volume or stack icon, modality and series, and
  the size in memory, with `~` while it is still an estimate.
- **PHI flags** ([lib/tilePhi.js](../src/lib/tilePhi.js)). A tile runs the
  PHI Check's own rules before the exam is opened, and its tooltip gives
  each reason:
  1. **The details**, as the Details panel shows them (`scanDetailRows`):
     Patient ID, Series Description, Body Part Examined, import name and
     path, storage path, download name.
  2. **The file header** of the thumbnail's file, the middle one
     (`scanDicomHeader`, `scanNiftiHeader`): identifiers and free text, and
     the kinds of file that carry burned-in text (a secondary capture, a
     photograph, "Burned In Annotation: YES", an overlay).
  3. **A head's body part**, until the viewer's face check has run: a face
     could be visible, as the viewer's own header note says
     (`headFromBodyPart`). Stacks too: the viewer looks for faces in volumes
     only, but a 2D image, such as a saved 3D rendering, can show one.
  4. **Text on the thumbnail's frame**, checked with the PHI Check's
     detector and read on the curator's machine
     ([lib/thumbnailText.js](../src/lib/thumbnailText.js)). Markers and
     captions read as such (PORTABLE, L, a clock) don't flag it.

  What the curator ruled out before (`phiDecisions`) stays out. Once the
  exam has been opened and the viewer's check is done, its findings replace
  all of these: text on any slice, a face, every file's header, with the
  curator's decisions (`getExamSummary` in
  [phiStore.js](../src/features/phi/phiStore.js), which keeps the last 30
  exams opened this session). A face in a volume whose header doesn't say
  it's a head, and text on its other slices, are only found then.

  The flag is the badge alone, top right: a face for a face, "Tt" for text
  on the image (a tile with both shows both), and "!" when only the details
  or a header are flagged. They're in the slice browser's tones (rose for
  likely, orange for possible), with nothing drawn over the image. A
  **PHI?** toggle, shown once any tile
  is flagged, lists only those. A tile without a flag isn't cleared, and the
  tooltips say to open the exam, where the PHI Check scans every slice.
- **Tile sizes.** Small fits three columns with the id only. Medium fits
  two, with a caption. Large is one column.
- **Title row.** The whole row folds and opens the explorer: its name, done
  out of total, and the arrow at the far end, with a thin progress bar
  beneath. In the Navigation card it has no accent bar of its own.
- **Search and filters.** Search matches id or series. Beside it, a locate
  button scrolls back to the open exam (dimmed while a filter hides it), and
  a Filters button opens a menu
  ([ExplorerFilterMenu.jsx](../src/components/ExplorerFilterMenu.jsx)) with
  the status filter (All, pending, done and skipped with counts; the Mask
  route adds the brush), toggles for PHI?, 3D, Stack and Loaded that combine
  with it, and the tile size. The menu is a popover, so the side panel
  doesn't clip it. The filters that are on show as chips under the search,
  each one pressed to take it off, and their number sits on the Filters
  button. When nothing matches, the grid offers to clear the filters. The
  Explorer page has the room, and keeps every control in view.
- **Opening exams.** Clicking a tile opens that exam. The open exam is
  outlined and kept in view as the curator moves with the arrows. Clicking it
  again does nothing, so its tools aren't reset (on the Mask route a reset
  reloads the exam and wipes a mask just submitted).
- **Status words per route:**
  - DICOM review: Unreviewed is pending, anything else is done.
  - Mask: no masking record or `created` is pending, `skipped` is skipped,
    and everything after a box is submitted is done.
  - Mask Review: `accepted`, `rejected` and `nonmaskable` are done,
    `skipped` is skipped, and everything else, `process-complete` included,
    is pending. The earlier branch counted `process-complete` as done, which
    left a reviewer's whole queue looking finished.
- **NIfTI** tiles show the file's middle slice and its name. The slice is
  the middle one of the file's stored order, turned from the file's own
  orientation (sform, else qform) the way radiologists read it: axial and
  coronal with the patient's right on the left, sagittal with anterior on
  the left, and anterior or superior up. It's windowed to the slice's own
  values, clipped at 0.5% each end. Single-file NIfTI-1 and NIfTI-2 are
  read, in either byte order, as the viewer's loader reads them. The file
  details carry no status, so there are no dots or status filter.
- **A thumbnail that can't be drawn** shows a broken-image icon, and the
  tile's tooltip says why: for NIfTI, the format or the request ("HTTP 404",
  "Unsupported NIfTI data type 1024"); otherwise just that it couldn't be
  drawn, since an error's own words could carry a path. The console has the
  details. It's tried again a minute later.
- **When the list fails to load,** the grid says so quietly. The toast names
  the cause.
- **A volume's picture becomes its four views.** Wherever an exam's picture
  shows (tiles, cards, Navigation's large picture and strip, the title-bar
  strip's hover cards, the history list, search results), a volume's middle
  image is replaced by one square of Axial and 3D over Coronal and Sagittal:
  the viewer's four viewports in the viewer's order
  (`viewportPanes`' `GRID_ORDER`), each flat view cut through the exam's
  middle, the 3D one as the Explorer's preview first shows it (a lit surface
  at the body's threshold; a projection for PT and NM). Stacks, single
  images and exams of fewer than four slices keep the middle image; so does
  a review's cover, which is already four exams in one square. Settings >
  Viewing > **Exam pictures** (`examPictures`: Four views, the default, or
  Middle image) turns it off; it changes at once.

## 3. Speed

- **The exam on screen comes first.** While it downloads, tile details go
  one request at a time (four otherwise), the tiles in view first.
  Thumbnail downloads wait in `lib/examDownloads`' queue behind its frames.
- **The newest tiles in view go first.** Tile details go most recently
  shown first, then the background fill in list order (the first 400 rows).
  Thumbnails go newest request first.
- **No downloads for tiles scrolled past.** A tile asks for its thumbnail
  only after 150 ms on screen. A request still waiting when its tile leaves
  the view is dropped before it downloads. In a synthetic 300-exam fling,
  none of the 154 tiles passed over downloaded a thumbnail.
- **Only the rows in view are rendered,** plus two either side, so a VR with
  thousands of IECs scrolls like one with ten. Nothing renders while the
  card is folded or the column collapsed.
- **Batched updates.** Details are applied once a frame, and tiles are
  memoized with a stable click handler, so a row that resolves re-renders
  only its own tile.
- **Details are remembered between sessions** in `localStorage`
  (`mirabelle.iecExplorer.v1`, up to 5000 rows and sizes), so after a reload
  every tile shows them at once while they refresh. Thumbnails aren't
  stored: they're images of the exam. Up to 2000 are kept in memory for the
  session.
- **The open exam's thumbnail comes first.** It is drawn from the exam's own
  middle slice the moment that slice is in, before the panes are ready, with
  no extra download. An exam's load fetches that slice among its first three
  (a volume) or second (a stack, `fetchOrder` in `engine/dicom/imageId`).
- **NIfTI thumbnails read only to the middle slice.** A .nii.gz can't be read
  from the middle, so the file is streamed, unzipped as it arrives
  (`DecompressionStream`), and the download is stopped once the middle slice
  is in: 8.7 of 16.5 MB for a synthetic 256 × 256 × 200 file. Past 128 MB
  unzipped, a thumbnail shows the last slice within that instead of the
  middle. A NIfTI file is the whole exam, so thumbnails wait until the file
  on screen has downloaded, or for 20 s of its load at most, so a load that
  never reports back can't hold them all. The open file's own thumbnail
  reads it again, to the middle.
- **The text check holds its thumbnail's place in the queue** until it's
  done, so at most three decoded frames wait for it at once. It has a
  detector worker of its own, off the main thread, so it never waits behind
  the exam on screen's scan of every slice.

- **A four-view picture costs a small copy of the exam,** the preview's
  CARD copy: 48 of its slices where the middle image needs one (a NIfTI file
  is read whole). So it is asked for only once the middle image shows, for
  the pictures on screen, two at a time, the last asked for first, and not
  while the exam on screen is downloading (up to 20 s). A picture nobody
  shows any more is given up and carries on from where it stopped when it is
  asked for again. A copy the preview already holds is drawn from at once;
  the exam on screen's slices are read from memory, not downloaded again.
  Only the picture is kept (a JPEG of about 15 to 30 KB, 600 at most): a copy
  made for it is let go of once drawn. Drawing takes about 40 ms and waits
  for an idle moment. The 3D view is worked out in JavaScript, not by a 3D
  pane: a browser allows a handful of WebGL contexts, and the viewer's panes
  need them.

What's still slow: a DICOM thumbnail downloads its exam's whole middle file.
That's small for CT or MR slices, but for single-frame DX or MG, or
multi-frame files, it can be tens of MB. A server-rendered thumbnail endpoint
would remove that cost. Posda already renders projections of each IEC for
Kaleidoscope (`image_equivalence_class_out_image`), but the API doesn't serve
them.

## 4. "Loaded" marks without touching the exam components

`lib/loadedExams` finds an exam in the cache by the names the routes already
give it:

- a volume `dicom-review-<iec>-decimate-<n>`, `mask-<iec>-…` or
  `mask-review-<iec>-…` whose `loadStatus.loaded` is true;
- or a stack whose every frame, listed as `utilities.getIECInfo` lists them,
  is in the image cache.

The explorer checks the open exam every 2 s until it's complete. On each
navigation and load it prunes the exams the cache has evicted. A route that
names its exams otherwise just never shows the mark. NIfTI isn't tracked:
its volumes carry no load status, so a file that failed partway can't be
told from one that loaded.

## 5. PHI

- Thumbnails are `<img>` elements, which Safe Screenshot hides in every
  mode. That covers a four-view picture too, whose 3D view can show a face,
  as the viewer's 3D pane can. The text check still reads the middle image
  only.
- Tiles are buttons, and Safe Screenshot shows button text by default. So
  `safeScreenshotMasks.css` hides `.iec-tile__series`, which is free text
  (series descriptions, NIfTI file names), in every mode. It hides
  `.iec-tile__id` in Hide all and Blur, and shows it in Everything, matching
  how the Navigation card's id is treated. The search box isn't inside a
  label, so its text stays hidden in every mode.
- Console warnings carry only `describeError` output and the exam's id.
- **PHI flags.** What a tile's checks find is kept in memory for the
  session only: text as boxes and grades, never the pixels or the words
  read, which `textReading` weighs and drops; details and header findings
  as the PHI Check keeps them, values included, as phiStore does, and never
  written to the browser's storage. A tile shows and says only what kind of
  thing was found (the rule's title, such as "Series Description"), never a
  value. From the viewer's check it takes only counts, grades and whether a
  face is among them. The body part is remembered with the row's details.
  The checks see one file per exam and miss what the PHI Check misses
  (single characters, faint text), so a tile never says an exam is clean.

## 6. Testing

No automated tests were added. It was checked in a private production build
driven by headless Chrome on synthetic DICOM, with every `/papi` and
`/files` request mocked and everything else blocked. Only numbers and DOM
checks were read: 58 checks across DICOM review (60 exams), a 300-exam
fling, the narrow-screen drawer, a failed list, Mask, Mask Review and NIfTI.

PHI flags and NIfTI thumbnails had 32 more, on invented data only:

- **PHI flags.** 24 made-up 512 × 512 exams: 5 with invented identifiers
  burned in, 2 with captions only (PORTABLE SUPINE), 2 whose body part is
  HEAD, 1 whose middle file says "Burned In Annotation: YES", 1 with an
  invented name and date in its series description, 1 opened exam whose
  invented PHI is on its first file but not its middle one, and 12 clean.
  Before being opened, all 5 were flagged likely, the 2 heads got the face
  badge, and the tag and the series description were flagged from the file
  header and the details, each tooltip saying why. The opened exam was
  flagged by the viewer's scan though its thumbnail is clean, and ruling its
  flags out there (J, then X) cleared the tile. The captions flagged
  nothing, and none of the 12 was flagged. Flagged tiles had no outline and
  nothing over the image. PHI? showed 10 and listed exactly those.
- **NIfTI.** Eight files: a bright bar landed where each file's orientation
  puts it (stored like DICOM, plain RAS, axes swapped, not zipped, and
  NIfTI-2); an int64 file's tile said "No thumbnail: Unsupported NIfTI data
  type 1024"; invented PHI in one file's header description flagged its tile
  before opening, and no other file was flagged (the NIfTI-2 one included);
  the big file's download stopped at 52%; and no thumbnail fetch started
  before the open file had downloaded. With an open file that never finishes
  loading, the others' thumbnails all came about 21 s after opening.

Neither has been checked on real exams. The detector's numbers on real,
public images are in [phi-check.md](phi-check.md).

To check by hand:

1. Open a DICOM review, Mask, Mask Review and NIfTI VR. The explorer sits
   under Navigation, with Tools below.
2. Scroll the grid. Tiles in view fill in first, and the exam on screen
   keeps loading.
3. Click a tile: that exam opens. Click it again: nothing happens.
4. Press Right or Left. The outlined tile follows and stays in view.
5. Drag the line under the card. Reload: the height stays. Fold the card:
   Tools takes the column.
6. Set a status (e.g. Good) and move on. The tile's dot, the count and the
   bar update.
7. Once an exam has loaded, its tile shows the check and its exact size.
8. On the Mask route, draw a selection and move on without submitting. The
   tile shows the brush.
9. Reload. Every tile shows its series and status at once.
10. Scroll a VR with burned-in text, such as radiographs with labels, or
    secondary captures. Their tiles get the badge before they're opened,
    and the tooltip says why; PHI? lists them. Markers and captions don't
    flag a tile.
11. In a VR with head exams, their tiles show the face badge before they're
    opened. Open one: once the viewer's check is done, the tile follows it,
    and ruling a flag out in the viewer clears it from the tile.
12. Open a NIfTI VR. Each tile shows its file's middle slice, the right way
    up, once the file on screen has loaded.
