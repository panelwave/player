/**
 * A two-panel work for the closing page specs (format 1.24): with or without
 * its top-level `closing` block.
 */
export const closing = {
  headline: { 'en-US': 'Thank you for reading NIGHT SHIFT' },
  body: { 'en-US': 'Part two is in the works.' },
  support: {
    mode: 'link',
    url: 'https://pay.example.org/night-shift',
    headline: { 'en-US': 'Support the next part' },
    button: { 'en-US': 'Support NIGHT SHIFT' },
  },
  share: { targets: ['copy', 'qr'] },
  links: [{ label: { 'en-US': 'The making-of' }, url: 'https://example.org/making-of' }],
};

export function closingWork(withClosing: boolean): unknown {
  return {
    panelwave: { version: '1.24.0', schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json', generator: 'panelwave-e2e/1.0' },
    meta: {
      id: 'work-e2e-closing',
      title: { 'en-US': 'NIGHT SHIFT' },
      locales: ['en-US'],
      default_locale: 'en-US',
    },
    distribution: { canonical: 'https://read.example.org/night-shift' },
    assets: {
      catalog: [{ id: 'img-bg', category: 'image', alt: { 'en-US': 'bg' }, variants: [{ src: 'https://picsum.photos/id/1060/1280/720', w: 1280, h: 720, mime: 'image/jpeg' }] }],
    },
    chapters: [
      {
        id: 'ch-e2e-closing',
        title: { 'en-US': 'Chapter' },
        panels: {
          pOne: { title: { 'en-US': 'One' }, layers: [{ kind: 'image', id: 'ly-pOne-bg', assetId: 'img-bg', z: 0 }] },
          pTwo: { title: { 'en-US': 'Two' }, layers: [{ kind: 'image', id: 'ly-pTwo-bg', assetId: 'img-bg', z: 0 }] },
        },
        graph: { entry: 'pOne', edges: [{ from: 'pOne', to: 'pTwo' }] },
      },
    ],
    ...(withClosing ? { closing } : {}),
  };
}
