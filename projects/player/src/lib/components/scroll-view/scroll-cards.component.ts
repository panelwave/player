/**
 * Cards of the vertical scroll view (format 1.20, concept §6.1 / §7): small
 * presentational components the shell draws in the strip through its
 * `pwScrollCard` template. They hold no state of their own; the shell
 * decides what they show and what their buttons do.
 *
 * - `pw-scroll-choice-card`: the decision card (P10): the options, the
 *   chosen one, *Change choice*.
 * - `pw-scroll-end-card`: the end of the work or of the chapter scope:
 *   share, like, back to top.
 * - `pw-scroll-stop-card`: the loop guard (§7.4): *Continue in panel view*.
 * - `pw-scroll-locked-card`: a locked panel without a paywall gate to offer
 *   (an `x-locked` stub of a public manifest).
 */
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { PwIconComponent } from '../icon/pw-icon.component';
import { uiText } from '../../utils/ui-text';

/** English fallback of every key the cards show. */
const CARD_TEXT_EN: Record<string, string> = {
  'branch_chooser.title': 'Choose your path',
  'branch_chooser.option': 'Option {{n}}',
  'scroll.change_choice': 'Change choice',
  'scroll.the_end': 'The end',
  'scroll.end_of_chapter': 'End of the chapter',
  'scroll.back_to_top': 'Back to top',
  'scroll.stop_message': 'This part of the story repeats. Read on in panel view.',
  'scroll.continue_panel_view': 'Continue in panel view',
  'toolbar.share': 'Share',
  'toolbar.like': 'Like',
  'player.locked.title': 'Locked',
  'player.locked.message': 'This panel is part of the full edition.',
};

let nextCardId = 0;

abstract class ScrollCardText {
  private readonly translate = inject(TranslateService, { optional: true });
  /** Unique per card instance (aria-labelledby). */
  readonly cardId = `pw-scroll-card-${++nextCardId}`;

  t(key: string, params?: Record<string, unknown>): string {
    return uiText(this.translate, key, CARD_TEXT_EN[key], params);
  }
}

/** One option row of the choice card (the label resolved by the shell; empty: "Option N"). */
export interface ScrollChoiceRow {
  label: string;
}

@Component({
  selector: 'pw-scroll-choice-card',
  imports: [PwIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./scroll-cards.component.css'],
  template: `
    <section class="pw-card pw-choice-card" [attr.aria-labelledby]="cardId">
      <h2 class="pw-card-title" [id]="cardId">{{ t('branch_chooser.title') }}</h2>
      <div class="pw-choice-options" role="group" [attr.aria-labelledby]="cardId">
        @for (option of options; track $index) {
          <button
            type="button"
            class="pw-choice-option"
            [class.pw-choice-option--chosen]="chosenIndex === $index"
            [class.pw-choice-option--dimmed]="chosenIndex !== null && chosenIndex !== $index"
            [attr.aria-pressed]="chosenIndex === $index"
            [attr.aria-disabled]="chosenIndex !== null"
            [attr.data-option]="$index"
            (click)="onChoose($index)">
            <span class="pw-choice-number" aria-hidden="true">{{ $index + 1 }}</span>
            <span class="pw-choice-label">{{ option.label || t('branch_chooser.option', { n: $index + 1 }) }}</span>
            @if (chosenIndex === $index) {
              <span class="pw-choice-check"><pw-icon name="lucideCheck" /></span>
            }
          </button>
        }
      </div>
      @if (chosenIndex !== null) {
        <button type="button" class="pw-card-link pw-choice-change" (click)="changeChoice.emit()">
          <pw-icon name="lucideRotateCcw" />
          <span>{{ t('scroll.change_choice') }}</span>
        </button>
      }
    </section>
  `,
})
export class ScrollChoiceCardComponent extends ScrollCardText {
  @Input() options: readonly ScrollChoiceRow[] = [];
  /** The option taken (its branch is below the card); null while the card is open. */
  @Input() chosenIndex: number | null = null;

  @Output() choose = new EventEmitter<number>();
  @Output() changeChoice = new EventEmitter<void>();

  onChoose(index: number): void {
    if (this.chosenIndex !== null) return;
    this.choose.emit(index);
  }
}

@Component({
  selector: 'pw-scroll-end-card',
  imports: [PwIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./scroll-cards.component.css'],
  template: `
    <section class="pw-card pw-end-card" [attr.aria-labelledby]="cardId">
      <h2 class="pw-card-title" [id]="cardId">{{ scopeEnd ? t('scroll.end_of_chapter') : t('scroll.the_end') }}</h2>
      <div class="pw-card-actions">
        @if (showShare) {
        <button type="button" class="pw-card-button" data-action="share" (click)="share.emit()">
          <pw-icon name="lucideShare2" /><span>{{ t('toolbar.share') }}</span>
        </button>
        }
        <button type="button" class="pw-card-button" data-action="like" [class.pw-card-button--on]="liked"
                [attr.aria-pressed]="liked" (click)="like.emit()">
          <pw-icon name="lucideHeart" /><span>{{ t('toolbar.like') }}</span>
        </button>
        <button type="button" class="pw-card-button" data-action="top" (click)="top.emit()">
          <pw-icon name="lucideArrowUp" /><span>{{ t('scroll.back_to_top') }}</span>
        </button>
      </div>
    </section>
  `,
})
export class ScrollEndCardComponent extends ScrollCardText {
  /** The end of a chapter embed's scope, not of the work. */
  @Input() scopeEnd = false;
  @Input() liked = false;
  /** False when the closing page below the card has share buttons of its own (format 1.24). */
  @Input() showShare = true;

  @Output() share = new EventEmitter<void>();
  @Output() like = new EventEmitter<void>();
  @Output() top = new EventEmitter<void>();
}

@Component({
  selector: 'pw-scroll-stop-card',
  imports: [PwIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./scroll-cards.component.css'],
  template: `
    <section class="pw-card pw-stop-card" [attr.aria-labelledby]="cardId">
      <p class="pw-card-text" [id]="cardId">{{ t('scroll.stop_message') }}</p>
      <button type="button" class="pw-card-button pw-card-button--primary" (click)="continueInPanelView.emit()">
        <pw-icon name="lucideSquare" /><span>{{ t('scroll.continue_panel_view') }}</span>
      </button>
    </section>
  `,
})
export class ScrollStopCardComponent extends ScrollCardText {
  @Output() continueInPanelView = new EventEmitter<void>();
}

@Component({
  selector: 'pw-scroll-locked-card',
  imports: [PwIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./scroll-cards.component.css'],
  template: `
    <section class="pw-card pw-locked-card" [attr.aria-labelledby]="cardId">
      <span class="pw-card-icon"><pw-icon name="lucideLock" /></span>
      <h2 class="pw-card-title" [id]="cardId">{{ t('player.locked.title') }}</h2>
      <p class="pw-card-text">{{ t('player.locked.message') }}</p>
    </section>
  `,
})
export class ScrollLockedCardComponent extends ScrollCardText {}
