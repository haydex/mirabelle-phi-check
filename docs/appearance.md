# Appearance and the homepage character

Open **Appearance** in the shared header to choose a preset or customize the
interface. Changes preview immediately and are saved in this browser. Other
Mirabelle tabs in the same browser pick up saved changes. If browser storage is
blocked, settings still work for the current tab.

## Appearance controls

The **Presets** tab provides complete starting palettes in light, dark, or
system mode. The **Customize** tab shows the six primary color fields, with
**More colors** revealing the remaining fields. Curators can change these
interface colors independently:

- Background, panels, raised surfaces, header, and inputs.
- Main text, muted text, and borders.
- Primary and secondary accents.
- Warning, error, information, and success indicators.

Use a color picker or enter a hexadecimal color. Each color has its own reset
control. **Reset to theme** clears custom colors and restores the selected
preset's styles and tuning while keeping the theme and interface size.
**Reset all** restores application defaults.

Contrast and interface size are available below the style controls. Expand
**Advanced appearance** for background brightness, accent saturation and
brightness, shadows, and selected-button style.

Fonts are **System**, **Humanist**, and **Monospace**. Corner styles are
**Square**, **Soft**, and **Round**. Motion can follow the system setting or use
**Reduced** or **Full** motion. Reduced motion removes decorative interface
animation. When main text has less than 4.5:1 contrast against the panel color,
the editor shows the ratio and an **Improve text contrast** button. This adjusts
the main text color; other color combinations should also remain readable.

The settings change interface styling. They do not tint medical-image pixels,
change window/level values, or modify masks. Image backgrounds and overlays that
must remain legible over anatomy retain their imaging-specific styling.

## Calm and focus presets

**Quiet Sage**, **Soft Blue**, and **Night Slate** are research-informed starting
points with subdued colors and readable text. Quiet Sage and Soft Blue open in
light mode; Night Slate opens in dark mode. Selecting one clears custom color
overrides and selects natural accent brightness, balanced saturation, standard
contrast, subtle selected buttons, no shadows, and reduced motion. Curators can
then adjust individual settings to their preferences.

The exact palettes have not been experimentally validated as a way to reduce
curators' stress. They are design choices informed by color research:

- In a study of 62 participants viewing color stimuli, more saturated and
  brighter colors produced greater reported arousal and stronger skin
  conductance responses. Responses also depended on hue and interactions among
  the color dimensions. This supports exploring restrained colors; it does not
  establish the effect of a working interface over a curation session.
  [Wilms and Oberfeld, 2018](https://doi.org/10.1007/s00426-017-0880-8).
- A study of 4,598 participants across 30 nations found shared color–emotion
  associations alongside linguistic and geographic differences. Associations do
  not establish that a theme causes a particular emotion. Offering multiple
  palettes leaves room for personal preference.
  [Jonauskaite et al., 2020](https://journals.sagepub.com/doi/10.1177/0956797620948810).

## Interactive homepage anatomy

The homepage uses an anatomical skeleton and a smooth body surface prepared in
Blender from freely licensed reference meshes. The ribs, vertebrae, pelvis,
hands, and limb bones come from anatomical data rather than primitive shapes.
The skull and face are removed, leaving an empty head region marked by a wire
mask box. This reference illustration does not use the curator's loaded exam
data.

The live scene uses cyan materials, rim lighting, a soft glow, and closer framing
against the homepage's editorial background. A prepared image is available while
the model loads and when WebGL is unavailable.

The homepage has a dark graphite presentation with blue controls. Its scene
lighting stays cyan independently of the selected interface palette. Explicit
custom homepage colors remain available through Appearance; medical-image
viewports keep their own rendering and image colors.

- Drag with a mouse or one finger to rotate. Pinch with two fingers to zoom.
- Use the zoom buttons and reset control for the same operations without a
  gesture.
- The **Mask** button shows or hides the wire box over the head region.
- Focus the 3D area to use arrow keys for rotation, **+** and **−** for zoom,
  **Home** or **R** to reset, and **Space** to toggle automatic rotation.
- Slow automatic rotation starts when motion preferences allow. **Pause** stops
  it; the rotation control starts it again. Manual interaction pauses automatic
  rotation. The animation also pauses while the page or figure is hidden.
- Reduced motion keeps manual rotation and zoom available. The motion setting
  and the operating system's reduced-motion preference control automatic
  movement.

### Model sources and licensing

The skeleton is adapted from
[Écorché](https://github.com/Charleeh/ecorche), an adult anatomical reference
model derived from BodyParts3D and Z-Anatomy. The body surface is the BodyParts3D
skin mesh (`FJ2810`, `FMA7163`), obtained from the
[public mesh mirror](https://github.com/olivercase/body_parts_3d_api/blob/main/meshes/FJ2810_BP22617_FMA7163_Skin.obj).

Attribution is retained for:

- Écorché, [Charleeh/ecorche](https://github.com/Charleeh/ecorche), CC BY-SA 4.0.
- BodyParts3D, © The Database Center for Life Science,
  [CC Attribution 4.0 International](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html).
- Z-Anatomy by Gauthier Kervyn, [CC BY-SA 4.0](https://github.com/Z-Anatomy/Models-of-human-anatomy).

Modified model assets and derived renders are distributed under CC BY-SA 4.0.
Their attribution
records the selected structures, removed head geometry, body-surface clipping,
coordinate conversion, mesh optimization, and material changes. These model
assets have their own license, separate from the application's MIT-licensed
source code.

### Rebuild the Blender assets

The preparation script takes the original Écorché GLB and the original
BodyParts3D skin OBJ as local inputs. Source revisions and SHA-256 checksums are
recorded in `tools/home-character/home-skeleton.manifest.json` and the model's
attribution file. Download the source models from the linked repositories, then
run Blender from the repository root:

```bash
/Applications/Blender.app/Contents/MacOS/Blender --background \
  --python tools/home-character/prepare_skeleton.py -- \
  --skeleton /path/to/ecorche.glb \
  --skin /path/to/BodyParts3D-Skin.obj
```

The default outputs are the web model `src/assets/home-skeleton.glb`, the
transparent Cycles poster `src/assets/home-skeleton-poster.png`, the editable
studio scene `output/home-character/home-skeleton.blend`, and the JSON manifest.
The script removes head structures, aligns the anatomical body surface,
preserves skeletal detail, reduces the body surface for the web, and prepares the
studio materials and lighting. Its command-line options allow different output
paths and render sample counts.

## Implementation

- `src/lib/appearance.js` owns validated preferences, local storage, system
  theme changes, and cross-tab synchronization. Preferences are separate from
  exam state.
- `src/lib/appearanceCustomization.js` defines the editable color fields and
  style choices and derives effective interface colors.
- `src/lib/appearanceColors.js` derives accent and status colors and their
  readable foregrounds.
- `src/components/AppearanceControl.jsx` provides the preset and customization
  tabs. `AppearanceCustomization.jsx` contains the color and style editor.
  `src/index.css` contains the shared theme and style tokens.
- `src/features/home-character/` owns the lazy-loaded 3D scene, input handling,
  fallback, and cleanup. `characterScene.js` uses Three.js to load the local GLB,
  render the cyan anatomy and head-mask outline, and apply the lighting and
  bloom. Its resources are released when the homepage unmounts.
- `tools/home-character/prepare_skeleton.py` is the reproducible Blender asset
  pipeline. The geometry and image assets retain their source credits in
  `src/assets/home-skeleton.LICENSE.md`, with the complete license in
  `src/assets/home-skeleton.CC-BY-SA-4.0.txt` and the upstream attribution in
  `tools/home-character/SOURCE_ATTRIBUTION.md`.
