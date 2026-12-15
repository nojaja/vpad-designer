import type { ClientConnectionStatus } from '../sync/trysteroClient.ts';

/**
 * 1. 処理名: 応答遅延警告しきい値定数
 * 2. 処理概要: ホスト探索またはスナップショット受信がこの秒数以上停滞した場合にヒントを表示する
 * 3. 実装理由: 長時間応答がない待機画面でユーザーへ現在の詰まり箇所と対処法を伝えるため
 */
export const WAITING_STALL_THRESHOLD_SEC = 10;

/**
 * 1. 処理名: 待機フェーズ型
 * 2. 処理概要: スナップショット受信前の詳細状態（探索中・接続済待機・探索停滞・受信停滞・切断）を表す
 * 3. 実装理由: 待機カードの表示文言・アイコン色・トラブルシューティング案内を一貫して制御するため
 */
export type WaitingPhase =
  | 'searching'
  | 'connected_waiting'
  | 'searching_stalled'
  | 'snapshot_stalled'
  | 'disconnected';

/**
 * 1. 処理名: 待機ステータスメッセージキー型
 * 2. 処理概要: i18n 翻訳辞書と厳密に一致するステータスメッセージキーのリテラル型を定義する
 * 3. 実装理由: react-i18next の厳格なキー型チェックを満たしタイポを防ぐため
 */
export type WaitingStatusMessageKey =
  | 'client.statusSearchingHost'
  | 'client.statusSearchingStalled'
  | 'client.statusConnectedWaiting'
  | 'client.statusSnapshotStalled'
  | 'client.statusDisconnected';

/**
 * 1. 処理名: 待機ヒントメッセージキー型
 * 2. 処理概要: i18n 翻訳辞書と厳密に一致するトラブルシューティングヒントキーのリテラル型を定義する
 * 3. 実装理由: react-i18next の厳格なキー型チェックを満たし存在しないキー参照を防ぐため
 */
export type WaitingHintKey =
  | 'client.hintCheckShareModal'
  | 'client.hintCheckRoomId'
  | 'client.hintCheckClockAndNetwork'
  | 'client.hintPressRunOrResend'
  | 'client.hintRetryConnection'
  | 'client.hintHostClosedOrRegenerated';

/**
 * 1. 処理名: 待機ステータス表示情報型
 * 2. 処理概要: 待機カードが描画に必要なフェーズ、停滞フラグ、ホスト接続有無、i18nキー群を保持する
 * 3. 実装理由: UIコンポーネントから分岐ロジックを分離し認知的複雑度とテスト容易性を確保するため
 */
export interface WaitingStatusInfo {
  phase: WaitingPhase;
  isStalled: boolean;
  hasHostPeer: boolean;
  statusMessageKey: WaitingStatusMessageKey;
  hintKeys: readonly WaitingHintKey[];
}

const SEARCHING_HINTS: readonly WaitingHintKey[] = [
  'client.hintCheckShareModal',
  'client.hintCheckRoomId',
  'client.hintCheckClockAndNetwork',
];

const SNAPSHOT_STALLED_HINTS: readonly WaitingHintKey[] = ['client.hintPressRunOrResend', 'client.hintRetryConnection'];

const DISCONNECTED_HINTS: readonly WaitingHintKey[] = [
  'client.hintHostClosedOrRegenerated',
  'client.hintRetryConnection',
];

const WAITING_STATUS_TABLE: Record<WaitingPhase, WaitingStatusInfo> = {
  searching: {
    phase: 'searching',
    isStalled: false,
    hasHostPeer: false,
    statusMessageKey: 'client.statusSearchingHost',
    hintKeys: [],
  },
  searching_stalled: {
    phase: 'searching_stalled',
    isStalled: true,
    hasHostPeer: false,
    statusMessageKey: 'client.statusSearchingStalled',
    hintKeys: SEARCHING_HINTS,
  },
  connected_waiting: {
    phase: 'connected_waiting',
    isStalled: false,
    hasHostPeer: true,
    statusMessageKey: 'client.statusConnectedWaiting',
    hintKeys: [],
  },
  snapshot_stalled: {
    phase: 'snapshot_stalled',
    isStalled: true,
    hasHostPeer: true,
    statusMessageKey: 'client.statusSnapshotStalled',
    hintKeys: SNAPSHOT_STALLED_HINTS,
  },
  disconnected: {
    phase: 'disconnected',
    isStalled: true,
    hasHostPeer: false,
    statusMessageKey: 'client.statusDisconnected',
    hintKeys: DISCONNECTED_HINTS,
  },
};

/**
 * 1. 処理名: クライアント待機ステータス解決関数
 * 2. 処理概要: 現在の接続状態と待機経過秒数から、表示すべき待機フェーズとヒントキー一覧を返す
 * 3. 実装理由: 「スナップショット受信を待機中...」のまま無応答になる原因をユーザーへ明示するため
 *
 * @param status P2P接続状態
 * @param elapsedSec 待機経過秒数
 * @returns 待機ステータス表示情報
 */
export function resolveWaitingStatus(status: ClientConnectionStatus, elapsedSec: number): WaitingStatusInfo {
  if (status === 'disconnected') {
    return WAITING_STATUS_TABLE.disconnected;
  }
  const isStalled = elapsedSec >= WAITING_STALL_THRESHOLD_SEC;
  if (status === 'connected') {
    return WAITING_STATUS_TABLE[isStalled ? 'snapshot_stalled' : 'connected_waiting'];
  }
  return WAITING_STATUS_TABLE[isStalled ? 'searching_stalled' : 'searching'];
}
