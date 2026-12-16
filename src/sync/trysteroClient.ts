import { type DataPayload, joinRoom, type Room } from 'trystero';
import {
  type ClientAckPayload,
  type ClientHelloPayload,
  createSyncActions,
  createTrysteroJoinConfig,
  type SyncDisplayOptions,
  type SyncSessionError,
  type SyncSnapshotPayload,
  validateSnapshotPayload,
} from './protocol.ts';
import type { JoinRoomFn } from './trysteroHost.ts';

/**
 * 1. 処理名: クライアント接続状態型
 * 2. 処理概要: スマホ実機クライアントの P2P 接続ライフサイクル状態を表す
 * 3. 実装理由: ステータスチップの接続表示を切り替えるため
 */
export type ClientConnectionStatus = 'connecting' | 'connected' | 'disconnected';

/**
 * 1. 処理名: クライアントセッションコールバック型
 * 2. 処理概要: スナップショット受信・表示設定受信・接続状態変化の通知先を定義する
 * 3. 実装理由: UI コンポーネントと WebRTC 通信層の責務を分離するため
 */
export interface ClientSessionCallbacks {
  onSnapshot: (payload: SyncSnapshotPayload) => void;
  onDisplayOptions: (options: SyncDisplayOptions) => void;
  onStatusChange: (status: ClientConnectionStatus) => void;
  onError?: (error: SyncSessionError) => void;
}

/**
 * 1. 処理名: P2P クライアント同期セッションクラス
 * 2. 処理概要: スマホ実機側でルームへ参加し、スナップショット受信と ACK 返信を行う
 * 3. 実装理由: PC の「実行」押下ごとに最新レイアウトを自動反映するため
 */
export class TrysteroClientSession {
  private readonly room: Room;
  private readonly clientId: string;
  private readonly connectedPeers = new Set<string>();
  private readonly sendHelloAction: (data: DataPayload, peerId: string) => Promise<void>;
  private readonly sendAckAction: (data: DataPayload, peerId: string) => Promise<void>;

  /**
   * 1. 処理名: クライアントセッション初期化
   * 2. 処理概要: trystero ルームへ参加し、Host からのスナップショット受信ハンドラを登録する
   * 3. 実装理由: ?mode=client&room=... で開いた直後に自動接続を開始するため
   *
   * @param roomId ルームID
   * @param callbacks 受信通知コールバック群
   * @param joinFn ルーム参加関数（テストDI用）
   */
  constructor(
    public readonly roomId: string,
    private readonly callbacks: ClientSessionCallbacks,
    joinFn: JoinRoomFn = (cfg, id) => joinRoom(cfg, id),
  ) {
    this.clientId = `cli_${Math.random().toString(36).slice(2, 8)}`;
    this.callbacks.onStatusChange('connecting');
    this.room = joinFn(createTrysteroJoinConfig(), roomId);

    const { snapAction, dispAction, helloAction, ackAction } = createSyncActions(this.room);

    this.sendHelloAction = (data, peerId) => helloAction.send(data, { target: peerId });
    this.sendAckAction = (data, peerId) => ackAction.send(data, { target: peerId });

    this.room.onPeerJoin((ctx) => {
      this.connectedPeers.add(ctx.peerId);
      this.callbacks.onStatusChange('connected');
      this.sendClientHello(ctx.peerId);
    });
    this.room.onPeerLeave((ctx) => {
      this.connectedPeers.delete(ctx.peerId);
      if (this.connectedPeers.size === 0) {
        this.callbacks.onStatusChange('disconnected');
      }
    });
    this.room.onError?.((err) => {
      this.callbacks.onError?.({
        code: err.code,
        message: err.message,
        occurredAt: Date.now(),
      });
    });

    snapAction.onMessage((data, ctx) => {
      const valid = validateSnapshotPayload(data);
      if (!valid) return;
      this.callbacks.onSnapshot(valid);
      const ack: ClientAckPayload = { clientId: this.clientId, appliedRev: valid.rev };
      void this.sendAckAction(ack as unknown as DataPayload, ctx.peerId);
    });

    dispAction.onMessage((data) => {
      if (typeof data === 'object' && data !== null) {
        this.callbacks.onDisplayOptions(data as unknown as SyncDisplayOptions);
      }
    });
  }

  /**
   * 1. 処理名: クライアントセッション終了
   * 2. 処理概要: WebRTC ルームから離脱し切断状態を通知する
   * 3. 実装理由: コンポーネントアンマウント時のリソース解放のため
   *
   * @returns なし
   */
  public destroy(): void {
    void this.room.leave();
    this.callbacks.onStatusChange('disconnected');
  }

  /**
   * 1. 処理名: 端末情報挨拶送信
   * 2. 処理概要: 自端末の画面サイズと DPR をホストへ通知する
   * 3. 実装理由: 共有モーダルに接続端末の解像度ラベルを表示するため
   *
   * @param peerId ホストピアID
   * @returns なし
   */
  private sendClientHello(peerId: string): void {
    const w = typeof window !== 'undefined' ? window.innerWidth : 0;
    const h = typeof window !== 'undefined' ? window.innerHeight : 0;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
    const hello: ClientHelloPayload = {
      clientId: this.clientId,
      deviceLabel: `Mobile (${w}×${h})`,
      screenW: w,
      screenH: h,
      dpr,
    };
    void this.sendHelloAction(hello as unknown as DataPayload, peerId);
  }
}
