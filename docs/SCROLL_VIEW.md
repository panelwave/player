# Vertical scroll view

Vertical scroll view is how a work reads on a phone the webcomic way. The
work's panels are stacked in one column at the width of the screen, and the
reader swipes up and down to read. The pictures load while the reader
scrolls. Page, panel and canvas view stay available in the toolbar's view
menu. On a phone's first visit, a sheet asks the reader which way to read.

Scroll view is part of format 1.20 (`FormatPreset.scrollView`, `scrollGap`,
`startView`, `PanelFormatView.scrollGapBefore`). The design and the
decisions behind it are in the CMS concept *Vertical scroll view on phones
and tablets* (`panelwave-cms/docs/improvements/scroll-view.md`). This file
describes the library and its hosts.

- [Quick start](#quick-start)
- [When scroll view is offered](#when-scroll-view-is-offered)
- [Which view opens](#which-view-opens)
- [Inputs and outputs](#inputs-and-outputs)
- [The strip](#the-strip)
- [Links and bookmarks](#links-and-bookmarks)
- [Hosts](#hosts)
- [Analytics](#analytics)
- [Accessibility](#accessibility)
- [Performance](#performance)
- [Tests](#tests)

## Quick start

A work offers scroll view on phones when its `mobile-portrait` output preset
says so:

```json
"settings": {
  "outputPresets": {
    "mobile-portrait": { "scrollView": true, "scrollGap": 0.05, "startView": "ask" },
    "tablet-portrait": { "scrollView": true }
  }
}
```

The player needs no new input for this. On a phone, `pw-player-shell` offers
the strip in its view menu and asks the reader on the first visit. To try it
on a desktop, offer it on any screen:

```html
<pw-player-shell [manifest]="work" scrollView="on" initialViewMode="scroll" />
```

## When scroll view is offered

| | Phone | Tablet | Desktop |
|---|---|---|---|
| Offered | `mobile-portrait.scrollView === true` | `tablet-portrait.scrollView === true` | no |
| First-visit sheet | when offered and the opening view is *ask* | same | never |

- **Device class.** It goes by the viewport's short side, not its
  orientation. Below 600 CSS px it is a phone, whatever the pointer. Below
  1100 px with a coarse primary pointer it is a tablet. Anything else (desktops,
  touch laptops, TVs) is neither. A phone turned sideways keeps the strip.
  A desktop window narrowed below 600 px counts as a phone, as it does for
  page view's format choice.
- **Home format.** Phones read the `mobile-portrait` preset and phone crops.
  Tablets read `tablet-portrait`, and fall back to `mobile-portrait` where a
  panel has no tablet entry.
- **`scrollView` input.** `auto` (default) applies the table. `on` offers scroll
  view on any screen with the mobile-portrait values; the CMS preview, demos
  and the MCP App use it. `off` never offers it. `viewModeOverride: 'scroll'`
  implies `on`, unless `scrollView` is `off`.
- **Never** on stage (`pw-stage`) or in a print render.
- **Canvas chapters** read as panels in reading order. Canvas view stays in
  the menu where the format enables it.

## Which view opens

First match wins:

1. Stage mode → the stage; print → page view.
2. The host or the link names a view: `initialViewMode`, `viewModeOverride`,
   `?view=`. A `?page=` link opens page view.
3. The reader's remembered choice (`PlayerPreferences.readingView`, stored with
   the player's other preferences), when scroll view is offered here.
4. The creator's start view (`startView: 'scroll' | 'page'`).
5. `startView: 'ask'` (the default) → page view, with the first-visit sheet
   on top.

The sheet (`pw-view-prompt`) offers **Page by page** and **Vertical scroll**.
A pick is remembered. Dismissing the sheet (swipe down, tap outside, `Escape`)
keeps page view for this visit, and the sheet asks again on the next one.
After two dismissals it stops asking until the reader picks a view in the
menu. On a phone or tablet, switching between page and scroll view in the
menu also updates the remembered choice.

Switching keeps the place:

- **scroll → page:** the page that holds the current panel.
- **scroll → panel:** the current panel.
- **page → scroll:** the page's first panel at the top.
- **panel or canvas → scroll:** that panel at the top.

## Inputs and outputs

New on `pw-player-shell` (see the README's *Component API* for the rest):

| Input | Type | Default | Description |
|---|---|---|---|
| `initialViewMode` | `'page' \| 'panel' \| 'scroll'` | — | View to open in; `scroll` only where scroll view is offered |
| `viewModeOverride` | `'auto' \| 'panel' \| 'canvas' \| 'scroll'` | `'auto'` | `scroll` switches to the strip (live) and offers it |
| `scrollView` | `'auto' \| 'on' \| 'off'` | `'auto'` | Where scroll view is offered (above) |
| `viewPrompt` | `boolean` | `true` | The first-visit sheet may ask; embeds pass `false` |

| Output | Payload | Fires when |
|---|---|---|
| `viewChange` | `PlayerViewChange`: `{ from, to, source }` | The view changed. `source` is `prompt` (the sheet), `menu` (the toolbar), `link` (a link's view) or `host` (an input) |
| `locationChange` | `PlayerLocation` with `view: 'scroll'` | The current panel of the strip changed. `offset` (share of the panel above the viewport's top) is for bookmarks only |

**Type change.** `ViewMode` gained `'scroll'` (`'page' | 'panel' | 'canvas' | 'scroll'`)
and `PlayerView` too. At runtime this is additive, but host code with an
exhaustive `switch` over these types needs the new case to compile.

Helpers: `parseLinkedView(value)` (`page | panel | scroll`, else undefined)
and `parseScrollViewHostMode(value)` (`auto | on | off`) validate host
options. `parseLocationSearch` / `locationUrl` read and write `view=scroll`.

## The strip

- **Width.** The container's width, at most 800 px, centred.
- **Crop.** A panel shows the part a phone's panel view shows (its phone
  crop, `formatViews['mobile-portrait'].minimalFocusRect`, or the whole panel), cut at the
  sides only, so it fills the width.
- **Gaps.** `scrollGap` of the home preset (a share of the strip width,
  default 0.05), overridden per panel by `scrollGapBefore`.
- **Background.** The strip lies on the work's page colour
  (`settings.typography.default_page_bg_color`). Chapter titles and cards
  written on it use the work's theme, or the default light or dark colours
  where the theme's text could not be read there.
- **Path.** The strip follows the story graph in reading order. Panels behind
  conditions show when their condition holds. A chapter without edges follows
  its pages in the format the player shows, each in its own reading order; a
  panel that is on no page is left out. Turning the device does not reorder a
  strip that is open.
  - A choice ends the strip in a choice card. Once a choice is made, the
    strip continues with that branch; *Change choice* goes back to the card.
  - A locked panel ends the strip in a lock card with the paywall, under the
    host's `purchaseUi` policy. An age gate ends it in a gate card.
  - A chapter starts with a divider. The work ends in an end card. A chapter
    embed ends in an *End of the chapter* card, and `chapterComplete` fires
    as in panel view.
  - A work with a closing page (format 1.24) has it below the end card, in
    the flow of the strip, without a back button. When it has share
    buttons, the end card leaves sharing to it.
- **Not in the strip:** edge and page transitions, the thumbnail strip, the
  side arrows, swipe navigation, double-click zoom. Autoplay is suspended
  while the strip is shown and restored afterwards.
- **Sound, motion, video.** They follow the *playing* panel: the current
  panel once scrolling has settled (400 ms, or slow enough). A fling past ten
  panels plays nothing on the way. Timeline music follows the last playing
  panel, so a fling does not cut it. `on-view` videos play while their panel
  plays.
- **Keyboard.** The usual scroll keys work. `J` / `K` move the focus to the
  next or previous panel, top aligned. A tap on a panel outside hotspots and
  footnote marks shows or hides the toolbar. The toolbar hides while the
  reader scrolls down and comes back on scrolling up, at the top and at the
  end.

## Links and bookmarks

`?panel=ch1-p022&view=scroll` opens the strip at that panel, where scroll view
is offered (elsewhere it opens panel view at that panel). The shell emits
`locationChange` with `view: 'scroll'`, and `locationUrl()` writes that
address. A bookmark stores the panel and the offset inside it. URLs carry no
offset.

## Hosts

| Host | How |
|---|---|
| Reader app (`read.panelwave.org`) | `view=page\|panel\|scroll` from the reader server (`__PW_READER__.view`) or the URL → `initialViewMode`. The address follows the strip at most once a second. In a frame (`embed=1`), scroll view is offered only with `view=scroll` (or `setOptions.viewMode` / `scrollView`), and the first-visit sheet never shows. |
| Standalone package | `PANELWAVE_CONFIG.view` (also `viewMode`), `scrollView`, `viewPrompt`, and `?view=` in the page URL. The strip's chunk is part of the package, so scroll view works offline. A print render never scrolls. In a frame: as in the reader app. |
| Embed protocol v4 | `config.initialViewMode` and `setOptions.viewMode` accept `'scroll'`. The new `setOptions.scrollView` (`auto` / `on` / `off`) sets the shell input; it is additive, with no protocol bump. `pw:state.viewMode` can be `'scroll'`. See [EMBED_PROTOCOL.md](EMBED_PROTOCOL.md). |
| Embed loader | `data-view="scroll"` / `mount({ view: 'scroll' })` add `view=scroll` to the frame URL. |
| Demo app | `?view=scroll&scrollView=on`, and *Vertical scroll* in the dev tools: Auto (the device rule), Offered (in the view menu on any screen), Open now, Off. In embed mode (the CMS preview), scroll view is off unless the host names it. |

## Analytics

| Event / field | Content |
|---|---|
| `session_start.initialView` | `cover`, `page`, `panel`, `canvas` or `scroll`: the view the session opened in. The event is held until the opening view is known. |
| `panel_view.view` | The view the panel was seen in. In scroll view, a panel counts as seen after 700 ms at least half on screen. |
| `view_change` | `{ from, to, source }`, as the `viewChange` output. In the default whitelist from format 1.20; hosts with their own whitelist must add it. |
| `dwell_time` | In scroll view: how long a panel was the current one (from 1 s), with `view: 'scroll'`. |

## Accessibility

- The strip follows the ARIA **feed** pattern: `role="feed"`, and
  `aria-busy="true"` for a moment while items are appended.
- Each item is `role="article"` with `tabindex="-1"`, `aria-posinset` and
  `aria-setsize` (−1 until the end is known). Its `aria-label` is the panel's
  description (format 1.19), else its main image's alt text. A chapter
  divider is labelled *Chapter 2: Title*, the cover with the work title.
- The item holding the focus is never unmounted. Balloon text stays in the
  DOM.
- The first-visit sheet is a modal dialog: focus on the first card, focus
  kept inside, `Escape` dismisses.
- The E2E suite runs an axe check on the strip (with a chapter divider and
  a choice card) and on the sheet.

## Performance

- **Lazy chunk.** The strip, its controller, its cards and the sheet load as
  chunks of their own (`loadScrollView()`). A desktop never downloads them. A
  phone fetches them as soon as scroll view is offered, before the reader
  picks it. A host that opens straight into scroll view waits for them before
  the first render. Reader app, initial bundle (estimated transfer): 236.4 kB,
  against 227.6 kB before scroll view (+8.9 kB; the concept's target was
  +3 kB). The rest is the shell's strip logic and the view menu, and moving
  that into the chunk as well is a possible follow-up. The chunks: strip
  7.3 kB, controller 5.9 kB, cards 2.4 kB, sheet 2.5 kB.
- **Mounting.** Items are absolutely positioned in a container of the total
  height. At most 14 panel items are mounted, and the rest give their
  elements back. Pictures preload up to six screens ahead, with the variant
  width = box width × device pixel ratio.
- **Measured (emulated mid-range phone, Chromium at 4× CPU throttling, the
  200-panel E2E work, four flings of 6000 px).**
  - Production build: 2 long tasks over 50 ms (max 59 ms).
  - Development build: 7 long tasks (max 64 ms).
  - At most 14 panel items mounted.
  - JS heap +0.6 MB over six round trips of 9000 px.
  - The first pass found three costs, all fixed:
    - a layout read in the item template, which forced a reflow on every check;
    - a panel border and an empty character list rebuilt on every check, which
      re-rendered every mounted panel;
    - the hidden thumbnail strip rebuilding its 200 items on every panel
      change.
  - The trace on a real mid-range Android phone is a hand check (Block Q of
    the concept).

## Tests

- **Karma.**
  - The pure parts: `scroll-device`, `scroll-layout`, `scroll-path`, `scroll-opening`, `view-prompt`.
  - The controller, `pw-scroll-view`, `pw-panel-body`, the cards, the sheet.
  - `player-shell.scroll.spec.ts`.
- **E2E.**
  - `e2e/mobile.scroll.spec.ts`: lazy loading, the bounded DOM, switching
    views, choice, lock and sound, the sheet, axe, `J` / `K`.
  - `e2e/mobile.scroll-performance.spec.ts`: the emulated pass above, with its
    numbers as report annotations.
  - `e2e/scroll-lazy.spec.ts`: a desktop downloads no strip chunk.
