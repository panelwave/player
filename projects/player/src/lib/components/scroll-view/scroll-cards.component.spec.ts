import { TestBed } from '@angular/core/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import {
  ScrollChoiceCardComponent,
  ScrollEndCardComponent,
  ScrollLockedCardComponent,
  ScrollStopCardComponent,
} from './scroll-cards.component';

describe('scroll cards', () => {
  const text = (root: HTMLElement, sel: string): string | undefined =>
    root.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim();

  describe('pw-scroll-choice-card', () => {
    function create(options: { label: string }[], chosenIndex: number | null = null) {
      const fixture = TestBed.createComponent(ScrollChoiceCardComponent);
      fixture.componentRef.setInput('options', options);
      fixture.componentRef.setInput('chosenIndex', chosenIndex);
      fixture.detectChanges();
      const chosen: number[] = [];
      let changed = 0;
      fixture.componentInstance.choose.subscribe((i) => chosen.push(i));
      fixture.componentInstance.changeChoice.subscribe(() => changed++);
      const root = fixture.nativeElement as HTMLElement;
      const buttons = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.pw-choice-option'));
      return { fixture, root, buttons, chosen, changed: () => changed };
    }

    it('lists the options with their labels, else "Option N", under the title', () => {
      const { root, buttons } = create([{ label: 'Go left' }, { label: '' }]);
      expect(text(root, '.pw-card-title')).toBe('Choose your path');
      expect(buttons().map((b) => text(b, '.pw-choice-label'))).toEqual(['Go left', 'Option 2']);
      expect(buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
      expect(root.querySelector('.pw-choice-change')).toBeNull();
      // The group is named by the title.
      const title = root.querySelector('.pw-card-title')!;
      expect(root.querySelector('[role=group]')?.getAttribute('aria-labelledby')).toBe(title.id);
    });

    it('emits the picked option while open', () => {
      const card = create([{ label: 'A' }, { label: 'B' }]);
      card.buttons()[1].click();
      expect(card.chosen).toEqual([1]);
    });

    it('a chosen card marks its option, ignores further picks and offers Change choice', () => {
      const card = create([{ label: 'A' }, { label: 'B' }], 0);
      const [a, b] = card.buttons();
      expect(a.classList).toContain('pw-choice-option--chosen');
      expect(b.classList).toContain('pw-choice-option--dimmed');
      expect(a.getAttribute('aria-pressed')).toBe('true');
      expect(b.getAttribute('aria-disabled')).toBe('true');
      b.click();
      expect(card.chosen).toEqual([]);
      const change = card.root.querySelector<HTMLButtonElement>('.pw-choice-change')!;
      expect(change.textContent?.trim()).toBe('Change choice');
      change.click();
      expect(card.changed()).toBe(1);
    });
  });

  describe('pw-scroll-end-card', () => {
    it('says The end and emits share, like and back to top', () => {
      const fixture = TestBed.createComponent(ScrollEndCardComponent);
      fixture.componentRef.setInput('liked', true);
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      const events: string[] = [];
      const card = fixture.componentInstance;
      card.share.subscribe(() => events.push('share'));
      card.like.subscribe(() => events.push('like'));
      card.top.subscribe(() => events.push('top'));
      expect(text(root, '.pw-card-title')).toBe('The end');
      expect(root.querySelector('[data-action=like]')?.getAttribute('aria-pressed')).toBe('true');
      for (const action of ['share', 'like', 'top']) root.querySelector<HTMLButtonElement>(`[data-action=${action}]`)!.click();
      expect(events).toEqual(['share', 'like', 'top']);
    });

    it('at the end of a chapter scope: End of the chapter', () => {
      const fixture = TestBed.createComponent(ScrollEndCardComponent);
      fixture.componentRef.setInput('scopeEnd', true);
      fixture.detectChanges();
      expect(text(fixture.nativeElement, '.pw-card-title')).toBe('End of the chapter');
    });
  });

  it('pw-scroll-stop-card offers Continue in panel view', () => {
    const fixture = TestBed.createComponent(ScrollStopCardComponent);
    fixture.detectChanges();
    let continued = 0;
    fixture.componentInstance.continueInPanelView.subscribe(() => continued++);
    const root = fixture.nativeElement as HTMLElement;
    expect(text(root, '.pw-card-text')).toContain('repeats');
    root.querySelector<HTMLButtonElement>('.pw-card-button')!.click();
    expect(continued).toBe(1);
  });

  it('pw-scroll-locked-card names the lock', () => {
    const fixture = TestBed.createComponent(ScrollLockedCardComponent);
    fixture.detectChanges();
    expect(text(fixture.nativeElement, '.pw-card-title')).toBe('Locked');
  });

  it('translates through ngx-translate when the host has it', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateService()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('de', { scroll: { the_end: 'Ende', back_to_top: 'Nach oben' }, toolbar: { share: 'Teilen', like: 'Gefällt mir' } });
    translate.use('de');
    const fixture = TestBed.createComponent(ScrollEndCardComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(text(root, '.pw-card-title')).toBe('Ende');
    expect(text(root, '[data-action=top]')).toBe('Nach oben');
  });
});
