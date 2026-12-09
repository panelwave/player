/**
 * Sound-effect layer (schema 1.18 `SfxLayer`).
 *
 * The host element of a sound effect's lettering. What draws it — the engine
 * the CMS editor uses (`utils/comic-sfx.ts`, synced from there) and
 * `SfxLettering` (style cascade → layout fitted to the layer box → SVG, the
 * wait for the face, the panel clock, the entrance) — is a chunk of its own
 * that only works with sound effects download (`utils/sfx-loader.ts`). The
 * chunk is asked for when the manifest is loaded, so it is normally there
 * when the first sound effect is rendered and the lettering is drawn in the
 * same pass; until it arrives the host is empty.
 *
 * - **Box.** `boxWidth × boxHeight` is the layer's box in reference units —
 *   the SVG's user space. The layer renderer sizes the wrapper in percent of
 *   the panel, so the lettering scales with the artwork.
 * - **Time.** `showAtMs` waits on the panel's clock (`BubbleClockDirective`
 *   on the panel host).
 *
 * - **Cue.** In a live reading with sound effects on cue (stage mode), the
 *   lettering of a sound effect with a sound waits for the presenter's click
 *   instead of its time (`StageContextService.sfxCueState`).
 *
 * The sound of a sound effect is not played here: `PanelAudioService` starts
 * it for the current panel, like every other panel sound.
 */
import {
  ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Input, NgZone, OnChanges, OnDestroy, ViewEncapsulation, inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { LocaleCode, SfxLayer } from '../../../types';
import { BubbleClockDirective } from '../../../directives/bubble-clock.directive';
import { ManifestService } from '../../../services/manifest.service';
import { StageContextService } from '../../../services/stage-context.service';
import { shouldReduceMotion } from '../../../utils/animation-utils';
import { loadSfxRuntime, sfxRuntime, type SfxRuntime } from '../../../utils/sfx-loader';
import { isPrintRender } from '../../../utils/widget-utils';
import type { SfxLettering } from './sfx-lettering';

/** Class of the host while the lettering waits for its time or its font. */
export const SFX_HIDDEN_CLASS = 'pw-sfx-hidden';
/** Class prefix of a running entrance (`pw-sfx-enter-pop`, …); taken off again when the entrance ends. */
export const SFX_ENTER_CLASS = 'pw-sfx-enter-';

@Component({
  selector: 'pw-sfx-layer',
  standalone: true,
  template: '',
  styleUrls: ['./sfx-layer.component.css'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pw-sfx-layer' },
})
export class SfxLayerComponent implements OnChanges, OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly manifestService = inject(ManifestService);
  private readonly clockHost = inject(BubbleClockDirective, { optional: true });
  /** Stage mode (live readings): present inside a player shell only. */
  private readonly stage = inject(StageContextService, { optional: true });

  @Input({ required: true }) layer!: SfxLayer;

  /** The panel the layer is on (stage cue state). */
  @Input() panelId = '';

  @Input() locale: LocaleCode = 'en-US';

  /** The layer's box in reference units: the space the lettering is fitted to. */
  @Input() boxWidth = 0;
  @Input() boxHeight = 0;

  /** Reduced motion: no entrance. Unset: the OS preference. */
  @Input() reducedMotion: boolean | undefined;

  private lettering: SfxLettering | null = null;
  private destroyed = false;

  constructor() {
    this.stage?.cueChanges$.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(() => {
      this.zone.runOutsideAngular(() => this.lettering?.cueChanged());
    });
  }

  ngOnChanges(): void {
    if (this.lettering) {
      this.draw();
      return;
    }
    const runtime = sfxRuntime();
    if (runtime) this.attach(runtime);
    else loadSfxRuntime().then((loaded) => this.attach(loaded), () => undefined);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.lettering?.destroy();
  }

  private attach(runtime: SfxRuntime): void {
    if (this.destroyed || this.lettering) return;
    this.lettering = new runtime.SfxLettering(this.host, {
      manifest: () => this.manifestService.getManifest(),
      clock: this.clockHost?.clock ?? null,
      print: isPrintRender,
      reduceMotion: shouldReduceMotion,
      cue: () => this.stage?.sfxCueState(this.panelId, this.layer?.id) ?? null,
    });
    this.draw();
  }

  private draw(): void {
    this.zone.runOutsideAngular(() => this.lettering?.update(this));
  }
}
