import React from "react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import RouteLayout from "./RouteLayout";

vi.mock("@/features/phi", () => ({ PhiPanel: () => null }));
vi.mock("./LoadingOverlay", () => ({ ViewerLoadingIndicator: () => null }));
// Only the action is replaced: the layout's own imports (shortcuts, search)
// read the slice's other exports.
vi.mock("@/features/presentationSlice", async (importOriginal) => ({
  ...(await importOriginal()),
  setCompactPanel: (payload) => ({ type: "panel", payload }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(compact) {
  const listeners = new Set();
  const media = {
    matches: compact,
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
  };
  vi.stubGlobal("matchMedia", () => media);
  const store = configureStore({
    reducer: (
      state = {
        presentation: {
          panelConfig: {
            visibility: { left: true, right: true },
            compactPanel: null,
          },
        },
      },
      action,
    ) =>
      action.type === "panel"
        ? {
            presentation: {
              panelConfig: {
                ...state.presentation.panelConfig,
                compactPanel: action.payload,
              },
            },
          }
        : state,
  });
  render(
    <Provider store={store}>
      <RouteLayout
        showLeftPanel
        showRightPanel
        panels={{
          tools: <button>Demo tool</button>,
          details: <button>Demo detail</button>,
        }}
        middlePanel={<button>Demo viewer</button>}
      />
    </Provider>,
  );
  return {
    store,
    resize(matches) {
      act(() => {
        media.matches = matches;
        listeners.forEach((fn) => fn());
      });
    },
  };
}

it("opens one compact panel, closes with Escape and restores the trigger focus", () => {
  setup(true);
  const trigger = screen.getByRole("button", { name: "Tools", exact: true });
  trigger.focus();
  fireEvent.click(trigger);
  expect(
    screen.getByRole("dialog", { name: "Tools and navigation" }),
  ).toBeTruthy();
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Close tools" }),
  );
  expect(document.getElementById("middle-panel").hasAttribute("inert")).toBe(
    true,
  );
  expect(document.getElementById("right-panel").hasAttribute("inert")).toBe(
    true,
  );
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  fireEvent.click(screen.getByRole("button", { name: "Details", exact: true }));
  expect(screen.getByRole("dialog", { name: "Exam details" })).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Close panel", exact: true }),
  );
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("accepts a details request from the header and restores desktop panels on resize", () => {
  const { store, resize } = setup(true);
  act(() => store.dispatch({ type: "panel", payload: "right" }));
  expect(screen.getByRole("dialog", { name: "Exam details" })).toBeTruthy();
  resize(false);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(
    document.getElementById("left-panel").getAttribute("aria-hidden"),
  ).toBe("false");
  expect(
    document.getElementById("right-panel").getAttribute("aria-hidden"),
  ).toBe("false");
  resize(true);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.getElementById("middle-panel").hasAttribute("inert")).toBe(
    false,
  );
});

it("prevents header interaction while a compact drawer is open", () => {
  const header = document.createElement("header");
  header.id = "header";
  document.body.appendChild(header);
  setup(true);
  fireEvent.click(screen.getByRole("button", { name: "Details", exact: true }));
  expect(header.hasAttribute("inert")).toBe(true);
  fireEvent.keyDown(document, { key: "Escape" });
  expect(header.hasAttribute("inert")).toBe(false);
  header.remove();
});
