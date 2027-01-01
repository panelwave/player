# PanelWave Player

**Open-source Angular library** for rendering interactive graphic novels in the PanelWave JSON format. High-performance, accessible, and extensible player with graph-based navigation, multilingual support, and plugin system.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Angular](https://img.shields.io/badge/Angular-21%20%7C%2022-red)](https://angular.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue)](https://www.typescriptlang.org/)
[![Format](https://img.shields.io/badge/format-1.14-blue)](https://panelwave.org/schema/1.0/panelwave.schema.json)
[![npm](https://img.shields.io/npm/v/@panelwave/player.svg)](https://www.npmjs.com/package/@panelwave/player)
[![ci](https://github.com/panelwave/player/actions/workflows/ci.yml/badge.svg)](https://github.com/panelwave/player/actions/workflows/ci.yml)

> **Documentation:** [docs.panelwave.org/player/overview](https://docs.panelwave.org/player/overview) · **Live demo:** [read.panelwave.org](https://read.panelwave.org/peoplegraphics/47c9ebf3-6f56-4a4d-a75c-fe8c060df192) · **Demo app:** [panelwave.github.io/player](https://panelwave.github.io/player/) · **npm:** [@panelwave/player](https://www.npmjs.com/package/@panelwave/player)

---

## 🎯 Overview

PanelWave Player is an **Angular library (21 and 22)** that renders interactive graphic novels using the open **PanelWave JSON format** (up to format **1.14**). It provides a complete, production-ready player with advanced features:

- **📖 Graph-Based Navigation** - Non-linear storytelling with conditional branching
- **🗺️ Three View Modes** - Authored **page view** (one page sequence per output format), classic **panel view**, and an **infinite-canvas view** with camera pan/zoom (`CanvasStageComponent`, format 1.4)
- **🎞️ Video Panels** - Sequenced video layers with per-work/per-panel playback config (format 1.1)
- **🌍 Multilingual Support** - Runtime language switching with localized text, artwork and audio
- **🗣️ Spoken Lines** - Per-language voice lines on speech balloons with a reader-facing **Voices** toggle (format 1.12)
- **♿ Accessibility First** - WCAG 2.1 AA compliance, keyboard navigation, screen reader support
- **🎮 Interactive Layers** - Hotspots, speech bubbles (9 balloon types with SVG rendering), content widgets, variants, panel animations
- **🔌 Plugin System** - Sandboxed plugin layers with a host message bus (360° viewer, mega-zoom, mini-games)
- **💰 Monetization Ready** - Manifest-driven paywall and age gates with an entitlement snapshot or adapter
- **🎨 Media Rich** - Image caching (responsive variant ladder), WebAudio mixing, timeline music, video playback, preloading
- **📦 Embeddable** - Self-hosting standalone package, chapter embeds and an iframe embed bridge
- **📊 Analytics** - Tracking service with event hooks

---

## 🚀 Quick Start

### Installation

```bash
npm install @panelwave/player @ngx-translate/core
```

**Compatibility:** Angular **21 and 22** (`@angular/core` / `@angular/common`
peer range `^21.0.0 || ^22.0.0`; Angular 20 apps stay on `@panelwave/player` 1.x),
`@ngx-translate/core` ^17 or ^18
(register it with `provideTranslateService()`, which both majors have; 18 removed
`TranslateModule`), `rxjs` ^7.8.
The library is built with Angular 21 in partial-compilation mode and linked by
the host's Angular version; CI proves each supported major with a consumer smoke
test (`npm run smoke:consumer -- --angular <major>`, see
[CONTRIBUTING.md](CONTRIBUTING.md)). Zone.js and zoneless apps both work.

### Basic Usage

```typescript
import { Component } from '@angular/core';
import { PlayerShellComponent } from '@panelwave/player';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [PlayerShellComponent],
  template: `<pw-player-shell [manifestUrl]="manifestUrl"></pw-player-shell>`
})
export class AppComponent {
  manifestUrl = 'assets/my-story/panelwave.json';
}
```

Relative asset references resolve against the manifest's `assets.base` (per category, then `mediaBase`) and, failing that, the manifest's own URL — so an unzipped PanelWave work archive (`manifest.json` + `assets/`) plays directly from any static host.

### With Options

All configuration is passed as individual inputs on the shell component (see [Component API](#-component-api) for the full list):

```html
<pw-player-shell
  [manifestUrl]="url"
  locale="de-DE"
  initialChapterId="chapter-1"
  [autoplay]="false"
  [showToolbar]="true"
  viewModeOverride="canvas"
  (ready)="onReady()"
  (panelChange)="onPanelChange($event)"
  (error)="onError($event)">
</pw-player-shell>
```

---

## 🎨 Key Features

### ✅ Core Navigation
- **Graph-Based Flow** - Panels connected by edges with conditions
- **Edge Transitions** - Per-edge transitions rendered in panel view, with inheritance from work-level `outputPresets.defaultTransition` (format 1.2)
- **Decision Trees** - JSON Logic for branching narratives
- **Variables** - 5 scopes (global, chapter, page, session, persistent)
- **History Navigation** - Back/forward with state preservation
- **Keyboard Shortcuts** - Arrow keys, spacebar, hotkeys
- **Shareable Positions** - The reading position is a URL (`?page=<pageId>` / `?panel=<panelId>`): open one with `initialPageId` / `initialPanelId`, follow it with the `locationChange` output (`parseLocationSearch` / `locationUrl` helpers). Page links of both CMS page-id generations (`pg-B1` per chapter, `ch2-pg-B1` per work) resolve
- **Chapter embeds** - `chapterScope` locks a player to one chapter; several players (one iframe each) can sit on one host page with lazy loading and autoplay on scroll ([concept](docs/MULTI_CHAPTER_EMBED.md))
- **Adaptive Toolbar** - The toolbar fits its own width (container queries, so an embedded player counts its own width): labels on large bars, merged Audio button and icon Settings on desktop, icons only on phones, stepping down further only as far as needed on notebooks and longer locales

### ✅ View Modes
- **Page View** - The work's authored pages, one page sequence per output format: `pageFormat: 'auto'` picks the format that suits the screen (phone → `mobile-portrait`, 4K → `bigscreen-landscape`, …) and re-picks on resize. A placement's `vx`/`vy`/`vw`/`vh` frame crops the panel's artwork on every screen size, and the artwork may extend past the page behind a fixed frame (format 1.13). Readers switch between page and panel view in the toolbar; `initialViewMode` picks the start
- **Panel View** - Classic one-panel-at-a-time reading with transitions
- **Balloon Size** (format 1.20) - Low-vision readers on tablets and larger make panel view's balloons Large (18 px lettering) or Extra large (26 px) in Settings or with the toolbar's Aa button; the choice keeps applying. Works set `settings.ui.balloonSizeDefault` / `showBalloonSizeToggle`; input `balloonSize` ([docs/BALLOON_SIZE.md](docs/BALLOON_SIZE.md))
- **Vertical Scroll View** (format 1.20) - Phones (and tablets) read the work as one column of full-width panels, swiped up and down, pictures loading ahead, where the work's `mobile-portrait` / `tablet-portrait` preset sets `scrollView`. A first-visit sheet asks page or scroll; the choice is remembered. Choices, locks, gates and chapter ends become cards in the strip; sound and motion follow the panel the reader settles on. Inputs `scrollView`, `viewPrompt`, `initialViewMode: 'scroll'`, output `viewChange`; the strip loads as a lazy chunk ([docs/SCROLL_VIEW.md](docs/SCROLL_VIEW.md))
- **Panel Borders** (format 1.14) - The line around every panel in page, panel and canvas view and in print: the work's `settings.typography.panel_border_style` (default black, 2, solid), overridden per panel by `Panel.border`. Styles `solid`, `dashed`, `dotted`, `double`, `rough` (hand-inked), `wavy` (dream) and `none`, plus a corner `radius`; thickness 0 = no border. Lengths are px of the page's format frame (A4 794 × 1123, …) and scale with the page; the line lies inside the frame (`pw-panel-border`, geometry synced from the CMS editor)
- **Reading Arrows** (format 1.23) - Arrows from a panel to the next one (`Page.readingArrows`), where the author found the order of a page unclear: in page view, on stage and in print, above the panels and without taking clicks. The target follows from the page's `readingOrder`; on a branching page no arrow shows a path the reader has not chosen. One look per work (`settings.typography.reading_arrow_style`: arrow, chevron or triangle, clean or hand-drawn), at least 14 px long on screen (`pw-reading-arrows`, geometry synced from the CMS editor); the engine is a lazy chunk that only works with reading arrows request, and print renders wait for it
- **Canvas View** - Infinite-canvas spatial mode (format 1.4): panels placed on a 2D stage, camera pan/zoom via `CanvasCameraService`, panel budget culling; select per work/chapter or force via the `viewModeOverride` input

### ✅ Content & Media
- **Layer System** - Image, video, text, audio, plugin layers
- **Content Widgets** (format 1.10) - `download`, `audioPlayer` (waveform + seeking), `videoPlayer` (modal), `scrollText` (safe Markdown) and `iframe` (sandboxed) layers, styled work-wide by `ui.theme` through `--pw-theme-*` custom properties (override them on `pw-player-shell` from host CSS, or use the `themeOverride` input). See [docs/CONTENT_WIDGETS.md](docs/CONTENT_WIDGETS.md)
- **Video Panels** - Sequenced multi-video playback (`VideoSequencerService`) with per-work/per-panel playback defaults (play mode, start mode, muted; format 1.1)
- **Speech Bubbles** - Comic-book balloon rendering (normal, thought, shout, whisper, connector, cut-top variants) with configurable tails, hide-border effects, and per-character/per-bubble style overrides
- **Bold and Italic** (format 1.21) - `**bold**` and `*italic*` in balloon text letter in the balloon font's bold and italic cuts (Ames Bold Italic for bold on Ames Italic); each language carries its own marks ([details](#bold-and-italic-format-121))
- **Text Panels** (format 1.22) - Chapter headings, part dividers, quotes, intertitles, dedications and end titles set as strong typography: a `displayText` layer's words, by role, are fitted to the box each view gives the panel, with placeholders for the chapter number and titles; the typesetting engine is a lazy chunk ([details](#text-panels-format-122))
- **Style Presets** - Work-level `settings.typography.textStyles` / `balloonPresets` referenced via `styleRef` on text layers and speech bubbles (format 1.3)
- **Hotspots** - Interactive areas (rect, circle, polygon; normalized panel-relative geometry) with all five manifest actions: `goTo` (mutations + transition), `setVariables`, `openExtras` (opens the viewer at the item), `openModal` (localized title/content dialog), `pluginEvent`. Conditional visibility via `visibleIf` (JSON Logic), localized labels/ariaLabels, keyboard activation (Tab + Enter/Space at the shape centroid). A reader who returns to a panel sees the option they picked: the selected hotspot gets a blue outline and a check badge plus `aria-pressed` / `aria-current`, derived from the variables its mutations still hold (or, for a plain `goTo`, from the path the reader took; `isHotspotSelected`). Hosts change the colour with `--pw-hotspot-selected` / `--pw-hotspot-on-selected` on `pw-player-shell`. Every click is tracked as `hotspot_click {panelId, chapterId, hotspotId?, x, y, hit}` — clicks that miss all hotspots are recorded with `hit: false` (dead clicks) for the CMS click heatmap. Rendered in panel and page views; render-only in canvas view (taps keep edge navigation)
- **Focus Rects** - In panel view a panel larger than the screen (a landscape panel on a phone) is cropped around its `formatViews[format].minimalFocusRect` instead of its middle; the panel shrinks only when the rect itself does not fit. The rect of the format whose frame is closest to the screen's shape applies
- **Panel Animations** - One animation per panel (`animations`), in every view mode:
  - *Layer keyframes* (`animations.keyframes`, format 1.6): opacity, offset, scale, rotation, blur, brightness, contrast and saturation per layer, with per-keyframe easing
  - *Camera moves* (`animations.startViewportRect` → `endViewportRect`): the panel's artwork — layers, hotspots and speech bubbles together — pans and zooms inside the panel box from one viewport rect to the other. A missing rect is the whole panel; the rect is fitted with a uniform scale, never stretched
  - Both run on one timeline (`durationMs`, optional `loop`). The animation starts when the panel is shown (panel view: it becomes current; page / canvas view: it scrolls into view), pauses off-screen, is clipped by the panel box, and shows the end state without motion under reduced motion. Autoplay waits for a non-looping animation to finish before it advances
- **Variants** - Conditional content based on variables/entitlements
- **Preloading** - Intelligent lookahead with configurable distance
- **Image Cache** - LRU cache with memory budget management
- **Responsive Images** - Selects the best fit from the manifest's variant ladder (e.g. `w640`–`w2560`) per display size
- **Audio Engine** - WebAudio mixer with 5 channels (ambient, music, voiceover, description, SFX)
- **Timeline Audio** - `chapter.sequenceAudio` music and ambience follow the reader at the offset of the panel being entered, keep playing inside their range and fade out on leaving it; `span: 'work'` continues across chapters (`SequenceAudioService`)
- **Spoken Lines** - a balloon's `audioAssetId` plays when the balloon appears, one line after another in reading order, in the reader's language (one `AudioVariant` per `locale`; a line without a take in the reader's language stays silent). The **Voices** toggle (`settings.ui.voicesDefault`, off unless the work sets it) lets readers listen without reading, and a tap on a balloon replays its line (format 1.12)
- **Sound Effects** (format 1.18) - `sfx` layers: a word as display lettering fitted to its box, styled by the work's SFX style sheet, appearing on the panel clock with its sound; the lettering engine loads on demand ([details](#sound-effects-format-118))
- **Sound Credits** (format 1.18) - a sheet that names the sounds whose catalog item carries an `attribution` — author, licence, source — required credits first; reached from Settings and Contents, loaded on demand, switched off by hosts that print the credits themselves ([details](#sound-credits-format-118))
- **Panel Descriptions** (format 1.19) - `Panel.accessibility.alt` is the alt text of the panel's main image; with **Describe panels** on, the panel's spoken description (`accessibility.audioAssetId`) plays when the reader enters it, before its balloons and lines ([details](#panel-descriptions-format-119))
- **Video Controller** - Single active video policy with state management

### ✅ Internationalization
- **Multilingual** - Localized strings with fallback chains
- **Asset Localization** - Per-locale images (format 1.11: image layers, covers, extras and thumbnails show the reader's language version), audio, video, subtitles
- **Runtime Switching** - Change language without reload
- **RTL Support** - Right-to-left language support

### ✅ Accessibility
- **Keyboard Navigation** - Full keyboard control (arrows, tab, shortcuts)
- **Screen Reader** - ARIA labels, live regions, announcements
- **Focus Management** - Trap focus in modals, restore on close
- **Reduced Motion** - Respect `prefers-reduced-motion`
- **High Contrast** - Support for high contrast mode
- **Content Warnings** - Blur overlays with dismiss option
- **Age Gates** - Age verification before mature content
- **Panel Descriptions** - a panel's description (`accessibility.alt`, format 1.19) is the alt text of its main image and the name of its page-view tile; readers can hear it spoken (Describe panels)

### ✅ Monetization & Analytics
- **Paywall System** - Work, chapter, panel-level entitlement checks
- **Entitlement Adapter** - Interface for custom subscription systems
- **Preview Mode** - Blurred/low-res preview for gated content
- **Tracking Service** - Analytics events (panel viewed, choice made, etc.)
- **Progress Tracking** - Resume from last position

### ✅ Plugin System
- **Plugin API** - Register custom components for plugin layers
- **Sandboxed Execution** - Isolated plugin context
- **Event Communication** - Plugin-to-player message bus
- **Sample Plugins** - 360° viewer, mega-zoom, mini-games

---

## 📁 Project Structure

```
panelwave-player/
├── projects/
│   ├── player/                    # Main library (@panelwave/player)
│   │   └── src/lib/
│   │       ├── types/             # TypeScript interfaces (11 files)
│   │       │   ├── manifest.types.ts
│   │       │   ├── panel.types.ts
│   │       │   ├── asset.types.ts
│   │       │   ├── graph.types.ts
│   │       │   ├── variable.types.ts
│   │       │   ├── variant.types.ts
│   │       │   ├── canvas.types.ts       # Infinite-canvas view (format 1.4)
│   │       │   ├── player.types.ts
│   │       │   ├── plugin.types.ts
│   │       │   ├── export.types.ts
│   │       │   └── entitlement.types.ts
│   │       │
│   │       ├── services/          # Core services (26 services)
│   │       │   ├── manifest.service.ts
│   │       │   ├── variable-store.service.ts
│   │       │   ├── flow-engine.service.ts
│   │       │   ├── hotspot-action.service.ts     # goTo / setVariables / modal / extras / plugin actions
│   │       │   ├── paywall.service.ts            # Gate evaluation, purchase options
│   │       │   ├── entitlement.service.ts
│   │       │   ├── image-cache.service.ts
│   │       │   ├── preload.service.ts
│   │       │   ├── asset-url.service.ts
│   │       │   ├── audio-engine.service.ts       # WebAudio mixer (4 buses)
│   │       │   ├── panel-audio.service.ts        # Per-panel sounds
│   │       │   ├── sequence-audio.service.ts     # Timeline music / ambience
│   │       │   ├── bubble-voice.service.ts       # Spoken lines (format 1.12)
│   │       │   ├── video-controller.service.ts
│   │       │   ├── video-sequencer.service.ts    # Sequenced video panels
│   │       │   ├── widget-playback.service.ts    # Content widget playback
│   │       │   ├── canvas-camera.service.ts      # Canvas-view camera
│   │       │   ├── theme.service.ts              # ui.theme → --pw-theme-* properties
│   │       │   ├── print-context.service.ts      # Print / PDF renders
│   │       │   ├── user-gesture.service.ts
│   │       │   ├── visibility.service.ts
│   │       │   ├── tracking.service.ts
│   │       │   ├── plugin-host.service.ts
│   │       │   ├── export.service.ts
│   │       │   ├── translation.service.ts
│   │       │   └── player-state.service.ts
│   │       │
│   │       ├── state/             # PlayerStateService (reading position, mode, preferences)
│   │       ├── entitlement/       # Paywall evaluator, HTTP entitlement adapter
│   │       ├── embed/             # Embed bridge (postMessage protocol v2)
│   │       ├── directives/        # Bubble clock, panel animation, print fit
│   │       │
│   │       ├── components/        # UI components
│   │       │   ├── player-shell/     # Main container (pw-player-shell)
│   │       │   ├── viewport/         # Page- and panel-view renderer
│   │       │   ├── canvas-stage/     # Infinite-canvas renderer
│   │       │   ├── layer-renderer/   # Shared layer rendering
│   │       │   ├── layers/           # Image, video, text, plugin and content-widget layers
│   │       │   ├── overlays/         # Hotspots, speech bubbles, paywall, age gate, …
│   │       │   ├── locked-panel/     # Placeholder for gated panels
│   │       │   ├── toolbar/          # Bottom controls (adaptive)
│   │       │   ├── modals/           # Settings, ToC, language, share, extras, sound credits (a chunk of its own), …
│   │       │   ├── icon/             # Inline Lucide SVG icons (pw-icon)
│   │       │   ├── plugin-sandbox/   # Sandboxed plugin host
│   │       │   └── helpers/          # Shared UI elements
│   │       │
│   │       └── utils/             # Helper functions (selection)
│   │           ├── comic-balloon.ts        # SVG balloon renderer (synced from the CMS)
│   │           ├── balloon-geometry.ts     # Balloon layout (synced from the CMS)
│   │           ├── balloon-config.ts       # Balloon config cascade
│   │           ├── bubble-clock.ts         # Timed balloons (showAtMs)
│   │           ├── bubble-voice-utils.ts   # Voice cues per panel
│   │           ├── placement-frame.ts      # Page placement frames (format 1.13)
│   │           ├── panel-border.ts         # Panel border resolution + shapes (format 1.14, synced from the CMS)
│   │           ├── reading-arrows.ts       # Reading arrows: target, place, shape (format 1.23, synced from the CMS; a lazy chunk)
│   │           ├── reading-arrows-loader.ts # Loads that chunk; ManifestService asks for it, print waits for it
│   │           ├── page-format-utils.ts    # Output format per screen
│   │           ├── reading-order.ts
│   │           ├── branch-visibility.ts    # Page-view placeholders for unchosen branches
│   │           ├── hotspot-selection.ts    # Selected-hotspot state
│   │           ├── player-location.ts      # ?page= / ?panel= URLs
│   │           ├── image-variant-utils.ts  # Responsive / per-language variant selection
│   │           ├── keyframe-animation.ts   # Layer keyframes
│   │           ├── camera-move.ts          # Panel camera moves
│   │           ├── safe-markdown.ts        # scrollText widget rendering
│   │           ├── json-logic-utils.ts
│   │           ├── locale-utils.ts
│   │           └── translation-loader.ts
│   │
│   ├── reader/                    # Public reader app (read.panelwave.org frontend)
│   ├── standalone/                # Self-hosting player page (npm run build:standalone)
│   ├── embed-loader/              # panelwave-embed.js (chapter embeds on a host page)
│   └── demo/                      # Demo application
│       └── src/
│           └── assets/            # Sample manifests
│
├── docs/                          # API reference, embeds, widgets, standalone, balloon sync
├── e2e/                           # Playwright specs
├── scripts/                       # Standalone / embed-loader builds, consumer smoke test
├── CHANGELOG.md
├── angular.json
├── eslint.config.js
├── package.json
├── playwright.config.ts
└── tsconfig.json
```

---

## 🛠️ Technology Stack

### Core
- **Framework:** built with Angular 21 (standalone components); runs on Angular 21 and 22, with Zone.js or zoneless
- **Language:** TypeScript 5.9+ (strict mode)
- **State Management:** RxJS BehaviorSubjects
- **Logic Engine:** json-logic-js (condition evaluation)
- **Icons:** inlined [Lucide](https://lucide.dev) SVGs (ISC) via the `pw-icon` component — **no icon-library dependency**

### Media
- **Audio:** WebAudio API
- **Video:** HTMLVideoElement
- **Images:** createImageBitmap, LRU caching
- **Animations:** CSS3 transforms and transitions

### Internationalization
- **Library:** @ngx-translate/core
- **Loader:** own `TranslateLoader` on `HttpClient` (`utils/translation-loader.ts`); the standalone build bundles the translations
- **UI languages:** `assets/i18n/<lang>.json` in en, de, fr, es, it, pt (Brazilian), nl, pl, ro, hu, tr, uk, el; the player picks the file by the reader's base language and falls back to English. `npm run test:i18n` checks that every file has the keys and placeholders of `en.json` and is bundled into the standalone package

### Development
- **Build:** ng-packagr (library packaging)
- **Testing:** Jasmine (unit), Karma (runner), Playwright (E2E)
- **Linting:** ESLint with Angular rules
- **Formatting:** Prettier

---

## 🪶 Icons

All UI-chrome icons render through a tiny, **dependency-free** inline-SVG component — the player does **not** pull in an icon library, so embedding it adds no extra runtime dependencies (there are no emoji in the UI).

- **Component:** [`PwIconComponent`](projects/player/src/lib/components/icon/pw-icon.component.ts) (selector `pw-icon`, exported from the public API). Glyphs use `stroke="currentColor"` and are sized to `1em`, so they inherit colour and size from the surrounding text and stay vertically centred (no clipping in flex rows).
- **Source:** the SVG markup lives in [`pw-icon.data.ts`](projects/player/src/lib/components/icon/pw-icon.data.ts). Icons are from [Lucide](https://lucide.dev) (ISC License) and inlined — only the glyphs the player UI actually uses are bundled.
- **Usage:** add `PwIconComponent` to a standalone component's `imports`, then `<pw-icon name="lucideSettings" />` (or `[name]="expr"` for dynamic/data-driven icons).
- **Adding an icon:** copy the Lucide SVG markup into the `PW_ICONS` map in `pw-icon.data.ts`, keyed by its `lucide<Name>` id (browse names at [lucide.dev/icons](https://lucide.dev/icons)). Do **not** add a runtime dependency on an icon package.
- **Kept as-is:** social brand marks (X / Facebook / Reddit — Lucide has no brand icons) and `<kbd>` keyboard-key labels.

---

## 🔤 Balloon Fonts

Speech balloons render with real comic lettering fonts. The **open-licensed set**
(from Google Fonts: ten families under SIL OFL 1.1 — Bangers, Comic Neue, Caveat,
Anton and six more — and four under Apache License 2.0: Coming Soon, Luckiest Guy,
Permanent Marker, Rock Salt) ships with the package under `assets/fonts/balloon/`,
together with `LICENSES.md` (who licenses what) and the Apache licence text
(`LICENSE-Apache-2.0.txt`). Include the `@font-face` declarations once in your
application:

```json
// angular.json → build options
"styles": [
  "node_modules/@panelwave/player/src/assets/fonts/balloon/balloon-fonts.css",
  "src/styles.css"
]
```

(or `@import` the file from your global stylesheet — the font URLs are relative
to the css file, so both work).

The Apache License asks that a copy of its text goes with every copy of the
fonts. An Angular build puts the font files into `media/` and leaves the two
licence files behind, so copy them along — this repository's own apps (demo,
reader, standalone package) do it with one more entry in `assets`:

```json
{ "glob": "LICENSE*", "input": "node_modules/@panelwave/player/src/assets/fonts/balloon", "output": "media" }
```

**Ames Pro** (Purastik Graphics) is a **commercial** font and is *not* included in this
MIT package, nor in works exported from the PanelWave CMS. PanelWave's own
players (the CMS preview and read.panelwave.org) load it under PanelWave's
license, which covers PanelWave's domains only. If you host a work yourself
and its balloons use Ames, license it (web-font license) from [Fontspring](https://www.fontspring.com/fonts/purastik-graphics/ames-pro)
and add your own `@font-face` for `'Ames Italic'` / `'Ames Bold Italic'` /
`'Ames Regular'`. Without it, balloons fall back to Comic Neue (the default
stack is `'Ames Italic', 'Comic Neue', sans-serif`). See
[`assets/fonts/balloon/LICENSES.md`](projects/player/src/assets/fonts/balloon/LICENSES.md).

The speech-bubbles overlay re-renders once `document.fonts.ready` resolves, so
balloons are measured with the real fonts even when they load late.

### Fonts the work declares (format 1.17)

A manifest can carry its own web fonts as `font` catalog items — a team's
uploaded fonts in the PanelWave CMS end up here:

```json
"assets": {
  "base": { "fontsBase": "https://cdn.example.org/fonts/" },
  "catalog": [
    { "id": "font-kopfkino-hand", "category": "font", "family": "Kopfkino Hand",
      "variants": [{ "src": "kopfkino-hand.woff2", "format": "woff2", "sizeBytes": 38211 }] }
  ]
}
```

Before anything renders, the player registers each item as a `FontFace`
(normal weight, upright, `font-display: swap`) under its `family`. It does
**not** download it: the browser fetches a face the first time a balloon,
text layer or themed widget asks for that family, so a declared font nobody
uses costs nothing. Until it arrives the text shows the next family of its
CSS list; balloons are laid out again once it is there.

- **Host override:** a family your page already declares (`@font-face` or
  `document.fonts`) wins; the item is skipped.
- **URLs:** `src` resolves like other assets — `assets.base.fontsBase`, then
  `mediaBase`, then the URL the manifest was loaded from. Only `http(s)` and
  `blob:` URLs (and relative ones) are used.
- **CORS:** browsers fetch fonts with CORS. A font on another origin needs
  `Access-Control-Allow-Origin` on its response (PanelWave's storage sends
  `*`). With a Content-Security-Policy, allow that origin in `font-src`.
- **Print renders** (`<html class="pw-print">`) download every declared font
  up front and wait for it, at most 8 s.
- **Turning it off:** `[loadManifestFonts]="false"` for hosts that serve all
  fonts themselves.
- Family names are global to a document: two players on one page that
  declare the same family with different files share whichever registered
  first.

Demo work **Custom Fonts** (Kalam, SIL OFL) — the same as format sample 22.

---

### Sound effects (format 1.18)

A layer of `kind: "sfx"` is a sound effect: a word as display lettering with an optional sound.

```json
{ "kind": "sfx", "id": "sfx-door", "z": 3,
  "text": { "en-US": "SLAM!", "de-DE": "RUMMS!" },
  "styleRef": "impact", "style": { "fill": "#E8392B" },
  "x": 930, "y": 60, "width": 760, "height": 290, "rotation": -12,
  "showAtMs": 900, "assetId": "aud-door-slam", "soundOffsetMs": -40 }
```

- **The box is the size.** The lettering is fitted to the layer box and scales with the artwork; there is no font size. `fit: "stretch"` fills the box in both directions.
- **Styles** resolve as format default → `settings.typography.sfx_style` → `settings.typography.sfxStyles[styleRef]` → the layer's `style`. The lettering engine (`utils/comic-sfx.ts`) is the CMS editor's, synced into this library — do not edit it here.
- **Fonts** are named by family, like balloon fonts. Declare a face the host does not provide as a `font` catalog item; the player loads it when a sound effect uses it. Until the face is there the lettering stays hidden (at most 1.5 s), then it is drawn in the fallback.
- **Time and sound:** `showAtMs` follows the panel clock of timed balloons; the sound (`assetId`, an audio catalog item) plays once on the SFX bus at `showAtMs + soundOffsetMs`. Readers silence it with the SFX toggle; the lettering stays.
- **Rotation:** `rotation` turns the layer about the centre of its box — since this release for every layer kind.
- **Loaded on demand:** the lettering engine and what draws a sound effect are a chunk of their own (`fesm2022/panelwave-player-sfx-lettering-<hash>.mjs`, about 7.5 KB minified + gzipped) behind a dynamic `import()`. Your bundler keeps it a lazy chunk; a work without sound effects never requests it. The player asks for it when a manifest with a `sfx` layer is loaded, so it is there before the first one shows; print renders wait for it. Faces and sounds of the sound effects on the next panels are fetched ahead with the artwork.
- **Drawing sound effects yourself:** `const engine = await loadSfxEngine()` gives the engine (`resolveSfxStyle`, `layoutSfx`, `sfxPaintToSvg`, `sfxPaintToSvgElement`, `canvasSfxMeasure`, …, typed as `SfxEngine`); its types (`SfxPaint`, `ResolvedSfxStyle`, …) are exported as usual.

Players before the 1.18 release skip `sfx` layers.

For contributors: the chunk (`components/layers/sfx-layer/sfx-lettering.ts`, loaded by `utils/sfx-loader.ts`) may import from the rest of the library only what `public-api.ts` exports. Anything else makes the bundler move the whole library into a shared chunk behind a re-exporting entry file — the `size-limit` workflow fails on that. `sfx-layer.perf.spec.ts` prints what the lettering costs (`npx ng test player --watch=false --browsers=ChromeHeadless --include "**/sfx-layer.perf.spec.ts"`, lines starting `[sfx-perf]`).

### Sound credits (format 1.18)

An audio catalog item may say where its sound comes from:

```json
{ "id": "aud-door-slam", "category": "audio", "role": "sfx",
  "attribution": { "title": "Door slam", "author": "Jane Doe",
    "source": "https://sounds.example.org/jane/door-slam",
    "license": "CC-BY-4.0", "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
    "changes": "converted and normalised", "required": true },
  "variants": [{ "src": "sfx/door-slam.mp3", "mime": "audio/mpeg" }] }
```

`required: true` means the licence demands the credit (CC BY): whoever plays the sound must make the credit reachable for the audience. The player does that with a **Sound credits** sheet.

- **What it lists:** every `audio` catalog item whose `attribution` names a title, an author, a source or a licence — title and author, the licence (`CC-BY-4.0` reads "CC BY 4.0") linked to `licenseUrl`, the source as a link, the note on changes. Required credits come first; each group is ordered by title. The CMS exports (`CREDITS-sounds.txt` of a package, the credits card of a video) list the sounds in the same order.
- **Where readers find it:** an entry **Sound credits** in the settings sheet (under Audio) and at the foot of the contents overlay. The entries are there only when the work has such sounds.
- **Links:** only `http(s)` addresses become links; they open in a new tab with `rel="noopener noreferrer"`. A source that is anything else — `javascript:`, a plain note — is shown as text; a licence address that is anything else is left out.
- **A dialog like the others:** Esc, the close button or a press beside the sheet closes it. It lies over the sheet it was opened from, which keeps its state: Tab stays inside the sheet, no key reaches the sheet below or the story, and closing it returns the focus to the entry. A long list scrolls with the keyboard.
- **Loaded on demand:** the sheet and its list are a chunk of their own (`fesm2022/panelwave-player-sound-credits-sheet-<hash>.mjs`, about 3 KB minified + gzipped) that is fetched when a reader opens the sheet. A work without attributions never requests it. Its texts are in the i18n files (`sound_credits.*`, every UI language), with English built in.
- **Hosts that print the credits themselves** set `[showSoundCredits]="false"`: the two entries disappear. Do this only when your page shows the credits — a required credit must stay reachable. `const { soundCredits, licenseLabel } = await loadSoundCredits()` gives the list the sheet shows (`SoundCredit[]`: `title`, `author`, `source`, `sourceUrl`, `license`, `licenseUrl`, `changes`, `required`); `manifestHasSoundCredits(manifest)` and `isCreditedSound(item)` answer without loading anything. A host with a menu of its own opens the sheet with `shell.openSoundCredits()`.

The demo work **Sound Effects** names its three sounds (`?soundCredits=0` on the demo app switches the entries off). The public reader leaves them on — see [Reader app](#reader-app).

For contributors: the chunk is `components/modals/sound-credits/sound-credits-sheet.ts` (the sheet and `sound-credits-list.ts`), loaded by `utils/sound-credits.ts`. The rule of the sound-effect chunk applies: it may import from the rest of the library only what `public-api.ts` exports. Do not export the sheet's class by name, not even as a type — the typings would list it as a value the entry file does not have; hosts get it from `loadSoundCredits()`.

### Text panels (format 1.22)

A layer of `kind: "displayText"` is a text block: words set as strong typography — a chapter heading, a part divider, a quote, an intertitle, a dedication, The End. A panel without an image or video layer whose text block has no box is a **text panel**.

```json
{ "kind": "displayText", "id": "tb-heading", "z": 0, "purpose": "chapter",
  "texts": {
    "kicker": { "en-US": "Chapter {chapter.number}", "de-DE": "Kapitel {chapter.number}" },
    "title": { "en-US": "{chapter.title}" },
    "subtitle": { "en-US": "Munich, *winter* 1987", "de-DE": "München, *Winter* 1987" } },
  "styleRef": "night" }
```

- **The box is the size.** There is no font size: the engine finds the largest type for which the roles (kicker, title, subtitle, body, attribution, number) fit, and breaks the lines for the box and the language shown. A text panel takes its box from the view: the screen in panel view, the frame in page view and print, the strip width × `stripHeight` (0.2–3, default 1) in the vertical scroll view, the placement in canvas view. The type is set again when that box changes. A text block with a box (a title over artwork) is set once in the layer reference space and scales with the panel; in a page frame of another shape than the picture it keeps its place and proportions on the picture.
- **Styles** resolve as format default → `settings.typography.display_style` → `settings.typography.displayStyles[styleRef]` → the layer's `style`. The engine (`utils/display-text.ts`) is the CMS editor's, synced into this library — do not edit it here.
- **Placeholders:** `{chapter.number}` (also `:roman` and `:00`), `{chapter.title}` and `{work.title}`, in the language shown; `\{` is a literal brace. Chapters with `numbered: false` are not counted, and there a role that names the number is left out whole. Titles are inserted as typed: their asterisks are not marks. Every role takes the `**bold**` / `*italic*` marks of balloon text.
- **Languages:** a role falls back to its base language, then to the work's default locale; a role that is still empty is left out.
- **Screen readers** get the words as text next to the drawing (visually hidden): kicker and title as one heading (`aria-level` 2) for chapter, part and end blocks, a blockquote with its attribution for quotes, paragraphs otherwise.
- **Read aloud:** `audioAssetId` names an audio item with one variant per language. With voices on it is the first voice line of the panel. With *Describe panels* on it describes a text panel that has no `accessibility.audioAssetId`; it is never heard twice.
- **Entrance:** a style's `enter` (`fade`, `rise`, `lines`) brings the words in when the panel is shown; the ground is there from the start. Reduced motion, print and stills show the end state.
- **Fonts** are named by family. Until the faces are there the words stay hidden (at most 1.5 s), then they are set in the fallback; print renders wait for the work's fonts.
- **Elsewhere:** in the vertical scroll view a chapter that opens with its heading gets no divider of the player's own; the stage-mode script reads the words (not the number); the table of contents and the thumbnail strip show a text panel as a tile of its ground and words.
- **Loaded on demand:** the engine and what draws a text block are a chunk of their own (`fesm2022/panelwave-player-display-text-lettering-<hash>.mjs`, about 13 KB minified + gzipped, 11.5 KB in an Angular app's build) behind a dynamic `import()`. A work without text blocks never requests it; the player asks for it when a manifest with a text block is loaded; print renders wait for it.

Players before the 1.22 release skip `displayText` layers (the panel is then empty).

For contributors: the chunk (`components/layers/display-text-layer/display-text-lettering.ts`, loaded by `utils/display-text-loader.ts`) follows the rule of the sound-effect chunk: it may import from the rest of the library only what `public-api.ts` exports. The helpers both sides need (`utils/text-panel.ts`) are exported for that reason.

## 📦 Standalone package (self-hosting)

`npm run build:standalone` builds a ready-to-host player page into
`dist/standalone-package/` (`index.html` + `player/`). Put a work next to it
(`panelwave.js` / `panelwave.json` with relative asset paths, plus `assets/`)
and the folder opens by double-click (`file://`) or from any static web space.
The PanelWave CMS export "Package with player (.zip)" produces exactly this.
Details: [docs/STANDALONE.md](docs/STANDALONE.md).

### Panel descriptions (format 1.19)

A panel may describe itself for readers who cannot see it:

```json
"p001": {
  "layers": [{ "kind": "image", "id": "art", "assetId": "img-p001" }],
  "accessibility": {
    "alt": { "en-US": "Mo stands at an iron gate in the rain.", "de-DE": "Mo steht im Regen vor einem eisernen Tor." },
    "audioAssetId": "voice-panel:ch1-p001"
  }
}
```

- **Alt text:** `accessibility.alt` (in the reader's language) is the `alt` of the panel's main image, its first image layer, in every view, and the accessible name of its tile in page view. Without it the image keeps its catalog item's `alt`.
- **Spoken:** `audioAssetId` names an `audio` catalog item, typically `role: "description"`, with one `AudioVariant` per `locale` (the take for the reader's language or its base language; none in another language). With **Describe panels** on, entering the panel plays the description first; the panel clock (timed balloons, their spoken lines, sound effects) starts when it ends. Music and ambience are lowered by 6 dB under it, and it plays on a bus of its own, so the Voices toggle does not silence it.
- **Only the current panel** is described: in page and canvas view the other panels stay silent. Leaving the panel stops its description, and coming back plays it again. A language switch reads the panel again. A take the browser refuses before the first tap or keypress (autoplay policy) does not hold the panel: it plays on that first gesture.
- **The toggle** appears in the toolbar and in the settings sheet when the work sets `ui.controls.showDescriptionsToggle: true`. It starts from `settings.ui.descriptionsDefault` (off unless the work sets it); the reader's own choice is kept like the other preferences (`PlayerPreferences.descriptions`). Turning it on describes the panel being shown.
- **Autoplay** adds the description's length (the catalog item's `durationMs`) to the panel's time and does not leave a panel while its description is still speaking.
- **Loaded on demand:** the playback is a chunk of its own (`fesm2022/panelwave-player-panel-description-player-<hash>.mjs`, about 1.2 KB minified + gzipped) that is fetched the first time Describe panels is turned on. Until it is there, a panel with a description waits for it.
- **Hosts with a shell of their own** drive `PanelDescriptionService` (`setEnabled`, `setCurrentPanel`); `panelDescriptionText(panel, locale)` and `layerAltText(...)` give the texts.

Players before the 1.19 release ignore `accessibility`.

### Chapter embeds on a course page

`panelwave-embed.js` (ships in the npm package as `embed/panelwave-embed.js`,
in every standalone package as `player/panelwave-embed.js`, and is served by
the reader as `https://read.panelwave.org/embed.js`) turns placeholders into
lazily loaded players, one chapter each:

```html
<script src="https://read.panelwave.org/embed.js" defer></script>
<div class="panelwave-embed" data-src="https://read.panelwave.org/acme/first-aid"
     data-chapter="0d3a…" data-autoplay="true" data-title="1. Arrival"></div>
<p>…lesson text…</p>
<div class="panelwave-embed" data-src="https://read.panelwave.org/acme/first-aid"
     data-chapter="7c1e…" data-title="2. The accident"></div>
```

`npm run build:embed-loader` builds it (type check + 6 KB gzip budget),
`npm run test:embed-loader` tests its logic. Attributes, events and the JS API:
[docs/MULTI_CHAPTER_EMBED.md](docs/MULTI_CHAPTER_EMBED.md).

### Stage mode (live readings)

`pw-stage` shows a work as a display for a live reading: the artist reads,
the work runs on a projector, a clicker steps through panels or pages. On
stage, balloons and reader UI are off and music and sound effects play.
Authored camera moves play, and a slow drift moves panels that have none.

The reading starts on a start screen with a sound test, the checks and a
preload. After the preload the reading runs without the network. A cover
card, a curtain and an end card with a QR code are part of it. A
**presenter window** puts the text to read, the next picture and a clock on
the laptop while the stage window plays on the projector.

```html
<pw-stage [manifest]="manifest" [stage]="{ steps: 'pages' }" (stageExit)="backToReader()" />
```

The show is a lazy chunk of its own, so readers who never open a reading
never download it. Hosts with their own chrome use `loadStage()`. The reader
and the standalone package take `?stage=1`. Options, keys, the two-window
protocol and the hosts: [docs/STAGE_MODE.md](docs/STAGE_MODE.md).

### Closing page (format 1.24)

A work whose manifest has a `closing` block ends with a page from the
creator: a thank-you, a call to support the work (steps with perks, a perk
can be marked *in production*), share buttons, a newsletter invitation, a
way to send feedback, further links and the invitation to build a work with
PanelWave (*Made with PanelWave*; the creator may switch it off or word it).

- **Page and panel view:** Next after the work's last panel or page opens the
  page over the last panel, with a Back button. Back (arrow key, toolbar),
  `Esc`, a jump or another view return to the last panel; Next does nothing
  more. Autoplay stops there.
- **Vertical scroll view:** the sections follow the strip's end card, which
  then drops its own Share button.
- **Not shown** on stage (its end card stays), in a chapter embed whose
  chapter is not the work's last, or when the block holds nothing but
  `madeWith`.
- **The player talks to no payment provider and no mail service.** Every
  button opens an `https:` address in a new tab (`rel="noopener
  noreferrer"`; feedback also `mailto:`); anything else is not shown. Checkout
  mode falls back to `distribution.checkout.url`, then to the section's own
  address. Every action goes out as `closingAction`; a host that handles a
  section itself sets `closingHost` and answers with `shell.closingResult({
  action, ok, message? })`. `shell.openClosingPage()` opens it from the host
  (the CMS preview does, through the embed bridge's `showClosing`).
- **Analytics:** `closing_view` (once per session) and `closing_action`
  (the action, a share target, a step — never an address, an amount or a text).
- **Loaded on demand.** The page is a chunk of its own
  (`fesm2022/panelwave-player-closing-page.component-<hash>.mjs`): a work
  without a closing page never downloads it, and scroll view fetches it when
  the strip's end comes near. Its texts are the `closing.*` keys in all
  thirteen UI languages, with English built in.

---

## 📚 Documentation

- [API reference](docs/API.md) - Public exports of `@panelwave/player`
- [Standalone package](docs/STANDALONE.md) - Self-hosting a work: package layout, boot rules, build guards
- [Chapter embeds](docs/MULTI_CHAPTER_EMBED.md) - One player per chapter on a host page, `panelwave-embed.js` attributes, events and JS API
- [Balloon size](docs/BALLOON_SIZE.md) - Large and extra large balloons for low-vision readers: where, how a balloon grows, the switch, work settings, hosts
- [Vertical scroll view](docs/SCROLL_VIEW.md) - The phone strip: when it is offered, which view opens, inputs, hosts, analytics, accessibility, performance
- [Stage mode](docs/STAGE_MODE.md) - Live readings: `pw-stage`, options, keys, preload, the presenter window and its protocol, `loadStage()`
- [Embed bridge protocol](docs/EMBED_PROTOCOL.md) - postMessage protocol (v2) between an embedded player and its host
- [Content widgets](docs/CONTENT_WIDGETS.md) - Download / audio / video / scroll text / iframe layers and the widget theme (`ui.theme`, `--pw-theme-*`)
- [Balloon Renderer Sync](docs/BALLOON_RENDERER_SYNC.md) - Keeping ComicBalloon in sync with the CMS
- [Library README](projects/player/README.md) - Package README shown on npm
- [Library Structure](projects/player/STRUCTURE.md) - Directory organization
- [CHANGELOG.md](CHANGELOG.md) - Release notes per version

Planning documents and the per-component implementation reports live in the
internal PanelWave docs repo (not part of this repository): specs and the
development checklist under `docs/technical/player/`, historical phase and
component completion reports under `docs/archive/player/repo-history/`.

---

## 📊 Development Status

### ✅ Completed Phases (1-6)

| Phase | Component | Status |
|-------|-----------|--------|
| 1 | Foundation (Types, Utilities) | ✅ Complete |
| 2 | Core Services (State, Manifest, Flow, Variables) | ✅ Complete |
| 3 | Rendering Engine (Viewport, Layers) | ✅ Complete |
| 4 | UI Components (Shell, Toolbar, Modals) | ✅ Complete |
| 5 | Media Systems (Cache, Audio, Video, Preload) | ✅ Complete |
| 6 | Advanced Features (Entitlements, Plugins, Tracking) | ✅ Complete |

### 📋 Remaining Phases

| Phase | Component | Status |
|-------|-----------|--------|
| 7 | Testing & QA | 🔄 In Progress |
| 8 | Documentation & Deployment | 🔄 In Progress (npm, CI and demo deploy since 2026-09-27; public reader on read.panelwave.org) |

### 📐 Format Support

The player renders **PanelWave manifest format 1.24** (the schema lives at `schema/1.0/` and is versioned via its `title`/`panelwave.version`):

| Format | Feature | Player support |
|--------|---------|----------------|
| 1.0 | Base format | ✅ |
| 1.0 | Camera move (`animations.startViewportRect` / `endViewportRect`) | ✅ |
| 1.1 | Video panels (sequenced video layers, playback config) | ✅ |
| 1.2 | Edge-transition inheritance (`outputPresets.defaultTransition`), optional `mime` | ✅ |
| 1.3 | Typography style presets (`textStyles` / `balloonPresets` + `styleRef`) | ✅ |
| 1.4 | Infinite-canvas view mode (canvas placements, camera) | ✅ |
| 1.5 | Asset folders + localization blocks (authoring metadata for the work archive) | ➖ read and ignored (not needed to render) |
| 1.6 | Paywall product lists (`requiredProductIds` on purchase rules) and product display info (`paywall.products`) | ✅ |
| 1.6 | Layer keyframe animations (`animations.keyframes` / `loop`) | ✅ |
| 1.6 | Several alternative covers (`extras.alt_cover` as an array) and ensemble character sheets (`characterIds`) | ✅ |
| 1.7 | Chapter graphs may have no edges (the chapter then follows its pages in the format shown, each in its reading order; without pages the order of `chapter.panels`); `x-` extension properties on panels and extras blocks | ✅ |
| 1.8 | Balloons grow with their text (`BalloonConfig.textFit`); work-wide timeline audio (`sequenceAudio` `span: 'work'`) | ✅ |
| 1.9 | `paywallAction` tracking event | ✅ |
| 1.10 | Content widget layers, `file` assets, `ui.theme`, timed balloons (`showAtMs`) | ✅ |
| 1.11 | Per-language artwork (`ImageVariant.locale`): image layers, covers, extras and thumbnails show the reader's language version | ✅ |
| 1.12 | Spoken lines (`audioAssetId` with per-locale `AudioVariant`s), Voices toggle (`settings.ui.voicesDefault`, `settings.ui.controls.showVoicesToggle`) | ✅ |
| 1.13 | Framed page placements: the `vx`/`vy`/`vw`/`vh` frame crops on every screen size, and the image box may leave the page (`x`/`y` ≥ −9, `w`/`h` ≤ 10) | ✅ |
| 1.14 | Panel borders: work `panel_border_style` + per-panel `Panel.border`, styles `double` / `rough` / `wavy`, corner `radius`; drawn in every view (default black, 2, solid) | ✅ |
| 1.15 | Distribution metadata in `meta` and the top-level `distribution` block | ➖ read and ignored (not needed to render) |
| 1.16 | Scroll text reading layout (`ScrollTextLayer.layout: "reading"`, `---` column break) | ✅ |
| 1.17 | Panel footnotes (`Panel.footnotes`) and the work's source list (`sources`): numbered marks on a balloon, at a point or in the panel corner, numbered through the chapter for the page format shown; the footnote sheet, the "Notes & sources" overview, the Footnotes toggle (`settings.ui.footnotesDefault`, `ui.controls.showFootnotesToggle`), `footnoteOpen` tracking; print renders draw the marks with `printOptions.footnotes: "show"`; balloon styles (`strokeStyle`, `fillFade`, `fillOpacity`); fonts the work declares (`font` catalog items, `assets.base.fontsBase`) | ✅ |
| 1.18 | Sound effects (`sfx` layers: lettering fitted to its box from the work's SFX style sheet, `showAtMs` on the panel clock, a sound on the SFX bus) and static `rotation` for every layer kind; asset `attribution` on audio catalog items, shown in the "Sound credits" sheet (`showSoundCredits`) | ✅ |
| 1.19 | Panel descriptions: `Panel.accessibility.alt` as the main image's alt text and the page-view tile's name; the spoken description (`accessibility.audioAssetId`, audio role `description`) before the panel's clock, the Describe-panels toggle (`settings.ui.descriptionsDefault`, `ui.controls.showDescriptionsToggle`) | ✅ |
| 1.20 | Vertical scroll view (`FormatPreset.scrollView` / `scrollGap` / `startView`, `PanelFormatView.scrollGapBefore`, the `view_change` event); balloon size for low-vision readers (`settings.ui.balloonSizeDefault`, `showBalloonSizeToggle`) | ✅ |
| 1.21 | Bold and italic marks in balloon text (`**bold**`, `*italic*`, `***bold italic***`, `\*` for an asterisk), lettered in the balloon font's bold and italic cuts | ✅ |
| 1.22 | Text blocks (`displayText` layers: words by role fitted to their box, `settings.typography.display_style` / `displayStyles`, placeholders, the quiet entrance) and text panels (the box from the view, `stripHeight`); `Chapter.numbered` | ✅ |
| 1.23 | Reading arrows (`Page.readingArrows`, `settings.typography.reading_arrow_style`) in page view, on stage and in print | ✅ |
| 1.24 | Closing page (top-level `closing`: thank-you, support with steps and perks, share, newsletter, feedback, links, *Made with PanelWave*) after the work's last panel or page and below the scroll view's end card; the `closing_view` / `closing_action` events. Link mode only: forms and checkout come later | ✅ |

---

## 🧪 Development

### Prerequisites

```bash
# Required
- Node.js 24.x (CI uses 24)
- npm 11.19+ (the npm bundled with Node 24.22, which also writes the lockfile; older npm versions such as 10.x or 11.6.x reject it in `npm ci` and rewrite it on `npm install`)
- Angular CLI 21+
```

### Setup

```bash
# Clone repository
git clone https://github.com/panelwave/player.git panelwave-player
cd panelwave-player

# Install dependencies
npm install

# Run demo application
npm start
# or
ng serve demo

# Access demo at http://localhost:4200
```

### Development Commands

```bash
# Build library
ng build player
# Output: dist/player/

# Build library (watch mode)
ng build player --watch

# Run unit tests
ng test player

# Run tests with coverage
ng test player --code-coverage

# Lint code
ng lint

# Format code
prettier --write .
```

### Reader app

`projects/reader` is the full-window reader behind read.panelwave.org: a small Angular app that fetches a manifest and mounts `<pw-player-shell>` (whose PanelWave icon, bottom right, opens the toolbar). In production a server injects `window.__PW_READER__ = {manifestUrl, embed, locale, mode, view?}` into `index.html` (and renders `<title>` itself). Gating is the shell's own: `paywall.rules` and `"x-locked": true` stubs are evaluated for an anonymous reader, so paywall and age gates work as in the player. `mode: 'review'` (review links) cuts every paywall rule down to its age part before handing the manifest to the shell: purchase and subscription gates disappear, age gates stay (the age is never pre-verified). For local development use the query fallback:

```bash
npx ng build player            # the reader imports the built library
npx ng serve reader            # http://localhost:4300/?manifest=<url>[&embed=1][&mode=review]
npx ng test reader --watch=false --browsers=ChromeHeadless
npx ng build reader --base-href /
```

**Share address.** In a frame (`embed`) the reader passes the work's public page (the canonical link the server renders) as `shareUrl`, so the share dialog and the closing page never share the frame's own address with its `origin` / `bridge` parameters. The full reader shares its own address (the toolbar with the reading position, the closing page without it). A review link drops the closing page's share section unless the work has a public address (`distribution.canonical`), so a reviewer never posts the review link.

**Sound credits on the reader page.** The page is the player and nothing around it: the app mounts `<pw-player-shell>` full-window, and the HTML the server renders carries the title (work – team) and the link-preview tags, no visible text. It shows a work's creators nowhere, so there is no place of the page's own to print sound credits next to them. A reader finds them in the player's **Sound credits** sheet (Contents → foot, or Settings → Audio), and the reader app leaves `showSoundCredits` at its default — switching the entries off would leave a credit the licence demands with no place a reader can reach (`reader.component.spec.ts` holds this). A page that later prints the work's creators and the sound credits itself can then pass `[showSoundCredits]="false"`.

### Testing

```bash
# Unit tests (Jasmine + Karma)
ng test player

# With coverage report
ng test player --code-coverage
# Report: coverage/player/index.html

# Single run (CI mode)
ng test player --watch=false --browsers=ChromeHeadless

# The other projects CI tests
ng test reader --watch=false --browsers=ChromeHeadless
ng test standalone --watch=false --browsers=ChromeHeadless
npm run test:embed-loader          # embed loader logic (node --test)
npm run test:standalone-build      # standalone build script guards

# Pack the built library, install it into a fresh `ng new` app of the given
# major (strict peers, warning-free production build) and render a sample work
# in headless Chromium. Run after `ng build player --configuration production`.
npm run smoke:consumer -- --angular 22   # or --angular 21
```

#### E2E tests (Playwright)

The E2E suite drives the demo app (started automatically on port 4222) and is
hermetic — external image hosts are stubbed. Specs live in `e2e/`. The demo
consumes the built library from `dist/player`, so run `ng build player` after
library changes; `e2e/standalone-package.spec.ts` additionally needs
`npm run build:standalone`.

```bash
npm run e2e       # chromium + mobile (Pixel 7) projects
npm run e2e:all   # additionally firefox + webkit
npm run e2e:ui    # interactive UI mode
```

The demo app supports a `?deny=<panelId>[,<panelId>]` query parameter that installs
a denying entitlement adapter, used by the gating tests, and `?byUrl=1`, which
hands the shell the manifest URL (`manifestUrl` input) instead of the parsed
object.
`?entitlements=free,premium,purchased:<productId>,age-verified` (the CMS
preview's entitlement simulator syntax, also read from the embed config's
`entitlements` array) passes the matching `entitlementSnapshot` to the shell:
`basic` / `premium` / `pro` set the subscription tier, `purchased:X` owns product
X, `age-verified` is a verified adult, anything else grants nothing.

---

## 📦 Building & Publishing

### Build Library

```bash
# Production build
ng build player --configuration production

# Output: dist/player/
# - ESM modules
# - TypeScript declarations
# - package.json
# - README.md
```

### Releases (npm)

`@panelwave/player` is published to [npm](https://www.npmjs.com/package/@panelwave/player) by the **`release` workflow** ([`.github/workflows/release.yml`](.github/workflows/release.yml)), not from a local machine:

1. Actions → **release** → Run workflow → choose `patch` / `minor` / `major` / `prerelease`.
2. The workflow lints and builds, bumps `projects/player/package.json`, publishes `dist/player` with **npm trusted publishing** (OIDC, no stored token, provenance attached), commits the bump, tags `vX.Y.Z` and creates the GitHub release.

The npm page shows [`projects/player/README.md`](projects/player/README.md) (the package README), so changes to it appear on npm with the next release. Package metadata (peer dependencies, keywords, `files`) lives in [`projects/player/package.json`](projects/player/package.json).

Check what would be published:

```bash
ng build player --configuration production
cd dist/player && npm pack --dry-run
```

### CI

| Workflow | Runs on | What it does |
|---|---|---|
| `ci.yml` | push to `master`, PRs | lint, unit tests with coverage, embed loader (tests, type check, 6 KB gzip budget), library build, Playwright E2E (in the `mcr.microsoft.com/playwright` image, whose tag must match the locked `@playwright/test` version) |
| `ci.yml` (reader / standalone steps) | same | lints, tests and builds the public reader app (`projects/reader`) and the standalone player (`projects/standalone`, incl. its classic-script build guards) after the library build |
| `ci.yml` (`consumer-smoke`) | same | matrix over Angular 21 and 22: installs the built library into a fresh app of that major and renders a work (same Playwright image as E2E); also checks that the sound-effect lettering stays a lazy chunk of that app's build, requested only by a work with a sound effect, and the "Sound credits" sheet one that is requested when a reader opens it |
| `demo-pages.yml` | push to `master` | builds the demo app and deploys it to [panelwave.github.io/player](https://panelwave.github.io/player/) |
| `size-limit.yml` | PRs | fails when the FESM entry file (`fesm2022/panelwave-player.mjs`), minified + gzipped (what a host ships), exceeds 196 KB; reports the chunks loaded on demand (sound-effect lettering, sound credits, panel descriptions) and fails when the entry file is no longer the library itself |
| `release.yml` | manual | npm release (above) |

---

## 🎮 Usage Examples

### Load Manifest from URL

```html
<pw-player-shell manifestUrl="https://example.com/story/panelwave.json"></pw-player-shell>
```

### Load Manifest from Object

```typescript
import { PanelWaveManifest } from '@panelwave/player';

const manifest: PanelWaveManifest = {
  panelwave: {
    version: '1.14.0',
    schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json',
  },
  meta: { /* ... */ },
  chapters: [ /* ... */ ],
  // ...
};

<pw-player-shell [manifest]="manifest"></pw-player-shell>
```

### Paywalls and Entitlements

Paywall rules come from the manifest's `paywall` block. Tell the shell what the reader owns (an `EntitlementSnapshot`) and handle checkout yourself:

```html
<pw-player-shell
  [manifestUrl]="url"
  [entitlementSnapshot]="{ subscriptionTier: null, purchasedProductIds: ['chapter-2'], ageVerified: false }"
  (paywallAction)="onPaywall($event)">
</pw-player-shell>
```

Or let the shell fetch the snapshot itself with `entitlementEndpoint` (`{workId}` is substituted) plus `readerToken`. Without a snapshot an anonymous one is used: readers see the free preview and the paywall overlay at the gate.

Rule scopes: `work` gates everything after its free preview (counted across the work); `chapter` gates only the panels of the chapter named by `refId`, with `previewPanels` counted **within that chapter**, and wins over a work rule for those panels; `panel` gates exactly its panels (no preview); `extras` never gates panels — it locks the extras block named by `refId` in the extras viewer. `ageGate` / `minimumAge` adds an age check on top of the rule's entitlement: the reader first answers the age gate, then sees the paywall if the purchase / subscription is still missing; only a rule with no entitlement and an age is a pure age gate. Age requirements combine across rules: every rule that applies to a panel (its panel rules, its chapter's rules, every work rule, each outside its own free preview) and names an age must be met, so a chapter preview or a panel-scoped `free` rule never skips a work-wide age gate. The scope precedence above decides only the purchase / subscription part.

The built-in overlay offers what the blocking rule sells: a **Buy** option per required product (`requiredProductIds` — format 1.6; owning any one of them unlocks the rule — else the `requireEntitlement` key, else the rule id) for purchase rules and a **Subscribe** option per tier (`subscriptionTiers`) for subscription rules. Each option takes its label, description and price from the matching `paywall.products` entry (format 1.6; name and description in the reader's locale, falling back to the work's default locale), else the rule's `name` (single option) or the bare id (several options), and the rule's `description` / `price`; **Sign in** and **Maybe later** stay. The same options are on `gate.options`. `paywallAction` emits `{ action, gate, productId? }` with `action` = `'purchase' | 'subscribe' | 'login' | 'dismiss'` (`productId` = the chosen product id or tier). Run checkout, then call `refreshEntitlements(snapshot)` on the shell or pass a new `entitlementSnapshot`; the overlay closes once the reader is through. While the paywall or the age gate is open, story keys and swipes do nothing, and edge mutations of a blocked move are not applied.

> **Note on `EntitlementAdapter`:** the `entitlementAdapter` input is typed with an interface local to `player-shell.component.ts` (`hasAccess` / `getContext` / `purchase?`), which differs from the exported `EntitlementAdapter` in `lib/types` (`resolveEntitlement`, `getSignedUrl?`, …). Until the two are unified, prefer the snapshot inputs above. `NullEntitlementAdapter` (everything allowed) and `MockEntitlementAdapter` (for testing) are exported.
>
> **An adapter decides navigation only, not rendering.** With an `entitlementAdapter` the manifest rules no longer lock rendering (the adapter wins over them), so a panel the adapter refuses is still rendered: on a move the gate stops the reader before it, but when the adapter refuses the entry panel (initial load, bookmark resume) the paywall opens **over the rendered content**, and page / canvas view show such panels in full. Do not rely on an adapter to hide content: strip it on the server (`"x-locked": true` stubs stay locked whatever the adapter says) or pass an `entitlementSnapshot` instead, which locks rendering too.

### Speech Bubble Configuration

Speech bubbles are rendered using the `ComicBalloon` SVG engine. Styling cascades: work defaults (`settings.typography.balloon_config`) → character override → named preset (`styleRef` into `settings.typography.balloonPresets`, format 1.3+) → inline per-bubble override.

```typescript
import { DEFAULT_BALLOON_CONFIG, mergeBalloonConfig } from '@panelwave/player';
import type { BalloonConfig, BalloonConfigOverride } from '@panelwave/player';

// Work-level defaults (set in manifest settings.typography.balloon_config)
const workDefaults: BalloonConfig = {
  ...DEFAULT_BALLOON_CONFIG,
  balloonType: 'normal',       // normal | rectangle | cutTop | thought | shout | whisper | connector
  cornerRadius: 0.5,           // 0 = rectangle, 1 = ellipse
  fontFamily: "'Ames Italic', sans-serif",
  fontSize: 12,
  strokeWidth: 2,              // 0 = no line
  strokeColor: '#000000',
  fillColor: '#ffffff',
  // Balloon styles (format 1.17), independent of the type; absent = solid / 0 / 1
  strokeStyle: 'solid',        // solid | dashed | dotted | brush | rough | none
  fillFade: 0,                 // soft edge in px (0-40): the fill fades into the artwork
  fillOpacity: 1,              // 0-1; line and lettering stay opaque
  tail: {
    enabled: true,
    position: 180,             // compass degrees (0=top, 90=right, 180=bottom, 270=left)
    length: 45,
    curve: 'straight',         // straight | left | right
    curveAmount: 0.4,
  },
  hideBorder: { enabled: false, angle: 0, arc: 60 },
};

// Character-level override (only overridden fields)
const villainStyle: BalloonConfigOverride = {
  balloonType: 'shout',
  fillColor: '#ffe0e0',
  tail: { curve: 'right', curveAmount: 0.6 },
};

// Merge: work defaults → character override
const effective = mergeBalloonConfig(workDefaults, villainStyle);
```

#### Balloon styles (format 1.17)

A balloon has a **type** (normal, rectangle, narrator, Panel Top, thought, shout, whisper, connector: what kind of utterance it is, and its shape) and a **style**: how that shape is inked. Every style works with every type.

```json
{ "id": "b7", "text": { "en-US": "Not again." }, "shape": { "x": 0.1, "y": 0.1, "w": 0.3, "h": 0.2 },
  "balloonConfig": { "balloonType": "thought", "strokeStyle": "none", "fillFade": 12 } }
```

- `strokeStyle`: `solid` (default), `dashed`, `dotted` (dots of the line width), `brush` (a line of varying width, like a broad nib), `rough` (a hand-drawn, slightly uneven line; the fill follows it), `none`. A `whisper` breaks the line of any style into dashes (a brush whisper into short brush strokes).
- `fillFade`: a soft edge in px. The fill fades into the artwork across this band, half inside and half outside the outline. The cut edges of Panel Top captions stay crisp.
- `fillOpacity`: see-through fill; line and lettering stay opaque.
- `strokeWidth: 0` draws no line in any style.
- Brush and hand-drawn lines are seeded by the bubble id, so the editor, the reader and every export draw the same line.
- The demo work **Balloon Styles** shows every type in every look.

Players before 2.6 ignore the three fields and draw a solid line.

#### Bold and italic (format 1.21)

Balloon text can stress words with `**bold**`, `*italic*` and `***bold italic***`. `\*` is a literal asterisk, `\\` a literal backslash. Nothing else is markup: balloon text is always lettered as text, never as HTML.

```json
"speechBubbles": [
  { "id": "b1", "text": { "en-US": "I said **no**. *Twice.*", "de-DE": "Ich sagte **nein**. *Zweimal.*" } }
]
```

- Bold letters in the bold cut of the balloon font, italic in its italic cut. On Ames Italic, bold letters in Ames Bold Italic and italic changes nothing (the font is italic already). On Ames Regular, bold letters in Ames Bold Italic and italic in Ames Italic. Other families get `font-weight: bold` / `font-style: italic`; the browser synthesizes a cut the family lacks.
- An opening mark is followed by a non-space, a closing mark is preceded by one. A mark without a partner letters as an asterisk. Asterisks inside a word (`f*ck`, `5*3`) or between symbols (`#@*!`) are never marks, so censored words and grawlixes letter as typed.
- Each language carries its own marks.
- `pw-speech-bubbles` loads the faces a balloon's marks use before it measures, so a balloon is sized for the wider bold letters. The stage-mode script shows the words without marks.

Players before 2.13 letter the asterisks as typed.

#### Timed balloons (format 1.10)

A bubble with `showAtMs` waits for its line: it appears that many milliseconds after its panel's clock starts, fades in and stays. Use it for dialogue on a video panel, where the second speaker answers a moment after the first.

```json
"speechBubbles": [
  { "id": "right", "text": { "en-US": "You came back." }, "shape": { "x": 0.58, "y": 0.08, "w": 0.32, "h": 0.18 } },
  { "id": "left", "text": { "en-US": "I never left." }, "shape": { "x": 0.08, "y": 0.12, "w": 0.3, "h": 0.16 }, "showAtMs": 2400 }
]
```

- On a panel with a video layer the clock starts when the video starts playing and pauses while it is paused or buffering. With an `on-click` / `on-hover` video, the reader's click or hover starts it.
- On other panels it starts when the panel is shown (the same moment a panel animation starts) and pauses while the panel is off screen or the tab is hidden.
- Entering the panel again restarts the dialogue. A looping video does not replay it.
- Reduced motion, print renders (`html.pw-print`) and the outgoing copy of a transition show every balloon at once.
- Autoplay keeps a panel without video until the last timed balloon has been readable for 2 s. Video panels advance on the video's pass as before.

The player shell wires this up. A host that renders `pw-speech-bubbles` itself puts `[pwBubbleClock]="panel"` and `[pwBubbleClockKey]="panelId"` (`BubbleClockDirective`) on the element around the overlay and the panel's layers; without the directive every balloon shows at once.

A balloon's spoken line (`audioAssetId`, format 1.12) rides on the same directive: while the panel's clock runs, `BubbleVoiceService` plays the lines of its balloons one after another on the `voiceover` bus, in the reader's language (an audio asset with one `AudioVariant` per `locale`). The shell's **Voices** toggle calls `setEnabled()` and mutes the bus with it; a tap on a balloon calls `replay()`. A host without the shell gates it the same way.

### Interact with Plugins

Plugin layers are declared in the manifest and rendered in a sandboxed iframe (`PluginSandboxComponent`). The host application talks to them via `PluginHostService`:

```typescript
import { PluginHostService } from '@panelwave/player';

constructor(private pluginHost: PluginHostService) {
  // Expose a host API method plugins may call
  this.pluginHost.registerAPIHandler('myApp.getUser', async () => this.currentUser);

  // Broadcast an event to all running plugins
  this.pluginHost.emitEventToPlugins('theme.changed', { theme: 'dark' });
}
```

### Listen to Events

The shell component emits everything you need as outputs:

```html
<pw-player-shell
  [manifestUrl]="url"
  (ready)="onReady()"
  (panelChange)="onPanelChange($event)"
  (chapterChange)="onChapterChange($event)"
  (variableChange)="onVariableChange($event)"
  (localeChange)="onLocaleChange($event)"
  (cameraChange)="onCameraChange($event)"
  (error)="onError($event)">
</pw-player-shell>
```

`panelChange` carries the panel's id (its key in `chapter.panels`) and the
id of the panel before it. Read the id from `panelId`, not from `panel`:
`Panel.id` is optional in the format and usually absent.

```typescript
import type { PlayerPanelChangeEvent } from '@panelwave/player';

onPanelChange(e: PlayerPanelChangeEvent) {
  console.log('Navigated to panel', e.panelId, 'in chapter', e.chapter.id, 'from', e.previousPanelId);
}
```

Or subscribe to the state service directly (`currentPanel$` emits the
`Panel` object only; the id comes with `panelChange`):

```typescript
import { PlayerStateService } from '@panelwave/player';

constructor(private playerState: PlayerStateService) {
  this.playerState.currentPanel$.subscribe(panel => {
    console.log('Navigated to panel:', panel?.title);
  });
}
```

---

## 🔧 Component API

`PlayerShellComponent` (selector `pw-player-shell`) is configured via inputs. All of them may change after init: a new `manifest` / `manifestUrl` reloads the work (position, non-persistent variables, open overlays and autoplay reset), `entitlementSnapshot` re-evaluates the gates, and `locale`, `viewModeOverride`, `showToolbar`, `reducedMotion`, `secondsPerPanel`, `autoplay` and `themeOverride` apply live. (`initialVariables`, `initialChapterId` / `initialPanelId` / `initialPageId` / `initialViewMode`, `chapterScope`, `trackingContext` and the entitlement endpoint are read on (re)load.)

| Input | Type | Default | Description |
|-------|------|---------|-------------|
| `manifest` | `PanelWaveManifest` | — | Load a manifest object directly |
| `manifestUrl` | `string` | — | Load a manifest from a URL |
| `entitlementAdapter` | shell-local `EntitlementAdapter` | — | Custom entitlement integration (see the note under Paywalls) |
| `entitlementSnapshot` | `EntitlementSnapshot` | anonymous | What the reader owns; activates the manifest's `paywall.rules` |
| `entitlementEndpoint` / `readerToken` | `string` | — | Fetch the snapshot from an endpoint (`{workId}` substituted) with a bearer token |
| `initialVariables` | `Record<string, unknown>` | — | Seed variables once at start (may set `readOnly` ones, e.g. a verified `user.age`) |
| `locale` | `LocaleCode` | `'en-US'` | Initial locale |
| `initialChapterId` | `string` | — | Start at a specific chapter |
| `initialPanelId` | `string` | — | Start at a specific panel (the chapter is looked up when `initialChapterId` is unset); opens in panel view |
| `initialPageId` | `string` | — | Start at a page (e.g. from a `?page=` link) in page view; on a screen with another page format the page showing the same panels opens. Wins over `initialPanelId` |
| `initialViewMode` | `'page' \| 'panel' \| 'scroll'` | page view when the work has pages | View to open in; `scroll` where vertical scroll view is offered ([docs/SCROLL_VIEW.md](docs/SCROLL_VIEW.md#which-view-opens)) |
| `shareUrl` | `string` | current address + position | Link the share dialog offers; also what the closing page's share buttons share (there without a reading position: `distribution.canonical`, else the page's address without it; always with `?lang=`) |
| `closingHost` | `ClosingHost \| null` | `null` | Closing page (format 1.24): what the host handles itself (`{ support?, newsletter?, feedback? }`); answer each such `closingAction` with `closingResult()`. Every section is a link until the form and checkout modes ship — see [Closing page](#closing-page-format-124) |
| `autoplay` | `boolean` | `false` | Start auto-advancing (the reader's toolbar toggle takes over afterwards) |
| `secondsPerPanel` | `number` | `5` | Autoplay time for panels without an authored `durationMs` (and the cover). Autoplay plays each panel for its `durationMs` from the CMS timeline until the reader picks a speed in the toolbar; then this value applies to every panel |
| `pageFormat` | `'auto' \| OutputFormat` | `'auto'` | Page view shows one page sequence per output format: `'auto'` picks the authored format that suits the screen (phone → `mobile-portrait`, 4K → `bigscreen-landscape`, …) and re-picks on resize; a format id forces that sequence when the work has pages for it |
| `showCover` | `boolean` | `true` | Open on the work's cover (`meta.cover`, else `extras.cover`) when reading starts at the beginning; the cover also heads the thumbnail strip and the table of contents |
| `reducedMotion` | `boolean` | `false` | Force reduced motion |
| `showToolbar` | `boolean` | `false` | Show the bottom toolbar |
| `viewModeOverride` | `'auto' \| 'panel' \| 'canvas' \| 'scroll'` | `'auto'` | Force panel, infinite-canvas or vertical scroll view (`scroll` also offers it) |
| `balloonSize` | `'auto' \| 'normal' \| 'large' \| 'extra-large'` | `'auto'` | Balloon size for low-vision readers (format 1.20): panel view on tablets and larger; `auto` = the reader's choice, else the work's default; a fixed size hides the switch |
| `scrollView` | `'auto' \| 'on' \| 'off'` | `'auto'` | Vertical scroll view: `auto` on phones and tablets where the work's preset offers it, `on` on any screen (previews, demos), `off` never. Embeds pass `off` unless the host asks for it |
| `viewPrompt` | `boolean` | `true` | The first-visit sheet may ask a phone reader for page or scroll view; embeds pass `false` |
| `chapterScope` | `string` | — | Play only this chapter (manifest `id` or CMS `chapterId`): no chapter jumps, ToC lists only it. For chapter embeds, see [docs/MULTI_CHAPTER_EMBED.md](docs/MULTI_CHAPTER_EMBED.md) |
| `pauseAutoplayWhenHidden` | `boolean` | `true` | Suspend autoplay while the player is less than half on screen or its tab is hidden |
| `imageCacheBudgetMb` | `number` | `100` | Decoded-image cache budget (lower it with several players on one page) |
| `loadManifestFonts` | `boolean` | `true` | Register the web fonts the manifest declares (format 1.17 `font` catalog items) — see [Fonts the work declares](#fonts-the-work-declares-format-117) |
| `showSoundCredits` | `boolean` | `true` | Offer **Sound credits** in the settings sheet and at the foot of the contents overlay when the work's sounds carry an `attribution` (format 1.18). Turn it off only when your page shows these credits itself — see [Sound credits](#sound-credits-format-118) |
| `trackingContext` | `Record<string, string \| number \| boolean>` | — | Extra fields for the analytics `session_start` event (e.g. `embedHost` for chapter embeds) |
| `themeOverride` | `PwThemeOverride \| null` | — | Host-side widget theme on top of the manifest's `ui.theme` (format 1.10+); fields set here win, the manifest is not changed |

And emits these outputs:

| Output | Payload | Fires when |
|--------|---------|------------|
| `ready` | `void` | Manifest loaded, player ready |
| `panelChange` | `PlayerPanelChangeEvent`: `{ panel, chapter, panelId, previousPanelId? }` | Navigation to a new panel; `panelId` is its key in `chapter.panels`, `previousPanelId` the panel before it (unset for the first panel after a load) |
| `chapterChange` | `Chapter` | Chapter boundary crossed |
| `locationChange` | `PlayerLocation` | Reading position changed (cover, page, panel, canvas or scroll); keep it in the address bar with `locationUrl` so positions can be bookmarked and shared |
| `viewChange` | `PlayerViewChange`: `{ from, to, source }` | The view changed; `source` is `prompt` (first-visit sheet), `menu` (toolbar), `link` or `host` |
| `localeChange` | `LocaleCode` | Language switched |
| `variableChange` | `{ key, value }` | A story variable changed |
| `navigationAttempt` | `{ direction, target?, blocked? }` | Any navigation attempt; `blocked: 'outside-scope'` when a jump left the `chapterScope` |
| `chapterComplete` | `{ chapterId, panelId, isLastChapter }` | The reader reached a chapter's end panel (page view: its last page), once per chapter visit |
| `autoplayChange` | `boolean` | Autoplay switched on or off (toolbar, `autoplay` input, or the end of the work / scoped chapter); not for an off-screen suspension |
| `widgetEvent` | `WidgetEvent` | Reader acted on a content widget: `download`, `play` / `pause` / `ended`, `open` / `close` (format 1.10+) |
| `cameraChange` | `CameraState` | Canvas-view camera moved (throttled) |
| `paywallAction` | `{ action, gate, productId? }` | Reader clicks Buy (`purchase`) / Subscribe (`subscribe`) / Sign in (`login`) / Maybe later (`dismiss`) on the paywall |
| `ageVerified` | `AgeVerificationResult` | Reader answers an age gate |
| `likeChange` / `bookmarkChange` | `{ workId, … }` | Like or bookmark toggled (also persisted locally) |
| `closingAction` | `ClosingActionEvent`: `{ action: 'support' \| 'share' \| 'newsletter' \| 'feedback' \| 'link' \| 'made_with', … }` | Reader acted on the closing page (format 1.24); links have opened already |
| `error` | `Error` | Loading/runtime error |

---

## 🤝 Contributing

### Development Workflow

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Make your changes
4. Write/update tests
5. Run tests (`ng test player`)
6. Commit with conventional commits (`feat: add amazing feature`)
7. Push to your fork
8. Open a Pull Request

### Code Style

- **Angular:** Follow Angular style guide
- **TypeScript:** Strict mode enabled
- **Formatting:** Prettier (automatic)
- **Linting:** ESLint with Angular rules

### Commit Convention

```
feat: Add new feature
fix: Bug fix
docs: Documentation update
test: Add/update tests
refactor: Code refactoring
perf: Performance improvement
chore: Build/tooling changes
```

---

## 📈 Performance Targets

| Metric | Target | Guarded by | Last measured |
|--------|--------|------------|---------------|
| Bundle size (minified + gzipped) | ≤228KB | `size-limit` workflow on every PR (fails above budget) | 224KB entry file (budget raised from 212KB, 2026-12-18); plus what is loaded on demand: 7.5KB by works with sound effects, 3KB when a reader opens the sound credits, 1.2KB when a reader turns on Describe panels, 33KB for stage mode, 13KB by works with text blocks (2026-12-18) |
| Lighthouse Performance | >85 | manual run | desktop ✓; mobile 74, accepted for 1.0 (2026-09-26) |
| Accessibility | no serious/critical axe violations | `e2e/accessibility.spec.ts` (every modal, overlay and view) | ✓ in CI |
| Test Coverage | >80% statements | coverage report uploaded by CI | 80.4% (2026-09-27); 2154 unit specs (2026-10-28) |
| Frame Rate / memory | no long frames, no heap growth | `e2e/performance.spec.ts` | ✓ in CI |

The CI run summaries carry the current bundle size and coverage.

---

## 🌐 Browser Support

### Desktop
- Chrome/Edge 120+
- Firefox 120+
- Safari 17+

### Mobile
- iOS Safari 17+
- Android Chrome 120+

---

## 📄 License

**MIT License**

Copyright (c) 2025-2026 PanelWave Project

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

---

## 🎉 Acknowledgments

Built with:
- **Angular Team** - Frontend framework
- **RxJS Team** - Reactive programming
- **json-logic-js** - Condition evaluation
- **TypeScript Team** - Type safety

---

## 📞 Links

- **Documentation:** https://docs.panelwave.org/player/overview (package README: [projects/player/README.md](projects/player/README.md))
- **Specifications:** internal docs repo (`docs/technical/player/`)
- **npm Package:** [@panelwave/player](https://www.npmjs.com/package/@panelwave/player)
- **Live demo:** https://read.panelwave.org/peoplegraphics/47c9ebf3-6f56-4a4d-a75c-fe8c060df192
- **Demo app:** https://panelwave.github.io/player/
- **Schema:** https://panelwave.org/schema/1.0/panelwave.schema.json (manifest format 1.13.0)
- **Changelog:** [CHANGELOG.md](CHANGELOG.md)
- **Issues:** https://github.com/panelwave/player/issues
- **Source:** https://github.com/panelwave/player (moved from Bitbucket 2026-09-27)

---

**Version:** 2.2.0 on npm (format 1.13)  
**Last Updated:** 2026-11-11  
**Status:** Released (2.x; Angular 20 apps stay on 1.x); Testing & QA ongoing

### Releases

Full notes per version in [CHANGELOG.md](CHANGELOG.md).

| Version | Date | Highlights |
|---------|------|------------|
| 2.2.0 | 2026-11-09 | Selected hotspots stay marked; adaptive toolbar (no scrolling on notebooks); spoken lines only in the reader's language, in reading order |
| 2.1.0 | 2026-11-04 | Page view crops to a placement's frame on every screen size (format 1.13) |
| 2.0.1 | 2026-11-03 | Page links of both CMS page-id generations; branch placeholders stay hidden when reading starts from a link |
| 2.0.0 | 2026-11-02 | **Breaking:** built with Angular 21, peers `^21 \|\| ^22` (Angular 20 dropped); cover with `srcset` and a fixed box (no layout shift) |
| 1.12.0 | 2026-10-31 | Spoken lines and the Voices toggle (format 1.12) |
| 1.11.0 | 2026-10-30 | Per-language artwork (format 1.11) |
| 1.10.0 | 2026-10-28 | Content widget layers, widget theme (`ui.theme`), timed balloons (`showAtMs`) |
| 1.9.0 | 2026-10-27 | Chapter embeds (`chapterScope`), embed bridge protocol v2, `panelwave-embed.js` loader |
| 1.8.0 | 2026-10-19 | Layers sit where the CMS editor put them |
| 1.7.0 | 2026-10-18 | Embed bridge protocol v1 |
| 1.6.0 / 1.6.1 | 2026-10-16 | Timeline audio (`sequenceAudio`); cross-origin audio in CORS mode |
| 1.5.0 | 2026-10-14 | Standalone player package; balloons grow with their text; panel view fills the screen |
| 1.3.0 | 2026-10-04 | Reading position as a URL (`?page=` / `?panel=`, `locationChange`); on-device QR share; fullscreen button |
| 1.2.0 | 2026-09-29 | `panelChange` carries `panelId` / `previousPanelId`; Angular 21 and 22 accepted as peers |
| 1.1.0 | 2026-09-27 | Paywall products and product lists (format 1.6); inputs apply live after init |
| 1.0.0 / 1.0.1 | 2026-09-27 | First npm release via the release workflow (trusted publishing + provenance); repo moved to GitHub; CI, E2E and GitHub Pages demo live |

### Before 1.0
- **2026-07-25:** Responsive image variant selection (variant ladder `w640`–`w2560`, `image-variant-utils`)
- **2026-07-24:** Infinite-canvas view mode (format 1.4): `CanvasStageComponent`, `CanvasCameraService`, `viewModeOverride` input, `cameraChange` output
- **2026-07 (mid):** Typography style presets (format 1.3): `settings.typography.textStyles` / `balloonPresets` with `styleRef` cascade
- **2026-07-12:** Edge transitions rendered in panel view, with `outputPresets.defaultTransition` inheritance (format 1.2)
- **2026-07-02:** Video panels (format 1.1): `VideoSequencerService`, `VideoLayerComponent`, per-work/per-panel playback config
- **2026-04-14:** Integrated full speech bubble/balloon rendering from CMS (ComicBalloon SVG renderer, 9 balloon types, configurable tails, hide-border effects, per-character and per-bubble style overrides, panel + page view support)
- **2025-11-27:** Upgraded to Angular 20.3.14 with TypeScript 5.8.3
- **2025-10-16:** Completed Phase 6 (Advanced Features)
