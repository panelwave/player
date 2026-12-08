/**
 * The stage chunk: everything only a live reading needs — the show around
 * the shell (`pw-stage-show`), its start screen and end card, the input
 * controller, the preloader, the keep-awake guards and the sound test.
 *
 * Loaded by `loadStage()` (`utils/stage-loader.ts`) and by `pw-stage`;
 * never import this file statically, or the chunk ends up in every host's
 * first download. Its modules may import from the rest of the library only
 * what the public API exports — anything else makes the bundler move the
 * whole library into a shared chunk behind a re-exporting entry file.
 */
export { StageShowComponent, STAGE_LEAVE_CONFIRM_MS } from './stage-show.component';
export { StageStartComponent } from './stage-start.component';
export { StageEndCardComponent } from './stage-end-card.component';
export { STAGE_TEXT_EN, stageText, stageFormatLabel } from './stage-text';
export {
  StageController,
  STAGE_BOUNCE_MS,
  STAGE_DIGIT_TIMEOUT_MS,
  STAGE_SWIPE_PX,
  STAGE_AUTOPLAY_CUE_MS,
  STAGE_AUTOPLAY_MIN_MS,
} from '../../services/stage-controller.service';
export {
  StagePreloader,
  STAGE_PRELOAD_BUDGET_BYTES,
  STAGE_PRELOAD_CONCURRENCY,
  STAGE_PRELOAD_KEEP_BEHIND,
} from '../../services/stage-preloader.service';
export { StageKeepAwake } from '../../services/stage-keep-awake.service';
export {
  StageSoundTestService,
  STAGE_SOUND_TEST_ID,
  STAGE_SOUND_TEST_MS,
  STAGE_SOUND_TEST_FADE_MS,
} from '../../services/stage-sound-test.service';
export { STAGE_TEST_TONE_MS, stageTestToneWav, stageTestToneUrl } from '../../utils/stage-test-tone';
export {
  loadStageMemory,
  saveStageMemory,
  stageChoicesOf,
  applyStageChoices,
  STAGE_MEMORY_PREFIX,
} from '../../utils/stage-memory';
