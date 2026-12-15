import { loadScrollView, scrollKit } from './scroll-loader';

describe('loadScrollView (format 1.20, T7)', () => {
  it('fetches the chunk once and keeps the kit for synchronous use', async () => {
    const first = loadScrollView();
    expect(loadScrollView()).toBe(first);
    const kit = await first;
    expect(typeof kit.ScrollViewController).toBe('function');
    expect(scrollKit()?.ScrollViewController).toBe(kit.ScrollViewController);
  });
});
