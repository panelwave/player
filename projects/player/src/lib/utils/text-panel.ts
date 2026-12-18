/**
 * Text panels and text blocks (format 1.22 `DisplayTextLayer`): which panel is
 * a text panel, the box a view gives it, and reading a text block's fields.
 *
 * This is the part of text blocks in the player's main bundle. Setting the
 * type — the engine (`utils/display-text.ts`, synced from the CMS) and what
 * draws it — is a chunk of its own (`utils/display-text-loader.ts`); nothing
 * here imports it.
 *
 * A panel is a TEXT PANEL when it has no image or video layer and a text
 * block without a box (`x`, `y`, `width` and `height` all absent). It has no
 * aspect of its own: panel view gives it the viewport, page view its frame,
 * the vertical scroll view the strip width × `stripHeight`, canvas view the
 * placement's world rectangle.
 */
import type {
  Chapter, DisplayRole, DisplayTextLayer, Layer, LocaleCode, LocalizedString, Panel, PanelWaveManifest,
} from '../types';
import type { DisplayPlaceholderValues, DisplayTexts } from './display-text';
import { getBaseLanguage, resolveLocalizedString } from './locale-utils';

/** Range and default of `DisplayTextLayer.stripHeight` (share of the strip width). */
export const TEXT_PANEL_STRIP_HEIGHT_MIN = 0.2;
export const TEXT_PANEL_STRIP_HEIGHT_MAX = 3;

/** The roles of a text block (the engine's default stacking order). */
const ROLES: readonly DisplayRole[] = ['kicker', 'title', 'subtitle', 'body', 'attribution', 'number'];

/** The ground and ink of the format default style (the engine's `DEFAULT_DISPLAY_STYLE`). */
export const TEXT_PANEL_DEFAULT_GROUND = '#FFFFFF';
export const TEXT_PANEL_DEFAULT_INK = '#111111';

type LayerLike = Pick<Layer, 'kind'> | null | undefined;
type PanelLike = Pick<Panel, 'layers'> | null | undefined;

export function isDisplayTextLayer(layer: LayerLike): layer is DisplayTextLayer {
  return layer?.kind === 'displayText';
}

/** The panel's text blocks, in layer order. */
export function displayTextLayersOf(panel: PanelLike): DisplayTextLayer[] {
  return (panel?.layers ?? []).filter(isDisplayTextLayer);
}

/** Whether any panel of the list has a text block. */
export function hasDisplayText(panels: readonly PanelLike[]): boolean {
  return panels.some((panel) => !!panel?.layers?.some(isDisplayTextLayer));
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Whether a layer has a box of its own: `x`, `y`, `width` and `height` are all numbers. */
export function hasLayerBox(layer: object | null | undefined): boolean {
  const l = (layer ?? {}) as Record<string, unknown>;
  return finite(l['x']) && finite(l['y']) && finite(l['width']) && finite(l['height']);
}

/**
 * The text block that makes the layers a text panel — the first text block
 * without a box, when there is no image or video layer — else null.
 */
export function textPanelLayerOf(layers: readonly Layer[] | null | undefined): DisplayTextLayer | null {
  if (!layers?.length) return null;
  let block: DisplayTextLayer | null = null;
  for (const layer of layers) {
    if (layer?.kind === 'image' || layer?.kind === 'video') return null;
    if (!block && isDisplayTextLayer(layer) && !hasLayerBox(layer)) block = layer;
  }
  return block;
}

/** The text block that makes the panel a text panel, else null. */
export function textPanelLayer(panel: PanelLike): DisplayTextLayer | null {
  return textPanelLayerOf(panel?.layers);
}

/** Whether the panel is a text panel (no artwork, a text block without a box). */
export function isTextPanel(panel: PanelLike): boolean {
  return textPanelLayer(panel) !== null;
}

/**
 * Height of a text panel in the vertical scroll view as a share of the strip
 * width: its text block's `stripHeight`, 0.2–3, default 1.
 */
export function textPanelStripHeight(panel: PanelLike): number {
  const raw = textPanelLayer(panel)?.stripHeight;
  if (!finite(raw) || raw <= 0) return 1;
  return Math.min(TEXT_PANEL_STRIP_HEIGHT_MAX, Math.max(TEXT_PANEL_STRIP_HEIGHT_MIN, raw));
}

/**
 * A chapter heading: a text panel whose purpose is `chapter`. At the start of
 * its chapter it is the chapter's divider (the scroll view draws none there).
 */
export function isChapterHeadingPanel(panel: PanelLike): boolean {
  return textPanelLayer(panel)?.purpose === 'chapter';
}

/**
 * One role's words in the language shown: that language, its base language,
 * the work's default language and its base language. A role without words in
 * any of them is left out ('').
 */
export function displayRoleText(
  value: LocalizedString | string | null | undefined,
  locale: LocaleCode,
  defaultLocale: LocaleCode | null | undefined,
): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const keys = Object.keys(value);
  const pick = (tag: LocaleCode | null | undefined): string | null => {
    if (!tag) return null;
    const exact = value[tag];
    if (typeof exact === 'string' && exact) return exact;
    const base = getBaseLanguage(tag);
    const match = keys.find((key) => getBaseLanguage(key) === base && typeof value[key] === 'string' && value[key]);
    return match ? value[match] : null;
  };
  return pick(locale) ?? pick(defaultLocale) ?? '';
}

/** A text block's words by role in the language shown (see `displayRoleText`). */
export function displayTextsFor(
  layer: Pick<DisplayTextLayer, 'texts'>,
  locale: LocaleCode,
  defaultLocale: LocaleCode | null | undefined,
): DisplayTexts {
  const out: DisplayTexts = {};
  const texts = (layer?.texts ?? {}) as Partial<Record<DisplayRole, LocalizedString | string>>;
  for (const role of ROLES) {
    const text = displayRoleText(texts[role], locale, defaultLocale);
    if (text) out[role] = text;
  }
  return out;
}

/**
 * The chapter's number for `{chapter.number}`: its position among the work's
 * numbered chapters, from 1. `null` for a chapter that is not numbered
 * (`numbered: false`), `undefined` when the chapter is unknown (the
 * placeholder then stays as typed).
 */
export function chapterNumberOf(
  chapters: readonly Pick<Chapter, 'id' | 'numbered'>[] | null | undefined,
  chapterId: string | null | undefined,
): number | null | undefined {
  if (!chapterId || !chapters?.length) return undefined;
  let n = 0;
  for (const chapter of chapters) {
    const numbered = chapter.numbered !== false;
    if (numbered) n++;
    if (chapter.id === chapterId) return numbered ? n : null;
  }
  return undefined;
}

/** What the placeholders of a text block on a panel of `chapterId` become in `locale`. */
export function displayPlaceholderValues(
  manifest: Pick<PanelWaveManifest, 'meta' | 'chapters'> | null | undefined,
  chapterId: string | null | undefined,
  locale: LocaleCode,
): DisplayPlaceholderValues {
  const defaultLocale = manifest?.meta?.default_locale ?? locale;
  const chapter = chapterId ? manifest?.chapters?.find((candidate) => candidate.id === chapterId) : undefined;
  const values: DisplayPlaceholderValues = {};
  const number = chapterNumberOf(manifest?.chapters, chapterId);
  if (number !== undefined) values.chapterNumber = number;
  if (chapter) values.chapterTitle = resolveLocalizedString(chapter.title, locale, defaultLocale);
  if (manifest?.meta) values.workTitle = resolveLocalizedString(manifest.meta.title, locale, defaultLocale);
  return values;
}

type Typography = NonNullable<NonNullable<PanelWaveManifest['settings']>['typography']>;

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Ground and ink of a text panel's tile in the table of contents and the
 * thumbnail strip — the style cascade's two colours, read without the engine
 * (format default -> display_style -> displayStyles[styleRef] -> the layer's style).
 */
export function textPanelTileColors(
  layer: Pick<DisplayTextLayer, 'styleRef' | 'style'>,
  typography: Typography | null | undefined,
): { ground: string; ink: string } {
  const levels = [
    typography?.display_style,
    layer.styleRef ? typography?.displayStyles?.[layer.styleRef] : undefined,
    layer.style,
  ];
  let ground = TEXT_PANEL_DEFAULT_GROUND;
  let ink = TEXT_PANEL_DEFAULT_INK;
  for (const level of levels) {
    if (typeof level?.ground === 'string' && HEX.test(level.ground)) ground = level.ground;
    if (typeof level?.ink === 'string' && HEX.test(level.ink)) ink = level.ink;
  }
  return { ground, ink };
}

// ── Without the engine: the presenter's script ────────────────────────────

const NUMBER_PLACEHOLDERS: readonly string[] = ['chapter.number', 'chapter.number:roman', 'chapter.number:00'];

/** Walk `{name}` placeholders as the engine does: `\{` is a literal brace; `replace` returns null to keep one as typed. */
function scanPlaceholders(text: string, replace: (name: string) => string | null): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && text[i + 1] === '{') {
      out += '{';
      i += 2;
      continue;
    }
    if (ch === '{') {
      const end = text.indexOf('}', i + 1);
      if (end > i) {
        const name = text.slice(i + 1, end);
        if (!name.includes('{') && !name.includes('\n')) {
          out += replace(name) ?? text.slice(i, end + 1);
          i = end + 1;
          continue;
        }
      }
    }
    out += ch;
    i++;
  }
  return out;
}

/**
 * A text's placeholders resolved for reading aloud — the engine's
 * `resolveDisplayPlaceholders(text, values, { spoken: true })` for hosts that
 * do not load the engine: the chapter number as a plain number in every
 * format, titles inserted literally, unknown placeholders kept as typed.
 */
export function resolveSpokenPlaceholders(text: string | null | undefined, values: DisplayPlaceholderValues): string {
  const source = text ?? '';
  if (!source.includes('{')) return source;
  const n = values.chapterNumber;
  const literal = (value: string | null | undefined) => (value ?? '').replace(/[\\*]/g, '\\$&');
  return scanPlaceholders(source, (name) => {
    if (NUMBER_PLACEHOLDERS.includes(name)) {
      if (n === undefined) return null;
      return typeof n === 'number' && Number.isInteger(n) && n >= 1 ? String(n) : '';
    }
    if (name === 'chapter.title') return values.chapterTitle === undefined ? null : literal(values.chapterTitle);
    if (name === 'work.title') return values.workTitle === undefined ? null : literal(values.workTitle);
    return null;
  });
}

/** Whether a text names one of the chapter number placeholders. */
function namesChapterNumber(text: string): boolean {
  let found = false;
  scanPlaceholders(text, (name) => {
    if (NUMBER_PLACEHOLDERS.includes(name)) found = true;
    return null;
  });
  return found;
}

/** The stacking order of a block's style cascade: the last level that sets one, completed with the missing roles. */
function stackOrderOf(layer: Pick<DisplayTextLayer, 'styleRef' | 'style'>, typography: Typography | null | undefined): DisplayRole[] {
  const levels = [typography?.display_style, layer.styleRef ? typography?.displayStyles?.[layer.styleRef] : undefined, layer.style];
  let order: readonly DisplayRole[] = [];
  for (const level of levels) if (Array.isArray(level?.order)) order = level.order;
  const given = order.filter((role, i, all) => ROLES.includes(role) && all.indexOf(role) === i);
  return [...given, ...ROLES.filter((role) => !given.includes(role))];
}

/**
 * A text block's words in the language shown, one line per role in stacking
 * order — the numeral left out, placeholders resolved with plain numbers
 * (`stripMarks` removes the `**bold**` / `*italic*` marks): what the
 * presenter reads in stage mode. In a chapter that is not numbered, a role
 * that names the number is left out whole, as on the panel.
 */
export function textBlockLines(
  layer: DisplayTextLayer,
  manifest: Pick<PanelWaveManifest, 'meta' | 'chapters' | 'settings'> | null | undefined,
  chapterId: string | null | undefined,
  locale: LocaleCode,
  stripMarks: (text: string) => string,
): string[] {
  const texts = displayTextsFor(layer, locale, manifest?.meta?.default_locale);
  const values = displayPlaceholderValues(manifest, chapterId, locale);
  const lines: string[] = [];
  for (const role of stackOrderOf(layer, manifest?.settings?.typography)) {
    const raw = texts[role];
    if (role === 'number' || !raw) continue;
    if (values.chapterNumber === null && namesChapterNumber(raw)) continue;
    const line = stripMarks(resolveSpokenPlaceholders(raw, values)).replace(/\u00ad/g, '').replace(/\s+/g, ' ').trim();
    if (line) lines.push(line);
  }
  return lines;
}

/** A text panel's tile in the table of contents and the thumbnail strip (it has no picture). */
export interface TextPanelTile {
  ground: string;
  ink: string;
  /** The panel's words: its description (`accessibility.alt`), else its text block's lines. */
  text: string;
}

/**
 * The tile of a text panel — its ground colour and its words in the UI font,
 * drawn without the engine — or null for any other panel.
 */
export function textPanelTile(
  panel: Pick<Panel, 'layers' | 'accessibility'> | null | undefined,
  manifest: Pick<PanelWaveManifest, 'meta' | 'chapters' | 'settings'> | null | undefined,
  chapterId: string | null | undefined,
  locale: LocaleCode,
  stripMarks: (text: string) => string,
): TextPanelTile | null {
  const layer = textPanelLayer(panel);
  if (!layer) return null;
  const { ground, ink } = textPanelTileColors(layer, manifest?.settings?.typography);
  const alt = panel?.accessibility?.alt;
  const described = alt ? resolveLocalizedString(alt as LocalizedString, locale, manifest?.meta?.default_locale ?? locale) : '';
  const text = (described || textBlockLines(layer, manifest, chapterId, locale, stripMarks).join(' ')).replace(/\s+/g, ' ').trim();
  return { ground, ink, text };
}
