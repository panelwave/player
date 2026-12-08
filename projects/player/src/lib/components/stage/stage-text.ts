/**
 * The stage's built-in texts (`stage.*` in the player's i18n files), with the
 * English fallback a host without ngx-translate sees.
 */
import type { TranslateService } from '@ngx-translate/core';
import { uiText } from '../../utils/ui-text';

export const STAGE_TEXT_EN: Record<string, string> = {
  the_end: 'The end',
  made_with: 'Made with PanelWave',
  page_jump: 'Page {{n}}',
  stage_label: 'Live reading',
  step_panel: 'Panel {{n}} of {{total}}',
  step_page: 'Page {{n}} of {{total}}',
  choices: 'Choose: {{list}}',
  // Start screen
  ready_loading: 'Loading…',
  ready_done: 'Ready. From here on the reading does not need the network.',
  ready_rolling: 'Ready. The first part is loaded; the rest loads while you read.',
  ready_failed: '{{n}} files could not be loaded.',
  ready_retry: 'Retry',
  ready_pictures: 'Pictures {{done}} / {{total}}',
  ready_sounds: 'Sounds {{done}} / {{total}}',
  ready_fonts: 'Fonts {{done}} / {{total}}',
  check_locked: '{{n}} panels of this range are locked in this link. Use your stage link from the CMS.',
  check_age: 'This work asks for the age of its readers before {{n}} panels.',
  check_age_answer: 'Answer the age check',
  check_interactions: 'This work has interactions that do not run in a live reading.',
  check_warnings: 'Content warnings in this range: {{list}}',
  check_motion: 'Your system asks for less motion — set to Calm.',
  check_fullscreen: 'Fullscreen is not available in this browser.',
  check_videos: '{{n}} video panels stream during the reading.',
  check_empty: 'This range has no panels.',
  choice_start: 'Start at',
  choice_start_here: 'Where the link points',
  choice_page: 'Page {{n}}',
  choice_steps: 'Step by',
  steps_panels: 'Panel',
  steps_page_then_panels: 'Page, then its panels',
  steps_pages: 'Page',
  choice_format: 'Page format',
  format_auto: 'Automatic',
  format_mobile_portrait: 'Phone, portrait',
  format_tablet_portrait: 'Tablet, portrait',
  format_desktop_landscape: 'Screen, landscape',
  format_flex_landscape: 'Wide, landscape',
  format_bigscreen_landscape: 'Big screen',
  format_video_16_9: 'Video 16:9',
  format_a4_portrait: 'A4 portrait',
  format_a4_landscape: 'A4 landscape',
  format_us_portrait: 'US Letter portrait',
  format_us_landscape: 'US Letter landscape',
  format_square: 'Square',
  choice_motion: 'Motion',
  motion_full: 'Full',
  motion_calm: 'Calm',
  motion_none: 'None',
  choice_drift: 'Quiet motion (slow camera drift)',
  choice_transition: 'Transition',
  transition_fade: 'Fade',
  transition_cut: 'Cut',
  transition_slide: 'Slide',
  transition_given: 'As given ({{type}})',
  choice_sfx: 'Sound effects',
  sfx_timed: 'With the panel',
  sfx_click: 'On my cue',
  choice_descriptions: 'Inclusive reading: speak the panel descriptions ({{n}} panels)',
  choice_volume: 'Music volume',
  sound_test: 'Test sound',
  sound_test_stop: 'Stop test',
  choice_music_end: 'When music ends',
  music_loop: 'Loop it',
  music_silence: 'Let it end',
  choice_surround: 'Around the picture',
  surround_black: 'Black',
  surround_page: 'Page colour',
  choice_loop: 'Booth loop (plays on its own, starts over)',
  start: 'Start',
  cover_only: 'Show cover only',
  keys_title: 'Keys',
  keys_next: 'Next: click, →, PageDown, Space',
  keys_back: 'Back: right click, ←, PageUp',
  keys_curtain: 'Curtain: B',
  keys_cover: 'Cover: C',
  keys_toggles: 'Balloons: L · Lettering: K · Descriptions: D',
  keys_sound: 'Music: M · All sound: Shift+M · Volume: − +',
  keys_jump: 'Page: number, then Enter · First / last: Home / End',
  keys_more: 'Step mode: V · Autoplay: A · Fullscreen: F · Leave: Esc',
  // During the reading
  leave_hint: 'Press Esc again to leave the reading.',
  // End card
  end_link: 'Read it yourself',
  sound_credits: 'Sound credits',
};

/** A page format's name (`a4-portrait` → *A4 portrait*); an unknown format as written. */
export function stageFormatLabel(translate: TranslateService | null, format: string): string {
  const key = 'format_' + format.replace(/[^A-Za-z0-9]+/g, '_');
  return STAGE_TEXT_EN[key] ? stageText(translate, key) : format;
}

/** A stage text in the reader's language (English when none is loaded). */
export function stageText(translate: TranslateService | null, key: string, params?: Record<string, unknown>): string {
  return uiText(translate, 'stage.' + key, STAGE_TEXT_EN[key], params);
}
