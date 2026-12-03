#!/bin/sh
# Builds one libav.js variant inside the Emscripten container: FFmpeg's
# MPEG-2 video decoder, and the demuxers for the wrappings DICOM names for
# an MPEG-2 video (transport stream, program stream, bare stream, MP4), as
# plain WebAssembly. No threads, no asm.js, no debug copies.
set -eu

VARIANT=mpeg2
VERSION=6.11.9.0.2
FRAGMENTS='["avformat","avcodec","demuxer-mpegts","demuxer-mpegps","demuxer-mpegvideo","demuxer-mov","parser-mpegvideo","decoder-mpeg2video"]'

apt-get update -y > /dev/null
apt-get install -y pkg-config > /dev/null

cd /work/libav.js/configs
node mkconfig.js "$VARIANT" "$FRAGMENTS"

cd /work/libav.js
make -j"$(nproc)" \
  "dist/libav-$VERSION-$VARIANT.mjs" \
  "dist/libav-$VERSION-$VARIANT.wasm.mjs" \
  "dist/libav-$VERSION-$VARIANT.js" \
  "dist/libav-$VERSION-$VARIANT.wasm.js" \
  dist/libav.types.d.ts

echo "== built with"
emcc --version | head -1
echo "== dist"
ls -l dist
