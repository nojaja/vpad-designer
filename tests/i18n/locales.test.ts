import { describe, expect, it } from 'vitest';
import en from '../../src/i18n/locales/en.json';
import ja from '../../src/i18n/locales/ja.json';
import { SUPPORTED_LOCALES, type SupportedLocale } from '../../src/i18n/types.ts';

const LOCALE_RESOURCES: Record<SupportedLocale, Record<string, unknown>> = {
  en,
  ja,
};

const PLACEHOLDER_REGEX = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/**
 * 1. 処理名: プレーンオブジェクト判定ヘルパー
 * 2. 処理概要: 値が配列や null ではないレコードオブジェクトかどうかを判定する
 * 3. 実装理由: flattenMessages のネスト分岐を分離し認知的複雑度を10以下に抑えるため
 *
 * @param value 判定対象の値
 * @returns レコードオブジェクトであれば true
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 1. 処理名: 翻訳辞書フラット化ヘルパー
 * 2. 処理概要: ネストされた JSON オブジェクトをドット区切りのキーと文字列値のマップへ変換する
 * 3. 実装理由: 全言語間でキー構造・空文字・プレースホルダの一致を網羅検証するため
 *
 * @param obj 対象オブジェクト
 * @param prefix 現在のキープレフィックス
 * @returns フラット化されたキー・値マップ
 */
function flattenMessages(obj: Record<string, unknown>, prefix = ''): Map<string, string> {
  const result = new Map<string, string>();
  for (const [key, value] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (!isRecord(value)) {
      result.set(fullKey, typeof value === 'string' ? value : '');
      continue;
    }
    for (const [childKey, childVal] of flattenMessages(value, fullKey)) {
      result.set(childKey, childVal);
    }
  }
  return result;
}

/**
 * 1. 処理名: 補間プレースホルダ抽出ヘルパー
 * 2. 処理概要: 翻訳文字列内の {{variable}} プレースホルダ名一覧をソート済み配列で返す
 * 3. 実装理由: 言語間で補間変数の過不足やタイポがないことを保証するため
 *
 * @param text 翻訳文字列
 * @returns ソート済みプレースホルダ名配列
 */
function extractPlaceholders(text: string): string[] {
  const matches = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER_REGEX)) {
    if (match[1]) {
      matches.add(match[1]);
    }
  }
  return [...matches].sort();
}

describe('i18n locale dictionaries', () => {
  const enMessages = flattenMessages(LOCALE_RESOURCES.en);
  const nonMasterLocales = SUPPORTED_LOCALES.filter((locale) => locale !== 'en');

  it('has non-empty string values for all keys in master locale (en)', () => {
    expect(enMessages.size).toBeGreaterThan(0);
    for (const [key, value] of enMessages) {
      expect(value.trim().length, `Master key "${key}" must not be empty`).toBeGreaterThan(0);
    }
  });

  it.each(nonMasterLocales)('matches master key structure, non-empty values, and placeholders for "%s"', (locale) => {
    const targetMessages = flattenMessages(LOCALE_RESOURCES[locale]);
    const enKeys = [...enMessages.keys()].sort();
    const targetKeys = [...targetMessages.keys()].sort();

    expect(targetKeys).toEqual(enKeys);

    for (const [key, enVal] of enMessages) {
      const targetVal = targetMessages.get(key) ?? '';
      expect(targetVal.trim().length, `Key "${key}" in "${locale}" must not be empty`).toBeGreaterThan(0);
      expect(extractPlaceholders(targetVal), `Placeholders mismatch at "${key}" in "${locale}"`).toEqual(
        extractPlaceholders(enVal),
      );
    }
  });
});
