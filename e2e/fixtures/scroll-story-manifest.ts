/**
 * Vertical scroll view E2E work with a story (scroll-view concept, Block G):
 *
 *   s1 → s2 → s3 ─ "Go left"  → L1 → L2 ─┐
 *                └ "Go right" → R1 → R2 ─┴→ x1 → x2
 *
 * s3 is a decision (two labelled edges): the strip shows a choice card below
 * it. x1 is sold (`paywall` rule "buy-x1"): the strip ends in an inline
 * paywall card there. Every panel has its own picture (`stubExternalImages`).
 */
const ids = ['s1', 's2', 's3', 'L1', 'L2', 'R1', 'R2', 'x1', 'x2'];
const picture = (id: string): string => `https://picsum.photos/seed/story-${id}/1080/480`;

export function scrollStoryManifest() {
  const pages: unknown[] = [];
  for (let start = 0; start < ids.length; start += 3) {
    const onPage = ids.slice(start, start + 3);
    pages.push({
      id: `pg-${start / 3 + 1}`,
      layout: {
        format: 'mobile-portrait',
        canvasSize: { width: 1080, height: 1920 },
        placements: onPage.map((id, i) => ({ panelId: id, x: 0, y: i * 0.25, w: 1, h: 0.25 })),
      },
      readingOrder: onPage,
    });
  }
  return {
    panelwave: {
      version: '1.20.0',
      schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json',
      generator: 'panelwave-e2e/1.0',
    },
    meta: {
      id: 'work-e2e-scroll-story',
      title: { 'en-US': 'Scroll Story E2E' },
      locales: ['en-US'],
      default_locale: 'en-US',
    },
    assets: {
      catalog: ids.map((id) => ({
        id: `img-${id}`,
        category: 'image',
        alt: { 'en-US': `Panel ${id}` },
        variants: [{ src: picture(id), w: 1080, h: 480, mime: 'image/jpeg' }],
      })),
    },
    paywall: {
      products: [{ id: 'book', name: { 'en-US': 'Full book' }, price: { amount: 4.99, currency: 'USD' } }],
      rules: [{ id: 'buy-x1', scope: 'panel', refId: 'x1', entitlementType: 'purchase', requiredProductIds: ['book'] }],
    },
    chapters: [
      {
        id: 'c1',
        title: { 'en-US': 'The Fork' },
        panels: Object.fromEntries(
          ids.map((id) => [id, { title: { 'en-US': id }, layers: [{ kind: 'image', id: `ly-${id}-bg`, assetId: `img-${id}`, z: 0 }] }])
        ),
        graph: {
          entry: 's1',
          edges: [
            { from: 's1', to: 's2' },
            { from: 's2', to: 's3' },
            { from: 's3', to: 'L1', label: { 'en-US': 'Go left' } },
            { from: 's3', to: 'R1', label: { 'en-US': 'Go right' } },
            { from: 'L1', to: 'L2' },
            { from: 'L2', to: 'x1' },
            { from: 'R1', to: 'R2' },
            { from: 'R2', to: 'x1' },
            { from: 'x1', to: 'x2' },
          ],
        },
        pages,
      },
    ],
  };
}
