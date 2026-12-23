import { SHARE_PLATFORMS, openShareService, sharePopupFeatures, shareServiceUrl } from './share-targets';

describe('share targets', () => {
  const url = 'https://read.panelwave.org/team/work?lang=de-DE';

  it('lists every button in the players\' order', () => {
    expect(SHARE_PLATFORMS).toEqual(['native', 'twitter', 'facebook', 'reddit', 'email', 'copy', 'qr']);
  });

  it('builds the services\' share addresses like the share dialog', () => {
    const u = encodeURIComponent(url);
    expect(shareServiceUrl('twitter', url, 'The Ferry')).toBe(`https://twitter.com/intent/tweet?text=The%20Ferry&url=${u}`);
    expect(shareServiceUrl('twitter', url, '', 'Read it free')).toBe(`https://twitter.com/intent/tweet?text=Read%20it%20free&url=${u}`);
    expect(shareServiceUrl('facebook', url, 'The Ferry')).toBe(`https://www.facebook.com/sharer/sharer.php?u=${u}`);
    expect(shareServiceUrl('reddit', url, 'The Ferry')).toBe(`https://www.reddit.com/submit?title=The%20Ferry&url=${u}`);
  });

  it('e-mail: the text, a blank line and the address; the address alone without a text', () => {
    expect(shareServiceUrl('email', url, 'The Ferry', 'Read it free:')).toBe(
      `mailto:?subject=The%20Ferry&body=${encodeURIComponent(`Read it free:\n\n${url}`)}`
    );
    expect(shareServiceUrl('email', url, 'The Ferry')).toBe(`mailto:?subject=The%20Ferry&body=${encodeURIComponent(url)}`);
  });

  it('opens a popup for the social services (Reddit a taller one)', () => {
    const open = spyOn(window, 'open');
    openShareService('reddit', url, 'The Ferry');
    expect(open).toHaveBeenCalledWith(shareServiceUrl('reddit', url, 'The Ferry'), '_blank', 'width=550,height=500');
    expect(sharePopupFeatures('facebook')).toBe('width=550,height=420');
  });
});
