/**
 * Unit tests for FootnoteSheetComponent (format 1.17).
 */
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FootnoteSheetComponent, footnoteLinkLabel, footnoteSheetItems } from './footnote-sheet.component';
import { resolveFootnotes, type ResolvedFootnote } from '../../../utils/footnote-marks';

const SOURCES = [{ id: 's1', name: 'Harbour 2019', citation: { 'en-US': 'M. Harbour: *Lights*. Example Press, 2019.' }, url: 'https://example.org/lights' }];
const PANEL = {
  footnotes: [
    { id: 'a', text: { 'en-US': 'A **bold** note with [a link](https://example.org/x).' } },
    { id: 'b', sourceId: 's1', locator: { 'en-US': 'p. 45' }, text: { 'en-US': 'Winter figure.' } },
    { id: 'c', kind: 'source', text: { 'en-US': '<script>alert(1)</script> Interview.' }, url: 'javascript:alert(1)' },
  ],
};

function notes(): ResolvedFootnote[] {
  return resolveFootnotes(PANEL, 3, SOURCES, 'en-US');
}

describe('FootnoteSheetComponent', () => {
  let fixture: ComponentFixture<FootnoteSheetComponent>;
  let component: FootnoteSheetComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [FootnoteSheetComponent] }).compileComponents();
    fixture = TestBed.createComponent(FootnoteSheetComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('notes', notes());
    fixture.componentRef.setInput('activeId', 'b');
    fixture.detectChanges();
  });

  const items = (): HTMLElement[] => Array.from(fixture.nativeElement.querySelectorAll('.pw-fn-item'));

  it('lists every footnote of the panel with number and kind, the active one marked', () => {
    const list = items();
    expect(list.map((li) => li.querySelector('.n')?.textContent?.trim())).toEqual(['3', '4', '5']);
    expect(list[0].querySelector('.k')?.textContent).toContain('Note');
    expect(list[1].querySelector('.k')?.textContent).toContain('Source');
    expect(list[1].classList).toContain('is-active');
    expect(list[1].getAttribute('aria-current')).toBe('true');
  });

  it('renders the safe Markdown subset and the citation with its place', () => {
    const [note, listed, free] = items();
    expect(note.querySelector('.t strong')?.textContent).toBe('bold');
    const link = note.querySelector('.t a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('https://example.org/x');
    expect(listed.querySelector('.c')?.textContent).toBe('M. Harbour: Lights. Example Press, 2019, p. 45.');
    expect(listed.querySelector('.c em')?.textContent).toBe('Lights');
    expect(free.querySelector('script')).toBeNull();
    expect(free.querySelector('.t')?.textContent).toContain('<script>');
  });

  it('shows a safe link row (the footnote\'s, else the source\'s) and none for unsafe links', () => {
    const [note, listed, free] = items();
    expect(note.querySelector('a.l')).toBeNull();
    const row = listed.querySelector('a.l') as HTMLAnchorElement;
    expect(row.getAttribute('href')).toBe('https://example.org/lights');
    expect(row.target).toBe('_blank');
    expect(row.rel).toBe('noopener noreferrer nofollow');
    expect(row.textContent?.trim()).toBe('example.org/lights');
    expect(free.querySelector('a.l')).toBeNull();
  });

  it('closes on Escape and on a press outside, but not on a footnote mark', () => {
    const closed = jasmine.createSpy('close');
    component.close.subscribe(closed);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(closed).toHaveBeenCalledTimes(1);

    const mark = document.createElement('button');
    mark.className = 'pw-fn-mark';
    document.body.appendChild(mark);
    mark.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(closed).toHaveBeenCalledTimes(1);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(closed).toHaveBeenCalledTimes(2);
    mark.remove();

    (fixture.nativeElement.querySelector('.pw-fn-item') as HTMLElement).dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(closed).toHaveBeenCalledTimes(2);
  });

  it('focuses the active footnote and returns focus where it was on close', async () => {
    const opener = document.createElement('button');
    document.body.appendChild(opener);
    opener.focus();
    const f2 = TestBed.createComponent(FootnoteSheetComponent);
    f2.componentRef.setInput('notes', notes());
    f2.componentRef.setInput('activeId', 'c');
    document.body.appendChild(f2.nativeElement);
    f2.detectChanges();
    await Promise.resolve();
    expect(document.activeElement?.getAttribute('data-footnote-id')).toBe('c');
    f2.destroy();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('builds short link labels', () => {
    expect(footnoteLinkLabel('https://example.org/a/b/')).toBe('example.org/a/b');
    expect(footnoteLinkLabel('https://example.org/' + 'x'.repeat(80)).length).toBe(60);
    expect(footnoteSheetItems([]).length).toBe(0);
  });
});
