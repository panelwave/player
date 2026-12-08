/**
 * The sound-credits chunk: the "Sound credits" sheet (`pw-sound-credits`)
 * and the list it shows. Loaded on demand (`utils/sound-credits.ts`,
 * `loadSoundCredits()`) — nothing here is part of the player's main bundle,
 * and a work whose sounds carry no attribution never downloads it.
 *
 * The files of this chunk may import from the rest of the library only what
 * the public API exports: anything else makes the bundler move the whole
 * library into a shared chunk behind a re-exporting entry file (the
 * `size-limit` workflow fails on that).
 */
export { SoundCreditsComponent, SOUND_CREDITS_TEXT_EN } from './sound-credits.component';
export { soundCredits, voiceCredits, licenseLabel, addressLabel, webAddress, type SoundCredit } from './sound-credits-list';
