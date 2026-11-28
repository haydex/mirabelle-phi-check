import React from "react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider, useSelector } from "react-redux";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CuratorAssistant from "./CuratorAssistant";
import { getAssistantTopic } from "./assistantKnowledge";
import { requestAssistantTopic } from "./assistantClient";
import Home from "@/routes/home";

vi.mock("./assistantClient", () => ({
  requestAssistantTopic: vi.fn(),
}));

vi.mock("@/features/optionSlice", () => ({
  setTitle: (payload) => ({ type: "options/setTitle", payload }),
  setTitleDetail: (payload) => ({ type: "options/setTitleDetail", payload }),
}));

beforeEach(() => {
  vi.mocked(requestAssistantTopic).mockImplementation(async (id) =>
    getAssistantTopic(id),
  );
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 100,
    y: 140,
    left: 100,
    top: 140,
    right: 220,
    bottom: 180,
    width: 120,
    height: 40,
    toJSON: () => ({}),
  });
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("data-safe-shot");
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function Workspace({ onTargetClick, compact }) {
  const panels = useSelector((state) => state.presentation.panelConfig);
  const leftOpen = compact ? panels.compactPanel === "left" : panels.open.left;
  const rightOpen = compact
    ? panels.compactPanel === "right"
    : panels.open.right;
  return (
    <>
      <div id="test-workspace">
        <button type="button">Workspace control</button>
        <div
          id="left-panel"
          className={compact && leftOpen ? "compact-open" : undefined}
          role={compact && leftOpen ? "dialog" : undefined}
          aria-modal={compact && leftOpen ? true : undefined}
          aria-label={compact && leftOpen ? "Test tools" : undefined}
          aria-hidden={!leftOpen}
          inert={!leftOpen}
        >
          <button
            type="button"
            data-curator-target="zoom"
            onClick={onTargetClick}
          >
            Zoom control
          </button>
        </div>
        <div
          id="right-panel"
          className={compact && rightOpen ? "compact-open" : undefined}
          role={compact && rightOpen ? "dialog" : undefined}
          aria-modal={compact && rightOpen ? true : undefined}
          aria-label={compact && rightOpen ? "Test details" : undefined}
          aria-hidden={!rightOpen}
          inert={!rightOpen}
        >
          <button type="button" data-curator-target="details">
            Details control
          </button>
        </div>
      </div>
      <CuratorAssistant />
    </>
  );
}

function setup({ onTargetClick = vi.fn(), compact = false } = {}) {
  const store = configureStore({
    reducer: (
      state = {
        presentation: {
          panelConfig: {
            compactPanel: null,
            open: { left: false, right: false },
          },
        },
      },
      action,
    ) => {
      const panels = state.presentation.panelConfig;
      if (action.type === "presentation/setCompactPanel") {
        return {
          presentation: {
            panelConfig: { ...panels, compactPanel: action.payload },
          },
        };
      }
      if (
        action.type === "presentation/toggleLeftPanel" ||
        action.type === "presentation/toggleRightPanel"
      ) {
        const side =
          action.type === "presentation/toggleLeftPanel" ? "left" : "right";
        return {
          presentation: {
            panelConfig: {
              ...panels,
              open: { ...panels.open, [side]: !panels.open[side] },
            },
          },
        };
      }
      return state;
    },
  });
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: (
          <Provider store={store}>
            <Workspace onTargetClick={onTargetClick} compact={compact} />
          </Provider>
        ),
      },
    ],
    { initialEntries: ["/review/dicom/iec/synthetic-exam"] },
  );
  render(<RouterProvider router={router} />);
  return { store, router, onTargetClick };
}

function openAssistant() {
  const launcher = screen.getByRole("button", {
    name: "Open curator assistant",
  });
  launcher.focus();
  fireEvent.click(launcher);
  return screen.getByRole("textbox");
}

async function ask(question) {
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: question },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Find help", exact: true }),
  );
  await waitFor(() =>
    expect(
      document.querySelector(".curator-answer").getAttribute("aria-busy"),
    ).toBe("false"),
  );
}

function windowPointer(node, type, x, y, pointerId = 1) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: x,
    clientY: y,
  });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    isPrimary: { value: true },
  });
  fireEvent(node, event);
}

describe("curator assistant integration", () => {
  it("discards raw input and passes only an approved topic to the guide without network or storage", async () => {
    setup();
    openAssistant();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    const prompt =
      "Where is zoom? Synthetic patient Zora Example, MRN 987654321, DOB 1940-02-03";
    await ask(prompt);
    expect(requestAssistantTopic).toHaveBeenCalledExactlyOnceWith("privacy");
    expect(screen.getByRole("textbox").value).toBe("");
    expect(document.body.textContent).not.toContain("Zora Example");
    expect(document.body.innerHTML).not.toContain("987654321");
    expect(fetch).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(getItem).not.toHaveBeenCalled();
  });

  it("contains keyboard shortcuts from inputs, assistant buttons, and the launcher", () => {
    setup();
    const keydown = vi.fn();
    const keyup = vi.fn();
    const keypress = vi.fn();
    document.addEventListener("keydown", keydown);
    document.addEventListener("keyup", keyup);
    document.addEventListener("keypress", keypress);
    try {
      const launcher = screen.getByRole("button", {
        name: "Open curator assistant",
      });
      fireEvent.keyDown(launcher, { key: "Tab" });
      fireEvent.keyUp(launcher, { key: "Tab" });
      const input = openAssistant();
      const closeButton = screen.getByRole("button", {
        name: "Close curator assistant",
      });
      for (const node of [input, closeButton]) {
        for (const key of ["Tab", "ArrowLeft", "ArrowRight", "g"]) {
          fireEvent.keyDown(node, { key });
          fireEvent.keyUp(node, { key });
        }
        fireEvent.keyPress(node, { key: "g", charCode: 103 });
      }
      expect(keydown).not.toHaveBeenCalled();
      expect(keyup).not.toHaveBeenCalled();
      expect(keypress).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", keydown);
      document.removeEventListener("keyup", keyup);
      document.removeEventListener("keypress", keypress);
    }
  });

  it("closes with Escape, clears input, and restores focus to the launcher", async () => {
    setup();
    const input = openAssistant();
    expect(document.activeElement).toBe(input);
    expect(
      document.getElementById("test-workspace").hasAttribute("inert"),
    ).toBe(false);
    fireEvent.change(input, { target: { value: "Unsent synthetic question" } });
    fireEvent.keyDown(input, { key: "Escape" });
    const launcher = screen.getByRole("button", {
      name: "Open curator assistant",
    });
    await waitFor(() => expect(document.activeElement).toBe(launcher));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      document.getElementById("test-workspace").hasAttribute("inert"),
    ).toBe(false);
    fireEvent.click(launcher);
    expect(screen.getByRole("textbox").value).toBe("");
  });

  it("moves messages with the visible logo and keeps the background usable", () => {
    vi.stubGlobal("innerWidth", 1600);
    vi.stubGlobal("innerHeight", 1000);
    setup();
    const input = openAssistant();
    fireEvent.change(input, { target: { value: "How do I zoom?" } });
    const logo = screen.getByRole("button", {
      name: "Close curator assistant messages",
    });
    const panel = document.getElementById("curator-assistant-panel");
    const before = {
      left: parseFloat(panel.style.left),
      top: parseFloat(panel.style.top),
    };
    expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("false");
    expect(document.querySelector(".curator-backdrop")).toBeNull();
    expect(
      document.getElementById("test-workspace").hasAttribute("inert"),
    ).toBe(false);
    const backgroundClick = vi.fn();
    const workspaceButton = screen.getByRole("button", {
      name: "Workspace control",
    });
    workspaceButton.addEventListener("click", backgroundClick);
    fireEvent.click(workspaceButton);
    expect(backgroundClick).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog")).toBeTruthy();

    // The logo starts in the bottom-right corner (top 888), where the message
    // box rests on the window's bottom edge. A drag this far up lifts both.
    windowPointer(logo, "pointerdown", 1530, 920);
    windowPointer(logo, "pointermove", 1330, 240);
    windowPointer(logo, "pointerup", 1330, 240);
    fireEvent.click(logo); // the release click must not close messages
    expect(parseFloat(panel.style.left)).toBe(before.left - 200);
    expect(parseFloat(panel.style.top)).toBe(888 - 680);
    expect(input.value).toBe("How do I zoom?");
    expect(requestAssistantTopic).not.toHaveBeenCalled();
  });

  it("resizes messages in both dimensions and retains their size across closing", () => {
    vi.stubGlobal("innerWidth", 1600);
    vi.stubGlobal("innerHeight", 1000);
    setup();
    openAssistant();
    const panel = document.getElementById("curator-assistant-panel");
    const handle = screen.getByRole("slider", { name: "Message box size" });
    expect(panel.dataset.placement).toBe("left");
    const left = parseFloat(panel.style.left);
    windowPointer(handle, "pointerdown", left, 940);
    windowPointer(handle, "pointermove", left - 80, 860);
    windowPointer(handle, "pointerup", left - 80, 860);
    expect(panel.style.width).toBe("520px");
    expect(panel.style.height).toBe("540px");
    expect(handle.getAttribute("aria-valuetext")).toBe("520 by 540 pixels");
    expect(requestAssistantTopic).not.toHaveBeenCalled();

    const shortcut = vi.fn();
    document.addEventListener("keydown", shortcut);
    try {
      fireEvent.keyDown(handle, { key: "ArrowRight" });
      fireEvent.keyDown(handle, { key: "ArrowUp" });
      expect(shortcut).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", shortcut);
    }
    expect(panel.style.width).toBe("540px");
    expect(panel.style.height).toBe("520px");
    fireEvent.click(
      screen.getByRole("button", {
        name: "Close curator assistant",
        exact: true,
      }),
    );
    openAssistant();
    const reopened = document.getElementById("curator-assistant-panel");
    expect(reopened.style.width).toBe("540px");
    expect(reopened.style.height).toBe("520px");
  });

  it("drags the title and logo together without losing text, including a clamped starting position", () => {
    vi.stubGlobal("innerWidth", 1600);
    vi.stubGlobal("innerHeight", 900);
    setup();
    const input = openAssistant();
    fireEvent.change(input, { target: { value: "How do I zoom?" } });
    const heading = screen.getByRole("group", {
      name: "Move curator assistant",
    });
    const title = screen.getByRole("heading", { name: "Curator assistant" });
    const panel = document.getElementById("curator-assistant-panel");
    const logo = document.querySelector(".curator-launcher-anchor");
    const before = {
      boxX: parseFloat(panel.style.left),
      boxY: parseFloat(panel.style.top),
      logoX: parseFloat(logo.style.left),
      logoY: parseFloat(logo.style.top),
    };
    expect(before.boxY).not.toBe(before.logoY);
    heading.setPointerCapture = vi.fn();
    windowPointer(title, "pointerdown", 1100, 290);
    windowPointer(heading, "pointermove", 920, 210);
    windowPointer(heading, "pointerup", 920, 210);
    expect(heading.setPointerCapture).toHaveBeenCalledWith(1);
    expect(parseFloat(panel.style.left)).toBe(before.boxX - 180);
    expect(parseFloat(panel.style.top)).toBe(before.boxY - 80);
    expect(parseFloat(logo.style.left)).toBe(before.logoX - 180);
    expect(parseFloat(logo.style.top)).toBe(before.logoY - 80);
    expect(input.value).toBe("How do I zoom?");
    expect(requestAssistantTopic).not.toHaveBeenCalled();
    expect(document.querySelector(".curator-backdrop")).toBeNull();

    const launcher = screen.getByRole("button", {
      name: "Close curator assistant messages",
    });
    windowPointer(launcher, "pointerdown", 1300, 200);
    windowPointer(launcher, "pointermove", 1260, 220);
    windowPointer(launcher, "pointerup", 1260, 220);
    expect(parseFloat(panel.style.left)).toBe(before.boxX - 220);
    expect(parseFloat(panel.style.top)).toBe(before.boxY - 60);
  });

  it("bounds a title drag to the viewport and stops after pointer cancellation", () => {
    vi.stubGlobal("innerWidth", 1600);
    vi.stubGlobal("innerHeight", 900);
    setup();
    openAssistant();
    const heading = screen.getByRole("group", {
      name: "Move curator assistant",
    });
    const panel = document.getElementById("curator-assistant-panel");
    const logo = document.querySelector(".curator-launcher-anchor");
    const before = panel.style.cssText;
    windowPointer(heading, "pointerdown", 1100, 290);
    windowPointer(heading, "pointermove", 5000, 5000, 2);
    expect(panel.style.cssText).toBe(before);
    windowPointer(heading, "pointermove", 5000, 5000);
    for (const [element, width, height] of [
      [panel, parseFloat(panel.style.width), parseFloat(panel.style.height)],
      [logo, 64, 64],
    ]) {
      expect(parseFloat(element.style.left)).toBeGreaterThanOrEqual(8);
      expect(parseFloat(element.style.top)).toBeGreaterThanOrEqual(8);
      expect(parseFloat(element.style.left) + width).toBeLessThanOrEqual(1592);
      expect(parseFloat(element.style.top) + height).toBeLessThanOrEqual(892);
    }
    windowPointer(heading, "pointercancel", 5000, 5000);
    const stopped = panel.style.cssText;
    windowPointer(heading, "pointermove", 0, 0);
    expect(panel.style.cssText).toBe(stopped);
    expect(heading.classList.contains("is-moving")).toBe(false);
    const close = screen.getByRole("button", {
      name: "Close curator assistant",
      exact: true,
    });
    windowPointer(close, "pointerdown", 100, 100);
    windowPointer(close, "pointermove", 200, 200);
    windowPointer(close, "pointerup", 200, 200);
    expect(panel.style.cssText).toBe(stopped);
    fireEvent.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("supports title-bar keyboard movement without triggering viewer shortcuts", () => {
    vi.stubGlobal("innerWidth", 1600);
    vi.stubGlobal("innerHeight", 1000);
    setup();
    openAssistant();
    const heading = screen.getByRole("group", {
      name: "Move curator assistant",
    });
    const logo = document.querySelector(".curator-launcher-anchor");
    const before = parseFloat(logo.style.left);
    const shortcut = vi.fn();
    document.addEventListener("keydown", shortcut);
    try {
      heading.focus();
      fireEvent.keyDown(heading, { key: "ArrowLeft", altKey: true });
      expect(parseFloat(logo.style.left)).toBe(before - 20);
      expect(shortcut).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", shortcut);
    }
  });

  it("fits messages around the logo on small screens and after viewport resize", () => {
    vi.stubGlobal("innerWidth", 1600);
    vi.stubGlobal("innerHeight", 1000);
    setup();
    openAssistant();
    vi.stubGlobal("innerWidth", 320);
    vi.stubGlobal("innerHeight", 480);
    fireEvent(window, new Event("resize"));
    const panel = document.getElementById("curator-assistant-panel");
    const logo = document.querySelector(".curator-launcher-anchor");
    expect(parseFloat(panel.style.left)).toBeGreaterThanOrEqual(8);
    expect(parseFloat(panel.style.top)).toBeGreaterThanOrEqual(8);
    expect(
      parseFloat(panel.style.left) + parseFloat(panel.style.width),
    ).toBeLessThanOrEqual(312);
    expect(
      parseFloat(panel.style.top) + parseFloat(panel.style.height),
    ).toBeLessThanOrEqual(472);
    expect(
      parseFloat(panel.style.top) + parseFloat(panel.style.height),
    ).toBeLessThan(parseFloat(logo.style.top));
  });

  it("opens the correct panel and outlines its control without clicking it", async () => {
    const { store, onTargetClick } = setup();
    openAssistant();
    await ask("Where is zoom?");
    fireEvent.click(screen.getByRole("button", { name: /Show me on screen/ }));
    await waitFor(() =>
      expect(document.querySelector(".curator-guide-ring")).not.toBeNull(),
    );
    expect(store.getState().presentation.panelConfig.open.left).toBe(true);
    expect(store.getState().presentation.panelConfig.open.right).toBe(false);
    expect(onTargetClick).not.toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "Click guidance" })).toBeTruthy();
    expect(document.querySelector(".curator-guide-ring").style.left).toBe(
      "95px",
    );
    expect(
      screen.getByRole("status").textContent.includes("Click the outlined"),
    ).toBe(true);
  });

  it("contains guide shortcuts and restores launcher focus when guidance ends", async () => {
    setup();
    openAssistant();
    await ask("Where is zoom?");
    fireEvent.click(screen.getByRole("button", { name: /Show me on screen/ }));
    const region = screen.getByRole("region", { name: "Click guidance" });
    const listener = vi.fn();
    document.addEventListener("keydown", listener);
    try {
      fireEvent.keyDown(region, { key: "Tab" });
      fireEvent.keyDown(screen.getByRole("button", { name: "Done" }), {
        key: "ArrowRight",
      });
      expect(listener).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", listener);
    }
    fireEvent.keyDown(region, { key: "Escape" });
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Open curator assistant" }),
      ),
    );
  });

  it("explains a missing control without outlining or submitting anything", async () => {
    const { onTargetClick } = setup();
    openAssistant();
    await ask("How do I pan?");
    fireEvent.click(screen.getByRole("button", { name: /Show me on screen/ }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain(
        "not available in this view",
      ),
    );
    expect(document.querySelector(".curator-guide-ring")).toBeNull();
    expect(onTargetClick).not.toHaveBeenCalled();
  });

  it("keeps compact guidance inside its drawer and restores the card when that drawer closes", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const { store, onTargetClick } = setup({ compact: true });
    openAssistant();
    await ask("Where is zoom?");
    fireEvent.click(screen.getByRole("button", { name: /Show me on screen/ }));
    await waitFor(() =>
      expect(
        screen
          .getByRole("region", { name: "Click guidance" })
          .closest(".compact-open")?.id,
      ).toBe("left-panel"),
    );
    expect(store.getState().presentation.panelConfig.compactPanel).toBe("left");
    expect(screen.getByRole("dialog", { name: "Test tools" })).toBeTruthy();
    const listener = vi.fn();
    document.addEventListener("keydown", listener);
    try {
      fireEvent.keyDown(screen.getByRole("button", { name: "Done" }), {
        key: "ArrowRight",
      });
      expect(listener).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("keydown", listener);
    }
    fireEvent.click(screen.getByRole("button", { name: "Focus control" }));
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Zoom control" }),
    );
    expect(onTargetClick).not.toHaveBeenCalled();
    await act(async () => {
      store.dispatch({ type: "presentation/setCompactPanel", payload: null });
    });
    await waitFor(() =>
      expect(
        screen
          .getByRole("region", { name: "Click guidance" })
          .closest(".compact-open"),
      ).toBeNull(),
    );
    expect(document.querySelector(".curator-guide-ring")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("hidden");
    expect(document.activeElement).toBe(
      screen.getByRole("region", { name: "Click guidance" }),
    );
  });

  it("clears and hides help when safe screenshot mode starts", async () => {
    setup();
    const input = openAssistant();
    fireEvent.change(input, {
      target: { value: "Synthetic unsent patient information" },
    });
    await act(async () => {
      document.documentElement.setAttribute("data-safe-shot", "");
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.querySelector(".curator-assistant").hidden).toBe(true);
    expect(input.value).toBe("");
    expect(document.body.textContent).not.toContain("Synthetic unsent");
    await act(async () => {
      document.documentElement.removeAttribute("data-safe-shot");
    });
    openAssistant();
    expect(screen.getByRole("textbox").value).toBe("");
    expect(requestAssistantTopic).not.toHaveBeenCalled();
  });

  it("ends stale click guidance when the router changes exams", async () => {
    const { router } = setup();
    openAssistant();
    await ask("Where is zoom?");
    fireEvent.click(screen.getByRole("button", { name: /Show me on screen/ }));
    expect(screen.getByRole("region", { name: "Click guidance" })).toBeTruthy();
    await act(async () => {
      await router.navigate("/review/dicom/iec/another-synthetic-exam");
    });
    expect(screen.queryByRole("region", { name: "Click guidance" })).toBeNull();
    expect(document.querySelector(".curator-guide-ring")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Open curator assistant" }),
    ).toBeTruthy();
  });

  it("ignores an answer that finishes after safe screenshot mode has closed help", async () => {
    let finishRequest;
    vi.mocked(requestAssistantTopic).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRequest = resolve;
        }),
    );
    setup();
    const input = openAssistant();
    fireEvent.change(input, { target: { value: "Where is zoom?" } });
    fireEvent.click(screen.getByRole("button", { name: "Find help" }));
    expect(input.value).toBe("");
    await act(async () => {
      document.documentElement.setAttribute("data-safe-shot", "");
    });
    await act(async () => finishRequest(getAssistantTopic("zoom")));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("region", { name: "Click guidance" })).toBeNull();
    expect(document.querySelector(".curator-assistant").hidden).toBe(true);
  });

  it("finds the actual DICOM workflow heading on Home without opening an example exam", async () => {
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockImplementation(
      function () {
        const left =
          this.getAttribute("data-curator-target") === "workflow-dicom"
            ? 290
            : 100;
        return {
          x: left,
          y: 140,
          left,
          top: 140,
          right: left + 120,
          bottom: 180,
          width: 120,
          height: 40,
          toJSON: () => ({}),
        };
      },
    );
    const store = configureStore({ reducer: (state = {}) => state });
    const router = createMemoryRouter(
      [
        {
          element: (
            <Provider store={store}>
              <div>
                <Outlet />
                <CuratorAssistant />
              </div>
            </Provider>
          ),
          children: [
            { index: true, element: <Home /> },
            { path: "*", element: <main>Assigned work</main> },
          ],
        },
      ],
      { initialEntries: ["/assigned-work"] },
    );
    render(<RouterProvider router={router} />);
    const exampleClick = vi.fn();
    const observeClick = (event) => {
      if (event.target.closest("a")) exampleClick();
    };
    document.addEventListener("click", observeClick);
    try {
      openAssistant();
      fireEvent.click(screen.getByText("Find a workflow on home"));
      fireEvent.click(
        screen.getByRole("button", { name: "Review DICOM", exact: true }),
      );
      await waitFor(() =>
        expect(document.querySelector(".curator-guide-ring")).not.toBeNull(),
      );
      expect(router.state.location.pathname).toBe("/");
      // The workflow is a tile on Home now: its heading, then its examples.
      const tile = document.querySelector(
        '[data-curator-target="workflow-dicom"]',
      );
      expect(
        within(tile).getByRole("heading", { name: "Review DICOM" }),
      ).toBeTruthy();
      expect(document.querySelector(".curator-guide-ring").style.left).toBe(
        "285px",
      );
      expect(screen.getByRole("status").textContent).toContain(
        "Click the outlined",
      );
      expect(exampleClick).not.toHaveBeenCalled();
      expect(requestAssistantTopic).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener("click", observeClick);
    }
  });
});
