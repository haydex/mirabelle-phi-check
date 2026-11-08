import React from "react";
import { renderHook, act, cleanup } from "@testing-library/react";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { afterEach, expect, it, vi } from "vitest";
import { Enums } from "@/features/presentationSlice";
import useToolsManager from "./toolsManager";

const { groups } = vi.hoisted(() => ({ groups: new Map() }));
vi.mock("@cornerstonejs/tools", () => {
  const tool = (toolName) => ({ toolName });
  return {
    addTool: vi.fn(),
    ToolGroupManager: { getToolGroup: (id) => groups.get(id) },
    TrackballRotateTool: tool("TrackballRotate"),
    BrushTool: tool("Brush"),
    StackScrollTool: tool("StackScroll"),
    WindowLevelTool: tool("WindowLevel"),
    CrosshairsTool: tool("Crosshairs"),
    PanTool: tool("Pan"),
    ZoomTool: tool("Zoom"),
    Enums: { MouseBindings: { Primary: 1, Secondary: 2, Wheel: 524288 } },
  };
});
vi.mock("@/lib/clampedRectangleScissors", () => ({
  ClampedRectangleScissorsTool: { toolName: "RectangleScissors" },
}));

afterEach(() => {
  cleanup();
  groups.clear();
});

function group(id) {
  const value = {
    id,
    toolOptions: {},
    addTool(name) {
      this.toolOptions[name] ??= { bindings: [] };
    },
    setToolDisabled(name) {
      this.toolOptions[name] = { bindings: [] };
    },
    setToolActive(name, { bindings }) {
      this.toolOptions[name] ??= { bindings: [] };
      this.toolOptions[name].bindings.push(...bindings);
    },
  };
  groups.set(id, value);
  return value;
}

it("moves one- and two-finger bindings with their corresponding mouse tools", () => {
  const toolGroup = group("2d");
  const toolGroup3d = group("3d");
  const store = configureStore({
    reducer: (state = { masking: { operation: null } }) => state,
  });
  const { result } = renderHook(
    () =>
      useToolsManager({
        toolGroup,
        toolGroup3d,
        defaultLeftClickMode: Enums.LeftClickOptions.WINDOW_LEVEL,
        defaultRightClickMode: Enums.RightClickOptions.ZOOM,
      }),
    {
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
    },
  );
  expect(toolGroup.toolOptions.WindowLevel.bindings).toEqual([
    { mouseButton: 1 },
    { numTouchPoints: 1 },
  ]);
  expect(toolGroup.toolOptions.Zoom.bindings).toContainEqual({
    numTouchPoints: 2,
  });
  act(() => result.current.switchRightClickMode(Enums.RightClickOptions.PAN));
  expect(toolGroup.toolOptions.Zoom.bindings).toEqual([]);
  expect(toolGroup.toolOptions.Pan.bindings).toEqual([
    { mouseButton: 2 },
    { numTouchPoints: 2 },
  ]);
  expect(toolGroup3d.toolOptions.Pan.bindings).toEqual([
    { mouseButton: 2 },
    { numTouchPoints: 2 },
  ]);
  expect(toolGroup3d.toolOptions.Zoom.bindings).toEqual([
    { mouseButton: 524288 },
  ]);
  act(() =>
    result.current.switchLeftClickMode(Enums.LeftClickOptions.SELECTION),
  );
  expect(toolGroup.toolOptions.WindowLevel.bindings).toEqual([]);
  expect(toolGroup.toolOptions.RectangleScissors.bindings).toEqual([
    { mouseButton: 1 },
    { numTouchPoints: 1 },
  ]);
});
