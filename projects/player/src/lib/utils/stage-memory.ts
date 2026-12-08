/**
 * Stage choices remembered per work on this device (concept §9.1), so the
 * venue run starts as the rehearsal ended. Kept apart from the reader's
 * preferences — a reading never changes how the reader plays.
 *
 * Today the music volume; the start screen adds its choices to the same
 * record. Storage that is missing or full (private mode, a locked-down venue
 * laptop) costs the memory, never the reading.
 */

/** Key prefix: one record per work, `pw-stage:v1:<work id>`. */
export const STAGE_MEMORY_PREFIX = 'pw-stage:v1:';

/** What a stage remembers of a work. */
export interface StageMemory {
  /** Music and ambience volume, 0–1. */
  musicVolume?: number;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // access denied (sandboxed frame, storage blocked)
  }
}

function unit(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined;
}

/** What the stage remembers of a work ({} when nothing, or no storage). */
export function loadStageMemory(workId: string | null | undefined, storage: StorageLike | null = defaultStorage()): StageMemory {
  if (!workId || !storage) return {};
  try {
    const raw = JSON.parse(storage.getItem(STAGE_MEMORY_PREFIX + workId) ?? 'null') as Record<string, unknown> | null;
    const musicVolume = unit(raw?.['musicVolume']);
    return musicVolume === undefined ? {} : { musicVolume };
  } catch {
    return {};
  }
}

/** Remember choices for a work (merged into what is there). */
export function saveStageMemory(
  workId: string | null | undefined,
  patch: StageMemory,
  storage: StorageLike | null = defaultStorage()
): void {
  if (!workId || !storage) return;
  const next: StageMemory = { ...loadStageMemory(workId, storage) };
  const musicVolume = unit(patch.musicVolume);
  if (musicVolume !== undefined) next.musicVolume = musicVolume;
  try {
    storage.setItem(STAGE_MEMORY_PREFIX + workId, JSON.stringify(next));
  } catch {
    // full or blocked: the reading goes on without the memory
  }
}
