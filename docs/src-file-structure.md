# Mirabelle Source (src) Folder Structure

Complete file structure of the `/src` directory as of February 17, 2026.

Shared layout breakpoints and the device QA matrix are documented in
[responsive layouts](responsive-layout.md).

The local curator guide and its PHI boundary are documented in
[curator assistant](curator-assistant.md).

Saved interface themes, custom colors, calm presets, and the interactive homepage
figure are documented in [appearance](appearance.md).

The Explorer's pages, where curators start from the images, are documented in
[explorer](explorer.md).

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

Logo, icon, and illustration assets:

```
assets/
├── home-human-phi.png               # Scanned-body illustration with the face removed
├── home-human-phi.prompt.txt        # Generation method and original artwork prompt
├── home-skeleton.glb               # Blender-prepared anatomical skeleton and body surface
├── home-skeleton-poster.png        # Transparent Cycles poster for loading and WebGL fallback
├── home-skeleton.LICENSE.md        # Model sources, modifications, and CC BY-SA attribution
├── home-skeleton.CC-BY-SA-4.0.txt   # Full license for the anatomy assets and derived renders
├── home-scan-front.webp             # The home model from the front as an X-ray, with a plain head, for the tile pictures
├── home-scan-slice.webp             # A slice through its chest as a CT
├── home-scan-volume.webp            # Its chest as a volume block; all three made with Blender
│                                    #   by tools/home-workflow-art at the repository root (CC BY-SA, as the model)
├── mirabelle-assistant.png          # Retained generated fruit illustration (unused)
├── mirabelle-assistant.prompt.txt   # Reproduction prompt for the retained illustration
├── mirabelle-logo-dark.svg
├── mirabelle-logo-light.png
├── mirabelle-logo-light.svg
├── mirabelle-logo.png
├── mirabelle-logo.svg
├── mirabelle-mark.svg                # Three-plum mark in three golds with a brown stem
├── mirabelle-plum.glb               # The curator assistant's 3D plum: Blender model with 4096 px textures
├── mirabelle-plum-poster.png        # Its still picture, saved from the app's own render, for loading and WebGL fallback
├── mirabelle-wordmark.svg            # Original bold lettering in teal, blue, and violet
├── quince-small-logo.svg
├── uams-logo-light.svg               # Official white-lettering UAMS logo for dark themes
├── uams-logo.svg                     # Original vector logo from UAMS Creative Services
└── resize-button.svg
```

## components/

Reusable React components with associated styles:

```
components/
├── AppLayout.css
├── AppLayout.jsx                    # Main application layout
├── AppVersion.jsx                   # The version line under Tools, and which engine shows the exam (counted on the page)
├── AppearanceControl.css
├── AppearanceControl.jsx            # Saved presets, custom colors, fonts, corners, and motion
├── AppearanceControl.test.jsx       # Appearance controls and focus behavior
├── AppearanceCustomization.jsx      # Color picker, hex entry, contrast guidance, and style editor
├── CachePanel.css
├── CachePanel.jsx                   # Memory, Graphics or Network panel under its header button; three tabs in Settings
├── ButtonMeasure.jsx                # One ring with its number in a title bar button (Memory, Server status)
├── CachePeek.jsx                    # Card under a header Memory, Graphics or Network button on hover: that measure
├── CacheSpeed.jsx                   # Memory panel's Graphics tab: frame time, 3D textures, 3D pictures (Native renderer)
├── CacheStatus.jsx                  # Header Memory, Graphics and Network buttons, each with its card and panel
├── Context.js                       # React context definitions
├── Counter.css
├── Counter.jsx                      # Counter component
├── DicomDump.css
├── DicomDump.jsx                    # DICOM data dump display
├── EnableCornerstone.css
├── EnableCornerstone.jsx            # Starts Cornerstone with the app, when it is the chosen engine
├── ErrorBoundary.css
├── ErrorBoundary.jsx                # Error boundary wrapper
├── ErrorPanel.css
├── ErrorPanel.jsx                   # Error display panel
├── ExplorerFilterMenu.jsx           # The IEC Explorer's Filters button and the popover menu it opens
├── ExplorerOrderMenu.jsx            # The IEC Explorer's order button and its menu of orders
├── explorerOrder.js                 # The orders the IEC Explorer's grid can show (review, opened, reviewed, size)
├── FilterPanel.css
├── FilterPanel.jsx                  # Filtering controls
├── Header.css
├── Header.jsx                       # Consistent workflow header with authored, non-exam labels
├── Header.test.jsx                  # Navigation, stable controls, and sensitive-text exclusion
├── IecExplorer.css
├── IecExplorer.jsx                  # Thumbnail grid of the review's exams: in the Navigation card, or the Explorer's whole page
├── IecExplorerContext.js            # What each VR route shows in the IEC Explorer
├── ModalityChip.css
├── ModalityChip.jsx                 # A modality in its colour, and each kind of scan's colour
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
├── MirabelleLogo.css
├── MirabelleLogo.jsx                # Three-plum mark and Lexend "mirabelle" wordmark
├── MaybeVolumeViewport3d.jsx        # Conditional 3D viewport
├── NavigationPanel.css
├── NavigationPanel.jsx              # Navigation controls
├── OperationsPanel.css
├── OperationsPanel.jsx              # Operations control panel
├── PanelDock.css
├── PanelDock.jsx                    # Curators move side panels between columns and resize them
├── RouteLayout.css
├── RouteLayout.jsx                  # Route layout wrapper; places the side panels by the saved layout
├── RouteLayout.test.jsx             # Compact drawers, focus and screen-size transitions
├── RouteTests.css
├── RouteTests.jsx                   # Testing routes
├── SidePanelToggles.css
├── SidePanelToggles.jsx             # Title-bar buttons that hide the sides of the page
├── Slider.css
├── Slider.jsx                       # Slider control component
├── StackViewport.css
├── StackViewport.jsx                # 2D stack viewport
├── TestError.jsx                    # Error testing component
├── ViewportLabel.css
├── ViewportLabel.jsx                # Corner badge naming a viewport's view
├── VolumeViewport.css
├── VolumeViewport.jsx               # Volume rendering viewport
├── VolumeViewport3d.css
├── VolumeViewport3d.jsx             # 3D volume viewport
└── useGridKeys.js                   # The IEC Explorer's keyboard when it is the Explorer's page
```

## config/

Configuration files:

```
config/
└── config.js                        # Current configuration
```

## cornerstone/

The only place that imports Cornerstone's packages. webpack keeps it, and
them, in a file of their own, which the browser fetches when something asks
for Cornerstone through `engine/cornerstoneLink.js`: at start-up with
Cornerstone chosen (Settings > Viewing > Viewer), or, with the Native
renderer chosen, when a curator opens with Cornerstone an exam its own
loader can't read. No page needs Cornerstone to open. Every other file
reaches Cornerstone through that link, never by importing a package.

```
cornerstone/
└── startCornerstone.js              # Cornerstone's packages and its start-up (loaders, tools, cache size)
```

## engine/

Mirabelle's own imaging engine (the "Native renderer" in the app): it loads
DICOM volumes, stacks, SEGs and NIfTI files, draws them, and keeps the Mask
page's selection, with no Cornerstone. Nothing in here imports Cornerstone.
`index.js` is the front the
app asks, answered by this engine first and by Cornerstone after it, so code
moves over by changing where it imports from. What it reads and what it
refuses is set out in the loader (`dicom/volumeLoader.js`).

```
engine/
├── index.js                         # The front: cache, metaData, dataSets, eventTarget, Enums, pane lookups
├── cornerstoneLink.js               # The one door to Cornerstone: stand-ins, and needCornerstone() to fetch it
├── enums.js                         # Cornerstone's enums as plain values, usable when it isn't loaded
├── events.js                        # The engine's announcements, under Cornerstone's names
├── madeImages.js                    # Images the app makes out of others (the Tomo view's slabs)
├── metadataStore.js                 # Facts the app sets for an image itself (a NIfTI volume's window)
├── nativeStore.js                   # What it holds: decoded images, files' headers, volumes
├── panes.js                         # Its panes on the page, for code that works on every pane
├── window.js                        # A window as width and centre, or as lowest and highest value
├── camera/
│   ├── orthoCamera.js               # The parallel camera, described as Cornerstone describes its own
│   └── planeView.js                 # A flat pane's view: the camera's fit, zoom and pan, shared by the 2D panes
├── controls/
│   ├── dragControls.js              # Pointer handling shared by the panes: drags, pinch, wheel, pan and zoom
│   └── toolCursors.js               # The cursor a 2D pane shows for each left-drag tool, as Cornerstone's tools show theirs
├── dicom/
│   ├── colour.js                    # A colour frame as red, green and blue: RGB, YBR, colour tables
│   ├── dicomFile.js                 # Reads a DICOM file: header, and each frame's pixels, stored plainly, RLE, deflated, compressed or as video
│   ├── dicomMetadata.js             # Header facts by Cornerstone's module names
│   ├── frameDataSet.js              # A file's header as one of its frames sees it (a file of many frames keeps some facts for each)
│   ├── frameDecoder.js              # Hands compressed frames to a few workers that decode them
│   ├── frameDecoder.worker.js       # Decodes JPEG, JPEG-LS, JPEG 2000, HTJ2K and JPEG XL frames (dcmjs-codecs)
│   ├── imageId.js                   # Takes "wadouri:<url>?frame=N" apart
│   ├── imageLoader.js               # Reads one image for a look at it (a thumbnail), without keeping it
│   ├── nativeImage.js               # One decoded image, shaped as Cornerstone shapes its own
│   ├── videoFrames.js               # A video file's frames: which decoder reads each kind (the browser's, or FFmpeg's for MPEG-2), and each picture out of engine/video
│   └── volumeLoader.js              # Downloads and builds a volume; refuses what it can't read
├── gl/
│   └── glHelpers.js                 # Shader programs, uniforms and textures
├── image/
│   └── paintImage.js                # Paints one image into a plain canvas, fitted to it
├── labels/
│   ├── labelLayers.js               # What a SEG marks in a volume: label layers and how each is drawn
│   ├── segReader.js                 # Reads a DICOM SEG file into label layers (the usual kind here, the rest through dcmjs)
│   ├── segmentColours.js            # The stock colours segments are drawn in, as Cornerstone has them
│   ├── surfaceBuilder.js            # Hands blocks of voxels to the surface worker, so shapes don't hold the page up
│   ├── surfaceNets.js               # A segment's 3D shape: the surface of its block of voxels
│   └── surfaceNets.worker.js        # Works out surfaces off the page's thread
├── math/
│   └── vec3.js                      # Three-number vectors
├── nifti/
│   ├── niftiGeometry.js             # Where a file's voxels lie, and the images Cornerstone would cut it into
│   ├── niftiHeader.js               # Reads a NIfTI-1 or NIfTI-2 header, in either byte order
│   ├── niftiStream.js               # Downloads a file as it arrives, unzipping it; pause and resume
│   ├── niftiValues.js               # A file's values as the kind of array Cornerstone keeps them in
│   └── niftiVolumeLoader.js         # Builds the volume while the file arrives; damaged and oversized files
├── selection/
│   ├── rectangleStroke.js           # The voxels a drawn rectangle takes in, by Cornerstone's rule
│   ├── selectionEvents.js           # What is announced about a mask selection, in either engine
│   └── selectionStore.js            # The Mask page's selection: one box of voxels, no labelmap
├── slice/
│   ├── selectionDrag.js             # Drawing a mask rectangle on a 2D pane
│   ├── sliceControls.js             # A 2D pane's drags: window, crosshairs, selection, pan, zoom, scroll
│   ├── sliceCut.js                  # A plane's picture out of the slices, and MIP / MinIP
│   ├── sliceGroup.js                # Keeps the three planes in step: one window, the crosshairs
│   ├── slicePane.js                 # The 2D pane object, answering as a Cornerstone viewport does
│   └── sliceRenderer.js             # WebGL 2: exact values, greys worked out in the shader
├── stack/
│   ├── stackLoader.js               # Downloads a stack exam's images: greys or colour, files of one frame or many, video (refused past the memory it is given)
│   └── stackPane.js                 # The stack pane object, answering as a Cornerstone stack viewport does
├── video/
│   ├── elementaryStream.js          # A bare H.264 or HEVC stream cut into its pictures, with the order they are shown in and where decoding can start
│   ├── h264Colours.js               # Whether an H.264 stream names its own colours (read from its parameter set)
│   ├── h264Order.js                 # The order H.264 pictures are shown in, read from the pictures themselves; which two fields make one frame
│   ├── hevcOrder.js                 # The order HEVC pictures are shown in, read from the pictures themselves; which are never shown
│   ├── mp4Fields.js                 # Joins a frame's two fields where an MP4 holds them as two samples
│   ├── mp4Track.js                  # An MP4's video track: its pictures, their order and the decoder's set-up
│   ├── mpeg2.worker.js              # Decodes MPEG-2 pictures off the page's thread, with FFmpeg's decoder (vendor/libav, outside src)
│   ├── mpeg2Pictures.js             # The order MPEG-2 pictures are shown in, and where decoding can start for each
│   ├── mpeg2Reader.js               # Asks the MPEG-2 worker for pictures; starts it when needed, lets it go when idle
│   ├── pictureOrder.js              # Places in the order shown from each picture's count; the error for a stream whose order can't be read
│   ├── setBits.js                   # Reads a parameter set bit by bit
│   ├── transportStream.js           # Takes an H.264 or HEVC video out of a transport stream's packets
│   ├── videoReader.js               # Decodes pictures as they are asked for, with the browser's own decoder (WebCodecs)
│   ├── videoStream.js               # Tells how a video is wrapped (MP4, transport stream or bare stream) and lists its pictures
│   └── yuvToRgb.js                  # A decoded picture's light and colour planes as red, green and blue
├── volume/
│   ├── imageScaling.js              # An image's pixels in the volume's units
│   ├── nativeVolume.js              # A volume, shaped as Cornerstone shapes its own
│   ├── volumeGeometry.js            # Where a series' slices lie, by Cornerstone's rule
│   └── volumeGrid.js                # Where the voxels sit in the patient, and what a camera fits
└── volume3d/
    ├── builtInPresets.js            # The 3D presets Cornerstone ships, as data
    ├── frameTimes.js                # The frames the 3D pane times as it draws, one now and then
    ├── halfFloats.js                # A slice's whole numbers as the half floats the volume texture holds
    ├── movingSize.js                # How many pixels a moving 3D view is drawn with, by how the screen's frames come
    ├── paneControls.js              # The 3D pane's drags: turn, pan, zoom
    ├── paneRenderers.js             # The renderer handed from each 3D pane to the next, with the textures kept for exams in memory
    ├── paneSpeed.js                 # A frame's time, how long the last 3D pictures took, the graphics card (Memory panel's Graphics tab)
    ├── rayMarchShader.js            # The shaders: one ray per pixel through the volume, and the shapes'
    ├── shapePass.js                 # Shapes drawn before the volume: mask box edges, a SEG's segments
    ├── transferTables.js            # A preset as colour and opacity tables, sampled as vtk.js does
    ├── volumeBricks.js              # Which small blocks of the volume show nothing, for rays to skip
    ├── volumeFeed.js                # Hands a loaded volume to the 3D pane, slice by slice
    ├── volumePane.js                # The 3D pane object: volume, look, camera, refining a still view
    └── volumeRenderer.js            # WebGL 2: textures and drawing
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
├── auto-mask/                       # Mask boxes from the PHI check's flags; see docs/auto-mask.md
│   ├── AutoMaskToggle.jsx           # The switch on the review bar
│   ├── MaskBoxSummary.jsx           # Its part of the PHI Check panel
│   ├── autoMask.css
│   ├── autoMaskBoxes.js             # From flags to boxes
│   ├── autoMaskStore.js             # Added and reshaped boxes, undo and redo
│   ├── maskBoxControls.js           # The × and the dragging on a box
│   └── useAutoMask.js               # The Mask page's connection to it
│
├── curator-assistant/               # Local help and click guidance; see docs/curator-assistant.md
│   ├── AssistantLauncher.css
│   ├── AssistantLauncher.jsx        # Floating 3D plum: movement, turn, resize, reset and hide controls
│   ├── AssistantLauncher.test.jsx   # Dragging, keyboard moves, size limits, reset, and viewport bounds
│   ├── CuratorAssistant.css
│   ├── CuratorAssistant.jsx         # Anchored resizable messages, question gateway, and control outlines
│   ├── CuratorAssistant.test.jsx    # Help UX, keyboard behavior, and input privacy
│   ├── LauncherGlyph.jsx            # Line icons of the plum's small controls
│   ├── MirabellePlum.css
│   ├── MirabellePlum.jsx            # The plum in the button: still picture, then the 3D scene
│   ├── assistant.worker.js          # Local worker receiving approved topic IDs only
│   ├── assistantClient.js           # Worker lifecycle and authored-help fallback
│   ├── assistantClient.test.js      # Worker messages, failure handling, and cleanup
│   ├── assistantKnowledge.js        # Static help topics and local topic matching
│   ├── assistantKnowledge.test.js   # Matching, fallback, and immutable help contract
│   ├── assistantNavigation.js       # Approved UI targets and panel/home navigation
│   ├── assistantNavigation.test.js  # Bounded navigation without reading exam content
│   ├── assistantProtocol.js         # Fixed topic-ID request and response contract
│   ├── assistantProtocol.test.js    # Rejects arbitrary input and extra context
│   ├── assistantWindow.js           # Local message-box placement and bounded resizing
│   ├── assistantWindow.test.js      # Corner/phone placement and viewport limits
│   └── plumScene.js                 # three.js scene of the plum: lighting, gold grade, turning, drawing on demand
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
├── explorer/                        # Start from the images: a library of reviews, then one review as a workspace
│   ├── ExamFacts.jsx                # What is known of the chosen exam, under its preview, and its Open button
│   ├── Explorer.css                 # Both pages, their panels and cards, and the IEC Explorer's page layout
│   ├── ExplorerCloseButton.css
│   ├── ExplorerCloseButton.jsx      # The viewer's way back, in the header, on exams opened from the Explorer
│   ├── ExplorerLibrary.jsx          # The front page: search, list and format in one row, number lookup, cards
│   ├── ExplorerReview.jsx           # One review: a top row, the grid across the page, the chosen exam's preview
│   ├── DockedPreview.css
│   ├── DockedPreview.jsx            # The preview as a column of the page (the default)
│   ├── FloatingPreview.css
│   ├── FloatingPreview.jsx          # The preview as a window over the page: dragged by its bar, resized
│   ├── PreviewBar.css
│   ├── PreviewBar.jsx               # The bar over both: size and close
│   ├── PreviewFrame.jsx             # Picks one of the two: Settings > Viewing > Explorer preview
│   ├── ExamSteps.jsx                # Review | Mask at the foot of a home page IEC card (with ExamSteps.css)
│   ├── PlaceCard.jsx                # A review or exam as a card: up to four pictures and one line
│   ├── Segmented.jsx                # Choices drawn as one control (tabs, lists, 3D or slices)
│   ├── explorerPlaces.js            # What a place is, and its Explorer and viewer addresses
│   ├── explorerReturn.js            # Where the close button goes back to (this tab)
│   ├── index.js                     # Module exports
│   ├── preview/
│   │   ├── ExamPreview.css
│   │   ├── ExamPreview.jsx          # The chosen exam in 3D or as slices, with its controls and keys
│   │   ├── previewVolume.js         # A reduced copy of an exam: up to 72 slices, 144 voxels across
│   │   ├── cornerstonePreview.js    # The 3D drawn by Cornerstone: a 3D viewport, a volume made in memory
│   │   ├── nativePreview.js         # The 3D drawn by the Native renderer: a pane of engine/volume3d
│   │   ├── previewRenderer.js       # Picks the renderer Settings > Viewing > Viewer names
│   │   └── previewScene.js          # Shared by both: looks, starting view, turning, lines over the picture
│   ├── largestExams.js              # The biggest exam known in each review, and the search for more
│   ├── recentPlaces.js              # Reviews and exams opened in this browser
│   ├── requestTurns.js              # Lets the Explorer's requests through a few at a time
│   ├── reviewDirectory.js           # Open reviews, exam lists, counts, activity names, number lookup
│   └── reviewSummary.js             # Counts in words, and hooks for facts that arrive late
│
├── focus-mode/                      # Images fill the screen; controls float, auto-hide or fold into icons
│   ├── FocusEdgeHandles.jsx         # The auto-hide style's tabs on the screen edges
│   ├── FocusIcons.jsx               # The icons style's icons, on the side each panel is docked
│   ├── FocusModeToggle.jsx          # Header button, the three styles, full screen
│   ├── dockLens.js                  # Refraction at the floating bars' edges (Chromium)
│   ├── focusDock.css                # What a floating bar looks like: Dock style and hidden sides
│   ├── focusMode.css                # The overlay grid and each style's rules
│   ├── index.js                     # Module exports
│   ├── revealOnHover.js             # What the pointer or keyboard has open, per style
│   ├── sideDocks.css                # Places the hidden sides in the normal window
│   └── sideDocks.js                 # Which sides are floating bars, named in <html data-docks>
│
├── home-character/                  # Interactive faceless 3D homepage illustration
│   ├── HomeCharacter.css
│   ├── HomeCharacter.jsx            # Accessible controls, lazy scene, motion, and image fallback
│   ├── HomeCharacter.test.jsx       # Controls, fallback, preferences, and resource cleanup
│   ├── characterInteraction.js      # Bounded rotation, pinch zoom, and keyboard input
│   ├── characterInteraction.test.js # Gesture and keyboard behavior
│   ├── characterScene.js            # Three.js GLB scene, cyan lighting, bloom, and cleanup
│   └── characterScene.test.js       # Model loading, geometry preparation, and resource lifecycle
│
├── home-workflows/                  # The homepage's four workflow tiles, their example links, and the Explorer tile
│   ├── HomeWorkflows.css            # Tile grid, each picture's size and place, and the route buttons
│   ├── HomeWorkflows.jsx            # The section: heading, one picture tile per workflow, the Explorer tile
│   ├── WorkflowArt.jsx              # The tile pictures: scan views of the home model in panes, with lines and marks
│   ├── scanGeometry.js              # Generated: where the scan pictures sit in the model, and the lines round its block
│   └── workflows.js                 # Titles, example routes, assistant targets, and each tile's picture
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
├── native-3d/                       # The 3D pane drawn by Mirabelle's own renderer (engine/volume3d)
│   ├── NativeVolumeViewport3d.css
│   ├── NativeVolumeViewport3d.jsx   # The pane, in place of components/VolumeViewport3d
│   └── index.js                     # Module exports
│
├── native-view/                     # An exam shown by Mirabelle's own engine (Settings > Viewing > Viewer)
│   ├── NativeStackView.jsx          # A stack's pane and slice browser, in place of stack-view/StackView
│   ├── NativeStackViewport.jsx      # The stack pane, in place of components/StackViewport
│   ├── NativeVolumeView.jsx         # The three planes and the 3D pane, in place of volume-view/VolumeView
│   ├── NativeVolumeViewport.jsx     # One plane, in place of components/VolumeViewport
│   ├── index.js                     # Module exports
│   └── nativeView.css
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
│   ├── PhiCrop.jsx                  # The flagged part of a slice
│   ├── PhiPaneNote.jsx              # "A face could be visible", over the 3D pane
│   ├── PhiPanel.css
│   ├── PhiPanel.jsx                 # The list of flags to check
│   ├── PhiValue.jsx                 # A value with its suspicious parts marked
│   ├── burnedInText.js              # Finds text-like regions in an image's pixels
│   ├── burnedInText.worker.js       # Runs that off the main thread
│   ├── dicomHeaderRules.js          # What to flag in a DICOM header
│   ├── dumpMarks.js                 # Marks PHI in the DICOM dump's text
│   ├── headZone.js                  # Where a face could be in a volume
│   ├── index.js                     # Module exports
│   ├── nameFieldRules.js            # What to flag in details rows and NIfTI headers
│   ├── patientMap.js                # A rough map of where the patient is in a frame
│   ├── phiDecisions.js              # Saves the curator's decisions in this browser
│   ├── phiMarks.css                 # What's drawn over images, and small shared bits
│   ├── phi3dMarks.js                # Boxes on the 3D pane; checks what's on screen
│   ├── phiMarkGeometry.js           # What the 2D and 3D marks share
│   ├── phiScanner.js                # Scans an exam's slices as they arrive
│   ├── phiSliceNumbers.js           # Dev-only numbers readout of the 2D image on screen
│   ├── phiStatus.js                 # The one-line state, for the chip and the panel
│   ├── phiStore.js                  # What's been found on the exam on screen
│   ├── phiViewportMarks.js          # Brackets on panes, ticks on the scrollbar
│   ├── shownRange.js                # The range an image is shown over; which images get extra looks
│   ├── softLettering.js             # Parts soft lettering (lead markers, glowing captions) from its glow
│   ├── stitchedLettering.js         # Stitched lettering found by its strokes, with no character to go by
│   ├── textLines.js                 # The detector's second stage: shapes into lines
│   ├── textModels.js                # Its two trained models, made by tools/phi-benchmark
│   ├── textPatterns.js              # Patterns for dates, names, numbers and so on
│   ├── textRegions.js               # Merges slices' text boxes into regions
│   ├── textShapes.js                # The detector's first stage: pixels to shapes
│   ├── usePhiCheck.js               # A route's connection to the check
│   ├── viewHits.js                  # Which hits on the flattened views are text; objects on the patient
│   └── volumeProjections.js         # Flattens a volume into views from three sides
│
├── safe-screenshot/                 # Screenshots with PHI hidden; see docs/safe-screenshot.md
│   ├── SafeScreenshot.css
│   ├── SafeScreenshot.jsx           # The camera button, the bar and the review
│   ├── captureThisTab.js            # One picture of this tab, from the browser
│   ├── index.js                     # Module exports
│   ├── pageTextScan.js              # Looks for PHI in all the page's text
│   └── safeScreenshotMasks.css      # What's hidden, failing closed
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
├── tomo-view/                       # Tomosynthesis viewer (docs/tomo-viewer.md)
│   ├── LinkedSeriesPane.jsx         # A second series beside the exam under review
│   ├── SliceMontage.jsx             # A page of slices beside the main pane
│   ├── TomoControls.jsx             # The tools panel's Tomosynthesis section
│   ├── TomoOverview.jsx             # Whole-stack picture and depth rail
│   ├── TomoView.css
│   ├── TomoView.jsx                 # The viewer
│   ├── grayscaleCanvas.js           # Draws slices on plain canvases
│   ├── index.js                     # Module exports
│   ├── linkableSeries.js            # Finds other series to suggest for linking
│   ├── slabImages.js                # Blends slices, through an image loader
│   ├── stackProjection.js           # Builds the whole-stack picture
│   ├── tomoHooks.js                 # Slice, window, slab and linked-scroll hooks
│   └── tomoOptions.js               # Choices, defaults, and which exams get the view
│
├── tools/
│   ├── ToolsPanel.css
│   ├── ToolsPanel.jsx               # Tools panel UI
│   ├── ViewResetControls.jsx        # Reset cameras and Reset everything buttons
│   ├── index.js                     # Module exports
│   ├── toolsConfig.js               # Tools configuration
│   ├── toolsManager.js              # Tools management logic
│   ├── toolsManager.test.jsx        # Mouse and touch tool bindings
│   └── useCornerstoneToolGroups.js  # Cornerstone's tool groups for an exam page, made only when it is needed
│
└── volume-view/
    ├── PaneGrid.jsx                 # The grid the four panes sit in, for either engine's view
    ├── VolumeView.css
    ├── VolumeView.jsx               # Volume viewing functionality
    ├── ViewportPanesControl.css
    ├── ViewportPanesControl.jsx     # Title bar's Viewports button and layout menu
    ├── index.js                     # Module exports
    ├── slicePlanes3d.css
    ├── slicePlanes3d.js             # The 2D panes' slices drawn on the 3D pane, and the choice to show them
    ├── useShownPanes.js             # Reads and changes that choice
    └── viewportPanes.js             # The four viewports, ready-made layouts, saved choice
```

## hooks/

Custom React hooks:

```
hooks/
├── useConfigState.js                # Configuration state hook
├── useDecimateInUrl.js              # Mirrors the decimate option to ?decimate=N
├── useErrorsPerImage.js             # Keeps error toasts with their image
├── useExamAction.js                 # Decisions on the exam on screen; one key press each
├── useExamStrip.js                  # Strips of a review's exams: scrolling, following the open one, hover card
├── useHoverCard.js                  # When a title bar button's hover card shows, and where it goes
├── useMediaQuery.js                 # Reactive screen-size queries for compact drawers
├── useRendererResize.js             # Renderer resize handling hook
├── useReopenOnViewerChange.js       # Reopens the exam on screen when the Viewer setting changes
└── useRendererResize.test.jsx       # Layout resize, zoom preservation and cleanup
```

## lib/

Library utilities and helpers:

```
lib/
├── appearance.js                    # Saved themes, OS appearance, and cross-tab updates
├── appearance.test.js               # Preference persistence and system-mode tests
├── appearanceColors.js              # Saturation levels and readable accent colors
├── appearanceColors.test.js         # Accent contrast and monochrome checks
├── appearanceCustomization.js       # Validated custom colors, effective palette, and style choices
├── appearanceCustomization.test.js  # Color validation, overrides, and readable foregrounds
├── cacheSizing.js                    # The exam memory limit: Low by default, levels, Auto
├── clampedRectangleScissors.js       # Drawing limits and cancellable touch masks
├── clampedRectangleScissors.test.js  # Touch drawing, taps and interrupted strokes
├── cornerstoneTouchCancel.test.js   # Patched Cornerstone touch lifecycle
├── createImageIdsAndCacheMetaData.js  # Image ID creation and caching
├── describeError.js                  # An error's type, status and frames, safe to log
├── dockLook.js                       # Appearance > Floating bars: looks, sliders, CSS variables
├── dicomFileStreams.js               # Streams stack files, bytes readable as they arrive
├── examDownloads.js                  # Queues, pauses and resumes exam downloads
├── examMemory.js                     # What cached exams hold: pixels, files, 3D textures
├── examVolume.js                     # Loads a plain volume exam with the viewer chosen in Settings
├── fileTrimming.js                   # DICOM files cut to their headers once decoded
├── homePalette.js                    # The homepage palette, shared with the header on that page
├── iecExplorerData.js                # IEC Explorer tiles' details, thumbnails, text on them, size estimates
├── loadedExams.js                    # Which exams are wholly in the image cache
├── loadingProgress.js                # The loading indicator's percentage
├── niftiThumbnail.js                 # A NIfTI file's middle slice, read only that far
├── pageHeader.js                     # Authored workflow/view labels with no exam text
├── pageHeader.test.js                # Route coverage, allowlisted views, and non-reflection
├── panelLayout.js                    # Each side panel's column, order and height, and column widths, saved
├── renderImageToCanvas.js            # Draws a thumbnail, safe for unscaled PT images
├── appMemory.js                      # What the whole app holds in its tab, measured by the browser
├── savingOptions.js                  # Memory panel switches: free files, rest animations, 30 fps turn, whole app
├── shownSides.js                     # The four sides of an exam page, and how they were last left
├── sliceScrollbar.js                 # Pointer and keyboard slice-position controls
├── sliceScrollbar.test.js            # Scrubbing, keyboard and pointer cleanup
├── stepIcons.js                     # The Mask and Review icons, shared by every button that names a step
├── stackClip.js                      # Plays a stack pane through its slices, for either engine
├── stackFramePreview.js              # Draws a stack frame while its file arrives
├── thumbnailText.js                  # Whether IEC Explorer thumbnails show text that could be PHI
├── tilePhi.js                        # An IEC Explorer tile's PHI flag, from every source
├── viewportFrame.js                  # Data frames and editable mask-box overlays
├── viewportFrame.test.js             # Pointer movement, cancellation and gesture handoff
├── viewportMemory.js                 # Each exam's saved pane views, and the view resets
├── volumeModality.js                 # Tells CT, MR or PET from a volume's values, for both 3D panes
└── volumePresets.js                  # Extra 3D presets and the threshold slider's curve
```

## routes/

Route-level components for different views:

```
routes/
├── home.css
├── home.jsx                         # Hero, interactive 3D illustration, workflow tiles, and footer
│
├── explore/
│   ├── RouteExplorer.jsx            # /explore: the Explorer's library
│   └── RouteExplorerReview.jsx      # /explore/dicom/:vr[/mask|/check] and /explore/nifti/:vr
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
- **14 feature modules**: Organized by functionality (auto-mask, curator-assistant, details, dicom-review, mask, mask-review, nifti-review, phi, safe-screenshot, seg, stack-view, tomo-view, tools, volume-view)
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
