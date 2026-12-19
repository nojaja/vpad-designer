import { getRelaySockets, type Room } from 'trystero';
import type { VPadProject } from '../schema/types.ts';
import { validateProject } from '../schema/validator.ts';

/**
 * 1. 処理名: Trystero アプリケーションID定数
 * 2. 処理概要: Host と Client が同一の WebRTC シグナリング空間を共有するための識別子
 * 3. 実装理由: docs/specs/live-mobile-sync.md のプロトコル仕様に準拠するため
 */
export const VPAD_SYNC_APP_ID = 'vpad-designer-v1';

/**
 * 1. 処理名: 安定 Nostr リレーURL一覧定数
 * 2. 処理概要: trystero のデフォルトリレー群に含まれる死活・互換性問題の多いリレーを避け、疎通確認済みの安定リレーを指定する
 * 3. 実装理由: wss://nostr.azzamo.net 接続失敗、wss://relay.angor.io リレー拒否、wss://relay.damus.io の断続的な WebSocket 接続失敗を防ぐため
 */
export const VPAD_NOSTR_RELAY_URLS: string[] = [
  'wss://relay.snort.social',
  'wss://relay.ditto.pub',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://yabu.me',
];

/**
 * 1. 処理名: Trystero ルーム接続設定型
 * 2. 処理概要: joinRoom へ渡す appId および Nostr リレー設定の型を定義する
 * 3. 実装理由: Host と Client で同一のリレー設定を型安全に共有するため
 */
export interface TrysteroJoinConfig {
  appId: string;
  relayConfig: {
    urls: string[];
    warnOnRelayFailure: boolean;
  };
}

/**
 * 1. 処理名: Trystero ルーム接続設定生成
 * 2. 処理概要: Host と Client で共通利用する joinRoom 用設定オブジェクトを返す
 * 3. 実装理由: 両端で確実に同一リレーへ接続し、リレー失敗時の不要な警告ログを抑止するため
 *
 * @returns TrysteroJoinConfig
 */
export function createTrysteroJoinConfig(): TrysteroJoinConfig {
  return {
    appId: VPAD_SYNC_APP_ID,
    relayConfig: {
      urls: VPAD_NOSTR_RELAY_URLS,
      warnOnRelayFailure: false,
    },
  };
}

/**
 * 1. 処理名: スナップショット最大ペイロードサイズ
 * 2. 処理概要: WebRTC DataChannel 送信時の安全上限（256KB）を定義する
 * 3. 実装理由: 過大なJSON送信による接続切断や遅延を防止するため
 */
export const MAX_SNAPSHOT_BYTES = 256 * 1024;

/**
 * 1. 処理名: 同期表示オプション型
 * 2. 処理概要: グリッド・サムゾーン・設計注釈・HUDの表示フラグを定義する
 * 3. 実装理由: Host と Client で描画オーバーレイ状態を一致させるため
 */
export interface SyncDisplayOptions {
  showGrid: boolean;
  showThumbZone: boolean;
  showAnnotations: boolean;
  showHud: boolean;
  showSafeArea?: boolean;
}

/**
 * 1. 処理名: スナップショット配信ペイロード型
 * 2. 処理概要: Host が「実行」時に全 Client へ送信する確定スナップショット構造を定義する
 * 3. 実装理由: rev 番号と確定済みプロジェクト定義をアトミックに配信するため
 */
export interface SyncSnapshotPayload {
  rev: number;
  sentAt: number;
  displayOptions: SyncDisplayOptions;
  project: VPadProject;
}

/**
 * 1. 処理名: クライアント接続挨拶ペイロード型
 * 2. 処理概要: Client 接続時に端末識別子や解像度情報を Host へ通知する構造を定義する
 * 3. 実装理由: 共有モーダルの接続クライアント一覧へ端末情報を表示するため
 */
export interface ClientHelloPayload {
  clientId: string;
  deviceLabel: string;
  screenW: number;
  screenH: number;
  dpr: number;
}

/**
 * 1. 処理名: クライアント適用完了通知ペイロード型
 * 2. 処理概要: Client が受信した rev のスナップショットを適用完了したことを Host へ返す
 * 3. 実装理由: PC 側共有モーダルで各端末の同期済みリビジョンを表示するため
 */
export interface ClientAckPayload {
  clientId: string;
  appliedRev: number;
}

/**
 * 1. 処理名: 接続中クライアント情報型
 * 2. 処理概要: Host が保持する各接続ピアの端末情報・適用済み rev・最終同期時刻を表す
 * 3. 実装理由: ShareModal の接続一覧表示と状態管理に使用するため
 */
export interface ConnectedPeerInfo {
  peerId: string;
  clientId: string;
  deviceLabel: string;
  appliedRev: number | null;
  lastSyncAt: number | null;
}

const ROOM_CHARSET = 'abcdefghjkmnpqrstuvwxyz23456789';

/**
 * 1. 処理名: ランダム Room ID 生成
 * 2. 処理概要: 暗号論的乱数を用いて推測困難な英数字 Room ID を生成する
 * 3. 実装理由: 第三者による意図しないルーム参加を防ぐため
 *
 * @param length ID文字数（既定 8）
 * @returns 生成された Room ID
 */
export function generateRoomId(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let result = '';
  for (let i = 0; i < length; i += 1) {
    result += ROOM_CHARSET[bytes[i] % ROOM_CHARSET.length];
  }
  return result;
}

/**
 * 1. 処理名: クライアント接続URL構築
 * 2. 処理概要: 現在のホストURLをベースに ?mode=client&room=<roomId> のURLを生成する
 * 3. 実装理由: QRコードおよび別タブプレビューリンクで正しい実機検証URLを共有するため
 *
 * @param baseHref ベースURL
 * @param roomId ルームID
 * @returns クライアント用URL文字列
 */
export function buildClientShareUrl(baseHref: string, roomId: string): string {
  const url = new URL(baseHref);
  url.searchParams.set('mode', 'client');
  url.searchParams.set('room', roomId);
  return url.toString();
}

/**
 * 1. 処理名: 受信スナップショット検証
 * 2. 処理概要: WebRTC 経由で受信した不明ペイロードが有効な SyncSnapshotPayload か検証する
 * 3. 実装理由: 不正なメッセージによるクライアントランタイムのクラッシュを防ぐため
 *
 * @param raw 受信データ
 * @returns 検証済み SyncSnapshotPayload（不正時は null）
 */
export function validateSnapshotPayload(raw: unknown): SyncSnapshotPayload | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.rev !== 'number' || typeof obj.sentAt !== 'number') return null;
  if (typeof obj.displayOptions !== 'object' || obj.displayOptions === null) return null;
  const validation = validateProject(obj.project);
  if (!validation.ok) return null;
  return {
    rev: obj.rev,
    sentAt: obj.sentAt,
    displayOptions: obj.displayOptions as SyncDisplayOptions,
    project: validation.project,
  };
}

/**
 * 1. 処理名: リレーWebSocket集計結果型
 * 2. 処理概要: 各NostrリレーWebSocketの接続状態別件数を保持する
 * 3. 実装理由: Host/Client双方でリレー接続状況を数値・状態で可視化するため
 */
export interface RelaySocketSummary {
  totalRelays: number;
  openRelays: number;
  connectingRelays: number;
  closedRelays: number;
}

/**
 * 1. 処理名: 同期セッションエラー型
 * 2. 処理概要: trystero room.onError で検知したエラーコード・詳細メッセージ・発生時刻を保持する
 * 3. 実装理由: リレー失敗やWebRTC(ICE/DTLS)失敗をUIへ正確に伝えるため
 */
export interface SyncSessionError {
  code: string;
  message: string;
  occurredAt: number;
}

/**
 * 1. 処理名: リレーWebSocket接続状態集計
 * 2. 処理概要: readyState（0:CONNECTING, 1:OPEN, 2/3:CLOSING/CLOSED）に応じて接続数を集計する
 * 3. 実装理由: リレー未接続とP2P失敗を明確に切り分けるため
 *
 * @param sockets リレーURLをキーとするWebSocket相当オブジェクトマップ
 * @returns リレー接続数サマリー
 */
export function summarizeRelaySockets(sockets: Record<string, { readyState: number }>): RelaySocketSummary {
  let openRelays = 0;
  let connectingRelays = 0;
  let closedRelays = 0;
  const entries = Object.values(sockets);
  for (const sock of entries) {
    if (sock.readyState === 1) {
      openRelays += 1;
    } else if (sock.readyState === 0) {
      connectingRelays += 1;
    } else {
      closedRelays += 1;
    }
  }
  return {
    totalRelays: entries.length,
    openRelays,
    connectingRelays,
    closedRelays,
  };
}

/**
 * 1. 処理名: 現在のリレー接続状況取得
 * 2. 処理概要: trystero の getRelaySockets() を安全に呼び出して接続数サマリーを返す
 * 3. 実装理由: 共有モーダルや待機カードから1秒ポーリングで最新リレー状況を取得するため
 *
 * @returns リレー接続数サマリー
 */
export function getRelaySocketSummary(): RelaySocketSummary {
  try {
    return summarizeRelaySockets(getRelaySockets());
  } catch {
    return { totalRelays: 0, openRelays: 0, connectingRelays: 0, closedRelays: 0 };
  }
}

/**
 * 1. 処理名: ルームアクション群生成ヘルパー
 * 2. 処理概要: Host と Client で共通利用する 4 つの Trystero MessageAction を生成する
 * 3. 実装理由: チャンネル名定数とアクション初期化コードの重複を排除するため
 *
 * @param room Trystero Room インスタンス
 * @returns snapAction, dispAction, helloAction, ackAction のマップ
 */
export function createSyncActions(room: Room) {
  return {
    snapAction: room.makeAction('syncSnap'),
    dispAction: room.makeAction('syncDisp'),
    helloAction: room.makeAction('cliHello'),
    ackAction: room.makeAction('cliAck'),
  };
}
