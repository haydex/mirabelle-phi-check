# Mirabelle anatomical homepage model

The files `home-skeleton.glb` and `home-skeleton-poster.png`, the editable
`output/home-character/home-skeleton.blend` project, and the pictures made
from the model for the home page's tiles (`home-scan-front.webp`,
`home-scan-slice.webp`, `home-scan-volume.webp` and the outlines in
`src/features/home-workflows/scanGeometry.js`, made by
`tools/home-workflow-art/render.py`) are licensed under
**Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)**.

License: <https://creativecommons.org/licenses/by-sa/4.0/>
Full license text: [home-skeleton.CC-BY-SA-4.0.txt](home-skeleton.CC-BY-SA-4.0.txt).

## Required attribution

**Écorché**, by Charleeh and contributors, based on **BodyParts3D**, © The
Database Center for Life Science, licensed CC BY 4.0; and **Z-Anatomy**, by
Gauthier Kervyn, licensed CC BY-SA 4.0. Adapted and styled for Mirabelle.

- Écorché source: <https://github.com/Charleeh/ecorche>
- Pinned Écorché revision:
  <https://github.com/Charleeh/ecorche/tree/320805e06aee51e2e6f6b22533eb2a59d43f2d4d>
- Original Écorché attribution:
  <https://github.com/Charleeh/ecorche/blob/320805e06aee51e2e6f6b22533eb2a59d43f2d4d/ATTRIBUTION.md>
- Original Écorché model:
  <https://raw.githubusercontent.com/Charleeh/ecorche/320805e06aee51e2e6f6b22533eb2a59d43f2d4d/model/ecorche.glb>
- BodyParts3D project and license:
  <https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html>
- Z-Anatomy: <https://www.z-anatomy.com/>

The real skin surface is BodyParts3D structure **FMA7163, Skin**, representation
**BP22617**, file **FJ2810**, compatibility version **4.3**, published by The
Database Center for Life Science under CC BY 4.0.
A pinned public mirror of the original OBJ is:
<https://media.githubusercontent.com/media/olivercase/body_parts_3d_api/fd527e6f4daf732fd814314d9257df5877b844bc/meshes/FJ2810_BP22617_FMA7163_Skin.obj>.

## Changes made for Mirabelle

The model was processed in Blender using
`tools/home-character/prepare_skeleton.py`:

- Retained the actual anatomical skeletal meshes; removed muscles, skull,
  facial structures, teeth, eyes, and the hyoid.
- Preserved the atlas, axis, and cervical vertebrae to form the empty neck.
- Joined the skeletal structures into one mesh with smooth normals.
- Aligned the authentic skin surface with the skeleton using Écorché's
  documented BodyParts3D coordinate transform; clipped the skin above the neck.
- Reduced the skin surface's polygon count for web use.
- Uniformly scaled the anatomy to a neck height of 1.8 world units; exported
  Y-up glTF with the anatomical front facing +Z.
- Added cyan materials, studio lighting, a portrait camera, and a head-region
  mask outline for the fallback poster and editable Blender project.

The home page's tile pictures are further changed, by
`tools/home-workflow-art/render.py`:

- Drawn as X-ray and CT-style images of the model rather than lit renders.
- Given shapes that are not in the sources: a plain egg for a head, with no
  face, and in the chest slice simple lungs, a heart, and vessels fitted
  inside the ribs.
- Shown without the arms in the chest slice, and with the skin between the
  legs smoothed in the front view.

The mask outline, lighting, and visual presentation are illustrative. No patient
or exam data is used. This illustration is not a clinical measurement tool.

Source hashes, retained/removed structures, mesh counts, and coordinate bounds
are recorded in `tools/home-character/home-skeleton.manifest.json`.

This license applies to the anatomical model and its derived imagery/project.
The application code retains its existing license.
