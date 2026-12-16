/**
 * Vertical scroll view E2E work (panelwave-cms/docs/improvements/scroll-view.md):
 * one chapter of `count` panels (default 200) in a straight line,
 * p001 → p002 → … — each with its own picture, so the test can tell from
 * the requests which panels the strip has loaded. The panels sit on phone
 * pages of four (`mobile-portrait`, 1080×1920, four bands of 1080×480), so
 * page view has somewhere to go: page k holds p(4k+1) … p(4k+4).
 *
 * Layers are named `ly-<panelId>-bg`; panel ids are zero-padded to three digits.
 */
export const panelId = (n: number): string => `p${String(n).padStart(3, '0')}`;

/** The picture URL of panel `n` (stubbed by `stubExternalImages`). */
export const panelImage = (n: number): string => `https://picsum.photos/seed/${panelId(n)}/1080/480`;

/** The number of panel `id` (`p042` → 42). */
export const panelNumber = (id: string): number => Number(id.replace(/^p/, '').replace(/#.*$/, ''));

export function scrollManifest(count = 200) {
  const numbers = Array.from({ length: count }, (_, i) => i + 1);
  const ids = numbers.map(panelId);
  const pages: unknown[] = [];
  for (let start = 0; start < count; start += 4) {
    const onPage = ids.slice(start, start + 4);
    pages.push({
      id: `pg-${start / 4 + 1}`,
      title: { 'en-US': `Page ${start / 4 + 1}` },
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
      version: '1.9.0',
      schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json',
      generator: 'panelwave-e2e/1.0',
    },
    meta: {
      id: 'work-e2e-scroll',
      title: { 'en-US': 'Scroll E2E' },
      locales: ['en-US'],
      default_locale: 'en-US',
    },
    assets: {
      catalog: numbers.map((n) => ({
        id: `img-${panelId(n)}`,
        category: 'image',
        alt: { 'en-US': `Panel ${n}` },
        variants: [{ src: panelImage(n), w: 1080, h: 480, mime: 'image/jpeg' }],
      })),
    },
    chapters: [
      {
        id: 'c1',
        title: { 'en-US': 'Chapter One' },
        panels: Object.fromEntries(
          ids.map((id) => [id, { title: { 'en-US': id }, layers: [{ kind: 'image', id: `ly-${id}-bg`, assetId: `img-${id}`, z: 0 }] }])
        ),
        graph: { entry: ids[0], edges: ids.slice(1).map((to, i) => ({ from: ids[i], to })) },
        pages,
      },
    ],
  };
}
