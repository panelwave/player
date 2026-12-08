/**
 * `pw-stage-end-card` — the end of a live reading (concept §9.3, P10, P11):
 * cover, title, creators, a QR code and short link to where the audience can
 * read the work themselves (when the host knows one), the sound credits the
 * work's licences ask for, and the *Made with PanelWave* line, which is
 * always there. Presentational: `pw-stage` gives it what to show.
 */
import { ChangeDetectionStrategy, Component, Input, OnChanges, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { qrModules, type QrModules } from '../../utils/qr';
import { stageText } from './stage-text';

@Component({
  selector: 'pw-stage-end-card',
  templateUrl: './stage-end-card.component.html',
  styleUrls: ['./stage-end-card.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StageEndCardComponent implements OnChanges {
  private readonly translate = inject(TranslateService, { optional: true });

  @Input() workTitle = '';
  @Input() creators = '';
  @Input() coverUrl = '';
  /** Where the audience reads on (QR code + short link); empty: neither. */
  @Input() url = '';
  /** Text next to the QR code (default *Read it yourself*). */
  @Input() linkLabel = '';
  /** One line per credited sound. */
  @Input() credits: readonly string[] = [];

  qr: QrModules | null = null;
  shortUrl = '';

  ngOnChanges(): void {
    const url = this.url.trim();
    this.qr = /^https?:\/\//i.test(url) ? qrModules(url, 2) : null;
    this.shortUrl = this.qr ? url.replace(/^https?:\/\//i, '').replace(/\/$/, '') : '';
  }

  t(key: string, params?: Record<string, unknown>): string {
    return stageText(this.translate, key, params);
  }

  get label(): string {
    return this.linkLabel || this.t('end_link');
  }
}
