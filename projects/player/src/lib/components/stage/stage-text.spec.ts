import { TestBed } from '@angular/core/testing';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { STAGE_TEXT_EN, stageText, stageTextChanges } from './stage-text';

describe('stage texts', () => {
  it('a count of one takes the singular where there is one', () => {
    expect(stageText(null, 'check_videos', { n: 1 })).toBe('1 video panel streams during the reading.');
    expect(stageText(null, 'check_videos', { n: 2 })).toBe('2 video panels stream during the reading.');
    expect(stageText(null, 'ready_failed', { n: 1 })).toBe('1 file could not be loaded.');
    expect(stageText(null, 'check_locked', { n: 1 })).toContain('1 panel of this range is locked');
    expect(stageText(null, 'check_age', { n: 1 })).toBe('This work asks for the age of its readers before 1 panel.');
    expect(stageText(null, 'choice_descriptions', { n: 1 })).toBe('Inclusive reading: speak the panel descriptions (1 panel)');
    // No singular: the text as it is.
    expect(stageText(null, 'choice_page', { n: 1 })).toBe('Page 1');
  });

  it('every singular has its plural', () => {
    for (const key of Object.keys(STAGE_TEXT_EN).filter((k) => k.endsWith('_one'))) {
      expect(STAGE_TEXT_EN[key.slice(0, -'_one'.length)]).withContext(key).toBeDefined();
    }
  });

  it('reads the singular from the loaded language', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateService()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('de', { stage: { check_videos: '{{n}} Video-Panels', check_videos_one: '{{n}} Video-Panel' } });
    translate.use('de');
    expect(stageText(translate, 'check_videos', { n: 1 })).toBe('1 Video-Panel');
    expect(stageText(translate, 'check_videos', { n: 4 })).toBe('4 Video-Panels');
  });

  it('tells when the language or its texts change (none without a translate service)', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateService()] });
    const translate = TestBed.inject(TranslateService);
    let changes = 0;
    const sub = stageTextChanges(translate).subscribe(() => changes++);
    translate.setTranslation('de', { stage: { start: 'Start' } });
    translate.use('de');
    expect(changes).toBeGreaterThanOrEqual(2);
    sub.unsubscribe();

    let fired = false;
    let completed = false;
    stageTextChanges(null).subscribe({ next: () => (fired = true), complete: () => (completed = true) });
    expect(fired).toBeFalse();
    expect(completed).toBeTrue();
  });
});
