# Home workflow pictures

Makes what the home page's tile pictures are drawn from. Not part of the app: nothing here is bundled or installed. It needs [Blender](https://www.blender.org) and was written for 5.2.

## What it makes

The pictures show what each workflow looks at, so they are made from the home figure's own model, [home-skeleton.glb](../../src/assets/home-skeleton.glb): a body surface and a skeleton with no head. No exam is read.

| File | What it is | Used for |
|---|---|---|
| `src/assets/home-scan-front.webp` | The figure from the front, as an X-ray, with a plain head | Review DICOM, Mask PHI, Check masks, and the Explorer's thumbnails |
| `src/assets/home-scan-slice.webp` | A slice through the chest, as a CT | Review DICOM, and one Explorer thumbnail |
| `src/assets/home-scan-volume.webp` | The chest as a block, as an X-ray seen from above and to one side | Review NIfTI |
| `src/features/home-workflows/scanGeometry.js` | Where those pictures sit in the model, and the lines drawn round the block: its box, the plane of the slice, and the block's outline there and at its ends | All of the above |

[WorkflowArt.jsx](../../src/features/home-workflows/WorkflowArt.jsx) places them in viewer panes and draws the slice line, the mask box, the black block and the marks on top. It takes every placement from `scanGeometry.js`, so the pictures and the drawing on them cannot drift apart.

Because they derive from the model, the four files carry its licence (CC BY-SA 4.0): see [home-skeleton.LICENSE.md](../../src/assets/home-skeleton.LICENSE.md).

## How the pictures are made

Nothing is lit. Each picture is worked out the way a scanner makes it: every ray through the model adds up what it passed, and more is brighter.

- **The X-rays** (front and block) measure two things along each ray: how much body and bone it went through, and how many surfaces of skin and bone it crossed, a grazed surface counting for more. The first gives the soft glow of the body and the weight of thick bone; the second draws the fine edges, as the dense outside of a bone does on a real X-ray. Edges at the far side are drawn fainter than a real X-ray would, so that the ribs at the back do not crowd the ribs at the front.
- **The slice** is a thin slab of the chest seen from the feet with the front on top, the way a CT is shown: fat under the skin, muscle, dark lungs round the heart, and bright bone.

What the model does not have is made up, and kept plain:

- The head is an egg with no face, joined to the neck.
- The slice's lungs fill the space inside the ribs, which is found from the bones; the heart and the vessels before the spine are ellipses.
- The model's arms hang against its chest, so the slice leaves them out, as if they were raised.
- What the model's skin has between the legs is smoothed out of the front view.

## Running it

```
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P render.py
```

It takes about half a minute and rewrites all four files.

The numbers that set the look (how bright bone and body are, their colours, the slice's greys) are at the top of `render.py` under "the look". To try them without measuring again, keep the measured passes between runs:

```
HOME_ART_PASSES=/some/folder /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P render.py
```

Empty that folder after changing anything above "the look" (the model, the head, the views): the passes depend on those.
