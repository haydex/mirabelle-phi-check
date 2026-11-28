# Curator assistant

The floating **3D Mirabelle plum** opens a local guide for curators. It answers
common questions about Mirabelle and outlines the controls to use. It does not
connect to an AI service or run a language model. Its answers and guide steps are
authored application help.

## Curator experience

- Click the floating 3D plum to open **Ask Mirabelle**. It floats on its own,
  with a soft shadow and no button behind it, and starts at 80 × 80 pixels near
  the right side, above the viewer's footer and its **Reload** and **Download**
  controls. A still picture of the plum shows at once; the 3D model replaces it
  when it has loaded, and the picture stays if 3D can't start.
- Drag the plum with a mouse or touch to place it anywhere within the window.
  It stays where it is released, with no docking or edge snapping. With the plum
  focused, **Alt + arrow keys** move it and **Home** or **Escape** resets its
  floating position and pose. Dragging moves the plum without opening help.
- Four small round controls appear around the plum while the pointer or the
  keyboard is on it (always, on a touch screen):
  - **Turn** (bottom right, beside the resize handle): drag it to turn the plum
    in any direction, live; a quick release lets it glide to a stop. A click
    gives a quarter turn. With the plum or this control focused, the arrow keys
    turn it.
  - **Resize** (bottom-right corner): drag to scale the plum between **48 and
    240 pixels**. With the handle focused, arrow keys adjust the size in 4-pixel
    steps; **Home** selects 48 pixels and **End** selects 240 pixels. Scrolling
    over the plum, or **+** and **−** with it focused, scales it about its
    centre.
  - **Reset 3D view** (top left): back to the resting pose and the 80-pixel
    size, where it stands.
  - **Hide Mirabelle** (top right): puts the plum away and frees its 3D memory.
    Only a **Show Mirabelle** button is left in its place. Hidden stays hidden
    after a reload.
- The message box follows the logo while it is open. The logo remains available
  to drag, and clicking it again closes messages. The box fits beside the logo
  on larger screens and above or below it when space is limited.
- Drag the message-box title bar to move the box and logo together. The close
  button still closes messages. With the title bar focused, **Alt + arrow keys**
  also move the assistant. Movement and resizing stay inside the viewport.
- Drag the message box's outer corner grip to resize its width and height.
  With **Message box size** focused, left/right arrow keys adjust width and
  up/down adjust height in 20-pixel steps. Its chosen size is retained when
  messages are closed and reopened, and it stays within the viewport.
- Choose a common topic, type a general question, or browse all help topics.
- **Show me on screen** starts the topic's guide. A numbered outline marks the
  relevant control or group, and a card explains what to click and why. Curators
  can also start at an individual step.
- Use **Previous**, **Next step**, **Back to help**, or **Done** to move through or
  leave the guide. The guide does not treat clicking a control as completing an
  inspection.
- **Find a workflow on home** returns to the home page and highlights the chosen
  workflow card. Home links open examples; curators use their assigned worklist
  links for actual tasks.

The character keeps its chosen position and size when help is opened and closed.
Its floating position is constrained to the visible window and clamped again
when the viewport resizes or the plum's size changes. Position, size and pose
live only in local component memory; they are not persisted or supplied to the
help engine. Reloading the page restores the initial floating position, the
80-pixel size and the resting pose. Only whether the plum is hidden is saved, in
`localStorage["mirabelle.assistantHidden"]`.

The plum is the Blender model in `src/assets/mirabelle-plum.glb`, drawn with
three.js on its own small canvas with studio lighting and its skin graded to the
logo's golds. It is drawn only when something changes (a turn, a glide, a
resize), not continuously, and its 4096-pixel textures are held at 2048 pixels,
which is still finer than the screen at the largest size. Under Reduced motion
it neither glides nor spins. The scene never reads exam or patient data.

Help covers mask creation, mask review, DICOM and NIfTI review, PHI Check, worklist
navigation and filters, slices, display tools, mask overlays, tomosynthesis, and
Safe Screenshot. Available controls depend on the current workflow and image
type. The guide explains when a control is absent, hidden, or disabled rather
than inventing a route or activating a different action.

The assistant opens a modeless help window. The background stays visible and
interactive, without a dimming overlay or focus trap. Typing and assistant
keyboard interactions do not trigger the viewer's decision shortcuts.
Starting guidance closes the help panel so the curator can use the outlined
control. The UI adapter opens the required Tools or Details panel, including the
compact drawers on small screens.

## PHI boundary

The help engine receives **only a fixed topic ID**. There is no patient context,
image analysis, screenshot analysis, conversation history, or exam-aware prompt.

| Component | Permitted input and behavior |
| --- | --- |
| Question field and local matcher | Transient question text is classified locally into an approved topic ID. The field is cleared after submission or dismissal. Input is not echoed into the answer or retained as chat history. |
| Request protocol | A message containing only `{ topicId }`. Unknown IDs select static fallback help; objects with additional fields are rejected by the worker protocol. |
| Local worker | Receives and returns the approved ID. It imports authored help and the protocol; it has no application store, DOM, exam data, or action tools. |
| Client | Renders authored content selected by the original validated ID. It does not render arbitrary worker responses. |
| UI adapter and guide | Use approved target IDs to locate static `data-curator-target` markers. Target presence, geometry, disabled state, and panel visibility remain local to the UI. None is passed to the help engine. |
| Character launcher | Uses viewport dimensions and pointer or keyboard input to keep a local floating position, pose and bounded size. It saves only whether it is hidden. It does not read header content or send its position or size to the help engine. |
| Message window | Uses the logo's local geometry and viewport bounds to follow it and resize. Window geometry stays in local component memory and is not sent to the help engine. |

The matcher is a deterministic topic matcher, **not a PHI detector or redaction
system**. If a curator enters identifying text, that text remains transiently in
the local input/matcher and is never sent to the worker or an AI service. Curators
should still ask general questions and leave patient information in Mirabelle's
exam controls. The field disables autocomplete and spell checking; there is no
upload or attachment path.

The feature does not read image pixels, canvases, DICOM headers, findings, details
values, usernames, exam identifiers, route parameters, query strings, history
state, DOM text, control values, or link URLs. It observes only the router's opaque
navigation key to end stale guidance when navigation changes. It observes the
Safe Screenshot mode attribute to close and hide the assistant and clear pending
input. The assistant and click outlines stay hidden during protected captures.

There are no assistant HTTP requests, model calls, API keys, analytics events,
question logs, or persistence in local storage, session storage, or IndexedDB.
Loading the normal application and worker scripts can still make ordinary static
asset requests. Mirabelle's image and application API requests continue to serve
the viewer; their responses are not supplied to this help feature.

The worker separates the help protocol from the page; it is not a general network
security sandbox. Its code makes no network requests. If worker startup fails,
is unsupported, or times out, the client selects the same authored help locally
using the validated ID.

## Navigation and decisions

The adapter accepts only registered target IDs. It can open or close UI panels
and navigate to the literal home route `/` (resolved under the router's `/mira`
base). It cannot accept a URL, selector, exam ID, or action from a question. It
does not build exam routes, inspect a worklist, click a control, change a tool,
submit a mask, classify a finding, save a review decision, or call the backend.

Curators click the marked controls themselves. In particular, showing Accept
Selection, Accept Mask, Good, or another review action never invokes that action.
PHI Check findings and the absence of findings require human inspection; the
assistant cannot certify de-identification or decide whether an exam is safe.

## Implementation and maintenance

The feature lives in `src/features/curator-assistant/`:

- `CuratorAssistant.jsx` and `.css`: local question gateway, help panel, numbered
  click guidance, and launcher integration.
- `AssistantLauncher.jsx` and `.css`: freely floating plum button, mouse/touch
  dragging, keyboard movement, the turn, resize, reset and hide controls,
  position reset, and local bounds.
- `MirabellePlum.jsx` and `.css`: the plum inside the button. Shows the still
  picture `src/assets/mirabelle-plum-poster.png`, loads the 3D scene, and falls
  back to the picture if 3D is unavailable.
- `plumScene.js`: the three.js scene for `src/assets/mirabelle-plum.glb`:
  lighting, the gold colour grade, turning, gliding and drawing on demand.
- `LauncherGlyph.jsx`: the line icons of the four small controls.
- `assistantKnowledge.js`: immutable authored topics, explanations, related
  topics, guide steps, and the local question classifier.
- `assistantProtocol.js`: approved ID request/response contract.
- `assistant.worker.js` and `assistantClient.js`: local worker lifecycle and
  static-help fallback.
- `assistantNavigation.js`: registered UI targets and bounded panel/home actions.

Keep `data-curator-target` values static and unrelated to exam content. Add new
help as authored text and approved targets. Do not pass application state to the
worker to make answers more contextual. If a control is unavailable in a route,
provide an honest unavailable explanation instead of deriving navigation from
exam data.

The tests cover topic matching and fallback, immutable help, protocol rejection,
worker/client behavior, bounded navigation, the UI privacy boundary, and launcher
dragging, keyboard movement, floating-position reset, size limits, and viewport
resize behavior. Run the feature tests with:

```sh
bunx vitest run src/features/curator-assistant
```

Any future real-model integration needs a separate reviewed server boundary that
accepts **only approved enums and authored help**. Free-text questions, prompts,
screenshots, DOM dumps, routes, identifiers, findings, and exam context must not be
forwarded to that server or a model. A browser-side PHI filter would not establish
that boundary. The present feature intentionally has no model endpoint.
