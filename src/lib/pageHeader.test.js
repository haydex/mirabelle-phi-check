import { describe, expect, it } from "vitest";
import { getPageHeader } from "./pageHeader";

describe("authored page-header content", () => {
  it.each([
    ["/", "Home"],
    ["/mask/iec/101", "Create a mask"],
    ["/mask/vr/1/101", "Create a mask"],
    ["/mask/review/iec/101", "Review a mask"],
    ["/mask/review/vr/1/101/All/All", "Review a mask"],
    ["/review/dicom/iec/101", "DICOM review"],
    ["/review/dicom/vr/1/101/All/All", "DICOM review"],
    ["/review/nifti/file/101", "NIfTI review"],
    ["/review/nifti/vr/1/101/All", "NIfTI review"],
    ["/dump/101", "DICOM metadata"],
    ["/test/1/101", "Route tests"],
    ["/dev/messages", "Message preview"],
    ["/unknown", "Mirabelle"],
  ])("gives %s a consistent title", (path, title) => {
    expect(getPageHeader(path, "volume").title).toBe(title);
  });

  it.each([
    "/",
    "/mask/vr/1",
    "/mask/review/vr/1/*",
    "/review/dicom/vr/1",
    "/review/nifti/vr/1",
    "/dev/messages",
    "/test/1",
  ])("does not carry a previous exam's view or PHI status into %s", (path) => {
    expect(getPageHeader(path, "volume").view).toBeNull();
    expect(getPageHeader(path, "volume").examSelected).toBe(false);
  });

  it.each([
    ["volume", "3D volume"],
    ["stack", "2D stack"],
    ["projection", "MIP"],
    ["min_projection", "MinIP"],
    ["tomo", "Tomosynthesis"],
  ])("keeps the %s view label readable", (view, label) => {
    expect(getPageHeader("/review/dicom/iec/101", view).view.label).toBe(label);
  });

  it("never reflects identifiers, query content, unknown view values, or inherited properties", () => {
    for (const view of [
      "SENTINEL-PHI",
      "__proto__",
      "constructor",
      {
        toString: () => {
          throw new Error("Must not inspect unknown values");
        },
      },
    ]) {
      const result = getPageHeader(
        "/review/dicom/vr/SENTINEL-PHI/SENTINEL-PHI",
        view,
      );
      expect(result.view).toBeNull();
      expect(JSON.stringify(result)).not.toContain("SENTINEL-PHI");
    }
    expect(
      JSON.stringify(getPageHeader("/unknown/SENTINEL-PHI", "volume")),
    ).not.toContain("SENTINEL-PHI");
  });

  it("does not allow callers to replace authored view text", () => {
    const result = getPageHeader("/mask/iec/101", "volume");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.view)).toBe(true);
  });
});
