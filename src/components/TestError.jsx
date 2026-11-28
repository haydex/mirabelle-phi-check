// Throws while rendering, to show what the error boundary puts in its place.
export default function TestError() {
  throw new Error("💥 this is a test error");
}
