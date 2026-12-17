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
| [shownRange.js](../src/features/phi/shownRange.js) | The range of values an image is shown over, and which images get the extra looks |
| [softLettering.js](../src/features/phi/softLettering.js) | The step that parts soft lettering from its glow, for the detector and the reader |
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
| [PhiPaneNote.jsx](../src/features/phi/PhiPaneNote.jsx) | Note over the 3D pane |
| [phiViewportMarks.js](../src/features/phi/phiViewportMarks.js) | Brackets on 2D panes; ticks on the slice scrollbar |
| [phi3dMarks.js](../src/features/phi/phi3dMarks.js) | Boxes on the 3D pane that turn with the view; checks what's on screen |
| [volumeProjections.js](../src/features/phi/volumeProjections.js) | Flattens a volume into views from the front, the side and the top, and a CT's outer layer from the front |
| [viewHits.js](../src/features/phi/viewHits.js) | Which hits on those views are text, and the objects worn or lying on the patient |
| [stitchedLettering.js](../src/features/phi/stitchedLettering.js) | Stitched or embossed lettering found by its strokes, where there's no separate character to find |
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
regions, the rest share a row, made up after the reader has had its say, so it never
holds a look-alike the reader dropped (the reader takes its regions too, up to 200
readings an exam). A region stays the size of a label. A new box is held against the
whole region only while the region is at most 2.2 times the largest box any one
slice gave of it, and against the box of its latest slice after that. Two regions are
joined as pieces of one label only when, on one slice or two next to each other,
their boxes adjoin and fill the box round both regions to within 2.2 times. Before
this, look-alikes scattered through a long series joined up once they were all laid
on one plane: on a public 351-slice CT, 222 small boxes on 162 slices became one
region covering 94% of the image, dropped only because it was on 46% of the slices,
just under the half that keeps a label, and on a curator's whole-body exam one was
kept and its mask box covered the patient. Now that series gives 97 regions, the
largest 3.4% of the image, and none is kept; the 29 public CT series give no text
flag at all, as before. A reading is filed under the box that was read, not under
the region's id: two regions close together can swap ids as slices come in. The
series then gets its own say:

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
- **A second look as the image is shown** ([shownRange.js](../src/features/phi/shownRange.js)).
  The detector scales an image's own range of values to 8 bits. A radiograph stored at
  12 bits is often shown through a window or VOI LUT covering a small part of that,
  and text that's plain on screen then comes out a few grey levels: invented X-rays
  with clock, "PM > AM", "R 18" and "PORTABLE" overlays lost all their text that way.
  So when the image's window (or the rising part of its VOI LUT, whichever is
  narrower) covers under half the range the detector used, it looks again over that
  window, and a line found both ways counts once. On those X-rays every line was
  found that way, but "R 18" on inverted images at the smallest text size (12 of
  72), with no boxes on 12 without text. The slices of a CT, MR or PET series keep
  the one look their rules were measured with. A picture saved under one of those
  modalities that isn't such a slice does get it: a Secondary Capture, an image type
  with SECONDARY, MIP, PROJECTION, SCREEN, LOCALIZER, SCOUT, DOSE or REPORT in it, or
  an exam of fewer than 6 images. An invented PET MIP stored the way one would be
  (captions at the top of its window, hot organs twelve times higher, PET storage
  class) had "No signs found" before and both captions found after.
- **Soft lettering** ([softLettering.js](../src/features/phi/softLettering.js)). The
  shadows of lead markers and captions with a glow stand only a little above the glow
  they sit in, which joins the letters into blobs. On a curator's screenshot of a
  radiograph (a clock marker, "PM > AM", "PORTABLE") the detector found neither line.
  For a grey image of an exam with fewer than 6, it also looks at the picture with
  everything coarser than the letters taken out and the rest made four times
  stronger, at four radii (5, 10, 20 and 40 pixels of the shrunk picture): on that
  screenshot it then found both lines at five sizes. The same step takes noise and
  fine anatomy for lettering, on one in three of 1,257 windowed public CT slices with
  no text, 6% of them at 0.95 or more, so the score can't vouch for it. What only
  these looks find is kept apart from everything else (a box a line, never merged
  with an ordinary box or region, so the ordinary results are exactly what they'd be
  without the looks) and is text only once the reader has read it, from the same
  softened picture, as a sure word of 4 or more characters, or as marker words with
  one of 2 or more. On those CT slices 1 false box in 995 passed as a flag. On the
  screenshot "PM > AM" reads and becomes Non-PHI text; "PORTABLE" doesn't at that
  size, where the digits above run into it, and stays unlabelled. Invented lettering
  blurred by 14% of its height is found by these looks and not read, so it's still
  missed; at 8% the ordinary look finds it. Those regions aren't in the list until
  they've been read, so the store hands them to the scanner apart (`textToRead` in
  the snapshot): without that nothing ever read them. In the app, on CR files made
  from that screenshot at 1 to 4 times its size, "PM > AM" was labelled Non-PHI text
  at 1, 3 and 4 times and missed at 2; "PORTABLE" is a Text? flag at 2 and 4 times.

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
text's ink. The label button in the PHI panel's title (on by default, remembered in
this browser) shows or hides those blue labels; while it's on they show in the
auto-mask mode too, beside the mask boxes, since a caption gets no box of its own.
Anything else stays a flag, with one exception. When the reader can't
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

On a PET whose brain is faint (many tracers other than FDG), a hot liver or the kidneys
can be all the first search sees, and they're the size of a head, so the box used to
land on the belly. A stretch with 60 mm or more of trunk above it is now turned down,
and the body is searched again, cut low enough to show a faint head. This is checked
on invented PETs only. It can still go wrong when the scan starts below the chest, when
the head is fainter than the rest of the body, or on an uncorrected PET with very hot
kidneys.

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
  line of letters. Its ink is cut at three heights between its ground and its strokes,
  since a button is denser than the collar it's sewn to and only a higher cut leaves
  it clean, and a disc has to be at least half the hit's letter height across. A hit
  is dropped too when it lies on two or more round things of the outer layer (below):
  anything denser than water before the body, 4 to 40 mm across. Every other hit is a
  flag only when the reader makes a word of it. On a brightest-voxel view a hit
  scoring 0.9 or more goes unread, because labels seen this way are often too coarse
  to read, but only when its line lies level and not on an object the patient wears: a
  column of sternal wires, clips or vertebrae scores as high as a line running down.
  A hit that reads as a marker word or a short number, or that couldn't be read at
  all, is no flag here: on a slice unread text stays a flag, but chance marks are far
  commoner on these views. On these views and on the pane the reader has to be sure
  of a word of three characters, and of four when the hit is read more than one way,
  and a word made only of rings and strokes (O, 0, 8, I, l, 1) doesn't count: buttons
  and the seams beside them read as those. A reading's time limit (20 s) runs from
  when it starts, not from when it's queued: the reader takes seconds to start up and
  reads one hit at a time, and hits that only waited their turn used to count as
  unread and stay flagged.
- **The outer layer** (same file, CT only). Brightest-voxel views can't show what's
  worn: bone outshines print on clothing or a badge. So one more picture from the
  front keeps, for each ray, the brightest voxel lying before the body, which starts
  at the first run over -150 HU and 8 mm thick (the 2 voxels just before it are the
  skin's blur), plus anything denser than tissue in the body's first 2 mm, for print
  lying on the skin. It's cut to -700 to 500 HU. Folds and seams score as well as
  letters here, so a hit is flagged only when the reader is sure of a word of it. A
  flag shows as seen from the front, and turns the 3D pane there. On an axial or a
  sagittal stack each of its rays lies within a slice, so it fills in as the slices
  come. On a coronal stack a ray crosses every slice, so the slices' pixels are held
  and the layer is made once they're all in, a short turn at a time (`finish`). A
  NIfTI, which doesn't say it's a CT, doesn't get this picture. Lettering that's
  only raised from the cloth, as stitching is, lies within the skin's blur and doesn't
  show in it: the relief picture is for that.
- **The surface's relief** (same file, from the outer layer's walk, and only for
  voxels no coarser than 0.9 mm across and 1.3 mm between slices). Stitched or
  embossed lettering shows in a 3D rendering by its shape alone. So each ray also
  keeps where the surface is, to a fraction of a voxel: where its density first
  reaches -600 HU, which a shirt's single layer doesn't and thread, seams and skin
  do. Each depth is set against the mean of the 12 mm of surface about it, and the
  difference (cut off at 1.5 mm) is the picture: what stands proud is bright. It's
  drawn at half the finer voxel pitch and goes past the detector in tiles of 1024
  pixels sharing 256, because the detector shrinks anything larger, and small
  lettering with it. A hit is a flag when the reader makes a word of it, or unread
  when it scores 0.9 or more, whichever way its line runs: hand stitching is often
  past reading, and on public scans this picture has few hits of any kind. Its flags
  stay at "possible", and their card says the lettering stands proud.
- **Stitched lettering**
  ([stitchedLettering.js](../src/features/phi/stitchedLettering.js), on a CT fine
  enough for the relief picture). The detector looks for separate characters, so
  joined-up script, as on an embroidered logo, gets past it on every picture: there's
  no character in it to find. It's looked for by its strokes instead. Each ray keeps
  two more surfaces, where density first reaches -600 HU and -150 HU, with nothing
  asked of what lies behind: a stitch on a loose shirt has air behind it. A level
  shows lettering when it lies above the cloth and below what the lettering is made
  of, and that differs (§6). Thread on a thin shirt (cloth from -950 to -670 HU,
  thread from -600 to -450) shows at the first and is gone by -450. Dense print or
  thick embroidery (up to -40 HU, on thicker cloth) shows only at the second. At a
  level the cloth itself half reaches, the surface breaks into islands of cloth and
  the lettering is lost among them, as it was at -700 HU. On each surface's relief,
  anything raised by 0.25 mm and narrower than 4 mm is a stroke. Strokes within 2 mm
  of each other make a patch, and a patch is flagged when all of this holds:
  - it has 40 mm of stroke or more (four or five small letters; a buttonhole's ring
    of stitches is about 30 mm);
  - it's 15 to 220 mm long and 5 to 80 mm high (a few lines of print fit), and its
    strokes fill 12% to 60% of its box;
  - its outlines face every way: no more than half of them one way of four, or 85%
    two;
  - its strokes are of one width, to within a quarter;
  - the ground for 5 mm round it is calm: no more than 6% of it raised and thin too;
  - its strokes wind: on average they run one and a half times their own reach or
    more, where a fold or a cord runs once;
  - with under 75 mm of stroke it's a short word or a small logo, and has to look the
    part more closely: no more than 45 by 20 mm, filling 15% of its box or more, its
    strokes no wider than 2.2 mm on average. A cord, a tube or a deep fold comes to
    as much stroke, but runs wide.

  Left out before that: seams and hems (a piece 15 mm or longer that's thin and no
  longer than it reaches), pieces of 0 HU or more over a fifth of themselves (a
  button's rim, a clip, a lead), and patches within 4 mm of the picture's edge (what
  the edge leaves of its own lies within 3.5 mm on public scans, and a scan often
  ends just under a chest logo).

  On the -150 HU surface only print is left, and print isn't stitching: its letters
  stand apart, in lines one under another. So there strokes up to 4 mm apart make a
  patch, the ground may be 15% raised (the lines beside a line), and 120 mm of
  stroke is asked, since what else is that dense and thin on a patient (a cord, a
  lock of wet hair, a fold of skin) comes to less. Lettering found at both levels is
  one finding, the larger box.

  It can't read what it finds. The flag is "Stitched lettering or a logo" at "possible",
  with the patch's relief on its card and a box in the auto-mask mode, like any text
  in the 3D view, and it gives way to a text flag on the same place. A textured
  cover (a woven blanket, a crumpled sheet) raises strokes everywhere, and lettering
  on it isn't found.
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
  stacked slices leave as ridges, and the reader has to make a word of it, since a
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
     details before loading, so the Previous mask's amber box can go up with the
     panes.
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
- **The on-screen 3D check doesn't hold the page.** While the 3D view moves, it reads
  the view every 2 seconds as the check sees it: full sharpness, on black. On the
  Native renderer the next frame drawn is copied as a `VideoFrame`, and a worker reads
  its pixels ([pictureReader.js](../src/engine/volume3d/pictureReader.js)). The page
  waits about 6 ms, not the 25 to 150 ms a `readPixels` of the whole picture took, and
  the pixels are the same to the byte. The camera is taken with the copy, so a mark
  goes where the view was. A browser without `VideoFrame` reads the old way.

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
- **The slice numbers readout**
  ([phiSliceNumbers.js](../src/features/phi/phiSliceNumbers.js)) does the same for a
  2D image whose text the check missed. On the dev server only, the curator zooms
  the stack pane onto the text and runs `copy(await mirabelleSliceNumbers())` in the
  browser's console. It says how the image's values are stored and shown, what the
  scan kept, how soft the edges in the pane are, and what the detector makes of the
  part in the pane handed to it other ways (as stored, as shown, smaller, larger,
  sharpened, and the pane as drawn): sizes in pixels, value levels, counts and
  scores. The text is never read, and no pixel or word is in it.
- **The numbers readout** ([phiNumbers.js](../src/features/phi/phiNumbers.js)) is how
  the check gets tuned on an exam nobody but its curator may see. On the dev server
  only (a built app doesn't hold it), the curator zooms the 3D pane onto what the
  check missed and presses **Copy numbers** on the pane (or runs
  `copy(await mirabellePhiNumbers())` in the browser's console), then pastes the
  result. For each flag of the 3D views it also says why it was raised: its size,
  whether it's discs, and how long a word the reader was sure of. It looks along the pane's line of sight and reports how
  dense the surface is and how far its layers stand off the body, and for a few
  pictures of that surface (its relief at several densities, its shading, its
  density, what lies before the body, and the pane as drawn) what the detector and
  the reader made of each: counts, sizes in millimetres, scores, and how long a word
  the reader was sure of. It also lists the patches of strokes the stitched-lettering
  rule weighed on the exam, each with its measures, where its middle is as a share of
  the picture, and the rule that turned it down: the longest, and apart from those
  the ones the pane is showing, nearest its middle first, so that with the pane
  zoomed onto a logo the list is what the rule made of that logo, each with the
  density level it was found at. Last, it runs
  that rule on the pane's own view of the surface, taken where density first reaches
  each of seven levels from -900 to -150 HU, and says for the middle of the pane how
  dense the surface is, how far it stands proud at each level, and how much of it is
  raised and thin: whether a logo's thread registers at all, and at which level it
  shows best. It holds no pixel,
  no picture and no word that was read, and none of the header's flags. Keep it that
  way if it's changed.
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
  - **One real exam, by its numbers** (11 November). A curator's exam kept a
    "Possible" text flag on two collar buttons, and a small stitched logo running
    down the shirt went unflagged. Its numbers readout (§4) showed a CT of 0.43 mm
    voxels; the buttons' flag came from the outer layer (score 0.78), where the
    reader had made a word of two buttons and what lay beside them; and a relief
    picture at -600 HU held a weak line running down, 6 mm letters over 27 mm, where
    the logo was said to be, too coarse to read with the pane zoomed out. From that:
    readings of short numbers and readings that ran out of time no longer count on
    the views, the disc and round-thing rules above, the word rules, and the
    surface's relief (§2). Whether they fix that exam isn't known until its curator
    looks again.
  - **The same rules on public scans** (11 November; the earlier public scans were
    lost with a restart, so these are 32 other CT series, 29 of them usable). Text
    flags from all the views: 1 of 29 (on the outer layer, a level line of 7 small
    characters the reader made a 3-letter word of, which may be real lettering on
    something worn). Before the last tightening it was 5 of 29, 4 of them lines
    running down a brightest-voxel view or the outer layer. The relief picture was
    drawn for 20 of the 29 and had 3 hits on 2 of them, none readable and none at
    0.9. The objects flag is raised on 14 of the 29. The cost to real lettering
    wasn't measured again: the painted-label trials went with the lost scans, and
    their 80% will have fallen, since lines running down no longer pass unread and
    marker words no longer count.
  - **Invented, at that exam's resolution**: on an invented body, rows of invented
    buttons get no text flag; 5 of 6 dense labels lying on the cloth do; and of 5
    labels stitched in dense thread (-100 HU, 1.2 mm) the relief picture's check
    flags 4, two of them lying on their sides and unread. Thread at -300 HU and
    1 mm didn't reach the -600 HU surface after blurring and wasn't found. In the
    real app the same body shows one card for the dense label, one for the stitched
    one, the objects card, and none for the buttons.
  - **Joined-up script** (11 November). The curator's logo turned out to be script
    stitched down the shirt's placket. The detector can't find a character in script:
    of 6 invented script labels stitched down an invented placket it found 1, on any
    picture. The stroke rule (§2) was built and measured on public CT, numbers only.
    27 series were resampled to that exam's voxel size (0.43 by 0.55 mm) over a block
    at the front of the body, and 12 invented script labels were painted on each
    one's real surface and blurred: small letters of 5.5 to 11 mm, thread of -300 HU
    0.8 mm thick lying on the surface or up to 5 mm clear of it, two of them fainter
    (-350 HU, 0.6 mm).
    - With nothing painted, 1 patch on 1 of the 27 is flagged. On the 20 series fine
      enough at their own resolution, 2 patches on 2.
    - On the 15 series with a plain front, 108 of 153 painted labels are found: 102
      of 127 at the first thread, 6 of 26 at the fainter one. On 5 series whose front
      is a textured cover, 4 of 60. On 7 whose front is something hard (a board or
      the table), 9 of 79.
    - A first rule that went by texture alone, without strokes, raised 586 patches on
      20 series. Taking the surface at -600 HU found fewer labels than at -700 (115
      against 139 of 233 in one trial), and both together 157 for twice the false
      patches.
    - On an invented shirt front at that resolution, in the real app: script down
      the placket under a buttonhole, script on plain cloth and script across the
      chest each get the card, marks and a mask box. The buttons, buttonholes and
      stitched edges get none, nor does the same shirt without lettering. The rule
      takes about 60 ms an exam.

    It didn't find the curator's logo. Their close-up showed why: the logo is about
    27 mm long, a word of some five letters, and every label painted above was two
    to three times that. A word that short has about 60 mm of stroke, under the 75
    the rule asked for. Measured the same way with 16 short words painted on each of
    the 27 series (22 to 32 mm long, small letters of 3.3 to 6.1 mm), the rule as it
    stood found 14 of 416. With the short-word rule (§2):
    - 195 of 416 are found. On the 14 series with a plain front (counted here as
      those where 4 or more of the long labels are found), 145 of 224: 102 of 140
      with strokes of about 1 mm or more, 43 of 84 with thinner ones. A word of four
      letters with 0.55 mm strokes is found on none.
    - Nothing more is flagged where nothing is painted: still 1 patch on 1 of the 27,
      and 2 on 2 of the 20 at their own resolution. The long labels above do a little
      better as well (131 of 292 over all series, 121 before).
    - On an invented placket laid out as the curator's (the logo 3 mm under a button
      and a buttonhole, a fold line 3 mm to one side, the whole of it on a slant), 5
      of 10 short words are flagged, the five with strokes of about 1 mm or more, and
      nothing else on it is. In the real app that logo gets the card, marks and a
      mask box, and the same placket without it gets none.
    - Tried and not kept: counting fainter strokes (0.18 mm proud, or 0.15 mm where
      part of a stroke reaches 0.25) made letters run together and joined them to
      what lay beside them. Fewer labels were found and more plain patches flagged.

    That didn't find it either, and the curator's own numbers said why (the readout,
    §4, with the pane zoomed onto the logo). Their shirt hangs 7 to 13 mm clear of
    the skin. In the middle of the pane the densest thing before the body is -755 HU
    at the median, -668 at the upper quartile and -448 at the 95th percentile: the
    cloth is thinner than -700 HU for most rays, and only the thread is denser than
    -600. The rule, run on the pane's own view at each level:

    | Surface level | Raised and thin, share of the middle | What the rule makes of the logo |
    | ------------- | ------------------------------------ | ------------------------------- |
    | -900 HU       | 40%                                  | part of a 778 mm tangle         |
    | -800 HU       | 30%                                  | part of a 347 mm tangle         |
    | -700 HU       | 31%                                  | part of a 300 mm tangle         |
    | -600 HU       | 9%                                   | lettering: 61 mm, 25 by 12 mm   |
    | -450 HU       | 0.2%                                 | nothing                         |

    So the surface went from -700 to -600 HU, and three numbers were tightened to
    keep that level quiet on public scans: 40 mm of stroke at least (35 before),
    winding asked of every patch and not just the short ones, and a short word's
    strokes 2.2 mm wide at most (2.6 before). The real logo's patch clears all of
    them with room (61 mm, winding 2.0, 1.1 mm wide, cover 0.23, busy 0.03).
    - Nothing painted: no patch flagged on the 27 series at that resolution, and 1 on
      1 of the 20 at their own.
    - Painted labels do worse than at -700 HU, since painted thread lies on the skin
      and this level suits thread on cloth that hangs clear: 104 of 292 long labels
      (131), 151 of 416 short ones (195), and 3 of the 10 short words on the invented
      placket (5). The painted thread is a model, and the one real logo there is
      says -600.
    - In the real app the invented placket's logo still gets the card, marks and a
      mask box, and the placket without it none.

    The picture's edge was narrowed from 8 to 4 mm the same day. That logo ends
    about 10 mm above the scan's last slice, too near 8 mm to be sure of. On public
    scans the five plain patches the edge rule alone turns down lie 0 to 3.5 mm from
    the edge, and narrowing it to 4 mm flags nothing more.

  - **Dense print, and coronal stacks** (11 November). A second exam of the curator's
    has block lettering with an emblem on a shirt, on a coronal stack at 0.63 by
    1 mm. Its readout showed two gaps. The stack had no outer layer at all, so
    neither this check nor the objects flag ran. And the lettering is far denser
    than thread (the densest thing before the body is -90 HU at the upper quartile
    and -39 at the 95th percentile), on denser cloth: the rule, run on the pane's own
    view, found the emblem at -450 HU and the whole block at -150 HU (546 mm of
    stroke, 82 by 44 mm), and nothing at -600 or -700. What was done:
    - The outer layer is now made on coronal stacks. A coronal copy of an invented
      scan gives the same outer picture and the same reliefs, pixel for pixel, as its
      axial original.
    - The rule runs at -600 and at -150 HU. With nothing painted, the -150 surface
      of the 47 public pictures raised 6 patches under the stitching rule's limits,
      of 46 to 219 mm of stroke: thin tissue before the body proper, by their
      density. Asking 120 mm there leaves 1, on 1 of the 20 at their own resolution,
      and none on the 27 at the first exam's. Joining strokes 4 mm apart and
      allowing 15% of busy ground at that level flag nothing more. Both levels
      together: nothing on the 27, 2 patches on 2 of the 20.
    - On invented block lettering in a dense material (two lines, an emblem and a
      rule line; nominal 300 HU, 2 mm thick, on cloth hanging 6 mm clear), the block
      is lettering at -150 HU (300 mm, 66 by 25 mm) and not at -600. One line of
      five letters (98 mm) isn't found, nor lines of 4.5 mm letters. In the real app
      on a coronal stack of it, the lettering is flagged (the relief check takes it
      for text at 0.91, and the stitching flag gives way to that one) and gets a
      mask box; the same stack without it gets neither.

    Whether the curator's own lettering is flagged isn't known until they look.
  - **Raised stitching, before the relief picture above.** Letters 5 to 10 mm tall, stitched 0.8 or 1.2 mm
    proud of the cloth at -300 to -650 HU, were found by none of the views (0 of 46).
    A picture of the surface's relief (what stands proud of the skin and cloth round
    it) was tried twice and not added. Over both trials the detector found 31 of 107
    stitched labels on it and the reader made out 6. On the 59 public CTs with nothing
    painted, the same picture gave 197 hits on 37 of them: ears, fingers, folds and
    tubes stand proud too. The best rule without the reader flagged 4 of 61 labels
    and 16 of the 59 CTs. That picture took the surface where a rendering's opacity
    builds up from -850 HU, which a shirt's cloth and folds reach; the one in use
    takes it at -600 HU, which the real exam's numbers pointed to, and is far
    quieter (see above).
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
