import { useEffect, useRef, useState } from 'react';
import { MobilePreviewPage } from './client/MobilePreviewPage.tsx';
import { CanvasViewport } from './editor/CanvasViewport.tsx';
import { LayerPanel } from './editor/LayerPanel.tsx';
import { PropertyPanel } from './editor/PropertyPanel.tsx';
import { ShareModal } from './editor/ShareModal.tsx';
import { useEditorStore } from './editor/store/editorStore.ts';
import { Toolbar } from './editor/Toolbar.tsx';
import { type ConnectedPeerInfo, generateRoomId } from './sync/protocol.ts';
import { TrysteroHostSession } from './sync/trysteroHost.ts';

/**
 * 1. 処理名: クライアントモードURL判定ヘルパー
 * 2. 処理概要: URLクエリ ?mode=client&room=... を解析しクライアントモードのルームIDを返す
 * 3. 実装理由: 単一SPA内でPCエディタ（Host）とスマホ検証画面（Client）を安全に分岐するため
 *
 * @returns ルームID（エディタモードの場合は null）
 */
function parseClientRoomId(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get('mode') === 'client') {
    const room = params.get('room');
    return room && room.trim().length > 0 ? room.trim() : 'default';
  }
  return null;
}

/**
 * 1. 処理名: PCエディタホストシェルコンポーネント
 * 2. 処理概要: 4ペインエディタ画面と WebRTC ホスト同期ライフサイクル・共有モーダルを統合管理する
 * 3. 実装理由: lastRunSnapshot 更新時のみスマホ実機へ同期配信する要件を確実に実現するため
 *
 * @returns JSX要素
 */
function EditorHostApp() {
  const [shareOpen, setShareOpen] = useState(false);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [peers, setPeers] = useState<ConnectedPeerInfo[]>([]);
  const hostRef = useRef<TrysteroHostSession | null>(null);

  const toastMessage = useEditorStore((s) => s.toastMessage);
  const setToast = useEditorStore((s) => s.setToast);
  const runRevision = useEditorStore((s) => s.runRevision);
  const lastRunSnapshot = useEditorStore((s) => s.lastRunSnapshot);
  const displayOptions = useEditorStore((s) => s.displayOptions);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage, setToast]);

  useEffect(() => {
    if (!roomId) return;
    const session = new TrysteroHostSession(
      roomId,
      () => {
        const s = useEditorStore.getState();
        return s.lastRunSnapshot
          ? { rev: s.runRevision, project: s.lastRunSnapshot, displayOptions: s.displayOptions }
          : { rev: 0, project: s.draftDocument, displayOptions: s.displayOptions };
      },
      (nextPeers) => setPeers(nextPeers),
    );
    hostRef.current = session;
    return () => {
      session.destroy();
      hostRef.current = null;
    };
  }, [roomId]);

  useEffect(() => {
    if (runRevision > 0 && lastRunSnapshot && hostRef.current) {
      hostRef.current.broadcastSnapshot(runRevision, lastRunSnapshot, displayOptions);
    }
  }, [runRevision, lastRunSnapshot, displayOptions]);

  const handleOpenShare = () => {
    if (!roomId) {
      setRoomId(generateRoomId(8));
    }
    setShareOpen(true);
  };

  const handleForceResend = () => {
    if (!hostRef.current) return;
    const s = useEditorStore.getState();
    const targetProject = s.lastRunSnapshot ?? s.draftDocument;
    const targetRev = s.lastRunSnapshot ? s.runRevision : 0;
    const sent = hostRef.current.broadcastSnapshot(targetRev, targetProject, s.displayOptions);
    setToast(sent ? `再送信完了 (v${targetRev})` : 'ペイロードサイズ超過 (256KB上限)');
  };

  const handleRegenerateRoom = () => {
    setPeers([]);
    setRoomId(generateRoomId(8));
    setToast('新しいルームIDを発行しました');
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <Toolbar connectedPeerCount={peers.length} isRoomActive={Boolean(roomId)} onOpenShareModal={handleOpenShare} />
      <div className="flex min-h-0 flex-1">
        <LayerPanel />
        <CanvasViewport />
        <PropertyPanel />
      </div>

      {toastMessage && (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md border border-slate-700 bg-slate-900 px-4 py-2 text-xs text-slate-100 shadow-lg">
          {toastMessage}
        </div>
      )}

      {roomId && (
        <ShareModal
          open={shareOpen}
          roomId={roomId}
          runRevision={lastRunSnapshot ? runRevision : 0}
          peers={peers}
          onClose={() => setShareOpen(false)}
          onForceResend={handleForceResend}
          onRegenerateRoom={handleRegenerateRoom}
          onCopySuccess={() => setToast('クライアントURLをコピーしました')}
        />
      )}
    </div>
  );
}

/**
 * 1. 処理名: ルートアプリケーションコンポーネント
 * 2. 処理概要: URLクエリパラメータに応じて PC エディタ (Host) または スマホ実機検証 (Client) を起動する
 * 3. 実装理由: 単一の静的Webアプリで両モードをシームレスに切り替えるため
 *
 * @returns JSX要素
 */
export function App() {
  const clientRoomId = parseClientRoomId();
  if (clientRoomId) {
    return <MobilePreviewPage roomId={clientRoomId} />;
  }
  return <EditorHostApp />;
}
