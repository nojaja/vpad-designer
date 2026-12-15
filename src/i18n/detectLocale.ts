import { SUPPORTED_LOCALES, type SupportedLocale } from './types.ts';

/**
 * 1. 処理名: ロケール設定ストレージキー
 * 2. 処理概要: localStorage にユーザー選択言語を永続化するためのキー名
 * 3. 実装理由: リロード後も前回の言語設定を復元するため
 */
export const LOCALE_STORAGE_KEY = 'vpad-designer:locale';

/**
 * 1. 処理名: ロケール永続化ストレージ型
 * 2. 処理概要: localStorage 互換の最小読み書きインターフェースを定義する
 * 3. 実装理由: テスト時にインメモリストレージへ差し替えて単体テスト可能にするため
 */
export interface LocaleStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/**
 * 1. 処理名: ロケール判定入力ソース型
 * 2. 処理概要: 初期ロケール解決に必要な URL クエリ・保存値・ブラウザ言語の入力をまとめる
 * 3. 実装理由: ブラウザグローバルへの直接依存を排除し純粋関数としてテスト可能にするため
 */
export interface LocaleDetectionSources {
  search?: string;
  storedLocale?: string | null;
  navigatorLanguage?: string | null;
}

/**
 * 1. 処理名: ロケール正規化関数
 * 2. 処理概要: 任意の文字列（例: "ja-JP", "EN_us"）をサポート対象ロケールへ正規化する
 * 3. 実装理由: ブラウザ言語やクエリパラメータの表記揺れを安全に吸収するため
 *
 * @param raw 入力ロケール文字列
 * @returns 正規化された SupportedLocale（非対応または空の場合は null）
 */
export function normalizeLocale(raw: string | null | undefined): SupportedLocale | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  const base = trimmed.split(/[-_]/)[0];
  return SUPPORTED_LOCALES.find((locale) => locale === base) ?? null;
}

/**
 * 1. 処理名: URLクエリからのロケール抽出
 * 2. 処理概要: URLクエリ文字列の lang パラメータからサポート対象ロケールを抽出する
 * 3. 実装理由: 共有URLやテスト時のクエリ指定（?lang=ja 等）を最優先で反映するため
 *
 * @param search location.search 形式のクエリ文字列
 * @returns 抽出された SupportedLocale（未指定または非対応時は null）
 */
export function extractLocaleFromSearch(search: string | undefined): SupportedLocale | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  return normalizeLocale(params.get('lang'));
}

/**
 * 1. 処理名: 初期ロケール決定関数
 * 2. 処理概要: URLクエリ > 保存済み設定 > ブラウザ言語 > デフォルト("en") の優先順位でロケールを解決する
 * 3. 実装理由: ユーザーの明示指定・過去設定・環境言語を予測可能な順序で決定するため
 *
 * @param sources 判定入力ソース
 * @returns 解決された SupportedLocale
 */
export function detectInitialLocale(sources: LocaleDetectionSources): SupportedLocale {
  return (
    extractLocaleFromSearch(sources.search) ??
    normalizeLocale(sources.storedLocale) ??
    normalizeLocale(sources.navigatorLanguage) ??
    'en'
  );
}

/**
 * 1. 処理名: 保存済みロケール読込関数
 * 2. 処理概要: ストレージから保存済みロケールを読み取り正規化して返す
 * 3. 実装理由: ストレージアクセス失敗時も例外を出さず安全にフォールバックするため
 *
 * @param storage ロケールストレージ
 * @returns 保存済みロケール（未保存・無効・例外時は null）
 */
export function loadStoredLocale(storage: LocaleStorage | null): SupportedLocale | null {
  if (!storage) return null;
  try {
    return normalizeLocale(storage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return null;
  }
}

/**
 * 1. 処理名: ロケール永続化関数
 * 2. 処理概要: 選択されたロケールをストレージへ保存する
 * 3. 実装理由: プライベートブラウズ等の例外を吸収しつつ設定を永続化するため
 *
 * @param locale 保存するロケール
 * @param storage ロケールストレージ
 * @returns なし
 */
export function saveStoredLocale(locale: SupportedLocale, storage: LocaleStorage | null): void {
  if (!storage) return;
  try {
    storage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // ストレージ容量制限・プライベートモード等は無視
  }
}

/**
 * 1. 処理名: デフォルトロケールストレージ取得
 * 2. 処理概要: ブラウザ環境であれば window.localStorage を安全に返す
 * 3. 実装理由: Node 環境や localStorage 禁止環境での参照エラーを防ぐため
 *
 * @returns LocaleStorage または null
 */
export function getDefaultLocaleStorage(): LocaleStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 1. 処理名: ブラウザ環境のロケール判定ソース収集
 * 2. 処理概要: window.location.search / localStorage / navigator.language を安全に収集する
 * 3. 実装理由: i18n 初期化時の副作用を1箇所に集約し、テスト時は引数の既定値外から注入可能にするため
 *
 * @returns LocaleDetectionSources
 */
export function collectBrowserLocaleSources(): LocaleDetectionSources {
  const storage = getDefaultLocaleStorage();
  const search = typeof window !== 'undefined' ? window.location.search : undefined;
  const navigatorLanguage = typeof navigator !== 'undefined' ? navigator.language : undefined;
  return {
    search,
    storedLocale: loadStoredLocale(storage),
    navigatorLanguage,
  };
}
