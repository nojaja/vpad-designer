/**
 * 1. 処理名: 前回ルームID保存キー
 * 2. 処理概要: localStorage にクライアントの前回接続ルームIDを保持するためのキー名
 * 3. 実装理由: 再接続ボタン押下時に前回と同一の WebRTC ルームへ再接続するため
 */
export const LAST_ROOM_STORAGE_KEY = 'vpad-designer:last-room-id';

const ROOM_ID_PATTERN = /^[a-zA-Z0-9_-]{3,64}$/;

/**
 * 1. 処理名: クライアントURL解析結果型
 * 2. 処理概要: クエリ文字列がクライアントモードか否かと指定されたルームIDを表す
 * 3. 実装理由: room パラメータの有無に関わらずクライアント画面へ遷移させるため
 */
export interface ClientModeRoute {
  isClient: boolean;
  roomId: string | null;
}

/**
 * 1. 処理名: ストレージ読取インターフェース
 * 2. 処理概要: localStorage 互換の最小インターフェースを定義する
 * 3. 実装理由: テスト時にインメモリストレージへ差し替え可能にするため
 */
export interface ClientRoomStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

/**
 * 1. 処理名: ルームID形式検証ヘルパー
 * 2. 処理概要: 文字列をトリムし、ルームIDとして有効な形式であればその値を返す
 * 3. 実装理由: QR文字列や保存値から不正なルームIDを除外するため
 *
 * @param value 検証対象文字列
 * @returns 正規化済みルームID（不正時は null）
 */
export function normalizeRoomId(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  return ROOM_ID_PATTERN.test(trimmed) ? trimmed : null;
}

/**
 * 1. 処理名: クライアントモードURLクエリ解析
 * 2. 処理概要: URLSearchParams を解析しクライアントモード判定とルームIDを返す
 * 3. 実装理由: ?mode=client（room省略可）で実機クライアント画面を起動するため
 *
 * @param search location.search 相当のクエリ文字列
 * @returns クライアントモード判定結果
 */
export function parseClientModeFromSearch(search: string): ClientModeRoute {
  const params = new URLSearchParams(search);
  if (params.get('mode') !== 'client') {
    return { isClient: false, roomId: null };
  }
  return {
    isClient: true,
    roomId: normalizeRoomId(params.get('room')),
  };
}

/**
 * 1. 処理名: QRテキストからルームID抽出
 * 2. 処理概要: QRスキャン結果または手入力文字列から接続先ルームIDを抽出する
 * 3. 実装理由: 共有URL形式・相対クエリ形式・直接ルームID入力を統一的に扱うため
 *
 * @param raw QRデコード文字列または入力文字列
 * @returns 抽出したルームID（無効な場合は null）
 */
export function extractRoomIdFromQrText(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return extractRoomFromUrlString(trimmed);
  }
  if (trimmed.startsWith('?')) {
    return extractRoomFromSearchParams(new URLSearchParams(trimmed));
  }
  return normalizeRoomId(trimmed);
}

/**
 * 1. 処理名: URL文字列からのルームID抽出
 * 2. 処理概要: URLオブジェクトをパースし、クエリパラメータからルームIDを取得する
 * 3. 実装理由: extractRoomIdFromQrText の認知的複雑度を抑え不正URLを安全に弾くため
 *
 * @param urlStr URL文字列
 * @returns 抽出したルームID（無効時は null）
 */
function extractRoomFromUrlString(urlStr: string): string | null {
  try {
    const parsed = new URL(urlStr);
    return extractRoomFromSearchParams(parsed.searchParams);
  } catch {
    return null;
  }
}

/**
 * 1. 処理名: SearchParams からのルームID抽出
 * 2. 処理概要: mode パラメータが client 以外でないことを確認し room パラメータを検証する
 * 3. 実装理由: 別モードURLの誤認識を防止するため
 *
 * @param params URLSearchParams
 * @returns 抽出したルームID（無効時は null）
 */
function extractRoomFromSearchParams(params: URLSearchParams): string | null {
  const mode = params.get('mode');
  if (mode !== null && mode !== 'client') return null;
  return normalizeRoomId(params.get('room'));
}

/**
 * 1. 処理名: デフォルトストレージ取得
 * 2. 処理概要: ブラウザ環境であれば window.localStorage を安全に返す
 * 3. 実装理由: プライベートブラウズや Node 環境での参照エラーを防ぐため
 *
 * @returns localStorage または null
 */
function getDefaultStorage(): ClientRoomStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 1. 処理名: 前回ルームID読込
 * 2. 処理概要: ストレージに保存された前回のルームIDを取得し検証して返す
 * 3. 実装理由: クライアント起動時に「再接続」ボタンの有効状態と接続先を決定するため
 *
 * @param storage ストレージ（省略時は localStorage）
 * @returns 保存済みルームID（未保存・無効時は null）
 */
export function loadLastRoomId(storage: ClientRoomStorage | null = getDefaultStorage()): string | null {
  if (!storage) return null;
  try {
    return normalizeRoomId(storage.getItem(LAST_ROOM_STORAGE_KEY));
  } catch {
    return null;
  }
}

/**
 * 1. 処理名: 前回ルームID保存
 * 2. 処理概要: 有効なルームIDをストレージへ永続化する
 * 3. 実装理由: 次回アクセス時や切断後に「再接続」で同じルームへ接続可能にするため
 *
 * @param roomId 保存するルームID
 * @param storage ストレージ（省略時は localStorage）
 * @returns なし
 */
export function saveLastRoomId(roomId: string, storage: ClientRoomStorage | null = getDefaultStorage()): void {
  const valid = normalizeRoomId(roomId);
  if (!valid || !storage) return;
  try {
    storage.setItem(LAST_ROOM_STORAGE_KEY, valid);
  } catch {
    // ストレージ容量制限・プライベートモード等は無視
  }
}

/**
 * 1. 処理名: 初期再接続候補ルームID解決
 * 2. 処理概要: URLにルームIDがあれば保存して返し、無ければ保存済みルームIDを返す
 * 3. 実装理由: 外部QR起動とブックマーク起動の両方で「再接続」の初期候補を揃えるため
 *
 * @param urlRoomId URLクエリから取得したルームID
 * @param storage ストレージ（省略時は localStorage）
 * @returns 再接続候補のルームID（存在しない場合は null）
 */
export function resolveInitialReconnectRoomId(
  urlRoomId: string | null,
  storage: ClientRoomStorage | null = getDefaultStorage(),
): string | null {
  const validUrlRoom = normalizeRoomId(urlRoomId);
  if (validUrlRoom) {
    saveLastRoomId(validUrlRoom, storage);
    return validUrlRoom;
  }
  return loadLastRoomId(storage);
}

/**
 * 1. 処理名: 初期自動接続ルームID解決
 * 2. 処理概要: 共有URLクエリに有効な roomId が含まれている場合のみ、起動時の自動接続先として返す
 * 3. 実装理由: 共有URLで開いた初回アクセス時に「再接続」ボタン押下なしで即座に接続開始するため
 *
 * @param urlRoomId URLクエリから取得したルームID
 * @returns 自動接続するルームID（未指定・不正時は null）
 */
export function resolveInitialActiveRoomId(urlRoomId: string | null): string | null {
  return normalizeRoomId(urlRoomId);
}
