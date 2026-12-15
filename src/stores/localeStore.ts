import { create } from 'zustand';
import { getDefaultLocaleStorage, saveStoredLocale } from '../i18n/detectLocale.ts';
import { i18n, type SupportedLocale } from '../i18n/index.ts';

/**
 * 1. 処理名: ロケールストア状態型
 * 2. 処理概要: 現在の表示言語と切り替えアクションを定義する
 * 3. 実装理由: UI からの言語変更を永続化と i18next へ単方向で反映するため
 */
export interface LocaleStoreState {
  locale: SupportedLocale;
  setLocale: (nextLocale: SupportedLocale) => void;
}

/**
 * 1. 処理名: HTML lang 属性同期ヘルパー
 * 2. 処理概要: ブラウザ環境であれば document.documentElement.lang を指定ロケールへ更新する
 * 3. 実装理由: スクリーンリーダーやブラウザ翻訳機能の言語判定を現在言語と一致させるため
 *
 * @param locale 設定するロケール
 * @returns なし
 */
export function syncDocumentLang(locale: SupportedLocale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

const initialLocale = (i18n.language === 'ja' ? 'ja' : 'en') satisfies SupportedLocale;
syncDocumentLang(initialLocale);

/**
 * 1. 処理名: ロケール管理 Zustand ストア
 * 2. 処理概要: アプリ全体の現在言語を保持し、変更時に localStorage 保存と i18n.changeLanguage を実行する
 * 3. 実装理由: PCエディタとスマホ実機クライアントの双方で軽量かつ統一的に言語切替を行うため
 */
export const useLocaleStore = create<LocaleStoreState>((set) => ({
  locale: initialLocale,
  setLocale: (nextLocale) => {
    saveStoredLocale(nextLocale, getDefaultLocaleStorage());
    syncDocumentLang(nextLocale);
    void i18n.changeLanguage(nextLocale);
    set({ locale: nextLocale });
  },
}));
