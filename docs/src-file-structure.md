# Mirabelle Source (src) Folder Structure

Complete file structure of the `/src` directory as of February 17, 2026.

## Root Level Files

```
src/
├── debug.js                  # Debug utilities
├── error-page.css           # Error page styling
├── error-page.jsx           # Error page component
├── index.css                # Global styles
├── index.html               # Main HTML template
├── index.js                 # Application entry point
├── masking.js               # Masking functionality
├── masking.test.js          # Masking tests
├── store.js                 # Redux store configuration
├── utilities.js             # Utility functions
└── visualreview.js          # Visual review functionality
```

## assets/

Logo and icon assets:

```
assets/
├── mirabelle-logo-dark.svg
├── mirabelle-logo-light.png
├── mirabelle-logo-light.svg
├── mirabelle-logo.png
├── mirabelle-logo.svg
├── quince-small-logo.svg
└── resize-button.svg
```

## components/

Reusable React components with associated styles:

```
components/
├── AppLayout.css
├── AppLayout.jsx                    # Main application layout
├── CacheStatus.jsx                  # Header image-cache usage indicator
├── Context.js                       # React context definitions
├── Counter.css
├── Counter.jsx                      # Counter component
├── DicomDump.css
├── DicomDump.jsx                    # DICOM data dump display
├── EnableCornerstone.css
├── EnableCornerstone.jsx            # Cornerstone.js initialization
├── ErrorBoundary.css
├── ErrorBoundary.jsx                # Error boundary wrapper
├── ErrorPanel.css
├── ErrorPanel.jsx                   # Error display panel
├── FilterPanel.css
├── FilterPanel.jsx                  # Filtering controls
├── Header.css
├── Header.jsx                       # Application header
├── LabelingPanel.css
├── LabelingPanel.jsx                # Image labeling interface
├── LoadingOverlay.css
├── LoadingOverlay.jsx               # Full-screen loading overlay
├── LoadingSpinner.css
├── LoadingSpinner.jsx               # Loading spinner component
├── MaterialButtonSet.css
├── MaterialButtonSet.jsx            # Material design button group
├── MaterialIcon.css
├── MaterialIcon.jsx                 # Material design icons
├── MaybeVolumeViewport3d.jsx        # Conditional 3D viewport
├── NavigationPanel.css
├── NavigationPanel.jsx              # Navigation controls
├── OperationsPanel.css
├── OperationsPanel.jsx              # Operations control panel
├── RouteLayout.css
├── RouteLayout.jsx                  # Route layout wrapper
├── RouteTests.css
├── RouteTests.jsx                   # Testing routes
├── Slider.css
├── Slider.jsx                       # Slider control component
├── StackViewport.css
├── StackViewport.jsx                # 2D stack viewport
├── TestError.jsx                    # Error testing component
├── ViewerResizer.css
├── ViewerResizer.jsx                # Viewport resizing controls
├── ViewportLabel.css
├── ViewportLabel.jsx                # Corner badge naming a viewport's view
├── VolumeViewport.css
├── VolumeViewport.jsx               # Volume rendering viewport
├── VolumeViewport3d.css
└── VolumeViewport3d.jsx             # 3D volume viewport
```

## config/

Configuration files:

```
config/
└── config.js                        # Current configuration
```

## features/

Feature modules organized by functionality:

```
features/
├── counterSlice.js                  # Redux counter state slice
├── maskingSlice.js                  # Redux masking state slice
├── optionSlice.js                   # Redux options state slice
├── presentationSlice.js             # Redux presentation state slice
│
├── details/
│   ├── DetailsPanel.css
│   ├── DetailsPanel.jsx             # Image details panel
│   └── index.js                     # Module exports
│
├── dicom-review/
│   ├── DicomReviewIEC.css
│   ├── DicomReviewIEC.jsx           # DICOM review (IEC view)
│   ├── DicomReviewVR.css
│   └── DicomReviewVR.jsx            # DICOM review (Volume Rendering)
│
├── mask/
│   ├── MaskIEC.css
│   ├── MaskIEC.jsx                  # Masking (IEC view)
│   ├── MaskVR.css
│   └── MaskVR.jsx                   # Masking (Volume Rendering)
│
├── mask-review/
│   ├── MaskReviewIEC.css
│   ├── MaskReviewIEC.jsx            # Mask review (IEC view)
│   ├── MaskReviewVR.css
│   └── MaskReviewVR.jsx             # Mask review (Volume Rendering)
│
├── nifti-review/
│   ├── NiftiReviewFile.css
│   ├── NiftiReviewFile.jsx          # NIfTI file review
│   ├── NiftiReviewVR.css
│   ├── NiftiReviewVR.jsx            # NIfTI review (Volume Rendering)
│   ├── niftiFileRead.js             # How each NIfTI file's download ended
│   ├── niftiLoadingWindow.js        # Windows a volume as its slices arrive
│   ├── niftiReviewOrder.js          # Review order kept across page refreshes
│   ├── niftiTruncation.js           # NIfTI files that only partly decoded
│   └── niftiViewWindow.js           # The window a NIfTI shows in each view mode
│
├── phi/                             # The PHI check; see docs/phi-check.md
│   ├── PhiActionHint.jsx            # Open flags, beside the review buttons
│   ├── PhiCrop.jsx                  # The flagged part of a slice
│   ├── PhiPaneNote.jsx              # "A face could be visible", over the 3D pane
│   ├── PhiPanel.css
│   ├── PhiPanel.jsx                 # The list of flags to check
│   ├── PhiStatusChip.css
│   ├── PhiStatusChip.jsx            # The exam's state, in the header
│   ├── PhiValue.jsx                 # A value with its suspicious parts marked
│   ├── burnedInText.js              # Finds text-like regions in an image's pixels
│   ├── burnedInText.worker.js       # Runs that off the main thread
│   ├── dicomHeaderRules.js          # What to flag in a DICOM header
│   ├── dumpMarks.js                 # Marks PHI in the DICOM dump's text
│   ├── headZone.js                  # Where a face could be in a volume
│   ├── index.js                     # Module exports
│   ├── nameFieldRules.js            # What to flag in details rows and NIfTI headers
│   ├── phiDecisions.js              # Saves the curator's decisions in this browser
│   ├── phiMarks.css                 # What's drawn over images, and small shared bits
│   ├── phi3dMarks.js                # Boxes on the 3D pane; checks what's on screen
│   ├── phiMarkGeometry.js           # What the 2D and 3D marks share
│   ├── phiScanner.js                # Scans an exam's slices as they arrive
│   ├── phiStatus.js                 # The one-line state, for the chip and the panel
│   ├── phiStore.js                  # What's been found on the exam on screen
│   ├── phiViewportMarks.js          # Brackets on panes, ticks on the scrollbar
│   ├── textPatterns.js              # Patterns for dates, names, numbers and so on
│   ├── textRegions.js               # Merges slices' text boxes into regions
│   ├── usePhiCheck.js               # A route's connection to the check
│   └── volumeProjections.js         # Flattens a volume into views from three sides
│
├── seg/
│   ├── SegPanel.css
│   ├── SegPanel.jsx                 # Segmentation panel
│   └── index.js                     # Module exports
│
├── stack-view/
│   ├── SliceBrowser.css
│   ├── SliceBrowser.jsx             # Cine controls and slice thumbnails beside the stack
│   ├── StackView.css
│   ├── StackView.jsx                # Stack viewing functionality
│   └── index.js                     # Module exports
│
├── tools/
│   ├── ToolsPanel.css
│   ├── ToolsPanel.jsx               # Tools panel UI
│   ├── index.js                     # Module exports
│   ├── toolsConfig.js               # Tools configuration
│   └── toolsManager.js              # Tools management logic
│
└── volume-view/
    ├── VolumeView.css
    ├── VolumeView.jsx               # Volume viewing functionality
    └── index.js                     # Module exports
```

## hooks/

Custom React hooks:

```
hooks/
├── useConfigState.js                # Configuration state hook
├── useDecimateInUrl.js              # Mirrors the decimate option to ?decimate=N
├── useErrorsPerImage.js             # Keeps error toasts with their image
└── useRendererResize.js             # Renderer resize handling hook
```

## lib/

Library utilities and helpers:

```
lib/
├── cacheSizing.js                    # Sizes the image cache from device memory
├── createImageIdsAndCacheMetaData.js  # Image ID creation and caching
├── dicomFileStreams.js               # Streams stack files, bytes readable as they arrive
├── examDownloads.js                  # Queues, pauses and resumes exam downloads
├── loadingProgress.js                # The loading indicator's percentage
├── renderImageToCanvas.js            # Draws a thumbnail, safe for unscaled PT images
├── stackFramePreview.js              # Draws a stack frame while its file arrives
└── volumePresets.js                  # Extra 3D presets and the threshold slider's curve
```

## routes/

Route-level components for different views:

```
routes/
├── home.css
├── home.jsx                         # Home page route
│
├── dicom/
│   ├── RouteDicomReviewIEC.css
│   ├── RouteDicomReviewIEC.jsx      # DICOM IEC review route
│   ├── RouteDicomReviewVR.css
│   ├── RouteDicomReviewVR.jsx       # DICOM VR review route
│   └── RouteDump.jsx                # DICOM dump route
│
├── mask/
│   ├── RouteMaskIEC.css
│   ├── RouteMaskIEC.jsx             # Masking IEC route
│   ├── RouteMaskVR.css
│   └── RouteMaskVR.jsx              # Masking VR route
│
├── mask-review/
│   ├── RouteMaskReviewIEC.css
│   ├── RouteMaskReviewIEC.jsx       # Mask review IEC route
│   ├── RouteMaskReviewVR.css
│   └── RouteMaskReviewVR.jsx        # Mask review VR route
│
└── nifti/
    ├── RouteNiftiReviewFile.css
    ├── RouteNiftiReviewFile.jsx     # NIfTI file review route
    ├── RouteNiftiReviewVR.css
    └── RouteNiftiReviewVR.jsx       # NIfTI VR review route
```

## test/

Test configuration and utilities:

```
test/
└── setup.js                         # Test setup and configuration
```

---

## Summary

The src folder contains:
- **12 root-level files**: Core application files including entry points, utilities, and tests
- **7 asset files**: Logo and icon resources
- **52 component files** (26 pairs of .jsx + .css): Reusable UI components
- **1 config file**: Application configuration (`config.js`)
- **4 Redux slice files**: State management for counter, masking, options, and presentation
- **7 feature modules**: Organized by functionality (details, dicom-review, mask, mask-review, nifti-review, seg, stack-view, tools, volume-view)
- **2 custom hooks**: React hooks for configuration and resizing
- **1 library utility**: Image handling utilities
- **4 route modules**: Different viewing modes (home, dicom, mask, mask-review, nifti)
- **1 test setup file**: Testing configuration

### Abbreviations Used
- **IEC**: International Electrotechnical Commission (standard viewing orientation)
- **VR**: Volume Rendering
- **DICOM**: Digital Imaging and Communications in Medicine
- **NIfTI**: Neuroimaging Informatics Technology Initiative

### Total File Count
Approximately **146 files** in the src directory (excluding .DS_Store files).
