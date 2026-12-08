import { STAGE_MEMORY_PREFIX, applyStageChoices, loadStageMemory, saveStageMemory, stageChoicesOf } from './stage-memory';
import { normalizeStageOptions } from './stage-options';

class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
}

describe('stage-memory', () => {
  let storage: MemoryStorage;

  beforeEach(() => (storage = new MemoryStorage()));

  it('remembers the music volume per work, clamped to 0–1', () => {
    saveStageMemory('w1', { musicVolume: 0.4 }, storage);
    saveStageMemory('w2', { musicVolume: 3 }, storage);
    expect(loadStageMemory('w1', storage)).toEqual({ musicVolume: 0.4 });
    expect(loadStageMemory('w2', storage)).toEqual({ musicVolume: 1 });
    expect(storage.items.has(STAGE_MEMORY_PREFIX + 'w1')).toBeTrue();
  });

  it('forgets nothing it was not told to change; no work, no memory', () => {
    saveStageMemory('w1', { musicVolume: 0.4 }, storage);
    saveStageMemory('w1', {}, storage);
    expect(loadStageMemory('w1', storage)).toEqual({ musicVolume: 0.4 });
    saveStageMemory(undefined, { musicVolume: 0.2 }, storage);
    expect(storage.items.size).toBe(1);
    expect(loadStageMemory(null, storage)).toEqual({});
  });

  it('remembers the start screen choices next to the volume, dropping what it does not know', () => {
    saveStageMemory('w1', { musicVolume: 0.4 }, storage);
    saveStageMemory('w1', { choices: { steps: 'pages', motion: 'calm', transition: 'cut', loop: true, bogus: 1 } as never }, storage);
    expect(loadStageMemory('w1', storage)).toEqual({
      musicVolume: 0.4,
      choices: { steps: 'pages', motion: 'calm', transition: 'cut', loop: true },
    });
    storage.setItem(STAGE_MEMORY_PREFIX + 'w2', JSON.stringify({ choices: { steps: 'sideways', pageFormat: '../x' } }));
    expect(loadStageMemory('w2', storage)).toEqual({});
  });

  it('turns settings into choices and back', () => {
    const settings = normalizeStageOptions({ transition: { type: 'zoom', durationMs: 900 } }, { osReducedMotion: true })!;
    const choices = stageChoicesOf(settings);
    expect(choices.transition).toBeUndefined(); // zoom is not offered: the host's transition stays
    expect(choices.motion).toBe('calm');

    const patch = applyStageChoices(settings, { motion: 'full', transition: 'slide', musicOnEnd: 'silence', steps: 'page-then-panels' });
    expect(patch.motion).toBe('full');
    expect(patch.motionFromSystem).toBeFalse();
    expect(patch.transition).toEqual({ type: 'slide', durationMs: 900, easing: 'ease-in-out', dir: 'left' });
    expect(patch.music).toEqual({ volume: 1, onEnd: 'silence' });
    expect(patch.steps).toBe('page-then-panels');
    expect(applyStageChoices(settings, {})).toEqual({});
  });

  it('survives broken records and storage that refuses', () => {
    storage.setItem(STAGE_MEMORY_PREFIX + 'w1', '{oops');
    expect(loadStageMemory('w1', storage)).toEqual({});
    const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
    expect(() => saveStageMemory('w1', { musicVolume: 0.5 }, full)).not.toThrow();
    expect(loadStageMemory('w1', null)).toEqual({});
  });
});
