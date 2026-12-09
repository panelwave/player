import { TestBed } from '@angular/core/testing';
import { StagePreloader, type StagePreloadProgress } from './stage-preloader.service';
import { HeldAssetsService } from './held-assets.service';
import type { StagePreloadItem, StagePreloadPlan } from '../utils/stage-preload';

describe('StagePreloader', () => {
  let preloader: StagePreloader;
  let held: HeldAssetsService;
  let fetched: string[];
  let refuse: Set<string>;
  let warmFails: Set<string>;

  const item = (url: string, step: number, kind: StagePreloadItem['kind'] = 'image', aliases: string[] = []): StagePreloadItem => ({
    url,
    kind,
    step,
    aliases,
  });
  const plan = (items: StagePreloadItem[], videos = 0): StagePreloadPlan => ({ items, videos });
  const settle = async (rounds = 6) => {
    for (let i = 0; i < rounds; i++) await new Promise((resolve) => setTimeout(resolve));
  };
  const progress = (): StagePreloadProgress => preloader.progress;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [StagePreloader] });
    preloader = TestBed.inject(StagePreloader);
    held = TestBed.inject(HeldAssetsService);
    fetched = [];
    refuse = new Set();
    warmFails = new Set();
    preloader.fetcher = async (url) => {
      fetched.push(url);
      if (refuse.has(url)) throw new TypeError('Failed to fetch');
      return new Blob([new Uint8Array(100)]);
    };
    preloader.warmImage = async (url) => {
      if (warmFails.has(url)) throw new Error('image failed');
    };
  });

  afterEach(() => preloader.clear());

  it('holds every file of the plan in memory and serves it, its aliases too', async () => {
    preloader.load(plan([item('https://cdn/a-1920.webp', 0, 'image', ['https://cdn/a-640.webp']), item('https://cdn/boom.mp3', 0, 'audio')], 2));
    expect(progress().state).toBe('loading');
    await settle();
    expect(progress()).toEqual(
      jasmine.objectContaining({
        state: 'ready',
        images: { done: 1, total: 1 },
        sounds: { done: 1, total: 1 },
        failed: 0,
        videos: 2,
        bytes: 200,
        rolling: false,
      })
    );
    expect(held.resolve('https://cdn/a-1920.webp')).toMatch(/^blob:/);
    expect(held.resolve('https://cdn/a-640.webp')).toBe(held.resolve('https://cdn/a-1920.webp'));
    expect(held.resolve('https://cdn/boom.mp3')).toMatch(/^blob:/);

    preloader.clear();
    expect(held.resolve('https://cdn/a-1920.webp')).toBe('https://cdn/a-1920.webp');
    expect(progress().state).toBe('idle');
  });

  it('warms a picture it may not fetch; a sound that fails is counted, and Retry tries it again', async () => {
    refuse.add('https://other/pic.jpg');
    refuse.add('https://cdn/rain.mp3');
    preloader.load(plan([item('https://other/pic.jpg', 0), item('https://cdn/rain.mp3', 0, 'audio')]));
    await settle();
    expect(progress().state).toBe('failed');
    expect(progress().images).toEqual({ done: 1, total: 1 }); // in the browser cache, not held
    expect(held.resolve('https://other/pic.jpg')).toBe('https://other/pic.jpg');
    expect(progress().failed).toBe(1);

    refuse.delete('https://cdn/rain.mp3');
    preloader.retry();
    await settle();
    expect(progress().state).toBe('ready');
    expect(progress().sounds).toEqual({ done: 1, total: 1 });
  });

  it('keeps to its budget, then makes room behind the reading for what lies ahead', async () => {
    preloader.budgetBytes = 250; // room for two files and a half
    preloader.load(plan([0, 1, 2, 3, 4, 5].map((step) => item(`https://cdn/p${step}.webp`, step))));
    await settle();
    expect(fetched.length).toBe(4); // four start at once (the concurrency), then the budget is full
    expect(progress().rolling).toBeTrue();
    expect(progress().state).toBe('ready'); // ready to start; the rest follows the reading

    preloader.advance(5);
    await settle();
    expect(held.resolve('https://cdn/p0.webp')).toBe('https://cdn/p0.webp'); // left behind, let go
    expect(held.resolve('https://cdn/p5.webp')).toMatch(/^blob:/);
    expect(progress().bytes).toBeLessThanOrEqual(400);
  });

  it('a new plan keeps what it still needs and lets go of the rest', async () => {
    preloader.load(plan([item('https://cdn/a.webp', 0), item('https://cdn/b.webp', 1)]));
    await settle();
    const a = held.resolve('https://cdn/a.webp');
    preloader.load(plan([item('https://cdn/a.webp', 0), item('https://cdn/c.webp', 1)]));
    await settle();
    expect(held.resolve('https://cdn/a.webp')).toBe(a);
    expect(held.resolve('https://cdn/b.webp')).toBe('https://cdn/b.webp');
    expect(fetched.filter((url) => url === 'https://cdn/a.webp').length).toBe(1);
  });

  it('counts the fonts it loads; a plan without files is ready at once', async () => {
    const fonts: { settled?: (ok: boolean) => void } = {};
    preloader.load(plan([]), { total: 2, load: async (cb) => void (fonts.settled = cb) });
    expect(progress().state).toBe('loading');
    fonts.settled!(true);
    fonts.settled!(true);
    expect(progress().fonts).toEqual({ done: 2, total: 2 });
    expect(progress().state).toBe('ready');
    preloader.load(plan([]));
    expect(progress().state).toBe('ready');
  });
});
