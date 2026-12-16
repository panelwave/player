import {
  VIEW_PROMPT_STORAGE_KEY,
  clearViewPromptDismissals,
  recordViewPromptDismissal,
  viewPromptAllowed,
  viewPromptDismissals,
} from './view-prompt';

describe('view-prompt dismiss state (format 1.20, §10.2)', () => {
  beforeEach(() => localStorage.removeItem(VIEW_PROMPT_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(VIEW_PROMPT_STORAGE_KEY));

  it('asks until the sheet was dismissed twice', () => {
    expect(viewPromptDismissals()).toBe(0);
    expect(viewPromptAllowed()).toBeTrue();
    recordViewPromptDismissal();
    expect(viewPromptDismissals()).toBe(1);
    expect(viewPromptAllowed()).toBeTrue();
    recordViewPromptDismissal();
    expect(viewPromptDismissals()).toBe(2);
    expect(viewPromptAllowed()).toBeFalse();
    expect(JSON.parse(localStorage.getItem(VIEW_PROMPT_STORAGE_KEY)!)).toEqual({ dismissals: 2 });
  });

  it('a pick clears the count', () => {
    recordViewPromptDismissal();
    recordViewPromptDismissal();
    clearViewPromptDismissals();
    expect(localStorage.getItem(VIEW_PROMPT_STORAGE_KEY)).toBeNull();
    expect(viewPromptAllowed()).toBeTrue();
  });

  it('reads a corrupt or foreign value as no dismissals', () => {
    for (const raw of ['{not json', 'null', '{"dismissals":"x"}', '{"dismissals":-3}', '[]']) {
      localStorage.setItem(VIEW_PROMPT_STORAGE_KEY, raw);
      expect(viewPromptDismissals()).withContext(raw).toBe(0);
    }
  });
});
