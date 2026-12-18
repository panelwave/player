/**
 * Unit tests for NotesOverlayComponent (format 1.17): the reader's
 * "Notes & sources" overview.
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NotesOverlayComponent } from './notes-overlay.component';
import type { NotesOverview } from '../../../services/footnote.service';
import { resolveFootnotes } from '../../../utils/footnote-marks';

const OVERVIEW: NotesOverview = {
  chapters: [
    {
      chapterId: 'ch1',
      number: 1,
      title: 'The Keeper',
      panels: [
        { panelId: 'p1', notes: resolveFootnotes({ footnotes: [{ id: 'a', text: { 'en-US': 'First.' } }, { id: 'b', kind: 'source', text: { 'en-US': 'Second.' } }] }, 1, [], 'en-US') },
        { panelId: 'p3', notes: resolveFootnotes({ footnotes: [{ id: 'c', text: { 'en-US': 'Third.' } }] }, 3, [], 'en-US') },
      ],
    },
    {
      chapterId: 'ch2',
      number: 2,
      title: '',
      panels: [{ panelId: 'p9', notes: resolveFootnotes({ footnotes: [{ id: 'd', text: { 'en-US': 'Fourth.' } }] }, 1, [], 'en-US') }],
    },
  ],
  sources: [
    { id: 's1', name: 'Harbour 2019', citation: 'M. Harbour: *Lights*. 2019.', url: 'https://example.org/lights' },
    { id: 's2', name: '', citation: 'Gazette, 1903.', url: null },
  ],
};

describe('NotesOverlayComponent', () => {
  let fixture: ComponentFixture<NotesOverlayComponent>;
  let component: NotesOverlayComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [NotesOverlayComponent] }).compileComponents();
    fixture = TestBed.createComponent(NotesOverlayComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('visible', true);
    fixture.componentRef.setInput('overview', OVERVIEW);
    fixture.componentRef.setInput('currentChapterId', 'ch2');
    fixture.detectChanges();
  });

  const el = (): HTMLElement => fixture.nativeElement;

  it('lists the notes by chapter in number order, the chapter being read marked', () => {
    const headings = Array.from(el().querySelectorAll('.pw-notes-chapter'));
    expect(headings.map((h) => h.textContent?.trim())).toEqual(['Chapter 1 · The Keeper', 'Chapter 2']);
    expect(headings[1].classList).toContain('is-current');
    const numbers = Array.from(el().querySelectorAll('.pw-fn-item .n')).map((n) => n.textContent?.trim());
    expect(numbers).toEqual(['1', '2', '3', '1']);
  });

  it('a chapter that is not numbered is headed by its title alone', () => {
    fixture.componentRef.setInput('overview', { ...OVERVIEW, chapters: [{ ...OVERVIEW.chapters[0], number: null }, OVERVIEW.chapters[1]] });
    fixture.detectChanges();
    const headings = Array.from(el().querySelectorAll('.pw-notes-chapter'));
    expect(headings.map((h) => h.textContent?.trim())).toEqual(['The Keeper', 'Chapter 2']);
  });

  it('lists the source list with links', () => {
    const sources = Array.from(el().querySelectorAll('.pw-notes-source'));
    expect(sources.length).toBe(2);
    expect(sources[0].querySelector('em')?.textContent).toBe('Lights');
    expect((sources[0].querySelector('a') as HTMLAnchorElement).href).toBe('https://example.org/lights');
    expect(sources[1].querySelector('a')).toBeNull();
  });

  it('opens a note: its chapter, panel and footnote', () => {
    const opened: unknown[] = [];
    component.openNote.subscribe((e) => opened.push(e));
    (el().querySelectorAll('.pw-fn-item button.o')[2] as HTMLButtonElement).click();
    expect(opened).toEqual([{ chapterId: 'ch1', panelId: 'p3', footnoteId: 'c' }]);
  });

  it('offers the marks switch and reports its state', () => {
    const changes: boolean[] = [];
    component.marksEnabledChange.subscribe((v) => changes.push(v));
    const box = el().querySelector('.pw-notes-toggle input') as HTMLInputElement;
    expect(box.checked).toBeTrue();
    box.click();
    expect(changes).toEqual([false]);
    fixture.componentRef.setInput('showToggle', false);
    fixture.detectChanges();
    expect(el().querySelector('.pw-notes-toggle')).toBeNull();
  });

  it('says so when the work has nothing to list, and closes on Escape and backdrop', () => {
    fixture.componentRef.setInput('overview', { chapters: [], sources: [] });
    fixture.detectChanges();
    expect(el().querySelector('.e')).not.toBeNull();
    const closed = jasmine.createSpy('close');
    component.close.subscribe(closed);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    (el().querySelector('.pw-notes-overlay') as HTMLElement).click();
    expect(closed).toHaveBeenCalledTimes(2);
  });
});
