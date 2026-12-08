/**
 * Manifest for the panel-description E2E tests (format 1.19:
 * `Panel.accessibility.alt` / `audioAssetId`, audio role `description`,
 * `settings.ui.descriptionsDefault`, `ui.controls.showDescriptionsToggle`).
 *
 * - pGate: described in en-US and de-DE, one voiced balloon shown with the panel.
 * - pHall: described with a language-neutral take, one voiced balloon.
 * - pQuiet: a balloon without a line, no description.
 *
 * The audio is a tiny silent WAV data URI, so no file is fetched; the specs
 * stub `HTMLMediaElement.play` and fire `ended` themselves.
 */

/** 0.1 s of silence, 8 kHz mono 16-bit PCM, as a data URI. */
function silentWav(tag: string): string {
  const samples = 800;
  const data = new Uint8Array(44 + samples * 2);
  const view = new DataView(data.buffer);
  const str = (offset: number, s: string) => [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  str(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  str(36, 'data');
  view.setUint32(40, samples * 2, true);
  // The tag lands in the (silent) sample data so each take has a distinct URL.
  str(44, tag.slice(0, 16));
  return `data:audio/wav;base64,${Buffer.from(data).toString('base64')}`;
}

export const DESCRIPTION_SRC = {
  gateEn: silentWav('desc-gate-en'),
  gateDe: silentWav('desc-gate-de'),
  hall: silentWav('desc-hall'),
  lineGate: silentWav('line-gate'),
  lineHall: silentWav('line-hall'),
};

export const GATE_DESCRIPTION = {
  'en-US': 'Mo stands at an iron gate in the rain.',
  'de-DE': 'Mo steht im Regen vor einem eisernen Tor.',
};

const image = (id: string, picsum: number) => ({
  id,
  category: 'image',
  alt: { 'en-US': `${id} (asset alt)` },
  variants: [{ src: `https://picsum.photos/id/${picsum}/1280/720`, w: 1280, h: 720, mime: 'image/jpeg' }],
});

const balloon = (id: string, text: string, x: number, audioAssetId?: string) => ({
  id,
  text: { 'en-US': text, 'de-DE': `${text} (DE)` },
  shape: { x, y: 0.08, w: 0.3, h: 0.18 },
  ...(audioAssetId ? { audioAssetId } : {}),
});

const audio = (id: string, role: string, variants: { src: string; locale?: string }[]) => ({
  id,
  category: 'audio',
  role,
  durationMs: 100,
  variants: variants.map((variant) => ({ ...variant, mime: 'audio/wav' })),
});

/**
 * `descriptionsDefault` seeds the Describe-panels toggle ('omit' leaves the
 * field out: off, the format default); `toggle` offers it in the toolbar.
 */
export function panelDescriptionsManifest(options: { descriptionsDefault?: boolean | 'omit'; toggle?: boolean } = {}) {
  const descriptionsDefault = options.descriptionsDefault === undefined ? true : options.descriptionsDefault;
  return {
    panelwave: {
      version: '1.19.0',
      schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json',
      generator: 'panelwave-e2e/1.0',
    },
    meta: {
      id: 'work-e2e-panel-descriptions',
      title: { 'en-US': 'Panel descriptions E2E' },
      locales: ['en-US', 'de-DE'],
      default_locale: 'en-US',
    },
    settings: {
      ui: { voicesDefault: true, ...(descriptionsDefault === 'omit' ? {} : { descriptionsDefault }) },
    },
    ui: { controls: { showDescriptionsToggle: options.toggle !== false } },
    assets: {
      catalog: [
        image('img-gate', 1060),
        image('img-hall', 1062),
        image('img-quiet', 1064),
        audio('voice-panel:pGate', 'description', [
          { src: DESCRIPTION_SRC.gateEn, locale: 'en-US' },
          { src: DESCRIPTION_SRC.gateDe, locale: 'de-DE' },
        ]),
        audio('voice-panel:pHall', 'description', [{ src: DESCRIPTION_SRC.hall }]),
        audio('voice-gate', 'voiceover', [{ src: DESCRIPTION_SRC.lineGate }]),
        audio('voice-hall', 'voiceover', [{ src: DESCRIPTION_SRC.lineHall }]),
      ],
    },
    chapters: [
      {
        id: 'ch-e2e-descriptions',
        title: { 'en-US': 'Chapter' },
        pages: [
          {
            id: 'pg-descriptions',
            title: { 'en-US': 'Page' },
            layout: {
              format: 'desktop-landscape',
              canvasSize: { width: 1920, height: 1080 },
              placements: [
                { panelId: 'pGate', x: 0, y: 0, w: 0.5, h: 1 },
                { panelId: 'pHall', x: 0.5, y: 0, w: 0.5, h: 1 },
              ],
            },
            readingOrder: ['pGate', 'pHall'],
          },
        ],
        panels: {
          pGate: {
            title: { 'en-US': 'Gate' },
            layers: [{ kind: 'image', id: 'ly-pGate-bg', assetId: 'img-gate', z: 0 }],
            speechBubbles: [balloon('b-gate', 'Open it.', 0.6, 'voice-gate')],
            accessibility: { alt: GATE_DESCRIPTION, audioAssetId: 'voice-panel:pGate' },
          },
          pHall: {
            title: { 'en-US': 'Hall' },
            layers: [{ kind: 'image', id: 'ly-pHall-bg', assetId: 'img-hall', z: 0 }],
            speechBubbles: [balloon('b-hall', 'Where is he?', 0.1, 'voice-hall')],
            accessibility: { alt: { 'en-US': 'An empty hall.' }, audioAssetId: 'voice-panel:pHall' },
          },
          pQuiet: {
            title: { 'en-US': 'Quiet' },
            layers: [{ kind: 'image', id: 'ly-pQuiet-bg', assetId: 'img-quiet', z: 0 }],
            speechBubbles: [balloon('b-quiet', '…', 0.1)],
          },
        },
        graph: {
          entry: 'pGate',
          edges: [
            { from: 'pGate', to: 'pHall', transition: { type: 'none' } },
            { from: 'pHall', to: 'pQuiet', transition: { type: 'none' } },
          ],
        },
      },
    ],
  };
}
