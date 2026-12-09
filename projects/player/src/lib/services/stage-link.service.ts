/**
 * `StageLink` — the channel between the two windows of a live reading
 * (concept §10.4): the presenter console on the laptop and the stage on the
 * projector. Provided by `pw-stage-show`; part of the stage chunk.
 *
 * Messages go by `postMessage` on the window reference only: the console
 * opened the stage window (`openStage`), the stage talks to `window.opener`.
 * Both references outlive a reload of the other window, so a reloaded stage
 * is the same window to the console, and a reloaded console — which comes
 * back as a single window and `watch`es — learns its stage from the stage's
 * next message (`event.source`) and turns into the console again (`found$`).
 * No `BroadcastChannel`: WebKit does not deliver it between `file://`
 * windows (the offline package), and the window reference covers the
 * reloads anyway (measured 2026-12-08).
 *
 * A message counts when it parses (`parseStageLinkMessage`), comes from this
 * page's origin (`file://` pages: the opaque origin `null`) and from the
 * partner window, names the same work, comes from the other role, and is
 * newer than the last one from its sender. Both sides say they are there
 * every second; silence of four seconds, a closed window or a `bye` make the
 * partner lost — the stage then goes on with its own input.
 */
import { DestroyRef, Injectable, InjectionToken, NgZone, inject } from '@angular/core';
import { BehaviorSubject, Subject, type Observable } from 'rxjs';
import {
  STAGE_LINK_HEARTBEAT_MS,
  STAGE_LINK_LOST_MS,
  STAGE_LINK_VERSION,
  STAGE_WINDOW_NAME,
  parseStageLinkMessage,
  stageWindowFeatures,
  stageWindowUrl,
  type StageCommand,
  type StageLinkMessage,
  type StageLinkRole,
  type StageLinkState,
  type StageLinkStatus,
} from '../utils/stage-link';

/** The window the link lives in (tests give a stand-in). */
export const STAGE_LINK_WINDOW = new InjectionToken<Window | null>('STAGE_LINK_WINDOW', {
  factory: () => (typeof window === 'undefined' ? null : window),
});

/**
 * Where the stage window went: onto another screen (Window Management API),
 * nowhere because only one screen is connected, or the presenter drags it.
 */
export type StageWindowPlacement = 'other-screen' | 'one-screen' | 'manual';

/** The parts of the Window Management API the link uses (not in the DOM typings yet). */
interface ScreenLike {
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
  left?: number;
  top?: number;
}
interface ScreenDetailsLike {
  screens: readonly ScreenLike[];
  currentScreen: ScreenLike;
}

type Body =
  | { t: 'hello' | 'ping' | 'bye'; role: StageLinkRole }
  | { t: 'cmd'; command: StageCommand }
  | { t: 'state'; state: StageLinkState };

function randomId(): string {
  const crypto = (globalThis as { crypto?: Crypto }).crypto;
  if (crypto?.randomUUID) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

@Injectable()
export class StageLink {
  private readonly win = inject(STAGE_LINK_WINDOW);
  private readonly zone = inject(NgZone);

  /** This window's id on the link (a reloaded window is a new sender). */
  readonly id = randomId();
  private role: StageLinkRole | null = null;
  /** A single window listening for a stage that still takes it as its console. */
  private watching = false;
  private workId = '';
  private partner: Window | null = null;
  private seq = 0;
  private lastHeard = 0;
  private readonly lastSeq = new Map<string, number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private listening = false;

  private readonly statusSubject = new BehaviorSubject<StageLinkStatus>('off');
  private readonly stateSubject = new BehaviorSubject<StageLinkState | null>(null);
  private readonly commandSubject = new Subject<StageCommand>();
  private readonly helloSubject = new Subject<void>();
  private readonly foundSubject = new Subject<void>();
  private readonly tickSubject = new Subject<void>();

  /** The console's view of the link: off, waiting for the stage, connected, lost. */
  readonly status$: Observable<StageLinkStatus> = this.statusSubject.asObservable();
  /** What the stage reports (console). */
  readonly state$: Observable<StageLinkState | null> = this.stateSubject.asObservable();
  /** What the console asks (stage). */
  readonly commands$: Observable<StageCommand> = this.commandSubject.asObservable();
  /** The partner said hello — a new or reloaded window: the stage answers with its state. */
  readonly hello$: Observable<void> = this.helloSubject.asObservable();
  /** A stage spoke to this watching single window: it is that stage's console again. */
  readonly found$: Observable<void> = this.foundSubject.asObservable();
  /** Every heartbeat while linked. */
  readonly tick$: Observable<void> = this.tickSubject.asObservable();

  /** Clock for the lost-partner check (tests replace it). */
  now: () => number = () => Date.now();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.disconnect());
  }

  get status(): StageLinkStatus {
    return this.statusSubject.value;
  }

  get state(): StageLinkState | null {
    return this.stateSubject.value;
  }

  /** This window's role on the link (null: not linked, or only watching). */
  get linkedAs(): StageLinkRole | null {
    return this.watching ? null : this.role;
  }

  /**
   * Two windows are possible here: a window of its own (not a frame — the
   * CMS preview frame has no address the stage window could open) that can
   * open windows.
   */
  get available(): boolean {
    const win = this.win;
    if (!win || typeof win.open !== 'function') return false;
    try {
      return win.top === win.self;
    } catch {
      return false; // a cross-origin parent
    }
  }

  /** The window that opened this one (a stage's console), if any. */
  get opener(): Window | null {
    try {
      return (this.win?.opener as Window | null) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Open the stage window: this page in the stage role. Call it in the click
   * that asks for it (browsers allow pop-ups only then). Null when the
   * browser blocked it.
   */
  openStage(): Window | null {
    const win = this.win;
    if (!win || !this.available) return null;
    const url = stageWindowUrl(win.location.href);
    if (!url) return null;
    try {
      return win.open(url, STAGE_WINDOW_NAME, stageWindowFeatures()) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Move the stage window onto another screen (Window Management API,
   * Chromium; asks once for permission). Elsewhere, and when the permission
   * is refused, the presenter drags it (`manual`).
   */
  async placeStage(stage: Window): Promise<StageWindowPlacement> {
    const win = this.win as (Window & { getScreenDetails?: () => Promise<ScreenDetailsLike> }) | null;
    if (!win || typeof win.getScreenDetails !== 'function') return 'manual';
    try {
      const details = await win.getScreenDetails();
      const current = details.currentScreen;
      const other = details.screens.find(
        (screen) => screen !== current && (screen.availLeft !== current.availLeft || screen.availTop !== current.availTop)
      );
      if (!other) return 'one-screen';
      stage.moveTo(other.availLeft, other.availTop);
      stage.resizeTo(other.availWidth, other.availHeight);
      return 'other-screen';
    } catch {
      return 'manual';
    }
  }

  /**
   * Go on the link as `role` for a work, talking to `partner` (the console:
   * the stage window it opened; the stage: `window.opener`).
   */
  connect(role: StageLinkRole, workId: string, partner: Window | null): void {
    this.role = role;
    this.watching = false;
    this.workId = workId;
    this.partner = partner;
    this.lastHeard = this.now();
    this.listen();
    this.setStatus('waiting');
    this.post({ t: 'hello', role });
    this.startHeartbeat();
  }

  /**
   * A single window listens for a stage window that still takes it as its
   * console (this window was the console and was reloaded). On the stage's
   * first message it is the console again (`found$`).
   */
  watch(workId: string): void {
    if (!this.win) return;
    this.role = 'presenter';
    this.watching = true;
    this.workId = workId;
    this.partner = null;
    this.listen();
    this.setStatus('off');
  }

  /** Leave the link (says `bye` to the partner). */
  disconnect(): void {
    if (this.role && !this.watching) this.post({ t: 'bye', role: this.role });
    this.stopHeartbeat();
    if (this.listening) this.win?.removeEventListener('message', this.onMessage);
    this.listening = false;
    this.role = null;
    this.watching = false;
    this.partner = null;
    this.setStatus('off');
    this.stateSubject.next(null);
  }

  /** Console: ask the stage to do something. False when there is no stage to ask. */
  send(command: StageCommand): boolean {
    if (this.role !== 'presenter' || this.watching) return false;
    return this.post({ t: 'cmd', command });
  }

  /** Stage: report the state to the console. */
  publish(state: StageLinkState): void {
    if (this.role === 'stage') this.post({ t: 'state', state });
  }

  private post(body: Body): boolean {
    const partner = this.partner;
    if (!partner || partner.closed) return false;
    const message = { v: STAGE_LINK_VERSION, from: this.id, seq: ++this.seq, workId: this.workId, ...body };
    try {
      partner.postMessage(message, this.targetOrigin());
      return true;
    } catch {
      return false;
    }
  }

  /** This page's origin; `*` for `file://` pages (an opaque origin cannot be named). */
  private targetOrigin(): string {
    const location = this.win?.location;
    if (!location || location.protocol === 'file:' || !location.origin || location.origin === 'null') return '*';
    return location.origin;
  }

  private sameOrigin(origin: string): boolean {
    const location = this.win?.location;
    if (!location) return false;
    if (location.protocol === 'file:') return origin === 'null' || origin === 'file://';
    return origin === location.origin;
  }

  private listen(): void {
    if (this.listening || !this.win) return;
    this.win.addEventListener('message', this.onMessage);
    this.listening = true;
  }

  private readonly onMessage = (event: MessageEvent): void => {
    if (!this.role) return;
    const message = parseStageLinkMessage(event.data);
    if (!message || message.from === this.id || message.workId !== this.workId) return;
    if (!this.sameOrigin(event.origin)) return;
    const source = event.source as Window | null;
    if (!source || roleOf(message) === this.role) return;
    // The stage listens to its console only; a console to its stage — or,
    // reloaded or with its stage closed, to the stage that speaks to it.
    if (source !== this.partner) {
      if (this.role === 'stage') return;
      if (this.partner && !this.partner.closed) return;
    }
    const last = this.lastSeq.get(message.from) ?? -1;
    if (message.seq <= last) return; // seen already
    this.lastSeq.set(message.from, message.seq);
    this.partner = source;
    this.lastHeard = this.now();

    if (message.t === 'bye') {
      this.setStatus('lost');
      return;
    }
    const found = this.watching;
    if (found) {
      this.watching = false;
      this.startHeartbeat();
    }
    this.setStatus('connected');
    if (found) {
      this.post({ t: 'hello', role: 'presenter' }); // the stage answers with its state
      this.foundSubject.next();
    }
    switch (message.t) {
      case 'hello':
        if (this.role === 'stage') this.helloSubject.next();
        break;
      case 'cmd':
        if (this.role === 'stage') this.commandSubject.next(message.command);
        break;
      case 'state':
        if (this.role === 'presenter') this.stateSubject.next(message.state);
        break;
      default:
        break;
    }
  };

  private startHeartbeat(): void {
    this.stopHeartbeat();
    // Outside the zone: a timer that runs for the whole reading would keep a zone app from ever being stable.
    this.timer = this.zone.runOutsideAngular(() => setInterval(() => this.beat(), STAGE_LINK_HEARTBEAT_MS));
  }

  private stopHeartbeat(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private beat(): void {
    if (!this.role || this.watching) return;
    const partner = this.partner;
    this.post({ t: 'ping', role: this.role });
    const status = this.statusSubject.value;
    const gone = !partner || partner.closed;
    const silent = this.now() - this.lastHeard > STAGE_LINK_LOST_MS;
    // A console waits for its stage window as long as it is open (it may still be loading the work);
    // a stage whose console does not answer goes on alone.
    const lost =
      (status === 'connected' && (gone || silent)) ||
      (status === 'waiting' && (gone || (this.role === 'stage' && silent)));
    if (lost) this.zone.run(() => this.setStatus('lost')); // the page shows it
    this.tickSubject.next();
  }

  private setStatus(status: StageLinkStatus): void {
    if (this.statusSubject.value !== status) this.statusSubject.next(status);
  }
}

/** The role a message comes from. */
function roleOf(message: StageLinkMessage): StageLinkRole {
  switch (message.t) {
    case 'cmd':
      return 'presenter';
    case 'state':
      return 'stage';
    default:
      return message.role;
  }
}
