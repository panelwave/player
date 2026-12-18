/**
 * The presenter console's script (concept §9.4): what the audience no
 * longer reads once the balloons are off the screen.
 *
 * A step's balloons in speaking order — by `showAtMs`, then as listed, the
 * order the player's voices use — each with its speaker (the character behind
 * `characterId`) and a manner word for whisper, shout and thought balloons;
 * caption boxes as captions; sound effects as stage directions at their
 * time; the words of text blocks (format 1.22) first, one line per role. A
 * page step reads the page's panels in reading order. Text in the stage
 * locale, with the work's default locale behind it.
 *
 * Pure; part of the stage chunk.
 */
import type { BalloonType, Chapter, LocaleCode, Panel, PanelWaveManifest, SpeechBubble } from '../types';
import { bubbleShowAtMs } from './bubble-timing-utils';
import { sfxLayersOf, sfxShowAtMs, sfxText } from './sfx-utils';
import { resolveLocalizedString } from './locale-utils';
import { panelDescriptionText } from './panel-description-utils';
import { stripBalloonMarkup } from './balloon-markup';
import { displayTextLayersOf, textBlockLines } from './text-panel';
import { pageReadingOrder, type StageStep } from './stage-steps';

/** How a line is spoken, when the balloon says so. */
export type StageManner = 'whispers' | 'shouts' | 'thinks';

export interface StageScriptLine {
  /** `text`: a line of a text block (format 1.22) — a chapter heading, a quote. */
  kind: 'speech' | 'caption' | 'sfx' | 'text';
  /** The speaking character's name ('' when the balloon names none, and for captions, sound effects and text blocks). */
  speaker: string;
  manner: StageManner | null;
  text: string;
  /** The panel the line belongs to (a page step reads several). */
  panelId: string;
}

type ScriptManifest = Pick<PanelWaveManifest, 'meta' | 'settings' | 'chapters'>;

/** Balloon types drawn as caption boxes. */
const CAPTION_TYPES: ReadonlySet<string> = new Set<BalloonType>(['narrator', 'rectangle', 'cutTop', 'cutTopRight', 'cutTopLeft']);
const MANNERS: Readonly<Partial<Record<string, StageManner>>> = { whisper: 'whispers', shout: 'shouts', thought: 'thinks' };

function typeOf(config: unknown): string | undefined {
  const type = (config as { balloonType?: unknown } | null | undefined)?.balloonType;
  return typeof type === 'string' && type ? type : undefined;
}

/**
 * The balloon type a bubble is drawn with — the speech balloons' cascade
 * read backwards: the bubble's own config, its preset (`styleRef`), its
 * character, the work; else `normal`.
 */
export function stageBalloonType(manifest: ScriptManifest | null | undefined, bubble: SpeechBubble): string {
  const typography = manifest?.settings?.typography;
  const preset = bubble.styleRef ? typography?.balloonPresets?.[bubble.styleRef] : undefined;
  const character = bubble.characterId
    ? manifest?.meta?.characters?.find((candidate) => candidate.id === bubble.characterId)
    : undefined;
  return (
    typeOf(bubble.balloonConfig) ??
    typeOf(preset) ??
    typeOf(character?.balloonConfig) ??
    typeOf(typography?.balloon_config) ??
    'normal'
  );
}

/** Text as one line: markup dropped, white space folded. */
function clean(text: string): string {
  return text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

/** A localized text: the stage locale, the work's default, else the first one written. */
function localized(value: unknown, locale: LocaleCode, fallback: LocaleCode): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const found = resolveLocalizedString(value as Record<string, string>, locale, fallback);
  if (found) return found;
  const first = Object.values(value as Record<string, unknown>).find((v) => typeof v === 'string' && v.trim());
  return typeof first === 'string' ? first : '';
}

/** The lines of one panel, in speaking order (a sound effect before a line at the same time). */
export function stagePanelScript(
  manifest: ScriptManifest | null | undefined,
  panel: Pick<Panel, 'speechBubbles' | 'layers'> | null | undefined,
  panelId: string,
  locale: LocaleCode
): StageScriptLine[] {
  if (!panel) return [];
  const fallback = manifest?.meta?.default_locale ?? locale;
  const characters = manifest?.meta?.characters ?? [];
  const timed: { at: number; rank: number; order: number; line: StageScriptLine }[] = [];

  // Text blocks stay on the screen (they are layers); their words come first, before the balloons.
  const blocks = displayTextLayersOf(panel);
  if (blocks.length) {
    const chapterId = manifest?.chapters?.find((chapter) => !!chapter.panels?.[panelId])?.id ?? null;
    let order = 0;
    for (const layer of blocks) {
      for (const text of textBlockLines(layer, manifest, chapterId, locale, stripBalloonMarkup)) {
        timed.push({ at: -1, rank: -1, order: order++, line: { kind: 'text', speaker: '', manner: null, text, panelId } });
      }
    }
  }

  (panel.speechBubbles ?? []).forEach((bubble, order) => {
    // Without the **bold** / *italic* marks (format 1.21): the script shows words, not lettering.
    const text = clean(stripBalloonMarkup(localized(bubble.text, locale, fallback)));
    if (!text) return;
    const type = stageBalloonType(manifest, bubble);
    const caption = CAPTION_TYPES.has(type);
    const character = !caption && bubble.characterId ? characters.find((c) => c.id === bubble.characterId) : undefined;
    timed.push({
      at: bubbleShowAtMs(bubble),
      rank: 1,
      order,
      line: {
        kind: caption ? 'caption' : 'speech',
        speaker: character ? clean(localized(character.name, locale, fallback)) : '',
        manner: caption ? null : MANNERS[type] ?? null,
        text,
        panelId,
      },
    });
  });

  sfxLayersOf(panel).forEach((layer, order) => {
    const text = clean(sfxText(layer.text, locale, fallback));
    if (!text) return;
    timed.push({ at: sfxShowAtMs(layer), rank: 0, order, line: { kind: 'sfx', speaker: '', manner: null, text, panelId } });
  });

  return timed
    .sort((a, b) => a.at - b.at || a.rank - b.rank || a.order - b.order)
    .map((entry) => entry.line);
}

/** The panels a step shows: its panel, or the page's panels in reading order. */
export function stageStepPanelIds(chapter: Pick<Chapter, 'panels' | 'pages'> | null | undefined, step: StageStep): string[] {
  if (step.kind === 'page' && step.pageId) {
    const page = chapter?.pages?.find((candidate) => candidate.id === step.pageId);
    if (page) return pageReadingOrder(page).filter((id) => !!chapter?.panels?.[id]);
  }
  return [step.panelId];
}

function chapterOf(manifest: ScriptManifest | null | undefined, step: StageStep): Chapter | undefined {
  return manifest?.chapters?.find((chapter) => chapter.id === step.chapterId);
}

/** Everything to read on a step. */
export function stageStepScript(
  manifest: ScriptManifest | null | undefined,
  step: StageStep | null | undefined,
  locale: LocaleCode
): StageScriptLine[] {
  if (!step) return [];
  const chapter = chapterOf(manifest, step);
  return stageStepPanelIds(chapter, step).flatMap((id) => stagePanelScript(manifest, chapter?.panels?.[id], id, locale));
}

/** The written panel descriptions of a step (inclusive reading; panels without one are left out). */
export function stageStepDescriptions(
  manifest: ScriptManifest | null | undefined,
  step: StageStep | null | undefined,
  locale: LocaleCode
): string[] {
  if (!step) return [];
  const chapter = chapterOf(manifest, step);
  return stageStepPanelIds(chapter, step)
    .map((id) => clean(panelDescriptionText(chapter?.panels?.[id], locale)))
    .filter(Boolean);
}
