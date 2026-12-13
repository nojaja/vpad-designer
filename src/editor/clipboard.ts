import type { ActorNode, ControlNode, VPadProject } from '../schema/types.ts';

/**
 * 1. 処理名: クリップボード保存キー
 * 2. 処理概要: 同一オリジンの別タブ間でコピーデータを共有するための localStorage キー
 * 3. 実装理由: システムクリップボードと併用し、別タブ貼り付けの確実性を高めるため
 */
export const CLIPBOARD_STORAGE_KEY = 'vpad-designer:clipboard';

/**
 * 1. 処理名: クリップボードペイロード型
 * 2. 処理概要: コピーされたコントローラUI部品またはダミーアクター配列の識別付きデータ構造
 * 3. 実装理由: 通常のテキストコピーと区別し、別タブ間でも安全に復元できるようにするため
 */
export type VPadClipboardPayload =
  | { vpadClipboard: 1; kind: 'control'; items: ControlNode[] }
  | { vpadClipboard: 1; kind: 'actor'; items: ActorNode[] };

/**
 * 1. 処理名: 選択対象参照型
 * 2. 処理概要: クリップボード生成に必要な選択種別とID一覧の最小構造
 * 3. 実装理由: editorStore への循環依存を避けつつ選択状態を受け取るため
 */
export type ClipboardSelectionRef = { kind: 'canvas' } | { kind: 'actor' | 'control'; ids: string[] };

/**
 * 1. 処理名: ストレージ最小インターフェース
 * 2. 処理概要: localStorage 互換の読み書きメソッドを定義する
 * 3. 実装理由: 単体テスト時にモックストレージを注入可能にするため
 */
export interface ClipboardStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/**
 * 1. 処理名: オブジェクト判定ヘルパー
 * 2. 処理概要: 値が null 以外のプレーンオブジェクトであるか判定する
 * 3. 実装理由: クリップボードJSONの安全な型ガードに使用するため
 *
 * @param value 判定対象
 * @returns オブジェクトであれば true
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 1. 処理名: コントローラUIノード妥当性検証
 * 2. 処理概要: 貼り付け対象の ControlNode が必須フィールドを備えているか確認する
 * 3. 実装理由: 破損データや無関係なJSONの貼り付けによるランタイムエラーを防ぐため
 *
 * @param item 検証対象
 * @returns 有効な ControlNode 構造であれば true
 */
function isValidControlItem(item: unknown): item is ControlNode {
  if (!isRecord(item)) return false;
  if (typeof item.id !== 'string' || item.id.length === 0) return false;
  if (typeof item.type !== 'string' || item.type.length === 0) return false;
  if (!isRecord(item.transform) || typeof item.transform.x !== 'number' || typeof item.transform.y !== 'number') {
    return false;
  }
  return isRecord(item.appearance) && typeof item.appearance.label === 'string';
}

/**
 * 1. 処理名: アクターノード妥当性検証
 * 2. 処理概要: 貼り付け対象の ActorNode が必須フィールドを備えているか確認する
 * 3. 実装理由: 不正なアクターデータの貼り付けによる描画・実行エラーを防ぐため
 *
 * @param item 検証対象
 * @returns 有効な ActorNode 構造であれば true
 */
function isValidActorItem(item: unknown): item is ActorNode {
  if (!isRecord(item)) return false;
  if (typeof item.id !== 'string' || item.id.length === 0) return false;
  if (typeof item.type !== 'string' || item.type.length === 0) return false;
  return typeof item.x === 'number' && typeof item.y === 'number';
}

/**
 * 1. 処理名: 選択アイテムからクリップボードペイロード生成
 * 2. 処理概要: 現在の選択状態に対応するアイテムをディープクローンしてペイロードを構築する
 * 3. 実装理由: コピー元の編集影響を受けない独立したコピーデータを生成するため
 *
 * @param doc 編集中のプロジェクト
 * @param selection 現在の選択状態
 * @returns 生成されたペイロード（未選択時は null）
 */
export function buildClipboardPayload(doc: VPadProject, selection: ClipboardSelectionRef): VPadClipboardPayload | null {
  if (selection.kind === 'canvas' || selection.ids.length === 0) return null;
  const idSet = new Set(selection.ids);
  if (selection.kind === 'control') {
    const items = doc.controls.filter((c) => idSet.has(c.id)).map((c) => JSON.parse(JSON.stringify(c)) as ControlNode);
    return items.length > 0 ? { vpadClipboard: 1, kind: 'control', items } : null;
  }
  const items = doc.actors.filter((a) => idSet.has(a.id)).map((a) => JSON.parse(JSON.stringify(a)) as ActorNode);
  return items.length > 0 ? { vpadClipboard: 1, kind: 'actor', items } : null;
}

/**
 * 1. 処理名: クリップボードペイロード直列化
 * 2. 処理概要: VPadClipboardPayload を JSON 文字列へ変換する
 * 3. 実装理由: システムクリップボードおよび localStorage へ文字列として保存するため
 *
 * @param payload クリップボードペイロード
 * @returns JSON 文字列
 */
export function serializeClipboardPayload(payload: VPadClipboardPayload): string {
  return JSON.stringify(payload);
}

/**
 * 1. 処理名: クリップボード文字列解析
 * 2. 処理概要: クリップボードから取得した文字列を検証し VPadClipboardPayload へ復元する
 * 3. 実装理由: 外部クリップボード上の別テキストや不正データを安全に除外するため
 *
 * @param raw クリップボード生文字列
 * @returns 有効なペイロード（無効時は null）
 */
export function parseClipboardPayload(raw: string): VPadClipboardPayload | null {
  if (!raw || raw.trim().length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.vpadClipboard !== 1 || !Array.isArray(parsed.items) || parsed.items.length === 0) {
    return null;
  }
  if (parsed.kind === 'control' && parsed.items.every(isValidControlItem)) {
    return { vpadClipboard: 1, kind: 'control', items: parsed.items };
  }
  if (parsed.kind === 'actor' && parsed.items.every(isValidActorItem)) {
    return { vpadClipboard: 1, kind: 'actor', items: parsed.items };
  }
  return null;
}

/**
 * 1. 処理名: デフォルトストレージ解決
 * 2. 処理概要: ブラウザ環境から localStorage を安全に取得する
 * 3. 実装理由: SSR・テスト環境およびストレージ制限環境での例外発生を防ぐため
 *
 * @returns localStorage 互換オブジェクトまたは null
 */
function resolveDefaultStorage(): ClipboardStorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * 1. 処理名: クリップボードストレージ書き込み
 * 2. 処理概要: シリアライズ済みコピーデータを localStorage へ保存する
 * 3. 実装理由: 同一オリジン内の別タブでクリップボード権限に依存せず貼り付け可能にするため
 *
 * @param serialized JSON 文字列
 * @param storage 任意のストレージ実装
 * @returns なし
 */
export function writeClipboardStorage(serialized: string, storage?: ClipboardStorageLike): void {
  const target = storage ?? resolveDefaultStorage();
  if (!target) return;
  try {
    target.setItem(CLIPBOARD_STORAGE_KEY, serialized);
  } catch {
    // ストレージ容量超過やアクセス制限時は無視する
  }
}

/**
 * 1. 処理名: クリップボードストレージ読み取り
 * 2. 処理概要: localStorage に保存されたコピーデータを取得する
 * 3. 実装理由: システムクリップボードにデータがない場合の別タブ間フォールバックとして利用するため
 *
 * @param storage 任意のストレージ実装
 * @returns 保存済み JSON 文字列（未保存時は null）
 */
export function readClipboardStorage(storage?: ClipboardStorageLike): string | null {
  const target = storage ?? resolveDefaultStorage();
  if (!target) return null;
  try {
    return target.getItem(CLIPBOARD_STORAGE_KEY);
  } catch {
    return null;
  }
}
