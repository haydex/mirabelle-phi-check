# PHI Check — Implementation Notes

Mirabelle now scans each exam as it loads and flags anything that could be PHI,
so curators go straight to what needs a look instead of searching every slice.

**Audience:** developers touching the viewers or the PHI check, and anyone
tuning its thresholds.

**Status:** tested on synthetic exams only. The burned-in text and face thresholds
have not been calibrated on real exams; see [§6](#6-what-it-doesnt-do).

**Modules** (all in [src/features/phi/](../src/features/phi/)):

| File | Responsibility |
|---|---|
| [burnedInText.js](../src/features/phi/burnedInText.js) | Finds text-like regions in one image's pixels |
| [burnedInText.worker.js](../src/features/phi/burnedInText.worker.js) | Runs it off the main thread |
| [textRegions.js](../src/features/phi/textRegions.js) | Merges per-slice boxes into regions, and words for where they are |
| [headZone.js](../src/features/phi/headZone.js) | Finds where a face could be in a volume |
| [dicomHeaderRules.js](../src/features/phi/dicomHeaderRules.js) | Identifiers, free text, private tags and pixel risks in a DICOM header |
| [nameFieldRules.js](../src/features/phi/nameFieldRules.js) | Details rows and NIfTI header strings |
| [textPatterns.js](../src/features/phi/textPatterns.js) | Patterns for dates, names, numbers and so on |
| [phiScanner.js](../src/features/phi/phiScanner.js) | Feeds slices to all of the above as they arrive |
| [phiStore.js](../src/features/phi/phiStore.js) | What's been found on the exam on screen; selection |
| [phiDecisions.js](../src/features/phi/phiDecisions.js) | Saves the curator's decisions in this browser |
| [usePhiCheck.js](../src/features/phi/usePhiCheck.js) | A route's connection to all this; keyboard shortcuts |
| [PhiPanel.jsx](../src/features/phi/PhiPanel.jsx), [PhiCrop.jsx](../src/features/phi/PhiCrop.jsx), [PhiValue.jsx](../src/features/phi/PhiValue.jsx) | The panel, its image crops and marked-up values |
| [PhiStatusChip.jsx](../src/features/phi/PhiStatusChip.jsx), [PhiActionHint.jsx](../src/features/phi/PhiActionHint.jsx), [PhiPaneNote.jsx](../src/features/phi/PhiPaneNote.jsx) | Header chip, review bar hint, note over the 3D pane |
| [phiViewportMarks.js](../src/features/phi/phiViewportMarks.js) | Brackets on 2D panes; ticks on the slice scrollbar |
| [phi3dMarks.js](../src/features/phi/phi3dMarks.js) | Boxes on the 3D pane that turn with the view; checks what's on screen |
| [volumeProjections.js](../src/features/phi/volumeProjections.js) | Flattens a volume into views from the front, the side and the top |
| [phiMarkGeometry.js](../src/features/phi/phiMarkGeometry.js) | What the 2D and 3D marks share |
| [dumpMarks.js](../src/features/phi/dumpMarks.js) | Marks PHI in the DICOM dump's text |

---

## 1. What curators see

| Where | What |
|---|---|
| Header | A chip with the exam's state: scanning, how many flags to check, all checked, PHI confirmed, or no signs found. Clicking it goes to the next open flag |
| Right column | The **PHI Check** panel: a progress ring, what was scanned, what couldn't be, and the flags grouped by where they are |
| On the image | Corner brackets around flagged text and face zones, with a label. Hatched once confirmed as PHI |
| Slice scrollbar | A tick for every flagged run of slices |
| Thumbnails | A badge and a tinted edge on flagged slices |
| 3D pane | A box around each flagged place that turns with the view, whether this view has been checked, and a note when a face could be visible |
| 3D view row in the panel | Whether the volume has been checked from the front, the side, the top and as it's on screen now. Clicking Front, Side or Top turns the 3D pane there |
| Details panel | Flagged rows, with the suspicious part of the value marked |
| Review bar | How many flags are still open, next to the decision buttons |
| DICOM dump | Identifier tags and PHI-looking text marked in place |

### Keyboard loop

| Key | Action |
|---|---|
| J / K | Next / previous open flag, moving the view to it |
| X | Not PHI, then the next open flag |
| P | PHI, then the next open flag |
| M | Show or hide the marks |

Selecting a flag jumps to it: a stack goes to the nearest flagged slice, and each
volume pane moves its slice through the flag. On the 3D pane, a face zone or a
flag from the 3D check turns the view to it and frames it; a hit from checking the
screen goes back to the exact view it was seen in. The next-flag loop is what saves
the time: a curator can open an exam and press J, X, X, P with their eyes on the
image.

### Blurred until looked at

Values and crops that may be PHI are blurred in the panel until the card is hovered
or selected. It keeps the list calm to scan, and safe on a shared screen.

### It never says an exam is clean

The wording is "No PHI signs found" with what was scanned ("8 of 8 slices scanned")
and "Automatic checks can miss PHI, so keep looking". A curator trained by a green
"no PHI" tick would stop looking, and this check will miss things. What it couldn't
scan stays on show however the flags are resolved: slices hidden by Decimate, and
a pixel scan that stopped.

Decisions don't change any review status. Good, Bad, Accept and the rest work as
before and aren't blocked by open flags.

## 2. What it looks for

**Burned-in text** ([burnedInText.js](../src/features/phi/burnedInText.js)). There's
no OCR: it finds regions that look like text, without reading them. Pixels clearly
brighter than their surroundings are grouped into shapes, character-sized shapes are
linked into lines, and each line is scored on how text-like it is: character count,
alignment, even height, one shared brightness, a plain background, open strokes
rather than solid blobs, nearness to an edge, and being at the top of the image's
range. It runs for bright text and again for dark text on a light background.

Three things worth knowing when tuning it:

- **Noise.** A slice of air, stretched to full contrast, is nothing but noise. So
  "standing out" is measured against each slice's own noise level.
- **Fine detail.** Lung vessels and speckle leave many character-sized shapes, and
  three in a row turn up by chance. The more stray shapes on a slice, the more a line
  has to prove.
- **Exact plateaus.** Drawn text is one exact pixel value across every character,
  which noise and anatomy never are. It's a strong sign on lossless images. Lossy
  compression blurs it, so its absence proves nothing.

Regions ([textRegions.js](../src/features/phi/textRegions.js)): boxes that overlap
across slices are one region, so a label on 57 slices is one flag, not 57. Being on
3 or more slices raises its score. Beyond 12 regions, the rest share a row.

**A face** ([headZone.js](../src/features/phi/headZone.js)). A 3D rendering of a head
scan can reconstruct the face even if every slice looks clean. Nothing recognizes a
face here: going down from the top of the body, it finds the first stretch with the
width and depth of a head, and marks the front of it, below the forehead. Body Part
Examined can rule this out (KNEE) or raise it from "possible" to "likely" (HEAD).

**The 3D view.** Slices alone can miss things: a radio-opaque label lying in a
coronal plane is only a dotted row on each axial slice, but reads plainly from the
front. Once a volume's slices are in, two more checks run:

- **Flattened views** ([volumeProjections.js](../src/features/phi/volumeProjections.js)).
  The volume is flattened from the front, the side and the top, keeping each ray's
  brightest voxel and its depth, and the pictures go past the same detector. The
  depth places a hit in the volume, so it's marked on every pane. It doesn't depend
  on the preset or on how the curator has turned the view.
- **What's on screen** ([phi3dMarks.js](../src/features/phi/phi3dMarks.js)). Once the
  view has held still for 0.7 s and the picture has changed, the pane's own canvas
  goes past the detector, so lettering that only shows at this angle or in this
  preset is caught. A rendered surface is busier than a slice, so a hit also has to
  be short, made of separate shapes, and have enough strokes through them, which
  rules out the ridges stacked slices leave on a shoulder or a crown. Hits stay at
  "possible", at most one per side of the patient, and they keep the camera they
  were seen from.

**DICOM headers** ([dicomHeaderRules.js](../src/features/phi/dicomHeaderRules.js)),
every file, including nested sequences:

- Identifiers that should be gone: name, birth date, address, accession number,
  physicians, institution and so on. Standard placeholders ("ANONYMOUS", "REMOVED")
  don't count, and neither does a name holding digits, which is a study code.
- Free text with something suspicious in it: descriptions, protocol names, comments.
- Private tags, read as text where they can be.
- Signs about the pixels: Burned In Annotation, Recognizable Visual Features, Patient
  Identity Removed, secondary capture, photographs, slide labels.
- Overlay planes, which this viewer doesn't draw, so their contents can't be seen.
- Modalities that tend to carry text. A few are shown as notes and not counted (CR,
  DX, MG, XA, RF, OT), because they'd apply to every such exam.

**Names and NIfTI headers**
([nameFieldRules.js](../src/features/phi/nameFieldRules.js)): the details rows that
hold human text, and the NIfTI header's text fields and extensions. Storage paths and
UIDs are skipped: they're generated, and would flag on every exam.

**Patterns** ([textPatterns.js](../src/features/phi/textPatterns.js)): dates, SSNs,
phone numbers, email, labelled identifiers ("DOB:", "MRN:"), record numbers, honorifics
and common first names. First names that are also imaging or everyday words (Mark, Ray,
Max, Grace) are left out, and so are "MR" and "DR" in capitals, which name a modality.

## 3. How it fits together

```
route's load ──> scanExamForPhi ──> phiScanner ─┬─> worker (pixels)
                                                ├─> header rules
route render ──> usePhiCheck ──> rows           └─> face check
                     │                                  │
                     └──────────────> phiStore <────────┘
                                         │
         chip · panel · marks · scrollbar · thumbnails · details · hint
```

- **It asks the server for nothing.** The scanner reads what the viewer has already
  loaded (`cache.getImage`), polling until every slice is read and then stopping. It
  can't slow a download down or change what's fetched.
- **The scan starts in the route's load**, right after its stale-navigation guard.
  That's the one place sure of which exam the frames belong to: a route's state still
  holds the previous exam's frames for a while after it moves on, and scanning them
  would put one patient's values on another's panel.
- **Routes showing the same pixels share a key.** DICOM review and Mask are `iec:<id>`,
  so a masker sees what a reviewer decided. Mask Review is `iec-masked:<id>`: what was
  masked should be gone, so anything flagged there survived the mask.
- **A volume follows `volume.imageIds`**, which sorts by position, for where marks go.
  Boxes are kept per image id, so Decimate changes reuse them.

Adding the check to a new route takes two calls: `usePhiCheck(examKey, detailRows)`
when rendering, and `scanExamForPhi(examKey, {...})` once its frames are known. Marks
come with `StackViewport` and `VolumeViewport`, and the panel with `RouteLayout`.

## 4. Privacy

- **No PHI leaves the browser**, and nothing new is sent to the server.
- **The store is outside Redux on purpose**, so findings can't reach the DevTools or a
  state dump. Findings are in memory only, for the life of the tab.
- **Nothing is logged.** Don't add a finding's value to a log, an error or a toast.
- **Saved decisions hold no PHI.** A text finding is saved under a fingerprint of its
  value, and a region under its position in the image.

Decisions are in `localStorage`, so they're per browser, and a colleague won't see
them. "Ignore everywhere" dismisses that exact tag and value on every exam, in this
browser; there's no screen yet listing what's been ignored. Undo works from a card
it dismissed.

## 5. Styling

The panel, chip and details rows use the app's `--ui-*` tokens, so they follow the
appearance settings. The marks on images use fixed colours
([phiMarks.css](../src/features/phi/phiMarks.css)), since they sit on medical images
and must read the same whatever the theme. Brackets leave the box's middle clear, so
the curator can read what's being flagged. Rose is "likely" and orange "possible";
they stay clear of the selection's green and the previous mask's dashed amber.

## 6. What it doesn't do

- **Calibration.** Thresholds were set on synthetic images: phantoms and text from a
  browser's font rasterizer. Real exams will differ, especially lossy ultrasound.
- **False alarms** are expected. On the synthetic set, a ruler, staple-like hardware
  and ultrasound speckle were flagged, all scored as "possible". Hardware that really
  does sit in a row may well reach "likely" once it spans a few slices.
- **Misses** are possible: text that's faint against anatomy, handwriting, text that's
  neither horizontal nor at a right angle, or fewer than three characters ("R").
- **The on-screen check is the least proven part.** It was only tried on phantoms, and
  rendered anatomy is far richer than they are. It looks at one view at a time, so
  lettering only readable from an angle nobody turns to isn't seen.
- **Hidden slices aren't scanned.** It only sees what Decimate lets through, and says so.
- **It can't read text**, so a date and a ruler's numbers look alike to it, and it can't
  tell PHI from harmless text. That's the curator's call.
- **Names in free text are only caught if they're common first names**, follow an
  honorific or use DICOM's `^`. "ZZTESTOVA" alone wouldn't be.

## 7. Testing

Manual; no automated tests were added.

1. Open a DICOM stack with burned-in text. The chip counts up while it scans. The
   panel lists the text with a crop, thumbnails carry badges, and the scrollbar has a
   tick. Press J: the view moves to the text, which is in brackets.
2. Press X and P to work through the flags, and watch the ring fill and the chip
   change. Reload: the decisions are still there.
3. Move to the next exam and back: each keeps its own flags.
4. Open a head volume: a face zone is marked on the 2D panes, and as a box on the 3D
   pane that follows when it's rotated. Press J to reach it: the 3D pane turns to the
   front and frames it. The panel's 3D view row ticks off Front, Side, Top and This
   view, and clicking Side turns the pane.
5. Set Decimate: the panel says how many slices are hidden.
6. Press M: all marks hide. Open a NIfTI with a name or date in its file name: the
   Details row is flagged, with the suspicious part marked.
7. Repeat on the Mask and Mask Review routes. A decision made on DICOM review shows on
   Mask, and Mask Review has its own flags.
8. Open `/mira/dump/<file id>`: identifier tags and PHI-looking text are marked.
