/**
 * One footnote as the sheet and the "Notes & sources" overview list it
 * (format 1.17): number, kind, citation with its place, text, link. With
 * `openLabel` the number is a button that emits `open` (the overview's jump).
 */
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { PwIconComponent } from '../../icon/pw-icon.component';
import type { FootnoteSheetItem } from './footnote-sheet.component';

@Component({
  // An <li> host keeps the sheet's and the overview's lists real lists for assistive technology.
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'li[pwFootnoteItem]',
  imports: [PwIconComponent],
  template: `@if (openLabel) {<button class="n o" type="button" [attr.aria-label]="openLabel + ' ' + item.number" (click)="open.emit()">{{ item.number }}</button>} @else {<span class="n" aria-hidden="true">{{ item.number }}</span>}
<div class="b"><span class="k">{{ kindLabel }}</span>@if (item.citationHtml) {<p class="c" [innerHTML]="item.citationHtml"></p>}@if (item.textHtml) {<div class="t" [innerHTML]="item.textHtml"></div>}@if (item.url) {<a class="l" [href]="item.url" target="_blank" rel="noopener noreferrer nofollow" [attr.title]="item.url"><pw-icon name="lucideExternalLink" /><span>{{ item.urlLabel }}</span></a>}</div>`,
  styleUrls: ['./footnote-item.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'pw-fn-item',
    '[class.is-active]': 'active',
    '[attr.data-footnote-id]': 'item.id',
    '[attr.aria-current]': "active ? 'true' : null",
  },
})
export class FootnoteItemComponent {
  @Input({ required: true }) item!: FootnoteSheetItem;
  @Input() active = false;
  /** Translated kind ("Note" / "Source"). */
  @Input() kindLabel = '';
  /** Set: the number is a button labelled `openLabel N` that emits `open`. */
  @Input() openLabel: string | null = null;
  @Output() open = new EventEmitter<void>();
}
