# Stage mode (live readings)

Stage mode shows a work as a display for a live reading. The artist reads
on stage, the work runs on a projector behind them, and a clicker steps
through panels or pages. On stage:

- balloons and reader UI are off;
- music and sound effects play;
- authored camera moves and a slow automatic drift give the pictures a little life.

It is a mode of the open-source player. It runs in any host that renders
`pw-stage`: the reader app, the standalone package (offline, from disk) and
the demo / CMS preview page.

The design and the decisions behind it are in the PanelWave technical concept
*Stage mode — a display mode for live readings*, in the internal docs. This
file describes the library.

- [Quick start](#quick-start)
- [Options](#options)
- [What the stage shows](#what-the-stage-shows)
- [Steps and input](#steps-and-input)
- [Motion](#motion)
- [Sound](#sound)
- [Start screen, preload, cover, end card](#start-screen-preload-cover-end-card)
- [Two windows: the presenter window](#two-windows-the-presenter-window)
- [Hosts](#hosts)
- [Your own stage chrome: `loadStage()`](#your-own-stage-chrome-loadstage)
- [Format](#format)
- [Tests](#tests)

## Quick start

```html
<pw-stage
  [manifest]="manifest"
  [stage]="{ steps: 'pages' }"
  (stageStep)="onStep($event)"
  (stageExit)="backToReader()" />
```

`pw-stage` (`StageComponent`) is small. The show around the shell
(`pw-stage-show`, with the start screen, curtain, cover, end card, input
controller, preloader, keep-awake guards and sound test) is a chunk of its
own. `pw-stage` loads that chunk when it is rendered, so a reader who never
opens a reading never downloads it (about 120 kB). The consumer smoke test
(`npm run smoke:consumer -- --angular 21`) checks that the chunk stays lazy.

**Inputs** are passed through to the shell:

- `manifest` / `manifestUrl`, `locale`;
- `entitlementAdapter` / `entitlementSnapshot` / `entitlementEndpoint`, `readerToken`;
- `initialChapterId` / `initialPageId` / `initialPanelId`, `chapterScope`;
- `imageCacheBudgetMb`, `themeOverride`;
- `stage` (`StageOptions | boolean | null`, default `true`).

**Outputs:**

| Output | When |
|--------|------|
| `ready` | The work is loaded and the start screen is up. |
| `stageStart` | The presenter pressed Start. |
| `stageStep` | Every step: `StageStepEvent` = `StageStep` (`kind: 'panel' \| 'page'`, `chapterId`, `pageId?`, `panelId`) + `index` / `total` in the reading's step list. |
| `stageEnd` | The end card is up. |
| `stageExit` | The presenter left the show (`Escape` twice, or Escape on the start screen). The host decides what follows (the reader app goes back to the reader at the position). |
| `locationChange` | As the shell's, so an address bar can follow the reading. |
| `error` | As the shell's. |

`stage.show` is the loaded `StageShowComponent` (null until the chunk is
there). It exposes the controller (`show.controller`), the live state
(`show.context`) and the sound test (`show.testSound()`), for hosts and tests.

The low-level way in is the shell's `stage` input
(`<pw-player-shell [stage]="…">`). It puts the shell on stage without any
chrome; hosts that bring their own use it together with `loadStage()`.

## Options

`StageOptions`; every key is optional. `normalizeStageOptions()` fills in
the defaults (`StageSettings`).

| Option | Default | Meaning |
|--------|---------|---------|
| `steps` | `'panels'` | One click = one panel, one page (`'pages'`), or the page and then its panels (`'page-then-panels'`). |
| `pageFormat` | `'auto'` | Which page format a page step shows. |
| `balloons` | `false` | Balloons and captions (live toggle `L`). |
| `sfxLettering` | `true` | Sound-effect lettering (`K`); hidden lettering still plays its sound. |
| `sfxCue` | `'timed'` | `'click'`: a panel's sound effects wait for clicks, one per click, before the next panel. Object options only, no URL parameter. |
| `descriptions` | `false` | Inclusive reading: speak the recorded panel descriptions (`D`). |
| `motion` | `'full'` (`'calm'` when the OS asks for less motion) | `'calm'` turns moving transitions into fades and drifts less; `'none'` cuts and holds still. |
| `drift` | `true` | The automatic camera move on panels without an authored one. |
| `transition` | fade, 600 ms, ease-in-out | Fallback where neither the edge nor the format has one (`DEFAULT_STAGE_TRANSITION`). |
| `music` | `{ volume: 1, onEnd: 'loop' }` | Music volume; whether the music loops or falls silent at the end of its track. |
| `surround` | `'black'` | The letterbox area; `'page'` uses the work's page colour. |
| `range` | whole work | `{ from?, to? }`, each a `StageRef` (`{ pageId }`, `{ panelId }`, `{ chapterId }` or `{ id }`). Without `from`, the reading starts where the player opened (deep link, chapter). |
| `startScreen` | `true` | `false` starts at once (practice, tests). |
| `endCard` | `{}` | `{ url?, label? }`: the end card's QR code and its label; `false` leaves the end card out (a black stage). |
| `loop` | `false` | Booth loop: autoplay on, restart at the end, no end card. |
| `role` | `'single'` | `'stage'` / `'presenter'` in a two-window reading (see below). |
| `presenter` | `true` | Offer two screens (the presenter window). `false` where a second window could not load the work by itself, e.g. a framed page that gets its manifest over the embed bridge. |

**`parseStageOptions(source)`** reads options from a host config (`true` or
an object) or from a URL (`URLSearchParams` or a query string). Unknown keys
and bad values are dropped, not thrown. The URL keys are:

- `stage=1` (required; `stage=0` turns a config's stage off);
- `steps=panels|pages|page-then-panels`;
- `to=<page or panel id>` (the last step);
- `motion=full|calm|none`;
- `loop=1`;
- `role=stage|presenter`.

The first step comes from the player's usual `?page=` / `?panel=`.

The presenter's choices on the start screen are remembered per work on the
device, in `localStorage` under `pw-stage:v1:<workId>`: step mode, page
format, motion, drift, transition, sound-effect cue, descriptions, music at
the end, surround and loop, plus the music volume. A practice run and the show then start the same way. Options a host
gives count as initial values the first time.

## What the stage shows

While `stage` is set, the shell applies these rules. A "toggle" is a live
switch for the presenter (`StageContextService.live`), never saved.

| Element | On stage | Toggle |
|---|---|---|
| Balloons, captions | hidden | `L` |
| Sound-effect lettering | shown | `K` |
| Text, image and video layers, panel borders | shown | — |
| Balloon voices | muted | — |
| Spoken panel descriptions | muted, spoken on panel enter with inclusive reading on | `D` |
| Music, ambience, sound effects | on | `M` music + ambience, `Shift+M` everything |
| Footnote marks, hotspot overlay, content widgets, toolbar, HUD, thumbnail strip, wave button, reader badge, toasts | hidden / off | — |
| Branch choices | the stage chooser: options as numbered buttons, digits choose | — |
| Locked panels, age gate | checked on the start screen before Start; a range with locked panels does not start (`stageRangeReport`) | — |
| Mouse cursor | hidden after 2 s without movement | — |

Lettering painted into the image cannot be hidden.

## Steps and input

`buildStageSteps(manifest, { mode, pageFormat })` lists the steps of a work.
They follow the graph's default path; at a decision the stage stops at the
chooser. `stageRangeSteps` cuts them to the range.

The `StageController` turns clicker, keyboard, pointer and touch into steps:

| Keys | Action |
|------|--------|
| `PageDown`, `→`, `↓`, `Space`, `Enter`, `N`; click; tap; swipe left | next |
| `PageUp`, `←`, `↑`, `Backspace`, `P`; right click; a tap on the left third; swipe right | previous |
| `B`, `.` | curtain (black; the next key only lifts it) |
| `C` | cover card |
| `L` / `K` / `D` | balloons / lettering / descriptions |
| `M` / `Shift+M` | mute music / all sound |
| `-` / `+` | music volume ± 10 % |
| `A` | autoplay |
| `V` | step mode: panels → page then panels → pages |
| digits, then `Enter` | jump to that page (the digits expire after 2 s) |
| `Home` / `End` | first / last step of the range |
| `F`, `F5` | fullscreen |
| `S` | two screens: the presenter window (start screen; listed in the keys only where offered) |
| `?`, `H` | the key sheet — in the presenter console only, never on the stage (the controller emits a `help` event a host may use; the start screen lists the keys) |
| `Escape` | closes an open chooser; otherwise asks once ("Press Esc again", 3 s), the second Escape leaves |

These are the keys that common clickers send (Logitech R-series: `PageDown` /
`PageUp`, `B` or `.`, `F5` / `Escape`). Other input rules:

- A second step within 250 ms is dropped (a clicker double fire).
- A held key does not repeat steps.
- A click during a transition finishes the transition instead of moving on.

## Motion

- **Authored camera moves** (`PanelAnimations` start/end viewport rects) play as in the reader, then hold.
- **Drift** (`stage-drift.ts`): a slow push-in or pull-back for panels without a camera move of their own:
  - 92 % of the panel, 95 % with *Calm*, eased out over 24 s, then it holds;
  - centred on the panel's focus rect or one of five anchors, seeded by the panel id (practice and show look the same);
  - not applied to panels flagged `x-stage-still`, video panels, page view, canvas view, small panels, or with motion *None*.
- **Transitions:**
  - the authored transition plays (edge, else the format default);
  - where none is set, or it is `none` / `cut`, the stage transition plays instead (`stageTransitionFor`);
  - *Calm* turns moving transitions into a fade of the same length; *None* cuts.
  - Switching between page and panel view fades.

## Sound

- **Music, ambience and sound effects play** as authored; voices are muted.
- **Music** keeps looping while the reading is in its range (`music.onEnd: 'loop'`).
- **The curtain** ducks music to 20 %.
- **The end card** fades music out over 3 s.
- **Sound effects** play with their panel (`sfxCue: 'timed'`) or on click (`'click'`).
- **The sound test** on the start screen plays the first music track of the range, or a 2 s tone when there is none, on the music bus for up to 8 s and shows the output level. The room volume is set before Start.
- **Volume.** Music volume is a live control (`-` / `+`, the console's sliders) and is remembered per work.
- **The Start button** is the user gesture that unlocks audio.

## Start screen, preload, cover, end card

**Start screen** (`pw-stage-start`). It shows:

- the title, creators and range;
- the checks: locked panels, age gate, content warnings, interactions the stage skips;
- the choices;
- the sound test;
- the preload progress;
- *Use two screens* where it is possible, with a line that says which window is which.

Nothing of the work is drawn or heard under it, and keys do not step until
Start. *Show cover only* (`C`) puts up the cover card while the room fills.
Next, or a click, then starts the reading.

**Preload** (`StagePreloader`, `stagePreloadPlan`). Before Start it walks
the range in step order and fetches:

- each image at the variant for the stage's pixel width;
- video posters;
- every audio file;
- the manifest's fonts.

Images and audio are held as blobs (`HeldAssetsService`, read by
`AssetUrlService.resolve` and the audio engine), so neither the image cache
nor an expired signed URL forces a refetch mid-show. The budget is 600 MB
(`STAGE_PRELOAD_BUDGET_BYTES`), with 4 fetches at a time. Beyond the budget
it holds what fits in step order; as the reading advances it drops what lies
more than two steps behind and fetches ahead. Videos stream. The start screen says *Ready. From here on the
reading does not need the network.*

**Curtain** (`B`): black, music ducked. **Cover** (`C`): the cover card.

**End card** (`pw-stage-end-card`) after the last step:

- the title and creators;
- a QR code to `endCard.url`;
- the sound credits;
- *Made with PanelWave*.

Previous goes back into the story.

**Keep-awake** (`StageKeepAwake`): a screen wake lock during the reading,
and a leave guard (`beforeunload`).

## Two windows: the presenter window

With two screens (laptop and projector set to *extend*), the reading runs in
two windows of the same page:

- the **stage window** on the projector: fullscreen, it makes the sound;
- the **presenter console** on the laptop.

*Use two screens* on the start screen, or `S`, opens the stage window and
turns the first window into the console: the window the presenter clicked in
stays on the laptop and shows the text. Up to 2.8.0 the button read *Open
presenter window*, which made people put the new window, the stage, in front
of themselves.

**Roles** (`StageOptions.role`):

- **`single`** (default): one window, the whole reading.
- **`stage`:** opened by the console with `window.open(stageWindowUrl(location.href), 'pw-stage', 'popup')`. The URL is the page as it is, plus `stage=1&role=stage`. A `stage` window without an opener (a bookmark, its console closed) reads alone as `single`.
- **`presenter`:** the console (`pw-stage-presenter`). It runs no shell at all: it reads the manifest for the text and the stills, and shows what the stage window reports.

**The console shows:**

- **The text to read** (`stageStepScript`, `utils/stage-script.ts`):
  - the step's captions and balloons in speaking order (by time, then order);
  - each with its speaker (the balloon's character) and a manner word: *whispers*, *shouts* or *thinks*, from the balloon type the cascade gives (bubble → preset → character → work default);
  - sound effects as stage directions; the first lines of the next step, dimmed;
  - text in the stage locale with fallback.
- **The panel description** above the text, with inclusive reading on.
- **A still of the next step:** the reader's thumbnail rule; a page step is drawn from its placements.
- **The clock:** elapsed time since Start and the time of day. An optional target in minutes turns it amber in the last two minutes and red after.
- **Controls:**
  - every stage key, as a button and on the keyboard;
  - music and sound-effect sliders;
  - a jump list (`J`) and the key sheet (`?`);
  - the work's sound credits, when it has any;
  - `Ctrl +` / `Ctrl −` for the text size.

**Placement.** Where the Window Management API is permitted
(`getScreenDetails()`, Chromium), `StageLink.placeStage()` moves the stage
window to the other screen. Elsewhere the console asks the presenter to drag
it there, and warns when only one screen is connected. The stage window
shows the cover until the console starts. One click in it arms sound and
fullscreen; the console says so until the stage reports `audio: 'armed'`.

**Channel** (`StageLink`, a per-stage service; the protocol in
`utils/stage-link.ts`):

- `postMessage` on the window reference only: the stage talks to `window.opener`, the console to the window `window.open` returned.
- Origin-checked. `file://` pages have the opaque origin `null`: the source window is checked, and the target origin is `*`.
- There is **no `BroadcastChannel`**: WebKit does not deliver it between `file://` windows, and the offline package runs from `file://`.

**Protocol v1.** Messages are
`{ v: 1, from, seq, workId, t, … }`. A window ignores its own messages,
other works' messages, and repeated or out-of-order ones (`seq`).

| `t` | From | Carries |
|-----|------|---------|
| `hello` | both | the role; a stage answers with its state |
| `ping` | both | heartbeat, every second (`STAGE_LINK_HEARTBEAT_MS`) |
| `bye` | both | the window leaves the link |
| `cmd` | console | a `StageCommand` (below) |
| `state` | stage | a `StageLinkState` (below) |

The `StageCommand` types (`cmd`):

- `start`, `next`, `previous`, `home`, `end`;
- `page { n }`, `step { index }`, `choose { n }`;
- `toggle { key }`, `volume { music?, sfx? }`, `stepMode`, `fullscreen`;
- `configure { choices, from? }`: the console's start-screen choices and range start, sent to the first stage window once.

`StageLinkState` holds:

- `phase`: `loading` / `waiting` / `reading` / `ended`;
- `steps`, `mode`, `index`, `position`;
- `live`: the toggles and volumes;
- `audio`: `armed` / `blocked` / `unknown`;
- `progress`: the preload;
- `choices`: the open chooser's labels;
- `blocked`: Start is refused;
- `fullscreen`, `startedAt`.

**The stage window is the single executor.** Every key and click in either
window becomes a command that the stage runs as its own input. Before
Start, it runs only `start`, `configure`, `volume`, `fullscreen` and the
view toggles, so nothing moves the story under the cover. The stage
publishes its state:

- after every change, batched in a microtask;
- when a new console says hello;
- on the heartbeat, when sound or fullscreen changed.

**Lost and found:**

- **The partner is lost** after a `bye`, when its window closes, or after 4 s without a message once connected (`STAGE_LINK_LOST_MS`). A console waits for a stage window that is still loading for as long as that window is open.
- **On the console:**
  - it shows the loss and offers to open the stage window again;
  - its address bar follows the stage (`locationChange`), so the new window opens where the reading stands.
- **The stage window** goes on with its own keys and clicks.
- **A reloaded console** comes back as a single window and listens (`StageLink.watch`). The stage window still holds its reference, so its next heartbeat finds the console, which becomes the console again.

The heartbeat and the console's clock run outside the Angular zone, so a
zone-based host app stays stable.

**Not offered:**

- inside a frame (`window.top !== window.self`: e.g. the CMS preview), since there is no address the stage window could open;
- where the host sets `presenter: false`. The demo app does this for stage options that arrive over the embed bridge in a frame (the CMS preview).

**From a host's window** (the CMS practice window, player 2.9.0): the page got the work over the embed bridge, so the stage window cannot load it by itself. The page answers the stage window's `pw:hello` with the work it holds, in the stage role (EMBED_PROTOCOL.md → "Two screens from a host's window").

A single mirrored screen stays fully supported: the artist reads from the
book.

## Hosts

- **Reader app** (`projects/reader`):
  - stage options from the URL (`stage`, `steps`, `to`, `motion`, `loop`, `role`) or the reader server's injected config;
  - the end card links the work's canonical URL (none on review links);
  - `Escape` twice goes back to the reader at the position.
- **Standalone package** (`projects/standalone`):
  - `PANELWAVE_CONFIG.stage` or `?stage=1`, see [STANDALONE.md](STANDALONE.md#stage-mode-live-readings);
  - the CMS export writes a `stage.html` into the package; its end card links the work's public reader URL when the work was published at export time;
  - everything is in the package, so a reading runs offline from disk, also with the presenter window.
- **Demo / embed bridge:**
  - pages that announce the `stage` capability take `stage` in `config` and `setOptions`, see [EMBED_PROTOCOL.md](EMBED_PROTOCOL.md#stage-mode-live-readings);
  - the demo app's dev tools have a *Stage* switch;
  - `?stage=1` opens it on stage.

## Your own stage chrome: `loadStage()`

`loadStage(): Promise<StageKit>` loads the stage chunk and gives its parts:

- **Components:**
  - `StageShowComponent` (what `pw-stage` renders);
  - `StageStartComponent`, `StageEndCardComponent` and `StagePresenterComponent` (presentational).
- **Services to provide per stage:** `StageController`, `StagePreloader`, `StageKeepAwake`, `StageSoundTestService`, `StageLink`, and `STAGE_LINK_WINDOW` (the window the link lives in; tests give a stand-in).
- **The memory of the choices:** `loadStageMemory`, `saveStageMemory`, `stageChoicesOf`, `applyStageChoices`.
- **The texts:** `stageText`, `STAGE_TEXT_EN` (the `stage.*` keys in English, the fallback without translations).
- **The sound-test tone.**
- **The two-window protocol:** parsers, `stageWindowUrl`, `stageWindowFeatures`, constants.
- **The script helpers:** `stageStepScript`, `stagePanelScript`, `stageStepDescriptions`, `stageBalloonType`.

The classes come only through the kit. A class the public API exports by
name, even as a type, is listed by the typings as a value, and the main
bundle does not have it. For the same reason the chunk itself imports
nothing from the library that `public-api.ts` does not export.

The main bundle exports what the shell and hosts need without loading the
chunk:

- `StageContextService` / `provideStageContext` (the live state);
- `parseStageOptions`, `normalizeStageOptions`, `stageTransitionFor`;
- `buildStageSteps`, `resolveStageRef`, `stageRangeSteps`, `stageStepIndex`, `stageSfxCues`;
- `stageRangeReport` (can the range start, and why not);
- `stagePreloadPlan`, `stageSoundTestSource`, `stageHotspotChoices`, `stageSkippedInteractions`;
- the types, including the protocol's `StageCommand`, `StageLinkState` and `StageLinkMessage`.

## Format

There is no format change. The only stage data in a work is the panel
extension flag `x-stage-still: true` (*Hold still on stage* in the CMS),
which turns the drift off for that panel. The format allows `x-` fields on
panels.

## Tests

- **Karma** (`ng test player`):
  - one spec per stage file in `utils/` and `services/`;
  - `components/stage/*.spec.ts`: the show with a real shell, start screen, end card, presenter console, and the two-window roles with a fake `STAGE_LINK_WINDOW`.
- **Playwright** (demo app):
  - `e2e/stage.spec.ts` and `e2e/mobile.stage.spec.ts`, which run on chromium and mobile;
  - `e2e/stage-two-windows.spec.ts`: console and stage window in one browser context, with the stubs on the context. It runs on chromium, firefox and webkit; mobile skips it.
  - Helpers are in `e2e/helpers/stage.ts`. Wait until a step has landed and its transition has run out before the next key (bounce guard, and a click that finishes a transition).
- **Consumer smoke:** `scripts/consumer-smoke.mjs` builds a fresh Angular app against the packed library. It checks that `pw-stage` renders and that the stage chunk is lazy.
