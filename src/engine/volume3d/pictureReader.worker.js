/**
 * Fetches a picture from the graphics card and waits for it, so that the page
 * doesn't have to (pictureReader.js).
 *
 * In:  { id, copy: VideoFrame }
 * Out: { id, picture: { data, width, height } } or { id, error }
 */
self.onmessage = async ({ data: { id, copy } }) => {
  try {
    const { codedWidth: width, codedHeight: height } = copy;
    const data = new Uint8ClampedArray(width * height * 4);
    await copy.copyTo(data, { format: "RGBA" });
    self.postMessage({ id, picture: { data, width, height } }, [data.buffer]);
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  } finally {
    copy.close();
  }
};
