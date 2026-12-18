/**
 * Footnote Service (format 1.17)
 *
 * Resolves the manifest's panel footnotes for display: the current chapter's
 * footnotes numbered for the page format shown and the reader's language
 * (the marks and the footnote sheet), and the whole work for the reader's
 * "Notes & sources" overview. Pure memoized computation over the manifest;
 * the shell owns the reader state (toggle, open sheet). Provided per player
 * (the shell's `providers`).
 */
import { Injectable, inject } from '@angular/core';

import type { Chapter, ManifestSource, PanelWaveManifest } from '../types';
import { ManifestService } from './manifest.service';
import { chapterNumberOf } from '../utils/text-panel';
import {
  collectChapterNotes,
  footnoteSourceIndex,
  localizedFootnoteText,
  manifestHasFootnotes,
  isSafeFootnoteUrl,
  type FootnoteSourceEntry,
  type ResolvedFootnote,
} from '../utils/footnote-marks';

/** One chapter of the overview: its footnotes by panel, in number order. */
export interface NotesOverviewChapter {
  chapterId: string;
  /** Position among the numbered chapters, from 1; null for a chapter that is not numbered. */
  number: number | null;
  /** Chapter title in the reader's language ('' when none). */
  title: string;
  panels: { panelId: string; notes: ResolvedFootnote[] }[];
}

/** One entry of the work's source list, resolved for the reader's language. */
export interface OverviewSource {
  id: string;
  name: string;
  /** Full citation (Markdown subset). */
  citation: string;
  url: string | null;
}

export interface NotesOverview {
  chapters: NotesOverviewChapter[];
  sources: OverviewSource[];
}

@Injectable()
export class FootnoteService {
  private readonly manifestService = inject(ManifestService);

  private chapterMemo: {
    manifest: unknown;
    chapter: unknown;
    format: string | null;
    locale: string;
    value: ReadonlyMap<string, readonly ResolvedFootnote[]> | null;
  } | null = null;

  private overviewMemo: { manifest: unknown; format: string | null; locale: string; value: NotesOverview } | null = null;

  private hasMemo: { manifest: unknown; value: boolean } | null = null;

  private sourceMemo: { manifest: unknown; value: Map<string, FootnoteSourceEntry> } | null = null;

  private get manifest(): PanelWaveManifest | null {
    return this.manifestService.getManifest();
  }

  private get fallbackLocale(): string {
    return this.manifest?.meta?.default_locale || 'en-US';
  }

  private sourceIndex(manifest: PanelWaveManifest | null): Map<string, FootnoteSourceEntry> {
    if (this.sourceMemo?.manifest !== manifest) {
      this.sourceMemo = { manifest, value: footnoteSourceIndex(manifest?.sources) };
    }
    return this.sourceMemo.value;
  }

  /** Does the work have a footnote on any panel, or a source list? */
  hasFootnotes(): boolean {
    const manifest = this.manifest;
    if (this.hasMemo?.manifest !== manifest) {
      this.hasMemo = { manifest, value: manifestHasFootnotes(manifest) };
    }
    return this.hasMemo.value;
  }

  /**
   * The chapter's footnotes by panel id, numbered for `format` (the page
   * format shown; null = every page) and resolved for `locale`. Null when the
   * chapter has none. The same Map is returned until an input changes.
   */
  chapterFootnotes(
    chapter: Chapter | null | undefined,
    format: string | null,
    locale: string,
  ): ReadonlyMap<string, readonly ResolvedFootnote[]> | null {
    const manifest = this.manifest;
    const memo = this.chapterMemo;
    if (memo && memo.manifest === manifest && memo.chapter === chapter && memo.format === format && memo.locale === locale) {
      return memo.value;
    }
    let value: Map<string, ResolvedFootnote[]> | null = null;
    if (chapter) {
      const panels = collectChapterNotes(chapter, format, this.sourceIndex(manifest), locale, this.fallbackLocale);
      if (panels.length) {
        value = new Map(panels.map((p) => [p.panelKey, p.notes]));
      }
    }
    this.chapterMemo = { manifest, chapter, format, locale, value };
    return value;
  }

  /** Every footnote of the work by chapter (numbered for `format`) and the source list, for `locale`. */
  overview(format: string | null, locale: string): NotesOverview {
    const manifest = this.manifest;
    const memo = this.overviewMemo;
    if (memo && memo.manifest === manifest && memo.format === format && memo.locale === locale) {
      return memo.value;
    }
    const fallback = this.fallbackLocale;
    const index = this.sourceIndex(manifest);
    const chapters: NotesOverviewChapter[] = [];
    (manifest?.chapters ?? []).forEach((chapter) => {
      const panels = collectChapterNotes(chapter, format, index, locale, fallback);
      if (!panels.length) return;
      chapters.push({
        chapterId: chapter.id,
        number: chapterNumberOf(manifest?.chapters, chapter.id) ?? null,
        title: localizedFootnoteText(chapter.title as Record<string, unknown> | undefined, locale, fallback).trim(),
        panels: panels.map((p) => ({ panelId: p.panelKey, notes: p.notes })),
      });
    });
    const sources: OverviewSource[] = [];
    for (const s of (manifest?.sources ?? []) as ManifestSource[]) {
      if (!s || typeof s.id !== 'string') continue;
      const citation = localizedFootnoteText(s.citation as Record<string, unknown> | undefined, locale, fallback).trim();
      if (!citation) continue;
      sources.push({
        id: s.id,
        name: typeof s.name === 'string' ? s.name.trim() : '',
        citation,
        url: isSafeFootnoteUrl(s.url) ? s.url.trim() : null,
      });
    }
    const value = { chapters, sources };
    this.overviewMemo = { manifest, format, locale, value };
    return value;
  }
}
