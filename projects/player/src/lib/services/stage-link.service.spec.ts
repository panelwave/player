import { TestBed } from '@angular/core/testing';
import { StageLink, STAGE_LINK_WINDOW } from './stage-link.service';
import { STAGE_LINK_HEARTBEAT_MS, STAGE_LINK_LOST_MS, STAGE_LINK_VERSION, type StageCommand, type StageLinkState } from '../utils/stage-link';

/** A window as the link sees it: listeners it can call, `open`, an opener, its place. */
interface FakeWindow {
  location: { href: string; origin: string; protocol: string };
  opener: unknown;
  top: unknown;
  self: unknown;
  open: jasmine.Spy;
  getScreenDetails?: () => Promise<unknown>;
  addEventListener(type: string, listener: (event: MessageEvent) => void): void;
  removeEventListener(type: string, listener: (event: MessageEvent) => void): void;
  /** A message arrives (from `source`, at `origin`). */
  deliver(data: unknown, source: unknown, origin?: string): void;
  listeners: Set<(event: MessageEvent) => void>;
}

/** The other window, as a reference: what it was sent, whether it is closed. */
interface Partner {
  closed: boolean;
  postMessage: jasmine.Spy;
  moveTo: jasmine.Spy;
  resizeTo: jasmine.Spy;
}

function fakeWindow(href = 'https://read.panelwave.org/team/work?stage=1', opener: unknown = null): FakeWindow {
  const url = new URL(href);
  const listeners = new Set<(event: MessageEvent) => void>();
  const win: FakeWindow = {
    location: { href, origin: url.protocol === 'file:' ? 'null' : url.origin, protocol: url.protocol },
    opener,
    top: null,
    self: null,
    open: jasmine.createSpy('open'),
    addEventListener: (_type, listener) => listeners.add(listener),
    removeEventListener: (_type, listener) => listeners.delete(listener),
    deliver: (data, source, origin = win.location.origin) => {
      for (const listener of [...listeners]) listener({ data, source, origin } as MessageEvent);
    },
    listeners,
  };
  win.top = win;
  win.self = win;
  return win;
}

function partner(): Partner {
  return {
    closed: false,
    postMessage: jasmine.createSpy('postMessage'),
    moveTo: jasmine.createSpy('moveTo'),
    resizeTo: jasmine.createSpy('resizeTo'),
  };
}

const state = (patch: Partial<StageLinkState> = {}): StageLinkState => ({
  phase: 'reading',
  steps: [{ kind: 'panel', chapterId: 'c1', panelId: 'p1' }],
  mode: 'panels',
  index: 0,
  position: { kind: 'panel', chapterId: 'c1', panelId: 'p1' },
  live: {
    balloons: false,
    sfxLettering: true,
    descriptions: false,
    musicMuted: false,
    allMuted: false,
    musicVolume: 1,
    sfxVolume: 1,
    curtain: false,
    cover: false,
    waiting: false,
    autoplay: false,
  },
  audio: 'armed',
  progress: null,
  choices: [],
  blocked: false,
  fullscreen: true,
  startedAt: 1000,
  ...patch,
});

describe('StageLink (two windows)', () => {
  let win: FakeWindow;
  let link: StageLink;
  let seq: number;
  let now: number;

  /** A message of the protocol from another window. */
  const msg = (body: Record<string, unknown>, from = 'other', workId = 'work-1') => ({
    v: STAGE_LINK_VERSION,
    from,
    seq: ++seq,
    workId,
    ...body,
  });
  const sent = (to: Partner) => to.postMessage.calls.allArgs().map(([message]) => message as Record<string, unknown>);

  const create = (w: FakeWindow): void => {
    win = w;
    TestBed.configureTestingModule({ providers: [StageLink, { provide: STAGE_LINK_WINDOW, useValue: w }] });
    link = TestBed.inject(StageLink);
    now = 50_000;
    link.now = () => now;
  };

  beforeEach(() => {
    seq = 0;
    jasmine.clock().install();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    jasmine.clock().uninstall();
  });

  it('the stage says hello to its console and hears its commands', () => {
    create(fakeWindow());
    const console = partner();
    const commands: StageCommand[] = [];
    link.commands$.subscribe((command) => commands.push(command));
    link.connect('stage', 'work-1', console as unknown as Window);
    expect(link.status).toBe('waiting');
    expect(console.postMessage).toHaveBeenCalledWith(
      { v: STAGE_LINK_VERSION, from: link.id, seq: 1, workId: 'work-1', t: 'hello', role: 'stage' },
      'https://read.panelwave.org'
    );

    win.deliver(msg({ t: 'cmd', command: { cmd: 'next' } }), console);
    expect(link.status).toBe('connected');
    expect(commands).toEqual([{ cmd: 'next' }]);

    link.publish(state());
    expect(sent(console).pop()).toEqual(jasmine.objectContaining({ t: 'state', state: jasmine.objectContaining({ index: 0 }) }));
    expect(link.send({ cmd: 'next' })).toBeFalse(); // the stage does not command
  });

  it('the console hears the state and sends commands; the stage answers its hello', () => {
    create(fakeWindow());
    const stage = partner();
    const states: (StageLinkState | null)[] = [];
    const hellos: number[] = [];
    link.state$.subscribe((s) => states.push(s));
    link.hello$.subscribe(() => hellos.push(1));
    link.connect('presenter', 'work-1', stage as unknown as Window);
    win.deliver(msg({ t: 'hello', role: 'stage' }), stage);
    expect(hellos).toEqual([]); // only the stage answers a hello (with its state)
    win.deliver(msg({ t: 'state', state: state({ index: 4 }) }), stage);
    expect(states.pop()?.index).toBe(4);
    expect(link.send({ cmd: 'page', n: 3 })).toBeTrue();
    expect(sent(stage).pop()).toEqual(jasmine.objectContaining({ t: 'cmd', command: { cmd: 'page', n: 3 } }));
    link.publish(state()); // the console does not report
    expect(sent(stage).filter((m) => m['t'] === 'state')).toEqual([]);
  });

  it('a hello from the console asks the stage for its state', () => {
    create(fakeWindow());
    const console = partner();
    let hellos = 0;
    link.hello$.subscribe(() => hellos++);
    link.connect('stage', 'work-1', console as unknown as Window);
    win.deliver(msg({ t: 'hello', role: 'presenter' }), console);
    expect(hellos).toBe(1);
  });

  it('listens only to its partner, its origin, its work and the other role, once per message', () => {
    create(fakeWindow());
    const console = partner();
    const commands: StageCommand[] = [];
    link.commands$.subscribe((command) => commands.push(command));
    link.connect('stage', 'work-1', console as unknown as Window);
    const next = { t: 'cmd', command: { cmd: 'next' } };
    win.deliver(msg(next), partner()); // another window
    win.deliver(msg(next), console, 'https://evil.test'); // another origin
    win.deliver(msg(next, 'other', 'work-2'), console); // another work
    win.deliver(msg({ t: 'state', state: state() }), console); // a state is from a stage
    win.deliver(msg(next, link.id), console); // our own
    win.deliver({ type: 'pw:hello' }, console); // the embed protocol
    expect(commands).toEqual([]);
    const once = msg(next);
    win.deliver(once, console);
    win.deliver(once, console); // seen already
    win.deliver({ ...once, seq: once.seq - 1 }, console); // older
    expect(commands.length).toBe(1);
    expect(link.status).toBe('connected');
  });

  it('file:// pages (the offline package): the opaque origin, messages to any', () => {
    create(fakeWindow('file:///D:/reading/index.html?stage=1'));
    const console = partner();
    const commands: StageCommand[] = [];
    link.commands$.subscribe((command) => commands.push(command));
    link.connect('stage', 'work-1', console as unknown as Window);
    expect(console.postMessage.calls.mostRecent().args[1]).toBe('*');
    win.deliver(msg({ t: 'cmd', command: { cmd: 'end' } }), console, 'null');
    expect(commands).toEqual([{ cmd: 'end' }]);
  });

  it('heartbeat: a ping each second; silence, a closed window or bye lose the partner, its voice brings it back', () => {
    create(fakeWindow());
    const stage = partner();
    const statuses: string[] = [];
    link.status$.subscribe((s) => statuses.push(s));
    link.connect('presenter', 'work-1', stage as unknown as Window);
    win.deliver(msg({ t: 'ping', role: 'stage' }), stage);

    jasmine.clock().tick(STAGE_LINK_HEARTBEAT_MS);
    expect(sent(stage).pop()).toEqual(jasmine.objectContaining({ t: 'ping', role: 'presenter' }));
    now += STAGE_LINK_LOST_MS + 1;
    jasmine.clock().tick(STAGE_LINK_HEARTBEAT_MS);
    expect(link.status).toBe('lost');

    win.deliver(msg({ t: 'ping', role: 'stage' }), stage);
    expect(link.status).toBe('connected');
    stage.closed = true;
    jasmine.clock().tick(STAGE_LINK_HEARTBEAT_MS);
    expect(link.status).toBe('lost');

    stage.closed = false;
    win.deliver(msg({ t: 'ping', role: 'stage' }), stage);
    win.deliver(msg({ t: 'bye', role: 'stage' }), stage);
    expect(link.status).toBe('lost');
    expect(statuses).toEqual(['off', 'waiting', 'connected', 'lost', 'connected', 'lost', 'connected', 'lost']);
  });

  it('waiting: the console waits for a slow stage window; a stage without its console goes on alone', () => {
    create(fakeWindow());
    const stage = partner();
    link.connect('presenter', 'work-1', stage as unknown as Window);
    now += 60_000;
    jasmine.clock().tick(STAGE_LINK_HEARTBEAT_MS);
    expect(link.status).toBe('waiting'); // the stage window may still be loading
    stage.closed = true;
    jasmine.clock().tick(STAGE_LINK_HEARTBEAT_MS);
    expect(link.status).toBe('lost');

    TestBed.resetTestingModule();
    create(fakeWindow());
    link.connect('stage', 'work-1', partner() as unknown as Window);
    now += STAGE_LINK_LOST_MS + 1;
    jasmine.clock().tick(STAGE_LINK_HEARTBEAT_MS);
    expect(link.status).toBe('lost');
  });

  it('a console whose stage window closed takes the stage that speaks to it (the stage was opened again)', () => {
    create(fakeWindow());
    const first = partner();
    const states: (StageLinkState | null)[] = [];
    link.state$.subscribe((s) => states.push(s));
    link.connect('presenter', 'work-1', first as unknown as Window);
    const second = partner();
    win.deliver(msg({ t: 'state', state: state({ index: 1 }) }, 'second'), second);
    expect(states.pop()).toBeNull(); // the first stage still stands
    first.closed = true;
    win.deliver(msg({ t: 'state', state: state({ index: 2 }) }, 'second'), second);
    expect(states.pop()?.index).toBe(2);
    link.send({ cmd: 'next' });
    expect(sent(second).pop()).toEqual(jasmine.objectContaining({ t: 'cmd' }));
  });

  it('a reloaded console (a single window watching) is found by its stage and becomes the console again', () => {
    create(fakeWindow());
    const stage = partner();
    let found = 0;
    link.found$.subscribe(() => found++);
    link.watch('work-1');
    expect(link.status).toBe('off');
    expect(link.linkedAs).toBeNull();
    expect(link.send({ cmd: 'next' })).toBeFalse();
    win.deliver(msg({ t: 'ping', role: 'presenter' }), stage); // not a stage
    expect(found).toBe(0);
    win.deliver(msg({ t: 'ping', role: 'stage' }), stage);
    expect(found).toBe(1);
    expect(link.status).toBe('connected');
    expect(link.linkedAs).toBe('presenter');
    expect(sent(stage).pop()).toEqual(jasmine.objectContaining({ t: 'hello', role: 'presenter' }));
    jasmine.clock().tick(STAGE_LINK_HEARTBEAT_MS);
    expect(sent(stage).pop()).toEqual(jasmine.objectContaining({ t: 'ping', role: 'presenter' }));
  });

  it('disconnect says bye and stops listening', () => {
    create(fakeWindow());
    const console = partner();
    link.connect('stage', 'work-1', console as unknown as Window);
    link.disconnect();
    expect(sent(console).pop()).toEqual(jasmine.objectContaining({ t: 'bye', role: 'stage' }));
    expect(win.listeners.size).toBe(0);
    expect(link.status).toBe('off');
    jasmine.clock().tick(STAGE_LINK_HEARTBEAT_MS * 3);
    expect(sent(console).filter((m) => m['t'] === 'ping')).toEqual([]);
  });

  describe('opening the stage window', () => {
    it('opens this page in the stage role as a pop-up named pw-stage; null when the browser blocks it', () => {
      create(fakeWindow('https://read.panelwave.org/team/work?stage=1&panel=p2'));
      const opened = partner();
      win.open.and.returnValue(opened);
      expect(link.available).toBeTrue();
      expect(link.openStage()).toBe(opened as unknown as Window);
      expect(win.open).toHaveBeenCalledWith(
        'https://read.panelwave.org/team/work?stage=1&panel=p2&role=stage',
        'pw-stage',
        'popup'
      );
      win.open.and.returnValue(null);
      expect(link.openStage()).toBeNull();
    });

    it('not from a frame (the CMS preview): there is no address of its own to open', () => {
      const framed = fakeWindow();
      framed.top = {};
      create(framed);
      expect(link.available).toBeFalse();
      expect(link.openStage()).toBeNull();
      expect(framed.open).not.toHaveBeenCalled();
    });

    it('places the stage window on the other screen where the Window Management API allows it', async () => {
      const laptop = { availLeft: 0, availTop: 0, availWidth: 1440, availHeight: 900 };
      const projector = { availLeft: 1440, availTop: 0, availWidth: 1920, availHeight: 1080 };
      const w = fakeWindow();
      w.getScreenDetails = () => Promise.resolve({ screens: [laptop, projector], currentScreen: laptop });
      create(w);
      const stage = partner();
      expect(await link.placeStage(stage as unknown as Window)).toBe('other-screen');
      expect(stage.moveTo).toHaveBeenCalledWith(1440, 0);
      expect(stage.resizeTo).toHaveBeenCalledWith(1920, 1080);

      w.getScreenDetails = () => Promise.resolve({ screens: [laptop], currentScreen: laptop });
      expect(await link.placeStage(partner() as unknown as Window)).toBe('one-screen');
      w.getScreenDetails = () => Promise.reject(new DOMException('denied', 'NotAllowedError'));
      expect(await link.placeStage(partner() as unknown as Window)).toBe('manual');
      delete w.getScreenDetails;
      expect(await link.placeStage(partner() as unknown as Window)).toBe('manual');
    });
  });
});
