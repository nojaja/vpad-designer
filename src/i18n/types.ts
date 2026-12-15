import type en from './locales/en.json';

/**
 * 1. 処理名: サポート言語定数配列
 * 2. 処理概要: アプリケーションがサポートするロケールコードの一覧を定義する
 * 3. 実装理由: 言語判定とUIセレクタの単一の真実源（Single Source of Truth）とするため
 */
export const SUPPORTED_LOCALES = ['en', 'ja'] as const;

/**
 * 1. 処理名: サポート言語型
 * 2. 処理概要: SUPPORTED_LOCALES から導出されるロケール識別子のユニオン型
 * 3. 実装理由: 不正な言語コードの指定をコンパイル時に防止するため
 */
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

/**
 * 1. 処理名: i18next 型拡張
 * 2. 処理概要: en.json を基準辞書として i18next の翻訳キー補完と型検証を有効化する
 * 3. 実装理由: 翻訳キーのタイポや存在しないキー参照を型レベルで検出するため
 */
declare module 'i18next' {
  /**
   * 1. 処理名: i18next カスタム型オプション
   * 2. 処理概要: デフォルト名前空間・null返却禁止・翻訳リソース型を定義する
   * 3. 実装理由: t() の戻り値を常に string に保証しリソース型を厳格化するため
   */
  interface CustomTypeOptions {
    defaultNS: 'translation';
    returnNull: false;
    resources: {
      translation: typeof en;
    };
  }
}
