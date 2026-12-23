# @panelwave/player — API reference

Everything a host application can import from `@panelwave/player`. The
full manifest format is documented in the schema repo; the reader-facing
behaviour of each feature is on docs.panelwave.org → Player.

Everything listed here is exported from `projects/player/src/public-api.ts`.
Anything not exported there is internal and may change without notice.

## `<pw-player-shell>` — `PlayerShellComponent`

The one component most hosts need. It loads a manifest, renders the current
panel/page/canvas, owns the toolbar and every modal, and turns the manifest's
rules (graph, variables, paywall, tracking) into behaviour.

```html
<pw-player-shell
  [manifestUrl]="'https://cdn.example.com/works/abc/manifest.json'"
  [locale]="'de-DE'"
  [showToolbar]="true"
  [entitlementSnapshot]="snapshot"
  (paywallAction)="onPaywall($event)"
  (panelChange)="onPanel($event)">
</pw-player-shell>
```

### Inputs

| Input | Type | Default | Purpose |
|-------|------|---------|---------|
| `manifest` | `PanelWaveManifest` | — | Manifest object to play. |
| `manifestUrl` | `string` | — | URL to fetch the manifest from (alternative to `manifest`). |
| `locale` | `LocaleCode` | `'en-US'` | Initial UI + content locale; the toolbar can switch it. |
| `initialChapterId` | `string` | — | Start position (chapter). |
| `initialPanelId` | `string` | — | Start position (panel). Without both, the reader's device bookmark is resumed, else the graph entry. |
| `initialVariables` | `Record<string, unknown>` | — | Host-seeded variable values (may seed `readOnly` variables, e.g. a verified age). |
| `autoplay` | `boolean` | `false` | Start in autoplay (the reader's toolbar toggle takes over afterwards). |
| `secondsPerPanel` | `number` | `5` | Autoplay pace. |
| `reducedMotion` | `boolean` | `false` | Force reduced motion (also honours the OS setting). |
| `showToolbar` | `boolean` | `false` | Toolbar visible on load (`T` toggles it). |
| `viewModeOverride` | `'auto' \| 'panel' \| 'canvas' \| 'scroll'` | `'auto'` | Force a view mode; `auto` follows the manifest. `scroll` switches to vertical scroll view and offers it on any screen. |
| `initialViewMode` | `'page' \| 'panel' \| 'scroll'` | — | View to open in (format 1.20 adds `scroll`, used where vertical scroll view is offered). Read on (re)load. |
| `balloonSize` | `'auto' \| 'normal' \| 'large' \| 'extra-large'` | `'auto'` | Balloon size for low-vision readers (format 1.20), panel view on screens that are not phones: `auto` = the reader's choice, else `settings.ui.balloonSizeDefault`; a fixed size hides the reader's switch. See [BALLOON_SIZE.md](BALLOON_SIZE.md). |
| `scrollView` | `'auto' \| 'on' \| 'off'` | `'auto'` | Where vertical scroll view (format 1.20) is offered: `auto` on phones / tablets whose home preset (`mobile-portrait` / `tablet-portrait`) sets `scrollView`; `on` on any screen; `off` never. See [SCROLL_VIEW.md](SCROLL_VIEW.md). |
| `viewPrompt` | `boolean` | `true` | Allow the first-visit sheet (*How do you want to read?*) on phones and tablets. Embeds pass `false`. |
| `entitlementAdapter` | `EntitlementAdapter` | — | Host object answering `hasAccess(panelId)` / `getContext()` / `purchase?()`. Wins over manifest rules. |
| `entitlementSnapshot` | `EntitlementSnapshot` | — | What the reader owns (subscription tier, purchased products, verified age). Enables the manifest's `paywall.rules`. |
| `entitlementEndpoint` | `string` | — | URL returning the snapshot (`{workId}` substituted) when the host prefers the player to fetch it. |
| `readerToken` | `string` | — | Bearer token sent to `entitlementEndpoint`. |
| `chapterScope` | `string` | — | Play only this chapter (its manifest `id` or CMS `chapterId`). Reading starts at its entry (a bookmark or link inside it is honoured), next / previous and page turns stop at its ends, the ToC and thumbnail strip list only it, and every jump out of it (cross-chapter edge, hotspot `goTo`, `navigateToPanel`, `navigateToChapter`) is refused with `navigationAttempt` `{ blocked: 'outside-scope' }`. Autoplay stops at its end; `work_complete` is tracked only when it is the work's last chapter. The cover shows only with `showCover`. An unknown id is a load `error`. Read on (re)load. |
| `pauseAutoplayWhenHidden` | `boolean` | `true` | Suspend autoplay while less than half of the player (or half the viewport, for a taller player) is on screen, or the tab is hidden; resume from the start of the current panel's dwell time when it is back. A page-view video queue that finished meanwhile turns the page on return. |
| `trackingContext` | `Record<string, string \| number \| boolean>` | — | Extra fields of the analytics `session_start` event — the reader app sends `{ embedHost }` (origin of the embedding page) for embeds. Read on (re)load. |
| `imageCacheBudgetMb` | `number` | `100` | Decoded-image cache budget in MB. Each iframe has its own cache, so chapter embeds use a smaller one (32). |
| `loadManifestFonts` | `boolean` | `true` | Register the manifest's `font` catalog items (format 1.17) as `FontFace`s before the first render; downloaded on first use, print renders wait for them (8 s). Off for hosts that serve every font themselves. |
| `showSoundCredits` | `boolean` | `true` | Offer the "Sound credits" sheet — an entry in the settings sheet and at the foot of the contents overlay — when the work's audio catalog items carry an `attribution` (format 1.18). Off for hosts that print these credits themselves; a credit the licence demands (`required: true`, CC BY) must stay reachable for the audience. |
| `themeOverride` | `PwThemeOverride` (`UITheme`) \| `null` | — | Widget theme on top of the manifest's `ui.theme` (format 1.10): fields set here win, e.g. a live theme preview. Applied live. |
| `shareUrl` | `string` | current address + position | Link the share dialog offers; also what the closing page's share buttons share (there without a reading position: `distribution.canonical`, else the page's address without it; always with `?lang=`). |
| `closingHost` | `ClosingHost \| null` | `null` | Closing page (format 1.24): what the host handles itself (`{ support?, newsletter?, feedback? }`); answer each such `closingAction` with `closingResult()`. Every section is a link until the form and checkout modes ship. |

Inputs may change after init: `manifest` / `manifestUrl` reload the work
(position, non-persistent variables, open overlays and autoplay reset),
`entitlementSnapshot` re-evaluates the gates, and `locale`, `viewModeOverride`,
`showToolbar`, `reducedMotion`, `secondsPerPanel` and `autoplay` apply live.

### Outputs

| Output | Payload | When |
|--------|---------|------|
| `ready` | `void` | Manifest loaded and the initial panel is on screen. |
| `panelChange` | `PlayerPanelChangeEvent`: `{ panel: Panel; chapter: Chapter; panelId: string; previousPanelId?: string }` | The current panel changed. `panelId` is the panel's key in `chapter.panels` (`Panel.id` is optional in the format, so don't read it from `panel`); `previousPanelId` is the panel before it, possibly in the previous chapter, and unset for the first panel after a (re)load. Fires once per change, not for a navigation the paywall or age gate blocks. |
| `chapterChange` | `Chapter` | The current chapter changed. |
| `navigationAttempt` | `PlayerNavigationAttempt`: `{ direction: 'next' \| 'previous' \| 'panel'; target?: string; blocked?: 'outside-scope' }` | Before a navigation is resolved (also when it is blocked). `blocked` is set when the target lies outside the `chapterScope`. |
| `autoplayChange` | `boolean` | Autoplay was switched on or off — the reader's toolbar, the `autoplay` input, or by itself at the end of the work (with `chapterScope`: the chapter). Not emitted for an off-screen suspension. |
| `chapterComplete` | `PlayerChapterCompleteEvent`: `{ chapterId, panelId, isLastChapter }` | The reader reached the end of a chapter: an end panel (panel / canvas view) or the chapter's last page on their path (page view). Once per chapter visit; entering another chapter re-arms it. |
| `localeChange` | `LocaleCode` | The reader switched the locale. |
| `variableChange` | `{ key: string; value: unknown }` | A variable value changed. |
| `viewChange` | `PlayerViewChange`: `{ from: ViewMode; to: ViewMode; source: 'prompt' \| 'menu' \| 'link' \| 'host' }` | The view changed: the first-visit sheet, the toolbar's view menu, a link's `view`, or a host input. |
| `cameraChange` | `CameraState` | Canvas view: the camera moved. |
| `paywallAction` | `{ action: PaywallAction; gate: PaywallGate; productId?: string }` | The reader acted on the paywall overlay: `purchase` / `subscribe` (with the chosen product id or tier), `login`, `dismiss`. Checkout belongs to the host; `gate.options` lists what the rule sells. |
| `ageVerified` | `AgeVerificationResult` | The reader answered an age gate. |
| `likeChange` | `{ workId: string; liked: boolean }` | Like toggled (persisted on the device). |
| `bookmarkChange` | `{ workId, chapterId, panelId, bookmarked }` | Bookmark set/cleared (persisted on the device, resumed on load). |
| `widgetEvent` | `WidgetEvent`: `{ type: 'download' \| 'play' \| 'pause' \| 'ended' \| 'open' \| 'close'; layerId; kind; panelId?; assetId? }` | A reader acted on a content widget layer (format 1.10): a download, audio player / video modal playback, the video modal or an iframe shown. Tracked as `download`, `widgetPlay`, `widgetOpen`. |
| `closingAction` | `ClosingActionEvent`: `{ action: 'support' \| 'share' \| 'newsletter' \| 'feedback' \| 'link' \| 'made_with', … }` | The reader acted on the closing page (format 1.24); links have opened already. Tracked as `closing_action`. |
| `error` | `Error` | Load or navigation failure. |

### Methods

`setThemeOverride(theme | null)` — set or clear the live widget theme (the
embed bridge's `setTheme`).

`refreshEntitlements(snapshot?)` — re-check access after the host reports a
completed purchase; drops the paywall when the gated panel is now accessible.

`reload()` — reload the work from the current `manifest` / `manifestUrl`
(also used by the error screen's Retry).

`seedVariable(key, value)` — host-side variable write after load (a live
variable editor, the CMS preview bridge): lands in the definition's declared
scope, may set read-only variables like `initialVariables`, conditional
content reacts at once, `variableChange` fires; the reading position is kept.

`navigateToPanel(chapterId, panelId)` / `hideCover()` / `setAudioEnabled(on)`
/ `onLocaleChange(locale)` — the public hooks the embed bridge
(`docs/EMBED_PROTOCOL.md`) drives.

`openSoundCredits()` / `closeSoundCredits()` — open or close the "Sound
credits" sheet (format 1.18); the first call fetches its chunk. For hosts
that hide the player's entries (`showSoundCredits: false`) and offer the
sheet from a menu of their own. Does nothing for a work without credits;
`hasSoundCredits`, `soundCreditsOffered` and `soundCreditsOpen` tell the state.

`openClosingPage()` / `closeClosingPage()` / `closingResult(result)` — the
closing page (format 1.24). `openClosingPage()` lays it over the current
panel as Next at the end of the work does (the CMS preview shows it while it
is edited) and returns whether it opened: not in scroll view, on the cover,
on stage or for a work without one. `closingResult({ action, ok, message? })`
is the host's answer to an action it handles (`closingHost`). `closing`,
`closingOffered` and `closingOpen` tell the state.

### Device-local state

The shell keeps three keys in `localStorage`: `pw-preferences` (toggles the
reader set explicitly), `pw-social` (per-work like + bookmark) and
`pw-age-verified`. All are optional — the player works without storage.

### Several players on one page

Every service is `providedIn: 'root'`, so **one Angular application runs one
`<pw-player-shell>`**: two shells in the same app would share the manifest,
the current panel, the audio context, the tracking session and the keyboard
handler. To show several chapters of a work on one page, give each its own
iframe (the reader or standalone page with `?embed=1&chapter=…`) — the
embed loader does exactly that; see
[MULTI_CHAPTER_EMBED.md](MULTI_CHAPTER_EMBED.md).

## Embed bridge

`PlayerEmbedBridge` (with `EmbedStateService` and the protocol types /
helpers of `embed-protocol.ts`) is the player side of the iframe
`postMessage` protocol — see [EMBED_PROTOCOL.md](EMBED_PROTOCOL.md).

```ts
const bridge = inject(PlayerEmbedBridge);
bridge.connect({
  hostOrigin: 'https://course.example',              // the only origin it talks to
  handlers: { setOptions: (o) => { /* update the inputs you bind */ } },
});
bridge.attach(shell);                                 // once the shell exists
bridge.disconnect();                                  // on destroy
```

## Other components

| Component | Selector | Purpose |
|-----------|----------|---------|
| `SpeechBubblesComponent` | `pw-speech-bubbles` | Renders a panel's bubbles with the ComicBalloon SVG engine. Timed bubbles (`showAtMs`, format 1.10) wait on the clock of an enclosing `pwBubbleClock`; without one every bubble shows at once. |
| `BubbleClockDirective` | `[pwBubbleClock]` | The clock timed bubbles wait on, one per panel host: inputs `pwBubbleClock` (the panel), `pwBubbleClockKey` (a change restarts it), `pwBubbleClockReducedMotion`, `pwBubbleClockStatic`. Starts with the panel's video (`playing`) or when the panel is shown; exposes `clock` (`BubbleClock`: `state`, `elapsed()`, `changes$`). |
| `HotspotsOverlayComponent` | `pw-hotspots-overlay` | Interactive hotspot shapes (all five actions). |
| `VideoLayerComponent` | `pw-video-layer` | Video layer with play/start modes, sequencing hooks. |
| `PaywallOverlayComponent` | `pw-paywall-overlay` | Purchase / subscription gate UI (`gate`, `visible`; `action`, `close`). |
| `AgeGateComponent` | `pw-age-gate` | Birth-date age check (`minimumAge`, `allowDismiss`; `verify`, `close`). |
| `BranchChooserComponent` | `pw-branch-chooser` | Lists selectable outgoing edges (`choices`; `choose`, `close`). |
| `ActionModalComponent` | `pw-action-modal` | Localized title + text dialog (hotspot `openModal`). |
| `PluginSandboxComponent` | `pw-plugin-sandbox` | Sandboxed iframe host for plugin layers. |
| `PwIconComponent` | `pw-icon` | Inline Lucide icon by name. |
| `StageComponent` | `pw-stage` | Stage mode for live readings: the shell's inputs plus `stage` (`StageOptions \| boolean`); outputs `stageStart`, `stageStep`, `stageEnd`, `stageExit`, `locationChange`. Loads the show (`pw-stage-show`) as a chunk of its own; `show` gives it once loaded. See [STAGE_MODE.md](STAGE_MODE.md). |

Every modal follows the same contract: `visible` input, `close` output,
Escape and backdrop click close it.

### Loaded on demand

Three parts of the library are chunks of their own, reached through a loader
instead of an export, so a host's bundler keeps them out of its first load:

| Loader | Gives | Fetched |
|--------|-------|---------|
| `loadSfxEngine()` | `SfxEngine`: the lettering engine of sound effects (`resolveSfxStyle`, `layoutSfx`, `sfxPaintToSvg`, …) for hosts that draw them themselves | by the player when a manifest with a `sfx` layer is loaded |
| `loadSoundCredits()` | `SoundCreditsKit`: `soundCredits(manifest)` (the `SoundCredit[]` the sheet lists: audio catalog items with an `attribution`, required credits first), `licenseLabel(id)` and `SoundCreditsComponent` (`pw-sound-credits`: input `credits`, output `close`) | when a reader opens the "Sound credits" sheet |
| `loadStage()` | `StageKit`: the stage show and its parts — `StageShowComponent`, `StageStartComponent`, `StageEndCardComponent`, `StagePresenterComponent`, the per-stage services (`StageController`, `StagePreloader`, `StageKeepAwake`, `StageSoundTestService`, `StageLink`), the memory of the presenter's choices, the stage texts and the two-window protocol helpers ([STAGE_MODE.md](STAGE_MODE.md#your-own-stage-chrome-loadstage)) | by `pw-stage` when it is rendered |

`manifestHasSoundCredits(manifest)` and `isCreditedSound(item)` are part of
the main bundle and answer without loading anything.

The closing page (format 1.24, `pw-closing-page`) is a chunk too, without a
loader: the shell renders it in a `@defer` block when the reader gets to it
(scroll view: when the end of the strip comes near). `closingHasContent(closing)`
and `manifestClosing(manifest)` are part of the main bundle.

## Services

All services are `providedIn: 'root'` unless noted.

| Service | What it owns |
|---------|--------------|
| `ManifestService` | Loading (`loadManifestFromUrl`, `loadManifestFromObject`), indexes, `getManifest()`, `getChapter()`. |
| `FlowEngineService` | Graph traversal: `getNextPanel`, `getPreviousPanels`, `getEntry`, `findPath`, reachability, edge transitions and camera moves. |
| `VariableStoreService` | Variables in five scopes, definitions, `applyMutations`, `createContext` for JSON Logic. |
| `PaywallService` | Manifest `paywall.rules` evaluation: `evaluate`, `canAccess`, `gateFor(panelId, locale?)`, `ruleFor`, snapshot. Buy / Subscribe options (`purchaseOptions`) are labelled from `paywall.products` (format 1.6) in the given locale, falling back to the rule's name / price. |
| `EntitlementService` | Adapter-based entitlement (legacy path, used when a host adapter is set). |
| `PlayerStateService` | Current panel/chapter/locale, reader preferences (`preferences$`, `updatePreference`). |
| `TrackingService` | `track(type, data)`, consent + whitelist, endpoint batching. |
| `AudioEngineService` | WebAudio buses (music/sfx/voiceover), master/role mute, fades. |
| `BubbleVoiceService` | Speaks the balloons' lines (`audioAssetId`, format 1.12) as they appear, one after another, in the reader's language; `setEnabled()` is the Voices toggle, `replay(bubble)` a tap on a balloon. |
| `PanelDescriptionService` | Speaks a panel's description (`accessibility.audioAssetId`, format 1.19) when the reader enters it, before the panel clock starts; `setEnabled()` is the Describe-panels toggle, `setCurrentPanel()` names the panel to describe. The playback loads on demand. |
| `PanelAudioService` | Plays `panel.audio` tracks on enter/leave (internal, not exported). |
| `VideoControllerService` | Single-active-video policy, play/pause state. |
| `VisibilityService` | IntersectionObserver-based panel visibility (page view). |
| `PreloadService` | Prefetch queue with priorities and network awareness. |
| `ImageCacheService` | Decoded image cache with a memory budget. |
| `HotspotActionService` | Executes hotspot actions, returns UI effects. |
| `PluginHostService` | Message bus for sandboxed plugins. |
| `ExportService` | PDF/EDL/JSON export helpers from a manifest. |
| `TranslationService` | UI string translation (ngx-translate wrapper). |
| `UserGestureService` | Tracks the first user gesture (autoplay policies). |
| `CanvasCameraService` | Canvas-view camera state (provided by the shell). |
| `StageContextService` | Stage mode: the settings (`configure`, `settings`) and the presenter's live toggles (`live`, `changes$`, `toggle`, `set`); `provideStageContext()` provides it per shell / stage. The pure helpers of stage mode — `parseStageOptions`, `normalizeStageOptions`, `buildStageSteps`, `stageRangeSteps`, `stageRangeReport`, `stagePreloadPlan`, … — are exports of the main bundle too ([STAGE_MODE.md](STAGE_MODE.md)). |

## Types

`export * from './lib/types'` — every manifest interface (`PanelWaveManifest`,
`Chapter`, `Page`, `Panel`, `Layer` kinds, `Edge`, `Graph`, `Hotspot`,
`SpeechBubble`, `PaywallRule`, `VariableDefinition`, …), the entitlement types
(`EntitlementSnapshot`, `PaywallGate`, `EntitlementAdapter`) and player events
(`PlayerPanelChangeEvent` is the `panelChange` payload).
The interfaces mirror `@panelwave/types` for schema 1.5.

## Versioning

Semver on the library. Inputs, outputs, exported services and their public
methods are the API surface; template class names are not (style hooks are
the CSS custom properties documented on the docs site).
