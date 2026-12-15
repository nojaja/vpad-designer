/**
 * 1. 処理名: 入力確定結果型
 * 2. 処理概要: プロパティ入力欄の確定時に「値を設定」「値を削除」「確定しない」のいずれかを表す
 * 3. 実装理由: 基本設定編集と Overrides 編集で空欄の意味（削除／無効）を統一的に扱うため
 */
export type CommitResult<T> = { kind: 'set'; value: T } | { kind: 'clear' } | { kind: 'ignore' };

/**
 * 1. 処理名: 数値確定オプション型
 * 2. 処理概要: 上書き編集中か、空欄を許可するか、確定値の正規化関数を保持する
 * 3. 実装理由: parseNumberCommit の引数を簡潔に保つため
 */
export interface NumberCommitOptions {
  overrideMode: boolean;
  allowEmpty?: boolean;
  normalize?: (value: number) => number;
}

/**
 * 1. 処理名: 数値入力確定解釈
 * 2. 処理概要: 入力文字列を数値として解釈し、空欄・不正値・正規化を考慮した確定結果を返す
 * 3. 実装理由: フォーカスアウト／Enter 確定時に途中入力の不正値でデータを壊さないため
 *
 * @param raw 入力文字列
 * @param options 確定オプション
 * @returns 確定結果
 */
export function parseNumberCommit(raw: string, options: NumberCommitOptions): CommitResult<number> {
  if (raw.trim() === '') {
    return options.overrideMode || options.allowEmpty ? { kind: 'clear' } : { kind: 'ignore' };
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return { kind: 'ignore' };
  return { kind: 'set', value: options.normalize ? options.normalize(parsed) : parsed };
}

/**
 * 1. 処理名: テキスト入力確定解釈
 * 2. 処理概要: 上書き編集中の空欄は上書き削除、それ以外は入力文字列をそのまま確定値とする
 * 3. 実装理由: 未入力の項目を基本設定へ委ねる Overrides 編集仕様を実現するため
 *
 * @param raw 入力文字列
 * @param overrideMode 上書き編集中か
 * @returns 確定結果
 */
export function parseTextCommit(raw: string, overrideMode: boolean): CommitResult<string> {
  if (overrideMode && raw === '') return { kind: 'clear' };
  return { kind: 'set', value: raw };
}

/**
 * 1. 処理名: ノード名称入力確定解釈
 * 2. 処理概要: 前後の空白を除去し、空文字でなければ確定値、空文字なら無視を返す
 * 3. 実装理由: 部品やアクターの名称が空になって識別不能になるのを防ぐため
 *
 * @param raw 入力文字列
 * @returns 確定結果
 */
export function parseNodeNameCommit(raw: string): CommitResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { kind: 'ignore' };
  return { kind: 'set', value: trimmed };
}
