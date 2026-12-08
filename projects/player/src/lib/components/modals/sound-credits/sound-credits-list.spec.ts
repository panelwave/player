/**
 * The list of the "Sound credits" sheet: which sounds it names, in which
 * order, and what of an attribution may become a link.
 */
import { addressLabel, licenseLabel, soundCredits, voiceCredits, webAddress } from './sound-credits-list';
import type { PanelWaveManifest } from '../../../types';

const manifestWith = (catalog: unknown): PanelWaveManifest => ({ assets: { catalog } }) as unknown as PanelWaveManifest;
const audio = (id: string, attribution?: Record<string, unknown>) => ({ id, category: 'audio', role: 'sfx', ...(attribution ? { attribution } : {}), variants: [] });

describe('soundCredits', () => {
  it('lists the audio catalog items that carry an attribution, and nothing else', () => {
    const credits = soundCredits(
      manifestWith([
        { id: 'img', category: 'image', attribution: { title: 'A picture', author: 'Nobody' } },
        audio('aud-quiet'),
        audio('aud-empty', { required: true }),
        audio('aud-boom', { title: 'Boom', author: 'Jane Doe', source: 'https://sounds.example.org/boom', license: 'CC-BY-4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', changes: 'converted and normalised', required: true }),
      ])
    );
    expect(credits).toEqual([
      {
        id: 'aud-boom',
        title: 'Boom',
        author: 'Jane Doe',
        source: 'https://sounds.example.org/boom',
        sourceUrl: 'https://sounds.example.org/boom',
        license: 'CC-BY-4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        changes: 'converted and normalised',
        required: true,
      },
    ]);
  });

  it('puts the credits the licence demands first; each group by title, a sound without one by its id', () => {
    const credits = soundCredits(
      manifestWith([
        audio('aud-1', { title: 'whoosh', license: 'CC0-1.0' }),
        audio('aud-2', { title: 'Zap', license: 'CC-BY-4.0', required: true }),
        audio('aud-3', { title: 'Bang', license: 'CC0-1.0' }),
        audio('aud-4', { title: 'alarm', license: 'CC-BY-3.0', required: true }),
        audio('aud-5', { author: 'Nameless' }),
        audio('aud-6', { title: 'Zap', license: 'CC-BY-4.0', required: true }),
      ])
    );
    expect(credits.map((c) => `${c.required ? '!' : ' '}${c.title || c.id}`)).toEqual(['!alarm', '!Zap', '!Zap', ' aud-5', ' Bang', ' whoosh']);
    expect(credits.filter((c) => c.title === 'Zap').map((c) => c.id)).toEqual(['aud-2', 'aud-6']);
  });

  it('only `required: true` makes a credit a required one', () => {
    const credits = soundCredits(manifestWith([audio('a', { title: 'A', required: 'yes' }), audio('b', { title: 'B', required: 1 }), audio('c', { title: 'C', required: true })]));
    expect(credits.map((c) => [c.id, c.required])).toEqual([['c', true], ['a', false], ['b', false]]);
  });

  it('names a sound once, however often the catalog lists its id', () => {
    const credits = soundCredits(manifestWith([audio('aud-1', { title: 'First' }), audio('aud-1', { title: 'Second' })]));
    expect(credits.map((c) => c.title)).toEqual(['First']);
  });

  it('keeps every text on one line, trimmed and of bounded length', () => {
    const [credit] = soundCredits(
      manifestWith([audio('aud-1', { title: '  Door\n\tslam \u0007 ', author: 'x'.repeat(300), license: 'L'.repeat(60), changes: ' a\r\nb ' })])
    );
    expect(credit.title).toBe('Door slam');
    expect(credit.author.length).toBe(200);
    expect(credit.license.length).toBe(40);
    expect(credit.changes).toBe('a b');
  });

  it('takes a field that is not a text as unsaid', () => {
    const [credit] = soundCredits(manifestWith([audio('aud-1', { title: 'T', author: 5, source: { href: 'https://x.example' }, license: ['CC0'], licenseUrl: 7, changes: null })]));
    expect(credit).toEqual({ id: 'aud-1', title: 'T', author: '', source: '', sourceUrl: null, license: '', licenseUrl: null, changes: '', required: false });
  });

  it('makes a link only of an http(s) address: any other source stays text, any other licence address is dropped', () => {
    const credits = soundCredits(
      manifestWith([
        audio('a', { title: 'A', source: 'javascript:alert(1)', licenseUrl: 'javascript:alert(2)' }),
        audio('b', { title: 'B', source: 'Sound library CD 3', licenseUrl: 'data:text/html,<script>alert(1)</script>' }),
        audio('c', { title: 'C', source: 'HTTPS://Example.org/c', licenseUrl: 'http://example.org/licence' }),
        audio('d', { title: 'D', source: '//example.org/d', licenseUrl: 'ftp://example.org/licence' }),
        audio('e', { title: 'E', source: ' https://example.org/e ', licenseUrl: 'vbscript:msgbox(1)' }),
      ])
    );
    expect(credits.map((c) => [c.source, c.sourceUrl, c.licenseUrl])).toEqual([
      ['javascript:alert(1)', null, null],
      ['Sound library CD 3', null, null],
      ['HTTPS://Example.org/c', 'HTTPS://Example.org/c', 'http://example.org/licence'],
      ['//example.org/d', null, null],
      ['https://example.org/e', 'https://example.org/e', null],
    ]);
  });

  it('is empty for a work without such sounds and for anything that is no manifest', () => {
    expect(soundCredits(manifestWith([audio('quiet')]))).toEqual([]);
    expect(soundCredits(manifestWith('not a list'))).toEqual([]);
    expect(soundCredits({} as PanelWaveManifest)).toEqual([]);
    expect(soundCredits(null)).toEqual([]);
    expect(soundCredits(undefined)).toEqual([]);
  });
});

describe('webAddress', () => {
  it('accepts http and https addresses only', () => {
    expect(webAddress('https://example.org/a')).toBe('https://example.org/a');
    expect(webAddress('http://example.org')).toBe('http://example.org');
    for (const other of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'mailto:a@example.org', 'example.org', '/sounds/a', 'https://', 'https:///x', '', null, undefined, 7]) {
      expect(webAddress(other)).withContext(String(other)).toBeNull();
    }
  });

  it('does not let a line break hide another scheme behind an address', () => {
    expect(webAddress('javascript:alert(1)//\nhttps://example.org')).toBeNull();
  });
});

describe('voiceCredits (format 1.19 meta.voice_credits)', () => {
  const manifest = {
    assets: { catalog: [audio('aud-zap', { title: 'Zap', license: 'CC0-1.0' })] },
    meta: {
      voice_credits: [
        { name: 'Hamburg Harbour', owner: '@HarbourReads (YouTube)', url: 'https://www.youtube.com/@HarbourReads', library: 'ElevenLabs Voice Library' },
        { name: 'Anna', url: 'javascript:alert(1)', locales: ['de-DE'] },
        { name: 'Hamburg Harbour', owner: '@HarbourReads (YouTube)', url: 'https://www.youtube.com/@HarbourReads', library: 'ElevenLabs Voice Library' },
        { name: ' ' },
        null,
      ],
    },
  } as unknown as PanelWaveManifest;

  it('lists each library voice once, after the sounds: name, who shared it, their page, the library', () => {
    expect(soundCredits(manifest).map((c) => c.id)).toEqual(['aud-zap', 'voice#1', 'voice#2']);
    expect(voiceCredits(manifest)[0]).toEqual({
      id: 'voice#1',
      title: 'Hamburg Harbour',
      author: '@HarbourReads (YouTube)',
      source: 'https://www.youtube.com/@HarbourReads',
      sourceUrl: 'https://www.youtube.com/@HarbourReads',
      license: '',
      licenseUrl: null,
      changes: '',
      required: false,
      library: 'ElevenLabs Voice Library',
    });
  });

  it('never links a page that is no web address, and says "" for a library that is not named', () => {
    const anna = voiceCredits(manifest)[1];
    expect(anna.sourceUrl).toBeNull();
    expect(anna.library).toBe('');
    expect(soundCredits(manifestWith([audio('a', { title: 'A' })]))[0].library).toBeUndefined();
  });
});

describe('licenseLabel', () => {
  it('writes Creative Commons identifiers as readers know them, anything else as written', () => {
    expect(licenseLabel('CC-BY-4.0')).toBe('CC BY 4.0');
    expect(licenseLabel('cc-by-3.0')).toBe('CC BY 3.0');
    expect(licenseLabel('CC0-1.0')).toBe('CC0 1.0');
    expect(licenseLabel('CC-BY-SA-4.0')).toBe('CC-BY-SA-4.0');
    expect(licenseLabel('Pixabay Content License')).toBe('Pixabay Content License');
    expect(licenseLabel('')).toBe('');
  });
});

describe('addressLabel', () => {
  it('drops the scheme and a trailing slash, and shortens a long address', () => {
    expect(addressLabel('https://sounds.example.org/jane/zap/')).toBe('sounds.example.org/jane/zap');
    expect(addressLabel('http://example.org')).toBe('example.org');
    const long = addressLabel('https://example.org/' + 'a'.repeat(100));
    expect(long.length).toBe(60);
    expect(long.endsWith('…')).toBeTrue();
  });
});
