import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { InputRouter } from '../runtime/InputRouter.ts';
import { startRuntimeLoop } from '../runtime/runLoop.ts';
import { VPadRuntime } from '../runtime/VPadRuntime.ts';
import type { VPadProject } from '../schema/types.ts';
import type { SyncDisplayOptions } from '../sync/protocol.ts';
import { type ClientConnectionStatus, TrysteroClientSession } from '../sync/trysteroClient.ts';

/**
 * 1. 処理名: MobilePreviewPage プロパティ型
 * 2. 処理概要: 接続先の WebRTC ルームIDを受け取る
 * 3. 実装理由: URL クエリ ?mode=client&room=... から渡されたルームへ接続するため
 */
export interface MobilePreviewPageProps {
  roomId: string;
}

/**
 * 1. 処理名: ステータス色取得ヘルパー
 * 2. 処理概要: P2P接続状態に応じたステータスドット色を返す
 * 3. 実装理由: ステータスチップの認知的複雑度を抑え視認性を統一するため
 *
 * @param status 接続状態
 * @returns Tailwind 色クラス
 */
function getStatusDotClass(status: ClientConnectionStatus): string {
  if (status === 'connected') return 'bg-emerald-400';
  if (status === 'connecting') return 'bg-amber-400';
  return 'bg-red-400';
}

/**
 * 1. 処理名: スマホ実機全画面検証クライアントページ
 * 2. 処理概要: 100dvh + セーフエリア + touch-action:none で Device Frame を全画面表示し WebRTC 同期で更新する
 * 3. 実装理由: docs/specs/live-mobile-sync.md のスマホ実機UI仕様を完全再現するため
 *
 * @param props MobilePreviewPageProps
 * @returns JSX要素
 */
export function MobilePreviewPage(props: MobilePreviewPageProps) {
  const { roomId } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const runtimeRef = useRef<VPadRuntime | null>(null);
  const routerRef = useRef<InputRouter | null>(null);
  const displayOptsRef = useRef<SyncDisplayOptions>({
    showGrid: true,
    showThumbZone: true,
    showAnnotations: true,
    showHud: true,
  });

  const [status, setStatus] = useState<ClientConnectionStatus>('connecting');
  const [rev, setRev] = useState<number | null>(null);
  const [project, setProject] = useState<VPadProject | null>(null);
  const [displayOpts, setDisplayOpts] = useState<SyncDisplayOptions>(displayOptsRef.current);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    displayOptsRef.current = displayOpts;
  }, [displayOpts]);

  useEffect(() => {
    const session = new TrysteroClientSession(roomId, {
      onSnapshot: (payload) => {
        setProject(payload.project);
        setRev(payload.rev);
        setDisplayOpts(payload.displayOptions);
        setToast(`Updated to v${payload.rev}`);
      },
      onDisplayOptions: (opts) => setDisplayOpts(opts),
      onStatusChange: (nextStatus) => setStatus(nextStatus),
    });
    return () => session.destroy();
  }, [roomId]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!project) return;
    const loop = startRuntimeLoop(
      new VPadRuntime(project),
      () => canvasRef.current,
      () => displayOptsRef.current,
    );
    runtimeRef.current = loop.runtime;
    routerRef.current = loop.router;
    return () => loop.stop();
  }, [project]);

  const handlePointer = (type: 'down' | 'move' | 'up', e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const router = routerRef.current;
    if (!canvas || !router) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) * canvas.width) / Math.max(1, rect.width);
    const y = ((e.clientY - rect.top) * canvas.height) / Math.max(1, rect.height);
    if (type === 'down') {
      canvas.setPointerCapture(e.pointerId);
      router.pointerDown(e.pointerId, x, y, performance.now());
    } else if (type === 'move') {
      router.pointerMove(e.pointerId, x, y, performance.now());
    } else {
      router.pointerUp(e.pointerId, x, y, performance.now());
    }
  };

  const handleReset = () => {
    if (!project) return;
    const rt = new VPadRuntime(project);
    runtimeRef.current = rt;
    routerRef.current = new InputRouter(rt);
    setToast('Runtime reset');
  };

  const handleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void document.documentElement.requestFullscreen?.();
    }
  };

  return (
    <div
      className="relative flex h-[100dvh] w-screen select-none items-center justify-center overflow-hidden bg-slate-950"
      style={{
        touchAction: 'none',
        paddingTop: 'env(safe-area-inset-top)',
        paddingRight: 'env(safe-area-inset-right)',
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
      }}
    >
      <div className="fixed left-1/2 top-2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-700/70 bg-slate-900/75 px-3 py-1 text-[11px] text-slate-200 backdrop-blur">
        <span className={`h-2 w-2 rounded-full ${getStatusDotClass(status)}`} />
        <span className="font-mono font-semibold">LIVE {rev !== null ? `v${rev}` : '...'}</span>
        <button type="button" onClick={handleReset} title="リセット" className="px-1 text-slate-300 hover:text-white">
          ↺
        </button>
        <button
          type="button"
          onClick={() => setDisplayOpts((o) => ({ ...o, showThumbZone: !o.showThumbZone }))}
          title="サムゾーン切替"
          className={`px-1 ${displayOpts.showThumbZone ? 'text-emerald-300' : 'text-slate-500'}`}
        >
          T
        </button>
        <button
          type="button"
          onClick={() => setDisplayOpts((o) => ({ ...o, showAnnotations: !o.showAnnotations }))}
          title="注釈切替"
          className={`px-1 ${displayOpts.showAnnotations ? 'text-sky-300' : 'text-slate-500'}`}
        >
          A
        </button>
        <button
          type="button"
          onClick={handleFullscreen}
          title="全画面"
          className="px-1 text-slate-300 hover:text-white"
        >
          ⛶
        </button>
      </div>

      {toast && (
        <div className="fixed top-11 left-1/2 z-50 -translate-x-1/2 rounded-full bg-emerald-600/90 px-3 py-1 text-xs font-medium text-white shadow">
          {toast}
        </div>
      )}

      {project ? (
        <canvas
          ref={canvasRef}
          width={project.canvas.width}
          height={project.canvas.height}
          onPointerDown={(e) => handlePointer('down', e)}
          onPointerMove={(e) => handlePointer('move', e)}
          onPointerUp={(e) => handlePointer('up', e)}
          onPointerCancel={(e) => handlePointer('up', e)}
          className="max-h-full max-w-full touch-none bg-white shadow-2xl"
          style={{ aspectRatio: `${project.canvas.width} / ${project.canvas.height}` }}
        />
      ) : (
        <div className="rounded-lg border border-slate-800 bg-slate-900 px-5 py-4 text-center text-xs text-slate-300">
          <div>Room: {roomId}</div>
          <div className="mt-1 text-slate-400">PCホストからのスナップショット受信を待機中...</div>
        </div>
      )}
    </div>
  );
}
