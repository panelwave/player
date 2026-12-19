/**
 * `pw-stage-presenter`, the console of a two-window reading: the text to read
 * from the manifest, the next picture, the clock, and every key and button
 * as a command for the stage window.
 */
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideTranslateService } from '@ngx-translate/core';
import { StagePresenterComponent } from './stage-presenter.component';
import { ManifestService } from '../../services/manifest.service';
import type { StageCommand, StageLinkState, StageLinkStatus } from '../../utils/stage-link';
import type { StageStep } from '../../utils/stage-steps';
import type { Chapter, PanelWaveManifest } from '../../types';

const manifest = (): PanelWaveManifest =>
  ({
    panelwave: { version: '1.18.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json' },
    meta: {
      id: 'work-1',
      title: { 'en-US': 'Night Shift' },
      locales: ['en-US'],
      default_locale: 'en-US',
      characters: [{ id: 'anna', name: { 'en-US': 'Anna' } }, { id: 'kurt', name: { 'en-US': 'Kurt' } }],
    },
    chapters: [
      {
        id: 'c1',
        title: { 'en-US': 'One' },
        panels: {
          p1: {
            accessibility: { alt: { 'en-US': 'A station at night.' } },
            layers: [{ id: 'a1', kind: 'image', src: 'https://cdn.test/p1.png' }],
            speechBubbles: [
              { id: 'b1', text: { 'en-US': 'Berlin, 1929.' }, balloonConfig: { balloonType: 'narrator' } },
              { id: 'b2', characterId: 'anna', text: { 'en-US': "You're late." } },
            ],
          },
          p2: {
            layers: [
              { id: 'a2', kind: 'image', src: 'https://cdn.test/p2.png' },
              { id: 's2', kind: 'sfx', text: 'KRACH' },
            ],
            speechBubbles: [
              { id: 'b3', characterId: 'kurt', text: { 'en-US': 'They followed me.' }, balloonConfig: { balloonType: 'whisper' } },
            ],
          },
          p3: { layers: [{ id: 'a3', kind: 'image', src: 'https://cdn.test/p3.png' }] },
        },
        pages: [
          {
            id: 'pg-1',
            layout: { format: 'a4-portrait', placements: [{ panelId: 'p1', x: 0, y: 0, w: 1, h: 0.5 }, { panelId: 'p2', x: 0, y: 0.5, w: 1, h: 0.5 }] },
            readingOrder: ['p1', 'p2'],
          },
          { id: 'pg-2', layout: { format: 'a4-portrait', placements: [{ panelId: 'p3', x: 0.1, y: 0.1, w: 0.8, h: 0.8 }] }, readingOrder: ['p3'] },
        ],
        graph: { entry: 'p1', edges: [{ from: 'p1', to: 'p2' }, { from: 'p2', to: 'p3' }] },
      },
    ],
  }) as unknown as PanelWaveManifest;

const panelSteps: StageStep[] = [
  { kind: 'panel', chapterId: 'c1', panelId: 'p1', pageId: 'pg-1' },
  { kind: 'panel', chapterId: 'c1', panelId: 'p2', pageId: 'pg-1' },
  { kind: 'panel', chapterId: 'c1', panelId: 'p3', pageId: 'pg-2' },
];

const state = (patch: Partial<StageLinkState> = {}): StageLinkState => ({
  phase: 'reading',
  steps: panelSteps,
  mode: 'panels',
  index: 0,
  position: panelSteps[0],
  live: {
    balloons: false,
    sfxLettering: true,
    descriptions: false,
    musicMuted: false,
    allMuted: false,
    musicVolume: 0.5,
    sfxVolume: 1,
    curtain: false,
    cover: false,
    waiting: false,
    autoplay: false,
  },
  audio: 'armed',
  progress: { state: 'ready', done: 4, total: 4, failed: 0, rolling: false },
  choices: [],
  blocked: false,
  fullscreen: true,
  startedAt: Date.now(),
  ...patch,
});

describe('StagePresenterComponent (pw-stage-presenter)', () => {
  let fixture: ComponentFixture<StagePresenterComponent>;
  let presenter: StagePresenterComponent;
  let host: HTMLElement;
  let commands: StageCommand[];

  const show = (s: StageLinkState | null, status: StageLinkStatus = 'connected', extra: Record<string, unknown> = {}): void => {
    fixture.componentRef.setInput('state', s);
    fixture.componentRef.setInput('status', status);
    for (const [key, value] of Object.entries(extra)) fixture.componentRef.setInput(key, value);
    presenter.now = Date.now(); // the clock ticks once a second; tests read it now
    fixture.detectChanges();
  };
  const text = (selector: string): string => host.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  /** A script line as read: speaker, then the line (two grid columns). */
  const lineTexts = (selector: string): string[] =>
    [...host.querySelectorAll(`${selector} li`)].map((li) =>
      [...li.children].map((cell) => cell.textContent!.replace(/\s+/g, ' ').trim()).join(' ')
    );
  const key = (k: string, init: KeyboardEventInit = {}): void => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true, ...init }));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StagePresenterComponent],
      providers: [provideHttpClient(), provideTranslateService()],
    }).compileComponents();
    TestBed.inject(ManifestService)
      .loadManifestFromObject(manifest())
      .subscribe({ error: (error: unknown) => fail(error) });
    fixture = TestBed.createComponent(StagePresenterComponent);
    presenter = fixture.componentInstance;
    host = fixture.nativeElement as HTMLElement;
    commands = [];
    presenter.command.subscribe((command) => commands.push(command));
    fixture.componentRef.setInput('workTitle', 'Night Shift');
  });

  afterEach(() => fixture.destroy());

  it('shows where the reading stands, the text to read in speaking order, and what comes next', () => {
    show(state());
    expect(text('[data-presenter-counter]')).toBe('1 / 3');
    expect(text('[data-presenter-location]')).toBe('Page 1 · Panel 1');
    expect(lineTexts('[data-presenter-lines]')).toEqual(['Caption Berlin, 1929.', "Anna You're late."]);
    expect(lineTexts('[data-presenter-next-lines]')).toEqual(['Kurt (whispers) They followed me.']);
    expect(host.querySelector<HTMLImageElement>('[data-presenter-still="panel"] img')?.src).toContain('p2.png');
    expect(text('.pw-presenter-then')).toBe('then: sound effect “KRACH”');
    expect(host.querySelector('[data-presenter-description]')).toBeNull(); // inclusive reading is off
  });

  it('names the chapter when there are several: its title, else its number among the numbered chapters, else nothing', () => {
    const work = manifest();
    const [one] = work.chapters;
    const locationWith = (chapter: Partial<Chapter>): string => {
      const chapters = [{ ...one, id: 'pro', title: { 'en-US': 'Prologue' }, numbered: false }, { ...one, ...chapter }];
      TestBed.inject(ManifestService).loadManifestFromObject({ ...work, chapters }).subscribe();
      show(state());
      return text('[data-presenter-location]');
    };
    expect(locationWith({})).toBe('One · Page 1 · Panel 1');
    expect(locationWith({ title: undefined })).toBe('Chapter 1 · Page 1 · Panel 1');
    expect(locationWith({ title: undefined, numbered: false })).toBe('Page 1 · Panel 1');
  });

  it('a page step comes as the page drawn from its panels; after the last step the end card follows', () => {
    const pages: StageStep[] = [
      { kind: 'page', chapterId: 'c1', panelId: 'p1', pageId: 'pg-1' },
      { kind: 'page', chapterId: 'c1', panelId: 'p3', pageId: 'pg-2' },
    ];
    show(state({ steps: pages, mode: 'pages', index: 0, position: pages[0] }));
    expect(text('[data-presenter-counter]')).toBe('1 / 2');
    expect(host.querySelectorAll('[data-presenter-lines] li').length).toBe(4); // the whole page: p1 and p2, its sound effect too
    const tiles = host.querySelectorAll<HTMLElement>('[data-presenter-still="page"] .pw-presenter-tile');
    expect(tiles.length).toBe(1);
    expect(tiles[0].style.left).toBe('10%');
    show(state({ steps: pages, mode: 'pages', index: 1, position: pages[1] }));
    expect(host.querySelector('[data-presenter-still]')).toBeNull();
    expect(text('.pw-presenter-next')).toContain('The end card follows.');
  });

  it('the panel description stands above the text with inclusive reading on', () => {
    const s = state();
    show({ ...s, live: { ...s.live, descriptions: true } });
    expect(text('[data-presenter-description]')).toContain('A station at night.');
  });

  it('before Start: the preload, then Start — once the stage window is there and does not refuse', () => {
    const waiting = state({ phase: 'waiting', startedAt: null, progress: { state: 'loading', done: 1, total: 4, failed: 0, rolling: false } });
    show(waiting, 'waiting');
    const start = (): HTMLButtonElement => host.querySelector('[data-presenter-start]') as HTMLButtonElement;
    expect(start().disabled).toBeTrue();
    expect(text('[data-note="waiting"]')).toContain('Waiting for the stage window');

    show(waiting, 'connected');
    expect(text('[data-presenter-ready]')).toBe('Loading 1 / 4');
    expect(start().disabled).toBeFalse();
    start().click();
    expect(commands).toEqual([{ cmd: 'start' }]);
    key('ArrowRight'); // the clicker starts too
    expect(commands).toEqual([{ cmd: 'start' }, { cmd: 'start' }]);

    show({ ...waiting, blocked: true });
    expect(start().disabled).toBeTrue();
    expect(text('[data-note="blocked"]')).toContain('the stage window says why');
  });

  it('says what the stage window needs: a click to arm sound, a drag to the projector, a second screen', () => {
    show(state({ phase: 'waiting', audio: 'blocked', fullscreen: false }), 'connected', { placement: 'manual' });
    expect(text('[data-note="arm"]')).toContain('Click once in the stage window');
    expect(text('[data-note="drag"]')).toContain('Drag the stage window');
    show(state({ phase: 'waiting', audio: 'armed', fullscreen: true }), 'connected', { placement: 'one-screen' });
    expect(host.querySelector('[data-note="arm"]')).toBeNull();
    expect(text('[data-note="one-screen"]')).toContain('extend the desktop');
  });

  it('a lost stage window, or one the browser blocked, can be opened again', () => {
    let reopened = 0;
    presenter.reopen.subscribe(() => reopened++);
    show(state(), 'lost');
    expect(text('[data-note="lost"]')).toContain('does not answer');
    (host.querySelector('[data-presenter-reopen]') as HTMLButtonElement).click();
    show(null, 'off', { popupBlocked: true });
    expect(text('[data-note="popup"]')).toContain('blocked the stage window');
    (host.querySelector('[data-presenter-reopen]') as HTMLButtonElement).click();
    expect(reopened).toBe(2);
    expect((host.querySelector('[data-presenter-cmd="next"]') as HTMLButtonElement).disabled).toBeTrue();
  });

  it('turns the stage key map into commands', () => {
    show(state());
    key('ArrowRight');
    key('PageUp');
    key('b');
    key('M', { shiftKey: true });
    key('+');
    key('v');
    key('F');
    key('Home');
    key('4');
    key('Enter');
    expect(commands).toEqual([
      { cmd: 'next' },
      { cmd: 'previous' },
      { cmd: 'toggle', key: 'curtain' },
      { cmd: 'toggle', key: 'allMuted' },
      { cmd: 'volume', music: 0.6 },
      { cmd: 'stepMode' },
      { cmd: 'fullscreen' },
      { cmd: 'home' },
      { cmd: 'page', n: 4 },
    ]);
  });

  it('an open chooser: its options as buttons and digits', () => {
    show(state({ choices: ['Run', ''] }));
    const buttons = host.querySelectorAll<HTMLButtonElement>('[data-presenter-choices] button');
    expect([...buttons].map((b) => b.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['1 Run', '2 Option 2']);
    buttons[1].click();
    key('1');
    expect(commands).toEqual([{ cmd: 'choose', n: 2 }, { cmd: 'choose', n: 1 }]);
  });

  it('buttons and sliders send commands; a pressed toggle shows it', () => {
    const s = state();
    show({ ...s, live: { ...s.live, curtain: true } });
    const curtain = host.querySelector('[data-presenter-toggle="curtain"]') as HTMLButtonElement;
    expect(curtain.getAttribute('aria-pressed')).toBe('true');
    curtain.click();
    const music = host.querySelector('[data-presenter-volume="music"]') as HTMLInputElement;
    music.value = '40';
    music.dispatchEvent(new Event('input'));
    expect(commands).toEqual([{ cmd: 'toggle', key: 'curtain' }, { cmd: 'volume', music: 0.4 }]);
  });

  it('the jump list jumps to a step; the keys sheet opens with ?; Escape closes; Ctrl + makes the text larger', () => {
    show(state());
    key('j');
    const jumps = host.querySelectorAll<HTMLButtonElement>('[data-presenter-jumps] button:not(.pw-presenter-link)');
    expect([...jumps].map((b) => b.textContent!.replace(/\s+/g, ' ').trim())).toEqual([
      '1 Page 1 · Panel 1',
      '2 Page 1 · Panel 2',
      '3 Page 2 · Panel 1',
    ]);
    expect(jumps[0].getAttribute('aria-current')).toBe('step');
    jumps[2].click();
    fixture.detectChanges();
    expect(commands).toEqual([{ cmd: 'step', index: 2 }]);
    expect(host.querySelector('[data-presenter-jumps]')).toBeNull();

    key('?');
    expect(host.querySelector('[data-presenter-keys]')).not.toBeNull();
    key('Escape');
    expect(host.querySelector('[data-presenter-keys]')).toBeNull();

    key('+', { ctrlKey: true });
    key('+', { ctrlKey: true });
    expect(presenter.fontScale).toBe(1.3);
    expect(commands.length).toBe(1); // Ctrl + is the console's own
  });

  it('the sound credits open from the controls (concept §13) and close with Escape', () => {
    show(state());
    expect(host.querySelector('[data-presenter-credits]')).toBeNull(); // a work without credits: no button
    fixture.componentRef.setInput('credits', ['Rain · Jane Doe · CC BY 4.0 · sounds.example.org']);
    show(state());
    (host.querySelector('[data-presenter-credits]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(text('[data-presenter-credits-list] li')).toBe('Rain · Jane Doe · CC BY 4.0 · sounds.example.org');
    key('Escape');
    expect(host.querySelector('[data-presenter-credits-list]')).toBeNull();
    expect(commands).toEqual([]);
  });

  it('the clock: time since Start; amber in the last two minutes before the target, red after it', () => {
    show(state({ startedAt: Date.now() - (18 * 60 + 30) * 1000 }));
    expect(text('[data-presenter-elapsed]')).toBe('00:18:30');
    const target = host.querySelector('[data-presenter-target]') as HTMLInputElement;
    target.value = '20';
    target.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    const elapsed = host.querySelector('[data-presenter-elapsed]') as HTMLElement;
    expect(elapsed.classList).toContain('is-late');
    expect(elapsed.classList).not.toContain('is-over');
    show(state({ startedAt: Date.now() - 21 * 60_000 }));
    expect(elapsed.classList).toContain('is-over');
  });
});
