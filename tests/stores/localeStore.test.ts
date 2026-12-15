import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOCALE_STORAGE_KEY } from '../../src/i18n/detectLocale.ts';
import { i18n } from '../../src/i18n/index.ts';
import { syncDocumentLang, useLocaleStore } from '../../src/stores/localeStore.ts';

describe('localeStore', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    useLocaleStore.setState({ locale: 'en' });
    void i18n.changeLanguage('en');
  });

  it.each(['ja', 'en'] as const)('setLocale(%s) updates store, i18n, storage, and document lang', (nextLocale) => {
    const storeMap = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => storeMap.get(k) ?? null,
        setItem: (k: string, v: string) => storeMap.set(k, v),
      },
    });
    const fakeDoc = { documentElement: { lang: '' } };
    vi.stubGlobal('document', fakeDoc);

    useLocaleStore.getState().setLocale(nextLocale);

    expect(useLocaleStore.getState().locale).toBe(nextLocale);
    expect(i18n.language).toBe(nextLocale);
    expect(storeMap.get(LOCALE_STORAGE_KEY)).toBe(nextLocale);
    expect(fakeDoc.documentElement.lang).toBe(nextLocale);
  });

  it('syncDocumentLang is safe when document is undefined', () => {
    vi.stubGlobal('document', undefined);
    expect(() => syncDocumentLang('ja')).not.toThrow();
  });
});
