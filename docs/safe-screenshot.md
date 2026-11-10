# Safe Screenshot

A camera button in the header hides what could be PHI, takes a picture of the tab,
and shows that picture for checking before it goes anywhere. Curators can use it to
report a problem, and developers for bug reports and docs.

**Audience:** curators taking screenshots (§1 and §3), and developers changing the
app (§4 to §6).

**Status:** checked on invented exams in the real app, and its text black-outs were
measured on TCIA's public benchmark. Not yet tried on real exams. See [§6](#6-testing).

**Modules** (all in [src/features/safe-screenshot/](../src/features/safe-screenshot/)):

| File | Responsibility |
|---|---|
| [SafeScreenshot.jsx](../src/features/safe-screenshot/SafeScreenshot.jsx) | The button, the bar, freezing the page, and the review |
| [safeScreenshotMasks.css](../src/features/safe-screenshot/safeScreenshotMasks.css) | What's hidden. The file to read before changing anything here |
| [pageTextScan.js](../src/features/safe-screenshot/pageTextScan.js) | Looks for PHI in all of the page's text |
| [captureThisTab.js](../src/features/safe-screenshot/captureThisTab.js) | Gets one picture of this tab from the browser |
| [usePictureBoxes.js](../src/features/safe-screenshot/usePictureBoxes.js) | The same on the picture under review, painted into what's saved |
| [useBlackoutRemoval.js](../src/features/safe-screenshot/useBlackoutRemoval.js) | Lifts automatic black-outs off the page, to be edited as boxes |
| [usePageBoxes.js](../src/features/safe-screenshot/usePageBoxes.js) | Black boxes on the page: drawing, moving, resizing, deleting |
| [boxGeometry.js](../src/features/safe-screenshot/boxGeometry.js) | The arithmetic of moving and resizing, for page and picture |
| [SafeScreenshot.css](../src/features/safe-screenshot/SafeScreenshot.css) | How the button, bar and review look |

---

## 1. Taking a screenshot

1. **Set up the view first.** Go to the slice, zoom and panels you want. Once the mode
   is open the page is frozen, so to change the view, exit and come back.
2. Click the **camera button** in the header.
3. Choose what to show (below). **Everything** is where it starts.
4. **Draw boxes** is on from the start. Drag anywhere on the page to cover something.
   Boxes take the theme's accent color; **Box color** changes it, and **Match theme**
   goes back. Click a box to select it, then drag it to move it, pull a handle to resize it,
   or press **Delete**. Drag the bar by its grip to get at what's under it. The bar's
   buttons are icons, named by their tooltips, and the **ⓘ** button opens its help.
5. In Everything, **Edit boxes** does the same for the automatic boxes: click one
   and it becomes yours to move, resize or delete. **Undo** (Cmd+Z) steps back through
   every edit and **Redo** (Cmd+Y or Cmd+Shift+Z) steps forward again; on Windows and
   Linux use Ctrl. It all only applies to this screenshot.
6. Click **Take screenshot**. The browser asks to share this tab; allow it. The sharing
   ends as soon as the picture's taken.
7. **Look through the picture.** Anything you missed can still be covered: drag on it.
   Boxes drawn here can be moved, resized and deleted the same way. With images on, you confirm you've looked
   before Save and Copy work.
8. **Save PNG** or **Copy**. The file is named with the time only.

To copy without the review, press the **copy icon** on the bar or **Cmd+C** (Ctrl+C on
Windows and Linux). The browser still asks to share the tab, then the picture goes
straight to the clipboard, with no check of the picture and no tick, so look at it
before pasting it anywhere. If the clipboard refuses, the review opens instead. While
the review is open, the same shortcut is its Copy button and still needs the tick.

| | Hide all | Blur images | Everything |
|---|---|---|---|
| **For** | The layout of the app | Roughly what's on screen | Sharing the whole screen with the team |
| Buttons, labels, settings | Shown | Shown | Shown |
| PHI Check panel and chip, toasts | Hidden | Hidden | Shown, without crops or values |
| Details | All values hidden | All values hidden | IDs, paths and series names hidden; the rest shown |
| Main 2D panes | Hidden | Blurred | **Shown, with what's found in black** |
| MIP panes | Hidden | Blurred | **Shown, with what's found in black** |
| 3D view | Hidden | Hidden | **Shown, with what's found in black** |
| Thumbnails, overviews, another series' pane | Hidden | Hidden | Blurred |

In **Everything**, images stay blurred until the PHI check has finished on the exam,
then sharpen by themselves. They stay blurred if the check couldn't finish, if the
header says it's a photograph or a document or that the patient is recognizable, or
on a head exam where the face couldn't be placed: the bar says which.

**Hide boxes** takes every box off your screen so you can look under them, and locks
editing until you press **Show boxes**. It's for looking only: **Take screenshot**
puts them all back first.

If the browser can't capture the tab (see [§3](#3-what-it-cant-promise)), the page
stays masked, so your system's screenshot tool can take the picture instead. Leave out
the address bar, which shows the exam's number.

## 2. What's hidden

**In every setting:**

| Where | What happens |
|---|---|
| Header | Uses only fixed workflow/subtitle/view labels and a generic curator label; exam identifiers, series descriptions, paths, and account names are not rendered. Legacy sensitive-title masking rules remain in place |
| Details | Patient ID, series description, Series Instance UID, paths and file names become bars of one size. So does any row the PHI check flagged |
| Flags on images | Solid black, with no label. That includes flags the curator ruled out or hid with M |
| PHI Check | Its crops and values are gone. Cards keep their room, with a value held to one line |
| DICOM dump | All of it: the page is raw header values, and a tag's value isn't always marked |
| Series pickers, a linked pane's label | Hidden: they hold series names |
| Text anywhere matching the PHI patterns | Hidden: dates, labelled IDs, names after an honorific, emails and so on |
| This exam's own values, anywhere | Hidden: the PHI check's values and the hidden rows' values are looked for in all the page's text and form fields |

**What stays in Everything:** the IEC, File ID, image counts, statuses, masking settings,
modality and body part; the generic curator label; the PHI Check panel's titles and counts; tool
settings; the cache meter; toasts.

## 3. What it can't promise

The wording never says a picture is free of PHI, because nothing can check that.

**Text on images.** On a sample of TCIA's MIDI-B validation set (98 real images, 1,698
trials of invented text painted on), with the detector as of 2026-11-05:

| Where the text is | Fully covered |
|---|---|
| Corner | 80% |
| Plain background | 83% |
| Over anatomy | 69% |
| All, leaving out single letters | 88% |
| Single letters | 1% |

Of the 57 regions TCIA's curators painted out of radiographs and mammograms, 53 were
fully covered. Boxes on clean images took 0% of the image at the median, and 4% at the
90th percentile. So on the order of one label in ten can show, and that's why you have
to look at the picture. These are the validation set's numbers; the detector was tuned
on it.

**Faces.** The check doesn't recognize faces. On a volume it finds the head by its shape
and blacks out the front of it, turning with the view on the 3D pane. So:

- A head it can't find isn't covered, and an exam whose body part rules out a head
  (a KNEE) isn't looked at. On a head exam with no face placed, images stay blurred.
- It only works on volumes. A 2D series showing a face in profile isn't covered.
- A photograph isn't analyzed. It stays blurred if its header says what it is.

**Anything else on the image**, such as handwriting, rotated text or an unusual
identifying feature, isn't looked for at all.

**Text in the interface** is hidden by where it is and what it looks like. A surname
alone, in a free-text field that's shown, wouldn't be caught.

**Blurred isn't redaction.** It's strong enough for ordinary labels, but text zoomed to
fill a pane could stay readable, which is why it also asks you to look.

**Only the tab is safe.** A system screenshot can include the address bar, which shows
the exam's number, and anything else on your screen.

**Tab capture works in Chrome and Edge.** Firefox and Safari can only share windows or
screens, which are refused, so they need the system tool. A locked-down browser that
doesn't allow screen capture also needs it.

## 4. How it works

**Masks.** Opening the mode sets `data-safe-shot` on `<html>`, and
[safeScreenshotMasks.css](../src/features/safe-screenshot/safeScreenshotMasks.css) does
the rest, so nothing about the page has to change. It fails closed:

- **Text** is off everywhere, then back on for allow lists, then off again for
  exceptions. It's done with `-webkit-text-fill-color`, not `color`: colour is
  inherited, so hiding text with it would also hide allowed labels inside a hidden
  panel, and it would leave no way back to their usual colours.
- **Pictures** (`canvas`, `img`, `video` and so on) are off everywhere. Everything turns
  on the panes that have a layer of PHI marks, and blurs the other canvases to their own
  scale, so a canvas added later is at most blurred.
- **Bars** are the same size whatever they cover, and hidden values take up no room, so
  nothing hints at a name's length.

**The scan** ([pageTextScan.js](../src/features/safe-screenshot/pageTextScan.js)) adds a
second layer on top of those lists. It reads all the page's text and form fields, and
marks an element if it matches the PHI patterns or holds one of this exam's known values,
so a patient's ID in a toast is hidden as well as in the details. It re-runs when the page
changes, and draws nothing, since a bar the size of the text would say how long it is.

**Black-outs** are the PHI marks, styled solid. `setBlackingOut(true)` in
[phiStore.js](../src/features/phi/phiStore.js) keeps them on, includes what's been ruled
out, and adds `allBoxes`: every box the detector reported on each slice, plus every line
it weighed and turned down (`detectBurnedInTextAndWeakerLines`). The rules that keep the
PHI panel readable would otherwise leave real text uncovered, and a box over nothing
costs little here.

[blackoutBox](../src/features/phi/phiMarkGeometry.js) goes past each box by 2 lines
sideways and 1 up and down, in the box's own line height, because the detector can drop a
letter from the end of a line. A face zone grows by 15% each way, since it's an estimate.

**Left as it was.** The curator's scrolled lists and open panels are part of what they
want to show, so opening this moves nothing. Masks that hide a panel keep its room
(`visibility`, not `display: none`), because taking it out resizes the panes and clamps
every scrolled list. `holdScrollPositions` puts back anything that scrolls anyway while
the page is frozen, such as the slice browser jumping to its current item when the
sharing bar resizes it. Focus mode's hover menus stop reacting until it closes. A value
in a PHI card is held to one line, so a long name doesn't make a taller card. A crop
keeps its height, which hints at the shape of what was found and nothing more.

**Frozen.** `#root` is `inert`, so nothing can be clicked or focused, and a capturing
listener on `window` stops keys before the app's shortcuts see them. Good and Accept
shouldn't be reachable mid-screenshot. Rendering carries on, so a pane that's still
loading can change: that's why capture waits for the page to settle.

**Capture.** `getDisplayMedia` with `preferCurrentTab` asks for this tab only, and a
result that isn't a tab is refused. It captures the composited pixels, so it can't
reveal anything the masks hide, and it needs no new dependency. The alternatives,
`html2canvas` and `html-to-image`, need no prompt but re-create the page from its DOM,
so what they save isn't what's on screen. Three details matter:

- **Size.** Left to itself Chrome can scale the picture down, so it's asked for the
  page's own size in device pixels, rounded up to even, since an odd size gets the whole
  picture resampled.
- **Settling.** It waits until nothing has been resized or redrawn for 0.6 s, since the
  browser's sharing bar resizes the page and a black-out is redrawn with its pane. A page
  that doesn't settle within 6 s (a cine playing, say) isn't captured.
- **A current frame.** A tab that isn't changing sends no frames, and frames on their way
  can predate the last change: waiting doesn't prove anything. So it changes one faint
  pixel to make the tab send a frame, and takes the first with a `captureTime` after that.
  With none in 3 s there's no picture.

The stream ends as soon as the frame's taken. If the mode closes while the browser's
still asking, a late yes is thrown away.

**The file.** A canvas export holds no metadata, and its name holds only the time. The
picture is in memory until it's saved or discarded.

**Boxes.** A box drawn on the page ([usePageBoxes.js](../src/features/safe-screenshot/usePageBoxes.js))
is a page element, so it's in the capture. The sharing bar makes the page shorter after
it's drawn, and panes redraw at a new size, so each corner is tied to what's under it:
world coordinates on an image pane, an offset from the element anywhere else. A frame
loop moves the box with them. A box left at its screen position would slide off its
target. A box drawn on the review picture is simpler: it's painted into the canvas that's
saved.

Automatic black-outs can only be edited before the capture, because afterwards they're
already pixels, and capturing an unmasked page to restore them would hold PHI in memory.
Pressing one lifts everything under the pointer and puts one editable box in its place,
covering the same area, because one piece of text gets several boxes nested and all
black. Lifting marks the elements and does nothing to the PHI check, so a mark that's
drawn afresh comes back covered.

Handles and outlines are for whoever's editing. On the page they're off for the capture,
and on the review picture the canvas is repainted without them before it's exported.

## 5. Changing the app

A new panel is hidden until someone says otherwise, in every setting, and a new canvas is
at most blurred. So if a label is missing from a safe screenshot, that's the system
working, and the fix is an allow-list entry once you've checked it's safe.

Before adding to an allow list, check the value can't come from an exam or a file, now
or on any route. `button`, `label`, `dt` and headings are on the list:

- A button or heading that shows exam data has to go on the exceptions list.
- A new row in the details panel is hidden until it's added to `SHAREABLE_ROWS` in
  [DetailsPanel.jsx](../src/features/details/DetailsPanel.jsx). Only add counts,
  statuses and settings, never free text.
- A pane that shows pixels the PHI check hasn't scanned must not get a marks layer, or it
  would come on sharp with nothing blacked out. `LinkedSeriesPane` is the example: it
  shows another series, so it has none, and it's blurred.
- A new way of showing an image in a pane needs its flags drawn on it.

## 6. Testing

Manual; no automated tests were added. It was checked in the real app on invented exams,
with every server call mocked, by decoding real captured pictures into numbers:

- **Differential.** Two invented patients with different names, lengths and images. In
  Hide all, across DICOM stack and volume, Mask, Mask Review, NIfTI and the dump, their
  pictures have to match, since anything that differs came from their data. In
  Everything, the same outside the images and the PHI panel. This found a border that
  gave away Review Status, cards taller for longer names, bars that fit their text, and
  a stale frame with the bar in it. It's worth repeating after changing what's on a page.
- **Readable text.** Everything a person could read is listed and checked for invented
  values.
- **Each setting**, from real pictures: burned-in text gone, image still there, boxes
  black, including a head volume's face on the 3D, 2D and MIP panes.
- **Frozen.** Every letter, digit and navigation key, and a click on Good, reach nothing.
  With the mode closed, the same key does.
- **Added later.** New text and pictures of every kind are hidden with no change here.
- **Text black-outs**, numbers only, on the benchmark's validation set: see §3.

To check by hand:

1. Open an exam and click the camera. Values become bars and images go. Exit: everything's
   back, including Good and Accept.
2. Choose Everything on a stack with burned-in text. Text is under black boxes, Patient ID
   and Path are hidden, the IEC and PHI panel show, and thumbnails are blurred.
3. Rule out a flag with X, or hide marks with M, then open the mode. It's still black.
4. On a head volume, Everything shows a black box over the face on every pane. Turn the 3D
   view first and the box turns with it.
5. Take a screenshot. Save and Copy wait for the tick. The file's name holds only the time.
