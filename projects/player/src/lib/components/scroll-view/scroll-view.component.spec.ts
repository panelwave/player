import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { By } from '@angular/platform-browser';
import { SCROLL_BUSY_MS, ScrollCardDirective, ScrollViewComponent } from './scroll-view.component';
import { PanelBodyComponent } from '../panel-body/panel-body.component';
import { ManifestService } from '../../services/manifest.service';
import { PreloadService } from '../../services/preload.service';
import { FlowEngineService } from '../../services/flow-engine.service';
import { VariableStoreService } from '../../services/variable-store.service';
import { ScrollViewController } from '../../services/scroll-view.controller';
import { contrastRatio } from '../../services/theme.service';
import type { Chapter, Edge, Panel, PanelWaveManifest } from '../../types';
import type { ScrollPathSource } from '../../utils/scroll-path';
import { SCROLL_MAX_MOUNTED_PANELS } from '../../utils/scroll-layout';

const W = 400;
const VH = 800;

const linear = (id: string, prefix: string, count: number): Chapter => {
  const ids = Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
  const panels = Object.fromEntries(
    ids.map((p) => [p, { id: p, layers: [{ id: 'bg', kind: 'image', assetId: 'sq', z: 0 }] } as unknown as Panel])
  );
  const edges = ids.slice(1).map((to, i) => ({ from: ids[i], to }) as Edge);
  return { id, title: { 'en-US': `Chapter ${id}` }, panels, graph: { entry: ids[0], edges } } as unknown as Chapter;
};

const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/** A host that draws the strip's cards through `pwScrollCard`, as the shell does. */
@Component({
  imports: [ScrollViewComponent, ScrollCardDirective],
  template: `
    <pw-scroll-view [controller]="controller" style="display: block; width: 400px; height: 800px">
      <ng-template pwScrollCard let-item let-index="index">
        <p class="probe">{{ item.kind }}&#64;{{ index }}</p>
      </ng-template>
    </pw-scroll-view>
  `,
})
class CardHostComponent {
  controller!: ScrollViewController;
}

describe('ScrollViewComponent', () => {
  let fixture: ComponentFixture<ScrollViewComponent>;
  let component: ScrollViewComponent;
  let controller: ScrollViewController;
  let manifest: ManifestService;

  const host = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const scroller = (): HTMLElement => host().querySelector('.pw-scroll-scroller') as HTMLElement;
  const items = (): HTMLElement[] => Array.from(host().querySelectorAll<HTMLElement>('.pw-scroll-item'));
  const panelItems = (): HTMLElement[] => items().filter((el) => el.dataset['kind'] === 'panel');

  function setup(
    chapters: Chapter[],
    start: [string, string],
    preload: object | null = null,
    over: Partial<ScrollPathSource> = {}
  ): void {
    createController(chapters, start, over);
    fixture = TestBed.createComponent(ScrollViewComponent);
    component = fixture.componentInstance;
    host().style.width = `${W}px`;
    host().style.height = `${VH}px`;
    fixture.componentRef.setInput('controller', controller);
    fixture.componentRef.setInput('preload', preload);
    fixture.detectChanges();
  }

  function createController(chapters: Chapter[], start: [string, string], over: Partial<ScrollPathSource> = {}): void {
    manifest = TestBed.inject(ManifestService);
    manifest.loadManifestFromObject({
      panelwave: { version: '1.20.0' },
      meta: { id: 'w', title: { 'en-US': 'W' }, locales: ['en-US'], default_locale: 'en-US' },
      assets: { catalog: [{ id: 'sq', category: 'image', variants: [{ src: 'sq-640.jpg', w: 640, h: 640 }, { src: 'sq-1280.jpg', w: 1280, h: 1280 }] }] },
      chapters,
    } as unknown as PanelWaveManifest).subscribe();
    const flow = TestBed.inject(FlowEngineService);
    const live = TestBed.inject(VariableStoreService);
    live.resetAll();
    const owner = new Map<string, string>();
    for (const c of chapters) for (const id of Object.keys(c.panels ?? {})) owner.set(id, c.id);
    const source: ScrollPathSource = {
      chapters,
      inScope: () => true,
      chapterOf: (id) => owner.get(id),
      next: (c, id, ctx) => flow.getNextInChapter(c, id, ctx),
      isDecision: () => false,
      isLocked: () => false,
      needsAgeGate: () => false,
      ...over,
    };
    controller = new ScrollViewController(source, () => live.clone(), {
      homeFormat: 'mobile-portrait',
      preset: null,
      getAsset: (id) => manifest.getAsset(id, 'en-US'),
    });
    controller.start(start[0], start[1]);
  }

  async function scrollTo(top: number): Promise<void> {
    scroller().scrollTop = top;
    scroller().dispatchEvent(new Event('scroll'));
    await frame();
    fixture.detectChanges();
  }

  let style: HTMLStyleElement;
  beforeAll(() => {
    // Exact widths in the spec: no classic scrollbar.
    style = document.createElement('style');
    style.textContent = '.pw-scroll-scroller { scrollbar-width: none; }';
    document.head.appendChild(style);
  });
  afterAll(() => style.remove());

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScrollViewComponent],
      providers: [provideHttpClient()],
    }).compileComponents();
  });

  afterEach(() => fixture?.destroy());

  it('lays out a centred strip of the total height and mounts only the items near the viewport', () => {
    setup([linear('c1', 'p', 200)], ['c1', 'p1']);
    const strip = host().querySelector('.pw-scroll-strip') as HTMLElement;
    expect(strip.style.width).toBe(`${W}px`);
    expect(parseFloat(strip.style.height)).toBe(controller.layout.totalHeight);
    // 0 .. 800 + 2.5 × 800: p1..p7.
    expect(panelItems().map((el) => el.dataset['key'])).toEqual(['p1#1', 'p2#1', 'p3#1', 'p4#1', 'p5#1', 'p6#1', 'p7#1']);
    expect(items()[1].style.transform).toBe('translateY(420px)');
    expect(host().querySelectorAll('pw-panel-body').length).toBe(7);
    expect(items()[0].classList).toContain('pw-scroll-current');
  });

  it('keeps the DOM bounded while scrolling through 200 panels and extends the path', async () => {
    setup([linear('c1', 'p', 200)], ['c1', 'p1']);
    let maxMounted = 0;
    for (let top = 0; top <= 60000; top += 1500) {
      await scrollTo(top);
      maxMounted = Math.max(maxMounted, panelItems().length);
    }
    expect(controller.items().length).toBeGreaterThan(140);
    expect(maxMounted).toBeLessThanOrEqual(SCROLL_MAX_MOUNTED_PANELS);
    const keys = panelItems().map((el) => el.dataset['key']);
    expect(keys).not.toContain('p1#1');
    expect(controller.currentItem()?.key).toBe(keys.find((k) => k === controller.currentItem()?.key));
    expect(scroller().querySelector('.pw-scroll-current')?.getAttribute('data-key')).toBe(controller.currentItem()!.key);
  });

  it('preloads further down with low priority, mounted panels with high, and nothing with strategy none', async () => {
    const preload = TestBed.inject(PreloadService);
    const add = spyOn(preload, 'add');
    setup([linear('c1', 'p', 60)], ['c1', 'p1']);
    await scrollTo(1);
    const calls = add.calls.allArgs().map(([item]) => item);
    expect(calls.length).toBeGreaterThan(0);
    // 400 css px × dpr → the smallest variant covering it.
    const dpr = window.devicePixelRatio || 1;
    expect(calls[0].id).toBe(400 * dpr <= 640 ? 'sq-640.jpg' : 'sq-1280.jpg');
    expect(calls.every((c) => c.type === 'image')).toBeTrue();
    fixture.destroy();

    add.calls.reset();
    setup([linear('c1', 'p', 60)], ['c1', 'p1'], { strategy: 'none' });
    await scrollTo(1);
    expect(add).not.toHaveBeenCalled();
  });

  it('relayouts from the anchor when the width changes, not when the height changes', async () => {
    setup([linear('c1', 'p', 60)], ['c1', 'p1']);
    await scrollTo(1000);
    const anchor = controller.anchor(scroller().scrollTop, VH)!;
    const relayout = spyOn(controller, 'relayout').and.callThrough();
    host().style.height = `${VH - 100}px`;
    await frame();
    await frame();
    expect(relayout).not.toHaveBeenCalled();
    expect(controller.layout.heightOf(0)).toBe(W);
    host().style.height = `${VH}px`;
    host().style.width = '300px';
    await frame();
    await frame();
    fixture.detectChanges();
    expect(controller.width).toBe(300);
    expect(controller.anchor(scroller().scrollTop, VH)?.key).toBe(anchor.key);
  });

  it('compensates a height change above the reading line, and holds it back while flinging', async () => {
    setup([linear('c1', 'p', 2), linear('c2', 'q', 40)], ['c1', 'p1']);
    const divider = controller.indexOfKey('chapter:c2#1');
    expect(divider).toBe(2);
    await scrollTo(2000);
    const height = controller.layout.heightOf(divider);
    const correct = (component as unknown as { correct(i: number, e: number, a: (i: number) => number): void }).correct.bind(component);

    // Not scrolling: the position follows at once.
    (component as unknown as { scrolling: boolean }).scrolling = false;
    const top = scroller().scrollTop;
    correct(divider, 40, (i) => controller.measure(i, height + 40));
    expect(scroller().scrollTop).toBe(top + 40);

    // Flinging: the correction waits for the end of scrolling.
    (component as unknown as { scrolling: boolean }).scrolling = true;
    const top2 = scroller().scrollTop;
    correct(divider, 60, (i) => controller.measure(i, height + 100));
    expect(controller.layout.heightOf(divider)).toBe(height + 40);
    expect(scroller().scrollTop).toBe(top2);
    (component as unknown as { onIdle(): void }).onIdle();
    expect(controller.layout.heightOf(divider)).toBe(height + 100);
    expect(scroller().scrollTop).toBe(top2 + 60);
  });

  it('opens a strip that starts mid-chapter at its start panel (the height is written before scrolling)', async () => {
    setup([linear('c1', 'p', 60)], ['c1', 'p1']);
    controller.start('c1', 'p20', { fromEntry: true });
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();
    expect(controller.startTop()).toBeGreaterThan(VH);
    expect(scroller().scrollTop).toBe(controller.startTop());
    expect(controller.currentItem()?.key).toBe('p20#1');
  });

  it('prepends the previous chapter when scrolling stops at the top, keeping the place', async () => {
    setup([linear('c0', 'a', 3), linear('c1', 'p', 40)], ['c1', 'p1']);
    await scrollTo(0);
    (component as unknown as { onIdle(): void }).onIdle();
    fixture.detectChanges();
    expect(controller.items()[0].key).toBe('chapter:c0#1');
    const p1 = controller.indexOfKey('p1#1');
    expect(scroller().scrollTop).toBe(controller.layout.topOf(p1));
    expect(controller.currentItem()?.key).toBe('p1#1');
  });

  it('writes its cards so that they can be read on the background, and leaves the panels alone', () => {
    setup([linear('c1', 'p', 1), linear('c2', 'q', 2)], ['c1', 'p1']);
    const title = (): string => getComputedStyle(host().querySelector('.pw-scroll-chapter-title') as HTMLElement).color;
    const surfaceOf = (el: HTMLElement): string => getComputedStyle(el).getPropertyValue('--pw-theme-surface').trim();
    const hex = (rgb: string): string =>
      '#' + (rgb.match(/\d+/g) ?? []).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    for (const background of ['#ffffff', '#fdf6e3', '#1a1a1a', '#000000']) {
      fixture.componentRef.setInput('background', background);
      fixture.detectChanges();
      expect(contrastRatio(hex(title()), background)).withContext(background).toBeGreaterThanOrEqual(4.5);
    }
    fixture.componentRef.setInput('background', '#ffffff');
    fixture.detectChanges();
    expect(surfaceOf(host().querySelector('.pw-scroll-card') as HTMLElement)).toBe('#ffffff');
    expect(surfaceOf(panelItems()[0])).toBe('');
  });

  it('measures cards (chapter dividers) from the DOM', async () => {
    setup([linear('c1', 'p', 1), linear('c2', 'q', 20)], ['c1', 'p1']);
    await frame();
    await frame();
    fixture.detectChanges();
    const card = host().querySelector<HTMLElement>('.pw-scroll-card-chapter')!;
    expect(card.textContent).toContain('Chapter c2');
    const divider = controller.indexOfKey('chapter:c2#1');
    expect(controller.layout.heightOf(divider)).toBe(card.offsetHeight);
  });

  it('runs the panel clock of the playing item only (none while a fling passes, §9.3)', async () => {
    setup([linear('c1', 'p', 20)], ['c1', 'p1']);
    await frame();
    fixture.detectChanges();
    const running = () =>
      fixture.debugElement
        .queryAll(By.directive(PanelBodyComponent))
        .map((body) => (body.componentInstance as PanelBodyComponent).running);
    expect(running()[0]).toBeTrue();
    expect(running().filter(Boolean).length).toBe(1);
    controller.active.set(-1);
    fixture.detectChanges();
    expect(running().some(Boolean)).toBeFalse();
    controller.active.set(1);
    fixture.detectChanges();
    expect(running()[1]).toBeTrue();
    expect(running().filter(Boolean).length).toBe(1);
  });

  it('a chapter divider shows the chapter number and title and is a named article (P14)', async () => {
    setup([linear('c1', 'p', 1), linear('c2', 'q', 20)], ['c1', 'p1']);
    await frame();
    fixture.detectChanges();
    const card = host().querySelector<HTMLElement>('.pw-scroll-card-chapter')!;
    expect(card.querySelector('.pw-scroll-chapter-number')?.textContent?.trim()).toBe('Chapter 2');
    expect(card.querySelector('.pw-scroll-chapter-title')?.textContent?.trim()).toBe('Chapter c2');
    const item = card.closest<HTMLElement>('.pw-scroll-item')!;
    expect(item.getAttribute('role')).toBe('article');
    expect(item.getAttribute('aria-label')).toBe('Chapter 2: Chapter c2');
  });

  it('the divider of a chapter that is not numbered shows its title alone', async () => {
    setup([linear('c1', 'p', 1), { ...linear('c2', 'q', 20), numbered: false }], ['c1', 'p1']);
    await frame();
    fixture.detectChanges();
    const card = host().querySelector<HTMLElement>('.pw-scroll-card-chapter')!;
    expect(card.querySelector('.pw-scroll-chapter-number')).toBeNull();
    expect(card.querySelector('.pw-scroll-chapter-title')?.textContent?.trim()).toBe('Chapter c2');
    expect(card.closest('.pw-scroll-item')!.getAttribute('aria-label')).toBe('Chapter c2');
  });

  describe('feed pattern (§12)', () => {
    it('is a feed of focusable articles numbered in reading order; the set size is unknown until the end', async () => {
      setup([linear('c1', 'p', 30)], ['c1', 'p1']);
      expect(scroller().getAttribute('role')).toBe('feed');
      const first = items();
      expect(first.every((el) => el.getAttribute('role') === 'article' && el.getAttribute('tabindex') === '-1')).toBeTrue();
      expect(first.map((el) => Number(el.getAttribute('aria-posinset')))).toEqual(first.map((el) => Number(el.dataset['index']) + 1));
      expect(first[0].getAttribute('aria-setsize')).toBe('-1');
      // Nested roles are gone: the panel body is not a second article.
      expect(host().querySelector('pw-panel-body[role]')).toBeNull();

      // At *The end* the size is known.
      await scrollTo(controller.layout.totalHeight);
      for (let i = 0; i < 6 && controller.items().at(-1)?.kind !== 'end'; i++) await scrollTo(controller.layout.totalHeight);
      expect(controller.items().at(-1)?.kind).toBe('end');
      expect(items()[0].getAttribute('aria-setsize')).toBe(String(controller.items().length));
    });

    it("names a panel by its description, else its main image's alt text", async () => {
      const chapter = linear('c1', 'p', 3);
      (chapter.panels['p1'] as Panel).accessibility = { alt: { 'en-US': 'Ada opens the door.' } } as Panel['accessibility'];
      createController([chapter], ['c1', 'p1']);
      manifest.getManifest()!.assets!.catalog![0].alt = { 'en-US': 'A square' } as never;
      fixture = TestBed.createComponent(ScrollViewComponent);
      host().style.width = `${W}px`;
      host().style.height = `${VH}px`;
      fixture.componentRef.setInput('controller', controller);
      fixture.detectChanges();
      const label = (key: string) => items().find((el) => el.dataset['key'] === key)?.getAttribute('aria-label');
      expect(label('p1#1')).toBe('Ada opens the door.');
      expect(label('p2#1')).toBe('A square');
    });

    it('is busy while items are appended during a scroll, and not once it stopped', async () => {
      setup([linear('c1', 'p', 200)], ['c1', 'p1']);
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      await wait(SCROLL_BUSY_MS + 50);
      fixture.detectChanges();
      expect(scroller().getAttribute('aria-busy')).toBe('false');
      await scrollTo(6000);
      expect(scroller().getAttribute('aria-busy')).toBe('true');
      await wait(SCROLL_BUSY_MS + 50);
      fixture.detectChanges();
      expect(scroller().getAttribute('aria-busy')).toBe('false');
    });

    it('scrollToIndex with focus moves the focus to the item and keeps it mounted', async () => {
      setup([linear('c1', 'p', 60)], ['c1', 'p1']);
      const target = controller.indexOfKey('p5#1');
      component.scrollToIndex(target, 'auto', { focus: true });
      fixture.detectChanges();
      await frame();
      expect((document.activeElement as HTMLElement | null)?.dataset['key']).toBe('p5#1');
      await scrollTo(20000);
      expect(items().some((el) => el.dataset['key'] === 'p5#1')).toBeTrue();
    });
  });

  it("draws the other cards through the host's pwScrollCard template, with the item and its index", async () => {
    createController([linear('c1', 'p', 3)], ['c1', 'p1'], {
      isDecision: (_c, id) => id === 'p2',
    });
    const hostFixture = TestBed.createComponent(CardHostComponent);
    hostFixture.componentInstance.controller = controller;
    hostFixture.detectChanges();
    await frame();
    hostFixture.detectChanges();
    const probe = (hostFixture.nativeElement as HTMLElement).querySelector('.pw-scroll-card-decision .probe');
    expect(probe?.textContent?.trim()).toBe(`decision@${controller.indexOfKey('decision:p2#1')}`);
  });
});
