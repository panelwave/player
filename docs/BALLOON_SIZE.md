# Balloon size for low-vision readers

Format 1.20 lets readers on tablets and larger make the speech balloons bigger in **panel view**, for people with low vision. The choice keeps applying while they read on: every panel, the next visit, every work on the device.

| Size | Lettering on screen |
|---|---|
| Normal | as the creator lettered it (the renderer's 9 px floor) |
| Large | at least **18 px** |
| Extra large | at least **26 px** |

## Where it applies

- **Panel view** on screens that are **not phones**. A phone is a screen whose short side is under 600 CSS px, the same rule as vertical scroll view ([SCROLL_VIEW.md](SCROLL_VIEW.md)). A desktop window narrower than 600 px counts as a phone.
- Page, scroll and canvas view, stage mode and print renders keep normal balloons.

## How a balloon grows

The balloon renderer (`pw-speech-bubbles`) already raises small lettering to a floor, `minLetteringPx`. A size only raises that floor; the renderer is unchanged:

- A balloon whose lettering is below the floor grows, body and tail, about its tail tip.
- It stays inside the visible panel, frames included, and re-wraps its text when it gets too wide.
- Balloons that are already big enough stay as they are.
- Footnote marks follow the enlarged balloon.
- Balloons may overlap each other or more of the art.
- A very small panel cannot hold a balloon at 26 px. The renderer caps it to the visible area, so its lettering can end up smaller than the size promises.

The viewport passes the floor to the balloons of the current and the outgoing panel (`panelMinLetteringPx`).

## The reader's switch

- **Settings → Display → Balloon size**: Normal / Large / Extra large.
- **Toolbar Aa button**: cycles Normal → Large → Extra large → Normal. It shows in page and panel view and folds to its icon on narrow toolbars like the other buttons.
- Picking Large or Extra large in **page view** switches to panel view, where they show. Back in page view the choice is kept and Settings notes *Large balloons show in panel view*.
- The switch shows only off phones, when the work allows it and the host leaves the size to the reader.
- Texts exist in all 13 UI languages.

The choice is stored as `PlayerPreferences.balloonSize` with the player's other preferences (`localStorage`).

## Work settings

| Field | Default | Meaning |
|---|---|---|
| `settings.ui.balloonSizeDefault` | `normal` | The size a reader starts with who has not picked one. |
| `settings.ui.showBalloonSizeToggle` | `true` | `false`: no switch, the work's default applies, and a reader's stored choice is not used in this work (it stays for other works). |

```json
"settings": { "ui": { "balloonSizeDefault": "large", "showBalloonSizeToggle": true } }
```

## Which size applies

The first match wins:

1. The host input `balloonSize`, unless it is `auto`.
2. With `showBalloonSizeToggle: false`, the work's default.
3. The reader's stored choice.
4. The work's default.
5. `normal`.

Then, outside panel view or on a phone, balloons are normal. The pure helpers in `utils/balloon-size.ts` decide (`chosenBalloonSize`, `effectiveBalloonSize`, `balloonSizeFloorPx`, `balloonSizeToggleOffered`).

## Hosts

| Host | How |
|---|---|
| `pw-player-shell` | Input `balloonSize: 'auto' \| 'normal' \| 'large' \| 'extra-large'` (default `auto`). A fixed size hides the reader's switch. |
| Embeds | `config` / `setOptions.balloonSize` (live; [EMBED_PROTOCOL.md](EMBED_PROTOCOL.md)). |
| Standalone package | `PANELWAVE_CONFIG.balloonSize` and `setOptions.balloonSize`; ignored in print renders ([STANDALONE.md](STANDALONE.md)). |
| Reader app | `setOptions.balloonSize` from a framing page. |
| Demo | *Balloons* in the dev tools and `?balloonSize=`. |

Exported helpers: `parseBalloonSizeHostMode`, `BALLOON_SIZES`, `BALLOON_SIZE_MIN_LETTERING_PX`, types `BalloonSize`, `BalloonSizeHostMode`.

## Analytics

No new event. `session_start` carries `balloonSize`: the reader's chosen size, `normal` on phones.

## Tests

- Karma: `utils/balloon-size.spec.ts`, `player-shell.balloon-size.spec.ts`, the toolbar, settings modal, speech balloon and player-state specs.
- E2E: `e2e/balloon-size.spec.ts` on a 1024 × 1366 screen (balloons grow to 18 / 26 px, the size stays on the next panel and after a reload, page view → panel view, the work's default, a hidden switch) and on a 390 × 844 phone (no switch, normal balloons).
