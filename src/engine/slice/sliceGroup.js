/**
 * The 2D panes of one exam, kept in step the way Cornerstone's tools kept
 * its viewports: a window set in one shows in all of them, and the
 * crosshairs line the three planes up on a point.
 *
 * The crosshairs move only: they don't turn the planes or thicken them, as
 * Cornerstone's could.
 */
import { EVENTS } from "../events";
import { cross, dot, subtract } from "../math/vec3";

const SVG = "http://www.w3.org/2000/svg";
// The lines stop short of the point they cross on, by this share of the
// pane's smaller side, as Cornerstone's do.
const GAP_SHARE = 0.05;
// Long enough to leave any pane. The pane's own edge cuts the line off.
const FAR = 1e5;

function createLines(element) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "native-crosshairs");
  svg.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden";
  element.append(svg);
  return svg;
}

function lineBetween(svg, from, to, colour) {
  const line = document.createElementNS(SVG, "line");
  line.setAttribute("x1", from[0]);
  line.setAttribute("y1", from[1]);
  line.setAttribute("x2", to[0]);
  line.setAttribute("y2", to[1]);
  line.setAttribute("stroke", colour);
  line.setAttribute("stroke-width", "1");
  svg.append(line);
}

export function createSliceGroup() {
  // The panes, each with its line colour and its drawing of the others'.
  const members = new Set();
  let crosshairsShown = false;
  let frame = 0;

  // The point the three planes meet on: from any pane's focal point, moved
  // onto each pane's plane in turn. The planes are square to one another.
  function center() {
    const cameras = [...members].map(({ pane }) => pane.getCamera());
    if (cameras.some((camera) => !camera)) return null;
    const [first] = cameras;
    if (!first) return null;
    const point = [...first.focalPoint];
    for (const { focalPoint, viewPlaneNormal } of cameras) {
      const off = dot(subtract(focalPoint, point), viewPlaneNormal);
      for (let axis = 0; axis < 3; axis += 1) {
        point[axis] += off * viewPlaneNormal[axis];
      }
    }
    return point;
  }

  // In one pane: a line for each other pane's plane, in that pane's colour.
  function drawLinesOf(member, point) {
    const { pane, svg } = member;
    svg.replaceChildren();
    if (!crosshairsShown || !point || !pane.hasVolume()) return;
    const { clientWidth: width, clientHeight: height } = pane.element;
    const gap = GAP_SHARE * Math.min(width, height);
    const middle = pane.worldToCanvas(point);
    const camera = pane.getCamera();
    for (const other of members) {
      if (other === member) continue;
      const along = cross(
        camera.viewPlaneNormal,
        other.pane.getCamera().viewPlaneNormal,
      );
      const tip = pane.worldToCanvas([
        point[0] + along[0],
        point[1] + along[1],
        point[2] + along[2],
      ]);
      const length = Math.hypot(tip[0] - middle[0], tip[1] - middle[1]);
      // The other pane looks the same way as this one: no line to draw.
      if (!(length > 0)) continue;
      const step = [
        (tip[0] - middle[0]) / length,
        (tip[1] - middle[1]) / length,
      ];
      for (const side of [-1, 1]) {
        lineBetween(
          svg,
          [middle[0] + side * gap * step[0], middle[1] + side * gap * step[1]],
          [middle[0] + side * FAR * step[0], middle[1] + side * FAR * step[1]],
          other.colour,
        );
      }
    }
  }

  function drawLines() {
    frame = 0;
    const point = crosshairsShown ? center() : null;
    members.forEach((member) => drawLinesOf(member, point));
  }

  function drawLinesSoon() {
    if (!frame) frame = requestAnimationFrame(drawLines);
  }

  // A window set in one pane goes to the others, without their saying so in
  // turn.
  function onWindowChanged(event) {
    const { range, invert, viewportId } = event.detail ?? {};
    if (!range) return;
    members.forEach(({ pane }) => {
      if (pane.id === viewportId) return;
      pane.setProperties({ voiRange: range, invert }, undefined, true);
    });
  }

  return {
    /**
     * @param {object} pane A native 2D pane.
     * @param {object} options
     * @param {string} options.colour The colour of this pane's plane where
     *   the other panes draw it.
     * @returns {() => void} Takes the pane out again.
     */
    add(pane, { colour }) {
      const member = { pane, colour, svg: createLines(pane.element) };
      members.add(member);
      pane.element.addEventListener(EVENTS.VOI_MODIFIED, onWindowChanged);
      pane.element.addEventListener(EVENTS.CAMERA_MODIFIED, drawLinesSoon);
      pane.element.addEventListener(EVENTS.IMAGE_RENDERED, drawLinesSoon);
      drawLinesSoon();
      return () => {
        members.delete(member);
        pane.element.removeEventListener(EVENTS.VOI_MODIFIED, onWindowChanged);
        pane.element.removeEventListener(EVENTS.CAMERA_MODIFIED, drawLinesSoon);
        pane.element.removeEventListener(EVENTS.IMAGE_RENDERED, drawLinesSoon);
        member.svg.remove();
        drawLinesSoon();
      };
    },

    /** Show the crosshairs, or take them off the panes. */
    setCrosshairsShown(shown) {
      crosshairsShown = Boolean(shown);
      drawLinesSoon();
    },

    /** Move every pane onto the slice a patient position lies on. */
    centerOn(world) {
      members.forEach(({ pane }) => pane.scrollToWorld(world));
    },

    /** Where the three planes meet, or null before the panes have a volume. */
    center,

    /** For checks: the lines drawn now, without waiting for a frame. */
    drawNow() {
      cancelAnimationFrame(frame);
      drawLines();
    },

    dispose() {
      cancelAnimationFrame(frame);
    },
  };
}
