import { STAGE_MEMORY_PREFIX, loadStageMemory, saveStageMemory } from './stage-memory';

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

  it('survives broken records and storage that refuses', () => {
    storage.setItem(STAGE_MEMORY_PREFIX + 'w1', '{oops');
    expect(loadStageMemory('w1', storage)).toEqual({});
    const full = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
    expect(() => saveStageMemory('w1', { musicVolume: 0.5 }, full)).not.toThrow();
    expect(loadStageMemory('w1', null)).toEqual({});
  });
});
