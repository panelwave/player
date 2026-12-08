import { StageKeepAwake } from './stage-keep-awake.service';

describe('StageKeepAwake', () => {
  let keepAwake: StageKeepAwake;
  let requests: number;
  let released: number;
  let original: PropertyDescriptor | undefined;

  beforeEach(() => {
    requests = 0;
    released = 0;
    original = Object.getOwnPropertyDescriptor(navigator, 'wakeLock');
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: () => {
          requests++;
          return Promise.resolve({ release: () => ((released += 1), Promise.resolve()) });
        },
      },
    });
    keepAwake = new StageKeepAwake();
  });

  afterEach(() => {
    keepAwake.stop();
    if (original) Object.defineProperty(navigator, 'wakeLock', original);
    else delete (navigator as unknown as Record<string, unknown>)['wakeLock'];
  });

  it('holds a wake lock while the reading runs and lets it go after', async () => {
    keepAwake.start();
    await Promise.resolve();
    await Promise.resolve();
    expect(requests).toBe(1);
    expect(keepAwake.screenLocked).toBeTrue();
    keepAwake.stop();
    expect(released).toBe(1);
    expect(keepAwake.screenLocked).toBeFalse();
  });

  it('asks before the page is left mid-reading, not after', () => {
    // A real beforeunload on the window would trip Karma's own reload guard: call the listener itself.
    const added = spyOn(window, 'addEventListener').and.callThrough();
    const removed = spyOn(window, 'removeEventListener').and.callThrough();
    keepAwake.start();
    const call = added.calls.all().find((c) => c.args[0] === 'beforeunload');
    expect(call).toBeDefined();
    const listener = call!.args[1] as (event: BeforeUnloadEvent) => void;
    const event = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    listener(event);
    expect(event.defaultPrevented).toBeTrue();
    keepAwake.stop();
    expect(removed).toHaveBeenCalledWith('beforeunload', listener);
    const after = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    listener(after); // a listener left behind still asks nothing once the reading is over
    expect(after.defaultPrevented).toBeFalse();
  });

  it('runs where the browser has no wake lock', () => {
    delete (navigator as unknown as Record<string, unknown>)['wakeLock'];
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined });
    expect(() => keepAwake.start()).not.toThrow();
    expect(keepAwake.active).toBeTrue();
  });
});
