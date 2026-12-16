import { describe, expect, test, vi } from 'vitest';
import { createEmptyProject } from '../../src/schema/presets.ts';
import {
  buildClientShareUrl,
  generateRoomId,
  summarizeRelaySockets,
  VPAD_NOSTR_RELAY_URLS,
  VPAD_SYNC_APP_ID,
  validateSnapshotPayload,
} from '../../src/sync/protocol.ts';
import { TrysteroClientSession } from '../../src/sync/trysteroClient.ts';
import { TrysteroHostSession } from '../../src/sync/trysteroHost.ts';

const CLIENT_PEER_ID = 'client-peer-1';

/**
 * 1. 処理名: モック Trystero ルームペア生成
 * 2. 処理概要: Host と Client 間でメッセージを直結配送するインメモリモックルームを生成する
 * 3. 実装理由: 外部シグナリングサーバーなしで P2P 同期プロトコルを単体テストするため
 *
 * @returns Host 用・Client 用の joinRoom モック関数群
 */
function createMockRoomPair() {
  /**
   * 1. 処理名: モックメッセージハンドラ型
   * 2. 処理概要: テスト用インメモリルームでメッセージ受信コールバックの型を定義する
   * 3. 実装理由: ESLint JSDoc ルールおよび厳格型チェックを満たすため
   */
  type Handler = (data: unknown, ctx: { peerId: string }) => void;
  const hostListeners = new Map<string, Handler>();
  const clientListeners = new Map<string, Handler>();
  let hostJoinCb: ((ctx: { peerId: string }) => void) | null = null;
  let hostLeaveCb: ((ctx: { peerId: string }) => void) | null = null;
  let clientJoinCb: ((ctx: { peerId: string }) => void) | null = null;

  const hostRoom = {
    leave: vi.fn().mockResolvedValue(undefined),
    onPeerJoin: (cb: (ctx: { peerId: string }) => void) => {
      hostJoinCb = cb;
    },
    onPeerLeave: (cb: (ctx: { peerId: string }) => void) => {
      hostLeaveCb = cb;
    },
    makeAction: (ns: string) => ({
      send: async (data: unknown) => {
        clientListeners.get(ns)?.(data, { peerId: 'host-peer' });
      },
      onMessage: (cb: Handler) => {
        hostListeners.set(ns, cb);
        return () => hostListeners.delete(ns);
      },
    }),
  };

  const clientRoom = {
    leave: vi.fn().mockResolvedValue(undefined),
    onPeerJoin: (cb: (ctx: { peerId: string }) => void) => {
      clientJoinCb = cb;
    },
    onPeerLeave: vi.fn(),
    makeAction: (ns: string) => ({
      send: async (data: unknown) => {
        hostListeners.get(ns)?.(data, { peerId: CLIENT_PEER_ID });
      },
      onMessage: (cb: Handler) => {
        clientListeners.set(ns, cb);
        return () => clientListeners.delete(ns);
      },
    }),
  };

  return {
    hostJoin: vi.fn(() => hostRoom as never),
    clientJoin: vi.fn(() => clientRoom as never),
    connectBoth: () => {
      hostJoinCb?.({ peerId: CLIENT_PEER_ID });
      clientJoinCb?.({ peerId: 'host-peer' });
    },
    disconnectClient: () => {
      hostLeaveCb?.({ peerId: CLIENT_PEER_ID });
    },
  };
}

describe('sync protocol & TrysteroHost/Client', () => {
  test('Room ID とクライアントURLを正しく生成し、スナップショットを検証できる', () => {
    const roomId = generateRoomId(8);
    expect(roomId).toHaveLength(8);
    const url = buildClientShareUrl('https://example.com/vpad/', roomId);
    expect(url).toContain(`?mode=client&room=${roomId}`);
    expect(VPAD_SYNC_APP_ID).toBe('vpad-designer-v1');

    const project = createEmptyProject();
    const valid = validateSnapshotPayload({
      rev: 1,
      sentAt: Date.now(),
      displayOptions: { showGrid: true, showThumbZone: true, showAnnotations: true, showHud: true },
      project,
    });
    expect(valid?.rev).toBe(1);
    expect(validateSnapshotPayload(null)).toBeNull();
    expect(validateSnapshotPayload({ rev: 'bad' })).toBeNull();
    expect(validateSnapshotPayload({ rev: 1, sentAt: 1, displayOptions: null })).toBeNull();
    expect(
      validateSnapshotPayload({
        rev: 1,
        sentAt: 1,
        displayOptions: { showGrid: true, showThumbZone: true, showAnnotations: true, showHud: true },
        project: { bad: true },
      }),
    ).toBeNull();
  });

  test('未実行状態の初回接続は rev: 0 を配信し、再実行で rev: 1 へ更新＆ACKを受信する', () => {
    const pair = createMockRoomPair();
    const project = createEmptyProject();
    let currentRev = 0;

    const onSnapshot = vi.fn();
    const onDisplayOptions = vi.fn();
    const onPeersChange = vi.fn();

    const host = new TrysteroHostSession(
      'room1234',
      () => ({
        rev: currentRev,
        project,
        displayOptions: { showGrid: true, showThumbZone: true, showAnnotations: true, showHud: true },
      }),
      onPeersChange,
      pair.hostJoin,
    );

    const client = new TrysteroClientSession(
      'room1234',
      { onSnapshot, onDisplayOptions, onStatusChange: vi.fn() },
      pair.clientJoin,
    );

    pair.connectBoth();
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    expect(onSnapshot.mock.calls[0][0].rev).toBe(0);
    expect(host.getPeers()[0]?.appliedRev).toBe(0);

    // 再実行時のみ rev++ 配信
    currentRev = 1;
    const ok = host.broadcastSnapshot(1, project, {
      showGrid: false,
      showThumbZone: true,
      showAnnotations: true,
      showHud: true,
    });
    expect(ok).toBe(true);
    expect(onSnapshot).toHaveBeenCalledTimes(2);
    expect(onSnapshot.mock.calls[1][0].rev).toBe(1);
    expect(host.getPeers()[0]?.appliedRev).toBe(1);

    host.broadcastDisplayOptions({ showGrid: false, showThumbZone: false, showAnnotations: true, showHud: true });
    expect(onDisplayOptions).toHaveBeenCalledTimes(1);

    pair.disconnectClient();
    expect(host.getPeers()).toHaveLength(0);

    host.destroy();
    client.destroy();
  });

  test('Host と Client は安定した指定 Nostr リレー群と warnOnRelayFailure=false で joinRoom を呼ぶ', () => {
    const pair = createMockRoomPair();
    const project = createEmptyProject();
    new TrysteroHostSession(
      'room5678',
      () => ({
        rev: 0,
        project,
        displayOptions: { showGrid: true, showThumbZone: true, showAnnotations: true, showHud: true },
      }),
      vi.fn(),
      pair.hostJoin,
    );
    new TrysteroClientSession(
      'room5678',
      { onSnapshot: vi.fn(), onDisplayOptions: vi.fn(), onStatusChange: vi.fn() },
      pair.clientJoin,
    );

    expect(VPAD_NOSTR_RELAY_URLS).not.toContain('wss://nostr.azzamo.net');
    expect(VPAD_NOSTR_RELAY_URLS).not.toContain('wss://relay.angor.io');
    // Cloudflare 側の接続制限により共有開始時に WebSocket 接続失敗が断続的に発生するため除外する
    expect(VPAD_NOSTR_RELAY_URLS).not.toContain('wss://relay.damus.io');
    expect(VPAD_NOSTR_RELAY_URLS.length).toBeGreaterThanOrEqual(3);

    const expectedCfg = {
      appId: VPAD_SYNC_APP_ID,
      relayConfig: {
        urls: VPAD_NOSTR_RELAY_URLS,
        warnOnRelayFailure: false,
      },
    };
    expect(pair.hostJoin).toHaveBeenCalledWith(expectedCfg, 'room5678');
    expect(pair.clientJoin).toHaveBeenCalledWith(expectedCfg, 'room5678');
  });

  test('summarizeRelaySockets は各リレー WebSocket の readyState を集計する', () => {
    const summary = summarizeRelaySockets({
      'wss://relay.a': { readyState: 1 },
      'wss://relay.b': { readyState: 0 },
      'wss://relay.c': { readyState: 3 },
      'wss://relay.d': { readyState: 1 },
      'wss://relay.e': { readyState: 2 },
    });
    expect(summary).toEqual({
      totalRelays: 5,
      openRelays: 2,
      connectingRelays: 1,
      closedRelays: 2,
    });
  });

  test('room.onError 発火時に Host と Client の onError コールバックへ通知される', () => {
    const hostErrListeners: Array<(err: { code: string; message: string }) => void> = [];
    const clientErrListeners: Array<(err: { code: string; message: string }) => void> = [];
    const makeMockRoom = (listeners: Array<(err: { code: string; message: string }) => void>) => ({
      leave: vi.fn().mockResolvedValue(undefined),
      onPeerJoin: vi.fn(),
      onPeerLeave: vi.fn(),
      onError: (cb: (err: { code: string; message: string }) => void) => {
        listeners.push(cb);
        return () => {};
      },
      makeAction: () => ({
        send: vi.fn().mockResolvedValue(undefined),
        onMessage: vi.fn(),
      }),
    });

    const project = createEmptyProject();
    const onHostError = vi.fn();
    const onClientError = vi.fn();

    const host = new TrysteroHostSession(
      'room9999',
      () => ({
        rev: 0,
        project,
        displayOptions: { showGrid: true, showThumbZone: true, showAnnotations: true, showHud: true },
      }),
      vi.fn(),
      () => makeMockRoom(hostErrListeners) as never,
      onHostError,
    );

    const client = new TrysteroClientSession(
      'room9999',
      { onSnapshot: vi.fn(), onDisplayOptions: vi.fn(), onStatusChange: vi.fn(), onError: onClientError },
      () => makeMockRoom(clientErrListeners) as never,
    );

    for (const cb of hostErrListeners) cb({ code: 'relay-failed', message: 'all relays failed' });
    for (const cb of clientErrListeners) cb({ code: 'peer-connect-failed', message: 'ice failed' });

    expect(onHostError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'relay-failed', message: 'all relays failed' }),
    );
    expect(onClientError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'peer-connect-failed', message: 'ice failed' }),
    );

    host.destroy();
    client.destroy();
  });
});
