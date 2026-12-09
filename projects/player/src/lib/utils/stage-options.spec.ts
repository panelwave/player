import {
  DEFAULT_STAGE_TRANSITION,
  normalizeStageOptions,
  parseStageOptions,
  stageTransitionFor,
} from './stage-options';
import type { StageOptions } from '../types/stage.types';

describe('stage-options', () => {
  describe('parseStageOptions', () => {
    it('is null unless stage mode is asked for', () => {
      expect(parseStageOptions(null)).toBeNull();
      expect(parseStageOptions(undefined)).toBeNull();
      expect(parseStageOptions(false)).toBeNull();
      expect(parseStageOptions('')).toBeNull();
      expect(parseStageOptions('?steps=pages')).toBeNull();
      expect(parseStageOptions('?stage=0')).toBeNull();
      expect(parseStageOptions('?stage=maybe')).toBeNull();
    });

    it('reads the URL keys (stage, steps, to, motion, loop, role)', () => {
      expect(parseStageOptions('?stage=1')).toEqual({});
      expect(parseStageOptions('stage=true&steps=page-then-panels&to=ch2-pg-A7&motion=calm&loop=1&role=stage')).toEqual({
        steps: 'page-then-panels',
        range: { to: { id: 'ch2-pg-A7' } },
        motion: 'calm',
        loop: true,
        role: 'stage',
      });
      expect(parseStageOptions(new URLSearchParams('stage=yes&steps=pages'))).toEqual({ steps: 'pages' });
    });

    it('drops bad URL values instead of throwing', () => {
      expect(parseStageOptions('?stage=1&steps=slides&to=<script>&motion=wild&role=admin&loop=perhaps')).toEqual({});
      expect(parseStageOptions(`?stage=1&to=${'x'.repeat(65)}`)).toEqual({});
    });

    it('takes `true` and option objects from a host config', () => {
      expect(parseStageOptions(true)).toEqual({});
      const config = {
        steps: 'pages',
        pageFormat: 'a4-portrait',
        balloons: true,
        sfxLettering: false,
        sfxCue: 'click',
        descriptions: true,
        motion: 'none',
        drift: false,
        transition: { type: 'slide', dir: 'left', durationMs: 900, easing: 'linear' },
        music: { volume: 0.5, onEnd: 'silence' },
        surround: 'page',
        range: { from: { pageId: 'p1' }, to: { panelId: 'x9' } },
        startScreen: false,
        endCard: { url: 'https://read.panelwave.org/t/w', label: { 'de-DE': 'Weiterlesen' } },
        loop: false,
        role: 'presenter',
        presenter: false,
      } as StageOptions;
      expect(parseStageOptions(config)).toEqual(config);
    });

    it('sanitises host config objects', () => {
      const parsed = parseStageOptions({
        steps: 'all',
        balloons: 'on',
        pageFormat: '../etc',
        transition: { type: 'spin', durationMs: 100 },
        music: { volume: 4 },
        range: { from: { pageId: '' }, to: 'p7' },
        endCard: { url: 'javascript:alert(1)', label: { 'en-US': 'Read on', 'de-DE': 3 } },
        surprise: 1,
      } as unknown as StageOptions);
      expect(parsed).toEqual({
        balloons: true,
        music: { volume: 1 },
        range: { to: { id: 'p7' } },
        endCard: { label: { 'en-US': 'Read on' } },
      });
    });

    it('clamps transition durations to 0–5000 ms', () => {
      expect(parseStageOptions({ transition: { type: 'fade', durationMs: 99999 } })?.transition?.durationMs).toBe(5000);
      expect(parseStageOptions({ transition: { type: 'fade', durationMs: -5 } })?.transition?.durationMs).toBe(0);
    });
  });

  describe('normalizeStageOptions', () => {
    it('fills every default', () => {
      expect(normalizeStageOptions(true)).toEqual({
        steps: 'panels',
        pageFormat: 'auto',
        balloons: false,
        sfxLettering: true,
        sfxCue: 'timed',
        descriptions: false,
        motion: 'full',
        motionFromSystem: false,
        drift: true,
        transition: { type: 'fade', durationMs: 600, easing: 'ease-in-out' },
        music: { volume: 1, onEnd: 'loop' },
        surround: 'black',
        range: {},
        startScreen: true,
        endCard: {},
        loop: false,
        role: 'single',
        presenter: true,
      });
      expect(normalizeStageOptions(null)).toBeNull();
      expect(normalizeStageOptions(false)).toBeNull();
    });

    it('an OS reduced-motion preference seeds calm, but never overrides a chosen level', () => {
      const seeded = normalizeStageOptions({}, { osReducedMotion: true });
      expect(seeded?.motion).toBe('calm');
      expect(seeded?.motionFromSystem).toBeTrue();
      const chosen = normalizeStageOptions({ motion: 'full' }, { osReducedMotion: true });
      expect(chosen?.motion).toBe('full');
      expect(chosen?.motionFromSystem).toBeFalse();
    });

    it('a booth loop has no end card', () => {
      expect(normalizeStageOptions({ loop: true, endCard: { url: 'https://x.org' } })?.endCard).toBeFalse();
    });

    it('a partial transition keeps the stage defaults for the rest', () => {
      expect(normalizeStageOptions({ transition: { type: 'cut' } })?.transition).toEqual({
        type: 'cut',
        durationMs: 600,
        easing: 'ease-in-out',
      });
    });
  });

  describe('stageTransitionFor', () => {
    const full = normalizeStageOptions(true)!;
    const calm = normalizeStageOptions({ motion: 'calm' })!;
    const none = normalizeStageOptions({ motion: 'none' })!;

    it('keeps an authored transition', () => {
      const authored = { type: 'slide' as const, dir: 'left' as const, durationMs: 300 };
      expect(stageTransitionFor(authored, full)).toBe(authored);
    });

    it('falls back to the stage transition for none, cut or nothing', () => {
      expect(stageTransitionFor(null, full)).toEqual(DEFAULT_STAGE_TRANSITION);
      expect(stageTransitionFor({ type: 'cut' }, full)).toEqual(DEFAULT_STAGE_TRANSITION);
      expect(stageTransitionFor({ type: 'none' }, full)).toEqual(DEFAULT_STAGE_TRANSITION);
      expect(stageTransitionFor({}, full)).toEqual(DEFAULT_STAGE_TRANSITION);
    });

    it('calm turns moving transitions into a fade of the same length', () => {
      expect(stageTransitionFor({ type: 'push', dir: 'up', durationMs: 450, easing: 'linear' }, calm)).toEqual({
        type: 'fade',
        durationMs: 450,
        easing: 'linear',
      });
      expect(stageTransitionFor({ type: 'zoom' }, calm)).toEqual({ type: 'fade', durationMs: 600, easing: 'ease-in-out' });
      const fade = { type: 'fade' as const, durationMs: 1000 };
      expect(stageTransitionFor(fade, calm)).toBe(fade);
      // A slide chosen as the stage transition is calmed as well.
      const slideStage = normalizeStageOptions({ motion: 'calm', transition: { type: 'slide', durationMs: 700 } })!;
      expect(stageTransitionFor(null, slideStage)).toEqual({ type: 'fade', durationMs: 700, easing: 'ease-in-out' });
    });

    it('none cuts', () => {
      expect(stageTransitionFor({ type: 'fade', durationMs: 900 }, none)).toEqual({ type: 'cut' });
      expect(stageTransitionFor(null, none)).toEqual({ type: 'cut' });
    });
  });
});
