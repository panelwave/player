import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';

import { VIEW_PROMPT_SWIPE_DISMISS, ViewPromptComponent, type ViewPromptChoice } from './view-prompt.component';

describe('ViewPromptComponent (first-visit sheet, format 1.20)', () => {
  let fixture: ComponentFixture<ViewPromptComponent>;
  let root: HTMLElement;
  let picks: ViewPromptChoice[];
  let dismissals: number;

  const sheet = (): HTMLElement => root.querySelector('.pw-vp-sheet') as HTMLElement;
  const cards = (): HTMLButtonElement[] => Array.from(root.querySelectorAll<HTMLButtonElement>('.pw-vp-card'));
  const settle = async (): Promise<void> => {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };
  const pointer = (type: string, y: number, target: Element = sheet()): void => {
    target.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: 'touch', clientY: y, bubbles: true }));
    fixture.detectChanges();
  };
  const key = (k: string, shiftKey = false): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true });
    (document.activeElement ?? root).dispatchEvent(event);
    return event;
  };

  const create = async (translate?: Partial<TranslateService>): Promise<void> => {
    TestBed.configureTestingModule({
      imports: [ViewPromptComponent],
      providers: translate ? [{ provide: TranslateService, useValue: translate }] : [],
    });
    fixture = TestBed.createComponent(ViewPromptComponent);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    picks = [];
    dismissals = 0;
    fixture.componentInstance.pick.subscribe((view) => picks.push(view));
    fixture.componentInstance.dismiss.subscribe(() => dismissals++);
    fixture.detectChanges();
    await settle();
  };

  afterEach(() => {
    root?.remove();
  });

  it('is a modal dialog titled by its question, with two cards and the hint (English fallback)', async () => {
    await create();
    expect(sheet().getAttribute('role')).toBe('dialog');
    expect(sheet().getAttribute('aria-modal')).toBe('true');
    const title = root.querySelector('.pw-vp-title') as HTMLElement;
    expect(sheet().getAttribute('aria-labelledby')).toBe(title.id);
    expect(title.textContent?.trim()).toBe('How do you want to read?');
    expect(cards().map((card) => card.textContent?.trim())).toEqual(['Page by page', 'Vertical scroll']);
    expect(cards().every((card) => card.type === 'button')).toBeTrue();
    expect(root.querySelector('.pw-vp-hint')?.textContent?.trim()).toBe('You can switch any time in the menu.');
    expect(root.querySelectorAll('svg[aria-hidden="true"]').length).toBe(2);
  });

  it('shows the translated texts', async () => {
    const german: Record<string, string> = {
      'view_prompt.title': 'Wie möchtest du lesen?',
      'view_prompt.page': 'Seite für Seite',
      'view_prompt.scroll': 'Vertikal scrollen',
      'view_prompt.hint': 'Du kannst jederzeit im Menü wechseln.',
    };
    await create({ instant: ((k: string) => german[k] ?? k) as TranslateService['instant'] });
    expect(root.querySelector('.pw-vp-title')?.textContent?.trim()).toBe('Wie möchtest du lesen?');
    expect(cards().map((card) => card.textContent?.trim())).toEqual(['Seite für Seite', 'Vertikal scrollen']);
  });

  it('focuses the first card and keeps Tab inside the sheet', async () => {
    await create();
    const [page, scroll] = cards();
    expect(document.activeElement).toBe(page);
    expect(key('Tab').defaultPrevented).toBeTrue();
    expect(document.activeElement).toBe(scroll);
    key('Tab');
    expect(document.activeElement).toBe(page);
    key('Tab', true);
    expect(document.activeElement).toBe(scroll);
  });

  it('brings focus that leaves the sheet back to the first card', async () => {
    await create();
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    expect(document.activeElement).toBe(cards()[0]);
    outside.remove();
  });

  it('a card picks its view', async () => {
    await create();
    cards()[1].click();
    cards()[0].click();
    expect(picks).toEqual(['scroll', 'page']);
    expect(dismissals).toBe(0);
  });

  it('Escape and a tap outside dismiss it', async () => {
    await create();
    expect(key('Escape').defaultPrevented).toBeTrue();
    (root.querySelector('.pw-vp-backdrop') as HTMLElement).click();
    expect(dismissals).toBe(2);
    expect(picks).toEqual([]);
  });

  it('a swipe down dismisses it; a short drag snaps back and is no pick', async () => {
    await create();
    const card = cards()[1];
    pointer('pointerdown', 500, card);
    pointer('pointermove', 530, card);
    expect(sheet().style.transform).toBe('translateY(30px)');
    pointer('pointerup', 530, card);
    expect(sheet().style.transform).toBe('');
    card.click();
    expect(picks).toEqual([]);
    expect(dismissals).toBe(0);

    pointer('pointerdown', 500);
    pointer('pointermove', 500 + VIEW_PROMPT_SWIPE_DISMISS + 10);
    pointer('pointerup', 500 + VIEW_PROMPT_SWIPE_DISMISS + 10);
    expect(dismissals).toBe(1);
  });

  it('a tap with a little movement is still a pick', async () => {
    await create();
    const card = cards()[0];
    pointer('pointerdown', 500, card);
    pointer('pointermove', 503, card);
    pointer('pointerup', 503, card);
    card.click();
    expect(picks).toEqual(['page']);
  });

  it('a drag upwards does not move the sheet', async () => {
    await create();
    pointer('pointerdown', 500);
    pointer('pointermove', 400);
    expect(sheet().style.transform).toBe('');
    pointer('pointerup', 400);
    expect(dismissals).toBe(0);
  });
});
