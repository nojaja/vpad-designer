import { describe, expect, test } from 'vitest';
import { parseNodeNameCommit, parseNumberCommit, parseTextCommit } from '../../src/editor/commitValue.ts';

describe('commitValue', () => {
  test('数値入力は有限数のみ確定し、正規化関数を適用する', () => {
    expect(parseNumberCommit('12.5', { overrideMode: false })).toEqual({ kind: 'set', value: 12.5 });
    expect(parseNumberCommit('abc', { overrideMode: false })).toEqual({ kind: 'ignore' });
    expect(parseNumberCommit('500', { overrideMode: false, normalize: (n) => Math.min(100, n) })).toEqual({
      kind: 'set',
      value: 100,
    });
  });

  test('空欄は上書き編集時と空許可時のみ値の削除となり、それ以外は無視される', () => {
    expect(parseNumberCommit('  ', { overrideMode: true })).toEqual({ kind: 'clear' });
    expect(parseNumberCommit('', { overrideMode: false, allowEmpty: true })).toEqual({ kind: 'clear' });
    expect(parseNumberCommit('', { overrideMode: false })).toEqual({ kind: 'ignore' });
  });

  test('テキスト入力は上書き編集時の空欄のみ削除となる', () => {
    expect(parseTextCommit('', true)).toEqual({ kind: 'clear' });
    expect(parseTextCommit('', false)).toEqual({ kind: 'set', value: '' });
    expect(parseTextCommit('ATK', true)).toEqual({ kind: 'set', value: 'ATK' });
  });

  test('ノード名称入力は前後空白をトリムし、空文字は無視する', () => {
    expect(parseNodeNameCommit('  攻撃ボタン  ')).toEqual({ kind: 'set', value: '攻撃ボタン' });
    expect(parseNodeNameCommit('   ')).toEqual({ kind: 'ignore' });
    expect(parseNodeNameCommit('')).toEqual({ kind: 'ignore' });
  });
});
