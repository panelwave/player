# Changelog

All notable changes to `@panelwave/player` are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow
semver. The reader-facing product changelog lives on the docs site
(docs.panelwave.org → Changelog); this file tracks the library.

## [Unreleased]

## [2.17.0] — 2027-01-01

### Changed

- **Reading order of chapters without edges.** Where such a chapter has pages,
  the pages of the format shown now decide: page by page, each in its own
  reading order, in panel view, scroll view, the contents, the thumbnails, on
  stage and in `progress`. The chapter starts with the first panel on its
  pages, and a panel that is on no page is left out (a link or a hotspot still
  opens it). Before, the order of `chapter.panels` decided, which is usually
  the order the panels were made in, so scroll view could run backwards while
  page view was right. Chapters with edges, without pages or on a canvas read
  as before. `FlowEngineService.getNextInChapter` and `getPreviousInChapter`
  take the page format as a new last argument.
- **Background of the vertical scroll view.** The strip lies on the work's page
  colour (`settings.typography.default_page_bg_color`) instead of always on
  black. Chapter titles and cards written on it switch to the default light or
  dark theme colours where the work's own could not be read there.

### Fixed

- **Autoplay in the vertical scroll view.** A work that opened in scroll view
  with `autoplay` on moved on by itself, although scroll view has no autoplay
  and no button to stop it. It now waits for the next view, also when the host
  switches `autoplay` on while scroll view is open.
- **Public reader: cover over the strip.** A link that opens scroll view or a
  canvas chapter directly showed only the cover for up to eight seconds, because
  the cover drawn while the app starts waited for the page or panel view.

## [2.16.2] — 2026-12-28

### Fixed

- **Conditional balloons and artwork layers.** `SpeechBubble.visibleIf` was
  never evaluated: balloons for different choices all showed at once, one on
  top of the other. `resolvePanelVariant` now leaves out balloons whose
  condition does not hold, so every view, the voices, the timing and the
  footnotes see the same list. `visibleIf` on image, video, text and vector
  layers was ignored too; it now works like on every other layer kind. Without
  a variable context everything shows, as before, and the
  `{ "var": "prefs.speech" }` conditions of manifests before 1.3 are ignored.

## [2.16.1] — 2026-12-25

### Fixed

- **Closing page in the vertical scroll view.** The page now stands below the
  end card at the strip's full width. In 2.16.0 both shared one row, which
  squeezed the page to no width at all, so on phones in scroll view only a
  thin column of letters showed at the right edge.

## [2.16.0] — 2026-12-23

### Added

- **Closing page (format 1.24).** Top-level `closing` is a page from the
  creator after the work's last panel: a thank-you and a message, a support
  section (one payment link or steps from an amount on, with what a supporter
  gets and what is still in production), share buttons (copy link, QR code,
  share services, the device's share sheet), a newsletter and a feedback link,
  further links and a "Made with PanelWave" invitation (`madeWith.show: false`
  hides it). Sections without content are left out; a block with nothing
  but the invitation is no closing page.
  - **Where it shows.** In page, panel and canvas view it lies over the last
    panel: Next at the end of the work opens it, Back, Esc and its own "Back
    to the story" button return to the last panel. A jump, another view or
    the cover closes it. In the vertical scroll view it follows the end card,
    which then leaves sharing to it. A chapter embed shows it only when its
    chapter is the work's last; stage mode never does.
  - **Links are safe.** Only https addresses become links (feedback also
    `mailto:`); they open in a new tab without opener or referrer. Share
    links point at the work, not at the panel the reader is on: the host's
    `shareUrl`, else `distribution.canonical`, else the page's own address
    without panel, page, chapter and view parameters, each with `?lang=`.
  - **Analytics.** `closing_view {view}` once per session and
    `closing_action {action, target?, tierFrom?}` (never an address, an amount
    or a text) go through the tracking service.
  - **Hosts.** New output `closingAction` (links have opened already) and
    `openClosingPage()`, `closeClosingPage()` and `closingResult()` on the
    shell (the CMS preview shows the page while it is edited). New input
    `closingHost` says what a host handles itself (checkout, newsletter and
    feedback forms); until those modes ship every section is a link, and
    checkout mode falls back to `distribution.checkout.url`, else the
    section's own address. Embed protocol: outbound `closingAction`, inbound
    `closingResult` and `showClosing`, option `closingHost` (see
    docs/EMBED_PROTOCOL.md).
  - **Loaded on demand.** The page is a chunk of its own
    (`fesm2022/panelwave-player-closing-page.component-<hash>.mjs`, about
    6.4 KB minified + gzipped): a work without a closing page never downloads
    it, and a work with one only when the reader gets there (scroll view:
    when the end comes near). The entry file grew by 1.0 KB (227 KB of the
    228 KB budget).
  - **Forms (stage 1b).** Where the host takes them (`closingHost`), the
    newsletter section in form mode (with a consent text and an https
    `privacyUrl`) and the feedback section in form mode are forms: an
    address, a consent box that is never ticked in advance and the privacy
    link; 1 to 5 stars (`rating: 'stars'`), a text up to 2,000 characters and
    an optional address. The page checks the entry, hands it to the host
    (`closingAction` newsletter `{email}`, feedback `{rating?, text?, email?}`)
    and shows sending, the thank-you or the error from `closingResult`
    (new `confirm: true`: "please confirm the link in the e-mail"). A filled
    honeypot field looks sent and goes nowhere. Without such a host the
    section stays a link. The tracking never carries what the reader wrote.
  - **Embed bridge.** A form's entry (address, rating, text) goes only to a
    framing page that said it takes that form; any other host gets the bare
    `closingAction`. `closingResult` passes `confirm` on.
  - 39 interface texts (`closing.*`) in all 13 languages.
  - New types: `Closing`, `ClosingSupport`, `ClosingTier`, `ClosingPerk`,
    `ClosingShare`, `ClosingShareTarget`, `ClosingNewsletter`,
    `ClosingFeedback`, `ClosingLink`, `ClosingMadeWith`,
    `PanelWaveManifest.closing`; `ClosingHost`, `ClosingActionEvent`,
    `ClosingActionKind`, `ClosingResult`, `closingHasContent()`, `manifestClosing()`.
  - The share buttons and service addresses are shared by the share dialog
    and the closing page, and exported: `SHARE_PLATFORMS`, `SharePlatform`,
    `ShareService`, `shareServiceUrl()`, `sharePopupFeatures()`,
    `openShareService()`, `nativeShareAvailable()`. The share dialog's e-mail
    without a description now carries just the address in its body.
- **Reader app: closing forms.** The reader server's `closingForms` flags
  (`__PW_READER__`) switch on the forms the PanelWave API takes; the reader
  posts them to `/api/public/read/{team}/{work}/feedback|newsletter` next to
  the manifest and hands the answer to the page. A framing page that takes a
  form itself (`closingHost`) keeps it.
- **Reader app.** An embed passes its own address as the share address, so
  the closing page's share buttons point at the reader, and takes
  `closingHost` from `setOptions`. Review links drop `closing.share` unless
  the work has a canonical address (a private review link is not shared).
- **Standalone app.** Takes `closingHost` from `setOptions`.

### Fixed

- **Double tap switches the view on tablets and phones.** A double tap on a
  panel in page view opens it in panel view, and a double tap in panel view
  goes back to the page, as a double click does on a desktop. Touch browsers
  (iPadOS Safari above all) don't reliably send `dblclick` for a double tap,
  so the viewport now recognizes two quick taps itself. Drags, swipes and
  pinches don't count as taps.

## [2.15.0] — 2026-12-21

### Added

- **Reading arrows (format 1.23).** `Page.readingArrows` draws an arrow from a
  panel to the next one of the page, where the author found the order unclear:
  in page view, on stage page steps and in print. Where an arrow points is not
  stored; it follows the page's `readingOrder`. It sits by itself between the
  two frames, moved by the author's `offset`, turned by `angle` and sized by
  `scale`, and never leaves the box of the page's panels, so the phone fit
  does not cut it. The look is the work's
  `settings.typography.reading_arrow_style`: `arrow`, `chevron` or `triangle`,
  `clean` or `hand-drawn`, size, fill and outline (default: white with a black
  outline). On screen an arrow is at least 14 px long; print keeps the
  authored size.
  - **A branching page gives nothing away.** An arrow skips panels the reader
    decided against and stays away while the next panel waits behind an open
    choice.
  - The overlay (`pw-reading-arrows`) lies above the panels, takes no clicks
    and is hidden from screen readers; keyboard focus already follows the
    reading order. Panel, scroll and canvas view show no arrows. Pages without
    arrows render as before.
  - **Loaded on demand.** The engine is a chunk of its own
    (`fesm2022/panelwave-player-reading-arrows-<hash>.mjs`, about 2.8 KB
    minified + gzipped): a work without reading arrows never downloads it.
    The player asks for it when a manifest with a reading arrow is loaded;
    print renders wait for it. The entry file measured 226 KB in the size
    check (227 KB with the engine inside it; budget 228 KB).
  - `periodicNoise` is exported next to `seedHash` and `seededRandom`:
    the reading arrow chunk shares it with the main bundle.
  - New types: `ReadingArrow`, `ReadingArrowStyle`, `Page.readingArrows`.

## [2.14.0] — 2026-12-19

### Added

- **Text panels (format 1.22).** A `displayText` layer is a text block:
  chapter headings, part dividers, quotes, intertitles, dedications and end
  titles set as strong typography. Its words come by role (kicker, title,
  subtitle, body, attribution, number) and are fitted to the box; the
  style cascades from the format default through
  `settings.typography.display_style` and `displayStyles[styleRef]` to the
  layer's `style`. A panel whose only layer is a text block without a box is
  a text panel: it takes its box from the view (the screen in panel view,
  the frame in page view and print, the strip width × `stripHeight` in the
  vertical scroll view, the placement in canvas view) and is set again when
  that box changes. Placeholders `{chapter.number}` (`:roman`, `:00`),
  `{chapter.title}` and `{work.title}` resolve per language; chapters with
  `numbered: false` are not counted. Screen readers get the words as a
  heading, a blockquote or paragraphs next to the drawing. An optional quiet
  entrance (`enter`: fade, rise, lines) brings the words in when the panel
  is shown; reduced motion, print and stills show the end state. The scroll
  view draws no divider of its own before a chapter that opens with its
  heading; the stage-mode script reads the words; the table of contents and
  the thumbnail strip show a text panel as a tile of its ground and words.
  The engine (`utils/display-text.ts`) is synced from the CMS editor. See the
  README section *Text panels*.
  - **Lines never touch.** Headings are set with tight lines. Where a comma or
    a descender would run into the dots of an Ä on the next line, the engine
    opens the lines of that text as far as needed and fits it again.
  - **A text block on artwork keeps its place and proportions in every page
    frame.** In a frame of another shape than the picture, the block stays
    where it is on the picture, unstretched, as in the CMS editor's page view.
  - **Read aloud.** With voices on, a text block's take (`audioAssetId`) is
    the first voice line of its panel, before the balloons. With *Describe
    panels* on, a text panel without a spoken description of its own is
    described by that take. It is never heard twice. Stage mode stays silent.
  - **Chapter numbers skip chapters that are not numbered.** The table of
    contents, the thumbnail strip, the scroll view's chapter dividers, the
    notes overview and the presenter count as `{chapter.number}` does: a
    chapter with `numbered: false` shows its title alone. The table of
    contents keeps a chapter's number while the list is searched.
    `NotesOverviewChapter.number` can be `null` now.
  - **Loaded on demand:** the engine and its host are a chunk of their own
    (`fesm2022/panelwave-player-display-text-lettering-<hash>.mjs`, 13.2 KB
    minified + gzipped as the size check measures it, 11.5 KB in an Angular
    app's build). A work without text blocks never requests it; print
    renders wait for it. The entry file grows by 3.3 KB to 224 KB.
  - **New exports:** `DisplayTextLayerComponent`, `DISPLAY_TEXT_WAITING_CLASS`,
    the text panel helpers of `utils/text-panel.ts` (`isTextPanel`,
    `textPanelLayer`, `textPanelStripHeight`, `displayTextsFor`,
    `displayPlaceholderValues`, `textBlockLines`, `textPanelTile`, …), the
    text block types, `PanelEntranceState`, and from the balloon markup
    `parseBalloonText`, `stripBalloonMarkup`, `emphasisFace` and
    `balloonFontSpec`.
- **Demo:** a "Text Panels" work (`assets/text-panels-manifest.json`) with a
  dedication in a chapter that is not numbered, two chapter headings, a quote
  and an intertitle.

### Fixed

- **The toolbar no longer flickers at some widths.** Its buttons animated
  every property, padding and minimum width included, so the fit steps
  (labels shown or icons only) were measured halfway through the animation;
  when it ended the toolbar fitted again, and at some widths (1100 px with
  the demo work) it switched between two steps for good, several times a
  second. The buttons now animate only colour, border, position and opacity.
- **The library is in the entry file again.** In 2.13.0 the stage-mode
  script imported `stripBalloonMarkup`, which the public API did not export,
  so the bundler moved the whole library into a shared chunk behind a
  re-exporting `panelwave-player.mjs`. It worked, but the size check could
  not measure the entry. `stripBalloonMarkup` is exported now.

### Changed

- **Entry size budget 228 KB** (from 212 KB, owner decision 2026-12-18). The
  entry measured 219 KB in 2.12.0 (vertical scroll view) and 221 KB in 2.13.0
  (balloon marks), both released without the check; text panels bring it to
  224 KB.

## [2.13.0] — 2026-12-18

### Added

- **Bold and italic in balloon text (format 1.21).** `**bold**`, `*italic*`
  and `***bold italic***` letter in the bold and italic cuts of the balloon
  font; `\*` is a literal asterisk. On Ames Italic, bold letters in Ames Bold
  Italic and italic changes nothing; on Ames Regular, bold letters in Ames
  Bold Italic and italic in Ames Italic; other families get
  `font-weight: bold` / `font-style: italic`. The marks never show. Asterisks
  inside a word (`f*ck`) or between symbols (`#@*!`) and marks without a
  partner letter as typed. `pw-speech-bubbles` loads the emphasis faces
  before measuring, so balloons size for the wider bold letters; the
  stage-mode script shows the words without marks. The rules live in the
  synced engine module `balloon-markup.ts` (CMS master copy). See the README
  section *Bold and italic*.

### Security

- **Balloon text is lettered as text, never as HTML.** The balloon engine
  put a balloon's text into its measuring and lettering elements with
  `innerHTML`, so markup in a manifest's balloon text created elements and
  could run script in the reader. Both elements now get the text through
  `textContent`: `<`, `>` and `&` letter as typed. A balloon that used `<b>`
  or `<i>` for emphasis now shows the tags; the `**bold**` / `*italic*` marks
  of format 1.21 (this release) take their place.

## [2.12.0] — 2026-12-16

### Added

- **Vertical scroll view (format 1.20).** Phones read a work the webcomic
  way: all panels in one column at the width of the screen, swiped up and
  down, pictures loading a few screens ahead. It is offered where the work's
  `mobile-portrait` preset sets `scrollView` (tablets: `tablet-portrait`).
  `scrollGap` and `scrollGapBefore` set the space between panels, and
  `startView` decides what a new reader sees. Panels show their phone crop,
  cut at the sides. The strip follows the story graph:
  - A choice ends it in a choice card, with *Change choice*.
  - A locked panel ends it in an inline paywall card, an age gate in a gate
    card.
  - Chapters start with a divider; the work ends in an end card.
  - Sound, voices, motion and `on-view` videos follow the panel the reader
    settles on, so a fling plays nothing on the way.

  At most 14 panels are mounted. The strip, its cards and the sheet load as
  lazy chunks; desktops never download them. See
  [docs/SCROLL_VIEW.md](docs/SCROLL_VIEW.md).
- **First-visit sheet** (`pw-view-prompt`). On a phone or tablet where
  scroll view is offered, it asks *How do you want to read?* (Page by page /
  Vertical scroll), in all 13 UI languages. The choice is remembered
  (`PlayerPreferences.readingView`). A dismissed sheet asks again on the
  next visit, at most twice.
- **Balloon size for low-vision readers (format 1.20).** On tablets and
  larger, panel view's balloons can be *Large* (lettering at least 18 px) or
  *Extra large* (26 px). A balloon grows about its tail tip, stays inside the
  panel and re-wraps. The reader picks the size in Settings → Display or with
  the toolbar's **Aa** button; picking it in page view opens panel view. The
  choice is stored (`PlayerPreferences.balloonSize`) and keeps applying on
  every panel, visit and work. Works set `settings.ui.balloonSizeDefault` and
  can hide the switch (`showBalloonSizeToggle: false`). Phones, page, scroll
  and canvas view, stage and print keep normal balloons. New shell input
  `balloonSize` (`auto` / `normal` / `large` / `extra-large`), embed
  `setOptions.balloonSize`, `PANELWAVE_CONFIG.balloonSize`, and
  `session_start.balloonSize`. Texts in all 13 UI languages. See
  [docs/BALLOON_SIZE.md](docs/BALLOON_SIZE.md).
- **View menu** in the toolbar when three or more views are available
  (Page view, Panel view, Vertical scroll view, Canvas view).
- **`pw-player-shell` inputs and output:**
  - `scrollView` (`auto` / `on` / `off`) and `viewPrompt`.
  - `initialViewMode` and `viewModeOverride` accept `'scroll'`.
  - The `viewChange` output: `{ from, to, source }`.
  - `locationChange` reports `view: 'scroll'`, and `locationUrl` /
    `parseLocationSearch` read and write `?panel=…&view=scroll`.
  - New helpers `parseLinkedView` and `parseScrollViewHostMode`.
- **Analytics:**
  - `session_start.initialView` (the view the session opened in; the event
    waits until that is known).
  - `panel_view.view`; in scroll view, a panel counts after 700 ms at least
    half on screen.
  - The `view_change` event.
  - `dwell_time` per panel in scroll view.
- **Accessibility:** the strip is an ARIA feed of labelled articles (the
  panel's description, else its main image's alt text). `J` / `K` move the
  focus from panel to panel. The E2E suite runs an axe check on the strip and
  the sheet.
- **Embed protocol v4 (additive):** `initialViewMode` and `setOptions.viewMode`
  accept `'scroll'`, `setOptions.scrollView` is new, and `pw:state.viewMode`
  can be `'scroll'`. Embeds offer scroll view only when the host names it.
- **Hosts:**
  - **Reader app:** `view=` from the reader server (`__PW_READER__.view`) or
    the URL. The address follows the strip at most once a second. Frames get
    no sheet and no strip without `view=scroll`.
  - **Standalone package:** `PANELWAVE_CONFIG.view` / `scrollView` /
    `viewPrompt` and `?view=`.
  - **Embed loader 2.1:** `data-view` / `mount({ view })`.
  - **Demo:** *Vertical scroll* in the dev tools.

### Changed

- **`ViewMode` and `PlayerView` gained `'scroll'`.** At runtime this is
  additive, but host code with an exhaustive `switch` over these types needs
  the new case to compile.

### Fixed

- **`pw-speech-bubbles`** re-renders when its `minLetteringPx` input changes.
- **The hidden thumbnail strip** no longer rebuilds its items on every panel
  change. It builds them when it opens.
- **`getCurrentPanelId()`** remembers its answer instead of scanning the
  chapter on every call. Templates call it many times per check, which showed
  up with large chapters.
- **`manifestCharacters`** is one shared empty list for works without
  characters. A new `[]` on every check re-rendered the OnPush children that
  take it.
- **Overlapping balloons can be read:** a tap or click on a balloon brings
  it in front of the others, with its footnote marks; a balloon reached with
  the keyboard comes to the front too. On a phone balloons grow to stay
  legible and can overlap where the authored layout keeps them apart; the
  covered one is now one tap away. It stays in front when the page is laid
  out again (resize, fonts).
- **Balloons take taps:** the balloon styles never reached the balloons
  (they are drawn outside Angular's template, so the component's scoped rules
  did not match them), and every tap went through to the artwork: the tap
  that replays a balloon's spoken line (format 1.12) never reached it. Now
  only the balloon as drawn — body, tail, thought dots, lettering — takes the
  tap; the empty rest of its box (beside a long tail) lets it through to what
  lies below. A tap on a balloon no longer counts as a dead click on the
  artwork and no longer shows the toolbar.
- **Voices and the Audio toggle:** turning Audio off no longer silences the
  characters' voices, sound effects and spoken panel descriptions. Audio used
  to mute the player's master output, so a reader with Audio off heard no
  voices although the Voices toggle showed on. The Audio toggle now covers
  music, ambience and the sound outside the mixer (video sound, audio-player
  widgets, the video modal); sound effects, voices and descriptions follow
  only their own toggles. The master mute is left to stage mode (*All
  muted*). New engine API: `AudioEngineService.setMediaMuted()`,
  `isMediaMuted()` and `mediaMuted$` (master mute or media mute); video
  layers and widgets follow `mediaMuted$`.
- **Merged Audio button:** with music off and sound effects on (or the
  other way round) the button looked fully on — highlighted, speaker icon.
  It now shows the muted look in that state (`aria-pressed="mixed"` as
  before), and a click turns on what is off instead of muting the rest.

## [2.11.0] — 2026-12-14

### Fixed

- **Choice buttons:** the label of a small button no longer gets cut off. Its
  size followed only the button height, so a long word ("Drachenhöhle") lost
  both ends and a label of several lines spilled over the top and bottom. The
  label now takes the largest size (9–18 px) at which its longest word fits on
  one line and all its lines fit the button; at 9 px a word that is still too
  long breaks instead of being clipped.
- **Canvas view per format:** a chapter on the infinite canvas now opens in
  canvas view only in a page format whose output preset enables `canvasView`
  (as the schema defines it). Before, one preset with `canvasView` turned it
  on in every format, so a print render (A4 page, PDF export) of such a
  chapter showed the canvas camera instead of the page. A change of format
  (window resize) enters or leaves canvas view; a work without pages keeps
  the old rule (any preset).

## [2.10.0] — 2026-12-14

### Added

- **The UI in 11 more languages:** French, Spanish, Italian, Portuguese
  (Brazilian), Dutch, Polish, Romanian, Hungarian, Turkish, Ukrainian and Greek,
  as `assets/i18n/<lang>.json` next to English and German. The player already
  picks the file by the reader's base language (`pt-BR` → `pt.json`) and falls
  back to English, so hosts that copy `assets/i18n/*.json` (as the README
  shows) get them without a code change.
- **Standalone package:** bundles all 13 UI languages (it cannot fetch them
  from `file://`). That adds about 265 KB to its `main.js` (Cyrillic and Greek
  cost three times a Latin language: the build writes non-ASCII letters as
  `\uXXXX`); the initial bundle goes from about 1.11 MB to 1.38 MB (292 KB
  gzipped). Its build budget is raised from 1.2 MB warning / 1.6 MB error to
  1.5 MB / 1.9 MB (owner decision 2026-12-13). The library's own size budget
  (212 KB for `fesm2022/panelwave-player.mjs`) is unchanged: the translations
  are assets, not part of the library code.
- **`npm run test:i18n`** (also in CI): every UI language has exactly the keys
  of `en.json`, a non-empty text for each, the same `{{placeholders}}` as
  English, and is bundled into the standalone package.

## [2.9.0] — 2026-12-09

### Added

- **Two screens in a host's practice window.** A top-level embedded page (the
  CMS *Practice now* window) offers two screens. The stage window it opens
  says `pw:hello` to it, and the page answers with the work it got from its
  host (manifest, locale, entitlements, variables), on stage in the stage
  role. It answers only a window it opened, on its own origin. A framed page
  (the CMS preview) still offers no second window. See EMBED_PROTOCOL.md →
  "Two screens from a host's window".

### Changed

- **Start screen:**
  - *Open presenter window* is now **Use two screens**.
  - A line under it says which window is which: a second window opens for
    the projector, this one becomes the presenter window with the text to
    read.
  - The key list names `S` only where two screens are offered.
  - New texts: `stage.open_presenter_hint`, `stage.keys_presenter`,
    `stage.keys_leave`.

### Fixed

- **Start at list language.** The *Start at* list and the console's jump list
  were built before a late language file arrived, so they stayed in English
  ("Where the link points"). They are now built again when the language or
  its texts change (`stageTextChanges`).
- **Singular forms.** A count of one now reads in the singular, for example
  "1 video panel streams" instead of "1 video panels stream". New texts:
  `stage.*_one` for `ready_failed`, `check_locked`, `check_age`,
  `check_videos` and `choice_descriptions`.
- **Panel transitions keep the outgoing panel's size.** During a cross-fade or
  slide in panel view, the outgoing panel took the next panel's box. When the
  two panels had different shapes, it visibly shrank or grew before it faded.
  It now keeps its own box, centred where it was shown, and its balloons and
  border keep it too. This affects stage mode and the reader alike. Overlays
  of the incoming panel now measure its own container
  (`getContainerWidth()` / `getContainerHeight()`), not the outgoing one,
  which comes first in the DOM.
- **The panel box follows its container.** Panel view measured the panel's
  box only on a window resize. A container that changed size on its own (a
  host's layout, the stage show going full-window) left the panel at its old
  size until the next step, and the step then resized it. The viewport now
  watches its container with a `ResizeObserver`.

## [2.8.0] — 2026-12-09

### Added

- **Stage mode (live readings).** `pw-stage` shows a work as a display for a
  live reading: projector, clicker, no balloons, music and sound effects.
  - **Options:** `StageOptions` on `pw-stage` / the shell's `stage` input,
    from a host config or the URL (`parseStageOptions`: `stage=1`, `steps`,
    `to`, `motion`, `loop`, `role`). The steps are panels, pages, or a page
    then its panels. The range runs from / to a page, panel or chapter.
  - **Stage rules:** balloons, captions and voices off; sound-effect
    lettering on. Footnotes, hotspots, widgets and reader UI are hidden.
    Branch choices go through a stage chooser (digits). Live toggles:
    balloons, lettering, descriptions, music, all sound, curtain, cover,
    autoplay.
  - **Input:** a key map for clickers (`PageDown` / `PageUp`, `B` / `.`,
    `F5` / `Escape`), the keyboard, mouse and touch. There is a 250 ms
    bounce guard, a click during a transition finishes it, a typed page
    number + `Enter` jumps to that page, and `Escape` asks once.
  - **Motion:** authored camera moves play. A slow drift moves panels
    without one, except panels flagged `x-stage-still`. The stage fallback
    transition replaces `none` / `cut`; *Calm* fades and *None* cuts.
  - **Sound:** music loops within the range, and the curtain ducks it.
    Sound effects play with their panel, or on click (`sfxCue: 'click'`).
    The start screen has a sound test with a level meter. The music volume
    and the start-screen choices are remembered per work on the device.
  - **Start screen:** the checks (locked panels, age gate, content
    warnings), the choices, the preload of the range (images, sounds and
    fonts held as blobs, 600 MB budget) and a cover card.
  - **End card:** a QR code (`endCard.url`), the creators and the sound
    credits. A booth loop (`loop`) has no end card. A screen wake lock runs
    during the reading.
  - **Presenter window:** with two screens, the laptop shows the console
    (`pw-stage-presenter`): the text to read in speaking order with
    speakers and manner words, the next picture, a clock with a target, all
    controls, volumes, a jump list and the sound credits. The stage window plays on the
    projector. They talk over `postMessage` on the window reference
    (protocol v1, also between `file://` windows). The stage window is the
    single executor. A lost stage window can be opened again where the
    reading stands. `StageOptions.presenter: false` turns it off.
  - **Lazy chunk:** the show is a chunk of its own, which `pw-stage` loads
    when rendered. Hosts with their own chrome use `loadStage()` /
    `StageKit`. The pure helpers (`buildStageSteps`, `stageRangeReport`,
    `stagePreloadPlan`, …) and `StageContextService` are in the main bundle.
    The size check measures the entry file at 209 KB (197 KB before stage
    mode; budget raised to 212 KB); the show chunk is 33 KB.
  - **Hosts:** the reader app (`?stage=1`; the end card links the canonical
    URL; `Escape` returns to the reader), the standalone package
    (`PANELWAVE_CONFIG.stage`, `stage.html` from the CMS export) and the
    demo / embed bridge (`EmbedOptions.stage`, capability `stage`, no
    protocol version step).
  - **Docs:** [docs/STAGE_MODE.md](docs/STAGE_MODE.md).
- **Panel descriptions (format 1.19).** `Panel.accessibility`:
  - **Alt text:** `accessibility.alt` is the `alt` of the panel's main image
    (its first image layer) in panel, page and canvas view, and the name of
    its page-view tile; without it the image keeps its asset's alt.
  - **Spoken description:** `accessibility.audioAssetId` (an audio item,
    role `description`, a take per locale) plays when the reader enters the
    panel, before the panel clock starts: timed balloons, their spoken lines
    and sound effects follow it. Music and ambience are lowered by 6 dB
    under it; the balloons' lines wait (`BubbleVoiceService.setHeld`). Only
    the current panel is described; leaving it stops the description; a
    language switch reads the panel again. It plays on the new
    `description` bus, which the Voices toggle does not mute.
  - **Other audio of role `description`** (a `Panel.audio` track, a timeline
    track) plays on that bus too, and Describe panels mutes the bus while
    off, so it is heard only with the toggle on, as the schema says.
  - **Describe panels** toggle in the toolbar and the settings sheet, offered
    when the work sets `ui.controls.showDescriptionsToggle`; it starts from
    `settings.ui.descriptionsDefault` (off) and keeps the reader's choice
    (`PlayerPreferences.descriptions`), tracked as `descriptions_toggle`.
  - **Autoplay** adds the description's `durationMs` to the panel's time and
    holds a panel while its description still speaks.
  - **Loaded on demand:** the playback is a chunk of its own (about 1.2 KB
    minified + gzipped), fetched the first time Describe panels is on.
  - Exports `PanelDescriptionService`, `panelDescriptionAssetId`,
    `panelDescriptionText`, `layerAltText`. `AudioEngineService.setRoleDuck`
    takes a `source`: ducks of different sources (widget, description) no
    longer undo each other; the deepest applies.
- **Library voice credits (format 1.19).** `meta.voice_credits` lists the
  voices from a voice library that a work's audio uses, each with the person
  who shared it. The Sound credits sheet names them after the sounds: the
  voice's name, "by" its owner, a "Voice" line with the library, and the
  owner's page as the source link (http(s) only). A work with voice credits
  and no credited sound offers the sheet too (`manifestHasSoundCredits`).
  `soundCredits()` returns them as entries with `library` set (ids `voice#1`,
  `voice#2` …); `voiceCredits()` returns only them. Type `VoiceCredit`; new
  text `sound_credits.voice` (en, de).

## [2.7.0] — 2026-12-04

### Added

- **Sound effects (format 1.18).** A new layer kind `sfx`: a word as display
  lettering — BOOM, KRAK, ドドド — with an optional sound.
  - **Lettering:** `pw-sfx-layer` draws it with the engine the CMS editor
    uses (`utils/comic-sfx.ts`, synced from there): the lettering is fitted
    to the layer box — there is no font size — and scales with the artwork.
    Styles come from the work's SFX style sheet
    (`settings.typography.sfx_style` → `sfxStyles[styleRef]` → the layer's
    `style`): face, fill or gradient, two outlines, shadow or 3-D block,
    bend, wave, growth, slant, seeded jitter, vertical writing. Scripts
    whose letters join are drawn as one run.
  - **Time:** `showAtMs` waits on the panel clock timed balloons use; the
    lettering then appears with its style's entrance (`pop`, `slam`,
    `shake`, `fade`, `wipe`). Print, static copies and reduced motion show
    it at once. Autoplay waits for the last sound effect of a panel.
  - **Sound:** `assetId` plays once on the SFX bus at
    `showAtMs + soundOffsetMs` after the panel is entered
    (`PanelAudioService`); a refused sound is not played late. The SFX
    toggle silences it and leaves the lettering; the speech toggle does not
    hide sound effects.
  - `visibleIf` applies; clicks pass through the lettering; the accessible
    name is the layer's `alt`, else the word.
  - **Loaded on demand.** The lettering engine and what draws a sound effect
    are a chunk of their own
    (`fesm2022/panelwave-player-sfx-lettering-<hash>.mjs`, about 7.5 KB
    minified + gzipped): a work without sound effects never downloads it.
    The chunk is asked for as soon as a manifest with a `sfx` layer is
    loaded (`ManifestService.usesSfx()`), print renders wait for it, and the
    standalone package carries it inside `main.js`. With sound effects the
    entry file measured 193 KB in the size check (199 KB with the lettering
    inside it, 191 KB before them); with the sound credits below it is
    194 KB (budget 195 KB).
  - **Cheap to show.** A sound effect is laid out when its word, style, box,
    language or font changes — not for a clock transition, a zoom or a
    change detection that changed nothing — and only once its panel is
    shown. One listener on `document.fonts` serves all of them; a face that
    arrives re-draws only the sound effects lettered in it. The entrances
    are Web Animations on transform, opacity and clip that leave nothing on
    the element (`pw-sfx-enter-<name>` marks a running one).
  - **On time.** The faces and the sounds of the sound effects on the next
    panels are fetched while the reader is on the panel before, like the
    artwork (not with `settings.preload.strategy: "none"`, not for a panel
    the paywall locks); a sound timed later than its panel is fetched when
    the panel is entered (`AudioEngineService.prepare`). While the reader
    has sound effects or everything muted, their sounds are neither fetched
    nor started.
  - Exports: `SfxLayerComponent` (the host element), `loadSfxEngine()` for
    the engine (`resolveSfxStyle`, `layoutSfx`, `sfxPaintToSvg`, … — it
    loads the chunk), `sfx-utils`, `seedHash` / `seededRandom`, the types
    `SfxLayer`, `SfxStyle`, `SfxEngine`, `AssetAttribution`. Demo work
    **Sound Effects**.
- **Sound credits (format 1.18).** An audio catalog item may say where its
  sound comes from (`AssetCommon.attribution`: title, author, source,
  licence, licence address, changes, `required`). `required: true` means the
  licence demands the credit (CC BY): whoever plays the sound must make it
  reachable for the audience. The player does that with a **Sound credits**
  sheet (`pw-sound-credits`).
  - **What it lists:** every audio item whose attribution names a title, an
    author, a source or a licence — title and author, the licence
    (`CC-BY-4.0` reads "CC BY 4.0") and the source as links, the note on
    changes. Required credits come first, each group by title: the order of
    the CMS exports (`CREDITS-sounds.txt` of a package, the credits card of
    a video).
  - **Where:** an entry in the settings sheet (under Audio) and at the foot
    of the contents overlay — only for a work that has such sounds.
  - **Links:** only `http(s)` addresses become links; they open in a new tab
    with `rel="noopener noreferrer"`. Any other source is shown as text, any
    other licence address is left out.
  - **Dialog:** Esc, the close button or a press on the backdrop closes it.
    It lies over the sheet it was opened from, which keeps its state
    (unsaved settings survive the visit): Tab stays inside, no key reaches
    the sheet below or the story, the focus returns to the entry, and a long
    list scrolls with the keyboard.
  - **Hosts:** the new input `showSoundCredits` (default `true`) switches
    the two entries off for a host that prints the credits itself;
    `openSoundCredits()` / `closeSoundCredits()` on the shell open the sheet
    from a host's own menu. `loadSoundCredits()` gives the list the sheet
    shows (`soundCredits(manifest)`: `SoundCredit[]`), `licenseLabel` and
    the sheet's component; `manifestHasSoundCredits(manifest)` and
    `isCreditedSound(item)` answer without loading anything.
  - **Loaded on demand.** The sheet and its list are a chunk of their own
    (`fesm2022/panelwave-player-sound-credits-sheet-<hash>.mjs`, 3.0 KB
    minified + gzipped), fetched when a reader opens the sheet. A work
    without attributions never asks for it; the standalone package carries
    it inside `main.js`. The entries, the loader and the outlet cost the
    entry file 1.1 KB.
  - **Texts:** `sound_credits.*` in `assets/i18n/en.json` and `de.json`;
    English is built into the chunk for hosts whose copy of these files is
    older.
  - **Reader app:** leaves the entries on. Its page is the player and
    nothing around it — no creators, no imprint — so the sheet is where a
    reader finds the credits.
  - Demo work **Sound Effects** names its three sounds; the demo app's
    `?soundCredits=0` shows a host that switched the entries off. E2E
    `sound-credits.spec.ts` (also from disk in the standalone package); the
    consumer smoke checks that the chunk stays lazy in a host's build
    (Angular 21 and 22).

### Fixed

- **Licence of four bundled balloon fonts.** Coming Soon, Luckiest Guy,
  Permanent Marker and Rock Salt are under the Apache License 2.0, not the
  SIL OFL 1.1 that `LICENSES.md`, both READMEs, the standalone docs and the
  font stylesheet named for all fourteen families (the font files say so
  themselves; the other ten are OFL 1.1). `LICENSES.md` now gives the licence
  and the copyright notice of every family as its files state them. The
  Apache License asks that a copy of its text goes with every copy of the
  fonts, and the folder shipped no licence text at all — the OFL was a link:
  `src/assets/fonts/balloon/LICENSE-Apache-2.0.txt` is new and part of the
  npm package. The standalone package and the demo and reader builds copy
  `LICENSES.md` and that text into `media/`, next to the font files
  (`angular.json`); `build:standalone` fails when they are missing. Hosts
  that build the fonts into their own app copy the two files the same way
  (README → Balloon Fonts).
- **Layer rotation.** A layer's static `rotation` (degrees, about the centre
  of its box) is applied for every layer kind. Manifests have carried the
  field since 1.0 and the CMS editor lets authors turn layers, but the
  player drew them unturned. The background layer stays as it is; a
  keyframed rotation adds to the static one.

## [2.6.0] — 2026-12-03

### Added

- **Panel footnotes and sources (format 1.17).** `Panel.footnotes` holds
  notes and source references; the top-level `sources` list holds sources
  that footnotes cite with a place (`locator`, e.g. "p. 45").
  - **Marks:** each footnote shows as a small numbered mark — on its
    balloon or caption (`bubbleId`; the mark follows the balloon's place,
    growth and `showAtMs` reveal), at a point of the artwork (`anchor`), or
    in the panel's corner (one mark for several, "4+"). A balloon's marks
    sit just outside its outline — the real one: a caption's box or the
    balloon's squircle — covering the stroke, never the lettering, in a row
    from the top corner along the top edge whose numbers read in the work's
    direction (left to right, the last at the corner; mirrored for
    right-to-left works); under a caption hung from the top edge. Marks use the work's
    widget theme, keep a 24 px target and stay inside the visible part of
    the panel. A balloon that is hidden (speech off, a variant without it)
    moves its marks to the point or the corner.
  - **Numbers** run through each chapter in the reading order of the page
    format shown (`footnoteStartNumbers`), so the A4 and the phone pages may
    number one footnote differently. A withheld panel's `x-footnote-count`
    keeps the numbers after it.
  - **Footnote sheet** (`pw-footnote-sheet`): a mark opens the panel's
    footnotes in a sheet at the lower edge — kind, citation with its place,
    text in the safe Markdown subset, a link that opens in a new tab. Esc,
    the close button or a press outside close it; it closes when the panel
    (panel view) or page (page view) is left; autoplay waits while it is
    open. `footnoteOpen` is tracked.
  - **Notes & sources** (`pw-notes-overlay`): a toolbar entry lists every
    note by chapter and the source list; a note opens its panel and sheet.
  - **Footnotes toggle:** toolbar and Settings switch the marks off
    (`settings.ui.footnotesDefault`, the reader's saved choice wins;
    `ui.controls.showFootnotesToggle: false` hides the switch).
  - **Print:** a print render draws the marks only with
    `printOptions.footnotes: "show"` (exports that append "Notes & sources").
  - **Code:** `utils/footnote-marks` (numbering, resolution, mark
    placement — synced from the CMS like the balloon engine),
    `FootnoteService`, `FootnoteMarksComponent`, `FootnoteSheetComponent`,
    `NotesOverlayComponent`; `pw-speech-bubbles` takes `footnoteMarks`;
    `pw-viewport` and `pw-canvas-stage` take `footnotes` /
    `footnotesEnabled` / `activeFootnoteId` / `rtl` and emit
    `footnoteActivate`. Demo work "Footnotes" (format sample 21).
- **Balloon styles (format 1.17).** A second axis next to the balloon type:
  `BalloonConfig.strokeStyle` (`solid`, `dashed`, `dotted`, `brush`,
  `rough`, `none`), `fillFade` (soft edge, px) and `fillOpacity`. Every style
  works with every type; a whisper breaks the line of any style into dashes.
  Brush and hand-drawn lines are seeded by the bubble id. The synced engine
  gains `balloon-outline.ts` and `seeded-noise.ts`; it now builds one paint
  list that the SVG renderer translates (the CMS editor's canvas uses the
  same list). The overlay keeps a balloon's ink outset, not only its stroke,
  inside the panel. Demo work **Balloon Styles**, E2E desktop + phone.
- **Fonts the work declares (format 1.17).** `font` catalog items
  (`AssetCatalogItemFont`, `FontVariant`, `assets.base.fontsBase`) are
  registered by the new `FontLoaderService` as `FontFace`s before the first
  render — without downloading them: the browser fetches a face when text
  first uses its family. A family the host page declares wins; only http(s),
  relative and `blob:` URLs are used; faces are removed on the next manifest
  and on destroy. Print renders load every declared font up front (at most
  8 s). New input `loadManifestFonts` (default `true`). The balloon overlay
  asks again for font specs it checked before the fonts were registered.
  Demo work **Custom Fonts** (Kalam, SIL OFL), E2E for a declared font, an
  unused one and a missing file.

### Changed

- `strokeWidth: 0` draws no line (it used to fall back to 2 px).
- The SVG of a balloon paints the fill and the line as separate elements
  (`<g class="pw-balloon-fill">` when the fill fades or is see-through);
  `hideBorder` clips with a `<path>` and ids `pw-balloon-clip-N`. At a
  `renderScale` other than 1 the whisper dashes and the thought-trail
  circles scale with it, as in the editor.

### Fixed

- **Page view: video panels whose layers share an id play again.** Layer ids
  are only unique within their panel, and a video import names every
  panel's video layer `layer-video`. The video sequencer and the video
  controller keyed their registries by the bare layer id, so the panels of
  a page overwrote each other: only the last panel's video stayed
  registered, and the sequence waited for the dwell times of all panels
  before it (about 100 s on *Glass Half*) before anything played. A video's
  runtime id is now the panel key plus the layer id (`videoInstanceId`);
  panel-view autoplay matches the same ids.

## [2.5.0] — 2026-12-01

### Added
- **Scroll text reading layout (format 1.16).** `ScrollTextLayer.layout:
  "reading"` turns a scroll text into a page of text, e.g. a chapter's
  opening essay.
  - **Size:** the text follows the page format, not the box: 14 px on an A4
    frame (10.5 pt), 16 on phones, 18 on tablets, 20 on Desktop, 40 on
    Bigscreen, scaled with the page. A text style's `sizePt` counts against
    10.5 pt.
  - **Measure:** at most ~70 characters per line.
  - **Columns:** a landscape box gets two columns when two readable columns
    fit. The first `---` line starts the second column. Otherwise the text
    is one centred column, narrower than a wide portrait page and full
    width on a phone.
  - **Too long:** two columns that don't fit shrink (down to 70 %), then fall back
    to one scrolling column. Print shrinks them to fit.
  - **Code:** the page canvas (page view) and `pw-viewport` (panel view)
    carry the page's reading size as `data-pw-reading-px` and
    `data-pw-frame-w/h`. New `utils/reading-layout`, which the CMS editor
    copies. Demo work "Reading Layout" (format sample 20).
- **Thematic break in the scroll-text Markdown.** A line of `---`, `***` or
  `___` renders as `<hr>`: a short centred divider, or the column break in
  the reading layout.

### Changed
- **Page view letters paper pages smaller.** On DIN A4 and US Letter pages
  the balloons' readability floor is 7 px instead of 9
  (`MIN_LETTERING_PX_PAPER`, `pageMinLetteringPx(format)` in
  `utils/balloon-config`). A paper page is narrow, so the 9 px floor made its
  balloons ~2.5× the page's own lettering: far larger, relative to the art,
  than on a Desktop page. In print that is ≈ 5.3 pt (was 6.75). New
  `pw-speech-bubbles` input `minLetteringPx` (default 9). Panel view and the
  other formats are unchanged.

### Fixed
- **Scroll text prints its whole text (PDF export).** In a print render a
  scroll text was laid out at its design size (the box in the panel's
  reference space) and zoomed into its frame, anchored top-left. On a frame
  of another shape, such as a tall A4 frame, that left a small card whose
  text shrank and was cut off. Scroll text is now laid out in its real box,
  in either layout, and shrunk to fit. Other widgets keep their print
  miniature.
- **Scroll-text Markdown gets its styles.** The heading, paragraph, list,
  link and code rules never reached the text: it is rendered through
  `innerHTML`, and Angular's style encapsulation scoped the rules away. They
  apply now (`::ng-deep` under `.content`), so headings are 1.3/1.15/1em
  instead of the browser's 1.5em, and paragraphs have 0.7em spacing.
- **Page view: balloons stay inside a framed panel's visible part (format
  1.13).** Balloons are placed on the image box, but a framed placement shows
  only its frame (`vx`/`vy`/`vw`/`vh`). Lettering grown to the reading size
  (about the tail tip) was kept inside the box, not the frame, so a balloon
  near a cropped edge was cut off. `pw-speech-bubbles` has new `visibleX`/
  `visibleY`/`visibleW`/`visibleH` inputs (fractions of the box). Page view,
  including the outgoing page of a page transition, passes the frame. Every
  balloon is now kept inside the frame: the size limit, the slide and the
  edge glue. Panel and canvas view show the whole box and are unchanged.

## [2.4.0] — 2026-11-20

### Added
- **Embed protocol 4** (docs/EMBED_PROTOCOL.md), for hosts that list and
  sell works; v1–v3 hosts keep working unchanged.
  - **Port handshake:** with `?bridge=<nonce>`, the first `pw:connect` that
    carries this nonce and a `MessagePort` moves the bridge onto the port
    for good. A second connect is refused and window messages are ignored
    from then on. App hosts on `capacitor://` and `ionic://` connect this
    way (`normalizeOrigin()` accepts both).
  - **`pw:hello`** reports protocol 4, the channel context (`channel`,
    `listing`) and `capabilities`: `port`, `progress`, `restore`, `resize`,
    `privacy`, `purchaseUi`, `fullscreenRequest`. The demo app announces
    none.
  - **Privacy mode:** `track=0` or a `setPrivacy` message turns
    `TrackingService` off — nothing is queued or sent; `session_start` waits
    in memory and goes out on opt-in.
  - **New events:** `progress` (debounced 2 s and on `pagehide`, with the
    share of the chapter's reachable panels seen), `resize`
    `{ aspect, minHeight }` and `fullscreenRequest` (for WebViews without
    the Fullscreen API, when the host sets `hostFullscreen`). New messages
    `setPrivacy` and `restore` (continue at a panel, variables first; same
    as `config.resume`).
  - **Purchase UI policy** `purchaseUi` (`in_place` / `link_out` /
    `hidden`, URL `pui`) in the paywall overlay. A host that runs its own
    checkout answers `paywallAction` with `purchaseHandled`; for now the
    player only hands it to the app.
  - **Reader app:** the channel context (`ch` / `lid`) comes only from the
    reader server after its check, never from the page URL, and is added to
    `session_start`.
- **Host SDK 2.0.** `panelwave-embed.js` (served as
  read.panelwave.org/embed.js) becomes a host SDK; guide with plain JS,
  Angular, React and app examples in docs/EMBEDDING.md.
  - `PanelWave.mount(element, { src, chapter?, channel, locale, theme,
    loading: eager | lazy | click, poster, privacy, purchaseUi, resume,
    frame, … })` returns a handle with `on` / `off`, `navigate`,
    `setLocale`, `setTheme`, `setPrivacy`, `restore`, `setOptions`,
    `purchaseHandled`, `getState`, `destroy`, `frame` and `transport`.
  - Whole-work embeds: `data-chapter` is optional. New attributes
    `data-channel`, `data-track`, `data-purchase-ui`, `data-theme`,
    `data-sandbox` and `data-allow`.
  - Every frame gets a bridge nonce. The SDK offers a `MessagePort` on load
    and on a v4 hello, adopts the first port that answers and re-sends its
    start-up messages over it; v1–v3 pages keep the origin-checked window
    path.
  - The SDK applies `resize` (box aspect and minimum height) and
    `fullscreenRequest` (the box fills the window in WebViews).
  - `frame: { sandbox, allow }` (or `data-sandbox` / `data-allow`) sets the
    iframe's sandbox tokens and permissions policy before the frame loads.
    Malformed values are dropped; without the option the frame has no
    sandbox and `allow="autoplay; fullscreen"`.
  - Also built as an ES module with typings: `@panelwave/player/embed` (new
    `exports` entry). `window.PanelWaveEmbed` stays. 5.7 KB gzipped.
- **Format 1.15 types.** `Meta` gains the optional distribution metadata
  (`subtitle`, `synopsis`, `format`, `publication_type`, `release_kind`,
  `genres`, `keywords`, `rating`, `series_info`, `identifiers`,
  `publisher_info`, `license_info`, `original_language`, `translation`,
  `ai_disclosure`, `facts`), `Creator` gains `role_code`, and the manifest
  an optional top-level `distribution` block (new `Distribution` type). The
  player carries these fields; it doesn't render them.

## [2.3.0] — 2026-11-12

### Added
- **Panel borders (format 1.14).** The player now draws the line around
  every panel — in page, panel and canvas view, and therefore in every print
  export (PDF, CBZ, webtoon, EPUB, KDP) rendered through the standalone
  player. The work's `settings.typography.panel_border_style` sets it
  (default `#000000`, thickness 2, `solid`); `Panel.border` overrides it field
  by field; thickness 0 or style `none` = no border. Styles: `solid`,
  `dashed`, `dotted`, `double`, `rough` (hand-inked, seeded by the panel id),
  `wavy` (dream outline), plus a corner `radius`. Lengths are px of the
  page's output-format frame and scale with the page (panel view: as the page
  would show on the same screen). The line lies inside the frame, above the
  artwork and balloons; a radius, `rough` and `wavy` clip the artwork to the
  outline. New `pw-panel-border` component and `panel-border` utils
  (`resolvePanelBorder`, `panelBorderShape`, `panelBorderClipPath`,
  `formatFramePx`, … — synced from the CMS editor like the balloon engine).
  Demo work "Panel Borders" (format sample 19).

### Fixed
- **Page view: no more half hairline around panels.** A page-view panel had
  a black background under a 90 % transparent 1 px border; the hairline this
  made sat outside the frame, so on phones (page fitted to its panels) its
  right and lower edge were cut off, and print exports removed it. The frame
  now has neither — the configured panel border replaces it.
- **Selected hotspots are marked in blue, not in the theme accent.** In works
  with a red or rose accent, the 2.2.0 selection outline and check badge
  read like an error state. They now use their own tokens,
  `--pw-hotspot-selected` (blue `#2563eb`) and `--pw-hotspot-on-selected`
  (the check, white). Like the `--pw-theme-*` properties, a host sets them
  on `pw-player-shell` or any ancestor:
  `pw-player-shell { --pw-hotspot-selected: #0d9488; }`.

## [2.2.0] — 2026-11-09

### Added
- **Selected hotspots stay marked.** A reader who comes back to a panel now
  sees which option they picked: the hotspot gets an accent outline (a light
  tint on an invisible area) and a check-mark badge, plus `aria-pressed`
  (setVariables) / `aria-current` (goTo). The state is derived, not recorded:
  a hotspot is selected while its `set` / `toggle` / `append` mutations still
  hold in the variables (so options writing the same variable are mutually
  exclusive, and persistent variables keep the mark across visits), or — for
  a goTo without such mutations — while the reader's choice on the panel led
  to its target. Repeatable actions (`increment`/`decrement`/`remove` only,
  modal, extras, plugin) never show as selected. New `isHotspotSelected`
  util; `pw-hotspots-overlay` takes `chosenTarget`, `pw-viewport` and
  `pw-canvas-stage` take `chosenPaths`.

### Changed
- **Adaptive toolbar: no more scrolling on notebooks.** The toolbar adapts
  to its own width (container queries, so an embedded player counts its own
  width, not the screen's): large bars (≥ 1800px, e.g. 4K) keep every label;
  desktop bars merge Audio and SFX into one Audio button (`aria-pressed`
  `mixed` when only one is on; it mutes whatever is on, or turns both on —
  the Settings modal keeps both switches) and show Settings as an icon;
  mobile bars (≤ 768px) show icons only. When the labels still don't fit
  (notebooks at 1024–1600px, longer locales, Alt / Choices buttons), the
  bar goes further step by step only as far as needed: right-section icons,
  center-section icons, credit hidden, icons only (`ToolbarComponent.fit()`,
  cumulative `fit-1` … `fit-5` classes; re-fits on resize, input and
  content changes, and web-font swaps). The close button is pinned to the
  bar's right edge, so it stays reachable when a phone-width bar scrolls.
  New order: Fullscreen right of View, Settings right of Extras. New i18n
  key `toolbar.audio_sfx_toggle`.

### Fixed
- **Spoken lines: only the reader's language, in reading order.** A
  balloon's line now plays only from a take in the reader's language (exact
  locale, else the same language, else a take without a locale); a line
  recorded in other languages only stays silent instead of falling back to
  the work's default language (`voiceVariantsFor`; images keep their
  fallback). Lines without any localized take still play in every
  language. In page view the panels shown together queue in the page's
  `readingOrder` — before, they queued in DOM (z-)order, so a page whose
  placements were not listed in reading order started with a later panel
  (new `pwBubbleClockOrder` input, `BubbleVoiceService.attach(…, order)`).
  A line cut short while still starting (the host's start locale arriving,
  Voices off, panel left) is now stopped once the engine registers it;
  before, it played to the end next to the re-read line.

## [2.1.0] — 2026-11-04

### Changed
- **Page view shows a placement's frame on every screen size (schema 1.13).**
  A page placement's `vx`/`vy`/`vw`/`vh` quartet is the *frame*: the window
  of the panel's image box (`x`/`y`/`w`/`h`, the artwork's aspect) the page
  shows. `.panel-container` is now positioned and sized by the frame (border,
  hit area, focus ring, culling) and `.panel-content` — the box, which layers,
  bubbles, hotspots and image-variant selection stay normalized to — sits
  inside it at `1 / vw` of the frame, clipped. Since 1.5.0 the crop applied
  on phones only (and shifted the window to the box's top-left corner); a
  desktop reader and the PDF export showed the whole image. Authors can now
  enlarge and move the artwork behind a fixed frame per format (format 1.13
  lets the box leave the page: `x`/`y` down to −9, `w`/`h` up to 10). On
  phones `pageFit` bounds the frames, not the boxes. New
  `utils/placement-frame` (`placementFrame`, `placementBoxStyle`,
  `framesBounds`, `isFramedPlacement`); `getPanelContentClipPath` /
  `getPanelContentTransform` are gone. Demo: "Framed Placements".

## [2.0.1] — 2026-11-03

### Changed
- **Page links across the two generations of CMS page ids.** CMS exports since
  2026-11 give pages ids that are unique in the work (`ch2-pg-B1`: chapter
  number as in panel ids, format letter, counter); older exports count per
  chapter (`pg-B1` in every chapter). `initialPageId` / `?page=` opens either:
  an exact id first; else `pg-B1` matches `ch…-pg-B1` by its format part and
  `ch2-pg-B1` matches chapter 2's `pg-B1` — the chapter the link names is
  searched first, then the start chapter and the chapter scope.

### Fixed
- **Page view showed the branches of a choice before it was made when
  reading started from a link.** The placeholders for the panels behind a
  choice still ahead (`hiddenPanelIds`) were only computed when a chapter
  was entered from its start, a hotspot choice or the branch chooser. A
  `?page=` / `?panel=` link (`initialPageId` / `initialPanelId`) or a resumed
  bookmark opens through `navigateToPanel`, so every path showed — and the
  public reader's address bar always carries `?page=`, so each reload did.
  The shell now computes them as soon as the manifest is loaded.
- **A panel that jumps back to earlier scenes no longer undoes every choice
  in page view.** Branch placeholders are what only some options of a choice
  lead to; a later overview panel with hotspots back into earlier chapters
  made every branch reachable from every option, so nothing was hidden (and
  the overview itself counted as a choice). `buildBranchGraph` now follows
  only links that lead forward: a link into an earlier chapter, or one that
  closes a loop inside a chapter towards a panel met earlier, is a revisit.
  Branches of unequal length still rejoin, and only forward jump targets
  make a panel a choice.
- **Page view turned into the next chapter with an empty page when its first
  page had the same id as the page left** (the CMS counts `pg-B1`, `pg-B2`, …
  per chapter): the shell compared pages by id, so the chapter changed but
  `currentPage` stayed the old chapter's page, drawn against the new chapter's
  panels — black boxes until the next turn. Pages are now compared as objects
  (chapter crossing, panel jumps, page-format changes), and `locationChange`
  reports a crossing even when the page id stays the same (its key carries the
  chapter).

## [2.0.0] — 2026-11-02

### Removed
- **Angular 20 support (breaking, 2.0.0).** The library is built with Angular
  21 (TypeScript 5.9, ng-packagr 21) and its peer range is
  `@angular/core` / `@angular/common` `^21.0.0 || ^22.0.0`. A library only
  links into apps on its own Angular major or newer, and Angular 20 left LTS
  on 2026-11-28; Angular 20 apps keep using 1.x. The consumer-smoke matrix
  covers Angular 21 and 22. The demo, reader and standalone apps bootstrap
  with an explicit `provideZoneChangeDetection()` (Angular 21 apps default to
  zoneless); the library itself works with either.

### Changed
- **The cover loads faster and no longer shifts the page.** The cover image
  fills the cover area from the first frame (artwork contained, `object-fit:
  contain`), so its loading moves nothing (the public reader's whole layout
  shift, 0.29 on a phone). It now carries a `srcset` of the cover asset's
  catalog variants with `sizes` = contained in the viewport
  (`coverImageVariants` / `coverImageSizes`), so the browser picks the file —
  and the public reader page can preload exactly that file.

## [1.12.0] — 2026-10-31

### Added
- **Spoken lines and the Voices toggle** (format 1.12). A balloon's
  `audioAssetId` plays when the balloon appears — with the panel, or at its
  `showAtMs` on the panel clock — one line after another in balloon order,
  on the `voiceover` bus. The new `BubbleVoiceService` is attached by the
  `BubbleClockDirective` while a panel is shown; panels shown together (page
  and canvas view) read in order, a panel that is scrolled away or left stops
  talking, and a tap on a balloon replays its line. An audio asset with one
  `AudioVariant` per `locale` plays the reader's language —
  `ManifestService.getAsset(id, locale)` now narrows audio and video variants
  like image variants (new export `localizeVariants`; `localizeImageVariants`
  stays as an alias) — and switching the language re-reads the shown panel.
  Toolbar and settings get a **Voices** toggle (preference `voices`, seeded
  from `settings.ui.voicesDefault` — off unless the work sets it; tracking
  event `voices_toggle`); lines refused by the autoplay policy play on the
  first gesture. `AudioTrack.onEnded` tells the caller when a one-shot track ended.
  Exports: `BubbleVoiceService`, `BUBBLE_VOICE_STOP_FADE_MS`,
  `bubbleAudioAssetId`, `hasVoicedBubbles`, `voiceCuesFor`, `VoiceCue`.

### Changed
- **The Speech toggle only hides the balloons.** It no longer mutes the
  `voiceover` bus — the new Voices toggle does — so a reader can listen to
  the lines without reading them. `BubbleClockDirective` keeps a panel's
  clock running for its spoken lines even when no balloon is timed
  (`BubbleClock.markAllDue()` makes every balloon due without stopping);
  the E2E suite runs Chromium with `--autoplay-policy=no-user-gesture-required`.

## [1.11.0] — 2026-10-30

### Added
- **Per-language artwork** (format 1.11 `ImageVariant.locale`): an image
  asset can carry language versions of itself (a sign, a title card,
  lettering drawn into the image). `ManifestService.getAsset(id, locale)`
  narrows an image's variants to the reader's language — exact locale, then
  the same base language, then the variants without a locale, then
  `meta.default_locale`, then all — before the width choice, so each
  language keeps its own width ladder. Image layers (panel, page and canvas
  view), canvas decorations and backgrounds, preloading, thumbnails, the
  table of contents, the cover and the extras all pass the reader's locale;
  switching the language swaps the artwork, cover and extras. Images without
  language versions are returned unchanged. New export:
  `localizeImageVariants`.

### Changed
- **Page view letters wide pages smaller.** `pageLetteringScale` eases its
  share of panel view's scale from 0.75 (pages up to 1920 CSS px) to 0.6 at
  3840 px (new `pageLetteringFactor`, `PAGE_LETTERING_FACTOR_WIDE`,
  `PAGE_LETTERING_WIDE_FROM` / `_AT`): Bigscreen pages hold more panels
  per page, so their balloons crowded the art. A Bigscreen page letters at
  ≈ 1.15 instead of 1.44; every narrower page and panel view are unchanged.
  Same rule as the CMS editor.

## [1.10.0] — 2026-10-28

### Added
- **Timed speech balloons** (format 1.10 `SpeechBubble.showAtMs`): a balloon
  can wait for its line. It is laid out with the others but hidden
  (`pw-bubble-pending`, `aria-hidden`, out of the tab order) until its panel's
  clock reaches `showAtMs`, then fades in (300 ms) and stays. The clock
  belongs to the new `BubbleClockDirective` (`[pwBubbleClock]`) on each panel
  host in panel, page and canvas view; `pw-speech-bubbles` injects it, so
  re-renders and the speech toggle never re-hide a shown balloon. On a panel
  with a video layer the clock starts when the video starts playing and
  pauses while it is paused or buffering (native media events captured on the
  host), so a two-person dialogue follows the clip, also when the page-view
  sequencer starts the video late; other panels start it when the panel is
  shown (the panel-animation rule) and pause it off screen or in a hidden
  tab. Entering the panel again restarts it; reduced motion, print renders
  and transition copies show every balloon at once. Panel-view autoplay keeps
  a panel without video until the last timed balloon has been on screen for
  2 s (`BUBBLE_READ_MS`). Exports: `BubbleClockDirective`, `BubbleClock`,
  `bubbleShowAtMs`, `hasTimedBubbles`, `lastBubbleShowAtMs`,
  `panelVideoLayerIds`, `observePanelShown` / `isPanelShown` /
  `START_VISIBLE_RATIO` (the "panel is shown" rule, now shared with
  `PanelAnimationDirective`), `BUBBLE_PENDING_CLASS`, `BUBBLE_REVEAL_MS`.
  Demo: the video-sequencing work's panel 2 carries a timed dialogue.
- **Content widget layers** (format 1.10, docs/CONTENT_WIDGETS.md): five new
  layer kinds drawn by the player with the work theme — `download` (file card
  with type icon, localized name, size; `pw-download-layer`), `audioPlayer`
  (play/pause, waveform from the catalog peaks, position, click/drag/keyboard
  seeking, ducks music + ambient; `pw-audio-player-layer`), `videoPlayer`
  (poster or button opening `pw-video-modal`: custom controls, scrub bar with
  buffered range, mute, fullscreen, focus trap; `pw-video-player-layer`),
  `scrollText` (localized text, plain or a safe Markdown subset, fades, links
  in a new tab; `pw-scroll-text-layer`) and `iframe` (https only, sandbox
  presets, `allow` allowlist, lazy mounting, open-in-new-tab;
  `pw-iframe-layer`). Widgets scale with the panel (clamped 11–20 px base
  font), keep clicks / touches / wheel to themselves, honour `visibleIf`,
  render a still state in print renders (`html.pw-print`) and play one at a
  time; autoplay waits while one plays.
- **Widget theme**: `ThemeService` resolves `ui.theme` (light / dark / auto,
  14 colour tokens, ui + body fonts, shape, density; `ui.branding` as
  fallback) into `--pw-theme-*` custom properties scoped to the player
  instance with zero specificity, so host CSS can override them. The action
  modal, choice buttons, branch chooser and toasts use the tokens too. New
  shell input `themeOverride` and method `setThemeOverride()`.
- `widgetEvent` output (`download`, `play`, `pause`, `ended`, `open`,
  `close`) and the analytics events `download`, `widgetPlay`, `widgetOpen`.
- Embed protocol **v3**: inbound `setTheme`, the `widgetEvent` event.
- `AudioEngineService.setRoleDuck()` (bus duck factor on top of volume and
  mute); `file` asset category with `filesBase`; `waveform` on audio items.
- Exports: the five widget components, `VideoModalComponent`,
  `ThemeService` + `resolveTheme` / `themeCssVariables` / colour helpers,
  `WidgetPlaybackService`, `renderSafeMarkdown`, widget utils.
- Demo: "Content Widgets" work (`assets/widgets-manifest.json`).
- **Content widgets in print renders** (format 1.10 widget `print`): a
  static card per widget, by default with a QR code that opens the widget's
  panel in the online reader (`pw-print-qr`, `PrintContextService`, the
  standalone config's `printOptions`: `widgets` qr / card / hide, `linkBase`,
  `attachments` → "Printed on page N" on download cards); `print: "hide"`
  leaves a widget out. Scroll text shrinks to fit its box before it is
  clipped. `qrModules()` is shared with the share dialog. New strings
  `widgets.print_*` (en, de).
  In print renders every widget is laid out at its design size and zoomed
  to its box (`PrintFitDirective`), so a small card on the A4 page keeps its
  icon, name and size instead of the compact on-screen variant.
- Audio player `keepPlaying`: keeps playing when the reader moves to another
  panel or page. `WidgetPlaybackService.pauseForNavigation()` skips it;
  `park()` / `unpark()` keep its element playing after the widget unmounts
  and hand it back when it mounts again. The `<audio>` element is now created
  in code (it can outlive the widget); `unregister()` takes the handle.

### Fixed
- **Panel-view balloons scale with the artwork and keep their tails on the
  faces.** Lettering used the screen height (`host height / 1123`), so a panel
  shown narrower than the screen — a narrow window, a phone, any letterboxed
  panel — kept full-size balloons that covered the artwork, their tails off
  the speakers. Panel view now letters at `artworkLetteringScale(panel box)`
  = max(box height, box width × 9/16) / 1123 (the CMS editor's panel-view
  rule; unchanged for artwork filling a 16:9 screen), raises small lettering
  to the 9 px floor with the balloon **anchored on its authored tail tip**
  (`anchorTailTip` now in panel view too; `scaleTailWithBoost` grows the tail
  along with the body there), and lowers that boost until the
  body fits inside the panel instead of moving it off the speaker. Page view
  letters every panel of a page at ONE scale, as in print (`getPageReadingScale`
  = `pageLetteringScale(page width)`, `PAGE_LETTERING_FACTOR` 0.75 × panel
  view's artwork scale of a full-width landscape panel — a balloon keeps its
  panel-view look, a little smaller (font size 12 is 17 px on a Bigscreen
  page), the 9 px floor still grows small lettering, and a balloon that
  would cross its panel's border slides inside at that size with its tail
  re-aimed at the speaker — one font size stays one size across the page).
  `artworkLetteringScale`, `pageLetteringScale` and
  `LETTERING_BASE_HEIGHT` are exported; `balloon-geometry` gains
  `placeBoostedBody` / `fitBoostedBody` / `rectInside` (synced from the CMS).
  **Canvas view** letters the same way: each placement at
  `artworkLetteringScale(placement)` on its world size (so the balloons scale
  with the artwork at every zoom, as the same panel letters in panel view at
  that size on screen), tip-anchored with the tail growing along. It used the
  stage height / 1123 with the body centred on the box, so a panel framed by
  the camera carried balloons up to twice their panel-view size, tails off the
  faces. New `pw-speech-bubbles` input `screenScale` (CSS px on screen per
  container px, default 1): the canvas stage passes the camera's settled zoom
  (`settledZoom`), so the 9 px readability floor is a size on screen — a
  zoomed-out panel grows its balloons just enough to stay readable.
- **Audio player widgets stop when the reader moves on.** The panel-change
  pause never fired (the shell compared the new panel with itself), so audio
  kept playing while its panel stayed on screen — canvas neighbours, page
  view. Widget handles are now kept per instance, so a page transition's
  second copy of a widget no longer drops the live one.
- **Arrow keys navigate after clicking a widget button.** Every key pressed
  inside a widget was ignored, so after clicking Play → did nothing. Only the
  parts that use keys keep them (`data-pw-owns-keys`: the audio seek slider,
  the scroll box; form fields); Enter / Space stay with the focused button.

## [1.9.0] — 2026-10-27

### Added
- **Chapter embeds** (docs/MULTI_CHAPTER_EMBED.md). New shell input
  `chapterScope` (a chapter's manifest `id` or CMS `chapterId`) plays only
  that chapter: it starts at its entry, next / previous and page turns stop at
  its ends, autoplay and the preload look-ahead stay inside it, the ToC and
  thumbnail strip list only it, and jumps out of it are refused with
  `navigationAttempt` `{ blocked: 'outside-scope' }`.
- `chapterComplete` output (`PlayerChapterCompleteEvent`): the reader reached
  a chapter's end panel (page view: its last page), once per chapter visit.
- `pauseAutoplayWhenHidden` input (default `true`): autoplay is suspended
  while the player is less than half on screen or its tab is hidden, and
  resumes when it is back. Previously its timers ran on in a background tab.
- `imageCacheBudgetMb` input for the decoded-image cache budget.
- `trackingContext` input: extra `session_start` fields (the reader sends
  `embedHost` when embedded). `TrackingService.setChapterUuids()`: events that
  name a chapter also carry its CMS `chapterUuid` when the manifest has
  `chapter.chapterId`, so analytics survive chapter reordering.
- `Chapter.chapterId` (the schema's optional CMS uuid) in the player types.
- Demo: `?chapter=` sets `chapterScope`.
- `autoplayChange` output: autoplay switched on or off (toolbar, input, or by
  itself at the end of the work / chapter scope).
- **Embed bridge in the library, protocol v2** (`PlayerEmbedBridge`,
  `EmbedStateService`, protocol types and helpers, exported from the package).
  v2 adds `config.chapterScope` / `showToolbar`, `setOptions.showToolbar`,
  the inbound `hostGesture`, the `chapterComplete` / `autoplayChange` events
  and `chapterScope` / `chapterComplete` / `autoplayActive` in `pw:state`;
  v1 hosts keep working. The demo uses the library's types and state builder.
- Reader app: chapter embeds — `chapter`, `autoplay`, `showToolbar`,
  `showCover`, `secondsPerPanel`, `embedOrigin` from `__PW_READER__` or the
  page URL; with `embed` it speaks the bridge.
- **Embed loader `panelwave-embed.js`** (`projects/embed-loader`, ~4 KB gzipped,
  no dependencies): `<div class="panelwave-embed" data-src data-chapter …>`
  placeholders become one-chapter player iframes — poster first, mounted
  lazily 800 px ahead (`data-loading`: auto / eager / lazy / click), at most
  `data-max-live` mounted, optional `data-exclusive-audio`, player events as
  `panelwave:*` DOM events, `window.PanelWaveEmbed` API. Shipped in the
  package as `embed/panelwave-embed.js` and in the standalone package.
- Standalone page: `?chapter=&autoplay=&toolbar=&cover=&spp=`, a `chapters`
  map of per-chapter defaults in the config, and the bridge with `?embed=1`
  on http(s).
- `Panel` has the schema's optional `id` (as in `@panelwave/types`). Panels
  stay keyed by id in `chapter.panels`; read the id from that key or from
  `panelChange`'s `panelId`.

### Removed
- The unused `@ngx-translate/http-loader` dependency of the repository (the
  library, demo, reader and standalone app load translations with their own
  `TranslateLoader`). The published package is unchanged.

### Fixed
- Demo: the empty router is gone. Served as `/player/index.html` (the CMS
  preview iframe), its first navigation matched no route and logged NG04002
  on every load.

## [1.8.0] — 2026-10-19

### Fixed
- **Layers sit where the CMS editor put them.** Layer `x` / `y` / `width` /
  `height` are authored in the panel's 1024 px reference space (1024 tall,
  1024 × artwork aspect wide); the renderer applied `x` / `y` as raw pixels
  and ignored the size, so every layer above the background filled the panel,
  shifted. With the new `panelLayers` input (every view of the player passes
  it) the background (first z-0 image) fills the panel and the other layers
  sit at their rect in percent of the panel box; text `fontSize` scales with
  the box. `panelArtworkAspect` moves to `utils/layer-reference`. Hosts that
  do not pass `panelLayers` keep the old behaviour.
- Canvas view pans only while the button is held. The stage captured the
  pointer on its host but listened on the inner viewport, so drags never
  panned and plain hovering dragged the camera afterwards. Arrow cursor by
  default, grabbing only while panning; native image drag and text selection
  are blocked on the stage. A mouse click on the current panel advances
  (touch taps still show the toolbar).

## [1.7.0] — 2026-10-18

### Added
- **Embed bridge protocol v1** (demo app in embed mode, `docs/EMBED_PROTOCOL.md`).
  Two-way `postMessage` with a fixed host origin (`?origin=`, never `'*'`):
  `pw:hello` / `pw:ready` / `pw:event` for every shell output / `pw:state`
  snapshots (position, variables, history, next panels, paywall gate,
  preload, errors, load time); inbound `navigate`, `setVariable`,
  `setLocale`, `setEntitlements`, `setOptions`, `getState`, `restart` apply
  **without recreating the shell** — `config` restarts only on the first
  manifest, a changed manifest or `restart: true`. The embed config also
  carries `pageFormat`, `secondsPerPanel`, `showCover`, `reducedMotion`,
  `muted`, `initialPanelId`, `initialViewMode`.
- `PlayerShellComponent.seedVariable(key, value)` — a privileged host write
  after load (definition scope, read-only allowed, conditional content
  reacts, no restart).
- Analytics: `transition` (`fromPanelId`/`toPanelId`), `decision`
  (`choiceId`/`choiceLabel`, replaces `branch_choice`, which the schema
  whitelist dropped; also for `goTo` hotspots), `paywall_view` /
  `paywallAction` (`ruleId`, `action`), `lang_change` (`from`/`to`),
  `share` (`channel`); `like` carries the panel — every event has a
  `panelId`.

## [1.6.1] — 2026-10-16

### Fixed
- Audio from another origin loads in CORS mode. The engine routes every
  track through Web Audio, and a cross-origin `<audio>` element loaded
  without CORS plays silence, so timeline tracks and panel sounds served from
  object storage were silent (read.panelwave.org). Cross-origin http(s) files
  now get `crossOrigin="anonymous"` (the storage must answer with
  `Access-Control-Allow-Origin`); same-origin, `data:` / `blob:` and
  `file:` pages (the offline package) keep no-CORS mode.

## [1.6.0] — 2026-10-16

### Added
- **Timeline audio**: music and ambience follow the reader.
  `SequenceAudioService` starts every `chapter.sequenceAudio` track that
  covers the panel being entered, at the matching offset; a track keeps
  playing inside its range (no restart per panel), fades out on leaving it,
  and `span: 'work'` (format 1.8) continues across chapters. Silent under the
  cover and on locked panels. Panels are placed as on the CMS timeline
  (chapters → the active format's pages → reading order; `durationMs`, else
  `settings.ui.secondsPerPanel`, else 5 s — `utils/sequence-audio-timeline`,
  exported). `SequenceAudioTrack.span` is typed. Audio engine:
  `play(track, offset)`, `playbackRate`; a fade-in no longer delays the
  start by the fade length.

### Fixed
- Page view anchors speech balloons on the authored tail tip, as the CMS
  editor's page view does: a readability boost grows only the body and the
  tail keeps its length (balloons were pushed toward the faces and tails
  stretched in page view and the lettered PDF). New `pw-speech-bubbles`
  input `anchorTailTip` (on for page view only).

## [1.5.0] — 2026-10-14

### Added
- Standalone player app (`projects/standalone`, `npm run build:standalone` →
  `dist/standalone-package/`): one work packaged next to an `index.html` that
  opens from disk (`file://`) and from any static host. The work comes from
  `panelwave.js` (`window.PANELWAVE_MANIFEST` + `PANELWAVE_CONFIG`), falling
  back to `panelwave.json` + `panelwave.config.json` over http. UI
  translations are bundled (no request), the bundles run as classic deferred
  scripts in a strict IIFE, and the build fails if they ever need module
  semantics. Basis of the PanelWave CMS export "Package with player (.zip)".
  See docs/STANDALONE.md.
- Standalone print config: `PANELWAVE_CONFIG` takes `pageFormat`,
  `viewMode` and `reducedMotion`; `print: true` gives a static page view
  without cover or toolbar and marks `<html>` with `pw-print` for a print
  stylesheet; `?page=<page id>` opens a page directly. The CMS lettered PDF
  export prints through it.

### Changed
- **Balloons grow with their text** (schema 1.8 `BalloonConfig.textFit`).
  `maxWidth`/`maxHeight` are now the balloon's *authored* size and floor: when
  the active language's text needs more room, `ComicBalloon.render()` grows the
  body — proportionally first (same aspect ratio, up to 2× per side), then in
  height — so a longer German line still fits a balloon lettered in English.
  `pw-speech-bubbles` places the grown body so the tail tip stays on the
  speaker (caption boxes keep their glued panel edge; the panel clamp still
  wins) and marks the wrapper with `data-grown="true"`. Text that fits renders
  exactly as before. `textFit: 'fixed'` restores the pre-1.8 fixed box.
  `BalloonRenderResult` gains `authoredWidth`, `authoredHeight`, `grown` and
  `growth`; `textOverflows` is now only reported for fixed-size balloons.
  New geometry helpers `placeGrownBody()` and `grownBodyGlue()` (synced from the
  CMS master with the engine).

### Fixed
- **Panel view fills the screen.** The panel box is the largest box of the
  panel's artwork aspect (background image's largest variant) that fits the
  viewport, instead of a fixed 1280 × 720 box — on a 4K screen the full-size
  artwork is shown, and speech bubbles (normalised to the panel) land on it
  at the screen's lettering size. On a compact screen (phone) with a focus
  rect (`formatViews[...].minimalFocusRect`) the panel is enlarged so the
  rect fills the screen and the crop is centred on it.
- **Page view shows the whole artwork on large screens.** The placement's
  visible area (`vx`/`vy`/`vw`/`vh`) only crops on compact screens, as in
  the CMS editor's page view, which draws the full panel and marks the
  visible area.
- **No double choice labels.** A choice hotspot (`display: auto`) whose label
  is already lettered as a speech bubble of the panel — an authored "choice"
  caption sitting on the hotspot — stays an invisible area instead of drawing
  the label a second time. `pw-hotspots-overlay` takes the panel's `bubbles`
  for that.
- **Balloon bodies sit where the editor put them.** `pw-speech-bubbles`
  centred the balloon's SVG — which also holds the tail and the stroke
  padding — on the stored box, so a balloon with a downward tail rendered
  half a tail length too high (upward tail: too low). The body itself is
  now anchored at the box centre, as in the CMS editor.
- **Balloons re-measure once their web font arrives.** Fonts load lazily on
  first use, so the first render could measure with a fallback face after
  `document.fonts.ready` had already resolved (wrong line breaks in the
  self-hosted package). `pw-speech-bubbles` now requests every font it uses
  and re-renders when one that was not available yet loads.
- The thumbnail strip no longer snaps back to the current panel while it is
  scrolled (a new array with the same panel ids re-queued the scroll).

## [1.4.0] — not published

No 1.4.0 exists on npm. The version had been bumped by hand before the
release workflow ran, and the workflow bumps the version itself, so that
release went out as 1.5.0.

## [1.3.0] — 2026-10-04

### Added
- Reading position as a URL: page view and panel view get their own
  addresses (`?page=<pageId>`, `?panel=<panelId>`; none on the cover). New
  shell output `locationChange` (`PlayerLocation`), inputs `initialPageId`
  (a page of another format opens the page with the same panels) and
  `initialViewMode`; `initialPanelId` no longer needs `initialChapterId`.
  Exported helpers `parseLocationSearch` / `locationUrl`. The reader and the
  demo keep the address bar on the position (`history.replaceState`) and
  open a shared link there. The demo takes `?view=panel|page`.
- Share dialog: the link is the current address with the reading position
  (new input `shareUrl` overrides it; `embed` is dropped) and the work title.
  The QR code is drawn on the device as inline SVG (`uqr`, MIT, no
  dependencies) instead of an image from api.qrserver.com; nothing is sent
  to a third party.
- Language switch for translated works: the toolbar's languages are
  `meta.locales` plus every language the speech bubbles / text layers carry
  and the active `localization.locales` (works were often translated
  without `meta.locales` being updated, which hid the switch). A bare code
  (`en`) is not listed next to a regioned locale of its language (`en-US`).
- Toolbar: fullscreen button (Lucide maximize / minimize, the CMS icons)
  that shows the player in fullscreen and returns to the browser view; hidden
  where the browser has no fullscreen (iPhone Safari). "Made with PanelWave"
  credit linking to https://panelwave.org and a help icon linking to
  https://docs.panelwave.org/player/overview. New toolbar inputs
  `fullscreen` / `fullscreenAvailable`, output `toggleFullscreen`.
- Page view shows the previous / next arrows at the screen edges on hover,
  like panel view; they turn the page.
- Double-click a panel in page view to open it large in panel view; double-
  click in panel view to return to the page. New viewport output
  `panelDoubleClick`.
- Page-view video sequence holds for image panels: an image panel between
  two `on-view` videos pauses the sequence for its dwell time (`durationMs`
  from the CMS timeline, else the reader's seconds per panel). Video A 3 s,
  image B 2 s, image C 4 s, video D 6 s plays A, waits 6 s, plays D. Images
  before the first video delay it, images after the last one delay the
  autoplay page turn. `VideoSequencerService.start()` takes the page
  timeline (`PageTimelineEntry[]`).
- Hovering an `on-view` video in page view plays it while it is not playing
  (waiting for its turn, finished); leaving pauses it unless the sequence
  took it over. A click plays any video that is not playing.
- Demo and reader show the PanelWave icon in the browser tab (was Angular's)
  plus an Apple touch icon.
- Page view picks the page sequence by screen: a chapter carries one page
  sequence per output format, and the player shows the authored format that
  suits the screen (`bigscreen-landscape` on a 4K display, `mobile-portrait`
  on a phone, …), re-picking on resize. New input `pageFormat` forces one.
  The page box takes its format's aspect ratio and fills the screen (was a
  fixed 16:9 box of at most 1400 px for every format). Paging continues into
  the next / previous chapter.
- Cover: reading from the beginning opens on the work's cover (`meta.cover`,
  else `extras.cover`); next leaves it, previous on the first panel or page
  returns to it. It heads the thumbnail strip and the table of contents. New
  input `showCover` (default `true`).
- Autoplay plays each panel for its authored `durationMs` (page view: the sum
  over the page's panels). The toolbar marks the author's timing; picking a
  speed switches to the reader's seconds per panel, an "Author" button goes
  back. Autoplay stops at the end of the work.
- Thumbnail strip and table of contents show each panel's artwork (a small
  catalog rendition), in reading order; the strip separates chapters with a
  title card. Utilities `panelThumbnailSrc`, `coverImageSrc`,
  `pickPageFormat`, `pagesForFormat` and friends are exported.
- The button that opens the toolbar shows the PanelWave icon.
- Format 1.7 support: `x-` extension properties are typed on `Panel` and extras blocks (`ExtraItem`); empty graph edges follow reading order (see the reading-order entry below).
- Locked-panel placeholder for manifests that mark panels `"x-locked": true` (server-side paywall views).
- Page view: a locked panel's placeholder is a button (click, Enter, Space;
  label `player.locked.unlock`). Activating it raises the gate for that panel
  in place: the age gate when only the age is missing, otherwise the paywall
  with that panel's purchase / subscribe options. New viewport output
  `lockedPanelActivate` (panel id).
- Panel view honours `Panel.formatViews[format].minimalFocusRect`. A panel
  is shown at its natural size, centered — on a screen smaller than the panel
  (a landscape panel on a phone) that cropped it around its middle, whatever
  the author marked as important. The crop is now centered on the focus rect:
  the panel is shifted (never past its own edge) and shrinks only when the
  rect itself does not fit the screen. Of the formats a panel defines a focus
  rect for, the one whose frame is closest in aspect ratio to the viewport
  applies (the player has no active output format). Without a focus rect, or
  when the panel fits the screen, nothing changes. The rect is relative to the
  panel box, like speech bubbles and hotspots. Pure helpers `pickFocusRect` /
  `focusTransform` are exported from `utils/focus-rect-utils`.
- Format 1.6: layer keyframe animations. `Panel.animations.keyframes`
  (`AnimationKeyframe`: `layerId`, `property`, `timeMs`, `value`, optional
  `easing`) animate a layer's opacity, offset (`transform.x` / `transform.y`,
  fractions of the panel box), `transform.scale`, `transform.rotation`,
  `blur`, `brightness`, `contrast` and `saturate`; `loop` restarts the run.
  The animation starts when the panel is shown (panel view: it becomes the
  current panel; page and canvas view: at least a quarter of it is visible),
  a looping animation pauses off-screen, and reduced motion shows the end
  state without motion. Implemented by `PanelAnimationDirective` on the panel
  box (frame loop outside the Angular zone) on top of the pure helpers in
  `utils/keyframe-animation` (exported: `buildKeyframeTracks`, `sampleTrack`,
  `sampleKeyframes`, `layerAnimationStyles`, ...). New exported types
  `PanelAnimations`, `AnimationKeyframe`, `AnimatableProperty`,
  `AnimationEasing`; `Panel.animations` is typed.
- Camera moves. `Panel.animations.startViewportRect` / `endViewportRect` were
  part of the format since 1.0 but never rendered. The panel's artwork
  (layers, hotspots, speech bubbles) now pans and zooms inside the panel box
  from the start rect to the end rect over `durationMs`, eased by `easing`,
  on the same timeline as the layer keyframes (`loop` applies to both). A
  missing rect is the whole panel (only an end rect = push-in, only a start
  rect = pull-back); without a duration the end rect is shown as a static
  framing. The rect is fitted with a uniform scale and centered, and the
  artwork never leaves the box uncovered. Works in panel, page and canvas
  view. Pure helpers in `utils/camera-move` (exported: `cameraMoveRects`,
  `hasCameraMove`, `sampleViewportRect`, `viewportRectTransform`,
  `panelAnimationPlayTime`, ...).
- Autoplay waits for a panel's animation: in panel and canvas view the panel
  stays at least as long as a non-looping animation runs, so a dwell time
  shorter than the animation no longer cuts it off. Looping animations,
  reduced motion and page view keep the plain dwell time.
- Format 1.6: `extras.alt_cover` may be an array. Every alternative cover is
  listed in the extras viewer (an array was silently dropped before).
- Format 1.6: ensemble character sheets. A character sheet's `characterIds`
  (or the single `characterId`) are resolved to the characters' names and
  shown under the sheet's title in the extras viewer (`Extra.characters`).

### Changed
- Start: a work opens on the cover, then in page view (when it has
  pages); a resumed bookmark opens on the cover too, with its page behind
  it (was: panel view, and no cover on a bookmark). Links open where they
  point, without the cover. `initialViewMode: 'panel'` keeps panel view.
- Toolbar: a solid bar with a clear top line (was a gradient fading into
  the artwork); the button row may use up to 1800 px (was 1400 px).
- Page background color: `page.visual.background_color` (else
  `settings.typography.default_page_bg_color`, else the previous `#1a1a1a`)
  fills the space between the panels in page view and the frame around the
  panel in panel view. Panel view takes the color of the page holding the
  current panel, so it switches when the first panel of the next page
  appears. The page box has no inset or rounded corners any more and the
  letterbox around it is painted in the page color, so the page runs edge to
  edge (was a 16 px light-grey `#f5f5f5` border plus grey letterbox). The
  panel-view panel box is transparent (was white with a shadow). New
  viewport input `pageBackground`, exported `resolvePageBackground` /
  `DEFAULT_PAGE_BACKGROUND` and type `PageVisual`.
- Balloon text is centered horizontally and vertically by layout (the text
  box spans the balloon body), not by the measured text height, which put
  the text off-center when the lettering font loaded after measuring. The
  measuring and rendered text share all styles (white-space, weight,
  letter-spacing pinned), so they wrap alike.

### Fixed
- Autoplay no longer stalls on video panels: when a video's pass ended, the
  next panel was selected but not painted (OnPush), so it showed late or not
  at all. Every navigation now marks the view for check, also the autoplay
  progress bar.
- Preloading warms the art the reader sees next: the next panels in reading
  order (also into the next chapter) or the next pages' panels, at the
  rendition each will mount with, and the first panel while the cover is up.
  Images are warmed through decoded `Image` elements (same request as the
  `<img>`), not `fetch()` + `ImageBitmap`, which the `<img>` never reused
  and which failed outright on storage without CORS headers.
- Page view: a thumbnail or TOC entry opens the page that shows the panel
  (nothing happened before).
- The TOC lists only the pages of the format on screen (it listed every
  format's pages).
- Extras exported with a direct `url` only (as the CMS does) show that image
  as their thumbnail.
- Player chrome uses the UI font (Barlow, as in the CMS, overridable with
  `--pw-font-ui`): form controls now inherit it instead of the system font.
  Share buttons have a light text color (the 𝕏 glyph rendered black).
- `PreloadService` no longer preloads the assets of a panel the paywall locks
  for the reader (neighbour warming in panel and canvas view fetched gated
  artwork ahead of the gate). Items of panel ids the paywall does not know,
  or without a panel id, load as before.
- Panel audio of a gated panel no longer plays under the gate. The shell
  synced the current panel's `audio` tracks whatever its lock state, so an
  age-gated or paid entry panel played its music behind the age gate /
  paywall. A panel the renderers lock (rules, or an `x-locked` stub) now
  syncs with no panel; the audio starts once the lock lifts (age confirmed,
  purchase completed).
- Age requirements combine across every paywall rule that applies to a
  panel (its panel rules, its chapter's rules, every work rule, each outside
  its own free preview). The first matching rule decided everything, so a
  chapter rule's free preview or a panel-scoped `free` rule unlocked panels
  of a work behind a work-wide age gate without asking for the age. The
  commercial part keeps its precedence (panel > chapter > work). When several
  age rules are unmet, the gate names the highest minimum age.
- The entry panel is gated on the initial load and on chapter jumps. Only
  panel-to-panel moves checked the paywall, so a work or chapter whose first
  panel was gated (e.g. a work-wide age gate without a preview) was shown
  straight away. Now the initial load places the reader on the entry with
  the age gate (age requirement) or the paywall open over the locked
  placeholder; confirming the age reveals it in place. A chapter jump (TOC)
  into a gated entry stops like any other move: the gate opens and the
  reader stays put. A resumed bookmark / `initialPanelId` on a gated panel
  behaves like the initial load. In page view, turning onto (or switching
  to) a page with age-locked panels asks for the age once; confirming
  unlocks them in place.
- Page view and canvas view no longer render gated panels. The paywall was
  only checked when navigating panel by panel, so a page (or a revealed
  canvas panel) showed the content of panels the reader had not paid for or
  confirmed their age for. Viewport and canvas stage now show the locked
  placeholder for any panel `PaywallService.isPanelLocked(panelId)` reports
  (new: the evaluation for the current snapshot, memoized per rules +
  snapshot), plus `x-locked` stubs as before, and repaint on the new
  `PaywallService.changes$`. While a host `entitlementAdapter` decides
  access (`setEnforced(false)`, set by the shell), rules do not lock
  rendering. Works without rules are unaffected.
- Chapters without graph edges are readable: next/previous follow the
  chapter's reading order (entry, then `chapter.panels` key order) instead of
  stopping on the entry panel, and `work_complete` fires only on the last
  panel. Chapters with edges keep graph semantics. New
  `FlowEngineService.getNextInChapter` / `getPreviousInChapter`; the
  reading order lives in `utils/reading-order`.
- `PaywallService` treats a panel marked `"x-locked": true` as locked
  even when no rule gates it (or the reader satisfies the rule, or it sits in
  a free preview): the server stripped its content, so nothing could be shown.
  The gate keeps the applying rule's reason while that rule locks, else
  subscription/purchase required — never the age, so a confirmed age does
  not re-open the age gate on a stub. `isFreeWork` is false when the
  manifest has locked panels.
- Panel animations are clipped by the panel box. In panel view a layer that
  slid in from outside the panel (or any layer moved across its edge) was
  painted over the panel's surroundings; the box now clips its content while
  an animation is attached.
- A layer keeps its own opacity while other properties of it are animated.
  Animating only a layer's offset or scale reset its manifest `opacity` to
  fully opaque; the same happened when an animation was detached.
- The outgoing panel of a transition holds the end state of its animation
  instead of snapping back to the resting state while it leaves.

## [1.2.0] — 2026-09-29

### Added
- `panelChange` carries the panel id: the payload (new exported type
  `PlayerPanelChangeEvent`) gains `panelId` (the panel's key in
  `chapter.panels`) and `previousPanelId` (the panel before it, possibly in
  the previous chapter; unset for the first panel after a load or reload).
  Additive: `panel` and `chapter` are unchanged, so existing handlers keep
  working. Hosts no longer need to look the id up by object identity.
- `npm run smoke:consumer -- --angular <major>` (`scripts/consumer-smoke.mjs`)
  and a CI matrix job running it for Angular 20, 21 and 22.

### Changed
- Peer dependencies accept Angular 21 and 22: `@angular/core` and
  `@angular/common` are `^20.0.0 || ^21.0.0 || ^22.0.0` (was `^20.0.0`, which
  made npm refuse the install on newer apps). Verified with fresh Angular
  20.3 / 21.2 / 22.2 apps: strict-peer install, production build (the
  partial-compiled package links cleanly) and a headless render, zoneless and
  zone.js. No library code changes were needed.
- Peer dependency accepts ngx-translate 18: `@ngx-translate/core` is
  `^17.0.0 || ^18.0.0` (was `^17.0.0`, a conflict for hosts on the new
  `latest`). 18 removed `TranslateModule` and the `default*` aliases, so the
  components import the standalone `TranslatePipe` and `TranslationService`
  uses `setFallbackLang` / `getCurrentLang` / `getFallbackLang`, all of which
  exist in 17 too. Hosts on 18 must register ngx-translate with
  `provideTranslateService({ loader: { provide: TranslateLoader, useClass:
  ... } })`; the README setup now uses that form, which also works on 17
  (`provideTranslateLoader(SomeClass)` breaks 18 production builds for a
  plain class: its class detection fails on minified code). The consumer smoke
  test takes `--ngx-translate <major>` (default 18) and CI covers Angular
  20/21/22 on 18 plus 20 and 22 on 17.
- Package README: the usage example read `$event.panel.id` from
  `panelChange`, which does not compile (the player's `Panel` type has no
  `id`; panels are keyed by id in the manifest). It now reads the new
  `$event.panelId`. The setup section mentions `allowedCommonJsDependencies`
  for `json-logic-js`.

## [1.1.0] — 2026-09-27

### Added
- Format 1.6: `requiredProductIds` on a purchase paywall rule is now part of
  the schema (the player already honoured it). Owning any listed product
  unlocks the rule; the overlay offers one Buy option per product.
  `PaywallRule` type documents the field; README format table covers 1.5/1.6.
- Format 1.6: `paywall.products` (`PaywallProduct`: id, localized name /
  description, price, type). Buy / Subscribe options take their label,
  description and price from the entry with the option's id, resolved in the
  reader's locale; without one they fall back to the rule's name (single
  option) or the id (several), and the rule's description / price.
  `PaywallService.gateFor(panelId, locale?)`, `purchaseOptions(rule, products?,
  locale?, fallbackLocale?)`, `productsFromManifest()`; `PaywallProduct`
  type exported.
- The shell reacts to input changes after init: a new `manifest` /
  `manifestUrl` reloads the work (story state reset); `locale`,
  `entitlementSnapshot` (gates re-evaluated), `viewModeOverride`,
  `showToolbar`, `reducedMotion`, `secondsPerPanel` and `autoplay` apply
  live. `reload()` is public (the error screen's Retry uses it).
- Paywall overlay Buy / Subscribe options derived from the blocking rule
  (products, tiers, name, description, price); `paywallAction` emits
  `'subscribe'` and carries `productId`. `PaywallGate` gains `ruleId`,
  `lockReason` and `options`; `PaywallService.purchaseOptions()`,
  `isExtraLocked()`; evaluator exports `isExtraLocked`,
  `chapterOrderFromManifest`.
- Chapter-scoped paywall rules (`scope: "chapter"`, `refId`): gate only that
  chapter's panels, free preview counted within the chapter.
- Age gate, branch chooser and paywall reason are translated (`age_gate.*`,
  `branch_chooser.*`, `paywall.reason_*` in en/de); month names via `Intl`.
- Demo: `?byUrl=1` passes the manifest to the shell as `manifestUrl`.

### Changed
- `PurchaseInfo.price` is optional (rules without a price still offer Buy /
  Subscribe).
- Sign in stays visible next to purchase options on the paywall overlay.
- Extras-scoped paywall rules no longer gate panels (they were mapped onto a
  work gate and locked the whole work); they lock their extras block.
- A new `entitlementSnapshot` / `refreshEntitlements()` keeps an age
  verification the reader already passed on the device.
- Canvas-view edge taps apply the edge's `action` mutations.

### Fixed
- `ageGate` / `minimumAge` is an age check on top of the rule's entitlement
  (schema semantics): a rule with a custom `requireEntitlement` marker (or
  `premium`) plus an age no longer degrades to a pure age gate, and purchase /
  subscription rules with an age require both. The reader is asked for the age
  first; once it passes, the paywall offers the Buy / Subscribe options. Only a
  rule with no entitlement and an age is a pure age gate. `scope: "global"`
  (not in the schema) is still read as an alias of `work`.
- ToC and thumbnail strip were empty when the work was loaded via
  `manifestUrl`.
- The `autoplay` input was never applied.
- Edge mutations were applied before the paywall check, so a blocked move
  still changed variables (counters grew with every attempt).
- Arrow keys, `T` and swipes moved the story behind an open paywall or age
  gate; arrow keys in the age gate's selects reached the story.
- The Choices button showed with fewer than two open paths (edge conditions
  were not evaluated).
- Retry on the error screen re-ran `ngOnInit` and duplicated subscriptions.

## [1.0.1] — 2026-09-27

### Changed
- The npm package carries a real README (setup, API, paywalls, repository
  links). First release through npm trusted publishing. No library code
  changes.

## [1.0.0] — 2026-09-27

Feature-complete player through Phase 6 of the development plan: graph-based
navigation with conditional edges, panel and page views, infinite-canvas view
(format 1.4), video panels (1.1), panel variants, hotspots (all five actions),
speech bubbles with the ComicBalloon renderer (9 balloon types), style presets
(1.3), localized strings and assets, variables in five scopes, panel audio with
Audio/SFX/Speech toggles, manifest paywall rules with the paywall overlay,
tracking with consent and whitelist, plugin sandbox, PDF/EDL/JSON export
helpers.

### Added
- Age gate: `age_gate` paywall rules now raise `pw-age-gate` (birth-date
  check) instead of the purchase overlay. A pass is persisted on the device,
  folded into the entitlement snapshot and the interrupted navigation resumes.
  New output `ageVerified`.
- Like and Bookmark toolbar actions: persisted per work on the device, tracked
  (`like`, `bookmark` events), emitted as `likeChange` / `bookmarkChange`. A
  bookmark is resumed on the next load when the host gives no initial position.
- Choices: the toolbar shows the button when at least two outgoing edges of
  the current panel are open (conditions evaluated); `pw-branch-chooser` lists the edges whose conditions pass
  and traverses the chosen one (transition, camera move, mutations). Tracked as
  `branch_choice`.
- `CONTRIBUTING.md`, `docs/API.md`, GitHub Actions workflows (CI, release,
  demo pages, size limit).
- Hotspots are interactive in the canvas view (keyboard-activatable too).
- Extras viewer shows the blocks' real media.
- The current panel's art loads eagerly with `fetchpriority="high"`.
- Demo app: manifest selector (URL / local file), responsive device frames,
  dev-tools drawer with live metrics and a layer debug overlay.

### Changed
- The speech-balloon engine (`comic-balloon.ts`, `balloon-geometry.ts`) is
  synced from the CMS editor, which is its master copy; do not edit the
  player files by hand (they carry a banner).
- Toolbar, comments and paywall texts are translated (were English-only).

### Fixed
- Plugin host: only messages from the plugin's own frame and origin are
  trusted; per-plugin waits, retry after a failed load, cleanup on dispose.
- `panelChange` is emitted once per navigation (was twice).
- Transitions honour the OS and in-player reduced-motion settings.
- Modal/overlay bugs found by the new unit specs: the settings modal edits a
  working copy and Escape cancels; share emits `native`; the TOC reacts to
  input changes and Enter fires once; the thumbnail strip auto-scrolls to the
  current panel; the age gate validates real calendar dates; the extras
  "Other" filter works.
- Balloon geometry: `curveAmount: 0` is respected, `maxWidth: 0` means
  natural width, the bottom cut is clamped.
- Edge `action` mutations are applied on ordinary next-navigation (the flow
  engine returned them, the shell dropped them).
- `manifestUrl` input: `loadManifestFromUrl` no longer throws "not implemented".
- Lint: 204 problems → 0. Keyboard and focus handling on every backdrop and
  clickable container; typed `NavigationResult.action` (`Mutation[]`),
  `requestIdleCallback` / `NetworkInformation` usage, no `any` in library code.

### Tests
- Unit coverage 63 % → 80 %; axe accessibility sweep over every modal,
  overlay and view; heap-stability and frame-rate guards; E2E for speech,
  audio/SFX toggles, thumbnails, table of contents and persisted settings.

[Unreleased]: https://github.com/panelwave/player/compare/v2.15.0...HEAD
[2.15.0]: https://github.com/panelwave/player/compare/v2.14.0...v2.15.0
[2.14.0]: https://github.com/panelwave/player/compare/v2.13.0...v2.14.0
[2.13.0]: https://github.com/panelwave/player/compare/v2.12.0...v2.13.0
[2.12.0]: https://github.com/panelwave/player/compare/v2.11.0...v2.12.0
[2.11.0]: https://github.com/panelwave/player/compare/v2.10.0...v2.11.0
[2.10.0]: https://github.com/panelwave/player/compare/v2.9.0...v2.10.0
[2.9.0]: https://github.com/panelwave/player/compare/v2.8.0...v2.9.0
[2.8.0]: https://github.com/panelwave/player/compare/v2.7.0...v2.8.0
[2.7.0]: https://github.com/panelwave/player/compare/v2.6.0...v2.7.0
[2.6.0]: https://github.com/panelwave/player/compare/v2.5.0...v2.6.0
[2.5.0]: https://github.com/panelwave/player/compare/v2.4.0...v2.5.0
[2.4.0]: https://github.com/panelwave/player/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/panelwave/player/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/panelwave/player/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/panelwave/player/compare/v2.0.1...v2.1.0
[2.0.1]: https://github.com/panelwave/player/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/panelwave/player/compare/v1.12.0...v2.0.0
[1.12.0]: https://github.com/panelwave/player/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/panelwave/player/compare/v1.10.0...v1.11.0
[1.10.0]: https://github.com/panelwave/player/compare/v1.9.0...v1.10.0
[1.9.0]: https://github.com/panelwave/player/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/panelwave/player/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/panelwave/player/compare/v1.6.1...v1.7.0
[1.6.1]: https://github.com/panelwave/player/compare/v1.6.0...v1.6.1
[1.6.0]: https://github.com/panelwave/player/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/panelwave/player/compare/v1.3.0...v1.5.0
[1.3.0]: https://github.com/panelwave/player/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/panelwave/player/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/panelwave/player/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/panelwave/player/releases/tag/v1.0.1
