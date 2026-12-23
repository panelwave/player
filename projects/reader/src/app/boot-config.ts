import { isDevMode } from '@angular/core';
import {
  normalizeOrigin,
  parseBridgeNonce,
  parseChannelKey,
  parseChapterRef,
  parseEmbedFlag,
  parseLinkedView,
  parseListingId,
  parsePurchaseUi,
  parseSecondsPerPanel,
  parseStageOptions,
  type LinkedView,
  type PurchaseUiPolicy,
  type StageOptions,
} from 'player';

/**
 * `read`: the public reader (anonymous; paywall and age gates apply).
 * `review`: a review link — paid parts open, age gates still ask.
 */
export type ReaderMode = 'read' | 'review';

export interface ReaderBootConfig {
  manifestUrl: string;
  embed: boolean;
  mode: ReaderMode;
  locale?: string;
}

/**
 * Chapter-embed options (docs/MULTI_CHAPTER_EMBED.md): the reader server
 * injects them into `__PW_READER__`; without that they are read from the
 * page's own URL (`?chapter=&autoplay=&toolbar=&cover=&spp=&origin=`) —
 * display options only, so this works in production builds too.
 */
export interface ReaderEmbedOptions {
  /** Play only this chapter (manifest id or CMS chapter uuid). */
  chapter?: string;
  autoplay?: boolean;
  showToolbar?: boolean;
  showCover?: boolean;
  secondsPerPanel?: number;
  /** Origin of the page that frames the reader (the only one the bridge talks to). */
  embedOrigin?: string;
  /**
   * Embed protocol v4: the channel the frame runs in and its listing. Only
   * from the reader server (it checks that the work is live on that channel),
   * never from the URL: analytics count reads per channel.
   */
  channel?: string;
  listing?: string;
  /** v4 `track=0|1`: analytics in this frame (false = privacy mode, nothing is sent). */
  track?: boolean;
  /** v4 `pui=`: purchase UI policy. */
  purchaseUi?: PurchaseUiPolicy;
  /** v4 `bridge=`: nonce of the port handshake. */
  bridgeNonce?: string;
  /**
   * Stage mode (live readings, `stage=1`): the reader shows the work as a
   * display for a reading (`pw-stage`). With `steps=` and `to=` from the
   * reader server or the URL, and `motion=`, `loop=`, `role=` from the URL.
   */
  stage?: StageOptions;
  /**
   * The view to open in (`view=page|panel|scroll`), from the reader server or
   * the URL. Embedded, `scroll` is also what offers vertical scroll view at
   * all (P15 of the scroll-view concept): a frame without it never shows the
   * strip or the first-visit sheet.
   */
  view?: LinkedView;
}

/** The URL parameters of stage mode (`parseStageOptions`). */
export const STAGE_URL_PARAMS = ['stage', 'steps', 'to', 'motion', 'loop', 'role'] as const;

declare global {
  interface Window {
    __PW_READER__?: Partial<ReaderBootConfig> &
      Partial<Record<keyof ReaderEmbedOptions, unknown>> &
      Partial<Record<(typeof STAGE_URL_PARAMS)[number], unknown>>;
  }
}

/** Embed options: injected values win, the URL fills the rest; absent keys stay absent. */
export function readEmbedOptions(win: Window): ReaderEmbedOptions {
  const injected = (win.__PW_READER__ ?? {}) as Record<string, unknown>;
  const params = new URLSearchParams(win.location.search);
  const flag = (key: string, param: string): boolean | undefined =>
    typeof injected[key] === 'boolean' ? (injected[key] as boolean) : parseEmbedFlag(params.get(param));
  const out: ReaderEmbedOptions = {};
  const chapter = parseChapterRef(injected['chapter']) ?? parseChapterRef(params.get('chapter'));
  if (chapter) out.chapter = chapter;
  const autoplay = flag('autoplay', 'autoplay');
  if (autoplay !== undefined) out.autoplay = autoplay;
  const showToolbar = flag('showToolbar', 'toolbar');
  if (showToolbar !== undefined) out.showToolbar = showToolbar;
  const showCover = flag('showCover', 'cover');
  if (showCover !== undefined) out.showCover = showCover;
  const seconds = parseSecondsPerPanel(injected['secondsPerPanel']) ?? parseSecondsPerPanel(params.get('spp'));
  if (seconds !== undefined) out.secondsPerPanel = seconds;
  const origin =
    normalizeOrigin(typeof injected['embedOrigin'] === 'string' ? injected['embedOrigin'] : null) ??
    normalizeOrigin(params.get('origin'));
  if (origin) out.embedOrigin = origin;
  // v4 channel context: the server's word only.
  const channel = parseChannelKey(injected['channel']);
  if (channel) {
    out.channel = channel;
    const listing = parseListingId(injected['listing']);
    if (listing) out.listing = listing;
  }
  const track = flag('track', 'track');
  if (track !== undefined) out.track = track;
  const purchaseUi = parsePurchaseUi(injected['purchaseUi']) ?? parsePurchaseUi(params.get('pui'));
  if (purchaseUi) out.purchaseUi = purchaseUi;
  const nonce = parseBridgeNonce(injected['bridgeNonce']) ?? parseBridgeNonce(params.get('bridge'));
  if (nonce) out.bridgeNonce = nonce;
  // Stage mode: each parameter the server injected wins over the URL's (`stage: false` keeps the reader).
  const stageParams = new URLSearchParams();
  for (const key of STAGE_URL_PARAMS) {
    const given = injected[key];
    const value = typeof given === 'boolean' ? (given ? '1' : '0') : typeof given === 'string' ? given : params.get(key);
    if (value !== null) stageParams.set(key, value);
  }
  const stage = parseStageOptions(stageParams);
  if (stage) out.stage = stage;
  const view = parseLinkedView(injected['view']) ?? parseLinkedView(params.get('view'));
  if (view) out.view = view;
  return out;
}

/**
 * The work's public address for the end card of a reading (QR code and short
 * link): the page's canonical URL, which the reader server renders (an
 * edition's carries its `?lang=`), else the page's own address without its
 * query. None on a review link: its canonical URL is the private link itself,
 * which a QR code on a projector would hand to the whole room.
 */
export function stageEndCardUrl(doc: Document, location: Pick<Location, 'origin' | 'pathname'>, mode: ReaderMode): string | undefined {
  if (mode === 'review') return undefined;
  const canonical = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  return canonical && /^https?:\/\//.test(canonical) ? canonical : `${location.origin}${location.pathname}`;
}

/**
 * Closing page forms the reader runs itself (format 1.24, stage 1b): the POST
 * address of each form the reader server says the API takes
 * (`__PW_READER__.closingForms`), next to the work's manifest
 * (`/api/public/read/{team}/{work}/feedback|newsletter`). Public read pages
 * only: a review link or a manifest elsewhere has none.
 */
export interface ReaderClosingForms {
  feedback?: string;
  newsletter?: string;
}

const READ_MANIFEST_RE = /^\/api\/public\/read\/[a-z0-9-]+\/[a-z0-9-]+\/manifest$/;

export function readClosingForms(win: Window, config: ReaderBootConfig): ReaderClosingForms {
  if (config.mode !== 'read' || !READ_MANIFEST_RE.test(config.manifestUrl)) return {};
  const given = (win.__PW_READER__ as Record<string, unknown> | undefined)?.['closingForms'];
  const flags = given && typeof given === 'object' ? (given as Record<string, unknown>) : {};
  const base = config.manifestUrl.slice(0, -'manifest'.length);
  return {
    ...(flags['feedback'] === true ? { feedback: `${base}feedback` } : {}),
    ...(flags['newsletter'] === true ? { newsletter: `${base}newsletter` } : {}),
  };
}

/**
 * Boot config injected by the reader server as `window.__PW_READER__`.
 * Dev-mode-only fallback (no server): `?manifest=<url>&embed=1&locale=&mode=review`;
 * production builds ignore the query string. Without either the
 * result has an empty `manifestUrl`.
 */
export function readBootConfig(win: Window, opts: { allowQuery?: boolean } = {}): ReaderBootConfig {
  const allowQuery = opts.allowQuery ?? isDevMode();
  const injected = win.__PW_READER__;
  if (injected && typeof injected.manifestUrl === 'string' && injected.manifestUrl) {
    return {
      manifestUrl: injected.manifestUrl,
      embed: injected.embed === true,
      mode: injected.mode === 'review' ? 'review' : 'read',
      ...(injected.locale ? { locale: injected.locale } : {}),
    };
  }
  if (!allowQuery) {
    return { manifestUrl: '', embed: false, mode: 'read' };
  }
  const params = new URLSearchParams(win.location.search);
  const manifestUrl = params.get('manifest') ?? '';
  return {
    manifestUrl,
    embed: params.get('embed') === '1',
    mode: params.get('mode') === 'review' ? 'review' : 'read',
    ...(params.get('locale') ? { locale: params.get('locale') as string } : {}),
  };
}
