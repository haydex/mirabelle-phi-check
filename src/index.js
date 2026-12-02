/**
 * This is the true entrypoint of the program.
 */
console.warn("Current commit:", __COMMIT_HASH__);

import React from "react";
import ReactDOM from "react-dom/client";

import store from "./store";
import { Provider } from "react-redux";

import installGlobalErrorHandlers from "@/lib/installGlobalErrorHandlers";
import installUnsavedWorkWarning from "@/features/mask/unsavedMaskWork";
import { initializeAppearance } from "@/lib/appearance";
import { messages } from "@/lib/messages";

import CornerstoneGate from "@/components/CornerstoneGate";
import EnableCornerstone from "@/components/EnableCornerstone";
import LoadingOverlay from "@/components/LoadingOverlay";

import { createBrowserRouter, RouterProvider } from "react-router-dom";

import AppLayout from "@/components/AppLayout";
import { NotFoundState } from "@/components/ErrorState";

import ErrorPage from "./error-page";
import "./index.css";
import "./motion.css";
import "./simpleLayout.css";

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

// A page that still runs on Cornerstone. With the Native renderer chosen,
// Cornerstone isn't started with the app: it is loaded when such a page
// opens, and the version card says what for (components/CornerstoneGate).
// The exam pages (review, mask, mask review, NIfTI) aren't among them: they
// ask for it themselves, and only for an exam the Native renderer can't show.
const neededFor = messages.engine.neededFor;
const onCornerstone = (page, reason) => (
  <CornerstoneGate reason={reason}>{page}</CornerstoneGate>
);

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
          element: onCornerstone(<RouteExplorer />, neededFor.explorer),
          HydrateFallback: LoadingPage,
        },
        {
          path: "explore/dicom/:vr",
          element: onCornerstone(
            <RouteExplorerReview format="dicom" />,
            neededFor.explorer,
          ),
          HydrateFallback: LoadingPage,
        },
        {
          path: "explore/dicom/:vr/:workflow",
          element: onCornerstone(
            <RouteExplorerReview format="dicom" />,
            neededFor.explorer,
          ),
          HydrateFallback: LoadingPage,
        },
        {
          path: "explore/nifti/:vr",
          element: onCornerstone(
            <RouteExplorerReview format="nifti" />,
            neededFor.explorer,
          ),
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
          element: onCornerstone(<RouteTests />, neededFor.tests),
          HydrateFallback: LoadingPage,
        },
        {
          path: "test/:vr",
          element: onCornerstone(<RouteTests />, neededFor.tests),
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
