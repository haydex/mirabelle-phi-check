import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ASSISTANT_TARGETS,
  getAssistantTarget,
  prepareAssistantTarget,
} from "./assistantNavigation";

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

function setupPanel(side = "left", hidden = true) {
  const panel = document.createElement("div");
  panel.id = `${side}-panel`;
  panel.setAttribute("aria-hidden", String(hidden));
  const control = document.createElement("button");
  control.setAttribute(
    "data-curator-target",
    side === "left" ? "zoom" : "details",
  );
  panel.append(control);
  document.body.append(panel);
  return control;
}

describe("curator assistant's local navigation boundary", () => {
  it("accepts only registered IDs, never arbitrary selectors, paths, or inherited keys", async () => {
    const dispatch = vi.fn();
    const navigate = vi.fn();
    for (const id of [
      "__proto__",
      "constructor",
      "toString",
      "#details-panel",
      "/review/dicom/iec/secret",
      "https://example.com",
      { toString: () => "home" },
    ]) {
      expect(getAssistantTarget(id)).toBeNull();
      expect(
        (await prepareAssistantTarget(id, { dispatch, navigate })).status,
      ).toBe("unavailable");
    }
    expect(dispatch).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("permits only Home as an automatic route destination", async () => {
    const navigate = vi.fn();
    for (const target of Object.values(ASSISTANT_TARGETS)) {
      if (!target.destination) continue;
      await prepareAssistantTarget(target.id, { navigate });
      expect(target.destination).toBe("/");
    }
    expect(navigate).toHaveBeenCalledTimes(5);
    expect(navigate.mock.calls.every(([path]) => path === "/")).toBe(true);
  });

  it("opens a collapsed desktop panel without reading or clicking its contents", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const control = setupPanel();
    const click = vi.spyOn(control, "click");
    for (const property of ["textContent", "innerText", "value", "href"]) {
      Object.defineProperty(control, property, {
        get: () => {
          throw new Error("Exam content must never be read");
        },
      });
    }
    const dispatch = vi.fn();
    const result = await prepareAssistantTarget("zoom", { dispatch });
    expect(result.status).toBe("prepared");
    expect(result.target.selector).toBe('[data-curator-target="zoom"]');
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: "presentation/toggleLeftPanel",
    });
    expect(click).not.toHaveBeenCalled();
  });

  it("does not toggle an already open desktop panel closed", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    setupPanel("left", false);
    const dispatch = vi.fn();
    await prepareAssistantTarget("zoom", { dispatch });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("opens the appropriate compact drawer with a fixed panel action", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    setupPanel("right");
    const dispatch = vi.fn();
    await prepareAssistantTarget("details", { dispatch });
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: "presentation/setCompactPanel",
      payload: "right",
    });
  });

  it("points to curator decisions without submitting them", async () => {
    const button = document.createElement("button");
    button.setAttribute("data-curator-target", "accept-selection");
    const click = vi.fn();
    button.addEventListener("click", click);
    document.body.append(button);
    const dispatch = vi.fn();
    const navigate = vi.fn();
    const result = await prepareAssistantTarget("accept-selection", {
      dispatch,
      navigate,
    });
    expect(result.status).toBe("prepared");
    expect(click).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledExactlyOnceWith({
      type: "presentation/setCompactPanel",
      payload: null,
    });
  });

  it("explains unavailable controls without opening an unrelated panel", async () => {
    const dispatch = vi.fn();
    const result = await prepareAssistantTarget("selection", { dispatch });
    expect(result.status).toBe("unavailable");
    expect(result.message).toBe(ASSISTANT_TARGETS.selection.unavailable);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
