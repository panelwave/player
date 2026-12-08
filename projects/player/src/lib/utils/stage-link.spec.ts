import {
  STAGE_LINK_VERSION,
  parseStageCommand,
  parseStageLinkMessage,
  stageWindowFeatures,
  stageWindowUrl,
} from './stage-link';

const envelope = { v: STAGE_LINK_VERSION as typeof STAGE_LINK_VERSION, from: 'w-1', seq: 3, workId: 'work-1' };

describe('stage link protocol (two windows)', () => {
  describe('parseStageCommand', () => {
    it('takes the commands of version 1', () => {
      for (const cmd of ['start', 'next', 'previous', 'home', 'end', 'stepMode', 'fullscreen'] as const) {
        expect(parseStageCommand({ cmd })).toEqual({ cmd });
      }
      expect(parseStageCommand({ cmd: 'page', n: 7 })).toEqual({ cmd: 'page', n: 7 });
      expect(parseStageCommand({ cmd: 'choose', n: 2 })).toEqual({ cmd: 'choose', n: 2 });
      expect(parseStageCommand({ cmd: 'step', index: 0 })).toEqual({ cmd: 'step', index: 0 });
      expect(parseStageCommand({ cmd: 'toggle', key: 'curtain' })).toEqual({ cmd: 'toggle', key: 'curtain' });
      expect(parseStageCommand({ cmd: 'volume', music: 0.4 })).toEqual({ cmd: 'volume', music: 0.4 });
      expect(parseStageCommand({ cmd: 'volume', sfx: 0, music: 1 })).toEqual({ cmd: 'volume', music: 1, sfx: 0 });
    });

    it('drops what it does not know, and values out of range', () => {
      expect(parseStageCommand(null)).toBeNull();
      expect(parseStageCommand('next')).toBeNull();
      expect(parseStageCommand({ cmd: 'reload' })).toBeNull();
      expect(parseStageCommand({ cmd: 'page', n: 0 })).toBeNull();
      expect(parseStageCommand({ cmd: 'page', n: 1.5 })).toBeNull();
      expect(parseStageCommand({ cmd: 'choose' })).toBeNull();
      expect(parseStageCommand({ cmd: 'step', index: -1 })).toBeNull();
      expect(parseStageCommand({ cmd: 'toggle', key: 'waiting' })).toBeNull(); // not a presenter toggle
      expect(parseStageCommand({ cmd: 'volume' })).toBeNull();
      expect(parseStageCommand({ cmd: 'volume', music: 2 })).toBeNull();
      expect(parseStageCommand({ cmd: 'volume', music: 0.5, sfx: 'loud' })).toBeNull();
    });

    it('configure: the choices are checked as remembered ones are; a range start names one id', () => {
      expect(
        parseStageCommand({
          cmd: 'configure',
          choices: { steps: 'pages', motion: 'warp', loop: true, pageFormat: '<script>' },
          from: { pageId: 'pg-3', extra: 1 },
        })
      ).toEqual({ cmd: 'configure', choices: { steps: 'pages', loop: true }, from: { pageId: 'pg-3' } });
      expect(parseStageCommand({ cmd: 'configure', choices: {}, from: { pageId: '' } })).toEqual({ cmd: 'configure', choices: {} });
      expect(parseStageCommand({ cmd: 'configure' })).toBeNull();
    });
  });

  describe('parseStageLinkMessage', () => {
    it('reads the envelope and the four kinds of message', () => {
      expect(parseStageLinkMessage({ ...envelope, t: 'hello', role: 'stage' })).toEqual({ ...envelope, t: 'hello', role: 'stage' });
      expect(parseStageLinkMessage({ ...envelope, t: 'ping', role: 'presenter' })).toEqual({ ...envelope, t: 'ping', role: 'presenter' });
      expect(parseStageLinkMessage({ ...envelope, t: 'bye', role: 'stage' })).toEqual({ ...envelope, t: 'bye', role: 'stage' });
      expect(parseStageLinkMessage({ ...envelope, t: 'cmd', command: { cmd: 'next' } })).toEqual({
        ...envelope,
        t: 'cmd',
        command: { cmd: 'next' },
      });
      const state = { phase: 'reading', steps: [], live: {}, index: -1 };
      expect(parseStageLinkMessage({ ...envelope, t: 'state', state })).toEqual(
        jasmine.objectContaining({ t: 'state', state: jasmine.objectContaining({ phase: 'reading' }) })
      );
    });

    it('is not ours: another version, a broken envelope, an unknown kind or role, a bad command or state', () => {
      expect(parseStageLinkMessage(undefined)).toBeNull();
      expect(parseStageLinkMessage({ type: 'pw:hello' })).toBeNull(); // the embed protocol
      expect(parseStageLinkMessage({ ...envelope, v: 2, t: 'ping', role: 'stage' })).toBeNull();
      expect(parseStageLinkMessage({ ...envelope, from: '', t: 'ping', role: 'stage' })).toBeNull();
      expect(parseStageLinkMessage({ ...envelope, seq: -1, t: 'ping', role: 'stage' })).toBeNull();
      expect(parseStageLinkMessage({ ...envelope, workId: 4, t: 'ping', role: 'stage' })).toBeNull();
      expect(parseStageLinkMessage({ ...envelope, t: 'shout', role: 'stage' })).toBeNull();
      expect(parseStageLinkMessage({ ...envelope, t: 'hello', role: 'audience' })).toBeNull();
      expect(parseStageLinkMessage({ ...envelope, t: 'cmd', command: { cmd: 'eject' } })).toBeNull();
      expect(parseStageLinkMessage({ ...envelope, t: 'state', state: { steps: 'all' } })).toBeNull();
    });
  });

  describe('the stage window', () => {
    it('opens the page as it is, on stage, in the stage role', () => {
      expect(stageWindowUrl('https://read.panelwave.org/team/work?stage=1&steps=pages&panel=p4')).toBe(
        'https://read.panelwave.org/team/work?stage=1&steps=pages&panel=p4&role=stage'
      );
      expect(stageWindowUrl('file:///D:/reading/index.html')).toBe('file:///D:/reading/index.html?stage=1&role=stage');
      expect(stageWindowUrl('https://x.test/?role=presenter')).toBe('https://x.test/?role=stage&stage=1');
      expect(stageWindowUrl('not a url')).toBe('');
    });

    it('is a pop-up, filling the other screen when one is given', () => {
      expect(stageWindowFeatures()).toBe('popup');
      expect(stageWindowFeatures({ left: 1920.4, top: 0, width: 1280, height: 720 })).toBe(
        'popup,left=1920,top=0,width=1280,height=720'
      );
    });
  });
});
