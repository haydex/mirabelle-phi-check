# libav.js, built for MPEG-2 video

FFmpeg's MPEG-2 video decoder, compiled to WebAssembly with
[libav.js](https://github.com/Yahweasel/libav.js). Mirabelle's Native renderer
uses it for one thing: a DICOM file whose pixel data is an MPEG-2 video
(transfer syntaxes 1.2.840.10008.1.2.4.100 and .101, and their ".1" twins),
which no browser decodes itself. It is fetched only when such a file is opened
(`src/engine/video/mpeg2.worker.js`).

No ready-built libav.js includes MPEG-2, so this copy was built here.

## What is in this folder

| File | What it is |
| --- | --- |
| `libav-6.11.9.0.2-mpeg2.js` | libav.js's loader |
| `libav-6.11.9.0.2-mpeg2.wasm.js` | The engine's JavaScript side, with the licence texts at its top |
| `libav-6.11.9.0.2-mpeg2.wasm.wasm` | The engine itself |
| `COPYING.LGPLv2.1` | FFmpeg's licence |
| `LICENSE.libav.js.md` | libav.js's own note on its licence |
| `sources/` | Everything it was built from (see "Licence") |

The three `libav-*` files are build output. Don't edit or reformat them.

## What the build holds

- libav.js 6.11.9.0.2, which is FFmpeg 9.0.2 with libav.js's patches.
- One decoder: `mpeg2video`. One parser: `mpegvideo`.
- Four demuxers, one for each wrapping DICOM names for an MPEG-2 video:
  `mpegts` (transport stream), `mpegps` (program stream), `mpegvideo` (bare
  stream) and `mov` (MP4).
- Nothing else: no encoders, no other codecs, no sound, no filters, no
  network. Plain WebAssembly, no threads.

FFmpeg's own configure reported "License: LGPL version 2.1 or later" for this
set of parts. No GPL or non-free part is switched on.

## Building it again

Needs Docker. `sources/build-variant.sh` is the whole recipe: it runs inside
the `emscripten/emsdk` image (Emscripten 7.0.1 was used), makes a libav.js
variant named `mpeg2` from the parts listed above, and builds its plain
WebAssembly files.

```sh
mkdir work && cd work
tar -xzf ../sources/libav.js-6.11.9.0.2.tar.gz
mv libav.js-6.11.9.0.2 libav.js
mkdir -p libav.js/build
cp ../sources/ffmpeg-9.0.2.tar.xz libav.js/build/
cp ../sources/build-variant.sh .
docker run --rm -v "$PWD:/work" -w /work emscripten/emsdk:latest \
  sh /work/build-variant.sh
```

The built files land in `work/libav.js/dist/`. With the FFmpeg archive already
in `libav.js/build/`, the build downloads only its own tools.

SHA-256 of what is here:

```
dc4bb534c1afe8f91b3323723363209fe8b024bca5b090793eb8b2a3f02e5e30  libav-6.11.9.0.2-mpeg2.js
f6f9ba077a3dc85d080a3755430c0b71a0461f748ad6a697a8edd367dc31e22d  libav-6.11.9.0.2-mpeg2.wasm.js
7d8ef35c1db98ce09c8a152a85399f52686bddd67754ae73ebb0520bbf6e3300  libav-6.11.9.0.2-mpeg2.wasm.wasm
8c3850283eb25fa026482078a04051e0be17347b09ef81a0849bec15a96e002e  sources/ffmpeg-9.0.2.tar.xz
842bee01600af681900345dfd581a8cf789e3633dd8c210a0c660087da0ffc00  sources/libav.js-6.11.9.0.2.tar.gz
```

A rebuilt `.wasm` may differ by a few bytes from the one here if the
Emscripten image has moved on.

## Licence

Mirabelle is MIT. This folder is not: FFmpeg, and so this build, is under the
GNU Lesser General Public License, version 2.1 or later. Mirabelle uses the
build as a separate library, unchanged, through libav.js's own interface.

The LGPL asks whoever passes the built files on to pass on the source too.
That is why `sources/` is here:

- `ffmpeg-9.0.2.tar.xz`: FFmpeg's source as downloaded from ffmpeg.org.
- `libav.js-6.11.9.0.2.tar.gz`: libav.js's source at its release tag, which
  holds the patches it applies to FFmpeg.
- `build-variant.sh`: the build recipe.

Keep the three together with the built files wherever Mirabelle is published.
If the build is ever changed, the changed source has to be published as well.
The licence texts are also at the top of `libav-6.11.9.0.2-mpeg2.wasm.js`,
which goes out with the app; libav.js asks that they stay there.
