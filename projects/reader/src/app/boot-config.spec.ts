import { readBootConfig, readClosingForms, readEmbedOptions, stageEndCardUrl } from './boot-config';

function fakeWin(search: string, injected?: unknown): Window {
  return { location: { search }, __PW_READER__: injected } as unknown as Window;
}

describe('readBootConfig', () => {
  it('reads the server-injected window config', () => {
    const cfg = readBootConfig(
      fakeWin('', {
        manifestUrl: '/api/public/read/t/w/manifest',
        embed: true,
        locale: 'de-DE',
        mode: 'review',
      })
    );
    expect(cfg).toEqual({
      manifestUrl: '/api/public/read/t/w/manifest',
      embed: true,
      locale: 'de-DE',
      mode: 'review',
    });
  });

  it("defaults the mode to 'read' and ignores unknown modes", () => {
    expect(readBootConfig(fakeWin('', { manifestUrl: 'i.json' })).mode).toBe('read');
    expect(readBootConfig(fakeWin('', { manifestUrl: 'i.json', mode: 'admin' })).mode).toBe('read');
  });

  it('ignores an injected title (the server renders <title>)', () => {
    expect(readBootConfig(fakeWin('', { manifestUrl: 'i.json', title: 'Work' }))).toEqual({
      manifestUrl: 'i.json',
      embed: false,
      mode: 'read',
    });
  });

  it('falls back to ?manifest= and ?embed=1', () => {
    expect(
      readBootConfig(fakeWin('?manifest=http%3A%2F%2Fx%2Fm.json&embed=1'), { allowQuery: true })
    ).toEqual({
      manifestUrl: 'http://x/m.json',
      embed: true,
      mode: 'read',
    });
    expect(readBootConfig(fakeWin('?manifest=a.json'), { allowQuery: true }).embed).toBeFalse();
    expect(readBootConfig(fakeWin('?manifest=a.json&mode=review'), { allowQuery: true }).mode).toBe(
      'review'
    );
  });

  it('prefers the injected config over the query', () => {
    expect(
      readBootConfig(fakeWin('?manifest=q.json', { manifestUrl: 'i.json', embed: false }))
        .manifestUrl
    ).toBe('i.json');
  });

  it('ignores the query string when query fallback is disallowed (production)', () => {
    expect(
      readBootConfig(fakeWin('?manifest=q.json&embed=1&locale=de-DE&mode=review'), {
        allowQuery: false,
      })
    ).toEqual({
      manifestUrl: '',
      embed: false,
      mode: 'read',
    });
  });

  it('defaults the query fallback to dev mode (specs run in dev mode)', () => {
    expect(readBootConfig(fakeWin('?manifest=q.json')).manifestUrl).toBe('q.json');
  });

  it('returns an empty manifestUrl when nothing is configured', () => {
    expect(readBootConfig(fakeWin(''))).toEqual({ manifestUrl: '', embed: false, mode: 'read' });
    expect(readBootConfig(fakeWin('', {})).manifestUrl).toBe('');
  });
});

describe('readEmbedOptions', () => {
  it('is empty without embed options', () => {
    expect(readEmbedOptions(fakeWin('', { manifestUrl: 'i.json' }))).toEqual({});
  });

  it('reads the injected options', () => {
    expect(
      readEmbedOptions(
        fakeWin('', {
          manifestUrl: 'i.json',
          chapter: 'ch-2',
          autoplay: true,
          showToolbar: false,
          showCover: false,
          secondsPerPanel: 4,
          embedOrigin: 'https://course.example/lesson-1',
        })
      )
    ).toEqual({
      chapter: 'ch-2',
      autoplay: true,
      showToolbar: false,
      showCover: false,
      secondsPerPanel: 4,
      embedOrigin: 'https://course.example',
    });
  });

  it('falls back to the URL (production too: display options only)', () => {
    expect(
      readEmbedOptions(fakeWin('?chapter=7c1e0000-0000-4000-8000-000000000002&autoplay=1&toolbar=0&cover=0&spp=3&origin=https%3A%2F%2Fa.example'))
    ).toEqual({
      chapter: '7c1e0000-0000-4000-8000-000000000002',
      autoplay: true,
      showToolbar: false,
      showCover: false,
      secondsPerPanel: 3,
      embedOrigin: 'https://a.example',
    });
  });

  it('lets injected values win and drops malformed ones', () => {
    const options = readEmbedOptions(
      fakeWin('?chapter=url-ch&autoplay=1&origin=javascript%3Aalert(1)&spp=999', { manifestUrl: 'i.json', chapter: 'inj', autoplay: false })
    );
    expect(options).toEqual({ chapter: 'inj', autoplay: false });
  });

  it('takes the channel only from the server, privacy, purchase UI and bridge nonce also from the URL (v4)', () => {
    const fromUrl = readEmbedOptions(fakeWin('?ch=roadbeat&lid=11111111-2222-3333-4444-555555555555&track=0&pui=hidden&bridge=abcdefgh12345678'));
    expect(fromUrl).toEqual({ track: false, purchaseUi: 'hidden', bridgeNonce: 'abcdefgh12345678' });
    const injected = readEmbedOptions(
      fakeWin('?pui=link_out', { manifestUrl: 'i.json', channel: 'roadbeat', listing: '11111111-2222-3333-4444-555555555555', track: true })
    );
    expect(injected).toEqual({
      channel: 'roadbeat', listing: '11111111-2222-3333-4444-555555555555', track: true, purchaseUi: 'link_out',
    });
    expect(readEmbedOptions(fakeWin('', { manifestUrl: 'i.json', channel: 'Not A Key', listing: 'x' }))).toEqual({});
  });

  it('reads stage mode (live readings) from the URL', () => {
    expect(readEmbedOptions(fakeWin('?stage=1&steps=pages&to=ch1-p012&motion=calm&loop=1&page=pg-2'))).toEqual({
      stage: { steps: 'pages', range: { to: { id: 'ch1-p012' } }, motion: 'calm', loop: true },
    });
    expect(readEmbedOptions(fakeWin('?steps=pages&to=ch1-p012'))).toEqual({}); // no stage=1: the reader
    expect(readEmbedOptions(fakeWin('?stage=1&steps=wild&to=%3Cscript%3E'))).toEqual({ stage: {} });
  });

  it('reads the view to open in (vertical scroll view), the server winning over the URL', () => {
    expect(readEmbedOptions(fakeWin('?panel=p1&view=scroll'))).toEqual({ view: 'scroll' });
    expect(readEmbedOptions(fakeWin('?view=scroll', { manifestUrl: 'i.json', view: 'page' }))).toEqual({ view: 'page' });
    expect(readEmbedOptions(fakeWin('?view=canvas'))).toEqual({});
    expect(readEmbedOptions(fakeWin('', { manifestUrl: 'i.json', view: 'strip' }))).toEqual({});
  });

  it("lets the server's stage values win, the URL fills the rest", () => {
    expect(readEmbedOptions(fakeWin('?steps=pages&motion=none', { manifestUrl: 'i.json', stage: true, steps: 'panels', to: 'p9' }))).toEqual({
      stage: { steps: 'panels', range: { to: { id: 'p9' } }, motion: 'none' },
    });
    expect(readEmbedOptions(fakeWin('?stage=1', { manifestUrl: 'i.json', stage: false }))).toEqual({});
  });
});

describe('stageEndCardUrl', () => {
  const at = { origin: 'https://read.example', pathname: '/team/work' };
  let link: HTMLLinkElement | null = null;

  afterEach(() => link?.remove());

  it("is the page's canonical URL (an edition's carries its language)", () => {
    link = document.createElement('link');
    link.rel = 'canonical';
    link.href = 'https://read.panelwave.org/team/work?lang=de-DE';
    document.head.appendChild(link);
    expect(stageEndCardUrl(document, at, 'read')).toBe('https://read.panelwave.org/team/work?lang=de-DE');
  });

  it("falls back to the page's own address without its query", () => {
    expect(stageEndCardUrl(document, at, 'read')).toBe('https://read.example/team/work');
  });

  it('is none on a review link (its canonical URL is the private link)', () => {
    expect(stageEndCardUrl(document, at, 'review')).toBeUndefined();
  });
});

describe('readClosingForms', () => {
  const win = (closingForms: unknown) => ({ __PW_READER__: { closingForms } }) as unknown as Window;
  const read = { manifestUrl: '/api/public/read/studio-x/night-city/manifest', embed: false, mode: 'read' as const };

  it('posts each form the server reports next to the work\'s manifest', () => {
    expect(readClosingForms(win({ feedback: true, newsletter: true }), read)).toEqual({
      feedback: '/api/public/read/studio-x/night-city/feedback',
      newsletter: '/api/public/read/studio-x/night-city/newsletter',
    });
    expect(readClosingForms(win({ feedback: true, newsletter: false }), read)).toEqual({
      feedback: '/api/public/read/studio-x/night-city/feedback',
    });
  });

  it('has none without the flags, on a review link or for a manifest elsewhere', () => {
    expect(readClosingForms(win(undefined), read)).toEqual({});
    expect(readClosingForms(win({ feedback: 'true' }), read)).toEqual({});
    expect(readClosingForms(win({ feedback: true }), { ...read, mode: 'review' })).toEqual({});
    expect(readClosingForms(win({ feedback: true }), { ...read, manifestUrl: 'https://x/m.json' })).toEqual({});
    expect(readClosingForms(win({ feedback: true }), { ...read, manifestUrl: '/api/public/review/abc/manifest' })).toEqual({});
  });
});
