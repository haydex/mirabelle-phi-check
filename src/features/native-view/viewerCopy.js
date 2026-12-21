/**
 * A still copy of the viewer on screen, which stands in its place while the
 * next one loads when no Native viewer is held there (HeldViewer).
 *
 * The Native viewer is kept alive from one exam to the next and takes the new
 * images in. A Cornerstone viewer can't be: each exam makes its tool groups
 * anew. Nor can either one through a change of Viewer, because the renderer
 * that loads the exam next lets the other's copy of it go as it starts.
 *
 * So when such a viewer goes, a copy of its panes (names, corner buttons,
 * slice bar) stays where they were, with the picture hidden as on a held
 * viewer (`is-waiting`, nativeView.css), until the next viewer takes its
 * place. It is only elements: its canvases are blank, it holds no exam, and
 * nothing in it can be clicked or focused.
 */

// The exam viewers a copy is made of, never a notice or the empty grid. The
// Native viewer sits in the place a page lends it (HeldViewer).
const VIEWER_ON_SCREEN =
  ":is(#middle-panel, #middle-panel > .viewer-slot > .viewer-host)" +
  " > :is(#volume-view, #stack-view, #tomo-view)";

let copy = null;
// The viewer the copy was made of, until the copy is on screen: a page draws
// more than once before then, and each draw gets the same copy.
let source = null;

function makeCopy(viewer) {
  const node = viewer.cloneNode(true);
  node.classList.add("is-waiting");
  node.inert = true;
  return node;
}

/**
 * The copy to show in place of the viewer on screen, or null when there is
 * none, or it is of the other kind (a volume's four panes for a stack, or a
 * stack's one). Called while a page draws: the viewer that is going away is
 * still in the page then, and is gone by the time effects run.
 *
 * @param {boolean} volumetric Whether the exam coming is a volume.
 */
export function copyOfViewerOnScreen(volumetric) {
  const onScreen = document.querySelector(VIEWER_ON_SCREEN);
  if (!onScreen || (onScreen.id === "volume-view") !== volumetric) return null;
  if (onScreen === copy) return copy;
  if (onScreen !== source) {
    source = onScreen;
    copy = makeCopy(onScreen);
  }
  return copy;
}

/**
 * The copy is on screen. The viewer it was made of has left the page, and
 * isn't kept from being freed (its panes' graphics contexts, its images).
 */
export function viewerCopyShown() {
  source = null;
}

/** No copy is needed any more: a viewer is on screen, or none is coming. */
export function forgetViewerCopy() {
  copy = null;
  source = null;
}
