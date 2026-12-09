/**
 * Stage mode (live readings) E2E work: one chapter, five panels on three
 * pages — SP1 [s1, s2], SP2 [s3, s4], SP3 [s5]. s1 carries a balloon (hidden
 * on stage, `L` shows it). `stageManifest({ choice: true })` turns s3 into
 * a decision (labelled edges to s4 "Upstairs" and s5 "Downstairs").
 * `stageManifest({ sound: true })` adds a music track on the timeline: 1.5 s
 * long at the start of s1 (the reader stops it there; a stage keeps it
 * looping while the reading is in its range). Its file is served by the
 * test from `/e2e-sfx/theme.wav`.
 *
 * Layers are named `ly-<panelId>-bg` so `expectPanel` works.
 */
const ids = ['s1', 's2', 's3', 's4', 's5'];

const panel = (id: string, extra: Record<string, unknown> = {}) => ({
  title: { 'en-US': id },
  layers: [{ kind: 'image', id: `ly-${id}-bg`, assetId: `img-${id}`, z: 0 }],
  ...extra,
});

const page = (id: string, panelIds: string[]) => ({
  id,
  title: { 'en-US': id },
  layout: {
    format: 'bigscreen-landscape',
    canvasSize: { width: 3840, height: 2160 },
    placements: panelIds.map((panelId, i) => ({ panelId, x: i / panelIds.length, y: 0, w: 1 / panelIds.length, h: 1 })),
  },
  readingOrder: panelIds,
});

export function stageManifest(options: { choice?: boolean; sound?: boolean } = {}): unknown {
  const edges = options.choice
    ? [
        { from: 's1', to: 's2' },
        { from: 's2', to: 's3' },
        { from: 's3', to: 's4', label: { 'en-US': 'Upstairs' } },
        { from: 's3', to: 's5', label: { 'en-US': 'Downstairs' } },
        { from: 's4', to: 's5' },
      ]
    : ids.slice(1).map((to, i) => ({ from: ids[i], to }));
  return {
    panelwave: {
      version: '1.18.0',
      schema: 'https://panelwave.org/schema/1.0/panelwave.schema.json',
      generator: 'panelwave-e2e/1.0',
    },
    meta: {
      id: 'work-e2e-stage',
      title: { 'en-US': 'Night Shift' },
      locales: ['en-US'],
      default_locale: 'en-US',
    },
    tracking: { consent: { required: false } },
    assets: {
      catalog: [
        ...ids.map((id, i) => ({
          id: `img-${id}`,
          category: 'image',
          alt: { 'en-US': `Panel ${id}` },
          variants: [{ src: `https://picsum.photos/id/${1060 + i}/1280/720`, w: 1280, h: 720, mime: 'image/jpeg' }],
        })),
        ...(options.sound
          ? [{ id: 'aud-theme', category: 'audio', role: 'music', variants: [{ src: '/e2e-sfx/theme.wav', mime: 'audio/wav' }] }]
          : []),
      ],
    },
    chapters: [
      {
        id: 'c1',
        title: { 'en-US': 'Chapter One' },
        pages: [page('SP1', ['s1', 's2']), page('SP2', ['s3', 's4']), page('SP3', ['s5'])],
        panels: {
          s1: panel('s1', {
            speechBubbles: [
              { id: 'b1', type: 'speech', text: { 'en-US': 'You are late.' }, x: 0.1, y: 0.1, w: 0.3, h: 0.2 },
            ],
          }),
          s2: panel('s2'),
          s3: panel('s3'),
          s4: panel('s4'),
          s5: panel('s5'),
        },
        graph: { entry: 's1', edges },
        ...(options.sound
          ? {
              sequenceAudioTracks: [
                { id: 'theme', friendlyId: 'theme', assetId: 'aud-theme', role: 'music', startTime: 0, duration: 1500 },
              ],
            }
          : {}),
      },
    ],
  };
}
