import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  collectBrowserLocaleSources,
  detectInitialLocale,
  extractLocaleFromSearch,
  getDefaultLocaleStorage,
  LOCALE_STORAGE_KEY,
  type LocaleStorage,
  loadStoredLocale,
  normalizeLocale,
  saveStoredLocale,
} from '../../src/i18n/detectLocale.ts';

/**
 * 1. 処理名: インメモリテストストレージ生成
 * 2. 処理概要: LocaleStorage 互換のインメモリストレージを作成する
 * 3. 実装理由: localStorage に依存せず永続化ロジックを単体テストするため
 *
 * @param initial 初期値マップ
 * @returns LocaleStorage インスタンス
 */
function createMemoryStorage(initial: Record<string, string> = {}): LocaleStorage {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('detectLocale', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['en', 'en'],
    ['ja', 'ja'],
    ['ja-JP', 'ja'],
    ['JA_jp', 'ja'],
    ['  en-US  ', 'en'],
    ['fr', null],
    ['fr-FR', null],
    ['', null],
    ['   ', null],
    [null, null],
    [undefined, null],
  ] as const)('normalizeLocale(%j) -> %j', (input, expected) => {
    expect(normalizeLocale(input)).toBe(expected);
  });

  it.each([
    ['?lang=ja', 'ja'],
    ['?mode=client&lang=ja-JP', 'ja'],
    ['?lang=en', 'en'],
    ['?lang=fr', null],
    ['?mode=client', null],
    ['', null],
    [undefined, null],
  ] as const)('extractLocaleFromSearch(%j) -> %j', (search, expected) => {
    expect(extractLocaleFromSearch(search)).toBe(expected);
  });

  it.each([
    {
      name: 'prefers URL query over stored and navigator',
      sources: { search: '?lang=ja', storedLocale: 'en', navigatorLanguage: 'en-US' },
      expected: 'ja',
    },
    {
      name: 'uses storedLocale when URL query is absent or unsupported',
      sources: { search: '?lang=de', storedLocale: 'ja', navigatorLanguage: 'en-US' },
      expected: 'ja',
    },
    {
      name: 'uses navigatorLanguage when URL query and storedLocale are absent',
      sources: { search: '', storedLocale: null, navigatorLanguage: 'ja-JP' },
      expected: 'ja',
    },
    {
      name: 'falls back to "en" when all sources are missing or unsupported',
      sources: { search: '?lang=es', storedLocale: 'ko', navigatorLanguage: 'fr-FR' },
      expected: 'en',
    },
  ])('detectInitialLocale: $name', ({ sources, expected }) => {
    expect(detectInitialLocale(sources)).toBe(expected);
  });

  it('loads and saves locale with storage safely', () => {
    expect(loadStoredLocale(null)).toBeNull();
    saveStoredLocale('ja', null);

    const storage = createMemoryStorage();
    expect(loadStoredLocale(storage)).toBeNull();

    saveStoredLocale('ja', storage);
    expect(storage.getItem(LOCALE_STORAGE_KEY)).toBe('ja');
    expect(loadStoredLocale(storage)).toBe('ja');

    const throwingStorage: LocaleStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadStoredLocale(throwingStorage)).toBeNull();
    expect(() => saveStoredLocale('en', throwingStorage)).not.toThrow();
  });

  it('collects browser locale sources safely in Node and stubbed Browser environments', () => {
    vi.stubGlobal('navigator', undefined);
    expect(getDefaultLocaleStorage()).toBeNull();
    expect(collectBrowserLocaleSources()).toEqual({
      search: undefined,
      storedLocale: null,
      navigatorLanguage: undefined,
    });

    const storage = createMemoryStorage({ [LOCALE_STORAGE_KEY]: 'ja' });
    vi.stubGlobal('window', {
      location: { search: '?lang=en' },
      localStorage: storage,
    });
    vi.stubGlobal('navigator', { language: 'ja-JP' });

    expect(getDefaultLocaleStorage()).toBe(storage);
    expect(collectBrowserLocaleSources()).toEqual({
      search: '?lang=en',
      storedLocale: 'ja',
      navigatorLanguage: 'ja-JP',
    });

    vi.stubGlobal('window', {
      location: { search: '' },
      get localStorage() {
        throw new Error('security');
      },
    });
    expect(getDefaultLocaleStorage()).toBeNull();
  });
});
