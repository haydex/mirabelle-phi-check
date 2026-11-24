import { useSelector, useDispatch } from "react-redux";
import { Enums } from "@/features/presentationSlice";
import { setOption } from "@/features/optionSlice";
import { rememberChoice } from "@/features/settings/settingsStore";

const maybe = (condition, item) => (condition ? [item] : []);

export default function useToolsConfigs({ manager, selectionReady = true }) {
  const dispatch = useDispatch();
  const globalToolsConfig = useSelector(
    (state) => state.presentation.toolsConfig,
  );
  // Volume, MIP and MinIP are kept for Settings' "Whole review" too.
  const chooseVolumeView = (value) => {
    rememberChoice("volumeView", value);
    dispatch(setOption({ key: "view", value }));
  };

  const viewGroupButtonConfig = [
    ...maybe(globalToolsConfig.viewToolGroup.visibility.volume, {
      name: "Volume",
      shortcut: "view.volume",
      tip: "Volume: the 3D rendering beside the three planes",
      icon: "deployed_code",
      action: () => chooseVolumeView(Enums.ViewOptions.VOLUME),
    }),
    ...maybe(globalToolsConfig.viewToolGroup.visibility.projection, {
      name: "Maximum Intensity Projection",
      shortcut: "view.mip",
      tip: "MIP: the brightest value along each line of sight",
      icon: "light_mode",
      action: () => chooseVolumeView(Enums.ViewOptions.PROJECTION),
    }),
    ...maybe(globalToolsConfig.viewToolGroup.visibility.minProjection, {
      name: "Minimum Intensity Projection",
      shortcut: "view.minip",
      tip: "MinIP: the darkest value along each line of sight",
      icon: "dark_mode",
      action: () => chooseVolumeView(Enums.ViewOptions.MIN_PROJECTION),
    }),
    ...maybe(globalToolsConfig.viewToolGroup.visibility.stack, {
      name: "Stack",
      shortcut: "view.stack",
      tip: "Stack: one slice at a time",
      icon: "stacks",
      action: () => {
        dispatch(
          setOption({
            key: "view",
            value: Enums.ViewOptions.STACK,
          }),
        );
        // Only where it was a choice between the two: the mask routes offer
        // Stack alone, and shouldn't change how DICOM review opens.
        if (globalToolsConfig.viewToolGroup.visibility.tomo) {
          dispatch(setOption({ key: "tomoPreferred", value: false }));
        }
      },
    }),
    ...maybe(globalToolsConfig.viewToolGroup.visibility.tomo, {
      name: "Tomo",
      shortcut: "view.tomo",
      tip: "Tomo: the tomosynthesis viewer, with slabs and an overview",
      icon: "layers",
      action: () => {
        dispatch(
          setOption({
            key: "view",
            value: Enums.ViewOptions.TOMO,
          }),
        );
        dispatch(setOption({ key: "tomoPreferred", value: true }));
      },
    }),
  ];

  const functionGroupButtonConfig = [
    ...maybe(globalToolsConfig.functionToolGroup.visibility.mask, {
      name: "Mask",
      icon: "domino_mask",
      action: () => manager.switchFunctionMode(Enums.FunctionOptions.MASK),
    }),
    ...maybe(globalToolsConfig.functionToolGroup.visibility.blackout, {
      name: "Blackout",
      icon: "imagesearch_roller",
      action: () => manager.switchFunctionMode(Enums.FunctionOptions.BLACKOUT),
    }),
    ...maybe(globalToolsConfig.functionToolGroup.visibility.sliceRemove, {
      name: "Slice Remove",
      icon: "content_cut",
      action: () =>
        manager.switchFunctionMode(Enums.FunctionOptions.SLICE_REMOVE),
    }),
  ];

  const formGroupButtonConfig = [
    ...maybe(globalToolsConfig.formToolGroup.visibility.cylinder, {
      name: "Cylinder",
      icon: "circle",
      action: () => manager.switchFormMode(Enums.FormOptions.CYLINDER),
    }),
    ...maybe(globalToolsConfig.formToolGroup.visibility.cuboid, {
      name: "Cuboid",
      icon: "square",
      action: () => manager.switchFormMode(Enums.FormOptions.CUBOID),
    }),
  ];

  const leftClickGroupButtonConfig = [
    ...maybe(globalToolsConfig.leftClickToolGroup.visibility.windowLevel, {
      name: "Window Level",
      shortcut: "tool.window",
      tip: "Window: drag on an image to change brightness and contrast",
      icon: "exposure",
      action: () =>
        manager.switchLeftClickMode(Enums.LeftClickOptions.WINDOW_LEVEL),
    }),
    ...maybe(globalToolsConfig.leftClickToolGroup.visibility.crossHairs, {
      name: "Crosshairs",
      shortcut: "tool.crosshair",
      tip: "Crosshair: click a point to line the three planes up on it",
      icon: "point_scan",
      action: () =>
        manager.switchLeftClickMode(Enums.LeftClickOptions.CROSSHAIRS),
    }),
    ...maybe(
      globalToolsConfig.leftClickToolGroup.visibility.rectangleScissors,
      {
        name: "Selection",
        shortcut: "tool.select",
        tip: "Select: drag on an image to draw the region to mask",
        icon: "gesture_select",
        // Disabled until the image finishes loading and its segmentation is
        // active (AllowSegmentationDrawing). Clicking earlier would throw "No
        // active segmentation detected".
        disabled: !selectionReady,
        action: () =>
          manager.switchLeftClickMode(Enums.LeftClickOptions.SELECTION),
      },
    ),
  ];

  const rightClickGroupButtonConfig = [
    ...maybe(globalToolsConfig.rightClickToolGroup.visibility.zoom, {
      name: "Zoom",
      shortcut: "tool.zoom",
      tip: "Zoom: drag up or down with the right button",
      icon: "search",
      action: () => manager.switchRightClickMode(Enums.RightClickOptions.ZOOM),
    }),
    ...maybe(globalToolsConfig.rightClickToolGroup.visibility.pan, {
      name: "Pan",
      shortcut: "tool.pan",
      tip: "Pan: drag with the right button to move the image",
      icon: "pan_tool",
      action: () => manager.switchRightClickMode(Enums.RightClickOptions.PAN),
    }),
  ];

  return {
    functionGroupButtonConfig,
    formGroupButtonConfig,
    leftClickGroupButtonConfig,
    rightClickGroupButtonConfig,
    viewGroupButtonConfig,
  };
}
