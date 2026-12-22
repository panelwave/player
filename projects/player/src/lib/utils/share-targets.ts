/**
 * Where a work is shared: the buttons and service addresses of the share
 * dialog (`share-modal`) and of the closing page (format 1.24, whose chunk
 * imports them through the public API).
 */

/** A share button. `copy` copies the address, `qr` shows it as a QR code, `native` opens the device's share sheet. */
export type SharePlatform = 'twitter' | 'facebook' | 'reddit' | 'email' | 'copy' | 'qr' | 'native';

/** Every share button, in the order players show them. */
export const SHARE_PLATFORMS: readonly SharePlatform[] = ['native', 'twitter', 'facebook', 'reddit', 'email', 'copy', 'qr'];

/** The services that open a page of their own (in a popup; e-mail opens the mail app). */
export type ShareService = 'twitter' | 'facebook' | 'reddit' | 'email';

/** The address that shares `url` with `title` (and, for e-mail, `text`) on a service. */
export function shareServiceUrl(service: ShareService, url: string, title: string, text = ''): string {
  const u = encodeURIComponent(url);
  switch (service) {
    case 'twitter':
      return `https://twitter.com/intent/tweet?text=${encodeURIComponent(title || text)}&url=${u}`;
    case 'facebook':
      return `https://www.facebook.com/sharer/sharer.php?u=${u}`;
    case 'reddit':
      return `https://www.reddit.com/submit?title=${encodeURIComponent(title)}&url=${u}`;
    case 'email':
      return `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text ? `${text}\n\n${url}` : url)}`;
  }
}

/** Popup size for a service's share page. */
export function sharePopupFeatures(service: ShareService): string {
  return service === 'reddit' ? 'width=550,height=500' : 'width=550,height=420';
}

/**
 * Open a service's share page: a popup for the social services, the mail app
 * for e-mail.
 */
export function openShareService(service: ShareService, url: string, title: string, text = ''): void {
  const target = shareServiceUrl(service, url, title, text);
  if (service === 'email') {
    window.location.href = target;
  } else {
    window.open(target, '_blank', sharePopupFeatures(service));
  }
}

/** The browser offers a share sheet (Web Share API). */
export function nativeShareAvailable(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}
