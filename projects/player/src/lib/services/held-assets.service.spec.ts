import { HeldAssetsService } from './held-assets.service';

describe('HeldAssetsService', () => {
  it('serves a held copy instead of the network address, until released', () => {
    const held = new HeldAssetsService();
    expect(held.resolve('https://cdn.example.com/a.webp')).toBe('https://cdn.example.com/a.webp');
    held.hold('https://cdn.example.com/a.webp', 'blob:a');
    held.hold('https://cdn.example.com/b.webp', 'blob:b');
    expect(held.resolve('https://cdn.example.com/a.webp')).toBe('blob:a');
    expect(held.size).toBe(2);
    held.release('https://cdn.example.com/a.webp');
    expect(held.resolve('https://cdn.example.com/a.webp')).toBe('https://cdn.example.com/a.webp');
    held.clear();
    expect(held.size).toBe(0);
    expect(held.resolve('')).toBe('');
  });
});
