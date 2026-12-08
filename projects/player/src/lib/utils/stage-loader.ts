/**
 * Stage mode (live readings) loads on demand.
 *
 * What a reading needs around the shell — `pw-stage-show` with its start
 * screen and end card, the input controller, the preloader, the keep-awake
 * guards, the sound test and the memory of the presenter's choices — is a
 * chunk of its own
 * (`components/stage/stage-chunk.ts`): a reader who never opens a reading
 * never downloads it. `pw-stage` asks for it when it is rendered; hosts that
 * build their own stage chrome get its parts from `loadStage()`.
 *
 * The classes are reached through this kit only: a class the public API
 * exports by name, even as a type, is listed by the typings as a value — one
 * the main bundle does not have.
 */
import type {
  STAGE_AUTOPLAY_CUE_MS,
  STAGE_AUTOPLAY_MIN_MS,
  STAGE_BOUNCE_MS,
  STAGE_DIGIT_TIMEOUT_MS,
  STAGE_LEAVE_CONFIRM_MS,
  STAGE_LINK_HEARTBEAT_MS,
  STAGE_LINK_LOST_MS,
  STAGE_LINK_VERSION,
  STAGE_LINK_WINDOW,
  STAGE_MEMORY_PREFIX,
  STAGE_PRELOAD_BUDGET_BYTES,
  STAGE_PRELOAD_CONCURRENCY,
  STAGE_PRELOAD_KEEP_BEHIND,
  STAGE_SOUND_TEST_FADE_MS,
  STAGE_SOUND_TEST_ID,
  STAGE_SOUND_TEST_MS,
  STAGE_SWIPE_PX,
  STAGE_TEST_TONE_MS,
  STAGE_TEXT_EN,
  STAGE_WINDOW_NAME,
  StageController,
  StageEndCardComponent,
  StageKeepAwake,
  StageLink,
  StagePreloader,
  StagePresenterComponent,
  StageShowComponent,
  StageSoundTestService,
  StageStartComponent,
  applyStageChoices,
  loadStageMemory,
  parseStageCommand,
  parseStageLinkMessage,
  saveStageMemory,
  stageBalloonType,
  stageChoicesOf,
  stageFormatLabel,
  stagePanelScript,
  stageStepDescriptions,
  stageStepScript,
  stageTestToneUrl,
  stageTestToneWav,
  stageText,
  stageWindowFeatures,
  stageWindowUrl,
} from '../components/stage/stage-chunk';

/** What `loadStage()` gives: the parts of a live reading. */
export interface StageKit {
  /** The show (`pw-stage-show`): the shell on stage with start screen, curtain, cover and end card. `pw-stage` renders it. */
  readonly StageShowComponent: typeof StageShowComponent;
  /** The start screen (`pw-stage-start`), presentational. */
  readonly StageStartComponent: typeof StageStartComponent;
  /** The end card (`pw-stage-end-card`), presentational. */
  readonly StageEndCardComponent: typeof StageEndCardComponent;
  /** Clicker, keyboard and touch input; steps the shell (`StageHost`). Provide it per stage. */
  readonly StageController: typeof StageController;
  /** Fetches the range ahead into memory (budget, concurrency, what stays behind). Provide it per stage. */
  readonly StagePreloader: typeof StagePreloader;
  /** Screen wake lock and the leave guard. Provide it per stage. */
  readonly StageKeepAwake: typeof StageKeepAwake;
  /** The start screen's sound test. Provide it per stage. */
  readonly StageSoundTestService: typeof StageSoundTestService;
  /** The stage's English UI texts (`stage.*` keys), the fallback without translations. */
  readonly STAGE_TEXT_EN: typeof STAGE_TEXT_EN;
  readonly stageText: typeof stageText;
  readonly stageFormatLabel: typeof stageFormatLabel;
  readonly STAGE_LEAVE_CONFIRM_MS: typeof STAGE_LEAVE_CONFIRM_MS;
  readonly STAGE_BOUNCE_MS: typeof STAGE_BOUNCE_MS;
  readonly STAGE_DIGIT_TIMEOUT_MS: typeof STAGE_DIGIT_TIMEOUT_MS;
  readonly STAGE_SWIPE_PX: typeof STAGE_SWIPE_PX;
  readonly STAGE_AUTOPLAY_CUE_MS: typeof STAGE_AUTOPLAY_CUE_MS;
  readonly STAGE_AUTOPLAY_MIN_MS: typeof STAGE_AUTOPLAY_MIN_MS;
  readonly STAGE_PRELOAD_BUDGET_BYTES: typeof STAGE_PRELOAD_BUDGET_BYTES;
  readonly STAGE_PRELOAD_CONCURRENCY: typeof STAGE_PRELOAD_CONCURRENCY;
  readonly STAGE_PRELOAD_KEEP_BEHIND: typeof STAGE_PRELOAD_KEEP_BEHIND;
  readonly STAGE_SOUND_TEST_ID: typeof STAGE_SOUND_TEST_ID;
  readonly STAGE_SOUND_TEST_MS: typeof STAGE_SOUND_TEST_MS;
  readonly STAGE_SOUND_TEST_FADE_MS: typeof STAGE_SOUND_TEST_FADE_MS;
  /** The sound test's tone (for a range without music): WAV bytes, a blob URL made once, its length. */
  readonly stageTestToneWav: typeof stageTestToneWav;
  readonly stageTestToneUrl: typeof stageTestToneUrl;
  readonly STAGE_TEST_TONE_MS: typeof STAGE_TEST_TONE_MS;
  /** The music volume and start-screen choices remembered per work on this device (`localStorage`, `pw-stage:v1:<work id>`). */
  readonly loadStageMemory: typeof loadStageMemory;
  readonly saveStageMemory: typeof saveStageMemory;
  readonly stageChoicesOf: typeof stageChoicesOf;
  readonly applyStageChoices: typeof applyStageChoices;
  readonly STAGE_MEMORY_PREFIX: typeof STAGE_MEMORY_PREFIX;
  /** The presenter console (`pw-stage-presenter`) of a two-window reading, presentational. */
  readonly StagePresenterComponent: typeof StagePresenterComponent;
  /** The channel between console and stage window (`postMessage` on the window reference). Provide it per stage. */
  readonly StageLink: typeof StageLink;
  /** The window `StageLink` lives in (tests give a stand-in). */
  readonly STAGE_LINK_WINDOW: typeof STAGE_LINK_WINDOW;
  /** The two-window protocol, version 1: constants, parsers, the stage window's address and features. */
  readonly STAGE_LINK_VERSION: typeof STAGE_LINK_VERSION;
  readonly STAGE_WINDOW_NAME: typeof STAGE_WINDOW_NAME;
  readonly STAGE_LINK_HEARTBEAT_MS: typeof STAGE_LINK_HEARTBEAT_MS;
  readonly STAGE_LINK_LOST_MS: typeof STAGE_LINK_LOST_MS;
  readonly parseStageLinkMessage: typeof parseStageLinkMessage;
  readonly parseStageCommand: typeof parseStageCommand;
  readonly stageWindowUrl: typeof stageWindowUrl;
  readonly stageWindowFeatures: typeof stageWindowFeatures;
  /** The console's script: balloons in speaking order with speakers and manner words, sound effects, descriptions. */
  readonly stagePanelScript: typeof stagePanelScript;
  readonly stageStepScript: typeof stageStepScript;
  readonly stageStepDescriptions: typeof stageStepDescriptions;
  readonly stageBalloonType: typeof stageBalloonType;
}

let pending: Promise<StageKit> | null = null;

/**
 * The stage kit (see `StageKit`); fetches its chunk on first use. One
 * request, shared by every caller; a failed one is tried again by the next
 * call.
 */
export function loadStage(): Promise<StageKit> {
  return (pending ??= import('../components/stage/stage-chunk').catch((error: unknown) => {
    pending = null;
    console.warn('[PanelWave] Stage mode could not be loaded.', error);
    throw error;
  }));
}
