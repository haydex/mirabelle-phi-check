import { useSelector } from "react-redux";

import { BOX_KIND } from "@/features/auto-mask/autoMaskBoxes";
import { usePhiSnapshot } from "@/features/phi/phiStore";
import { isCheckRunning } from "@/features/phi/phiStatus";
import { MASK_MODE } from "@/lib/maskViewPrefs";

import { formatCount, plural } from "./readoutShape";

const countReadout = (count, tone, tip, busy = false) => ({
  value: formatCount(count),
  share: count > 0 ? 1 : null,
  tone: count > 0 ? tone : "none",
  busy,
  tip,
});

/**
 * The Mask page's box counts, for the Masks panel's icon and the Multi and
 * Auto PHI masks buttons: every box kept, the ones the curator drew, and the
 * ones the PHI check found (spinning while it can still find more).
 *
 * @returns {{ masks: import("./readoutShape").Readout,
 *   multi: import("./readoutShape").Readout,
 *   auto: import("./readoutShape").Readout }}
 */
export default function useMaskReadouts() {
  const snapshot = usePhiSnapshot();
  const detects = useSelector((state) => state.options.autoMask);
  const multi = useSelector(
    (state) => detects || state.options.maskMode === MASK_MODE.MULTI,
  );
  const kept = (snapshot.maskBoxes ?? []).filter((box) => !box.removed);
  const drawn = kept.filter((box) => box.kind === BOX_KIND.ADDED).length;
  const found = kept.length - drawn;
  const finding = detects && isCheckRunning(snapshot);

  const masks = multi
    ? countReadout(
        kept.length,
        "graphics",
        plural(kept.length, "mask box", "mask boxes"),
        finding,
      )
    : {
        value: "–",
        share: null,
        tone: "none",
        tip: "Single mask mode: the selection is the mask",
      };
  const auto = detects
    ? countReadout(
        found,
        "heavy",
        `${plural(found, "box", "boxes")} on PHI the check found${finding ? ", still looking" : ""}`,
        finding,
      )
    : // The switch's own tooltip already says it is off.
      { value: "Off", share: null, tone: "none", tip: "" };
  return {
    masks,
    multi: countReadout(
      drawn,
      "graphics",
      `${plural(drawn, "box", "boxes")} drawn`,
    ),
    auto,
  };
}
