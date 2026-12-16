# Standalone package — self-hosting one work

The standalone app (`projects/standalone`) is the player as a finished web
page for **one** work. A folder with this page and a work opens

- **from disk** — double-click `index.html` (a `file://` URL), and
- **from any static web space** — upload the folder by FTP/SFTP, into any
  sub-directory, and open its URL.

No server code, no build step and no PanelWave account are needed to read it.
The PanelWave CMS export **"Package with player (.zip)"** produces such a
folder; you can also assemble one by hand.

## Package layout

```
my-comic/
├── index.html            from the standalone build
├── player/               from the standalone build (main.js, polyfills.js, styles.css, media/ with the fonts and their licence files, LICENSE, VERSION.json)
├── panelwave.js          the work: window.PANELWAVE_MANIFEST = {…}; window.PANELWAVE_CONFIG = {…};
├── panelwave.json        the same manifest as plain JSON (optional; used over http when panelwave.js is absent)
├── panelwave.config.json the same config as plain JSON (optional)
├── assets/…              images, video, audio — referenced by RELATIVE paths in the manifest
└── fonts/custom-fonts.css  optional: @font-face rules for fonts you licensed yourself
```

The manifest must reference media by **relative** paths (`assets/img-a/w1280.webp`)
and must not set `assets.base`; the player then resolves every path against
the page. Absolute URLs (`https://…`) keep working but need a connection.

## Boot rules

1. `window.PANELWAVE_MANIFEST` (set by the classic script `panelwave.js`)
   wins. This is the only source that works from `file://`, where browsers
   block `fetch()` and module scripts.
2. Without it, on `http(s)`, the page fetches `./panelwave.json` and
   `./panelwave.config.json` (a missing config means defaults).
3. Without it on `file://`, the page explains that `panelwave.js` is missing.

Config (`PANELWAVE_CONFIG` / `panelwave.config.json`), all optional:

| Key | Default | Meaning |
|---|---|---|
| `locale` | `meta.default_locale` | Start language; used only when it is one of `meta.locales` |
| `showCover` | `true` | Open on the work's cover |
| `showToolbar` | `true` | Show the reader toolbar |
| `pageFormat` | chosen by screen size | Page format to show, e.g. `a4-portrait` (used when the work has pages in it) |
| `view` (or `viewMode`) | the player's rule | Start in `page`, `panel` or `scroll` view (`scroll` where vertical scroll view is offered). `?view=` in the page URL wins; a `?page=` link opens page view. |
| `balloonSize` | `auto` | Balloon size for low-vision readers (format 1.20): `auto` (the reader's choice, else the work's default), `normal`, `large`, `extra-large` (fixed; the switch hides). Panel view on tablets and larger; ignored in print renders. See [BALLOON_SIZE.md](BALLOON_SIZE.md). |
| `scrollView` | `auto` | Vertical scroll view: `auto` (phones and tablets where the work offers it), `on` (any screen), `off`. In a frame (`?embed=1`) it is `off` unless the URL says `view=scroll`. See [SCROLL_VIEW.md](SCROLL_VIEW.md). |
| `viewPrompt` | `true` (`false` in a frame) | The first-visit sheet that asks a phone reader for page or scroll view |
| `reducedMotion` | `false` (or the OS setting) | Hold animations at their end state, no autoplay |
| `chapters` | — | Per-chapter embed defaults `{ autoplay?, poster? }`, keyed by chapter id or uuid (see below) |
| `print` | `false` | Static print render: implies no cover, no toolbar, page view (never scroll view) and reduced motion, and adds the class `pw-print` to `<html>` for a print stylesheet. The CMS PDF export prints every page this way. |
| `printOptions` | — | Only with `print`: how content widgets print — `{ widgets: 'qr' \| 'card' \| 'hide', linkBase: '<reader URL>', attachments: { '<file id>': <page> } }`, see [CONTENT_WIDGETS.md](CONTENT_WIDGETS.md#print-renders). |
| `stage` | — | Stage mode for live readings: `true` or stage options (`StageOptions`, e.g. `{ "steps": "pages", "endCard": { "url": "<reader URL>" } }`) — see below. Never with `print`. |

Start language, first match wins: `?locale=` (or `?lang=`) in the URL, the
config's `locale`, `meta.default_locale`. Matching accepts the language alone
(`?lang=de` → `de-DE`).

Start page: `?page=<page id>` (a manifest page id such as `ch1-pg-A3`) opens
that page in page view, without the cover. CMS exports before 2026-11 count
page ids per chapter (`pg-A3` in every chapter): such a link opens the first
chapter's page unless `?chapter=` names one; a `ch2-pg-A3` link opens chapter
2's `pg-A3` on such an export.

### Chapter pages and chapter embeds

`?chapter=<chapter id or CMS chapter uuid>` locks the page to that chapter
(the shell's `chapterScope`): it starts at the chapter, never leaves it and
skips the work's cover unless `?cover=1`. More URL parameters: `autoplay`,
`toolbar`, `cover` (`1`/`0`), `spp` (seconds per panel). With
`?embed=1&origin=<host origin>` on http(s) the page also speaks the embed
protocol ([EMBED_PROTOCOL.md](EMBED_PROTOCOL.md)) — that is how the embed
loader `player/panelwave-embed.js` puts one chapter per iframe on a course
page ([MULTI_CHAPTER_EMBED.md](MULTI_CHAPTER_EMBED.md)). From `file://` the
bridge stays off.

The config may carry per-chapter defaults (the CMS export writes them from
the chapters' embed settings); the URL wins:

```json
{ "chapters": { "ch-2": { "autoplay": true, "poster": "assets/posters/ch-2.webp" } } }
```

### Stage mode (live readings)

With `stage` in the config, or `?stage=1` in the URL, the page shows the work
as a display for a live reading (`pw-stage`, [STAGE_MODE.md](STAGE_MODE.md)):
no balloons and no reader UI, the presenter clicks through panels or pages
with a clicker, the keyboard or a tap, music and sound effects play. It opens
on the start screen (preload, checks, sound test); `Escape` twice leaves the
stage for the reader at the position the reading reached. Everything is in
the package, so a reading runs offline from disk.

URL parameters refine the config's options: `steps=panels|pages|page-then-panels`,
`to=<page or panel id>` (last step), `motion=full|calm|none`, `loop=1` (booth
loop), and `?page=` / `?panel=` for the first step; `?stage=0` turns a
config's stage off. The CMS export writes `stage` into the package's
`stage.html`: `{ "endCard": { "url": … } }` with the work's public reader
URL for the end card's QR code when the work is published, else `true`.

```json
{ "stage": { "steps": "pages", "endCard": { "url": "https://read.panelwave.org/acme/night-shift" } } }
```

The page title is whatever `index.html` says; if it still carries the
placeholder `PanelWave`, the tab is named after `meta.title`.

## What a package does not do

- **No paywall, no analytics.** Everything in the package is readable; there
  is no server to check entitlements or receive events. The CMS export
  removes `paywall` and `tracking` from the manifest.
- **No commercial fonts.** The 14 open-licensed balloon font families (ten
  under SIL OFL 1.1; Coming Soon, Luckiest Guy, Permanent Marker and Rock Salt
  under Apache License 2.0) are included, in `player/media/` with
  `LICENSES.md` and `LICENSE-Apache-2.0.txt` next to them — keep those two
  files with the fonts. Ames Pro (Purastik Graphics) is not: it falls back to Comic Neue
  unless you license it and add `@font-face` rules in `fonts/custom-fonts.css`.

## Building

```bash
npm run build:standalone              # builds the library, then the app → dist/standalone-package/
npm run build:standalone -- --skip-lib
npm run test:standalone-build         # unit tests of the build script's rules
```

The Angular build emits `<script type="module">`, and it splits what the
player library loads on demand (the lettering of sound effects and the "Sound
credits" sheet, each behind a dynamic `import()`) into chunk files. Browsers refuse module scripts — and
with them every chunk — from `file://`, so `scripts/build-standalone.mjs`:

- bundles `main.js` and its chunk files back into **one** `main.js` (esbuild,
  `inlineChunks`): the code loaded on demand elsewhere is simply part of the
  page here, and the `import()` is a promise that is resolved already,
- rewrites the tags to classic `defer` scripts under `player/` and drops the
  `modulepreload` of the chunk,
- wraps `main.js` and `polyfills.js` in a strict-mode IIFE — as classic
  scripts their top-level `var`s would otherwise become `window` properties
  and collide with built-ins such as `window.name` (which coerces to a string),
- **fails the build** if a bundle still needs real module semantics afterwards
  (top-level `import`/`export`, `import.meta`, dynamic `import()`).

UI translations are bundled into `main.js` (`BundledTranslateLoader`), so the
page makes no request besides the work and its media.

## Tests

- Unit (Karma): `npx ng test standalone --watch=false --browsers=ChromeHeadless`
- E2E (Playwright): `e2e/standalone-package.spec.ts` builds packages into a
  temp folder and opens them from `file://` and from a static server
  sub-directory (needs `npm run build:standalone` first; skipped otherwise).
  Runs in chromium, firefox and webkit.
