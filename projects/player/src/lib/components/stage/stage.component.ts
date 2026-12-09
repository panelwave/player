/**
 * `pw-stage` — the player as a display for live readings (stage mode).
 *
 * What hosts put on the page. It is small on purpose: the show itself
 * (`pw-stage-show`: the shell on stage, start screen, input, curtain, cover
 * and end card) is a chunk of its own that `pw-stage` loads when it is
 * rendered (`loadStage()`), so a host that offers stage mode does not grow
 * the first download of every reader. Until the chunk is there the stage is
 * black; if it cannot be loaded, `error` fires.
 *
 * Inputs and outputs are the show's, passed through. See docs/STAGE_MODE.md.
 */
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  OnInit,
  ViewChild,
  ViewContainerRef,
  inject,
  input,
  inputBinding,
  output,
  outputBinding,
  type ComponentRef,
} from '@angular/core';
import type { EntitlementAdapter } from '../player-shell/player-shell.component';
import type { EntitlementSnapshot } from '../../entitlement/paywall-evaluator';
import type { LocaleCode, PanelWaveManifest } from '../../types';
import type { StageOptions } from '../../types/stage.types';
import type { PwThemeOverride } from '../../services/theme.service';
import type { PlayerLocation } from '../../utils/player-location';
import { loadStage } from '../../utils/stage-loader';
import type { StageShowComponent, StageStepEvent } from './stage-show.component';

@Component({
  selector: 'pw-stage',
  template: '<ng-container #slot></ng-container>',
  styles: [':host { display: block; position: relative; width: 100%; height: 100%; background: #000; color: #fff; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StageComponent implements OnInit {
  private readonly cdr = inject(ChangeDetectorRef);
  private destroyed = false;

  // ── Passed through to pw-stage-show (and on to pw-player-shell) ───────────
  readonly manifest = input<PanelWaveManifest>();
  readonly manifestUrl = input<string>();
  readonly locale = input<LocaleCode>('en-US');
  readonly entitlementAdapter = input<EntitlementAdapter>();
  readonly entitlementSnapshot = input<EntitlementSnapshot>();
  readonly entitlementEndpoint = input<string>();
  readonly readerToken = input<string>();
  readonly initialChapterId = input<string>();
  readonly initialPanelId = input<string>();
  readonly initialPageId = input<string>();
  readonly chapterScope = input<string>();
  readonly imageCacheBudgetMb = input<number>();
  readonly themeOverride = input<PwThemeOverride | null>();
  /** Stage options (`true` = all defaults). */
  readonly stage = input<StageOptions | boolean | null>(true);

  /** The shell is loaded: the start screen is up (or, without one, the reading runs). */
  readonly ready = output<void>();
  /** The presenter pressed Start: the story is on screen. */
  readonly stageStart = output<void>();
  /** Every step of the reading (position, index, total). */
  readonly stageStep = output<StageStepEvent>();
  /** The range is over: the end card is up. */
  readonly stageEnd = output<void>();
  /** The presenter asked to leave the show (`Escape`, twice during a reading). The host decides what follows. */
  readonly stageExit = output<void>();
  /** The reading position moved: hosts keep their address bar on it. */
  readonly locationChange = output<PlayerLocation>();
  /** The stage could not be loaded (its chunk), or the shell failed to load. */
  readonly error = output<Error>();

  @ViewChild('slot', { read: ViewContainerRef, static: true }) private slot!: ViewContainerRef;
  private ref: ComponentRef<StageShowComponent> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
  }

  /** The show, once its chunk is loaded (null before): its controller, start screen state and sound test. */
  get show(): StageShowComponent | null {
    return this.ref?.instance ?? null;
  }

  ngOnInit(): void {
    loadStage().then(
      (kit) => {
        if (this.destroyed) return;
        this.ref = this.slot.createComponent(kit.StageShowComponent, {
          bindings: [
            inputBinding('manifest', this.manifest),
            inputBinding('manifestUrl', this.manifestUrl),
            inputBinding('locale', this.locale),
            inputBinding('entitlementAdapter', this.entitlementAdapter),
            inputBinding('entitlementSnapshot', this.entitlementSnapshot),
            inputBinding('entitlementEndpoint', this.entitlementEndpoint),
            inputBinding('readerToken', this.readerToken),
            inputBinding('initialChapterId', this.initialChapterId),
            inputBinding('initialPanelId', this.initialPanelId),
            inputBinding('initialPageId', this.initialPageId),
            inputBinding('chapterScope', this.chapterScope),
            inputBinding('imageCacheBudgetMb', this.imageCacheBudgetMb),
            inputBinding('themeOverride', this.themeOverride),
            inputBinding('stage', this.stage),
            outputBinding('ready', () => this.ready.emit()),
            outputBinding('stageStart', () => this.stageStart.emit()),
            outputBinding<StageStepEvent>('stageStep', (event) => this.stageStep.emit(event)),
            outputBinding('stageEnd', () => this.stageEnd.emit()),
            outputBinding('stageExit', () => this.stageExit.emit()),
            outputBinding<PlayerLocation>('locationChange', (location) => this.locationChange.emit(location)),
            outputBinding<Error>('error', (error) => this.error.emit(error)),
          ],
        });
        this.cdr.markForCheck();
      },
      (error: unknown) => {
        if (this.destroyed) return;
        this.error.emit(error instanceof Error ? error : new Error(String(error)));
      }
    );
  }
}
