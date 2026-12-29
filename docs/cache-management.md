# Exam Cache Management — Implementation Notes

How Mirabelle keeps a bounded amount of image data in memory while letting the
curator move between exams quickly. Three parts: an **exam-level LRU** that
decides what to evict and when, a **memory limit** the curator can choose
(with a level for low-spec computers), and the header's **Memory panel**, which
shows what is cached and frees it.

**Audience:** developers working on any route that loads images (§1 to §3, §5
and §6), and curators choosing a limit (§4). Ported to this branch from
`iec-list`.

**Modules:**

| File | Responsibility |
|---|---|
| [src/utilities.js](../src/utilities.js) | The eviction engine: visit tracking, size estimation, `makeRoomForExam` / `makeRoomForStackExam`, `trimExamCache`, `decacheVolume`, `startVolumeLoad`, the load-generation guard, and the list of cached exams for the panel |
| [src/lib/examMemory.js](../src/lib/examMemory.js) | What cached exams really hold: decoded pixels, downloaded files and 3D textures |
| [src/lib/fileTrimming.js](../src/lib/fileTrimming.js) | Cuts a DICOM file down to its header once its image is decoded, and makes every DICOM load start from a whole file |
| [src/lib/savingOptions.js](../src/lib/savingOptions.js) | The panel's four switches (free downloaded files, rest the assistant button, limit the 3D turn to 30 fps, count the whole app), all on by default but the 3D limit |
| [src/lib/appMemory.js](../src/lib/appMemory.js) | What the whole app holds in its tab, measured by the browser, for the readout and the limit |
| [src/lib/cacheSizing.js](../src/lib/cacheSizing.js) | The memory limit: its levels, the Auto choice from device memory, and the curator's saved choice |
| [src/components/CacheStatus.jsx](../src/components/CacheStatus.jsx) | The header's Memory, Graphics and Network buttons, each with its own card and panel |
| [src/components/CachePeek.jsx](../src/components/CachePeek.jsx) | The card under one of those buttons while the pointer rests on it: that button's measure at a glance |
| [src/components/CachePanel.jsx](../src/components/CachePanel.jsx) | The panel a button opens, with that button's measure alone (Settings lays it in as three tabs). Memory: usage, the limit, and the cached exams with a Free button each |
| [src/components/CacheSpeed.jsx](../src/components/CacheSpeed.jsx) | The panel's Graphics tab: one frame's time on the graphics card, its 3D textures, how long the Native renderer's 3D pictures took, the graphics card |
| [src/engine/volume3d/paneSpeed.js](../src/engine/volume3d/paneSpeed.js), [frameTimes.js](../src/engine/volume3d/frameTimes.js) | The numbers behind the Graphics tab: the frames the 3D pane times as it draws, and what each exam's 3D picture took |
| [src/engine/volume3d/paneRenderers.js](../src/engine/volume3d/paneRenderers.js) | The Native renderer's 3D textures, kept for the exams in memory |
| [src/components/EnableCornerstone.jsx](../src/components/EnableCornerstone.jsx) | Calls `configureCacheSize()` before any load can run |
| [src/features/mask/MaskIEC.jsx](../src/features/mask/MaskIEC.jsx) | Frees the labelmap on teardown and on Clear; the Reload Image recovery path |
| [src/components/VolumeViewport.jsx](../src/components/VolumeViewport.jsx) | Survives a volume evicted mid-setup |
| [src/lib/installGlobalErrorHandlers.js](../src/lib/installGlobalErrorHandlers.js) | Turns uncatchable image-download rejections into one toast |
| [webpack.config.js](../webpack.config.js) | Dev-proxy connection pooling; browser disk-cache headers on `/files` |

---

## 1. Why the app evicts instead of Cornerstone

Cornerstone's image cache is a fixed byte budget with its own eviction. That
eviction never runs for us, because the app loads `wadouri:` imageIds and that
loader marks each image with a `sharedCacheKey` — pinning it. Once pinned bytes
fill the cache every subsequent load throws `CACHE_SIZE_EXCEEDED`, and nothing
in the library recovers from it.

The cache also doesn't understand the app's unit of work. An exam is not one
image: it is a source volume plus a derived labelmap, or a set of pinned stack
slices. Evicting half of one is worse than evicting none.

So eviction is done here, at whole-exam granularity, before each load. Exams
already visited are deliberately kept — instant back-navigation is the point —
and are dropped only when the incoming exam needs the room.

## 2. The eviction engine

All in [utilities.js](../src/utilities.js), under `— Exam cache management —`.

**Two registries.** `examLastVisited` maps an exam key to the timestamp of its
last visit; it establishes LRU order. `stackExamImageIds` maps a stack exam's
key to the imageIds cached for it — stack slices belong to no volume, so
without this registry there is no handle by which to free them.

Volume exams are keyed by `volumeId`. Stack exams are keyed by their first
imageId, which is stable across visits — unlike the `segmentationId`, which is
randomised per visit.

**What an exam holds.** Cornerstone's cache counts decoded pixels only. A
cached exam holds two more copies that it doesn't count
([examMemory.js](../src/lib/examMemory.js)): the DICOM files the pixels were
decoded from, which the loader keeps for their metadata, and, for a volume, its
3D texture on the graphics card. Measured in Chrome on a 512 × 512 × 300 CT:
150 MB of pixels, 150 MB of files and 150 MB of texture. So an exam costs about
three times what the cache used to report, and a "4 GB" cache could hold
12 GB. On a computer with no separate graphics card the texture comes out of
the same memory as the rest. The limit covers the sum of the three.

**The Native renderer keeps the texture too.** Cornerstone keeps a cached
volume's texture, which is why its 3D viewport shows a kept exam at once. The
Native renderer's 3D pane used to make a new renderer at every Next and
Previous and send the whole volume to the graphics card again, with the pane
empty meanwhile and the mask boxes, which are drawn over the page, already
there. Timed on a blank page with invented 512 × 512 volumes: 0.1 s for 300
slices, a quarter of a second for 600, more as exams get larger. Its renderer
now goes from each pane to the next
([paneRenderers.js](../src/engine/volume3d/paneRenderers.js)) and keeps the
texture of every exam of Mirabelle's own engine that is in memory. Back on
such an exam nothing is sent: the 3D picture was drawn 20 to 40 ms after the
pane had the exam, at 300, 600 and 1,000 slices alike. The texture is counted
as the exam's (`examBytes`) and freed when the exam leaves memory
(`VOLUME_CACHE_VOLUME_REMOVED`, announced by the engine's store).

**Files cut to their headers.** With the panel's **Free downloaded files**
switch on, which is the default, the file copy mostly goes
([fileTrimming.js](../src/lib/fileTrimming.js)). Once an image is in the cache,
its file is swapped, through the loader's own `dataSetCacheManager.update`,
for a copy cut off where the pixel data starts, and the image's `data` points
at the same copy. Every other element stays at its offset, sequences' items
included, so the metadata, the PHI check's header rules
([dicomHeaderRules.js](../src/features/phi/dicomHeaderRules.js)) and the
Explorer read what they read before; on an invented exam with a patient name,
the PHI check's findings were the same with files cut or whole. A file is left
whole if it has several frames, which still decode from it, or anything after
its pixel data, which the cut would lose. The same CT then holds about 300 MB
instead of 450.

A cut file can't decode its image again, so the module registers its own
`wadouri` image loader in front of the DICOM loader's: a load whose file is
held cut lets the file go first, and the loader downloads it whole (from the
browser's disk cache when it can). That covers an image Cornerstone or the app
drops while something still holds its file, which the volume loader's
read-ahead does for three files per exam.

**Estimating the need.** `estimateExamBytes` sizes the incoming exam: source
slices (skipped when a previous visit already cached them, or the part of them
that had arrived), counted once as pixels, once more as files for DICOM, and
once more as a texture for a volume; plus a Uint8 labelmap of the same
dimensions on Cornerstone's mask pages, which make one as the exam opens;
times a 1.1 margin for per-image overhead. Frame geometry comes from
already-parsed DICOM metadata.

A fresh exam has no metadata yet, so its source slices aren't counted ahead:
they are counted as they arrive (below), and only its labelmap is sized, from
a 512×512 frame. Until December 2026 the slices were sized from that fallback
too, as 16-bit, before the first file was in. A 300-slice exam asked for
about 350 MB that way, whatever its real size. With the default limit, where
the app and the browser's share leave about half of the 1 GB for exams, that
was more than the room left, so the exam the curator had just left was
evicted at every Next and Previous, whole or half loaded, and came back from
zero. A stack also asked for a labelmap on pages that make none, and for all
of its slices again when it was reopened half loaded.

**Making room.** `makeRoom` returns immediately if the room left under the
limit (`bytesAvailable`) already covers the need. Otherwise it walks
`listEvictableExams` — least-recently-visited first — evicting whole exams
until it does. If even a full sweep isn't enough, the exam is larger than the
limit by itself, and it loads anyway as the only exam cached: the limit decides
what is kept, never whether the exam on screen opens. The one refusal left is
Cornerstone's own maximum (the pixel ceiling in §3).

**Kept textures go first.** Before any exam is evicted, the 3D textures the
Native renderer keeps for the exams that aren't on screen are let go, least
recently visited first (`releaseTexturesUntil`). An exam without its texture
comes back a moment slower, as it did before textures were kept. An exam
without its slices has to be downloaded again. So a kept texture never costs
an exam its place: at the limit the cache holds the exams it held before. The
3D pane trims as it takes an exam
([NativeVolumeViewport3d.jsx](../src/features/native-3d/NativeVolumeViewport3d.jsx)),
which is when the exam just left starts to count for a texture it no longer
shows. With the default limit that leaves room for few kept textures, so
which exams come back at once shows in the panel (§4).

**As images arrive.** `trimExamCache` checks the limit as each exam's images
arrive (at most every 0.5 s), at each reading of the whole app (§4), and when
the curator lowers the limit, and evicts the same way. It never evicts
what is in use: an exam a pane is showing, or what the latest load asked to
keep while an exam page is open (`keysInUse`). On the home page or the Explorer
nothing is in use, so everything can be freed.

`listEvictableExams` skips the keys the caller pins (the exam being loaded), and
skips derived labelmaps whose parent volume is still cached — those are freed
with their parent, in `evictExam`, rather than on their own.

**Entry points.** `makeRoomForExam(imageIds, keepVolumeIds)` and
`makeRoomForStackExam(imageIds)` both record the visit and then make room. They
run at the top of every load path: `loadVolumeAndSegmentation`, `loadVolume`,
and `loadStackSegmentation` in utilities.js, plus the two routes that build a
volume directly rather than through those helpers
([MaskReviewIEC.jsx](../src/features/mask-review/MaskReviewIEC.jsx)) or that
render a stack the viewport streams on demand
([DicomReviewIEC.jsx](../src/features/dicom-review/DicomReviewIEC.jsx)).

### 2.1 Freeing a volume completely

`decacheVolume` exists because neither library call frees everything:
`removeSegmentation` / `removeAllSegmentations` drop tool state only, and
`cache.removeVolumeLoadObject` unpins the backing images but leaves them counted
against the limit. So it removes the volume first — releasing the pin — then
force-removes each backing image.

Without it, every visit to a mask exam and every press of Clear leaked a
full-size labelmap volume. It is called at three points in
[MaskIEC.jsx](../src/features/mask/MaskIEC.jsx): the load effect's teardown, the
Clear button, and Reload Image.

Removing the images still left three of an exam's files in memory.
Creating a volume reads its first, middle and last frame ahead of the rest,
and the loader's hold on those files is never given back, so nothing freed
them when the exam went. `removeCachedImages` now lets go of an exam's files
(`releaseFiles`) unless another cached exam is read from the same ones, as the
same series at another decimation is.

### 2.2 Guarding against evictions that land mid-flight

Eviction and fast navigation together create races that used to surface as
unhandled rejections or a silently wrong segmentation:

- **Stale loads.** `examLoadGeneration` is a monotonic token taken at the start
  of each load. Anything resuming with a token that is no longer current
  belongs to an abandoned exam and returns without touching state — otherwise
  it would stomp the current exam's segmentation, or throw because its own
  volume was evicted while it was in flight.

  This is checked twice in `loadVolumeAndSegmentation`, and both matter.
  The obvious one is the load-completion callback. The subtle one is
  immediately after `createAndCacheVolume`: that await is wide, not a
  microtask — for `wadouri:` the streaming loader downloads three frames
  before resolving — and everything after it (`removeAllSegmentations`, the
  labelmap, `MaskSegmentationReady`) mutates *global* segmentation state. A
  curator who moves to a fresh exam and straight back to a cached one gets the
  cached exam installed synchronously; without the second check the first
  exam's load then resumes and deletes the segmentation of the exam actually
  on screen, leaving the scissors with nothing to draw into.

  The volume path also re-checks that its volume is still cached before
  proceeding, and each route re-checks its own request id after every await
  and in its catch — a load abandoned by navigation may fail against
  torn-down state or a cache reservation the live exam has since taken, and
  that must not flag the exam on screen as errored.
- **Unresolved cache entries.** `cache.filterVolumesByReferenceId` reads
  `referencedVolumeId` off every entry unguarded; entries whose load promise
  hasn't settled are `undefined`, so during fast navigation it threw and failed
  the incoming load. `evictExam` and `listEvictableExams` use a guarded
  `getVolumes().filter(...)` instead.
- **Viewport setup.** `viewport.setVolumes` is awaited inside
  [VolumeViewport.jsx](../src/components/VolumeViewport.jsx)'s `setup`, with a
  `cancelled` flag checked after each await and a `.catch` that swallows the
  failure only when the viewport was torn down mid-setup. Fire-and-forget put
  the rejection outside the setup's reach, where an evicted volume became an
  unhandled `imageVolume ... does not exist`.
- **View-mode toggles.** The same file's `viewMode` effect reads
  `volume.dimensions`, so it now bails when the volume is absent: eviction
  means a mounted viewport's volume can disappear from under it, which was
  impossible before this system existed.

### 2.3 Joining a load already in progress

`volume.load(cb)` does not register the callback when the volume is already
mid-stream from an earlier visit — a common case when navigating back and forth
— which stranded whatever was waiting on it. `startVolumeLoad` also listens for
`IMAGE_VOLUME_LOADING_COMPLETED`, fires its callback exactly once from whichever
path arrives first, and returns a cancel function.

### 2.4 Frames that fail to download

A single 504'd frame leaves no metadata for that slice, and anything that reads
per-frame geometry across the whole volume then throws — historically taking
the exam's labelmap with it. `backfillMissingFrameMetadata` clones the nearest
loaded frame's modules onto the failed ones. The substitution is safe because
the labelmap's geometry comes from the volume itself; the failed slice simply
stays black.

If preparation fails anyway, the load path reports it as a toast and fires
`VolumeLoadFailed`, so consumers gated on `VolumeReallyLoaded` can tell a dead
load from a slow one.

Rejections from the image loader can't be caught by any caller — they surface as
`{error: XMLHttpRequest}` from inside the loader — so
[installGlobalErrorHandlers.js](../src/lib/installGlobalErrorHandlers.js)
classifies them and reports them under a single dedupe key. A flaky exam fails
many frames at once and must still produce one toast, not dozens.

**Recovery.** Failed downloads are never cached, so dropping the exam and
loading it again genuinely retries the missing slices. That is Reload Image —
offered in the details panel and on the placeholder shown after a failed load.

## 3. The memory limit

[cacheSizing.js](../src/lib/cacheSizing.js) holds the limit on what the cached
exams may use, counted as in §2. `configureCacheSize()` applies it from
`EnableCornerstone` before any load, and `setMemoryLimit()` changes it from
the Memory panel, which trims the cache at once.

**The whole app.** A curator saw 1.6 GB for the tab in Chrome with the 1 GB
limit: the limit covered only the cached exams. With **Count the whole app
against the limit** on (the default), [appMemory.js](../src/lib/appMemory.js)
counts what Chrome counts for the tab, in three parts:

- **Mirabelle itself, measured.** Every 10 seconds, `performance.measureUserAgentSpecificMemory()`,
  which Chrome and Edge allow on a cross-origin isolated page such as this one. It
  counts JavaScript memory with its ArrayBuffers, the DOM, canvases and the workers,
  and a reading takes 5 to 13 seconds. The exam pixels and files in it are taken
  out, as they're counted with the exams. An exam can load during a reading, so
  how much of the reading was exams is only known as a range, between their
  sizes at its start and at its end: the app's part is taken as the one in that
  range nearest the last reading. (It used to be the largest one. What arrived
  during a reading was then counted twice until the next, which could put the
  exams past the limit and free the exam the curator had just left.)
- **The exams,** as in §2, with their 3D textures.
- **The browser's own share, estimated.** No page can measure it: WebAssembly
  memory (200 MB of it in a worker raised the tab by 200 MB and the reading by
  1 MB), Chrome's own allocations, the shared memory that carries images to the
  graphics card, WebGL's buffers, compositor tiles, and memory freed but kept.
  Chrome's own memory dumps of the tab (memory-infra) against the reading, on
  invented exams in headless Chrome, moving between pages as a curator does: 83 MB
  on a fresh home page, then 299 to 374 MB once exam images had been shown, on an
  exam page or off it. So the estimate is 70 MB, then 340 MB for the rest of the
  tab's life (kept in sessionStorage, as a reload keeps the memory too).

`bytesAvailable()` in utilities.js takes the first and last off the limit, and a
new reading or the switch trims the cache. On those runs the panel's total was
within 8% of the tab's footprint on average and 21% at worst (the first CT volume
on screen, under), and with the 1 GB limit the tab peaked at about 1.1 GB as
exams made way. A computer with a graphics card of its own may differ. In
Firefox and Safari there's no such measure: the switch is greyed and only the
exams are counted.

| Level | Limit | Meant for |
|---|---|---|
| Low | 1 GB | **the default**: low-spec computers, such as a laptop with 8 GB or less |
| Medium | 2 GB | most computers |
| High | 4 GB | 16 GB of memory or more |
| Extra | 8 GB | workstations with 32 GB or more |
| Max | 16 GB | workstations with 64 GB or more |
| Auto | a quarter of the reported memory, 1 to 8 GB | going by the computer |

Low is the default so that a curator's low-spec computer copes without anyone
changing a setting; a curator with memory to spare raises it. Auto reads
`navigator.deviceMemory`, which is Chrome and Edge only and which the browser
rounds down and caps. Where it is missing (Firefox, Safari) Auto is 2 GB. The
choice is saved in `localStorage["mirabelle.cacheGB"]` as a number of GB or
`auto`, and nothing saved means the default. A number from 0.5 to 32 that
matches no level still applies, and the panel lists it as Custom.

**Why nothing above 16 GB.** Chrome gives one tab at most 16 GB of buffers,
however much memory the computer has, and rounds each buffer up. On a 64 GB Mac
(Chrome 159), CT-slice-sized buffers (0.5 MB) ran out at 12 GB and 2 MB ones at
8 GB. Past that, images fail to load. So, whatever the limit, exams also make
way once their pixels and files reach 7 GB (`PAGE_CEILING_BYTES`). 3D textures
are outside it: 7 GB of volumes with their textures is about 14 GB in all. The
computer's true memory can't be read either: `navigator.deviceMemory` said 32
on that Mac.

**This key used to mean something else.** Before the limit counted files and
textures, `mirabelle.cacheGB` and the automatic size were decoded pixels only,
and nothing saved meant Auto. Auto was half the reported memory up to 4 GB of
pixels, which on an 8 GB laptop could reach 12 GB of real memory.

Rough capacity, with files cut to their headers: a ~300-slice CT holds about
300 MB on a review page and about 450 MB with its mask (measured), so Low keeps
three review exams or two masked ones. With whole files, 450 and 600 MB.

**The processor.** A busy processor is a separate matter from memory, and the
other two switches are for it (§4). Measured on an idle exam page after the
PHI check had finished, as shares of one processor core:

| On the page | Work |
|---|---|
| 3D still, assistant button resting | about 1% |
| 3D still, assistant button animating | about 29% |
| 3D turning at 30 frames a second | about 33% |
| 3D turning at the screen's rate (60 Hz here) | about 50% |

Runs vary by several points, so compare within a row pair, not across. Of the
turning's cost, the PHI check reading the turning view every 2 seconds is about
9 points. The limit to 30 is off unless the curator turns it on: a view turning
at 30 frames a second looks jerky. A first version of the 30 fps cap woke on every screen frame to skip
it and saved nothing; the loop now sleeps between frames. On a 120 Hz screen
the full rate costs more again. Motion set to Reduced in Appearance stops both
the turning and the animation.

**The pixel ceiling.** Cornerstone still refuses decoded pixels past its own
maximum, and the patched NIfTI loader uses it to turn down a file too large to
allocate. That stays as a last guard: half the reported memory between 0.5 and
4 GB (3 GB where it isn't reported), or the limit if that is higher. It is not
the limit, and the exam cache never fills it while it stays within the limit.

## 4. The Memory panel

[CacheStatus.jsx](../src/components/CacheStatus.jsx) is the header's three
readouts, each a button of its own: **Memory** (`X.X / Y GB`, used of the
limit), **Graphics** (one frame's time on the graphics card) and **Network**
(download speed from Posda, §4.1), each a small ring with its number beside
it. Below 1260 px each is its ring and a short number, and below 760 px the
three are hidden. The three sit in one group, `#cache-status`, which is what
layouts hide. It polls once a second rather than subscribing: per-image cache
events fire thousands of times while a volume streams, and reading the
counters is far cheaper than filtering that.

A full Memory ring is normal: the oldest exams make way for new ones. It only
changes color when the exam on screen is larger than the limit by itself.

With the pointer resting on a button for a quarter of a second, or the Tab
key's focus on it, [CachePeek.jsx](../src/components/CachePeek.jsx) shows that
button's card under it: the measure's ring with how it is doing under it
(used of the limit, the frame's rating, the connection's health), and beside
it a line of its last two minutes (pointing along it reads out a moment) and a
line or two of what it means. A press anywhere on the card opens the measure's
panel. The pointer can cross from the button onto the card; the card goes
220 ms after the pointer leaves both. One card is up at a time, and moving
from a button to its neighbour (the server status button too) brings the next
card at once, without the rest ([useHoverCard.js](../src/hooks/useHoverCard.js)).
No card shows while one of the three panels is open. The card stands in for
the button's tooltip, so the button has no `title`. It only repeats what the
panel shows, so a touch screen, which has no hover, loses nothing. A safe
screenshot hides it.

The rings and lines are [PerfCharts.jsx](../src/components/PerfCharts.jsx):
each measure has its own pair of colours (memory blue, graphics violet,
network green; amber or red for slow, over or a problem), deeper and without
a glow in the light theme ([PerfCharts.css](../src/components/PerfCharts.css)).
They sweep into place by the motion layer's scale, so with motion off they
stand still.

[CachePanel.jsx](../src/components/CachePanel.jsx) is the panel. Each button
opens it with its own measure alone (`only`), named in the heading, under
that button ([useHeaderPanel.js](../src/hooks/useHeaderPanel.js)); one is open
at a time, and a press on another button swaps it. A button a layout has
hidden can still be pressed by search, which lists the three separately: its
panel then opens under the bar's right end. Settings lays the panel in whole,
as three tabs, **Memory**, **Graphics** and **Network**, opening on the one
it was last on. The Memory panel:

- **Usage.** The total against the limit as a ring cut into the exam on
  screen, the exams kept ready, Mirabelle itself and the browser's estimated
  share, with a legend beside it and the room left. Pointing at a part, on the
  ring or in the legend, lights it on both and puts its size in the ring.
- **Memory limit.** The levels of §3, Low first and chosen by default. The
  choice applies at once and is saved for this browser.
- **Lighter on the computer.** Four switches, all on by default but the third
  ([savingOptions.js](../src/lib/savingOptions.js), saved in
  `localStorage["mirabelle.savingOptions"]`): **Free downloaded files** (§2),
  **Rest the assistant button**, which lets it float three times and then
  stay still (`data-rest-animations` on the page, read by
  [AssistantLauncher.css](../src/features/curator-assistant/AssistantLauncher.css)),
  **Limit the 3D view's turning to 30 frames a second**
  ([useAutoTurn3d.js](../src/features/volume-view/useAutoTurn3d.js)), and
  **Count the whole app against the limit** (§3).
- **Exams kept ready.** Each cached exam, most recently viewed first, with its
  size and when it was last open. A kept exam's name opens it again, and
  **Free** drops it from memory. **Free all** drops every exam that isn't on
  screen. A freed exam downloads again when it is next opened. An exam whose
  3D texture the Native renderer still holds says **3D ready**.
- **Counted.** The total by what holds it: decoded images, downloaded files,
  3D textures and, with the whole app counted, Mirabelle itself and when it was
  last measured.
- **Reset to defaults** puts back Low and the switches' defaults, and forgets
  what was saved.

The Graphics tab ([CacheSpeed.jsx](../src/components/CacheSpeed.jsx), numbers
from [paneSpeed.js](../src/engine/volume3d/paneSpeed.js)) is for the Native
renderer's 3D pane. It is there to be read out when the 3D pane feels slow: it
tells a slow graphics card from a texture that wasn't kept, and both from a
download. No exam is named.

- **Frame time.** How long the graphics card takes over one frame of the 3D
  view, with what that means for a view that turns: **Smooth** up to a frame
  at 60 a second, **Good** up to one at 30 (the rate the view turns at
  when limited), **Slow** up to 100 ms, **Very slow** past that. A ring fills as
  frames slow, with marks at those two rates (full at 50 ms), and small bars
  show the frames timed last. The 3D
  pane times a frame by itself as it draws
  ([frameTimes.js](../src/engine/volume3d/frameTimes.js)), one every two
  seconds at most, fewer on a slow card (never more than one in fifty), and
  never a frame that takes in new slices or a new look. In Chrome the graphics
  card's own clock times it (`EXT_disjoint_timer_query_webgl2`), and the page
  doesn't wait. A browser without that clock waits for the card before and
  after the frame, which holds the page for about one frame. The number given
  is the middle one of the last five. **Measure now** draws the view on screen
  up to 15 times, for
  at most 0.4 s, and adds the middle frame's time as the newest.
- **3D textures.** What the exams' textures take on the graphics card, and for
  how many exams, and the graphics card's name as the browser gives it. A name
  that says the processor is drawing instead of a graphics card (SwiftShader,
  llvmpipe and the like) gets a warning under it: that is the slowest way to
  draw a 3D view, and graphics acceleration in the browser's settings is what
  to turn on.
- **3D pictures.** The last five exams shown, each with how long its 3D
  picture took, from the pane getting the exam to the graphics card finishing
  the frame, and what that took: kept on the graphics card, or so many slices
  sent. An exam that was still downloading when its picture first showed is
  followed to the end: its row counts the slices as they arrive, then says
  **Downloaded** with the time its last slice took, or **Left while
  downloading** if the curator moved on first. (Each row used to be fixed at
  the moment of the first picture, so every newly opened exam went on reading
  "Still downloading" after it had finished.)

The 3D pane shows its own speed in a corner, in both viewers
([ViewportFrameRate.jsx](../src/components/ViewportFrameRate.jsx)): the frames
drawn a second while the view moves, named by what moves it (Rotate, Pan, Zoom
or Turning). A frame counts only when the camera moved for it, so Cornerstone's
redraws for rounding noise don't. A stop of more than 100 ms, during which the
screen showed a frame without a new one, ends the count. At rest the number for
the last hand movement stays, dimmed. The screen's refresh rate is the most it
can show. Where the Native pane draws its moving view with fewer pixels
(Settings > 3D > Fastest possible renderer, or 3D view while it moves with that
off), the label adds the size, as in `Turning 58 fps · 33% size`: a third of
the pane along each side.

**Fastest possible renderer** (Settings > 3D, a switch, on by default since
2026-12-29, the user's name for it) is about what a moving view costs and not
only how fast it is. With it off, 3D view while it moves decides, and its
Fastest and Smooth settle on the largest size the graphics card can just keep
up with, which is a card working flat out for as long as the view moves, and
with the view turning by itself that is all the time: a hot laptop, a loud fan,
and nothing left for the rest of the page. With it on, the pane's view is a
*light* one in the engine's words (`setLeastMovingShare(share, kind, { light:
true })`), which does two things to a moving frame of the Native pane
([volumePane.js](../src/engine/volume3d/volumePane.js),
[movingSize.js](../src/engine/volume3d/movingSize.js)):

- **Half the samples** (`lighterFrame`). Each sample along a ray stands for two,
  with its opacity and the mask boxes' glass corrected for that, so the picture
  keeps its brightness and gains a little grain. On the invented test body a
  frame takes 14 to 42% less of the card at the same size, and 8 × 8 pixel
  blocks are within half a grey level of the full frame's on average (a full
  frame at half size is 0.7 away). The grainiest look measured is the CT-MIP
  preset: 1.5% of its pixels are over 40 levels off while it moves, with blocks
  still within 0.6. A true maximum-intensity projection (`blend: "maximum"`,
  the Explorer preview's MIP) keeps every sample: nothing corrects a projection
  for a sample it skipped. Cheaper lighting was tried instead and dropped: it
  saved 8 to 21% and changed the picture by 2 to 12 levels.
- **A size that leaves the card half free.** Up to four times a second the pane
  draws one moving frame and waits for the card to finish it (`drawWaited` in
  [volumeRenderer.js](../src/engine/volume3d/volumeRenderer.js)), after timing
  what the waiting itself takes and taking that off. A frame is to take no more
  than half the time between two of the screen's frames: a view that takes more
  gets smaller, as far as a third of its size, without having to be late first,
  and a larger size is not tried while it would take more. The card's own clock
  (`drawTimed`) is not used for this: it reads several times too long now and
  then, may read next to nothing in a virtual computer, and some browsers have
  none. Waiting holds the page, so it is rationed: never a thirtieth of the
  page's time, at least one frame a second, and only a frame that comes within
  40 ms of the one before (a card that is behind would be waited on for every
  frame it has yet to draw; 40 ms still times a browser that shows 30 frames a
  second to save a laptop's battery). Where the times say too little, a size
  that proved too much by its late frames is still remembered for 30 s, and
  the view rests two sizes under it.

These times only ever make a view smaller or keep it from growing. Late frames
are acted on as before, whatever a frame is timed at.

Turning the invented body in headless Chrome on an M2 Max, with a virtual
computer holding the graphics chip at about 75% the whole time:

| View (6.8 megapixels unless said) | Off (Fastest) | On |
| --- | --- | --- |
| Fits the pane, all layers | 61 fps, 3.6 ms a frame | 61 fps, 3.0 ms |
| Zoomed 4×, all layers | 61 fps, 8.4 ms (card about half busy) | 61 fps, 5.4 ms (a third) |
| Bone | 61 fps, 11.2 ms (68% busy) | 61 fps, 7.7 ms (47%) |
| Zoomed 4×, muscle and skeleton, 35 ms in full | 37 to 61 fps, size wandering 50 to 85%, 91% busy | 60 to 61 fps from the third second, 60% size, 48% busy |
| The same at 14.2 megapixels, 66 ms in full | 30 to 61 fps, 72% busy | 60 to 61 fps from the third second, 40% size, 45% busy |

A view at rest is drawn in full, with every sample, from 150 ms after it stops,
as before, and the PHI check's picture is always a full frame: 24 invented
views drew the same to the byte as the build before, for the still picture and
the check's picture with the renderer on, and for every picture with it off.
What a light view costs to find its size: on a view too heavy for the card, two or three
stops of about a tenth of a second in its first two seconds of moving, while
frames are waited for. The size is then kept for that kind of picture. A light
view's moving frames are not full frames, so they are not timed for the Speed
readout either ([frameTimes.js](../src/engine/volume3d/frameTimes.js)): while
the view turns, the readout keeps its last time, and Measure still works.

Moving the Native 3D view no longer stumbles every two seconds. Two things used
to hold the page then: the frame timing above, and the PHI check's read of the
picture on screen (now done in a worker, see the PHI Check doc, §3). A mask box
no longer slows it either. Every brick the box touched used to count as showing
something, so rays marched through all the air inside the box. On the invented
test body that was 148 samples a ray instead of 20. Now the shader works out
where a ray crosses the box's glass and jumps over the empty bricks inside, as
it does everywhere else
([rayMarchShader.js](../src/engine/volume3d/rayMarchShader.js)). The picture is
the same to the byte, except where a box face lies exactly on a brick boundary.
There the old march skipped one sample of the glass, and the new one draws it.

An exam that is still loading no longer slows the view either. Two things did:

- **The pane.** Each arriving slice had every brick of the volume marked again
  and the whole skip map sent to the graphics card: about 12 ms for a 975-slice
  CT. Now only the slice's own layers are marked and sent, about 0.2 ms
  ([volumeBricks.js](../src/engine/volume3d/volumeBricks.js), `markNewLayers`).
  The picture is the same to the byte.
- **The page.** With every slice the PHI check scanned, the explorer said its
  list of exams again as a new object. The exam page's route reads that list,
  so the whole page was drawn again, about 1,400 components a second, for a
  list that hadn't changed. The list's store now tells its readers only of a
  list that differs ([explorerShown.js](../src/components/explorerShown.js)),
  and the rails' PHI and mask readouts change when their number does
  (`usePhiReading` in the PHI store): about 165 components a second.

A slow computer shows the difference. With the page's thread six times slower
than this Mac's, an invented 975-slice exam arriving at 3 slices a second and
the 3D pane at full size and turning, the view drew 33–46 frames a second
before and 56–61 after (17–21 and 50–60 while the scan of the first half was
still catching up). With nothing arriving it drew 58–61 both times.

### 4.1 The Network tab

[CacheNetwork.jsx](../src/components/CacheNetwork.jsx), numbers from
[networkSpeed.js](../src/lib/networkSpeed.js). Measured from the app's own
requests to `/papi` and `/files`, as the browser times them (Resource Timing,
watched from the moment the header mounts, with the requests made before it).
Nothing is downloaded to measure.

- **Health.** A problem the banner knows of comes first (offline, Posda out of
  reach, Posda down, signed out, a request waiting over 10 s). Otherwise the
  worst of the speed's rating, the response time's rating and the failed
  requests in the last minute (over 5 % Fair, over 25 % Poor): **Healthy**,
  **Fair** or **Poor**. While Posda can't be reached, the card's ring shows
  the problem rather than the speed it last came at.
- **Download.** Bytes that arrived over the last 20 s from answers of 32 KB or
  more, divided by the time anything was arriving, overlapping downloads
  counted once (Cornerstone downloads several files at once, so one file's
  speed says far less). **Fast** from 50 Mbps, **Good** from 10, **Slow** from
  2, **Very slow** under that. Its ring is on a log scale, 1 to 1000 Mbps,
  marked at 10 and 100.
- **Response time.** The middle of the last minute's waits from a request
  leaving to its first byte back: the round trip plus Posda's own work.
  **Quick** to 150 ms, **Good** to 400, **Slow** to 1.5 s.
- **Last two minutes.** A reading every 2 s, as a line of either measure.
- **Facts.** How long a review CT (150 MB of files) would take at this speed,
  what has come down since the page opened, the failed requests, and the
  browser's own estimate (`navigator.connection`, Chrome and Edge, rounded and
  capped at 10 Mbps, so shown only beside what was measured).
- **Check now** asks for the account (`loadAccount`, the request the app makes
  at start and the connection page repeats) and times the answer.

An exam is named from the address it was opened at (`IEC 9003`, `File 12`),
never from anything read from it. Under a safe screenshot only buttons, labels
and headings stay readable ([safe-screenshot.md](safe-screenshot.md)), so the
names and sizes are plain elements and are hidden. The header's numbers show in
Everything only, as before.

## 5. The dev proxy (development only)

Production serves files through nginx; this affects `webpack serve` only.

The proxy uses an explicit keep-alive agent so the hundreds of frame requests in
one exam load reuse backend connections instead of paying a handshake each. The
pool is sized 64 with a 120 s `timeout` and `proxyTimeout`, because http-proxy
strands an upstream socket whenever the browser aborts an in-flight request —
which Cornerstone does constantly during navigation. With a small pool and no
timeouts those sockets accumulate until every proxied request hangs, for every
browser, until the dev server is restarted.

`/files` is a separate entry from `/papi` so its responses can carry
`cache-control: public, max-age=604800, immutable`. Those paths are
content-addressed, so re-downloading an exam the LRU evicted can be served from
the browser's disk cache instead of the network. API responses under `/papi`
change and are deliberately left uncached.

## 6. Known gaps

- **Load concurrency is untuned.** `maxWebWorkers` is still hardcoded to 5, as
  is Cornerstone's default prefetch pool. Scaling these to `hardwareConcurrency`
  lives on the unmerged `general-improvements` branch (`8d01850`).
- **A pixel-ceiling failure is generic.** An exam whose decoded pixels pass
  Cornerstone's maximum (§3) still gets the generic error toast, with no
  mention of its size. That now takes an exam of several GB.
- **Sizing is coarse off Chrome.** Firefox and Safari report no memory, so Auto
  is 2 GB there whatever the computer has.
- **The viewer's own memory isn't counted.** Decoders, the PHI check's workers
  and the page itself take roughly another 1 GB once an exam is open, on top of
  what the panel shows.
- **A kept Cornerstone volume keeps its texture.** It could be released until
  the exam is shown again, which would let the same limit keep more exams, as
  the Native renderer's kept textures are (§2). Not done for Cornerstone.
- **The Graphics tab's timings are the Native renderer's only.** Cornerstone's
  3D viewport isn't timed. Its textures are still counted under 3D textures.
- **Multi-frame files stay whole.** Their other frames decode from the file,
  so tomosynthesis and enhanced multi-frame exams still hold it.
- **A texture is freed late.** Evicting a volume drops its texture when the
  browser next collects garbage, not at once. Measured, graphics memory stays
  level over many evictions.
