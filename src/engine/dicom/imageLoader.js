/**
 * Reads one DICOM image (a file, or one frame of a file) without
 * Cornerstone: for what shows single images rather than volumes.
 *
 * The image isn't kept here. An exam's own loader keeps its images
 * (volumeLoader.js); this is for a look at one, such as a thumbnail, which
 * must not fill memory with every exam it lists.
 */
import { getHeader, getImage } from "../nativeStore";
import { frameValues } from "./colour";
import { doneReadingFrames, headerOnly, parseDicomFile } from "./dicomFile";
import { parseImageId } from "./imageId";
import { createNativeImage, scalingOf, volumeDataType } from "./nativeImage";
import { downloadDicomFile } from "./volumeLoader";

/**
 * @param {string} imageId "wadouri:<file url>", with "?frame=N" for a frame.
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] Stops the download.
 * @returns {Promise<{ image: object, dataSet: object }>} The image, shaped
 *   as Cornerstone shapes its own, and its file's header.
 * @throws {UnreadableDicomError} for a file this reader can't read (a
 *   video, say).
 * @throws {FileDownloadError} when the file won't download.
 */
export async function readNativeImage(imageId, { signal } = {}) {
  const { url, frame } = parseImageId(imageId);
  const held = getImage(imageId);
  if (held) return { image: held, dataSet: getHeader(url) };

  const dataSet = await parseDicomFile(await downloadDicomFile(url, signal));
  const header = headerOnly(dataSet);
  try {
    const image = createNativeImage({
      imageId,
      dataSet,
      stored: await frameValues(dataSet, frame, { signal }),
      dataType: volumeDataType(dataSet, [scalingOf(dataSet, frame)]),
      header: () => header,
    });
    return { image, dataSet: header };
  } finally {
    doneReadingFrames(dataSet);
  }
}
