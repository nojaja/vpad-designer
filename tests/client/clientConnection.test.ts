import { describe, expect, test } from 'vitest';
import {
  extractRoomIdFromQrText,
  LAST_ROOM_STORAGE_KEY,
  loadLastRoomId,
  parseClientModeFromSearch,
  resolveInitialActiveRoomId,
  resolveInitialReconnectRoomId,
  saveLastRoomId,
} from '../../src/client/clientConnection.ts';

/**
 * 1. 処理名: インメモリストレージ生成ヘルパー
 * 2. 処理概要: localStorage 互換の getItem / setItem を持つテスト用モックストレージを返す
 * 3. 実装理由: Node 環境の単体テストでブラウザストレージ依存を排除するため
 *
 * @param initial 初期データ
 * @returns getItem / setItem を備えたストレージモック
 */
function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe('clientConnection', () => {
  test.each([
    { search: '', expected: { isClient: false, roomId: null } },
    { search: '?mode=editor', expected: { isClient: false, roomId: null } },
    { search: '?mode=client', expected: { isClient: true, roomId: null } },
    { search: '?mode=client&room=  ', expected: { isClient: true, roomId: null } },
    { search: '?mode=client&room=a7k9m2p4', expected: { isClient: true, roomId: 'a7k9m2p4' } },
  ])('parseClientModeFromSearch($search)', ({ search, expected }) => {
    expect(parseClientModeFromSearch(search)).toEqual(expected);
  });

  test.each([
    { raw: '', expected: null },
    { raw: '   ', expected: null },
    { raw: 'https://example.com/?mode=client&room=room1234', expected: 'room1234' },
    { raw: 'https://example.com/app/?mode=client&room=ab_cd-99', expected: 'ab_cd-99' },
    { raw: 'https://example.com/?mode=editor&room=room1234', expected: null },
    { raw: 'https://example.com/?mode=client', expected: null },
    { raw: '?mode=client&room=relRoom1', expected: 'relRoom1' },
    { raw: 'directRoom8', expected: 'directRoom8' },
    { raw: 'invalid room with spaces!', expected: null },
    { raw: 'ab', expected: null },
  ])('extractRoomIdFromQrText($raw)', ({ raw, expected }) => {
    expect(extractRoomIdFromQrText(raw)).toBe(expected);
  });

  test('saveLastRoomId と loadLastRoomId で前回ルームIDを永続化・復元できる', () => {
    const storage = createMemoryStorage();
    expect(loadLastRoomId(storage)).toBeNull();

    saveLastRoomId('  prevRoom1  ', storage);
    expect(loadLastRoomId(storage)).toBe('prevRoom1');
    expect(storage.getItem(LAST_ROOM_STORAGE_KEY)).toBe('prevRoom1');

    saveLastRoomId('invalid space', storage);
    expect(loadLastRoomId(storage)).toBe('prevRoom1');
  });

  test('resolveInitialReconnectRoomId は URL 指定を優先保存し、無指定時は保存済みIDを返す', () => {
    const storage = createMemoryStorage({ [LAST_ROOM_STORAGE_KEY]: 'savedRoom1' });
    expect(resolveInitialReconnectRoomId(null, storage)).toBe('savedRoom1');

    expect(resolveInitialReconnectRoomId('urlRoom2', storage)).toBe('urlRoom2');
    expect(loadLastRoomId(storage)).toBe('urlRoom2');
  });

  test('resolveInitialActiveRoomId は有効なURLルームIDのみ自動接続先として返す', () => {
    expect(resolveInitialActiveRoomId('shareRoom1')).toBe('shareRoom1');
    expect(resolveInitialActiveRoomId('  room_99  ')).toBe('room_99');
    expect(resolveInitialActiveRoomId(null)).toBeNull();
    expect(resolveInitialActiveRoomId('  ')).toBeNull();
    expect(resolveInitialActiveRoomId('invalid room!')).toBeNull();
  });
});
