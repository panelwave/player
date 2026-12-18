// SYNCED FROM panelwave-cms/apps/cms-frontend/src/app/core/utils/balloon-markup.ts — DO NOT EDIT HERE.
// Edit the CMS copy, then run in panelwave-cms: npm run sync:balloon

/**
 * Balloon text marks (format 1.21.0 — docs/improvements/balloon-text-markup.md):
 * `**bold**`, `*italic*`, `***bold italic***`; `\*` is a literal asterisk,
 * `\\` a literal backslash.
 *
 * MASTER COPY: panelwave-cms/apps/cms-frontend/src/app/core/utils/balloon-markup.ts.
 * The player (projects/player/src/lib/utils) and the export worker
 * (apps/worker-export/src/generators/vendor) keep synced copies — run
 * `npm run sync:balloon` in panelwave-cms — so the editor canvas, the editor's
 * measurement, every reader and every export letter the same faces, and a
 * player package lists the font files of those faces. No DOM typings: the
 * worker compiles without them.
 *
 * Rules:
 * - An opening mark is followed by a non-space, a closing mark is preceded by
 *   a non-space; a mark without a partner stays a literal asterisk (a lone
 *   `**`, `wait*`).
 * - Asterisks inside a word (`f*ck`, `5*3`) or between two symbols (`#@*!`)
 *   are never marks: censoring and grawlixes letter as typed, also two of
 *   them in one balloon. A pair therefore needs a word edge on the outside
 *   (`**Wow**!`, `(*sigh*)`); emphasis inside a word is not supported.
 * - Marks nest (`**very *very* important**`) and may span manual line breaks.
 * - Nothing else is markup: no underscores, no HTML. Balloon text is always
 *   lettered as text (`textContent`), never parsed as HTML.
 */

/** A piece of balloon text lettered in one face. */
export interface BalloonRun {
  text: string;
  bold: boolean;
  italic: boolean;
}

/** The face a run is lettered in: CSS font-family value, weight and style. */
export interface BalloonFace {
  family: string;
  weight: 'normal' | 'bold';
  style: 'normal' | 'italic';
}

/** Text nobody marked up: no asterisk, no backslash. */
const MAY_HAVE_MARKS = /[*\\]/;
const SPACE = /\s/;
const WORD = /[\p{L}\p{N}]/u;

/** What sits next to a mark: nothing or white space, a letter or digit, anything else. */
function charKind(ch: string): 'space' | 'word' | 'symbol' {
  if (ch === '' || SPACE.test(ch)) return 'space';
  return WORD.test(ch) ? 'word' : 'symbol';
}

interface TextToken {
  kind: 'text';
  text: string;
  bold: number;
  italic: number;
}

interface MarkToken {
  kind: 'mark';
  /** Source index of the run's first asterisk. */
  start: number;
  /** Asterisks of this run not (yet) used by a pair; left over they letter as `*`. */
  count: number;
  /** Asterisks used from the left by closing pairs (the unused ones follow them). */
  usedLeft: number;
  canOpen: boolean;
  canClose: boolean;
  bold: number;
  italic: number;
}

type Token = TextToken | MarkToken;

/** A matched pair of marks: source indices of its asterisks (`size` each). */
export interface BalloonMarkPair {
  kind: 'bold' | 'italic';
  /** Index of the opening mark's first asterisk. */
  open: number;
  /** Index of the closing mark's first asterisk. */
  close: number;
  size: 1 | 2;
}

/** Tokens and matched pairs of a text that may have marks. */
function analyze(source: string): { tokens: Token[]; pairs: BalloonMarkPair[] } {
  // 1. Tokens: text (escapes resolved) and runs of unescaped asterisks.
  const tokens: Token[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer) tokens.push({ kind: 'text', text: buffer, bold: 0, italic: 0 });
    buffer = '';
  };
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\' && (source[i + 1] === '*' || source[i + 1] === '\\')) {
      buffer += source[i + 1];
      i += 2;
      continue;
    }
    if (ch !== '*') {
      buffer += ch;
      i++;
      continue;
    }
    let end = i;
    while (source[end] === '*') end++;
    const before = charKind(i > 0 ? source[i - 1] : '');
    const after = charKind(end < source.length ? source[end] : '');
    // Inside a word (f*ck, 5*3) or between two symbols (#@*!) asterisks are
    // lettered as typed: two censored words or two grawlixes in one balloon
    // must not pair up and emphasize the text between them.
    const literal = (before === 'word' && after === 'word') || (before === 'symbol' && after === 'symbol');
    flush();
    tokens.push({
      kind: 'mark',
      start: i,
      count: end - i,
      usedLeft: 0,
      canOpen: !literal && after !== 'space',
      canClose: !literal && before !== 'space',
      bold: 0,
      italic: 0,
    });
    i = end;
  }
  flush();

  // 2. Pair closers with the nearest opener; a pair of two asterisks or more
  // on both sides makes bold, otherwise italic. The asterisks nearest the
  // words are used first, so `***x***` is bold and italic.
  const openers: number[] = [];
  const pairs: BalloonMarkPair[] = [];
  tokens.forEach((token, index) => {
    if (token.kind !== 'mark') return;
    if (token.canClose) {
      while (token.count > 0 && openers.length > 0) {
        const openerIndex = openers[openers.length - 1];
        const opener = tokens[openerIndex] as MarkToken;
        const use = opener.count >= 2 && token.count >= 2 ? 2 : 1;
        // An opener gives its asterisks nearest the words (its right end), a
        // closer its left end.
        pairs.push({
          kind: use === 2 ? 'bold' : 'italic',
          open: opener.start + opener.usedLeft + opener.count - use,
          close: token.start + token.usedLeft,
          size: use,
        });
        opener.count -= use;
        token.count -= use;
        token.usedLeft += use;
        for (let k = openerIndex + 1; k < index; k++) {
          if (use === 2) tokens[k].bold++;
          else tokens[k].italic++;
        }
        if (opener.count === 0) openers.pop();
      }
    }
    if (token.count > 0 && token.canOpen) openers.push(index);
  });
  return { tokens, pairs };
}

/**
 * Split balloon text into runs by face. Pure; text without marks comes back
 * as one plain run. The runs' texts joined are the text as lettered (marks
 * removed, escapes resolved).
 */
export function parseBalloonText(text: string | null | undefined): BalloonRun[] {
  const source = text ?? '';
  if (!MAY_HAVE_MARKS.test(source)) return source ? [{ text: source, bold: false, italic: false }] : [];
  const { tokens } = analyze(source);

  // 3. Runs: leftover asterisks letter as typed, in the face around them.
  const runs: BalloonRun[] = [];
  for (const token of tokens) {
    const piece = token.kind === 'text' ? token.text : '*'.repeat(token.count);
    if (!piece) continue;
    const bold = token.bold > 0;
    const italic = token.italic > 0;
    const last = runs[runs.length - 1];
    if (last && last.bold === bold && last.italic === italic) last.text += piece;
    else runs.push({ text: piece, bold, italic });
  }
  return runs;
}

/**
 * The matched mark pairs of a text, by source index (the editor's Ctrl+B /
 * Ctrl+I find the pair around a selection with it). `***x***` gives a bold
 * pair (the inner asterisks) and an italic pair (the outer ones).
 */
export function balloonMarkPairs(text: string | null | undefined): BalloonMarkPair[] {
  if (!text || !MAY_HAVE_MARKS.test(text)) return [];
  return analyze(text).pairs;
}

/** Whether the text has at least one bold or italic mark pair. */
export function hasBalloonMarks(text: string | null | undefined): boolean {
  if (!text || !MAY_HAVE_MARKS.test(text)) return false;
  return parseBalloonText(text).some((run) => run.bold || run.italic);
}

/** The text without marks, escapes resolved (`\*` → `*`): what TTS speaks, what a stage script shows. */
export function stripBalloonMarkup(text: string | null | undefined): string {
  if (!text) return '';
  if (!MAY_HAVE_MARKS.test(text)) return text;
  return parseBalloonText(text).map((run) => run.text).join('');
}

/** The built-in Ames Pro cuts (separate families; there is no upright bold). */
const AMES_BOLD = "'Ames Bold Italic'";
const AMES_ITALIC = "'Ames Italic'";

/** First family of a CSS font-family value, unquoted, and the fallbacks after it. */
function splitFamily(fontFamily: string): { name: string; rest: string } {
  const match = /^\s*(?:'([^']*)'|"([^"]*)"|([^,]*))\s*(?:,\s*([\s\S]*))?$/.exec(fontFamily);
  if (!match) return { name: fontFamily.trim(), rest: '' };
  return { name: (match[1] ?? match[2] ?? match[3] ?? '').trim(), rest: (match[4] ?? '').trim() };
}

/** Families the host registered (the work's font catalog, the platform library), lower-cased. */
const registeredFamilies = new Set<string>();

/**
 * Tell the marks which font families exist, so emphasisFace can pick a
 * sibling cut (T12 of docs/improvements/text-panels.md): a library registers
 * every cut as a family of its own (*Libre Baskerville*, *Libre Baskerville
 * Italic*, *Libre Baskerville Bold*), and with the italic registered,
 * `*text*` in Libre Baskerville is set in that family instead of a
 * synthesized slant. Accepts family names or CSS family lists (the first
 * family counts).
 */
export function registerFontFamilies(names: Iterable<string>): void {
  for (const value of names) {
    const name = splitFamily(value || '').name.toLowerCase();
    if (name) registeredFamilies.add(name);
  }
}

/** Forget every registered family (another work is opened). */
export function clearRegisteredFontFamilies(): void {
  registeredFamilies.clear();
}

/** A family name split into its base and the cut its name says (*X Bold Italic* → X, bold, italic). */
const CUT_SUFFIX = /^(.*?)\s+(bold\s+italic|bold|italic|regular)$/i;

/**
 * The registered sibling family for bold and/or italic text in `name`:
 * first the exact cut (X Bold Italic), then for bold italic the bold cut with
 * a synthesized slant, then the italic cut with synthesized weight. Null when
 * none is registered.
 */
function siblingCut(name: string, bold: boolean, italic: boolean): BalloonFace | null {
  if (!registeredFamilies.size) return null;
  const match = CUT_SUFFIX.exec(name);
  const base = match ? match[1] : name;
  const cut = (match?.[2] ?? '').toLowerCase();
  const hasBold = cut.startsWith('bold');
  const hasItalic = cut.endsWith('italic');
  const wantBold = hasBold || bold;
  const wantItalic = hasItalic || italic;
  if (wantBold === hasBold && wantItalic === hasItalic) return null;
  const named = (b: boolean, i: boolean) => base + (b && i ? ' Bold Italic' : b ? ' Bold' : i ? ' Italic' : '');
  const candidates: [boolean, boolean][] = [[wantBold, wantItalic]];
  if (wantBold && wantItalic) candidates.push([true, false], [false, true]);
  for (const [b, i] of candidates) {
    const family = named(b, i);
    if (family.toLowerCase() === name.toLowerCase() || !registeredFamilies.has(family.toLowerCase())) continue;
    return {
      family: `'${family.replace(/'/g, '')}'`,
      weight: wantBold && !b ? 'bold' : 'normal',
      style: wantItalic && !i ? 'italic' : 'normal',
    };
  }
  return null;
}

/**
 * The face a run is lettered in on a balloon in `fontFamily`:
 * - Ames Italic: bold → Ames Bold Italic; italic changes nothing (the font is italic).
 * - Ames Regular: bold (and bold italic) → Ames Bold Italic, italic → Ames Italic.
 * - Ames Bold Italic: unchanged.
 * - A family with a registered sibling cut (registerFontFamilies): that
 *   family — *X Italic*, *X Bold*, *X Bold Italic*.
 * - Any other family: `font-weight: bold` / `font-style: italic` (the
 *   browser synthesizes a cut the family lacks), except italic on a family
 *   named …Italic / …Oblique and bold on one named …Bold / …Black / …Heavy.
 * The fallbacks of the stack are kept.
 */
export function emphasisFace(fontFamily: string, bold: boolean, italic: boolean): BalloonFace {
  const { name, rest } = splitFamily(fontFamily || '');
  const withRest = (family: string) => (rest ? `${family}, ${rest}` : family);
  const key = name.toLowerCase();
  if (key === 'ames italic') {
    return { family: bold ? withRest(AMES_BOLD) : fontFamily, weight: 'normal', style: 'normal' };
  }
  if (key === 'ames regular') {
    if (bold) return { family: withRest(AMES_BOLD), weight: 'normal', style: 'normal' };
    return { family: italic ? withRest(AMES_ITALIC) : fontFamily, weight: 'normal', style: 'normal' };
  }
  if (key === 'ames bold italic') return { family: fontFamily, weight: 'normal', style: 'normal' };
  if (bold || italic) {
    const sibling = siblingCut(name, bold, italic);
    if (sibling) return { ...sibling, family: withRest(sibling.family) };
  }
  return {
    family: fontFamily,
    weight: bold && !/bold|black|heavy/i.test(name) ? 'bold' : 'normal',
    style: italic && !/italic|oblique/i.test(name) ? 'italic' : 'normal',
  };
}

/** CSS `font` shorthand of a face (Canvas2D `ctx.font`, `document.fonts.load`). */
export function balloonFontSpec(face: BalloonFace, fontSize: number): string {
  const parts: string[] = [];
  if (face.style !== 'normal') parts.push(face.style);
  if (face.weight !== 'normal') parts.push(face.weight);
  parts.push(`${fontSize}px`, face.family);
  return parts.join(' ');
}

/**
 * Every face the text letters in on a balloon in `fontFamily` (the balloon
 * face first), as `font` shorthands to load before measuring: web fonts load
 * lazily, and canvas text never triggers the download.
 */
export function balloonFontSpecs(text: string | null | undefined, fontFamily: string, fontSize: number): string[] {
  const specs = [`${fontSize}px ${fontFamily}`];
  if (!text || !MAY_HAVE_MARKS.test(text)) return specs;
  for (const run of parseBalloonText(text)) {
    if (!run.bold && !run.italic) continue;
    const spec = balloonFontSpec(emphasisFace(fontFamily, run.bold, run.italic), fontSize);
    if (!specs.includes(spec)) specs.push(spec);
  }
  return specs;
}

/** The members of a `<span>` that fillBalloonText sets (an HTMLSpanElement). */
export interface BalloonTextSpan {
  textContent: string | null;
  style: { fontFamily: string; fontWeight: string; fontStyle: string };
}

/**
 * The element fillBalloonText letters into: an HTMLElement, described by the
 * few members it uses so this module needs no DOM typings.
 */
export interface BalloonTextElement {
  textContent: string | null;
  readonly ownerDocument: {
    createTextNode(data: string): object;
    createElement(tagName: 'span'): BalloonTextSpan;
  };
  appendChild(node: object): unknown;
}

/**
 * Letter runs into an element: text nodes, and a `<span>` with the face of
 * each emphasized run — built with createElement / textContent, never HTML.
 * Without emphasis the element gets one text node.
 */
export function fillBalloonText(el: BalloonTextElement, runs: readonly BalloonRun[], fontFamily: string): void {
  if (!runs.some((run) => run.bold || run.italic)) {
    el.textContent = runs.map((run) => run.text).join('');
    return;
  }
  el.textContent = '';
  const doc = el.ownerDocument;
  for (const run of runs) {
    if (!run.bold && !run.italic) {
      el.appendChild(doc.createTextNode(run.text));
      continue;
    }
    const face = emphasisFace(fontFamily, run.bold, run.italic);
    const span = doc.createElement('span');
    span.style.fontFamily = face.family;
    span.style.fontWeight = face.weight;
    span.style.fontStyle = face.style;
    span.textContent = run.text;
    el.appendChild(span);
  }
}
