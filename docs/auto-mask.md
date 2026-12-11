# Auto-mask mode

A mode of the Mask page, for going through a queue. Instead of one selection drawn
by hand, each thing the [PHI check](phi-check.md) flags on the image gets a mask
box of its own. Curators check the boxes, remove the wrong ones and draw any that
are missing.

**Audience:** developers working on the mask route or the PHI check.

**Modes (2026-11-24):** drawing several boxes no longer depends on Auto PHI
masks. The Mask page's **Single | Multi** switch (`MaskModeSwitch`, option
`maskMode`) decides whether a drawing is one selection or a box of its own.
Auto PHI masks (`autoMask`) only adds the detected boxes
(`setMaskBoxDetection` in `autoMaskStore.js`). Everything below about drawn
boxes applies in Multi with or without it. The mode change is not browser-run yet.

**Status:** tested in the real app with invented exams and a mocked backend. Not
tried on UAMS exams. **Accept only works when one box is left**, because the server
stores one mask per exam (see [§4](#4-what-saving-more-than-one-box-needs)).

## 1. What curators see

| Where | What |
|---|---|
| Review bar | **Single \| Multi** chooses the mask mode. Single is one selection drawn by hand (the green box, labelled Selection). Multi makes every rectangle a box of its own. Each mode keeps its own masks: Multi's boxes are hidden in Single, and the green selection is hidden in Multi, and each comes back when its mode is chosen again. **Auto PHI masks** adds a box for each PHI flag; it needs Multi, so turning it on chooses Multi, and choosing Single turns it off until Multi is chosen again. In Single the PHI check's own outlines and its Non-PHI text labels aren't drawn on the image (2D or 3D); a flag shows there only as an Auto PHI masks box. Both choices are kept across exams and reloads |
| DICOM review page | The same switch in the stack's slice column. The boxes are a preview there: shown, and removable with × or Not PHI, but not drawn, moved or saved ([§2.7 of the slice browser](stack-slice-browser.md#27-auto-mask-boxes)) |
| Panes | A solid box for each flag, in the flag's colour, labelled Text box, Face box or, for a box the curator drew, its name: "Box 1", "Box 2" and so on, or the name typed for it in the Masks panel's list. Each added box has a colour of its own. The 3D pane shows them too, read-only |
| Slice scrollbar | A tick for each box |
| Stack's slice thumbnails | The same boxes, each on the slices its pane shows it on. [PHI?](stack-slice-browser.md#26-phi-filter) lists the flagged slices and any with a drawn box |
| Masks panel | Its own side panel, at the top of the right column until a curator moves it, shown while there are boxes: in Multi, or with Auto PHI masks on. Safe Screenshot treats it as it does the PHI Check panel. How many boxes there are, how many were removed, and the boxes the curator drew, ten at a time with the rest scrolling. Each row has the box's colour, its name (click it to type another; Enter keeps it, Escape doesn't), its slices (click to go there), an eye to hide or show that box on the image, and a bin to remove it. A grip at the row's start drags it to another place in the list, which Undo puts back. **Remove all** takes every drawn box away in one step, which Undo brings back |

| To | Do |
|---|---|
| Remove a box | The × on it, **Delete** with it chosen, or **Not PHI** on its flag |
| Add a box | Draw on the image under the selection tool. Each rectangle is its own box, a slice either side of the one drawn on, so in a volume's other panes it is a line |
| Give a box depth | Draw a rectangle across its line in another pane, and the box grows to cover both, as two rectangles make one selection outside this mode. Or drag the line's handles, which sit outside a thin box so they don't cover one another. Once a box has depth, a rectangle drawn across it is a new box |
| Change a box | Point at it and its outline and handles show. Drag the box or its label to move it, a handle to resize it. The press chooses it, so the handles stay when the mouse leaves. Of two overlapping boxes the smaller is on top. A press on a box never starts a new one: to put a box inside another, draw it beside and drag it in, or hide the bigger one with its eye first. Detected boxes can't be changed until the scan finishes, because the next slice's results would undo the change |
| Take back a change | Undo and Redo, which keep their steps through a switch to Single and back, until another exam opens. Clear removes added boxes and puts reshaped ones back, and leaves removed ones removed |

What gets a box: burned-in text, a face zone, and text found on the flattened views.
Text that reads as a marker or caption gets none, and neither do a header's flags,
which have no place on the image, or the objects on the patient (buttons, zips,
jewelry), which are there to be looked at.

## 2. How a box is worked out

| Kind | Box | Masking |
|---|---|---|
| Text | The flag's region, past it by two text lines sideways and one up and down, and a slice each way in a volume | Blackout, cuboid |
| Face | The zone, padded 15% | Mask, cylinder, because blacking out a head-sized box takes the brain with it |
| Added | What was drawn | The Tools panel's function and form |

Detected boxes aren't stored. They're worked out from the flags whenever those
change ([autoMaskBoxes.js](../src/features/auto-mask/autoMaskBoxes.js)), so boxes
appear as the scan finds them. Removing one is that flag's Not PHI decision, so it
shows on the flag's card and survives a reload. Only what curators add and reshape
is kept, for the life of the tab, in the same slice numbering as
[lib/maskDrafts](../src/lib/maskDrafts.js), so a change of Decimate doesn't move it.

## 3. Modules

All in [src/features/auto-mask/](../src/features/auto-mask/):

| File | Responsibility |
|---|---|
| [autoMaskBoxes.js](../src/features/auto-mask/autoMaskBoxes.js) | From flags to boxes |
| [autoMaskStore.js](../src/features/auto-mask/autoMaskStore.js) | Added and reshaped boxes, undo and redo, what Accept can do |
| [useAutoMask.js](../src/features/auto-mask/useAutoMask.js) | `useAutoMaskBoxes` shows the boxes (the review page's preview uses it alone). `useAutoMask` adds the Mask page's drawing and Delete key |
| [maskBoxControls.js](../src/features/auto-mask/maskBoxControls.js) | The × and the dragging on a box's mark |
| [MaskBoxPanel.jsx](../src/features/auto-mask/MaskBoxPanel.jsx), [MaskBoxSummary.jsx](../src/features/auto-mask/MaskBoxSummary.jsx), [AutoMaskToggle.jsx](../src/features/auto-mask/AutoMaskToggle.jsx) | The Masks panel and when it shows, the summary in it, and the switch |

The boxes are drawn by the PHI check's marks, on every pane: while the mode is on,
`shownFindings` hands them the boxes instead of the flags. A safe screenshot still
blacks out the flags.

Drawing uses the selection's labelmap as a scratch surface. Each rectangle is read,
made into a box, and cleared, so the next one doesn't merge with it.

## 4. What saving more than one box needs

Accept submits a single box left in the mode through the existing endpoint, with its
kind's masking. With more than one it says the server can't take them yet, and
sends nothing.

Everything on the server stores one box per exam, all in the public
[oneposda](https://github.com/UAMS-DBMI/oneposda) repository:

- `MaskerParameters` in `posda/fastapi/app/papi/routes/masking.py` is one box, and a
  POST replaces it. Extra fields are dropped, so a list can't be sent as it stands.
- `masking.masking_parameters` holds that one box.
- Nopperabo (`nopperabo/src/nopperabo/nopperabo.py`) runs `masker` once with it.
  Running it once per box would have to hash UIDs only once.

Masking twice from the browser can't work: each POST overwrites the last, and the
worker masks the input images, not the previous output. Merging everything into one
box would also mask all the anatomy between the boxes.

## 5. Limits

- The detector misses text, so curators still have to look for what it missed. See
  [§6 of the PHI check](phi-check.md#6-what-it-doesnt-do).
- A flag lumping many small text spots (past the 12 listed) has a box for each
  spot, but they're removed together.
- A slice-thin box from dragging a handle is refused at Accept, as a selection is.
