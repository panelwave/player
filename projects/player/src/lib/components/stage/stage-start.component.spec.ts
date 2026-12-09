/**
 * The start screen on its own: the checks that apply (and the ones that
 * refuse Start), the ready bar, the choices it emits, the focus.
 */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { StageStartComponent } from './stage-start.component';
import { normalizeStageOptions } from '../../utils/stage-options';
import type { StageRangeReport } from '../../utils/stage-report';
import type { StagePreloadProgress } from '../../services/stage-preloader.service';
import type { StageChoices } from '../../utils/stage-memory';

const report = (patch: Partial<StageRangeReport> = {}): StageRangeReport => ({
  panels: 12,
  locked: 0,
  ageLocked: [],
  described: 0,
  videos: 0,
  contentWarnings: [],
  sfxCues: 0,
  ...patch,
});

const progress = (patch: Partial<StagePreloadProgress> = {}): StagePreloadProgress => ({
  state: 'loading',
  images: { done: 3, total: 10 },
  sounds: { done: 1, total: 2 },
  fonts: { done: 0, total: 0 },
  failed: 0,
  videos: 0,
  bytes: 0,
  rolling: false,
  ...patch,
});

describe('StageStartComponent (pw-stage-start)', () => {
  let fixture: ComponentFixture<StageStartComponent>;
  let el: HTMLElement;

  const render = (inputs: Record<string, unknown>): void => {
    fixture = TestBed.createComponent(StageStartComponent);
    el = fixture.nativeElement as HTMLElement;
    fixture.componentRef.setInput('workTitle', 'Night Shift');
    fixture.componentRef.setInput('settings', normalizeStageOptions(true));
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  const checks = (): string[] => [...el.querySelectorAll('.pw-stage-start-checks li')].map((li) => li.getAttribute('data-check') ?? '');
  const startButton = (): HTMLButtonElement => el.querySelector('[data-stage-start]') as HTMLButtonElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [StageStartComponent], providers: [provideTranslateService()] });
  });

  afterEach(() => fixture?.destroy());

  it('is a dialog named by the work title, with Start focused', () => {
    render({ report: report() });
    document.body.appendChild(el);
    fixture.componentInstance.ngAfterViewInit();
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-labelledby')).toBe('pw-stage-start-title');
    expect(el.querySelector('#pw-stage-start-title')?.textContent).toContain('Night Shift');
    expect(document.activeElement).toBe(startButton());
    el.remove();
  });

  it('lists only the checks that apply', () => {
    render({ report: report() });
    expect(checks()).toEqual([]);
    expect(startButton().disabled).toBeFalse();

    render({
      report: report({ videos: 2, contentWarnings: ['violence', 'loss'] }),
      skippedInteractions: 3,
      settings: normalizeStageOptions(true, { osReducedMotion: true }),
      fullscreenAvailable: false,
    });
    expect(checks()).toEqual(['interactions', 'warnings', 'motion', 'fullscreen', 'videos']);
    expect(el.textContent).toContain('violence, loss');
    expect(el.textContent).toContain('set to Calm');
    expect(startButton().disabled).toBeFalse(); // notices, not refusals
  });

  it('refuses Start for locked panels, an age check to answer and an empty range', () => {
    render({ report: report({ locked: 4 }) });
    expect(checks()).toEqual(['locked']);
    expect(el.textContent).toContain('4 panels of this range are locked in this link');
    expect(startButton().disabled).toBeTrue();

    render({ report: report({ ageLocked: ['p3', 'p4'] }) });
    let asked = 0;
    fixture.componentInstance.ageCheck.subscribe(() => asked++);
    expect(startButton().disabled).toBeTrue();
    (el.querySelector('[data-check="age"] button') as HTMLButtonElement).click();
    expect(asked).toBe(1);

    render({ report: report({ panels: 0 }) });
    expect(checks()).toEqual(['empty']);
    expect(startButton().disabled).toBeTrue();
  });

  it('the ready bar: counts while loading, the promise when done, Retry when files failed', () => {
    render({ report: report(), progress: progress() });
    expect(el.querySelector('.pw-stage-start-ready-line')?.textContent).toContain('Loading');
    expect(el.querySelector('.pw-stage-start-counts')?.textContent).toContain('Pictures 3 / 10');
    expect(el.querySelector('.pw-stage-start-counts')?.textContent).toContain('Sounds 1 / 2');
    expect(el.querySelector('.pw-stage-start-counts')?.textContent).not.toContain('Fonts');

    render({ report: report(), progress: progress({ state: 'ready', images: { done: 10, total: 10 } }) });
    expect(el.querySelector('.pw-stage-start-ready-line')?.textContent).toContain('does not need the network');

    render({ report: report(), progress: progress({ state: 'ready', rolling: true }) });
    expect(el.querySelector('.pw-stage-start-ready-line')?.textContent).toContain('the rest loads while you read');

    render({ report: report(), progress: progress({ state: 'failed', failed: 3 }) });
    let retried = 0;
    fixture.componentInstance.retry.subscribe(() => retried++);
    expect(el.querySelector('.pw-stage-start-ready-line')?.textContent).toContain('3 files could not be loaded');
    (el.querySelector('.pw-stage-start-ready-line button') as HTMLButtonElement).click();
    expect(retried).toBe(1);
  });

  it('emits each choice as it changes', () => {
    render({ report: report({ described: 5 }), formats: ['a4-portrait', 'flex-landscape'] });
    const chosen: StageChoices[] = [];
    fixture.componentInstance.choose.subscribe((choice) => chosen.push(choice));
    const select = (name: string, value: string): void => {
      const box = el.querySelector(`select[data-choice="${name}"]`) as HTMLSelectElement;
      box.value = value;
      box.dispatchEvent(new Event('change'));
    };
    const tickBox = (name: string): void => (el.querySelector(`input[data-choice="${name}"]`) as HTMLInputElement).click();
    select('steps', 'page-then-panels');
    select('pageFormat', 'a4-portrait');
    select('motion', 'calm');
    select('transition', 'cut');
    select('sfxCue', 'click');
    select('musicOnEnd', 'silence');
    select('surround', 'page');
    tickBox('drift');
    tickBox('descriptions');
    tickBox('loop');
    expect(chosen).toEqual([
      { steps: 'page-then-panels' },
      { pageFormat: 'a4-portrait' },
      { motion: 'calm' },
      { transition: 'cut' },
      { sfxCue: 'click' },
      { musicOnEnd: 'silence' },
      { surround: 'page' },
      { drift: false },
      { descriptions: true },
      { loop: true },
    ]);
    expect(el.textContent).toContain('speak the panel descriptions (5 panels)');
    expect(el.querySelector('select[data-choice="pageFormat"]')?.textContent).toContain('A4 portrait');
  });

  it('offers descriptions only for a work that has them, the format only with two or more, the start list only with a choice', () => {
    render({ report: report(), formats: ['flex-landscape'] });
    expect(el.querySelector('[data-choice="descriptions"]')).toBeNull();
    expect(el.querySelector('[data-choice="pageFormat"]')).toBeNull();
    expect(el.querySelector('[data-choice="start"]')).toBeNull();

    render({
      report: report(),
      startOptions: [
        { value: '', label: 'Where the link points' },
        { value: 'page:a', label: 'Page 1', group: 'One' },
        { value: 'page:b', label: 'Page 2', group: 'Two' },
      ],
      startValue: 'page:b',
    });
    const start = el.querySelector('select[data-choice="start"]') as HTMLSelectElement;
    expect(start.querySelectorAll('optgroup').length).toBe(2);
    expect(start.value).toBe('page:b');
    let at = '';
    fixture.componentInstance.startAt.subscribe((value) => (at = value));
    start.value = 'page:a';
    start.dispatchEvent(new Event('change'));
    expect(at).toBe('page:a');
  });

  it('a transition the host gave that the screen does not offer stays shown as given', () => {
    render({ report: report(), settings: normalizeStageOptions({ transition: { type: 'zoom' } }) });
    const select = el.querySelector('select[data-choice="transition"]') as HTMLSelectElement;
    expect(select.options[select.selectedIndex].textContent).toContain('As given (zoom)');
  });

  it('volume slider, sound test and the meter', () => {
    let level = 0.5;
    render({ report: report(), soundTesting: false, level: () => level });
    const volumes: number[] = [];
    let tests = 0;
    fixture.componentInstance.volume.subscribe((v) => volumes.push(v));
    fixture.componentInstance.soundTest.subscribe(() => tests++);
    const slider = el.querySelector('input[data-choice="volume"]') as HTMLInputElement;
    slider.value = '45';
    slider.dispatchEvent(new Event('input'));
    expect(volumes).toEqual([0.45]);
    (el.querySelector('[data-stage-sound-test]') as HTMLButtonElement).click();
    expect(tests).toBe(1);
    expect(el.querySelector('.pw-stage-start-meter.is-on')).toBeNull();

    fixture.componentRef.setInput('soundTesting', true);
    fixture.detectChanges();
    expect(el.querySelector('.pw-stage-start-meter.is-on')).not.toBeNull();
    expect(el.querySelector('[data-stage-sound-test]')?.textContent).toContain('Stop test');
    level = 0.8;
  });

  it('two screens: the button, which window is which, and `S` in the keys only where they are offered', () => {
    const keys = (): string => el.querySelector('.pw-stage-start-keys')?.textContent ?? '';
    render({ report: report(), presenterAvailable: true });
    expect(el.querySelector('[data-stage-presenter]')?.textContent).toContain('Use two screens');
    expect(el.querySelector('[data-stage-presenter-hint]')?.textContent).toContain('This one becomes your presenter window, with the text to read');
    expect(keys()).toContain('Fullscreen: F · Two screens: S · Leave: Esc');

    // A note (pop-up blocked, no window of its own) replaces the hint.
    render({ report: report(), presenterAvailable: true, presenterNote: 'The browser blocked the stage window.' });
    expect(el.querySelector('[data-stage-presenter-hint]')).toBeNull();
    expect(el.querySelector('[data-stage-presenter-note]')?.textContent).toContain('blocked');

    // Not offered (the CMS preview frame, the stage window itself): no button, no hint, no `S`.
    render({ report: report() });
    expect(el.querySelector('[data-stage-presenter]')).toBeNull();
    expect(el.querySelector('[data-stage-presenter-hint]')).toBeNull();
    expect(keys()).toContain('Fullscreen: F · Leave: Esc');
    expect(keys()).not.toContain('Two screens');
  });

  it('a count of one reads in the singular', () => {
    render({ report: report({ videos: 1 }) });
    expect(el.textContent).toContain('1 video panel streams during the reading.');
    render({ report: report({ videos: 3 }) });
    expect(el.textContent).toContain('3 video panels stream during the reading.');
  });
});
