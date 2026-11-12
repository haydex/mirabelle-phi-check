import React, { useState, useEffect } from "react";

import {
  RenderingEngine,
  Enums,
  volumeLoader,
  cornerstoneStreamingImageVolumeLoader,
} from "@cornerstonejs/core";
import * as cornerstone from "@cornerstonejs/core";
import { init as csRenderInit, imageLoader } from "@cornerstonejs/core";
import { init as csToolsInit } from "@cornerstonejs/tools";
import * as cornerstoneTools from "@cornerstonejs/tools";
import { init as dicomImageLoaderInit } from "@cornerstonejs/dicom-image-loader";
import * as cornerstoneDicomImageLoader from "@cornerstonejs/dicom-image-loader";
import { cornerstoneNiftiImageLoader } from "@cornerstonejs/nifti-volume-loader";
import * as polySeg from "@cornerstonejs/polymorphic-segmentation";

import { ViewerFailedState } from "@/components/ErrorState";
import configureCacheSize from "@/lib/cacheSizing";
import { describeError } from "@/lib/describeError";
import { openDicomRequest, uncapImageLoadPool } from "@/lib/examDownloads";
import { installFileTrimming } from "@/lib/fileTrimming";
import { applySavingOptions } from "@/lib/savingOptions";
import { watchViewportBackgrounds } from "@/lib/viewportBackground";

import "./EnableCornerstone.css";

volumeLoader.registerUnknownVolumeLoader(cornerstoneStreamingImageVolumeLoader);

function EnableCornerstone({ children }) {
  const [isInitialized, setIsInitialized] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const initialize = async () => {
      // new 2.0 init routines
      await csRenderInit();
      await csToolsInit({
        addons: {
          polySeg,
        },
      });
      dicomImageLoaderInit({
        maxWebWorkers: 5,
        startWebWorkersOnDemand: true,
        // Sends DICOM file requests from a queue, so an exam the curator
        // leaves mid-load can pause its download (lib/examDownloads).
        open: openDicomRequest,
      });
      // Paused exams' waiting frames must not use up Cornerstone's pool of
      // image loads, or the exam on screen can't start (lib/examDownloads).
      uncapImageLoadPool();

      // Size the image cache from the machine's memory (more cached exams on
      // machines that can afford it) — must run before any volume loads.
      configureCacheSize();
      // The Memory panel's switches: files kept as headers once decoded (this
      // replaces the DICOM loader registered above), resting animations.
      installFileTrimming();
      applySavingOptions();

      imageLoader.registerImageLoader("nifti", cornerstoneNiftiImageLoader);

      window.cornerstoneTools = cornerstoneTools;
      window.cornerstone = cornerstone;
      window.polyseg = polySeg;
      window.cornerstoneDicomImageLoader = cornerstoneDicomImageLoader;

      new cornerstone.RenderingEngine("re1");
      // Viewports repaint around their images when the theme or the
      // "Viewport background" option changes.
      watchViewportBackgrounds();

      setIsInitialized(true);
    };

    // Nothing else is on screen yet, not even the toasts, so a failure here
    // has to replace the page or it would read "Loading..." forever.
    initialize().catch((error) => {
      console.error("[EnableCornerstone]", describeError(error));
      setFailed(true);
    });
  }, []); // passing no value causes this to run ONLY ONCE during mount

  if (failed) {
    return <ViewerFailedState />;
  }

  // short-circuit if Cornerstone hasn't loaded yet
  if (!isInitialized) {
    return <div>Loading...</div>;
  }

  return <>{children}</>;
}

export default EnableCornerstone;
