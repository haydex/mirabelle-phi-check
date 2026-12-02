/**
 * Decodes compressed DICOM frames off the page's thread, without
 * Cornerstone: JPEG (lossy and lossless), JPEG-LS, JPEG 2000, HTJ2K and
 * JPEG XL, by the dcmjs-codecs package's decoders (the standard C decoders
 * for each, built to WebAssembly).
 *
 * A job is { id, codec, facts, parameters, encoded }. The answer is
 * { id, decoded, facts }: the frame's samples as bytes and what the decoder
 * says of them, or { id, failed: true }. Nothing of a failure is sent back
 * but that it happened: a decoder's own words stay in this worker.
 */
import { Context, NativeCodecs } from "dcmjs-codecs";
import decoderFile from "dcmjs-codecs/build/dcmjs-native-codecs.wasm";

// The decoder each kind of compression is read with.
const DECODERS = Object.freeze({
  jpeg: "decodeJpeg",
  jpegLs: "decodeJpegLs",
  jpeg2000: "decodeJpeg2000",
  htJpeg2000: "decodeHtJpeg2000",
  jpegXl: "decodeJpegXl",
});

// The decoders' file is fetched and started once, on the first job. A
// failure is forgotten, so the next job tries again.
let starting = null;
function decodersReady() {
  starting ??= NativeCodecs.initializeAsync({
    webAssemblyModulePathOrUrl: decoderFile,
  }).catch((error) => {
    starting = null;
    throw error;
  });
  return starting;
}

function decode({ codec, facts, parameters, encoded }) {
  const context = new Context({
    width: facts.columns,
    height: facts.rows,
    bitsAllocated: facts.bitsAllocated,
    bitsStored: facts.bitsStored,
    samplesPerPixel: facts.samplesPerPixel,
    pixelRepresentation: facts.pixelRepresentation,
    planarConfiguration: facts.planarConfiguration,
    photometricInterpretation: facts.photometricInterpretation,
    encodedBuffer: new Uint8Array(encoded),
  });
  const result = NativeCodecs[DECODERS[codec]](context, parameters);
  return {
    bytes: result.getDecodedBuffer(),
    facts: {
      columns: result.getWidth(),
      rows: result.getHeight(),
      bitsAllocated: result.getBitsAllocated(),
      samplesPerPixel: result.getSamplesPerPixel(),
      pixelRepresentation: result.getPixelRepresentation(),
      planarConfiguration: result.getPlanarConfiguration(),
      photometricInterpretation: result.getPhotometricInterpretation(),
    },
  };
}

self.onmessage = async ({ data: job }) => {
  try {
    await decodersReady();
    const { bytes, facts } = decode(job);
    // The decoder hands back an array of its own, which is passed on whole
    // without another copy. One that is part of something larger is copied.
    const isWhole =
      bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
    const decoded = isWhole ? bytes.buffer : bytes.slice().buffer;
    self.postMessage({ id: job.id, decoded, facts }, [decoded]);
  } catch (error) {
    // Only the kind of error is noted, here in the worker's own console.
    console.warn("[engine] a frame wasn't decoded:", error?.name);
    self.postMessage({ id: job.id, failed: true });
  }
};
