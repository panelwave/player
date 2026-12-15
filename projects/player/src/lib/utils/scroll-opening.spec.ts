import { scrollOpeningView } from './scroll-opening';

describe('scrollOpeningView (§10.3)', () => {
  const base = { offered: true, fallback: 'page' as const };

  it('asks by default where scroll view is offered, and opens the usual view meanwhile', () => {
    expect(scrollOpeningView(base)).toEqual({ view: 'page', ask: true });
    expect(scrollOpeningView({ ...base, fallback: 'panel' })).toEqual({ view: 'panel', ask: true });
  });

  it('never offers scroll view where it is not offered', () => {
    expect(scrollOpeningView({ ...base, offered: false, startView: 'scroll' })).toEqual({ view: 'page', ask: false });
    expect(scrollOpeningView({ ...base, offered: false, named: 'scroll' })).toEqual({ view: 'page', ask: false });
  });

  it('keeps stage mode and print out of it', () => {
    expect(scrollOpeningView({ ...base, excluded: true, named: 'scroll', startView: 'scroll' })).toEqual({ view: 'page', ask: false });
    expect(scrollOpeningView({ ...base, excluded: true, named: 'panel' })).toEqual({ view: 'panel', ask: false });
  });

  it('follows a view the host or the link names', () => {
    expect(scrollOpeningView({ ...base, named: 'scroll', remembered: 'page' })).toEqual({ view: 'scroll', ask: false });
    expect(scrollOpeningView({ ...base, named: 'panel', remembered: 'scroll' })).toEqual({ view: 'panel', ask: false });
  });

  it('opens a page link in page view', () => {
    expect(scrollOpeningView({ ...base, pageLink: true, named: 'scroll', remembered: 'scroll' })).toEqual({ view: 'page', ask: false });
  });

  it('lets the remembered choice win over the creator', () => {
    expect(scrollOpeningView({ ...base, remembered: 'scroll', startView: 'page' })).toEqual({ view: 'scroll', ask: false });
    expect(scrollOpeningView({ ...base, remembered: 'page', startView: 'scroll' })).toEqual({ view: 'page', ask: false });
  });

  it("follows the creator's start view", () => {
    expect(scrollOpeningView({ ...base, startView: 'scroll' })).toEqual({ view: 'scroll', ask: false });
    expect(scrollOpeningView({ ...base, startView: 'page' })).toEqual({ view: 'page', ask: false });
  });

  it('opens a panel link in scroll view only when the reader or the creator says so', () => {
    const link = { ...base, fallback: 'panel' as const };
    expect(scrollOpeningView({ ...link, startView: 'scroll' }).view).toBe('scroll');
    expect(scrollOpeningView({ ...link, remembered: 'scroll' }).view).toBe('scroll');
    expect(scrollOpeningView({ ...link, startView: 'page' }).view).toBe('panel');
  });
});
