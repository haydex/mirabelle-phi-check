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
pick on the page, kept in this browser.

Saved in `localStorage["mirabelle.settings"]`, holding only what was changed.

## Sections

| Section | Settings |
| --- | --- |
| Masking | Mask mode, Auto PHI masks, Function, Shape, Noise, Fill, Result preview, Selection shown + opacity, Previous mask shown + opacity |
| Mouse and touch | Left button on the Mask page, left button on review pages, right button |
| Viewing | Viewports, view on volume exams (Volume / MIP / MinIP), Stack or Tomo for tomosynthesis, Full screen style |
| 3D | Volume opacity, Threshold, 3D view turning, 3D preset per modality (CT, MR, PET, other) |
| PHI Check | Marks on the images, everyday text labels |
| Reviews | Resume a review at its last exam, or start at the first; how long the pointer stays on an exam while dragging the exam bar before it opens (0 = no delay, the default) |
| Appearance | The title bar's Appearance panel, laid in |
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
| 3D view turning | `useAutoTurn3d` → `defaultTurning` |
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
| Theme | `mirabelle.appearance` |
| Screen layout | panel layout, viewport panes + arrangement, folded Tools sections, Full screen style, slice strip width, explorer tile sizes and folds, assistant hidden |
| Settings | `mirabelle.settings`, Memory limit + switches, Mask mode + Auto PHI masks, PHI Check marks + everyday labels, explorer preview choices |

Only those keys are read, written or exported. Keys that hold exam or review
ids, PHI Check decisions or cached exam lists (`lastExamInVr`,
`phi.decisions.v1`, `iecExplorer.v1`, `explorer.*`) are never part of a setup,
so a setup file carries no patient data. A key with nothing stored is kept as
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
`SETUP_PARTS`.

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

  Settings stored with the default's value are not counted as changed
  (`changesOnly`). The other stores have no Reset, so the seed is how they get
  the file's values; their built-in values show only when the browser blocks
  storage.
- **Saved setups** always lists it last as "Mirabelle default", marked Built
  in. It can be applied and exported, not deleted, and no saved setup can take
  its name.

To change the default, export a setup with all three parts and replace
`defaultSetup.json` with it (set `name` to "Mirabelle default").

## Adding a setting

Add an entry to `SETTINGS` in `settingsCatalog.js` (section, label, type,
`builtIn`, and `scope` if a page change can carry). If it starts a Redux option,
give it `option: "<key>"` and the option slice handles the rest. Otherwise read
`settingValue(id)` (or `examStartValue(id)` for a scoped one) where the feature
sets its starting value.
