# PHI Check — Implementation Notes

Mirabelle now scans each exam as it loads and flags anything that could be PHI,
so curators go straight to what needs a look instead of searching every slice.

**Audience:** developers touching the viewers or the PHI check, and anyone
tuning its thresholds.

**Status:** the burned-in text detector and header rules are measured on real,
public, de-identified images (TCIA's MIDI-B benchmark; see [§6](#6-what-it-doesnt-do)
and [tools/phi-benchmark](../tools/phi-benchmark/README.md)), with numbers only. They
have not been checked on UAMS's own exams. The face check is tested on invented exams
and, with numbers only, on public TCIA scans; not on UAMS's own exams either.

**Modules** (all in [src/features/phi/](../src/features/phi/)):

| File | Responsibility |
|---|---|
| [burnedInText.js](../src/features/phi/burnedInText.js) | Finds text-like regions in one image's pixels |
| [textShapes.js](../src/features/phi/textShapes.js) | Its first stage: from pixels to character-sized shapes |
| [textLines.js](../src/features/phi/textLines.js) | Its second stage: which shapes look like characters, and what's measured about a line of them |
| [textModels.js](../src/features/phi/textModels.js) | Its two trained models. Generated: see [tools/phi-benchmark](../tools/phi-benchmark/README.md) |
| [patientMap.js](../src/features/phi/patientMap.js) | A rough map of where the patient is in a frame |
| [burnedInText.worker.js](../src/features/phi/burnedInText.worker.js) | Runs it off the main thread |
| [textRegions.js](../src/features/phi/textRegions.js) | Merges per-slice boxes into regions, and words for where they are |
| [textReading.js](../src/features/phi/textReading.js) | Reads a region's text in the browser, to tell markers and captions from text that could be PHI |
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
| [volumeProjections.js](../src/features/phi/volumeProjections.js) | Flattens a volume into views from the front, the side and the top, and a CT's outer layer from the front |
| [viewHits.js](../src/features/phi/viewHits.js) | Which hits on those views are text, and the objects worn or lying on the patient |
| [phiMarkGeometry.js](../src/features/phi/phiMarkGeometry.js) | What the 2D and 3D marks share |
| [dumpMarks.js](../src/features/phi/dumpMarks.js) | Marks PHI in the DICOM dump's text |

---

## 1. What curators see

| Where | What |
|---|---|
| Header | A chip with the exam's state: what the check is doing (reading the details, waiting for the images, scanning), how many flags to check, all checked, PHI confirmed, no signs found, or scan incomplete. Clicking it goes to the next open flag. Hovering it shows its words in full, how far the scan has got, and how much was scanned. In a narrow window its words wrap rather than being cut off |
| Right column | The **PHI Check** panel: a progress ring, what was scanned, what couldn't be, and the flags grouped by where they are |
| On the image | Corner brackets around flagged text and face zones, with a label. Hatched once confirmed as PHI |
| Slice scrollbar | A tick for every flagged run of slices |
| Thumbnails | A badge and a tinted edge on flagged slices |
| IEC Explorer | A badge on each exam's tile with possible PHI (a face for a face), and a **PHI?** filter for them. Before an exam is opened, the tile runs these rules on what the explorer has: its details, its middle file's header, a head's body part, and text on its thumbnail's frame, with saved decisions applied. Once it's opened and checked, this check's own findings replace them (`getExamSummary`). A tile without a badge says nothing about the exam. See [iec-explorer.md](iec-explorer.md) |
| 3D pane | A box around each flagged place that turns with the view, whether this view has been checked, and a note when a face could be visible |
| Objects on the patient | On a CT, one flag for the buttons, zips, snaps, jewelry or leads worn or lying on the patient, to look at for a name, a label or an engraving. Its mark says "Object?" |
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
scan stays on show however the flags are resolved: slices hidden by Decimate, slices
that failed to load, and a pixel scan that stopped. With any slice left
unscanned, the chip says "PHI scan incomplete" instead of "All 3 flags checked"
or "No PHI signs found"; only open flags and confirmed PHI come first.

Nothing reads as finished before it is. The chip says what the check is doing, with a
line moving along its bottom, until this load's frames and details are both in and
every slice has been looked at: reading the details until they're in, then waiting for
the images, or their list, until the first slice is read. That goes for a return visit
and a Decimate change too, whatever an earlier load found, and the panel's ring and
3D view row wait with it. A load that fails says "PHI scan incomplete", whatever's been
decided, and an exam with no images to show says so.

Decisions don't change any review status. Good, Bad, Accept and the rest work as
before and aren't blocked by open flags. Only an exam whose images failed to load
can't be marked Good or have its mask accepted, because nobody has seen it.

## 2. What it looks for

**Burned-in text** ([burnedInText.js](../src/features/phi/burnedInText.js)). Finding
text doesn't read it: it finds regions that look like text. (Reading comes after, to
tell everyday markers from text that could be PHI: see below.) Anatomy lines up
small bright shapes by chance, so geometry alone can't tell them from a line of text.
So it also asks of each shape whether it looks like a character:

1. Pixels clearly brighter than their surroundings are kept, at several contrast
   levels, since a letter's shape only comes out clean at around half its own contrast.
2. Connected shapes are found, and wide ones are cut where letters have run together.
3. A small network (one hidden layer of 64 units) scores how much each shape looks like
   a letter or digit. It was trained offline on glyphs in many fonts, sizes and
   degradations, against the shapes real anatomy produces.
4. Character-like shapes are linked into lines, and a second small model weighs the
   evidence for each line: how character-like its shapes are, alignment, even height,
   one shared brightness, a plain background, sharp edges, one exact pixel value.
5. Lines stacked on one another become one block.

It runs for bright text and again for dark text on a light background. Scores run from
0.6, the least reported, to 1. On the validation set nothing false reached 0.85 on CT,
MR or PET slices. On the held-out test set two false boxes on CT did, at 0.86 and 0.93
on one slice of one series, which made two "likely" flags; MR had 8 at 0.85 or more,
half of them on text OCR can read. 96% of the invented text it found scored 0.85 or more.

Things worth knowing when changing it:

- **Train and measure on real anatomy.** Hand-tuned rules looked nearly perfect on
  generated phantoms and found under half of invented text on real slices. Generated
  images can't stand in for anatomy.
- **Count both sides.** A change that only counts false boxes hides what it costs.
- **Noise.** A slice of air, stretched to full contrast, is nothing but noise. So
  "standing out" is measured against each slice's own noise level.
- **Exact plateaus.** Drawn text is one exact pixel value, which noise and anatomy
  rarely are. It's a strong sign on lossless images, and it's reported as `isDrawn`.
  Lossy compression blurs it, so its absence proves nothing.

Regions ([textRegions.js](../src/features/phi/textRegions.js)): boxes that overlap
across slices are one region, so a label on 57 slices is one flag, not 57. Beyond 12
regions, the rest share a row. The series then gets its own say:

- **Outliers.** In a series of 6 or more slices, a hit under 0.8 on only a slice or two,
  or one that comes and goes as it moves about, is what the detector's chance errors
  look like, and it's dropped unless it shows one exact pixel value. A region that keeps
  its place on 3 or more slices, or shows on most of the slices it spans, stays,
  whatever was merged into it. Real text on one slice almost always scores 0.8 or more,
  whether it's over the patient or not. Text that never does, found on scattered slices
  with its box changing from one to the next, can still be dropped.
- **Steady labels.** A region that holds its place on 3 or more slices, and shows on
  most of the slices it spans, gets a higher score.
- **"Likely"** is a score of 0.85 or more. Anything else is "possible".

**Reading the text** ([textReading.js](../src/features/phi/textReading.js)). Each text
region is then read once, from its best slice, by an OCR engine (tesseract.js, with its
English data) that runs in the browser: its files are served with the app (under
`/mira/ocr/`, see the `ocr/` rule in [webpack.config.js](../webpack.config.js)), not
from a CDN, and nothing is sent anywhere. The crop is turned into black text on white
first, cut halfway between the box's middle value and its strokes', so text over the
patient and over air reads alike. A region becomes **Non-PHI text**, shown as a blue
mark and a note that isn't a flag to check, only when every word read is sure and is a
marker or caption word (R, L, AP, PA, LAT, PORTABLE, SUPINE, AM, PM, kVp, mAs, Rotation,
deg, Nb, Views, slice and series words, orientation letters, and so on), a number of
at most 3 digits, or clock signs, and the words read account for at least 95% of the
text's ink. Anything else stays a flag, with one exception. When the reader can't
make out a word of two or more characters that it's sure of, the region is
"unreadable", and it's dropped from a series of 6 or more slices if nothing else
speaks for it as text: its pixels aren't drawn (one exact value), it lies on the
patient or the table, and it's on fewer than half the series' slices. That's what the
detector's false lines look like, and scanner tables above all. Everything else that
can't be read stays a flag, since unread text could be a name, and if the reader can't
run at all every region stays a flag. A region is read once, so a region that gets a
better slice later keeps its first verdict. Safe Screenshot still covers dropped
regions: it works from every box the detector found. A line running down the image,
or a box taller than it's wide, is read turned a quarter each way as well as the way
it lies, since a label sewn along a hem has its letters on their sides. Read more
than one way, it takes a sure word of three characters, because more tries give chance
more room. What's read is never kept, logged or shown; only the verdict is.

**A face** ([headZone.js](../src/features/phi/headZone.js)). A 3D rendering of a head
scan can reconstruct the face even if every slice looks clean. Nothing recognizes a
face here: going down from the top of the body, it finds the first stretch with the
width and depth of a head (90-230 mm wide, 100-280 mm deep), and marks the front of
it, below the forehead. Arms raised against the head are split off where they meet
it.

A PET, or a volume with no modality (a NIfTI's) at least 500 mm across, where that
finds no head is searched again with its body cut at its typical uptake. Checks keep
a chest, thighs or the edge of a trunk from passing for a head, and a hot brain has
to be within 60 mm of the stretch's top. When the series says it isn't
attenuation-corrected (NAC in its name, or a Corrected Image without ATTN), the head
is also looked for from its brain: the hot blob nearest the top, read only within 40
mm of it each side, so raised arms and the haze round the body drop out. An
attenuation-corrected PET isn't searched that way, since there a hot liver, lesion or
bladder below the scan's top can pass for a brain.

A stack that isn't cut head to foot, on anything but CT, can have its slices much
closer together than its pixels (a PET reformatted front to back, say). When they're
1.5 times closer or more, its slices are read about a pixel apart: one stride over all
three axes would give long thin cells, and the search's outlines would keep a head
joined to the arms beside it. The box is put back on the stack's own slices.

On CT it also looks for a skull, reading the volume itself every 2 mm across and
about every 5 mm down: bone closing in an inside at least 85 mm wide, 70 mm deep and
6000 mm², at least 60% of it at brain values (-30 to 100 HU), over at least 40 mm (3
levels or more). A cast round a limb or a child's hips can close in the same shape,
but a skull lies under the scalp and a cast has air just outside it, so a level
counts only where at most half of the cells just past the bone are air. Soft tissue
held in by a head holder or a mask counts as scalp.

Where no skull is seen, a CT can still show a face. On the head's levels, read as
finely, two air pockets walled with bone in front and behind, either side of the
middle at the front of a head-sized section, on 2 levels or more within 60 mm, are
taken for the maxillary sinuses. They count when a skull ring lies up to 100 mm above
them, or when teeth (over 2000 HU, an arch at the front) lie up to 60 mm below them
with the bony palate between. Gas in a child's bowel can lie in pockets coated with
contrast, over barium, but it has no palate, and barium at the pockets' own levels
rules teeth out.

Body Part Examined is often wrong (head CTs labelled ABDOMEN), so a skull, or a face
seen this way, makes the card "likely" whatever it says. Without either, a head word
(HEAD, NECK, WHOLEBODY, ORBITS and so on) makes it "likely", a part that can't include
a face (KNEE, ABDOMEN, CHEST and so on) rules it out, and anything else, or nothing,
leaves it "possible". On CT, the top of a head in view (its stretch narrowing to a dome
above) overrules a part that rules a head out, as "possible": a head bent far forward
on a whole-body CT can hide both its skull and its face from the checks above. Bent
further, as an elderly or kyphotic patient's head can lie, it's cut with the
shoulders or the chest and no head-sized stretch is found at all. So when a CT shows
no head (no stretch, or one with neither skull nor face), the same skull check is run
across everything within 300 mm of the top of the body; a skull found there gives a
"likely" card, with a box 60 mm round the brain each way and down 240 mm. That search
tests every stretch the bone closes in on a level, not only the largest, because a
closed table or rib cage can be larger than the skull beside it. If it finds nothing,
the same check is read from the front and from the side, over 450 mm of the body: a
head bent or carried so far forward that it runs off the front of the image has no
closed ring across the body, but keeps one cut those ways. A skull found like that
gets a wider box, 130 mm round the brain and 240 mm either way along the reading
direction, since the head could be lying any way round. With no skull in the scan at
all (cut off above the jaw of a head bent forward), teeth are looked for over the same
300 mm. They count only where the body is no wider than 240 mm, since a chest holds
rib and collarbone that can pass for an arch: at its top, without reaching both sides
of the image, or across the teeth themselves, on every row within 35 mm of their
middle, for a head bent down between shoulders that reach the top of the scan. Teeth
here are solid lumps, over 1000 HU for 2 mm each way, reaching a tooth's density (2000
HU, then 1500, then 1300, since enamel reads lower on a smooth low-dose CT, but not
1300 under a wide top), no larger than a tooth or a bridge and not long and thin: at
least four of a real size, lying in a hollow arch. A stack read more coarsely than 2
mm across the body (slices up to 3 mm apart, on a CT cut left to right) is searched
only 160 mm down, and lumps over 15 mm long and under 6 mm wide don't count there.
They give a "likely" card, with a box 130 mm round them. When
the header says head but no head-sized stretch is found, a note says a face could be
visible, with no box. A NIfTI has no body part: a head-sized top with no dome, skull
or face of its own gets that note too, with no box, since it could be anything.

**The 3D view.** Slices alone can miss things: a radio-opaque label lying in a
coronal plane is only a dotted row on each axial slice, but reads plainly from the
front. Once a volume's slices are in, two more checks run. Like the face check, they
need the voxels only, so they don't wait for the text scan of every slice to finish:

- **Flattened views** ([volumeProjections.js](../src/features/phi/volumeProjections.js)).
  The volume is flattened from the front, the side and the top, keeping each ray's
  brightest voxel and its depth, slice by slice in order as the slices come in, and
  the pictures go past the same detector once the last is in. The
  depth places a hit in the volume, so it's marked on every pane. It doesn't depend
  on the preset or on how the curator has turned the view. A view shorter than it's
  wide, as a short volume's front and side views are, is looked at a second time,
  padded below to square with its own rows mirrored. The detector doesn't take a
  shape taller than a tenth of the picture for a character (or 24 pixels, if that's
  more), so lettering of an ordinary size can be too tall for a short view. From the
  second look, only lettering taller than a tenth of the picture is kept, cut to the
  picture. On a view under 240 rows that also keeps some lettering the first look
  could take but scored too low. Where a view has a row per slice (the front and side
  views of axial slices, the top view of coronal ones), thick slices leave each row
  repeated, up to 6 times, to make the pixels about square. Repeated 5 or 6 times, a
  speck in a single slice comes out as a flat block tall enough for a character
  (fewer times, it's too short), and the specks along that row line up as text does.
  A box whose lettering is no taller than one of the volume's rows is left out of both
  looks: it can't have a letter's shape. A box's lettering height is that of its
  best-scoring line, so taller lettering the detector merged with such a row can go
  with it (see Misses in §6). Each picture gets three looks: as it lies, and turned a
  quarter each way, because the detector finds text lying on its side much less often
  than text stood upright. What a hit is made of then decides
  ([viewHits.js](../src/features/phi/viewHits.js)). A hit made mostly of discs of one
  kind is dropped: a row of shirt buttons, snaps or electrodes scores as high as a
  line of letters. A hit scoring under 0.9 goes to the reader, and is dropped if it's
  unreadable; 0.9 or more stays unread, because labels seen this way are often too
  coarse to read. On these views and on the pane the reader has to be sure of a word
  of three characters, not two: two were most of what it made of bone and seams.
- **The outer layer** (same file, CT only). Brightest-voxel views can't show what's
  worn: bone outshines print on clothing or a badge. So one more picture from the
  front keeps, for each ray, the brightest voxel lying before the body, which starts
  at the first run over -150 HU and 8 mm thick (the 2 voxels just before it are the
  skin's blur), plus anything denser than tissue in the body's first 2 mm, for print
  lying on the skin. It's cut to -700 to 500 HU. Folds and seams score as well as
  letters here, so a hit is flagged only when the reader is sure of a word of it. A
  flag shows as seen from the front, and turns the 3D pane there. A coronal stack, or
  a NIfTI (which doesn't say it's a CT), doesn't get this picture. Lettering that's
  only raised from the cloth, as stitching is, lies within the skin's blur and doesn't
  show in it.
- **Objects on the patient** (viewHits.js, from the outer layer's walk, so CT only and
  from the front only). Buttons, zips, snaps, jewelry and leads aren't PHI, but a name
  patch, a label or an engraving is found on them by eye, and no check here can read
  small raised stitching. So they get one flag for the exam, "Objects on the patient",
  at "possible", with a box round all of them and the outer layer's picture of them on
  its card. It turns the 3D pane to the front. An object is something of 150 HU or
  more lying before the body, so apart from the skin if only by a layer of cloth,
  that covers 40 mm² and is typically 1.5 mm thick or more; or anything of 2000 HU
  or more covering 8 mm², before the body or in its first 2 mm. The size and
  thickness are there for noisy scans, where the skin's edge leaves specks of that
  density just outside the body. Longer than 250 mm isn't an object: a board, a cast
  or a part of the table. It gets no mask box in the auto-mask mode. A safe
  screenshot blacks its box out with the other flags.
- **What's on screen** ([phi3dMarks.js](../src/features/phi/phi3dMarks.js)). Once the
  flattened views are checked, and whenever the view has then held still for 0.7 s
  and the picture has changed, the pane's own canvas goes past the detector, so
  lettering that only shows at this angle or in this preset is caught. The slices'
  text scan can still be going on; its progress doesn't put the check off. Text it
  finds later on a slice can then show twice, from the slice and from the pane. It
  gets the same three looks as a flattened view. A rendered surface is busier than a slice, so a hit also has to
  be tall enough on the pane to read, which rules out the rows of tiny marks that
  stacked slices leave as ridges, and the reader mustn't find it unreadable, since a
  scanner table reads as a line of text at any size. Hits stay at "possible", at most
  one per side of the patient, and they keep the camera they were seen from.

**DICOM headers** ([dicomHeaderRules.js](../src/features/phi/dicomHeaderRules.js)),
every file, including nested sequences:

- Identifiers that should be gone: name, birth date, address, accession number,
  physicians, institution and so on. Placeholders don't count, alone or in a phrase
  ("ANONYMOUS", "REMOVED", "ANONYMOUS PATIENT", "NOT PROVIDED"), and neither does a
  name holding digits, which is a study code, or an anonymizer's own code in Patient
  ID ("ANON12345").
- Free text: descriptions and protocol names when something in them looks like PHI, and
  comments whatever they say.
- Private tags, read as text where they can be.
- Series and Acquisition Numbers holding a date, as some scanners write them. A date
  shifter leaves numbers alone, so it can be the real date. Not when it's one of the
  header's own dates and the header says its identity was removed and its dates were
  shifted (Patient Identity Removed YES, Longitudinal Temporal Information Modified
  MODIFIED): then it was shifted with them.
- Signs about the pixels: Burned In Annotation, Recognizable Visual Features, Patient
  Identity Removed, secondary capture, photographs, slide labels.
- Overlay planes, which this viewer doesn't draw, so their contents can't be seen.
- Modalities that tend to carry text. A few are shown as notes and not counted (CR,
  DX, MG, XA, RF, OT), because they'd apply to every such exam.

**Names and NIfTI headers**
([nameFieldRules.js](../src/features/phi/nameFieldRules.js)): the details rows that
hold human text, and the NIfTI header's text fields and extensions. Storage paths and
UIDs are skipped: they're generated, and would flag on every exam. A NIfTI file has
extensions when its image data starts past the plain offset: 352 for NIfTI-1, 544 for
NIfTI-2 (whose header is 540 bytes), told apart by the header's magic.

**Patterns** ([textPatterns.js](../src/features/phi/textPatterns.js)): dates, SSNs,
phone numbers, email, addresses, labelled identifiers ("DOB:", "MRN:", "ID# 44719",
"ID 44719", "MR No. 44719"), record numbers, honorifics and common first and family
names, accented or not.

- Dates include ordinal days and short years ("January 4th, 2021", "2 Jan '67"), and
  Spanish, French and German month names when a day and a year come with them ("4 de
  junio de 1967").
- Phone numbers may be split by "/", "_" or a dash as well. Split that way, or by
  spaces alone, they must be real North American numbers, since a list of numbers
  reads the same: "SCAN 120 100 1500" isn't one, but "FOV 350 350 1000" could be, and
  is flagged. After a label ("Tel", "Fax:") any such number is one. Without a label,
  an area code with a trunk "0" and spaces ("020 555 0100") makes a possible one.
- Three numbers spaced like an SSN ("123 45 6789") are a likely SSN after its label
  ("SSN", "SS#:", "S.S.N.", "Soc Sec") or a bare "No." or "Number", or standing apart.
  After any other word they're only a possible one, since a list of numbers reads the
  same ("b 100 50 1000"). With one hyphen ("123-45 6789") they're likely after any word.
- First names that are also imaging or everyday words (Mark, Ray, Max, Grace) are left
  out, and so are "MR" and "DR" naming a modality ("MR BRAIN", "Mr Brain", "Mr L.
  Spine"). An initial or two may come between an honorific and the name ("Dr. J.R.
  Quill", "DR. R. QUILL"). One initial that can't be a side or a spine level (C., L.,
  R. or T.) makes even an imaging or everyday word a name ("Dr J. Long"), and "Prof"
  never names a modality.
- A listed family name right before a word like fracture, view, cyst or sign is an
  eponym ("Harris view") and isn't flagged as a listed name, though in free text two
  capitalized words still make a possible one ("Baker Cyst"). A family name that's a
  first name too stays a possible name ("Kelly grade", but also "Taylor view"). Before a
  word a person's name comes before as easily ("Smith test", "Kelly protocol"), or one
  joined to another ("sign-off"), it's still a name.
- "R." or "L." before a word as often gives the side ("R. Clavicle") as an initial, so
  it's only a possible name, unless an honorific comes first ("Dr R. Quill") or the
  word is on the names lists ("R. Smith", "L. García").
- Two capitalized words after "patient", "pt", "attn" or "attending" are a likely name.
  After "for", "per", "by" or "PT" in capitals they're only a possible name unless one
  of them is on the names lists, since a reason or a note reads the same ("for Memory
  Loss", "PT MOVED DURING SCAN"; "PT" is also PET's modality code). A surer shape
  inside them still counts: "by Avery K. Quill" is likely.
- In DICOM's form, the family and given names are judged, not a title after them
  ("QUILL^ZEBULON^^MR").
- In free text, two capitalized words that aren't imaging words are a possible name:
  anatomy and device names ("Rotator Cuff", "Magnetom Vida") look just the same.

## 3. How it fits together

```
route's load ──> beginPhiCheck, scanExamForPhi ─┬─> worker (pixels)
                                                ├─> header rules
route render ──> usePhiCheck ──> rows           └─> face check
                     │                                  │
                     └──────────────> phiStore <────────┘
                                         │
         chip · panel · marks · scrollbar · thumbnails · details · hint
```

- **It asks the server for nothing.** The scanner reads what the viewer has already
  loaded (`cache.getImage`), until every slice is read and then it stops. A slice
  goes to the worker as soon as it's in the cache (`IMAGE_CACHE_IMAGE_ADDED`), with a
  slow poll for whatever that misses. It can't slow a download down or change what's
  fetched. So to start checking sooner, the load itself has to start sooner.
- **The check starts with the load.** In order:
  1. `beginPhiCheck` runs first thing in the route's load. The chip says it's reading
     the details, and the worker starts, ready for the first slice.
  2. Details, masking details and the frame list go out together, so the images start
     one round trip after navigation, not three. Only Mask waits for the masking
     details before loading, because its seed box is drawn from them the moment its
     segmentation is made.
  3. The details are published as they arrive, so their rows are read straight away.
  4. `scanExamForPhi` runs as soon as the frames are known. Whether they're a volume,
     and the body part, come from the details, so it's given a promise of them
     (`examFacts`). Until that's kept it reads slices but leaves the exam's record
     alone, and the volume checks wait. A failed promise means the load failed too.
  5. Each header is read as soon as it's there, a little before its slice is ready: a
     DICOM file's when its dataset is cached (`datasetscachechanged`), a NIfTI's right
     after its image ids are made.
- **A SEG shows its base series' frames**, and which series that is only comes from
  the details and `getOtherIECsForFOR`. So DICOM review's own frame list is only a
  guess: a failure is held, and raised only if those turn out to be the frames to load
  (a plain series, or a SEG with no base). Once the details say SEG, that scan is
  replaced by one on the right frames.
- **The scan starts in the route's load**, right after its stale-navigation guard.
  That's the one place sure of which exam the frames belong to: a route's state still
  holds the previous exam's frames for a while after it moves on, and scanning them
  would put one patient's values on another's panel.
- **Routes showing the same pixels share a key.** DICOM review and Mask are `iec:<id>`,
  so a masker sees what a reviewer decided. Mask Review is `iec-masked:<id>`: what was
  masked should be gone, so anything flagged there survived the mask.
- **A volume follows `volume.imageIds`**, which sorts by position, for where marks go.
  Boxes are kept per image id, so Decimate changes reuse them.

Adding the check to a new route takes three calls: `usePhiCheck(examKey, detailRows,
isErrored)` when rendering, `beginPhiCheck(examKey)` at the start of its load, and
`scanExamForPhi(examKey, {...})` once its frames are known. Marks come with
`StackViewport` and `VolumeViewport`, and the panel with `RouteLayout`.

## 4. Privacy

- **No PHI leaves the browser**, and nothing new is sent to the server. The text
  reader runs in the browser too, from files the app serves; what it reads is only
  matched against a word list and dropped.
- **The store is outside Redux on purpose**, so findings can't reach the DevTools or a
  state dump. Findings are in memory only, for the life of the tab.
- **Nothing is logged.** Don't add a finding's value to a log, an error or a toast.
- **Crops can't be saved or dragged.** A crop is flagged text stretched to be
  legible, so it blocks the context menu (Chrome's offers "Save image as" and
  "Copy image") and dragging.
- **Saved decisions can give a value away.** A decision on burned-in text is
  saved under the region's position in the image, one on a flag that holds no
  value (a risk, a face zone, a 3D view) under the flag's name, and one on a
  value (a header tag, a Details row, a NIfTI header string) under a fingerprint
  of the value. The fingerprint is an unsalted fast hash, so anyone who can read
  this browser's storage can recover a flagged value by trying candidates: every
  date from 1900 to 2030 finds a birth date in well under a second, and every
  7-digit number finds a record number in seconds. Treat that storage as holding
  PHI.

Saved decisions are in `localStorage` (`mirabelle.phi.decisions.v1`), so
they're per browser, and a colleague won't see them. Up to 2000 exams are kept,
and decisions survive a reload. "Ignore everywhere" dismisses that exact tag and
value on every exam, and is saved in this browser too; there's no screen yet
listing what's been ignored. Undo works from a card it dismissed.

## 5. Styling

The panel, chip and details rows use the app's `--ui-*` tokens, so they follow the
appearance settings. The marks on images use fixed colours
([phiMarks.css](../src/features/phi/phiMarks.css)), since they sit on medical images
and must read the same whatever the theme. Brackets leave the box's middle clear, so
the curator can read what's being flagged. Rose is "likely" and orange "possible";
they stay clear of the selection's green and the previous mask's dashed amber.

## 6. What it doesn't do

- **Calibration.** Everything below is measured on TCIA's public MIDI-B benchmark
  (Rutherford et al., 2025, https://doi.org/10.7937/cf2p-aw56, CC BY 4.0; the full
  citation is in [tools/phi-benchmark](../tools/phi-benchmark/README.md)), not on
  UAMS's own exams, which may differ. The models were trained on its validation
  set, and every change was chosen on that set and on four other TCIA collections.
  The tables are from its test set, which nothing was tuned on, though the one-row
  rule was looked for because of false hits it showed (see below). "Committed" is the
  detector and header rules in git before this change. "Rule-based" is the uncommitted
  rule-based detector the models replaced, the last one checked on real exams. "Now"
  is the code as it is. The test set was first measured on 5 November, for the three
  slice detectors in the table and the header rules as they were then, and twice more
  on 6 November. The first time on 6 November, every change listed below was in except
  the reviews' fixes to the header rules and the flattened views' one-row rule. Its
  pixel numbers were then the same, slice for slice, as before those changes; the
  header and flattened-view numbers moved. The one-row rule was made because that
  measurement showed false hits on flattened views of thick-slice CT. It was chosen on
  the validation volumes and on thick copies made from them, never on the test set,
  but its number there flatters it all the same. The second time that day, the header
  rules and the flattened views were measured as they are now: no header number moved,
  and most of the flattened views' false hits were gone. The slice detector hasn't
  changed, so its pixel numbers stand. No code was changed after the last measurement,
  but the test set is no longer fresh for any later decision. The pixel numbers and
  the share of changed (file, tag) pairs flagged can be rerun with
  [tools/phi-benchmark](../tools/phi-benchmark/README.md) (`eval-header.mjs` counts
  dates, private tags and repeats in nested sequences too). The identity-tag and
  exam counts come from scripts that aren't in it yet.

  | Held-out test set | Committed | Rule-based | Now |
  |---|---|---|---|
  | Boxes on CT, 7429 curated slices | 4068 | 25 | 13 |
  | Boxes on MR, 5407 curated slices (some on real text: see below) | 4062 | 126 | 14 |
  | Boxes on PET, 16534 curated slices | 284 | 2 | 1 |
  | CT, MR and PET series flagged, of 238 | 110 | 24 | 7 |
  | ... leaving out series whose boxes OCR reads as text | not checked | 14 | 3 |
  | Regions curators painted out, found: DX and CR, of 33 | 23 | 18 | 27 |
  | ... and MG, of 23, in 3 images (32 of 44 MG files couldn't be read) | 23 | 23 | 23 |
  | Invented text found on real slices, 8982 trials | 55% | 49% | 79% |
  | Easy (exact, bright, off the patient): long / medium / short | 96 / 95 / 50% | 93 / 85 / 44% | 96 / 98 / 94% |
  | Over the patient, exact, at the top of the range: long and medium text | 85% | 78% | 98% |
  | Lossy, near a corner / over the patient | 58 / 36% | 52 / 28% | 81 / 68% |
  | Single letters found, of 1122 | 11 | 3 | 7 |
  | Header: identity tags flagged, of those curators changed | 76.0% | not measured | 98.6% |
  | Header: any changed tag flagged, of 939,951 (file, tag) pairs | 46% | not measured | 59% |
  | Header and Details: curated exams with no flag, of 386 | 0 | not measured | 312 |
  | ... with no flag on a tag or a Details row | 0 | not measured | 350 |

  The 3D view's flattened pictures were measured on the test set for the first time,
  on its text-free CT, MR and PET volumes, with labels painted on them as on the
  validation volumes. "One look" is before the padded look and "Two looks" with it,
  both from the first measurement. "Now" also leaves out one-row lettering, and is
  from the second:

  | Flattened views, 167 held-out volumes | One look | Two looks | Now |
  |---|---|---|---|
  | Volumes with a false hit (CT 50, MR 51, PET 66) | 6 (5, 1, 0) | 6 (5, 1, 0) | 2 (2, 0, 0) |
  | False boxes | 8 | 9 | 4 |
  | Painted labels found, of 21,604 | 21% | 24% | 24% |
  | ... of those 8 or more rows tall, of 10,050 | 31% | 38% | 38% |

  The last column's false hits flatter the one-row rule: it was made after the first
  measurement showed them.

  What this means for a curator:

  - A false box on a text-free slice is rare: about 1 in 500 CT or MR slices, and
    almost never on PET. 7 of 238 such series end up flagged, 4 of them where OCR
    reads real text.
  - About four in five pieces of text painted on real slices are found (nine in ten,
    leaving out single letters), and nearly all easy text. What's missed is mostly
    single characters, and faint or compression-softened text over the patient.
  - On radiographs, 27 of the 33 regions curators painted out are found, and all 23 on
    the mammograms that could be read.
  - Nearly every identifying header tag a curator had to change is flagged. Of 386
    exams already de-identified, 312 show no flag at all and 350 none on a tag or a
    Details row. Every US exam is flagged for its modality and 2 MG exams as secondary
    captures; the rest are mostly comments, which are flagged whatever they say.
  - The flattened views find about a quarter of labels lying in the volume. They
    wrongly flag 2 of the 167 text-free volumes, both CT; before the one-row rule they
    flagged 6, mostly thick-slice CT (5 of 50). That rule was made after those 6 were
    seen, so expect more than 2 in 167 on new exams.

  Of the 3 series flagged on text-free images, one CT series is flagged "likely" twice;
  the rule-based detector's CT flags were all "possible". OCR is only one-way evidence:
  a read is strong evidence of text, but it misses some known text and can't confirm
  one or two characters at all, so a series it can't read may still hold text.

  On images that keep harmless real text (US, DX, CR), an OCR referee, used only for
  this measurement, read about 80 to 90% of the boxes as text, which is its rate on
  known text. So those boxes are nearly all real text, and only the curator can say
  whether it's PHI.
- **Latest changes** (6 November). Each had to leave the validation set and the four
  other collections no worse: no flagged identity tag or changed value unflagged, and
  no new flag on de-identified exams. Of the header rules, only the Series Number rule
  moved a validation number. MIDI-B holds almost none of what the other header
  patterns act on, so they were judged on invented strings, and a review then tried
  new invented strings against them.
  - Header rules (see §2): a Series Number copying the header's own shifted date
    isn't flagged; a listed family name before an eponym's noun isn't a name; "R." or
    "L." and a word, and two words after "for", "per" or "by", are only possible
    names; three numbers after another word are only a possible SSN; phone numbers
    split by "/", "_" or a dash, unmarked labels ("ID 44719"), ordinal days and short
    years are caught; placeholder phrases and anonymizer codes aren't names or record
    numbers. De-identified exams with an open header flag went from 45 to 39 of 258 on
    the validation set, and from 77 to 74 of 386 on the test set (with a flag on a tag
    or a Details row: 17 to 10, and 40 to 36). Every changed tag flagged before is
    still flagged on both sets. On invented strings, "likely" flags on an earlier
    review's examples that should stay quiet went from 53 to 15 and "possible" ones
    from 56 to 79, and misses of labelled IDs went from 8 to 2 of 15, of dates from 11
    to 8 of 17, and of phone numbers from 6 to 2 of 10.
  - The review found that the first versions of four of these silenced real shapes:
    a name after "Dr R.", an SSN after "SS No.", a name before "test" or "protocol",
    and made a name after "patient" only possible. Those were fixed before this was
    written; none of it moved a validation number. The test set was measured before
    the fixes: there, 212 of the 555,242 flagged values with fake PHI, names after a
    lead word in Series, Study and Requested Procedure Descriptions, went from
    "likely" to "possible". The fixes put names after "patient", "pt", "attn" and
    "attending" back to "likely", though after "PT" in capitals the second review's
    fixes make them "possible" again; after "for", "per" or "by" they stay "possible".
    Measured again with the final rules, the test set's split between "likely" and
    "possible" was the same as the first time.
  - A second review tried more invented strings. A dotted initial let "Mr L. Spine"
    pass as a name; a name after "for" or "by", or an accented name after "R.", hid a
    surer reading ("by Avery K. Quill", "L. García"); and SSNs after "SS#:" or
    "S.S.N.", spaced SSNs after any other word, phone numbers after a label, names
    with two initials, after "DR." in capitals or with a title in DICOM's form, months
    in Spanish, French or German, an email in a long file name and a first name before
    an eponym's noun ("Kelly grade") went unflagged. Those are fixed. Flags went down
    to "possible" for a name after "PT" in capitals, which also starts technologists'
    notes ("PT MOVED DURING SCAN"), and for a name that ends in an eponym, after "R.",
    "for" or "by" ("R. Baker Cyst", "for Avery Smith fracture"). On the earlier
    review's examples that should stay quiet, "possible" flags went from 74 to 79
    ("Taylor view", "b 100 50 1000") and "likely" ones stayed at 15. No validation
    number moved, and the test set, measured again with the final rules, gave the
    same header numbers as before both reviews' fixes. Long texts with thousands of
    matches, or long runs of joined words, now take time in proportion to their
    length: 200 KB of "Smith-" took 7 s and takes about 30 ms.
  - A third review found that the fix for "Mr L. Spine" had also silenced a family
    name that's an imaging or everyday word after an honorific and an initial ("Dr J.
    Long", "Mr K. Stone") in free text, file names and paths, and in a person's tag
    that also holds a digit, and that a month whose accent is a separate mark, as
    macOS writes file names, wasn't read ("4 février 1967"). Both are fixed. One
    initial other than C., L., R. or T. vouches for a name again, which also makes "Dr
    B. Knees" likely again; "Dr R. Long" stays a miss. No validation number moved, and
    the earlier review's examples gave the same flags. The test set wasn't measured on
    these fixes alone: with the final rules, its header numbers were the same as
    before any review's fixes. What else it found is listed under False alarms and
    Misses below.
  - Flattened views (see §2): a short view gets a second, padded look. Painted labels
    found went from 22% to 26% on the validation volumes and from 21% to 24% on the
    test set's, with the same volumes falsely flagged (1 of 108, and 6 of 167). On the
    test set, false boxes went from 8 to 9.
  - Flattened views of thick slices (see §2): lettering no taller than one of the
    volume's rows is left out. On the validation volumes the same 1 of 108 is falsely
    flagged, and painted labels found went from 3,666 to 3,667 of 14,011. On thick
    copies of the validation CT and MR volumes, made by averaging or skipping slices,
    falsely flagged volumes went from 34 to 2 of 243, and labels found stayed at 19%.
    On the test set, falsely flagged volumes went from 6 to 2 of 167 (CT 5 to 2, MR 1
    to 0) and false boxes from 9 to 4, and labels found stayed at 24% (4 fewer of
    21,604, all on MR and under 8 rows tall). But those false hits were first seen on
    the test set, and the rule was looked for because of them, so its number there
    flatters it; a fair one needs thick-slice exams it hasn't seen. The 2 CT volumes
    left have each row repeated 3 times. There a speck in a single slice is too short
    to pass for an upright character, and their 4 false boxes hold lettering taller
    than one row, so the rule leaves them: they aren't the specks it was made for.
    Views over 1024 rows, which the detector shrinks, haven't been checked: on them, a
    block two rows tall can pass for a character.
  - On-screen check: a canvas's alpha channel no longer sets the top of the picture's
    range. On the same canvases it changed no flag; it matters only for a render that
    never reaches full brightness in any colour.
  - Header chip: a tooltip, and words that wrap instead of being cut off (see §1).
    Unrelated to PHI, a NIfTI volume's first window is now set only on panes that
    already show the volume, which fixes an intermittent console error.
  - Tried and not kept: retrained text models. Three new recipes and the shipped one
    were each trained three times, with different seeds, and judged by a rule fixed
    before training. Two, both with more PET examples, found about 1 point more
    invented text (leaving out single letters) on validation series they hadn't
    trained on, mostly on PET, with every seed. But every new recipe raised false hits
    on the flattened views of text-free validation volumes, which the shipped recipe
    kept at 1 of 108 with every seed: they went to 1 to 3 for the one that also paints
    fainter text, and to 4 to 5 for the one also trained without the curated MR series
    that keep real text (see below), which added false boxes on MR slices too. Trained
    only without those series, a model found their text in all 7 such validation
    series with every seed, but only 0.2 points more invented text on average, within
    the shipped recipe's own spread across seeds, and its false hits went to 3 to 5.
    So the shipped models stay. Treating comments made only of imaging words as notes
    would have quietened 5 more de-identified validation exams, but would have turned
    1,179 flagged comments holding fake PHI into notes.
- **The reader as a filter** (10 November 2026, public scans, numbers only: 59 CT and
  23 PET series of whole bodies and heads, and MIDI-B's 60 validation MR series). CT
  series with a text flag on their slices went from 17 of 59 to 1 of 59; 13 of the 17
  sat at the bottom centre of the image, where the table is. PET and MR slices had no
  flag to remove (0 of 23 and 0 of 60), so those two are untested for this. In the app
  itself, over 8 PET and 8 CT volumes turned to 8 angles, text cards went from 4 CT
  series and 1 PET to none. The cost: of invented text found on one slice of a long
  series, 5% is dropped (1% in a corner, 12% over the patient), and text on half the
  slices or more never is. Flattened views kept 91% of painted labels and 2 of 10
  false boxes with the unread bar at 0.85 (it's 0.9 now, see below). The rule and the
  bar were chosen on these same false boxes, so there's no held-out number, and what
  the on-screen rule costs real lettering hasn't been measured. Enlarging crops smoothly before reading took invented names misread
  as marker words from 4 to 1 of 1,346.
- **The outer layer** was measured on invented print painted onto its picture over the
  chest of the 59 CTs, not in the voxels and not on real clothing: letters 10 to 50 mm
  tall, ink from -300 to 1000 HU. It flags 24%, where the ordinary front view flags 1%;
  54% of the densest ink. Of its 88 false boxes, the reader accepted 1. It's the
  reading that limits it: the detector found 51%.
- **Clothing** (10 November 2026, after a curator saw mask boxes on shirt buttons and
  no flag on a small raised label sewn down a shirt). All of it is measured on
  invented things, painted into the voxels of public CTs or onto their slices: none
  of it has seen real clothing.
  - Text on its side: of 48 lines painted reading down a slice's edge and 48 reading
    up, the detector found 30 and 36 as they lay, and the reader made out 3 and 6 of
    those. With the two turned looks it finds 46 and 48, and the reader, turning its
    crops, makes out 38 and 39. Slices get the turned reading but not the turned
    looks, which treble the detector's work.
  - Rows of buttons (51 rows of 2 to 5 discs, 9 to 15 mm, 200 to 3000 HU, across and
    down): 1 was flagged as text, on the outer layer, where the reader made a word
    of it. Before the disc rule the front view flagged 4 of 14 such rows. 33 of the
    51 raise the objects flag: 20 of 22 of the dense
    ones (1600 HU and up), 13 of 29 of the plastic ones (200 to 500 HU), which blur
    under the 150 HU cut or run into the skin.
  - What the turned looks, the disc rule, the 0.9 bar and the three-character word
    cost and saved on the public scans: text flags on the flattened views are on 1
    of 59 CTs (a line down the front view that the reader made a word of), 0 of 40
    MR and 0 of 23 PET; they were on 3 CTs and 1 MR. Painted labels kept went from
    91% to 80% (CT 84%, MR 69%, PET 76%; short ones 75%), 21 of 878 of them taken
    for discs. These rules were set on the same scans. In the app itself, 8 PET and
    11 CT of them turned to 8 angles gave a text card on 1 CT, none from the pane,
    and the objects flag on 7 of the 11 CTs.
  - The objects flag is raised on 41 of the 59 public CTs, with 2 objects at the
    median and 30 at most; 27 of those CTs hold something of 2000 HU or more. Nobody
    has looked at those scans, so how many of the 41 are real objects isn't known.
    On a plain row of buttons it's the flag a curator gets instead of a text box.
  - **Raised stitching isn't found.** Letters 5 to 10 mm tall, stitched 1.2 mm proud
    of the cloth at -300 or -500 HU, were found by none of the views (0 of 46). A
    trial picture of the surface's relief let the detector find half of them (23 of
    46) but the reader made out 5, and it read a false mark on 1 of 6 CTs in each of
    two runs, so it wasn't added. Until something reads stitching, the objects flag
    is what points a curator at a clothed patient.
- **False alarms** still happen: tiny marks on a CT or MR slice, flattened views of
  thick-slice CT (2 of the test set's 50 text-free CT volumes, both with each row
  repeated 3 times; their false lettering is taller than one row, so the one-row rule
  leaves it), and the on-screen check. In
  headers, comments are flagged whatever they say, so an exam whose comments a curator
  kept stays flagged; so do a 7-digit Scheduled Procedure Step ID, which reads like a
  record number, and a few single odd values. Free text can also flag three technique
  numbers split by "/" or "_" that fit a phone number, or spaced like an SSN ("b 100
  50 1000", possible; likely after "No." or "Sec", or with one hyphen: "400-40 1500"),
  numbers after "Tel" or "Call", or with a leading 0 ("Kernel 020 300 1000",
  possible), a month in another language before two numbers ("T2 MARS 3 10",
  possible), "R." or "L." before a part ("R. Clavicle", possible), a note after
  "patient" or "attn" ("PATIENT SPECIFIC QA"; after "PT" in capitals, possible), a
  listed name before a word like "position" or "procedure" ("Fowler's position"), an
  eponym whose name is a first name too ("Taylor view", "Lawrence view",
  "Kellgren-Lawrence grade", possible), an eponym with no noun after its name or with
  a side joined to the noun ("SHOULDER LAWRENCE LT", "Salter-Harris II", "Pouch of
  Douglas", "HARRIS VIEW-RT"), capitalized words either side of a comma, read as
  "Family, Given" ("Memory Loss, Confusion", "for Memory Loss, Confusion"), and a
  modality written with a dot ("DR. KNEE") or in title case before an initial and a
  part ("Dr B. Knees"; not with C., L., R. or T.).
- **Misses** remain: single characters ("R", or a lone initial), about a third of
  compression-softened text over the patient, faint text over the patient, small text
  on small images, and handwriting. Text at an odd angle is only partly covered. On a
  flattened view of thick slices, lettering the detector merged into one box with a
  row of single-slice specks can be left out with them (1 of the 14,011 labels painted
  on the validation volumes), and lettering taller than a tenth of the view's longer
  side, or 24 pixels if that's more, is too tall for either look. In header and
  Details text: a lone family name
  that isn't on the names lists, a name in capitals with nothing before it to say so
  ("ZEBULON QUILL") or after "DR" with no dot ("DR R. QUILL"), a family name that's
  also an imaging or everyday word ("Mrs Long", "Mr Arms", "STONE^ZEBULON", or after
  two initials or one that could be a side or a spine level: "Dr J.R. Long", "Dr R.
  Long"), a name with an accent or an apostrophe near its start after a word like
  "patient" ("Patient Zébulon Quill"), a listed name whose accent is a separate mark
  after its letter, as macOS can write file names, which splits the word in two, a
  DICOM name ending in a digit ("QUILL^ZEBULON2"), a number after a two-word label
  ("Medical Record 44719") or after "Subject" or "Visit#", a phone number without its
  area code ("555-0100") or with its last four digits split in two
  ("501 555 01 00"), dates written "67-01-02", "670102", "02.01.67", "Jan-67",
  "01 02 1967" or "1967 01 02", a year alone after "DOB" or "born" ("DOB 1967"), and
  full state names in addresses (not as an address, though "Town, Statename" flags as
  a name).
- **The text reader is only checked on invented text.** In the app, on invented
  slices, it labelled "Rotation: 10.0 deg.", "AP SUPINE", "PORTABLE", "12", "KVP 120
  MAS 250", "PM > AM" and "Nb Views: 18" Non-PHI text, and kept an invented name,
  "DOB 01/02/1967", "MRN 4471902", "ST MARYS HOSP" and "L A6" as flags. Where the
  detector merges a marker with text beside it into one block, the whole block stays a
  flag. A lone character isn't found at all (see Misses), and lead markers that show
  in an X-ray as shadows, not drawn text, may not be either. It hasn't been measured
  on real images.
- **Text it was trained not to see.** Some curated MR series keep real burned-in text.
  In 6 held-out MR series, OCR reads 23 of the 25 lines the rule-based detector boxed;
  the new one finds none of them in 5 series, and one weak box, dropped as an outlier,
  in the sixth. The validation set has 7 more such series. Training took every curated
  CT, MR and PET slice as "not text", theirs included, so the fall in MR boxes in the
  table partly counts a lost kind of real text as a gain. Retraining without them
  finds that text again in all 7 validation series, but it also added false hits on
  the flattened views (from 1 to between 3 and 5 of 108 text-free volumes, over three
  trainings), so the models weren't changed. Fixing it needs a retrain that doesn't
  cost the 3D views.
- **The 3D checks are the least proven part.** The on-screen check, measured in the
  app itself (a production build, every request mocked), flags 1 of 27 text-free
  validation volumes, and finds 62 of the 102 labels painted on 17 of them: 45 of 59
  facing the camera, 17 of 43 at an angle. (The 66 given before came from an older
  build's boxes.) Its thresholds were chosen on those same volumes, and it has no
  test-set number yet. It looks at one view at a time, so lettering only readable
  from an angle nobody turns to isn't seen. The flattened views show how much
  validation can flatter a 3D check: 1 false hit on the 108 validation volumes their
  threshold was set on, but 6 of the test set's 167. The one-row rule then took the
  test set's to 2, but it was made after those 6 were seen, so how it does on
  thick-slice exams new to it is still to be measured. The flattened views find
  about a quarter of the labels painted on real anatomy (26% on the validation
  volumes, 18 to 34% by modality; 24% on the test set's), 43% and 38% of those 8 or
  more rows tall, and about a quarter of those once they're soft.
- **Hidden slices aren't scanned.** It only sees what Decimate lets through, and says so.
- **It can't read text**, so a date and a ruler's numbers look alike to it, and it can't
  tell PHI from harmless text. That's the curator's call.
- **Names in free text are only caught by a list or their shape**: the names lists, an
  honorific or a word like "patient" or "for" before them (after "for", "per", "by" or
  "PT" in capitals only a possible name, unless a word of it is on the lists), DICOM's
  `^`, "Family, Given" or "A. Family" ("R." and "L." only possible). Any two
  capitalized words that aren't imaging words are a possible name. "ZZTESTOVA" alone
  wouldn't be caught, and neither would a listed family name alone right before a
  word like "fracture", "view" or "line", which reads as an eponym, unless it's a
  first name too ("Kelly grade", possible).
- **Header rules take the header at its word.** A Series Number holding one of the
  header's own dates is let go only when the header says its identity was removed and
  its dates were shifted; a file that says so wrongly would hide a real date there,
  though the date note still shows. Codes shaped like an anonymizer's ("ANON",
  "DEID", "PSEUDO", "SUBJ", "STUDY", "TRIAL", "RESEARCH", "PHANTOM", "TEST" or "CASE",
  or a longer form of one, and a number) never count as a record number, so a site
  whose real record numbers look like that loses that Patient ID flag. And the newer
  patterns can flag a few things that aren't PHI: a lot or coil number written "ID
  4471", three numbers split by slashes that fit a phone number ("250/300/1000"), or
  a month before an apostrophe and two digits.
- **The face check finds heads, not faces.** Its numbers come from invented CT and
  PET volumes and from public TCIA scans (38 CTs gathered for heads, 23 PETs with
  their CTs, and the 108 validation volumes), not from UAMS exams.
  - **Partial heads.** With ABDOMEN in the header, 4 of the 5 public CTs that hold
    part of a head but not the top of the skull get a card from their sinuses (none
    did before), and 62 of 86 such heads on a fresh invented set. Missed: scans that
    start at the nose tip or the upper lip, slices 3 mm or thicker (the sinus walls
    blur), heads turned 15° or more, children's mixed teeth, and toothless heads with
    no skull ring above. The 4,343 real non-head CT levels showed no sinus pair, no
    teeth and no ring. On thin-sliced (0.625 mm) partial heads where it finds no
    face, the check takes about 20 ms longer: 59 and 81 ms on the two slowest
    invented scans.
  - **PET.** Of the public PETs with a face, 5 of the 6 the search was tuned on get a
    box (1 before), all 4 NAC ones with raised arms included, and 3 of the 5 held
    back (2 before). Missed: a NAC PET with values below zero, which takes the CT
    path, and NAC PETs with the arms down. No public PET without a head gained a box.
    On invented PETs without a head, 3 of 1,975 and 26 of 4,282 got a false box, at
    most 3.3% of any family.
  - On a fresh invented set of 48 heads in holders, masks, cradles and casts, 38 were
    found. It missed all 9 newborns, as the earlier code did: their vault rings span
    under 40 mm. It also missed one very noisy 1-year-old (noise SD 50) that the code
    before the cast guard found.
  - **Heads bent forward.** On 12 invented whole-body CTs with the arms down and the
    head bent forward by 15° to 70°, labelled CHEST or ABDOMEN: up to 30° the skull
    is found, from 35° to 55° the face's own anatomy is, and at 60° and 65° only the
    top of the head was, which gave a "possible" card, and at 70° no head was found.
    With the skull searched for across the top of the body, all 12 get a "likely"
    card. On 16 more bent 70° to 110°, some lowered in front of the chest as far as
    the shoulders or below, some with the scan starting inside the head, 14 get one
    (1 before). The 2 missed have the head lowered 80 mm into the chest, which only
    an invented body allows, and their skull rings span 35 mm, under the 40 mm
    needed. No other invented volume's card changed (121 without a head), nor any
    outcome on the public CTs (38 neck and chest, 36 MIDI-B). The search adds about
    20 ms to a CT with no head (46 ms at most on the MIDI-B CTs).
  - **Severe spinal deformity.** On 40 invented whole-body CTs with the head bent 60°
    to 120°, carried 90 to 250 mm forward, often running off the image, and some
    lying on its side or cut by the top of the scan, 37 get a card (10 before reading
    from the front and the side and looking for teeth). It hasn't been measured on a
    real deformed spine. A CT with no head takes about 100 ms instead of 40 (180 ms at
    most), and on whole-body CTs now read for teeth under a wide top, 115 ms instead
    of 70 at the median.
  - **A skull cut off above the jaw.** On 30 invented whole-body CTs starting above
    the teeth, 28 get a card (7 before), and the 2 missed have their teeth outside the
    image. With the teeth check alone on public CTs: 4 of 4 neck and head CTs with
    teeth, 7 of 9 whole-body CTs with a face, and none of 82 with no face (31 starting
    at the shoulders, 39 MIDI-B, 10 whole-body with no head, 2 unknown). Those rules
    were set on these same scans, so there's no independent number. Of 247 other
    invented volumes, 26 heads gain a card and one child abdomen with barium-coated
    gas loops gets a false one. A jaw with no teeth of its own isn't found this way.
    With the head bent down so that the teeth lie under shoulders reaching the top of
    the scan, 23 of 24 invented CTs get a card (2 before).
  - **Stacks not cut head to foot.** Two real exams showed what this breaks, known
    from screenshots only: a CT cut left to right with slices about 2.5 mm apart, and a
    PET cut front to back with slices about 2.7 mm apart and pixels about 7 mm. Public
    scans re-cut to those shapes: PETs with a face 0 of 11 to 8 of 11, as many as head
    to foot; PETs with no head keep the 3 of 10 false boxes they had (1 of 10 head to
    foot). Whole-body CTs with a face 7 of 9 to 9 of 9; with no head, 2 of 10 get a box
    before and after, none from teeth or a skull. Invented CTs cut left to right with
    the skull gone and shoulders at the top, 0 of 24 to 24 of 24. Head-to-foot results
    didn't change on 38 public head and neck CTs, 157 MIDI-B series or 21 whole-body
    PET/CT CTs, and of 317 invented volumes only three deformed heads gained a card.
    These rules too were set on these same scans, and neither exam has been measured.
  - **NIfTI.** With no body part to go on, a NIfTI's head-sized top gets a box only
    with the top of a head, a skull or a face's own anatomy in view, and a note
    otherwise. On invented NIfTI-like volumes that cut false boxes on non-heads from 34
    of 208 to 2 (CT-like) and from 10 of 66 to none (MR-like); the partial heads that
    lose their box (16 of 46 and 2 of 4) still get the note.
  - **False alarms.** The cast guard cut the invented casts that read as skulls from
    18 to 0 in the first spica and leg-cast sets, 28 to 4 in its builder's set, and 41
    to 4 in a held-out set. Casts wrapped in soft bandage can still read as a skull
    and get a "likely" card (those 4 of the 41). So can casts with a soft layer
    between two dense layers, such as fibreglass over plaster with padding between, a
    back slab under bandage and fibreglass, or a cast in a dense trough or frame with
    gel or a towel between. On a fresh invented set of 88 cast-like and other
    ring-shaped negatives (QA phantoms and binders among them), 31 still read as
    skulls, against 57 before the cast guard. Every stricter rule tried lost heads in
    holders and masks.

## 7. Testing

[tools/phi-benchmark](../tools/phi-benchmark/README.md) measures the detector and header
rules on real, public images, and rebuilds the models. Beyond that it's manual; no
automated tests were added.

1. Open a DICOM stack with burned-in text. The chip says it's reading the details,
   then waiting for the images, then counts up while it scans. The panel lists the
   text with a crop, thumbnails carry badges and a box round the flagged text, and
   the scrollbar has a tick. Press J: the view moves to the text, which is in
   brackets.
2. Press X and P to work through the flags, and watch the ring fill and the chip
   change. Reload: the decisions are still there, and so is "Ignore everywhere".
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
