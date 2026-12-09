/**
 * The stage's built-in texts (`stage.*` in the player's i18n files), with the
 * English fallback a host without ngx-translate sees.
 */
import type { TranslateService } from '@ngx-translate/core';
import { EMPTY, merge, type Observable } from 'rxjs';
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
  ready_failed_one: '{{n}} file could not be loaded.',
  ready_retry: 'Retry',
  ready_pictures: 'Pictures {{done}} / {{total}}',
  ready_sounds: 'Sounds {{done}} / {{total}}',
  ready_fonts: 'Fonts {{done}} / {{total}}',
  check_locked: '{{n}} panels of this range are locked in this link. Use your stage link from the CMS.',
  check_locked_one: '{{n}} panel of this range is locked in this link. Use your stage link from the CMS.',
  check_age: 'This work asks for the age of its readers before {{n}} panels.',
  check_age_one: 'This work asks for the age of its readers before {{n}} panel.',
  check_age_answer: 'Answer the age check',
  check_interactions: 'This work has interactions that do not run in a live reading.',
  check_warnings: 'Content warnings in this range: {{list}}',
  check_motion: 'Your system asks for less motion — set to Calm.',
  check_fullscreen: 'Fullscreen is not available in this browser.',
  check_videos: '{{n}} video panels stream during the reading.',
  check_videos_one: '{{n}} video panel streams during the reading.',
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
  choice_descriptions_one: 'Inclusive reading: speak the panel descriptions ({{n}} panel)',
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
  keys_more: 'Step mode: V · Autoplay: A · Fullscreen: F',
  keys_presenter: 'Two screens: S',
  keys_leave: 'Leave: Esc',
  // During the reading
  leave_hint: 'Press Esc again to leave the reading.',
  // End card
  end_link: 'Read it yourself',
  sound_credits: 'Sound credits',
  // Presenter window (two windows)
  open_presenter: 'Use two screens',
  open_presenter_hint: 'A second window opens for the projector. This one becomes your presenter window, with the text to read.',
  presenter_unavailable: 'Two screens: open the reading in a browser window of its own.',
  presenter_popup_blocked: 'The browser blocked the stage window. Allow pop-ups for this page, then try again.',
  arm_hint: 'Click here once: sound on, fullscreen. The presenter window starts the reading.',
  presenter_no_stage: 'No stage window is open.',
  presenter_waiting: 'Waiting for the stage window…',
  presenter_lost: 'The stage window does not answer. It goes on with its own keys and clicks.',
  presenter_reopen: 'Open the stage window',
  presenter_one_screen: 'Only one screen is connected. Set the projector to extend the desktop, not to mirror it.',
  presenter_drag: 'Drag the stage window to the projector screen.',
  presenter_arm: 'Click once in the stage window: sound on, fullscreen.',
  presenter_blocked_start: 'The reading cannot start yet: the stage window says why.',
  presenter_progress: 'Loading {{done}} / {{total}}',
  presenter_start_hint: 'Start here, or with Next on the clicker.',
  presenter_text: 'Text to read',
  presenter_description: 'Panel description',
  presenter_caption: 'Caption',
  presenter_sfx: 'Sound',
  manner_whispers: 'whispers',
  manner_shouts: 'shouts',
  manner_thinks: 'thinks',
  presenter_no_text: 'No text on this step.',
  presenter_next_lines: 'next',
  presenter_next: 'Next',
  presenter_then_sfx: 'then: sound effect “{{text}}”',
  presenter_last: 'The end card follows.',
  presenter_end: 'The end card is up.',
  presenter_choose: 'The audience chooses',
  presenter_option: 'Option {{n}}',
  presenter_chapter: 'Chapter {{n}}',
  presenter_panel: 'Panel {{n}}',
  presenter_elapsed: 'Time since Start',
  presenter_target: 'Target (min)',
  presenter_back: 'Back',
  presenter_forward: 'Next',
  presenter_curtain: 'Curtain',
  presenter_cover: 'Cover',
  presenter_balloons: 'Balloons',
  presenter_lettering: 'Lettering',
  presenter_descriptions: 'Descriptions',
  presenter_autoplay: 'Autoplay',
  presenter_fullscreen: 'Fullscreen',
  presenter_jump: 'Jump…',
  presenter_jump_title: 'Jump to',
  presenter_close: 'Close',
  presenter_mute_music: 'Mute music',
  presenter_music: 'Music',
  presenter_sfx_volume: 'Sound effects',
  presenter_mute_all: 'Mute all',
  presenter_keys_next: 'Next: →, PageDown, Space, the clicker',
  presenter_keys_back: 'Back: ←, PageUp',
  presenter_keys_more: 'Step mode: V · Autoplay: A · Stage fullscreen: F · Jump list: J · Text size: Ctrl + / Ctrl −',
};

/** A page format's name (`a4-portrait` → *A4 portrait*); an unknown format as written. */
export function stageFormatLabel(translate: TranslateService | null, format: string): string {
  const key = 'format_' + format.replace(/[^A-Za-z0-9]+/g, '_');
  return STAGE_TEXT_EN[key] ? stageText(translate, key) : format;
}

/**
 * A stage text in the reader's language (English when none is loaded). A
 * count of one (`n: 1`) takes the singular `<key>_one` where there is one.
 */
export function stageText(translate: TranslateService | null, key: string, params?: Record<string, unknown>): string {
  const one = params?.['n'] === 1 && STAGE_TEXT_EN[key + '_one'] ? key + '_one' : key;
  return uiText(translate, 'stage.' + one, STAGE_TEXT_EN[one], params);
}

/**
 * Fires when the reader's language or its texts change. Texts kept in fields
 * (the *Start at* list, the jump list) are built again then: a language file
 * can arrive after the work, as in a window the host sets up over the bridge.
 */
export function stageTextChanges(translate: TranslateService | null): Observable<unknown> {
  return translate ? merge(translate.onLangChange, translate.onTranslationChange) : EMPTY;
}
