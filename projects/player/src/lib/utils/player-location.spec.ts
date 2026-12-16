import { locationUrl, parseLinkedView, parseLocationSearch } from './player-location';

describe('player location URLs', () => {
  it('parseLinkedView accepts page, panel and scroll only', () => {
    expect(parseLinkedView('scroll')).toBe('scroll');
    expect(parseLinkedView('page')).toBe('page');
    expect(parseLinkedView('panel')).toBe('panel');
    expect(parseLinkedView('canvas')).toBeUndefined();
    expect(parseLinkedView(null)).toBeUndefined();
    expect(parseLinkedView(3)).toBeUndefined();
  });

  describe('parseLocationSearch', () => {
    it('reads a page or a panel link', () => {
      expect(parseLocationSearch('?page=pg-D3')).toEqual({ pageId: 'pg-D3' });
      expect(parseLocationSearch('?panel=ch1-p022&embed=1')).toEqual({ panelId: 'ch1-p022' });
    });

    it('prefers the page and ignores what is not an id', () => {
      expect(parseLocationSearch('?panel=ch1-p001&page=pg-A2')).toEqual({ pageId: 'pg-A2' });
      expect(parseLocationSearch('?panel=%3Cscript%3E')).toEqual({});
      expect(parseLocationSearch('')).toEqual({});
    });

    it('reads the view a link names (not for a page link)', () => {
      expect(parseLocationSearch('?panel=ch1-p022&view=scroll')).toEqual({ panelId: 'ch1-p022', view: 'scroll' });
      expect(parseLocationSearch('?view=scroll')).toEqual({ view: 'scroll' });
      expect(parseLocationSearch('?view=panel&panel=p')).toEqual({ panelId: 'p', view: 'panel' });
      expect(parseLocationSearch('?view=webtoon&panel=p')).toEqual({ panelId: 'p' });
      expect(parseLocationSearch('?page=pg-A2&view=scroll')).toEqual({ pageId: 'pg-A2' });
    });
  });

  describe('locationUrl', () => {
    const base = 'https://read.panelwave.org/team/work';

    it('gives page view and panel view their own URLs', () => {
      expect(locationUrl(base, { view: 'page', pageId: 'pg-D3', panelId: 'ch1-p010' })).toBe(`${base}?page=pg-D3`);
      expect(locationUrl(base, { view: 'panel', panelId: 'ch1-p022' })).toBe(`${base}?panel=ch1-p022`);
      expect(locationUrl(base, { view: 'canvas', panelId: 'ch1-p022' })).toBe(`${base}?panel=ch1-p022`);
    });

    it('drops the position on the cover and keeps other parameters', () => {
      expect(locationUrl(`${base}?embed=1&page=pg-D3`, { view: 'cover', panelId: 'ch1-p001' })).toBe(`${base}?embed=1`);
      expect(locationUrl(`${base}?embed=1#x`, { view: 'panel', panelId: 'p' })).toBe(`${base}?embed=1&panel=p`);
    });

    it('writes scroll view as the panel and view=scroll, and takes it out again', () => {
      expect(locationUrl(base, { view: 'scroll', panelId: 'ch1-p022', offset: 0.3 })).toBe(`${base}?panel=ch1-p022&view=scroll`);
      expect(locationUrl(base, { view: 'scroll' })).toBe(`${base}?view=scroll`);
      expect(locationUrl(`${base}?panel=a&view=scroll`, { view: 'page', pageId: 'pg-D3' })).toBe(`${base}?page=pg-D3`);
      // A host's own view=panel stays.
      expect(locationUrl(`${base}?view=panel`, { view: 'panel', panelId: 'p' })).toBe(`${base}?view=panel&panel=p`);
    });

    it('removes the parameters it is told to drop', () => {
      expect(locationUrl(`${base}?embed=1`, { view: 'panel', panelId: 'p' }, ['embed'])).toBe(`${base}?panel=p`);
    });
  });
});
