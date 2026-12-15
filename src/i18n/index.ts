import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { collectBrowserLocaleSources, detectInitialLocale } from './detectLocale.ts';
import en from './locales/en.json';
import ja from './locales/ja.json';
import { SUPPORTED_LOCALES, type SupportedLocale } from './types.ts';

export { SUPPORTED_LOCALES, type SupportedLocale };

const initialLocale = detectInitialLocale(collectBrowserLocaleSources());

void i18next.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ja: { translation: ja },
  },
  lng: initialLocale,
  fallbackLng: 'en',
  supportedLngs: [...SUPPORTED_LOCALES],
  interpolation: {
    escapeValue: false,
  },
});

/**
 * 1. 処理名: i18next インスタンス
 * 2. 処理概要: 同期初期化済みの i18next インスタンスをエクスポートする
 * 3. 実装理由: React 外のモジュール（Trystero 通信・描画・エクスポート処理）から i18n.t() を利用するため
 */
export const i18n = i18next;

/**
 * 1. 処理名: 翻訳ヘルパー関数
 * 2. 処理概要: 初期化済み i18next インスタンスの t メソッドを呼び出す
 * 3. 実装理由: React 外コードから簡潔かつ型安全に翻訳文字列を解決するため
 */
export const t = i18next.t.bind(i18next);
