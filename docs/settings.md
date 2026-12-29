# Settings

The gear in the title bar opens **Settings**: a default for every tool, and
for most of them how long a change made on the page lasts.

Code: `src/features/settings/`.

## What a setting holds

- **Default**: what an exam starts with.
- **Lasts for** (most tool settings):
  - _This exam_: a change on the page lasts for that exam; every new exam
    starts at the default.
  - _Whole review_: a change carries on to the next exams.

A changed default never touches the exam on screen. The next exam that opens
takes it, even for a _Whole review_ setting; after that its scope decides
(`pending` in `settingsStore.js`).

The built-in defaults and scopes are what the app did before Settings existed,
so nothing changes until a curator changes something. Mask mode, Auto PHI masks
and Viewports have a **Last used** choice, which is that old behaviour: the last
pick on the page, kept in this browser. Mask mode and Auto PHI masks default
to Multi and On (user, 2026-12-17); **Last used** is still in their lists.

Saved in `localStorage["mirabelle.settings"]`, holding only what was changed.

## Sections

| Section | Settings |
| --- | --- |
| Masking | Mask mode, Auto PHI masks, Function, Shape, Noise, Fill, Result preview, Selection shown + opacity, Previous mask shown + opacity, Mask \| Review switch (Each exam, the default: every exam keeps the step it was last switched to, others open on the step the review is walked on / Whole review; `features/mask/oneExamStep.js`) |
| Mouse and touch | Left button on the Mask page, left button on review pages, right button |
| Viewing | Viewports, view on volume exams (Volume / MIP / MinIP), Stack or Tomo for tomosynthesis, Explorer preview (In the page / Floating window, at once), Full screen style |
| Panels | Title bar, Left panels, Right panels, Review actions: each Last used / Shown / Hidden, and one row for all four (at once). Floating bars: look (Solid / Standard / Frosted / Liquid glass), color, opacity, blur, reflection, refraction (at once; kept with Appearance, see [panel-toggle-placement.md](panel-toggle-placement.md)) |
| 3D | Volume opacity, Threshold, 3D view turning, 3D view turning when you move it (default Keeps turning), 3D view turning speed (0.25× to 3×, at once), Frame rate on 3D pictures (default Shown, at once), Fastest possible renderer (default On, at once), 3D view while it moves (Fastest, Smooth or Full detail; default Fastest, at once; used while that renderer is off), 3D preset per modality (CT, MR, PET, other) |
| PHI Check | Marks on the images, everyday text labels |
| Reviews | Resume a review at its last exam, or start at the first; how long the pointer stays on an exam while dragging the exam bar before it opens (0 = no delay, the default); searching from the visual review and exam numbers in the Navigation panel (on by default, at once; off brings back the IEC Explorer's search box); its button that opens the exam on screen in production Mirabelle, with that address and Copy link (shown by default, at once) |
| Assistant | Look (3D plum / Aurora); Movement: Float (the gentle bob), Levitate (rises a fifth of its size and sinks back over a shrinking shadow, holds under the pointer), Paused (no float, no turn on arriving, no glide; Aurora becomes a still picture); X-ray for the 3D plum: Off / See-through (gold skin thins to show a stone) / X-ray (dark film, bright rim, white stone; the stone is drawn in plumScene.js, the model has none); buttons Under / Around; size, show, turn, reset; closing on a click outside or Escape; Aurora studio. Kept in `mirabelle.assistant.options` (assistantOptions.js) |
| Appearance | The title bar's Appearance panel, laid in |
| Graphics | Graphics quality: Auto / Light / Balanced / Sharp for the home 3D figure, the Explorer 3D preview and turning cards, and the Aurora assistant (src/lib/graphicsQuality.js). Moving pictures draw with fewer pixels and sharpen on rest; Light draws anything that moves by itself, Aurora included, at 20 frames a second (else 30). Exam viewer panes are unchanged |
| Memory | The title bar's Memory panel, laid in |
| Saved setups | Save the theme, screen layout and settings by name; apply, export, import (below) |

**Search** (header field, focused on open with a mouse, Ctrl/⌘F) shows the
matching rows of every section, ready to change in place. A row is found by its
section, name, hint and choice names. Appearance and Memory are other panels,
so `topics` in `SECTIONS` (SettingsDialog.jsx) stand in for their rows: keep
them in step with `AppearanceControl` and `CachePanel`. Escape empties the
search first, then closes.

Full screen style and the PHI Check rows are the same switches as on the page,
so they apply at once. Auto PHI masks On picks Multi, and Single turns Auto PHI
masks off, as on the Mask page.

## Where each default is applied

| Setting | Applied in |
| --- | --- |
| Options with an `option` key in the catalog | `optionSlice` (store creation and `resetOptions`, whose payload comes from `optionsResetForExam`) |
| Mask box views | `MaskIEC` (`getMaskView` → `examStartMaskView`), `MaskReviewIEC` for the submitted box |
| Mouse buttons | `ToolsPanel` → `examStartMouseTools`; choices recorded in `toolsManager` |
| View on volume exams | the four exam viewers' load (`examStartVolumeView`); choices recorded in `toolsConfig` |
| Viewports | `VolumeView` → `openExamLayout(examKey, () => examStartPanes(...))` |
| 3D presets | `VolumeViewport3d` → `presetForModality` |
| 3D view turning | `useAutoTurn3d` → `defaultTurning`; the pane's turn button sets it too |
| 3D view turning when you move it | `useAutoTurn3d` → `useHoldOnGrab`, read at each press |
| 3D view turning speed | `useAutoTurn3d`, read on every frame; the slider on the 3D pane (`ViewportTurnSpeed`) sets it too; the Explorer preview keeps its own pace |
| Frame rate on 3D pictures | `useFrameRateShown`: the label on every 3D picture (`FrameRateTag`, the 3D pane's `ViewportFrameRate`, the Aurora Studio's `StageFrameRate`) |
| Fastest possible renderer, 3D view while it moves | `isMovingLight` (the renderer's switch) and `leastMovingShare` (a third with the renderer on; with it off a third for Fastest, a half for Smooth, 1 for Full detail) → the pane's `setLeastMovingShare(share, kind, { light })`: `useLeastMovingShare` and `useMovingLight` in `NativeVolumeViewport3d`, and `nativePreview.js` for the Explorer's 3D preview, which keeps a size of its own. The size itself is `engine/volume3d/movingSize.js` (never under the least asked for, full when still, full for the PHI check's picture). With the renderer on, the pane's view is a light one: a moving frame also takes half the samples (`lighterFrame` in `volumePane.js`) and its size stays within half the screen's frame time, see the cache management doc. The Native renderer only: not Cornerstone's panes, and not the Explorer's turning cards |
| Resume a review | `lastExamPath` in `lib/lastExamInVr.js` |

Tools > Reset everything goes back to these defaults.

## Saved setups

`savedSetups.js` (store and file format) and `SavedSetupsSection.jsx`. Also
opened from "Save or share…" in the Appearance footer, through
`openSettings("setups")` (`openSettings.js`, a module with no imports so
Appearance can use it without a cycle through the dialog).

A setup is a named copy of the browser-storage keys behind up to three parts,
listed in `SETUP_PARTS`:

| Part | Keys |
| --- | --- |
| Theme | `mirabelle.appearance`: every Appearance choice in use, including ones this browser never changed |
| Screen layout | panel layout, side panels open (`sidePanelsOpen`), viewport panes + arrangement, slice planes in 3D (`slicePlanes3d`), folded Tools sections, More tools, folded Mirabelle Info card, Full screen style, slice strip and slice column widths, explorer tile sizes, folds, library format/list (`explorerLibrary`), dialog places and sizes (`dialogs`, by dialog name), Reopen dialogs (`dialogs.reopen`), Click outside a dialog (`dialogs.backdropClick`), Aurora Studio page (`dialogs.tabs`), assistant hidden, place, size and chat window, last tab in the Memory panel, Network chart, Settings section and Appearance menu (tab, panel picked), Safe Screenshot bar place and hints |
| Settings | `mirabelle.settings`, Memory limit + switches, Mask mode + Auto PHI masks, PHI Check marks + everyday labels, explorer preview choices (CT threshold and brightness included), IEC Explorer filters, slice playback speed + PHI filter, `tomo`, `decimation` (the value only while Persistent is on), Segments look + body, Safe Screenshot mode + box color, home 3D figure (turning, mask, zoom) |

Only those keys are read, written or exported. Keys that hold exam or review
ids, PHI Check decisions or cached exam lists (`lastExamInVr`,
`phi.decisions.v1`, `iecExplorer.v1`, `explorer.recent`, `explorer.return`,
`explorer.reviewActivities`, `explorer.largestExams`) are never part of a setup, so a setup file carries
no patient data. Nor is anything typed into a search: the explorer library's
and IEC Explorer's search text stays in memory for the visit; the Settings and
Shortcuts dialogs' last search is kept in `mirabelle.dialogs.searches`, outside
every setup, as are the dialogs' scroll places (`mirabelle.dialogs.scrolls`).
A key with nothing stored is kept as
`null`, and applying it removes the key, so that choice goes back to its
default.

- **Save** keeps the setups in `mirabelle.savedSetups`, newest first. Saving
  under a name already used (ignoring case) replaces that setup.
- **Apply** of a theme alone goes through `resetAppearance` + `setAppearance`,
  at once. Anything more writes the keys and reloads the page, because several
  stores read their key once at start. That is refused while mask work is
  unsaved (`hasUnsavedMaskWork`), since the reload would throw it away.
- **Export** downloads `mirabelle-setup-<name>-<date>.json`:
  `{ kind: "mirabelle-setup", version: 1, name, savedAt, parts, values }`.
  Values are written as JSON so the file can be read. Text that isn't JSON
  stays text, and a string is always the stored text itself, so the round trip
  is exact.
- **Import** reads such a file (1 MB at most), keeps only known keys, and adds
  it to the list under a free name ("Name (2)"). It is not applied until the
  curator presses Apply. Each store still checks its own value when it reads
  it.

When a store gets a new key, or a new preference is saved, add its key to
`SETUP_PARTS`. Small choices (a fold, a tab, a size) use `lib/savedChoice.js`:
`readSavedChoice` / `saveChoice` / `useSavedChoice`, stored as JSON, falling
back to the default setup's value (`defaultChoice`) and then the code's.
`keepSavedFromStore` does the same for Redux state (`store.js`).

The "Whole review" carry-over (`settingsStore` `lastChoices`, the mask view in
`maskViewPrefs`) is kept in sessionStorage through a reload (`lib/tabMemory.js`,
`mirabelle.review.*`) and is not part of a setup: it isn't a setting.

### Mirabelle default

`defaultSetup.json` is a setup file (an Export of the chosen theme, layout and
settings) that Mirabelle starts from. `defaultSetup.js` reads it:

- **New browsers:** `seedDefaultSetup.js`, the first import in `index.js`,
  writes the file's value for every key the browser has nothing stored for,
  before any store reads its key. Keys already stored are left alone, so a
  curator's own choices stay.
- **Resets** go back to the file, because each store with a Reset takes its
  defaults from it, with its built-in value only for what the file doesn't
  name:

  | Reset | Store | Default from the file |
  | --- | --- | --- |
  | Appearance > Reset all, Reset to theme | `appearance.js` | `DEFAULT_PREFERENCES` (Reset to theme: `getThemeResetPreferences`) |
  | Appearance > Reset panel layout | `panelLayout.js` | `DEFAULT_LAYOUT`, sizes included |
  | Viewports > Reset to default | `settingsStore.js` `resetArrangement` | `defaultSetupArrangement` while the default layout is "Last used" |
  | Settings: a row, a section, Reset all defaults; Tools > Reset everything | `settingsStore.js` | `defaultValue`, `defaultScope` |
  | Memory > Reset to defaults | `cacheSizing.js`, `savingOptions.js` | `DEFAULT_CHOICE`, `SAVING_DEFAULTS` |
  | Settings: Reset *tab* in every tab's heading (`TAB_RESETS` in `SettingsDialog.jsx`) | the tab's catalog rows, plus: Viewing → Full screen style; PHI Check → marks, everyday text; Assistant → look, buttons, closing, movement, X-ray; Panels → the floating bars' look; Appearance → Reset all + panel layout; Graphics → quality; Memory → as Memory > Reset to defaults | `defaultChoice` / the stores above |
  | Assistant: Home/Escape (place), its reset button (size) | `AssistantLauncher.jsx` | `homePosition`, `homeSize` (`defaultChoice`) |
  | Home 3D figure > Reset | `HomeCharacter.jsx` | `homeView` (zoom from `defaultChoice`) |

  Settings stored with the default's value are not counted as changed
  (`changesOnly`). The other stores have no Reset, so the seed is how they get
  the file's values; their built-in values show only when the browser blocks
  storage.
- **Saved setups** always lists it last as "Mirabelle default", marked Built
  in. It can be applied and exported, not deleted, and no saved setup can take
  its name.

To change the default, export a setup with all three parts and replace
`defaultSetup.json` with it (set `name` to "Mirabelle default").

## Reopen dialogs

Appearance > Reopen dialogs (`lib/dialogMemory.js`): **As left** (default) or
**Fresh**. With As left, Settings, Shortcuts, Details, Sign-in and the Aurora
Studio open where they were left and at the size they were given
(`useMovableDialog`), Settings on its last section, the Aurora Studio on its
last page, and Settings and Shortcuts with their last search, selected so
typing starts a new one. Settings, Shortcuts and the Aurora Studio also come
back scrolled as far down as they were left (`useDialogScroll`, in
`mirabelle.dialogs.scrolls`, outside every setup): one place per section, page,
tab or search. Switching tabs inside an open dialog always comes back to where
that tab was left, whatever this choice; so do the Appearance popover's tabs
and the Memory panel's tabs (laid into Settings, Settings scrolls for them).
Fresh forgets every tab's place on opening. A search reopened this way stays
where it was left instead of jumping to its first find. Details and Sign-in keep no scroll
place: Details shows another file's dump each time, and Sign-in only scrolls
in a very short window. With Fresh they open centred, at their usual size, on
the first section or page, at the top, with an empty search. Dialogs note all
of this either way, so switching back to As left brings back what was left
last.

## Click outside a dialog

Appearance > Click outside a dialog (`lib/dialogMemory.js`,
`mirabelle.dialogs.backdropClick`): **Closes it** (default) or **Does
nothing**. Covers Settings, Shortcuts, Details, Sign-in and the Aurora Studio.
Each reads it at the click (`backdropClickCloses()`), so a change counts at
once. A press that starts inside and ends outside (a drag, a text selection)
never closes one. Safe Screenshot's review is left out: a stray click there
would lose the boxes drawn on it.

## Adding a setting

Add an entry to `SETTINGS` in `settingsCatalog.js` (section, label, type,
`builtIn`, and `scope` if a page change can carry). If it starts a Redux option,
give it `option: "<key>"` and the option slice handles the rest. Otherwise read
`settingValue(id)` (or `examStartValue(id)` for a scoped one) where the feature
sets its starting value.
