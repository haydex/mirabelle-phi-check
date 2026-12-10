/**
 * This is the true entrypoint of the program.
 */
console.warn("Current commit:", __COMMIT_HASH__);

// First: fills this browser's unset choices from the default setup before any
// store reads them.
import "@/features/settings/seedDefaultSetup";

import React from "react";
import ReactDOM from "react-dom/client";

import store from "./store";
import { Provider } from "react-redux";

import installGlobalErrorHandlers from "@/lib/installGlobalErrorHandlers";
import installUnsavedWorkWarning from "@/features/mask/unsavedMaskWork";
import installPanelScrollArrows from "@/lib/panelScrollArrows";
import { initializeAppearance } from "@/lib/appearance";

import EnableCornerstone from "@/components/EnableCornerstone";
import LoadingOverlay from "@/components/LoadingOverlay";

import { createBrowserRouter, RouterProvider } from "react-router-dom";

import AppLayout from "@/components/AppLayout";
import { NotFoundState } from "@/components/ErrorState";

import ErrorPage from "./error-page";
import "./index.css";
import "./motion.css";
import "./simpleLayout.css";
import "./glassStyle.css";

import { LoadingPage } from "@/components/LoadingSpinner";

import Home from "./routes/home";

import RouteMaskIEC, {
  loader as routeMaskIECLoader,
} from "./routes/mask/RouteMaskIEC";

import RouteMaskReviewIEC, {
  loader as routeMaskReviewIECLoader,
} from "./routes/mask-review/RouteMaskReviewIEC";

import RouteMaskReviewVR, {
  loader as routeMaskerReviewVRLoader,
} from "./routes/mask-review/RouteMaskReviewVR";

import RouteDicomReviewVR, {
  loader as routeDicomReviewVRLoader,
} from "./routes/dicom/RouteDicomReviewVR";

import RouteDicomReviewIEC, {
  loader as routeDicomReviewIECLoader,
} from "./routes/dicom/RouteDicomReviewIEC";

import RouteMaskVR, {
  loader as routeMaskVRLoader,
} from "./routes/mask/RouteMaskVR";

import RouteNiftiReviewFile, {
  loader as routeNiftiReviewFileLoader,
} from "./routes/nifti/RouteNiftiReviewFile";

import RouteNiftiReviewVR, {
  loader as routeNiftiReviewVRLoader,
} from "./routes/nifti/RouteNiftiReviewVR";

import RouteDump, { loader as routeDumpLoader } from "./routes/dicom/RouteDump";

import RouteExplorer from "./routes/explore/RouteExplorer";
import RouteExplorerReview from "./routes/explore/RouteExplorerReview";

import RouteTests from "@/components/RouteTests";

import RouteMessagesPlayground from "./routes/dev/RouteMessagesPlayground";

// No page waits for Cornerstone: with the Native renderer chosen it isn't
// started with the app, and an exam page asks for it itself, only for an exam
// the Native renderer can't show (engine/cornerstoneLink needCornerstone).
const router = createBrowserRouter(
  [
    {
      element: <AppLayout />,
      errorElement: <ErrorPage />,
      children: [
        {
          path: "/",
          // element: <Home />,
          Component: Home,
          HydrateFallback: LoadingPage,
          errorElement: <ErrorPage />,
        },
        // Explorer Routes
        // ----------------------------------
        {
          path: "explore",
          element: <RouteExplorer />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "explore/dicom/:vr",
          element: <RouteExplorerReview format="dicom" />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "explore/dicom/:vr/:workflow",
          element: <RouteExplorerReview format="dicom" />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "explore/nifti/:vr",
          element: <RouteExplorerReview format="nifti" />,
          HydrateFallback: LoadingPage,
        },
        // Mask Routes
        // ----------------------------------
        {
          path: "mask/iec/:iec",
          element: <RouteMaskIEC />,
          HydrateFallback: LoadingPage,
          loader: routeMaskIECLoader,
        },
        {
          path: "mask/vr/:vr",
          element: <RouteMaskVR />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "mask/vr/:vr/:iec",
          element: <RouteMaskVR />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "mask/vr/:vr/:iec/:maskingStatus",
          element: <RouteMaskVR />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "mask/vr/:vr/:iec/:maskingStatus/:dicomType",
          element: <RouteMaskVR />,
          HydrateFallback: LoadingPage,
        },
        // Mask Review Routes
        // ----------------------------------
        {
          path: "mask/review/iec/:iec",
          element: <RouteMaskReviewIEC />,
          HydrateFallback: LoadingPage,
          loader: routeMaskReviewIECLoader,
        },
        {
          path: "mask/review/vr/:vr",
          element: <RouteMaskReviewVR />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "mask/review/vr/:vr/:iec",
          element: <RouteMaskReviewVR />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "mask/review/vr/:vr/:iec/:maskingStatus",
          element: <RouteMaskReviewVR />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "mask/review/vr/:vr/:iec/:maskingStatus/:dicomType",
          element: <RouteMaskReviewVR />,
          HydrateFallback: LoadingPage,
        },
        // Nifti Review Routes
        // ----------------------------------
        {
          path: "review/nifti/file/:file",
          element: <RouteNiftiReviewFile />,
          HydrateFallback: LoadingPage,
          loader: routeNiftiReviewFileLoader,
        },
        {
          path: "review/nifti/vr/:vr",
          element: <RouteNiftiReviewVR />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "review/nifti/vr/:vr/:file",
          element: <RouteNiftiReviewVR />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "review/nifti/vr/:vr/:file/:reviewStatus",
          element: <RouteNiftiReviewVR />,
          HydrateFallback: LoadingPage,
        },
        // Dicom Review Routes
        // ----------------------------------
        {
          path: "review/dicom/iec/:iec",
          element: <RouteDicomReviewIEC />,
          HydrateFallback: LoadingPage,
          loader: routeDicomReviewIECLoader,
        },
        {
          path: "review/dicom/vr/:vr",
          element: <RouteDicomReviewVR />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "review/dicom/vr/:vr/:iec",
          element: <RouteDicomReviewVR />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "review/dicom/vr/:vr/:iec/:reviewStatus/:dicomType",
          element: <RouteDicomReviewVR />,
          HydrateFallback: LoadingPage,
        },
        // Other Routes
        // ----------------------------------
        {
          path: "dump/:file_id",
          element: <RouteDump />,
          HydrateFallback: LoadingPage,
          loader: routeDumpLoader,
        },
        {
          path: "test/:vr/:file_id",
          element: <RouteTests />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "test/:vr",
          element: <RouteTests />,
          HydrateFallback: LoadingPage,
        },
        {
          path: "dev/messages",
          element: <RouteMessagesPlayground />,
          HydrateFallback: LoadingPage,
        },
        {
          // Any other address: "Page not found", under the header like
          // every other page.
          path: "*",
          element: <NotFoundState />,
        },
      ],
    },
  ],
  {
    basename: "/mira",
  },
);

// Resolve saved preferences before the interface first paints.
initializeAppearance();
const root = ReactDOM.createRoot(document.getElementById("root"));

// Catch errors that escape component-level handling (e.g. async failures deep
// in Cornerstone) and surface them as toasts instead of raw runtime errors.
installGlobalErrorHandlers();

// Ask before a reload or closed tab throws away mask drafts that weren't accepted.
installUnsavedWorkWarning();

// A click on a side panel's up/down arrow jumps its list to the top/bottom.
installPanelScrollArrows();

if (
  typeof navigator !== "undefined" &&
  navigator.userAgent.includes("Windows")
) {
  document.documentElement.classList.add("windows");
}

root.render(
  <Provider store={store}>
    <EnableCornerstone>
      <LoadingOverlay>
        <RouterProvider router={router} />
      </LoadingOverlay>
    </EnableCornerstone>
  </Provider>,
);
