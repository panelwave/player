/**
 * Manifest for the overlapping-balloons E2E tests: balloons that overlap on
 * a small screen (they grow there to stay legible) and are brought to the
 * front with a tap.
 *
 * pOverlap, one panel on one page:
 * - `cap-back` / `cap-front`: two tailless captions near the bottom; the
 *   later one (`cap-front`) covers the right part of `cap-back`.
 * - `talk`: a balloon with a long tail reaching down to the speaker; most
 *   of its box (body and tail) is empty artwork.
 */

const image = (id: string, picsum: number) => ({
  id,
  category: 'image',
  alt: { 'en-US': id },
  variants: [{ src: `https://picsum.photos/id/${picsum}/1280/720`, w: 1280, h: 720, mime: 'image/jpeg' }],
});

const caption = (id: string, text: string, x: number, y: number) => ({
  id,
  text: { 'en-US': text },
  shape: { x, y, w: 0.34, h: 0.16 },
  balloonConfig: { balloonType: 'rectangle', cornerRadius: 0, tail: { enabled: false } },
});

export function overlappingBalloonsManifest() {
  return {
    panelwave: {
      version: '1.12.0',
      schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json',
      generator: 'panelwave-e2e/1.0',
    },
    meta: {
      id: 'work-e2e-overlapping-balloons',
      title: { 'en-US': 'Overlapping balloons E2E' },
      locales: ['en-US'],
      default_locale: 'en-US',
    },
    assets: { catalog: [image('img-overlap', 1060)] },
    chapters: [
      {
        id: 'ch-e2e-overlap',
        title: { 'en-US': 'Chapter' },
        pages: [
          {
            id: 'pg-overlap',
            title: { 'en-US': 'Page' },
            layout: {
              format: 'desktop-landscape',
              canvasSize: { width: 1920, height: 1080 },
              placements: [{ panelId: 'pOverlap', x: 0, y: 0, w: 1, h: 1 }],
            },
            readingOrder: ['pOverlap'],
          },
        ],
        panels: {
          pOverlap: {
            title: { 'en-US': 'Overlap' },
            layers: [{ kind: 'image', id: 'ly-pOverlap-bg', assetId: 'img-overlap', z: 0 }],
            speechBubbles: [
              caption('cap-back', 'Until now it was the bunny slope, says Dad. From now on it is the black run.', 0.08, 0.45),
              caption('cap-front', 'He has the picture from a podcast.', 0.15, 0.49),
              {
                id: 'talk',
                text: { 'en-US': 'Look at that!' },
                shape: { x: 0.58, y: 0.1, w: 0.18, h: 0.14 },
                balloonConfig: { tail: { enabled: true, position: 200, length: 260 } },
              },
            ],
          },
        },
        graph: { entry: 'pOverlap', edges: [] },
      },
    ],
  };
}
