/**
 * PlayerShellComponent ↔ panel footnotes (format 1.17): the chapter's
 * footnotes numbered for the format shown, the sheet (open, switch, close
 * when its panel is left, Escape order, autoplay hold), the reader's toggle
 * (work default, saved preference, print option) and the overview's jump.
 * Template stubbed as in the widget spec.
 */
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { PlayerShellComponent } from './player-shell.component';
import { PlayerStateService } from '../../services/player-state.service';
import { BubbleVoiceService } from '../../services/bubble-voice.service';
import { ManifestService } from '../../services/manifest.service';
import { VariableStoreService } from '../../services/variable-store.service';
import { FlowEngineService } from '../../services/flow-engine.service';
import { TranslationService } from '../../services/translation.service';
import { TrackingService } from '../../services/tracking.service';
import { VideoControllerService } from '../../services/video-controller.service';
import { VideoSequencerService } from '../../services/video-sequencer.service';
import { PrintContextService } from '../../services/print-context.service';
import type { Chapter, Panel, PanelWaveManifest } from '../../types';

function work(): PanelWaveManifest {
  return {
    panelwave: { version: '1.17.0', schema: 'x' },
    meta: { id: 'w', title: { 'en-US': 'W' }, locales: ['en-US'], default_locale: 'en-US' },
    settings: { ui: {} },
    sources: [{ id: 's1', name: 'Harbour 2019', citation: { 'en-US': 'Harbour: *Lights*. 2019.' } }],
    chapters: [
      {
        id: 'ch1',
        graph: { entry: 'a', edges: [] },
        panels: {
          a: { footnotes: [{ id: 'fa', sourceId: 's1', locator: { 'en-US': 'p. 4' } }] },
          b: { footnotes: [{ id: 'fb1', text: { 'en-US': 'One.' } }, { id: 'fb2', text: { 'en-US': 'Two.' } }] },
          c: {},
        },
        pages: [
          { id: 'p1', layout: { format: 'a4-portrait', placements: [{ panelId: 'a', x: 0, y: 0, w: 1, h: 0.5 }, { panelId: 'b', x: 0, y: 0.5, w: 1, h: 0.5 }] }, readingOrder: ['a', 'b'] },
          { id: 'p2', layout: { format: 'a4-portrait', placements: [{ panelId: 'c', x: 0, y: 0, w: 1, h: 1 }] }, readingOrder: ['c'] },
          { id: 'm1', layout: { format: 'mobile-portrait', placements: [{ panelId: 'b', x: 0, y: 0, w: 1, h: 1 }] }, readingOrder: ['b'] },
        ],
      },
    ],
  } as unknown as PanelWaveManifest;
}

describe('PlayerShellComponent footnotes', () => {
  let shell: PlayerShellComponent;
  let track: jasmine.Spy;
  let updatePreference: jasmine.Spy;
  let manifest: PanelWaveManifest;
  let persisted: Record<string, unknown>;
  let currentPanelId: string;

  const priv = () =>
    shell as unknown as {
      startAutoplay(): void;
      stopAutoplay(): void;
      closableDialogOpen(): boolean;
      closeTopDialog(): void;
      initializeAudioPreferences(m: PanelWaveManifest | null): void;
      closeFootnoteSheetIfGone(): void;
      autoplayTimer?: unknown;
      autoplayHeldByFootnote: boolean;
    };

  beforeEach(() => {
    jasmine.clock().install();
    manifest = work();
    persisted = {};
    currentPanelId = 'a';
    track = jasmine.createSpy('track');
    updatePreference = jasmine.createSpy('updatePreference').and.callFake((k: string, v: unknown) => (persisted[k] = v));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: PlayerStateService,
          useValue: {
            updatePreference,
            hasPersistedPreference: (k: string) => k in persisted,
            getPreferences: () => ({ speech: true, audio: true, sfx: true, voices: false, ...persisted }),
          },
        },
        { provide: BubbleVoiceService, useValue: { setEnabled: () => undefined, stopAll: () => undefined } },
        { provide: ManifestService, useValue: { getManifest: () => manifest } },
        { provide: VariableStoreService, useValue: {} },
        { provide: FlowEngineService, useValue: {} },
        { provide: TranslationService, useValue: {} },
        { provide: TrackingService, useValue: { track, configure: () => undefined, flushSync: () => undefined } },
        { provide: VideoControllerService, useValue: { passComplete$: new Subject<string>() } },
        { provide: VideoSequencerService, useValue: { queueComplete: new Subject<void>(), reset: () => undefined, getStallTimeout: () => 10000 } },
      ],
    });
    TestBed.overrideComponent(PlayerShellComponent, { set: { template: '', imports: [] } });
    shell = TestBed.createComponent(PlayerShellComponent).componentInstance;
    shell.currentChapter = manifest.chapters[0] as Chapter;
    shell.viewMode = 'panel';
    shell.activePageFormat = 'a4-portrait';
    spyOn(shell, 'getCurrentPanelId').and.callFake(() => currentPanelId);
  });

  afterEach(() => {
    shell.autoplayEnabled = false;
    priv().stopAutoplay();
    shell.ngOnDestroy();
    jasmine.clock().uninstall();
    document.documentElement.classList.remove('pw-print');
  });

  it('numbers the chapter\'s footnotes for the page format shown', () => {
    expect(shell.chapterFootnotes!.get('b')!.map((n) => n.number)).toEqual([2, 3]);
    shell.activePageFormat = 'mobile-portrait';
    expect(shell.chapterFootnotes!.get('b')!.map((n) => n.number)).toEqual([1, 2]);
    expect(shell.chapterFootnotes!.get('a')![0].number).toBe(3);
  });

  it('opens the sheet on a mark, tracks footnoteOpen and switches to another mark', () => {
    shell.onFootnoteActivate({ panelId: 'a', footnoteId: 'fa' });
    expect(shell.footnoteSheet).toEqual({ panelId: 'a', footnoteId: 'fa' });
    expect(shell.footnoteSheetOpen).toBeTrue();
    expect(shell.footnoteSheetNotes.map((n) => n.id)).toEqual(['fa']);
    expect(track).toHaveBeenCalledWith('footnoteOpen', jasmine.objectContaining({ panelId: 'a', chapterId: 'ch1', footnoteId: 'fa', kind: 'source' }));
    shell.onFootnoteActivate({ panelId: 'a', footnoteId: 'nope' });
    expect(shell.footnoteSheet?.footnoteId).toBe('fa');
  });

  it('closes the sheet when its panel (panel view) or page (page view) is left', () => {
    shell.onFootnoteActivate({ panelId: 'a', footnoteId: 'fa' });
    currentPanelId = 'b';
    expect(shell.footnoteSheetOpen).toBeFalse();
    priv().closeFootnoteSheetIfGone();
    expect(shell.footnoteSheet).toBeNull();

    shell.viewMode = 'page';
    shell.currentPage = manifest.chapters[0].pages![0];
    shell.onFootnoteActivate({ panelId: 'a', footnoteId: 'fa' });
    currentPanelId = 'b';
    priv().closeFootnoteSheetIfGone();
    expect(shell.footnoteSheet).not.toBeNull(); // b is on the same page
    shell.currentPage = manifest.chapters[0].pages![1];
    priv().closeFootnoteSheetIfGone();
    expect(shell.footnoteSheet).toBeNull();
  });

  it('closes the overview before the sheet on Escape', () => {
    shell.onFootnoteActivate({ panelId: 'a', footnoteId: 'fa' });
    shell.notesVisible = true;
    expect(priv().closableDialogOpen()).toBeTrue();
    priv().closeTopDialog();
    expect(shell.notesVisible).toBeFalse();
    expect(shell.footnoteSheet).not.toBeNull();
    priv().closeTopDialog();
    expect(shell.footnoteSheet).toBeNull();
    expect(priv().closableDialogOpen()).toBeFalse();
  });

  it('holds autoplay while the sheet is open and continues when it closes', () => {
    shell.autoplayEnabled = true;
    shell.currentPanel = { durationMs: 1000, layers: [] } as unknown as Panel;
    const nav = spyOn(shell, 'navigateNext').and.resolveTo();
    shell.onFootnoteActivate({ panelId: 'a', footnoteId: 'fa' });
    priv().startAutoplay();
    jasmine.clock().tick(1001);
    expect(nav).not.toHaveBeenCalled();
    expect(priv().autoplayHeldByFootnote).toBeTrue();
    shell.closeFootnoteSheet();
    expect(priv().autoplayHeldByFootnote).toBeFalse();
    expect(priv().autoplayTimer).toBeDefined();
    jasmine.clock().tick(1001);
    expect(nav).toHaveBeenCalledTimes(1);
  });

  it('seeds the toggle from footnotesDefault; a saved preference wins', () => {
    (manifest.settings!.ui as Record<string, unknown>)['footnotesDefault'] = false;
    priv().initializeAudioPreferences(manifest);
    expect(shell.footnotesEnabled).toBeFalse();
    persisted['footnotes'] = true;
    priv().initializeAudioPreferences(manifest);
    expect(shell.footnotesEnabled).toBeTrue();
  });

  it('switching the marks off saves the preference and closes the sheet', () => {
    shell.onFootnoteActivate({ panelId: 'a', footnoteId: 'fa' });
    shell.setFootnotesEnabled(false);
    expect(updatePreference).toHaveBeenCalledWith('footnotes', false);
    expect(shell.footnoteSheet).toBeNull();
    expect(shell.footnoteMarksShown).toBeFalse();
    expect(track).toHaveBeenCalledWith('footnotes_toggle', { enabled: false });
  });

  it('offers the toggle only for works with footnotes and without showFootnotesToggle: false', () => {
    expect(shell.hasFootnotes).toBeTrue();
    expect(shell.footnotesToggleOffered).toBeTrue();
    manifest = { ...work(), ui: { controls: { showFootnotesToggle: false } } } as unknown as PanelWaveManifest;
    expect(shell.footnotesToggleOffered).toBeFalse();
  });

  it('shows the marks in a print render only when the print options ask for them', () => {
    const print = TestBed.inject(PrintContextService);
    document.documentElement.classList.add('pw-print');
    print.configure({});
    expect(shell.footnoteMarksShown).toBeFalse();
    print.configure({ footnotes: 'show' });
    expect(shell.footnoteMarksShown).toBeTrue();
    shell.footnotesEnabled = false;
    expect(shell.footnoteMarksShown).toBeTrue();
    print.configure(undefined);
  });

  it('opens a note from the overview: goes to its panel, then opens the sheet', async () => {
    shell.notesVisible = true;
    const go = spyOn(shell, 'navigateToPanel').and.callFake(async () => {
      currentPanelId = 'b';
    });
    await shell.onNotesOpenNote({ chapterId: 'ch1', panelId: 'b', footnoteId: 'fb2' });
    expect(go).toHaveBeenCalledWith('ch1', 'b');
    expect(shell.notesVisible).toBeFalse();
    expect(shell.footnoteSheet).toEqual({ panelId: 'b', footnoteId: 'fb2' });

    go.calls.reset();
    await shell.onNotesOpenNote({ chapterId: 'ch1', panelId: 'b', footnoteId: 'fb1' });
    expect(go).not.toHaveBeenCalled();
    expect(shell.footnoteSheet?.footnoteId).toBe('fb1');
  });
});
