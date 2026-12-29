# Explorer — Implementation Notes

A way to start from the images instead of a link. The Explorer lists the
reviews and exams it can find; curators search and filter them, preview an
exam in 3D without opening it, open it in the right viewer, and come back to
where they were with the viewer's **Close** button.

It was added on 2026-11-11. The same day it gained the viewer's shortcuts
and a 3D preview, and was then made quieter: the curators found the
panel-heavy version messy and repetitive, and wanted more of the images. Each
fact now shows in one place, the pictures take most of the page, and every
colour comes from the theme, so light and dark follow Appearance.

**Routes:**

| Address | Page |
|---|---|
| `/explore` | The library: reviews and exams to search and open |
| `/explore/dicom/:vr` | One DICOM review as a workspace (the Review tab) |
| `/explore/dicom/:vr/mask`, `/check` | The same review's exams flagged for masking |
| `/explore/nifti/:vr` | One NIfTI review's files |

**Modules:**

| File | Responsibility |
|---|---|
| [src/features/explorer/ExplorerLibrary.jsx](../src/features/explorer/ExplorerLibrary.jsx) | The library page: which list, which format, search, number lookup |
| [src/features/explorer/ExplorerReview.jsx](../src/features/explorer/ExplorerReview.jsx) | One review: the three columns, the tabs, the chosen exam, the page's keys |
| [src/features/explorer/ExamFacts.jsx](../src/features/explorer/ExamFacts.jsx) | What is known of the chosen exam, under its preview, and its Open button |
| [src/features/explorer/PreviewFrame.jsx](../src/features/explorer/PreviewFrame.jsx) | Where the preview shows, as Settings says: in the page or floating |
| [src/features/explorer/DockedPreview.jsx](../src/features/explorer/DockedPreview.jsx) | The preview as a column of the page (the default): the images make room for it |
| [src/features/explorer/FloatingPreview.jsx](../src/features/explorer/FloatingPreview.jsx) | The preview as a window floating over the page: dragged, resized |
| [src/features/explorer/PreviewBar.jsx](../src/features/explorer/PreviewBar.jsx) | The bar over both: size and close |
| [src/features/explorer/preview/ExamPreview.jsx](../src/features/explorer/preview/ExamPreview.jsx) | The Preview panel: the 3D picture, the slices, their controls and keys |
| [src/features/explorer/preview/previewVolume.js](../src/features/explorer/preview/previewVolume.js) | The reduced copy of an exam the preview draws |
| [src/features/explorer/preview/previewRenderer.js](../src/features/explorer/preview/previewRenderer.js) | Which renderer draws the 3D: the one Settings > Viewing > Viewer names |
| [src/features/explorer/preview/nativePreview.js](../src/features/explorer/preview/nativePreview.js) | The 3D drawn by the Native renderer (a pane of engine/volume3d) |
| [src/features/explorer/preview/cornerstonePreview.js](../src/features/explorer/preview/cornerstonePreview.js) | The 3D drawn by Cornerstone (a 3D viewport and a volume made in memory) |
| [src/features/explorer/preview/previewScene.js](../src/features/explorer/preview/previewScene.js) | What both renderers share: the looks, the starting view, turning, the lines over the picture, a SEG's surfaces |
| [src/features/explorer/preview/PreviewPlanes.jsx](../src/features/explorer/preview/PreviewPlanes.jsx) | The three flat views under the 3D, and their crosshair |
| [src/features/explorer/preview/planeGeometry.js](../src/features/explorer/preview/planeGeometry.js) | Which copy axis each flat view cuts, and where things land in it |
| [src/features/explorer/preview/previewMarks.js](../src/features/explorer/preview/previewMarks.js) | The boxes over the exam: previous mask, unsaved mask, PHI found |
| [src/features/explorer/preview/previewSegments.js](../src/features/explorer/preview/previewSegments.js) | A SEG's segments on the copy, and which series a SEG is shown over |
| [src/features/explorer/LibraryPreview.jsx](../src/features/explorer/LibraryPreview.jsx) | The library page's preview of the chosen card |
| [src/features/explorer/libraryChoice.js](../src/features/explorer/libraryChoice.js) | Which card is chosen on the library and the home page, and what a click on a card does |
| [src/features/explorer/CardSizeControl.jsx](../src/features/explorer/CardSizeControl.jsx), [cardSize.js](../src/features/explorer/cardSize.js) | The cards' thumbnail size on the library and the home page |
| [src/features/explorer/preview/CardHover3D.jsx](../src/features/explorer/preview/CardHover3D.jsx) | A card's picture turning in 3D under the pointer, and the lists' "3D" switch |
| [src/features/explorer/preview/cards3d.js](../src/features/explorer/preview/cards3d.js) | Which lists' cards turn in 3D, and which one card is turning |
| [src/features/explorer/PlaceCard.jsx](../src/features/explorer/PlaceCard.jsx) | A review or exam as a card with pictures and counts |
| [src/features/explorer/Segmented.jsx](../src/features/explorer/Segmented.jsx) | Choices drawn as one control (tabs, lists, 3D or slices) |
| [src/features/explorer/ExplorerCloseButton.jsx](../src/features/explorer/ExplorerCloseButton.jsx) | The viewer's way back, in the header |
| [src/features/explorer/explorerPlaces.js](../src/features/explorer/explorerPlaces.js) | What a "place" is, and its Explorer and viewer addresses |
| [src/features/explorer/reviewDirectory.js](../src/features/explorer/reviewDirectory.js) | Everything asked of Posda: open reviews, lists, counts, activity names, lookups |
| [src/features/explorer/requestTurns.js](../src/features/explorer/requestTurns.js) | Sends those requests a few at a time |
| [src/features/explorer/recentPlaces.js](../src/features/explorer/recentPlaces.js) | What this browser opened lately |
| [src/features/explorer/explorerReturn.js](../src/features/explorer/explorerReturn.js) | Where Close goes back to |
| [src/components/IecExplorer.jsx](../src/components/IecExplorer.jsx) | The grid itself, shared with the side panel (`layout="page"`) |
| [src/components/useGridKeys.js](../src/components/useGridKeys.js) | The grid's keyboard, when it is the page |
| [src/components/ModalityChip.jsx](../src/components/ModalityChip.jsx) | A modality in its colour, and the colour of each kind of scan |

The grid on a review's page is the IEC Explorer's own component
([iec-explorer.md](iec-explorer.md)), so its thumbnails, PHI flags, status
dots and filters are the same code in both places. The page passes
`layout="page"`, which changes these things: columns fit the width, the gap
is wider, the card's own title and fold are left out, the search and filters
are remembered for the session under `memoryKey`, a click opens an exam
(`onOpen`), the button in a tile's corner previews it (`onPreview`), and the
keyboard moves the choice along the grid (`onSelect`).

---

## 1. Where the list comes from

Posda has no list of everything. `GET /papi/v1/visualreviews/`,
`/iecs/`, `/files/`, `/series/`, `/studies/` and `/masking/` all answer "not
allowed". So the library is put together from what can be asked:

1. **In progress on Posda.**
   `GET /papi/v1/vrstatus/find_vr_ready_to_begin_status_updates` returns the
   DICOM reviews Posda still tracks as unfinished. It is the list Posda's own
   status job walks, and reading it changes nothing. On production it
   returned 1,224 reviews on 2026-11-11, so the list shows 24 cards and adds
   48 at a time. Newest first.
2. **Recent.** Every review or exam opened in a viewer in this browser,
   however the curator got there (`useRecordVisitedPlaces` in `AppLayout`).
   Newest first, 48 at most.
3. **Examples.** The home page's example links
   ([workflows.js](../src/features/home-workflows/workflows.js)), one card per
   review or exam.
4. **A number typed into the search box.** Looked up as a DICOM review
   (`/visualreviews/:n`), a NIfTI review (`/nifti/visualreview/:n`), an IEC
   (`/iecs/:n/info`) and a NIfTI file (`/nifti/:n`). Each kind is numbered
   apart, so one number can name several. An IEC's answer says which review
   it belongs to, so its review is offered too, opening with that exam
   chosen (`?exam=`).
5. **Largest.** DICOM reviews ordered by the biggest exam known in each
   ([largestExams.js](../src/features/explorer/largestExams.js)). Posda has
   no call that ranks reviews or exams by size, and tells one exam's image
   count per request (`/iecs/:n/info`), so the list is put together from:
   - what this browser already remembers of the exams it has shown (the IEC
     Explorer's remembered rows and measured sizes), read each time the
     library opens, with no request;
   - a search the curator starts from the list ("Look through N reviews in
     progress"). For each review in progress it asks
     `GET /visualreviews/:vr/iecs`, then `/iecs/:n/info` for up to 8 exams
     spread evenly across the review, and `/iecs/:n/frames` for those of 16
     files or fewer (a tomosynthesis exam is a few files of many frames).
     That is 9 to 17 requests a review, one review at a time, behind
     everything else the Explorer asks for, left out of the window's
     progress line, and paused while an exam loads. It carries on across the
     Explorer's pages until it is through or stopped, and never asks about a
     review twice: what it found is kept in the browser.

   So a review's biggest exam is the biggest one **seen**: the search looks
   at a sample, and a single huge exam among small ones can be missed until
   that review is opened. A size is the exam's size in memory once loaded:
   measured where its picture has been drawn or the exam opened, otherwise
   its number of images times a usual image of its modality
   (`sizeToOrderBy` in
   [explorerOrder.js](../src/components/explorerOrder.js)), and shown with a
   "~" until the exam has been loaded. One endpoint on Posda that ranks
   reviews by their exams' file sizes would replace the search.

**What can't be listed today:**

- Reviews that Posda no longer tracks (finished ones), unless this browser
  opened them or the curator types the number.
- NIfTI reviews. There is no list of them, and `/nifti/visualreview/:n`
  returns only the files nobody has rated yet. A NIfTI review with nothing
  left to rate looks the same as one that doesn't exist.
- Which reviews have exams flagged for masking, without opening each.

One endpoint on Posda would close all three: a list of reviews (DICOM and
NIfTI) with their activity and counts. Only
[reviewDirectory.js](../src/features/explorer/reviewDirectory.js) would need to
change to use it.

> **Never call** `/vrstatus/update_activity_status/...` or
> `/vrstatus/finish_activity_status/...`. They are GET requests that write.
> The Explorer uses only `find_vr_ready_to_begin_status_updates` from that
> router.

## 2. What curators see

The pictures are the point: one row of choices at the top, the pictures
under it, one line of key hints at the foot, and the preview as the only
panel. Each fact shows once. Around the pictures, each kind of thing has an
icon and a colour of its own (section 5).

**The library (`/explore`).**

- One row: a search box (`/` goes to it), which list to show (All, Recent,
  In progress, Examples; keys 1 to 4; Favorites and Largest have no key) and
  the format (All formats, DICOM, NIfTI; F goes to the next). Each choice has its icon. Words match a
  place's number, its kind and, for DICOM reviews, the name of the Posda
  activity it was scheduled from. Every word has to match.
- **The head** ([ExplorerIntro.jsx](../src/features/explorer/ExplorerIntro.jsx)),
  first in the list, so it scrolls away with the cards: the home page's
  picture of the Explorer, "Find › Look in 3D › Open in the viewer", and
  **Resume**, which goes straight into the viewer at the place opened last
  (Shift+Enter). It is not shown while searching.
- Sections under a heading with the list's icon, its name and a count. A
  click on the heading folds the list (for this visit).
- The arrow keys move from card to card, across sections; Home and End go
  to the first and last; Enter opens the card
  ([useCardKeys.js](../src/features/explorer/useCardKeys.js)).
- When nothing matches: a message with **Clear the search**.
- **VRs with the largest exams**, after "In progress on Posda": a card per
  review, biggest exam first. Its line says that exam's size, image count
  and number ("~920 MB · 1,840 images · IEC 4411"), and the card opens the
  review with that exam chosen. Above the cards, one sentence offers the
  search for more, or says how far it is ("Looking through Posda's reviews:
  312 of 1,224") with **Stop**. The home page's Explorer box shows the
  same list as "Largest exams", first of its lists: one row of cards, or
  the offer to search while none are known.
  The box's lists can be put in any order by dragging a list's heading
  onto another list (`mirabelle.homeExplorer.listOrder`, part of a saved
  setup); what a typed number finds stays first.
- A card per review: four of its exams spread over its list, as large as
  the card allows (a 4:3 cover, two by two, each picture filling its cell),
  then "VR 59", how many are reviewed out of how many ("12 / 60"), and one
  line: its activity's name. A green line along the foot of the pictures is
  the share reviewed, and a green tick on the pictures' corner says every
  exam is reviewed. Before the number, an icon in the format's colour says
  whether it is a review or one exam. A NIfTI review, or one opened on a
  masking tab, has a tag with that icon and colour. With the pointer or the
  keyboard on a card, an arrow on its corner says where it leads. A card
  for a single exam shows its picture whole, its modality and its series.
- A review's card opens the review's page. An exam's card opens its viewer.

**A review (`/explore/dicom/:vr`).**

- **The top row**: "← Explorer" back to the library, "VR 9" with an icon in
  its format's colour and its activity's name, the workflow tabs
  (**Review**, and **Mask** and **Check masks** with how many exams are
  flagged for masking; each has its icon, and the chosen one its colour),
  and **Resume** (or **Start**) to open the
  viewer at the exam last open there. On the Review tab the row's bottom
  line fills in green with the share reviewed; its tooltip gives the
  numbers.
- **The grid**, across the page, with the IEC Explorer's search, status
  filter (whose counts are the review's progress), PHI?, 3D, Stack and
  Loaded toggles and three tile sizes. A tile is its picture, its number and
  status dot on it, and one line under it: the modality in its colour and
  the series. The chosen tile is outlined.
- **The preview**, once asked for with a tile's corner button. Settings > Viewing >
  **Explorer preview** says where, here, in the library and on the home page
  (`explorerPreviewPlace`, read by `usePreviewFloats`):
  - **In the page** (the default): a column at the right. The images move
    over to make room, so it covers none of them
    ([DockedPreview.jsx](../src/features/explorer/DockedPreview.jsx)).
  - **Floating window**: over the page, which keeps its whole width. Dragged
    by its bar, resized from its corner, and put back where it was left
    (`explorerPreview` in `mirabelle.dialogs`,
    [FloatingPreview.jsx](../src/features/explorer/FloatingPreview.jsx)).

  Its bar has the larger or smaller size (E) and close. Inside: the picture first,
  then a row with 3D or Slices and Surface or MIP, one slider, and what is
  known of the exam (number and status, modality and series, then volume or
  stack, images, body part and size, each with its icon), then **Open in
  the viewer**, which stays at the preview's foot while the preview scrolls.
  Any PHI signs float over the foot of the picture, in the PHI Check's
  tones; a click on them opens the exam in the viewer, whose check lists
  each flag. Turn, reset and
  colours sit over the picture's corner and show when the pointer is on it.
  `]` closes the preview and brings the same exam's back.

**Opening and previewing.** The button in a tile's top right corner chooses
it and shows its preview, which then follows the arrow keys until it is
closed. A click on the tile, Enter, or the preview's Open button opens it in the
tab's viewer (`/review/dicom/vr/…`, `/mask/vr/…`, `/mask/review/vr/…` or
`/review/nifti/vr/…`), where Next and Previous work as usual.

**Coming back.** The viewer's header gets a **Close** button, last in the
row (Shift+X). It shows on the exam opened from the Explorer and on the rest
of that review's exams, and nowhere else: a review opened from a Posda link
has none, unless that same review was opened from the Explorer earlier in the
same tab. It returns to the Explorer page the exam was opened from, where:

- the search and filters are as they were left;
- the exam the curator was on (after any Next and Previous) is the one
  chosen, and scrolled into view (`lastExamId` in
  [lastExamInVr.js](../src/lib/lastExamInVr.js));
- that exam's row and the review's counts are asked for again, since it was
  probably just rated.

Close leaves the exam as Next or the logo would: nothing is saved or
discarded by it. The browser's Back button works too.

**The home page** has a second button in the hero, **Explore images**, beside
"Choose a workflow". Each IEC's card there (Recent images, and a number
looked up) ends in two buttons, **Review** and **Mask**
([ExamSteps.jsx](../src/features/explorer/ExamSteps.jsx)): the exam opens in
DICOM review or in masking. A click elsewhere on the card still opens it
where it was last open. An exam opens inside its visual review whenever it has
one, also on Mask when it isn't flagged for masking: the review's mask list
leaves it out, and Next goes to the first exam on the list
([examInReview.js](../src/lib/examInReview.js)). An exam with no review opens on
its own. Its Navigation panel has no Previous and Next, but the visual review
and exam numbers can still be typed there.

### Favorites

Every exam's picture has a star: on the home page's and the library's cards, on
the tiles of a review's grid, and on the Navigation panel's thumbnails. The
title bar has one for the exam on screen, in the bar on every exam page
("Favorite" in Settings > Title bar and rail moves or hides it). A starred exam is listed under **Favorites**
on the home page and in the library, and a review's grid can show only its
favorites (Filters > Show only). Reviews have no star.

On an exam page the star is also on the Navigation panel's large picture, and
a favorite is marked with a small star on the title bar's strip of numbers, on
the hover cards and in the list of exams visited. The title bar's **Favorites**
button ([FavoritesMenu.jsx](../src/features/explorer/FavoritesMenu.jsx)), on
every page, lists every favorite: a row opens one, its star takes it off the
list, and Previous and Next at the head step through the favorites alone,
wherever each one is. On an exam page the list also stars the exam on screen.
In a review, "Walk only this review's favorites" turns the grid's Favorites
filter on from there, so Next, Previous and the strips keep to that review's
favorites.

The same filter is a **Favorites** switch in the title bar's exam filters, and
the home page's Explorer box has a **Favorites** filter beside When that keeps
only the starred exams. No star is yellow: a favorite's star is filled, in the
ink of what it is on.

The list is kept in this browser only
([favoritePlaces.js](../src/features/explorer/favoritePlaces.js)): exam and
review numbers from the address, on a key of its own, so it is never part of a
saved setup. An exam is a favorite in every workflow, and one starred inside a
review reopens in that review.

## 3. The 3D preview

A tile's corner button shows that exam in the preview without opening it.

- **3D.** Drag to turn, scroll to zoom, right-drag to move. Two looks:
  **Surface** (a shaded surface where values reach a threshold, with a
  slider; a CT's is in Hounsfield units, with **Skin** and **Bone** in
  place of the slider's name) and **MIP** (the brightest value along each
  line of sight, with a brightness slider). Over the picture's corner: turn
  by itself, reset the view, and the colours (a dot of the set in use; a
  click takes the next of four). Letters at the picture's edges say which
  way the patient faces (R, L, A, P, S, I). A tag after "Surface" or "MIP"
  says which renderer draws it, **Native** or **Cornerstone 5.26.0**, as on
  the viewer's panes.
- **Slices.** The same slices, to leaf through with the slider, the wheel or
  Shift+↑/↓. A stack of separate images (a radiograph, a screen capture)
  has only this view.
- **Flat views.** Under the picture, Axial, Coronal and Sagittal in a row,
  each with the other two cuts as coloured lines (red, green, blue). A press
  moves the crosshair; a press near one line moves only that line; the
  wheel steps through a view's own cuts. The cuts show in 3D as frames.
- **What lies over the exam**, in the flat views and as outlines in 3D:
  the **Previous mask** (amber, from Posda's masking record), an
  **Unsaved mask** (dashed, a draft in this browser), **PHI found** (boxes
  from a PHI check run in this tab), and a SEG's **Segments**. A chip for
  each kind under the views hides or shows it, remembered in the browser.
- **In the library and on the home page.** A click on an exam card, or Enter,
  opens it in its viewer. The button in the card's top right corner previews
  it instead.
  Each page keeps its own choice for the visit (libraryChoice.js).
- **Thumbnail size.** Small, medium (the default) or large cards, from three
  buttons in the library's header and at the end of the home page's search
  row. One choice for both pages, kept in the browser
  (`mirabelle.explorerCardSize`, in saved setups). The home page shows one
  full row of a list: 6, 4 or 3 cards. A review's grid has its own sizes.
- **Cards that turn in 3D.** A **3D** switch over each list of cards (the
  home page's Recent images, the library's header, a review's grid toolbar)
  makes an exam's card turn in 3D once the pointer has rested on it for
  about half a second: a small copy (48 slices, 112 voxels across) drawn
  with the preview's own look and colours, by the same renderer, whose tag
  shows over the card's top. A drag turns it and chooses
  nothing. Only one card turns at a time, and a stack of separate images
  keeps its picture. Each switch is off until turned on, and kept in the
  browser (`mirabelle.explorerCards3d`, in saved setups).

**Sharper copy.** Once a DICOM volume's quick copy is whole, a denser one
(up to 160 slices, 256 voxels across, no slice pictures) loads behind it,
with a thin bar while it does, and takes its place only when complete. The
view, crosshair and boxes are kept: they are held as shares of the scan's
extent, not voxels. NIfTI keeps the quick copy.

**Copies kept.** The last copies made stay in memory, up to 160 MB together
(about three exams' quick and sharp copies), least recently shown going
first (`keptCopies` in
[previewVolume.js](../src/features/explorer/preview/previewVolume.js)).
Back on such an exam its preview shows at once, with no download. A copy
left half made when another exam was chosen carries on from the slices it
had. Card copies are kept the same way.

**SEG.** A SEG exam is shown over the series it was drawn on (the first
other series in its frame of reference, as the viewer picks it); an image
exam is shown with the first SEG beside it. Segments are placed by where
each SEG frame lies in the patient, so a reduced copy, or a SEG of another
size, still gets them on the right slices. In 3D the segments are solid in
their own colours with the body faded over them; in MIP the first one a
line passes tints it. Only uncompressed SEGs, a bit or a byte a voxel, are
read; others show without segments (the viewer still shows them). Segment
names are not shown: they are free text.

**How it's made.** [previewVolume.js](../src/features/explorer/preview/previewVolume.js)
builds a reduced copy of the exam: up to 72 of its slices, evenly spaced,
each shrunk to 144 voxels across.

- **DICOM**: the slices are decoded by Cornerstone's own loader, as
  thumbnails are, four at a time, the middle first and then the middles of
  the halves, so the whole shape shows at once and sharpens. Each decoded
  slice is dropped from the image cache once it has been shrunk (unless an
  exam opened this session owns it), so previews don't eat the exam cache's
  budget. Slice positions and directions come from the files, which is what
  makes the letters at the edges true.
- **NIfTI**: `streamNiftiSlices` in
  [niftiThumbnail.js](../src/lib/niftiThumbnail.js) streams the whole file,
  unzipping as it arrives, keeps the slices wanted and lets the rest go. The
  download is the whole file; memory stays small.
- A load starts once a tile has stayed chosen for a third of a second, and
  is stopped when another is chosen.
- The download queue ([examDownloads.js](../src/lib/examDownloads.js)) holds
  files of exams the curator has left. `allowPreviewDownloads` lets the
  preview's files through whichever exam they belong to.

**How it's drawn.** By the renderer Settings > Viewing > Viewer names, as
the viewer's 3D pane is
([previewRenderer.js](../src/features/explorer/preview/previewRenderer.js)),
and made again when that setting changes:

- **Native**: [nativePreview.js](../src/features/explorer/preview/nativePreview.js)
  puts the copy in a pane of Mirabelle's own 3D engine
  (`engine/volume3d`), the one the viewer's 3D pane is with Native chosen.
  MIP is the engine's maximum blend (`blend: "maximum"` in
  `setAppearance`), added for the preview. No Cornerstone is loaded.
  While the preview turns or is moved it is drawn with fewer pixels where
  the graphics card can't keep up with it in full, or with half the samples
  and room left on the card, by the same settings as the viewer's 3D pane
  (Settings > 3D > Fastest possible renderer, and 3D view while it moves
  with that off) and with a size of its own
  (`engine/volume3d/movingSize.js`). The turning cards are always drawn in
  full.
- **Cornerstone**: [cornerstonePreview.js](../src/features/explorer/preview/cornerstonePreview.js)
  makes the copy a volume in memory (`createLocalVolume`; nothing more is
  downloaded) and shows it in a 3D viewport of its own on the viewer's
  rendering engine, turned with the viewer's rotate tool. MIP is vtk.js's
  maximum blend on the volume's mapper (Cornerstone's 3D viewport leaves
  its own `setBlendMode` empty). The volume leaves the cache when the
  preview closes or shows another exam.

Both draw one look, made in one place
([previewScene.js](../src/features/explorer/preview/previewScene.js)) as a
preset of Cornerstone's kind: the surface's threshold and colours, the
projection's window, the lights. The cut frames and box outlines are lines
in an SVG over the picture, placed with the renderer's own
`worldToCanvas`. A SEG's segments are surfaces built off the page
(`engine/labels/surfaceBuilder`). Its background is black, as the viewer's
3D pane is.

The floating window hangs off the document's body, not the page (a glass surface
would hold a window inside it), and carries the Explorer page's id for its
looks. Safe Screenshot hides the 3D in every setting, the cards' too.

It is a preview, not a reading tool: even the sharper copy's 160 slices of
a 600-slice scan can miss a thin finding, and its 256-voxel face is coarse. Anything that matters is
checked in the viewer.

## 4. Shortcuts

All are in the catalog ([shortcuts.js](../src/features/shortcuts/shortcuts.js),
group "Explorer"), so the `?` sheet lists them and the buttons' tooltips name
them. The Explorer's buttons don't draw their keys on themselves: that was
noise. Instead one line at the foot of each page
([ExplorerKeys.jsx](../src/features/explorer/ExplorerKeys.jsx)) names the
keys worth learning first, read from the catalog, with **All shortcuts** to
open the sheet. Its × hides it (remembered in the browser); a keyboard
button in the top row brings it back. It isn't shown on narrow or touch
screens.

| Key | Does |
|---|---|
| `/` | Go to the search box |
| ← → ↑ ↓ | Move along the review's grid, or the library's cards |
| Home, End | First and last |
| Enter | Open the chosen exam in its viewer, or the focused card |
| Shift+Enter | Resume: the review where it was left, or from the library the place opened last |
| 1, 2, 3, 4 | In the library: All, Recent, In progress, Examples |
| F | In the library: the next format |
| 1, 2, 3 | On a review: Review, Mask and Check tabs |
| V | Preview in 3D or as slices |
| M | Surface or projection |
| C | Next colours |
| R | Turn the preview by itself |
| 0 | Reset the preview's view |
| E | Larger or smaller preview |
| Shift+↑, Shift+↓ | Previous and next slice in the preview |
| `]` | Close the preview, or bring the same exam's back |
| Shift+X | Close and go back: viewer → review → library |

These keys are bound only while the Explorer's pages are mounted, so they
don't clash with the viewer's (1/2/3 for views, V, M, C, R, E and 0 there).
In the side panel's explorer the arrows stay the viewer's.

## 5. Colour and theme

Everything takes its colours from the app's theme tokens (`--ui-bg`,
`--ui-panel`, `--ui-text`, `--ui-muted`, `--ui-separator`, `--ui-accent`,
`--ui-success`, `--ui-warning`…), so both pages follow light and dark and
every palette in Appearance. The accent marks what is chosen and the one
filled button. Beyond that, each kind of thing has one icon and one colour
wherever it shows ([explorerTones.js](../src/features/explorer/explorerTones.js),
`.explorer-tone` in Explorer.css):

- **Workflows**: Review blue, Mask pink, Check masks green (tabs, card
  tags, the Resume link).
- **Formats**: DICOM blue, NIfTI violet (format buttons, a card's kind icon,
  the review's icon in the top row).
- **The library's lists**: Recent violet, In progress amber, Examples teal
  (list buttons, section headings).

They are the modalities' hues. What is drawn from one is mixed with the
theme: an ink for icons and words, a soft patch behind an icon, a line. On
a light page the inks take more of the text colour (`--explorer-ink-share`),
or amber, green and teal would be too pale: measured in both themes, icons
are at least 3:1 against their patch and coloured words 4.5:1.

Colour also carries meaning:

- **Modalities** ([ModalityChip.jsx](../src/components/ModalityChip.jsx)) as
  coloured letters, no box: CT blue, MR violet, PET and NM amber, ultrasound
  teal, radiographs green, segmentations pink, documents grey. Their ink is
  mixed with the theme's text colour, so it is darker on a light page and
  lighter on a dark one.
- **Statuses**: waiting amber, done green, skipped grey, as the tiles' dots;
  the share reviewed is the success colour.
- **PHI signs** use the PHI Check's own tones.

Pictures sit on black in both themes, as the viewer's panes do.

## 6. Activity names

A review's card is only a number until it has a name. Posda says which
activity a review belongs to one review at a time
(`/visualreviews/:vr` → `visual_review_reason`, "Activity Id: N"), and lists
the open activities' names in one call (`/activities/`).

- A review's activity never changes, so the pair of numbers is remembered in
  `localStorage` (`mirabelle.explorer.reviewActivities`). Only reviews not
  met before are asked about.
- 1.5 s after the library shows, the rest are read in the background, two at
  a time, so a search by name covers the whole list and not only the cards
  seen so far. The first visit reads all of them (about 25 s for 1,224 on the
  mocked backend), and the list says how far it has got. Later visits read
  only new reviews.
- A review whose activity is closed has no name: `/activities/` lists only
  open ones. Two of five sampled on production were like this.

## 7. Speed

- **A card asks for nothing until it has been on screen for 200 ms**
  (`useSeenOnScreen`). Then: its exam list, its counts, its activity, and
  three thumbnails through the IEC Explorer's own queue.
- **Requests go a few at a time** (`requestTurns.js`, three at once): what
  the curator just opened first, then cards in the order they came into
  view, then the background reading of names. Sent all together they would
  queue inside the browser, where a wait of 10 s raises the "slow
  connection" notice.
- **A review's list shows at once on the way back**: the list loaded earlier
  in the session is shown while a fresh one is fetched.
- **Opening an Explorer page takes the loading spinner down**
  (`useExplorerPage`). Close can leave an exam mid-load, and with no viewer
  on the page that spinner would cover the whole window.
- **The 3D picture is drawn only when something changes** (a drag, a new
  slice, a control), not every frame, unless it is turning by itself.

Still slow: a review's card downloads the whole list of its exams to pick
three, which for a very large review is a large answer, and `/values` runs
three grouped queries per review. Both are the calls the viewer's routes
already make on opening a review. A NIfTI preview downloads the whole file.

## 8. PHI

- **What the browser keeps** is numbers, addresses and settings only:
  `mirabelle.explorer.recent` (kind, number, time),
  `mirabelle.explorer.reviewActivities` (review number → activity number),
  `mirabelle.explorer.largestExams` (review number → its biggest exam's
  number, image count and size),
  `mirabelle.explorerPreviewWide` and `mirabelle.explorerPreview` (the
  preview's size and choices) and, for the tab, `mirabelle.explorer.return` (two
  addresses). Activity names and series lines are never stored by the
  Explorer, and the preview's voxels and pictures live in memory only. The
  grid's own remembered details are the IEC Explorer's; they now also hold
  each row's modality and series apart.
- **The preview can show a face**, as the viewer's 3D pane can, and has no
  layer of PHI marks to black anything out. So its canvas is hidden in every
  Safe Screenshot setting, "Everything" included (a rule in `Explorer.css`
  that outranks the one that would only blur it). Its slices are `<img>`
  elements, hidden like every picture.
- **Safe Screenshot** hides everything on a card in every setting. Cards are
  links, not buttons, and none of their words are headings, so the
  fail-closed rules in `safeScreenshotMasks.css` apply with no change to that
  file. The same goes for the top row's VR number and activity, and for
  what is shown of the chosen exam under its preview: none of it is a
  heading or a button, so it is hidden in every setting. Tabs, section
  titles and filter buttons are fixed words and counts, and show. Keep it
  that way: don't put anything from Posda in a heading or a button here. (A
  tile is a button; its modality sits inside the series span, which is
  hidden.)
- **Pictures** on cards are `<img>` elements drawn by the IEC Explorer's
  thumbnail code. The library shows up to four per review, so a screen of
  cards shows images from many reviews at once. They carry no PHI badge
  there; the review's grid and the preview's facts do.
- **The header** says "Explorer" from `getPageHeader`, like every page, never
  a review's name.

## 9. Testing

No automated tests were added. It was checked in a private production build
driven by headless Chrome, with every `/papi` and `/files` request mocked and
everything else blocked: invented reviews, generated DICOM slices with no
patient tags, generated NIfTI files, and a head-shaped phantom (a nose in
front, a neck below, one bump on the patient's left) to check that the 3D
picture is the right way round and the right way up.

- **95 checks** of the flow: the home button; the library's one row of
  choices, its cards (four pictures in a 4:3 cover, "12 / 60", the activity,
  no repeated kind line), lookups, search by name, format and list filters,
  `/`; Safe Screenshot hiding card words and pictures in all three settings;
  the review's top row (VR and activity once, tab counts only for the
  masking tabs, the progress line), no key badges drawn, no side panels; a
  stack previewing as slices and a volume in 3D (surface at a CT's skin
  threshold, patient's left on the right and head up, the picture lit, one
  request per slice, Bone showing less than Skin); every preview key and
  grid key; closing and bringing back the preview (`]`, ×, a click); the `?`
  sheet; Enter, double click and the Open button; Next, Shift+X and Close
  coming back with the search kept and the exam left chosen; the Mask tab;
  NIfTI previewing in 3D; Recent; failures (an unknown review, an empty tab,
  a bad address, Posda's list failing); closing mid-load; the side panel's
  explorer unchanged and the viewer's arrow keys still its own; the preview
  hidden in every Safe Screenshot setting; Close in Full screen's styles.
- **24 checks** at 1100, 760 and 390 px: nothing runs off the side, with or
  without the preview; the preview beside the grid when wide and under it
  when narrow; Close stays in reach.
- **12 checks** with 1,224 open reviews: 24 cards to start, the first card's
  pictures within seconds while names are read in the background, a
  keystroke filters in about 20 ms, no connection notice.
- The look was checked from screenshots of the same mocked build, in light
  and dark, at 1440 and 390 px.

Against production, only three read-only calls were made, printing status
codes, row counts and field names: the open reviews (1,224), the activities
(895, all named) and five reviews' details. The Explorer itself, the 3D
preview included, has not been opened on real exams.

The Largest list was checked the same way (2026-12-29), on a private build
with six invented reviews and every request answered locally: the search
asked for 6 exam lists, 13 exams' details and 2 frame counts, as designed
(8 exams of a 20-exam review; frames only for exams of few files); the cards
came out biggest first with the expected sizes; a review whose list failed
stayed to be asked again; a reload kept the list and asked nothing; Stop
ended the asking. The search has not been run against Posda, so how long it
takes there is not known.

To check by hand:

1. Home → **Explore images**. The library lists Posda's open reviews; cards
   in view fill in their pictures, names and counts.
2. Type part of a collection's name, then an IEC number.
3. Open a review. Click a CT or MR volume: it appears in the Preview panel.
   Drag it, scroll to zoom, try Skin and Bone, Projection, the colours, the
   larger preview. Check the letters at its edges against the anatomy.
4. Click a radiograph: the preview offers slices only.
5. Move with the arrow keys; press Enter. The viewer opens with **Close** at
   the end of the header. Rate the exam, press Next, then Shift+X: the grid
   is where it was, the exam left is chosen, and its dot shows the new
   status.
6. Press `?` for the keys.
7. Open the Mask tab (2), then a tile: the Mask page opens, and Close comes
   back to the Mask tab.
8. Open a review from a Posda link: no Close button, and the arrow keys are
   the viewer's.

## 10. Not done

- The curator assistant doesn't know the Explorer (its targets are a closed
  list).
- Grouping the library by activity, or hiding reviews whose activity is
  closed.
- A home page tile with a picture of its own, like the four workflow tiles.
- The preview's copy isn't kept when another tile is chosen: going back to
  an exam loads it again (from the browser's cache where it has one).
- No PHI check runs on the 3D preview itself; the tile's flag and the Details
  row are what say an exam may show PHI.
