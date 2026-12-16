import { type DataPayload, joinRoom, type Room } from 'trystero';
import type { VPadProject } from '../schema/types.ts';
import {
  type ClientAckPayload,
  type ClientHelloPayload,
  type ConnectedPeerInfo,
  createSyncActions,
  createTrysteroJoinConfig,
  MAX_SNAPSHOT_BYTES,
  type SyncDisplayOptions,
  type SyncSessionError,
  type SyncSnapshotPayload,
  type TrysteroJoinConfig,
} from './protocol.ts';

/**
 * 1. 処理名: スナップショット供給関数型
 * 2. 処理概要: ピア新規参加時に送信すべき現在のスナップショット情報を返すコールバック型
 * 3. 実装理由: 未実行時は rev:0、実行後は lastRunSnapshot を動的に取得するため
 */
export type SnapshotProvider = () => {
  rev: number;
  project: VPadProject;
  displayOptions: SyncDisplayOptions;
};

/**
 * 1. 処理名: ルーム参加関数型
 * 2. 処理概要: trystero の joinRoom と同等のシグネチャを定義する
 * 3. 実装理由: テスト時にモックルームを注入可能にするため
 */
export type JoinRoomFn = (config: TrysteroJoinConfig, roomId: string) => Room;

/**
 * 1. 処理名: P2P ホスト同期セッションクラス
 * 2. 処理概要: PCエディタ側でルームを開設し、lastRunSnapshot 配信とクライアントACK管理を行う
 * 3. 実装理由: 編集中の自動送信を防ぎ、「実行」押下時と新規接続時のみ安全に同期するため
 */
export class TrysteroHostSession {
  private readonly room: Room;
  private readonly peers = new Map<string, ConnectedPeerInfo>();
  private readonly sendSnapshotAction: (data: DataPayload, peerId?: string) => Promise<void>;
  private readonly sendDisplayAction: (data: DataPayload, peerId?: string) => Promise<void>;

  /**
   * 1. 処理名: ホストセッション初期化
   * 2. 処理概要: trystero ルームへ参加し、送受信アクションとピア参加/離脱ハンドラを登録する
   * 3. 実装理由: 共有モーダルを開いた時点で即座にクライアント接続を受け入れられるようにするため
   *
   * @param roomId ルームID
   * @param snapshotProvider 現在スナップショット取得関数
   * @param onPeersChange 接続クライアント一覧変更通知コールバック
   * @param joinFn ルーム参加関数（テストDI用）
   * @param onError ルームエラー通知コールバック（省略可）
   */
  constructor(
    public readonly roomId: string,
    private readonly snapshotProvider: SnapshotProvider,
    private readonly onPeersChange: (peers: ConnectedPeerInfo[]) => void,
    joinFn: JoinRoomFn = (cfg, id) => joinRoom(cfg, id),
    private readonly onError?: (error: SyncSessionError) => void,
  ) {
    this.room = joinFn(createTrysteroJoinConfig(), roomId);

    const { snapAction, dispAction, helloAction, ackAction } = createSyncActions(this.room);

    this.sendSnapshotAction = (data, peerId) => snapAction.send(data, peerId ? { target: peerId } : undefined);
    this.sendDisplayAction = (data, peerId) => dispAction.send(data, peerId ? { target: peerId } : undefined);

    this.room.onPeerJoin((ctx) => {
      this.handlePeerJoin(ctx.peerId);
    });
    this.room.onPeerLeave((ctx) => {
      this.peers.delete(ctx.peerId);
      this.emitPeers();
    });
    this.room.onError?.((err) => {
      this.onError?.({
        code: err.code,
        message: err.message,
        occurredAt: Date.now(),
      });
    });

    helloAction.onMessage((data, ctx) => {
      this.handleClientHello(ctx.peerId, data as unknown as ClientHelloPayload);
    });
    ackAction.onMessage((data, ctx) => {
      this.handleClientAck(ctx.peerId, data as unknown as ClientAckPayload);
    });
  }

  /**
   * 1. 処理名: 接続中クライアント一覧取得
   * 2. 処理概要: 現在接続している全クライアント情報の配列を返す
   * 3. 実装理由: 共有モーダルのUI表示とテスト検証のため
   *
   * @returns ConnectedPeerInfo 配列
   */
  public getPeers(): ConnectedPeerInfo[] {
    return Array.from(this.peers.values());
  }

  /**
   * 1. 処理名: スナップショット一括配信
   * 2. 処理概要: 確定したスナップショットをサイズ検証の上で全接続クライアントへ送信する
   * 3. 実装理由: PC側の「▶ 実行」押下時または強制再送時にスマホ画面を更新するため
   *
   * @param rev リビジョン番号
   * @param project 確定スナップショットプロジェクト
   * @param displayOptions 表示オプション
   * @returns 配信成功なら true（サイズ超過時 false）
   */
  public broadcastSnapshot(rev: number, project: VPadProject, displayOptions: SyncDisplayOptions): boolean {
    const payload: SyncSnapshotPayload = { rev, sentAt: Date.now(), displayOptions, project };
    if (JSON.stringify(payload).length > MAX_SNAPSHOT_BYTES) {
      return false;
    }
    void this.sendSnapshotAction(payload as unknown as DataPayload);
    return true;
  }

  /**
   * 1. 処理名: 表示オプション軽量配信
   * 2. 処理概要: グリッド・サムゾーン・注釈・HUDのトグル状態を全クライアントへ送信する
   * 3. 実装理由: レイアウト再送なしでガイド表示のみを即時反映できるようにするため
   *
   * @param displayOptions 表示オプション
   * @returns なし
   */
  public broadcastDisplayOptions(displayOptions: SyncDisplayOptions): void {
    void this.sendDisplayAction(displayOptions as unknown as DataPayload);
  }

  /**
   * 1. 処理名: セッション終了
   * 2. 処理概要: WebRTC ルームから離脱し保持ピア一覧をクリアする
   * 3. 実装理由: ルーム再生成や共有終了時にリソースリークを防ぐため
   *
   * @returns なし
   */
  public destroy(): void {
    this.peers.clear();
    void this.room.leave();
  }

  /**
   * 1. 処理名: ピア参加時初期配信
   * 2. 処理概要: 新規接続クライアントを登録し、現在のスナップショットを即座に送信する
   * 3. 実装理由: QR読み取り直後やリロード再接続時に待ち時間なくコントローラーを表示するため
   *
   * @param peerId ピアID
   * @returns なし
   */
  private handlePeerJoin(peerId: string): void {
    this.peers.set(peerId, {
      peerId,
      clientId: peerId,
      deviceLabel: 'Connected Device',
      appliedRev: null,
      lastSyncAt: null,
    });
    this.emitPeers();
    const current = this.snapshotProvider();
    const payload: SyncSnapshotPayload = {
      rev: current.rev,
      sentAt: Date.now(),
      displayOptions: current.displayOptions,
      project: current.project,
    };
    void this.sendSnapshotAction(payload as unknown as DataPayload, peerId);
  }

  /**
   * 1. 処理名: クライアント挨拶受信処理
   * 2. 処理概要: 端末の解像度やラベル情報を該当ピアレコードへ反映する
   * 3. 実装理由: 共有モーダル上で接続端末を識別可能にするため
   *
   * @param peerId ピアID
   * @param hello 受信挨拶データ
   * @returns なし
   */
  private handleClientHello(peerId: string, hello: ClientHelloPayload): void {
    const existing = this.peers.get(peerId);
    if (!existing) return;
    existing.clientId = hello.clientId || peerId;
    existing.deviceLabel = hello.deviceLabel || existing.deviceLabel;
    this.emitPeers();
  }

  /**
   * 1. 処理名: クライアントACK受信処理
   * 2. 処理概要: 適用完了リビジョンと同期時刻を更新しリスナーへ通知する
   * 3. 実装理由: PC側で各スマホが最新スナップショットへ追従完了したか可視化するため
   *
   * @param peerId ピアID
   * @param ack 受信ACKデータ
   * @returns なし
   */
  private handleClientAck(peerId: string, ack: ClientAckPayload): void {
    const existing = this.peers.get(peerId);
    if (!existing) return;
    existing.appliedRev = ack.appliedRev;
    existing.lastSyncAt = Date.now();
    this.emitPeers();
  }

  /**
   * 1. 処理名: ピア一覧変更通知
   * 2. 処理概要: 現在の接続ピア配列のコピーを登録コールバックへ渡す
   * 3. 実装理由: React 側の再レンダリングを安全にトリガーするため
   *
   * @returns なし
   */
  private emitPeers(): void {
    this.onPeersChange(this.getPeers());
  }
}
