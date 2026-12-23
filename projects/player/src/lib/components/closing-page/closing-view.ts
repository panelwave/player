/**
 * Closing page (format 1.24): from the manifest's `closing` block to what the
 * page shows, in the reader's language.
 *
 * Part of the closing-page chunk: it may import from the rest of the library
 * only what the public API exports (see `utils/closing-page.ts`).
 */
import type { Closing, ClosingTier, LocalizedString } from '../../types';
import { resolveLocalizedString } from '../../utils/locale-utils';
import type { ClosingHost } from '../../utils/closing-page';
import { SHARE_PLATFORMS, nativeShareAvailable, type SharePlatform } from '../../utils/share-targets';

/**
 * An https address the closing page may open, normalized; null for anything
 * else (http, javascript:, data:, relative, unparsable).
 */
export function closingHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value.trim())) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' && !!url.hostname ? url.href : null;
  } catch {
    return null;
  }
}

/** A feedback address: https (as `closingHttpsUrl`) or `mailto:` with an address; else null. */
export function closingFeedbackUrl(value: unknown): string | null {
  if (typeof value === 'string' && /^mailto:[^\s@/]+@[^\s@/]+/i.test(value.trim())) {
    return value.trim();
  }
  return closingHttpsUrl(value);
}

/**
 * The address the closing page shares (concept T7): `base` (the host's share
 * address, else `distribution.canonical`), else the page's own address
 * without its reading position — each with the reader's language as `?lang=`.
 * Empty when there is no http(s) address at all.
 */
export function closingShareUrl(base: string | undefined, pageHref: string, locale: string): string {
  base = typeof base === 'string' && /^https?:\/\//i.test(base) ? base : pageHref;
  if (!/^https?:\/\//i.test(base ?? '')) return '';
  try {
    const url = new URL(base);
    if (base === pageHref) {
      // The page's own address: the work, not the reader's position or an embed frame.
      for (const key of ['panel', 'page', 'chapter', 'view', 'embed', 'origin', 'bridge']) url.searchParams.delete(key);
      url.hash = '';
    }
    if (locale) url.searchParams.set('lang', locale);
    return url.href;
  } catch {
    return '';
  }
}

/** The website the invitation to build a work links to (a constant of the player, not a manifest field). */
export const PANELWAVE_SITE = 'https://panelwave.org/';

/** Languages panelwave.org has pages in besides English (English is the root). */
const SITE_LANGUAGES = new Set(['de', 'fr', 'es', 'it']);

/** The address of the invitation's button: panelwave.org in the reader's language where it has one, with the source marker. */
export function panelwaveSiteUrl(locale: string): string {
  const language = (locale || '').split('-')[0].toLowerCase();
  const url = new URL(SITE_LANGUAGES.has(language) ? `${PANELWAVE_SITE}${language}` : PANELWAVE_SITE);
  url.searchParams.set('utm_source', 'reader');
  url.searchParams.set('utm_medium', 'closing-page');
  return url.href;
}

export interface ClosingPerkView {
  text: string;
  inProduction: boolean;
  /** When a perk in production is expected ('' = not said). */
  expected: string;
}

export interface ClosingTierView {
  from: number;
  /** The step's own title, '' when the page builds one from `from`. */
  title: string;
  perks: ClosingPerkView[];
  /** A payment page of the step's own (link mode), else null. */
  url: string | null;
}

export interface ClosingSupportView {
  headline: string;
  body: string;
  /** The creator's button label, '' for the player's own. */
  button: string;
  note: string;
  /** ISO 4217 code, '' when not given. */
  currency: string;
  suggested: number | null;
  tiers: ClosingTierView[];
  /** The section's payment page (link mode, or the fallback of checkout mode), else null. */
  url: string | null;
}

export interface ClosingShareView {
  headline: string;
  text: string;
  targets: SharePlatform[];
}

export interface ClosingLinkSectionView {
  headline: string;
  body: string;
  button: string;
  url: string;
}

/** The newsletter form (form mode, a host that takes it, a consent text and an https privacy address). */
export interface ClosingNewsletterFormView {
  headline: string;
  body: string;
  button: string;
  /** The creator's consent sentence beside the (never pre-ticked) box. */
  consent: string;
  privacyUrl: string;
}

/** The feedback form (form mode and a host that takes it). */
export interface ClosingFeedbackFormView {
  headline: string;
  body: string;
  button: string;
  /** 1 to 5 stars besides the text. */
  stars: boolean;
}

export interface ClosingView {
  headline: string;
  body: string;
  support: ClosingSupportView | null;
  share: ClosingShareView | null;
  /** The newsletter as a link (link mode, or form mode without a host that takes it); null with a form. */
  newsletter: ClosingLinkSectionView | null;
  newsletterForm: ClosingNewsletterFormView | null;
  /** Feedback as a link (as `newsletter`); null with a form. */
  feedback: ClosingLinkSectionView | null;
  feedbackForm: ClosingFeedbackFormView | null;
  links: { label: string; url: string }[];
  /** The invitation to build a work: the creator's sentence ('' = the player's) and the website address; null when switched off. */
  madeWith: { text: string; url: string } | null;
}

/** What the view is built from besides the closing block. */
export interface ClosingViewContext {
  locale: string;
  /** The work's default language: the fallback of every text. */
  defaultLocale: string;
  /** What the host handles itself (`closingHost`). */
  host?: ClosingHost | null;
  /** `distribution.checkout.url`: checkout mode's first fallback without a host that handles it. */
  checkoutUrl?: string | null;
  /** The address the share buttons share; '' = no share section. */
  shareUrl: string;
  /** Whether the device offers a share sheet (default: asks the browser). */
  nativeShare?: boolean;
}

const MAX_TIERS = 4;
const MAX_PERKS = 6;
const MAX_LINKS = 4;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Steps ascending by `from`, one per `from` (the first counts), at most four. */
function tierViews(tiers: ClosingTier[] | undefined, text: (value: LocalizedString | undefined) => string): ClosingTierView[] {
  const seen = new Set<number>();
  return (Array.isArray(tiers) ? tiers : [])
    .filter((tier) => tier && finite(tier.from) && tier.from >= 0)
    .filter((tier) => !seen.has(tier.from) && !!seen.add(tier.from))
    .sort((a, b) => a.from - b.from)
    .slice(0, MAX_TIERS)
    .map((tier) => ({
      from: tier.from,
      title: text(tier.title),
      url: closingHttpsUrl(tier.url),
      perks: (Array.isArray(tier.perks) ? tier.perks : [])
        .map((perk) => ({
          text: text(perk?.text),
          inProduction: perk?.state === 'in_production',
          expected: perk?.state === 'in_production' ? text(perk.expected) : '',
        }))
        .filter((perk) => perk.text !== '')
        .slice(0, MAX_PERKS),
    }));
}

/**
 * What the closing page shows. A section without anything to show is left
 * out: support without a text, a step or an address; share without an address
 * to share. Newsletter and feedback show their form in form mode when the host
 * takes it (`closingHost`; the newsletter also needs a consent text and an
 * https privacy address), else their link, else nothing.
 */
export function closingView(closing: Closing, context: ClosingViewContext): ClosingView {
  const fallback = context.defaultLocale || context.locale;
  const text = (value: LocalizedString | undefined): string =>
    value && typeof value === 'object' ? resolveLocalizedString(value, context.locale, fallback).trim() : '';
  const newsletterForm = newsletterFormView(closing, context, text);
  const feedbackForm = feedbackFormView(closing, context, text);

  return {
    headline: text(closing.headline),
    body: text(closing.body),
    support: supportView(closing, context, text),
    share: shareView(closing, context, text),
    newsletter: newsletterForm ? null : linkSection(closing.newsletter, closingHttpsUrl(closing.newsletter?.url), text),
    newsletterForm,
    feedback: feedbackForm ? null : linkSection(closing.feedback, closingFeedbackUrl(closing.feedback?.url), text),
    feedbackForm,
    links: (Array.isArray(closing.links) ? closing.links : [])
      .map((link) => ({ label: text(link?.label), url: closingHttpsUrl(link?.url) ?? '' }))
      .filter((link) => link.label !== '' && link.url !== '')
      .slice(0, MAX_LINKS),
    madeWith: closing.madeWith?.show === false ? null : { text: text(closing.madeWith?.text), url: panelwaveSiteUrl(context.locale) },
  };
}

function supportView(
  closing: Closing,
  context: ClosingViewContext,
  text: (value: LocalizedString | undefined) => string
): ClosingSupportView | null {
  const support = closing.support;
  if (!support || typeof support !== 'object') return null;
  const own = closingHttpsUrl(support.url);
  // Checkout mode needs a host that runs it (stage 2); until then, and on
  // hosts without it, the work's checkout page, else the section's own page.
  const url = support.mode === 'checkout' ? closingHttpsUrl(context.checkoutUrl) ?? own : own;
  const tiers = tierViews(support.tiers, text);
  const view: ClosingSupportView = {
    headline: text(support.headline),
    body: text(support.body),
    button: text(support.button),
    note: text(support.note),
    currency: typeof support.currency === 'string' && /^[A-Z]{3}$/.test(support.currency) ? support.currency : '',
    suggested: finite(support.suggested) && support.suggested > 0 ? support.suggested : null,
    tiers: support.mode === 'checkout' ? tiers.map((tier) => ({ ...tier, url: null })) : tiers,
    url,
  };
  const anything = view.headline || view.body || view.tiers.length || view.url || view.tiers.some((tier) => tier.url);
  return anything ? view : null;
}

function shareView(
  closing: Closing,
  context: ClosingViewContext,
  text: (value: LocalizedString | undefined) => string
): ClosingShareView | null {
  const share = closing.share;
  if (!share || typeof share !== 'object' || !context.shareUrl) return null;
  const wanted = Array.isArray(share.targets) && share.targets.length ? new Set<string>(share.targets) : null;
  const native = context.nativeShare ?? nativeShareAvailable();
  const targets = SHARE_PLATFORMS.filter((target) => (!wanted || wanted.has(target)) && (target !== 'native' || native));
  return targets.length ? { headline: text(share.headline), text: text(share.text), targets } : null;
}

function newsletterFormView(
  closing: Closing,
  context: ClosingViewContext,
  text: (value: LocalizedString | undefined) => string
): ClosingNewsletterFormView | null {
  const section = closing.newsletter;
  if (!section || typeof section !== 'object' || section.mode !== 'form' || !context.host?.newsletter) return null;
  const consent = text(section.consent);
  const privacyUrl = closingHttpsUrl(section.privacyUrl);
  if (!consent || !privacyUrl) return null;
  return { headline: text(section.headline), body: text(section.body), button: text(section.button), consent, privacyUrl };
}

function feedbackFormView(
  closing: Closing,
  context: ClosingViewContext,
  text: (value: LocalizedString | undefined) => string
): ClosingFeedbackFormView | null {
  const section = closing.feedback;
  if (!section || typeof section !== 'object' || section.mode !== 'form' || !context.host?.feedback) return null;
  return { headline: text(section.headline), body: text(section.body), button: text(section.button), stars: section.rating === 'stars' };
}

function linkSection(
  section: { headline?: LocalizedString; body?: LocalizedString; button?: LocalizedString } | undefined,
  url: string | null,
  text: (value: LocalizedString | undefined) => string
): ClosingLinkSectionView | null {
  if (!section || typeof section !== 'object' || !url) return null;
  return { headline: text(section.headline), body: text(section.body), button: text(section.button), url };
}

/** An amount in the reader's language: "€6", "6,00 €", "CHF 6.50". Without a currency the bare number. */
export function formatAmount(amount: number, currency: string, locale: string): string {
  const whole = Number.isInteger(amount);
  try {
    return new Intl.NumberFormat(locale || undefined, {
      ...(currency ? { style: 'currency' as const, currency } : {}),
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return currency ? `${amount} ${currency}` : String(amount);
  }
}
