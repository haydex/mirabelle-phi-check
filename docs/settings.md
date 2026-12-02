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
| Reviews | Resume a review at its last exam, or start at the first |
| Appearance | The title bar's Appearance panel, laid in |
| Memory | The title bar's Memory panel, laid in |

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

## Adding a setting

Add an entry to `SETTINGS` in `settingsCatalog.js` (section, label, type,
`builtIn`, and `scope` if a page change can carry). If it starts a Redux option,
give it `option: "<key>"` and the option slice handles the rest. Otherwise read
`settingValue(id)` (or `examStartValue(id)` for a scoped one) where the feature
sets its starting value.
