import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '../components/LanguageSwitcher.tsx';
import { InputRouter } from '../runtime/InputRouter.ts';
import { startRuntimeLoop } from '../runtime/runLoop.ts';
import { VPadRuntime } from '../runtime/VPadRuntime.ts';
import type { VPadProject } from '../schema/types.ts';
import type { SyncDisplayOptions } from '../sync/protocol.ts';
import { type ClientConnectionStatus, TrysteroClientSession } from '../sync/trysteroClient.ts';
import { resolveInitialActiveRoomId, resolveInitialReconnectRoomId, saveLastRoomId } from './clientConnection.ts';
import { QrScannerPanel } from './QrScannerPanel.tsx';

/**
 * 1. 処理名: MobilePreviewPage プロパティ型
 * 2. 処理概要: URL クエリから渡された初期ルームID（省略時は null）を受け取る
 * 3. 実装理由: 待機画面に入る前に「再接続」「新規接続」を選択できるようにするため
 */
export interface MobilePreviewPageProps {
  initialRoomId: string | null;
}

/**
 * 1. 処理名: クライアントURL履歴同期ヘルパー
 * 2. 処理概要: ブラウザのURLクエリを現在の接続先ルームIDへ置き換える
 * 3. 実装理由: QRスキャンで新規接続した後にページリロードしても同じルームを保持するため
 *
 * @param roomId ルームID
 * @returns なし
 */
function syncClientRoomUrl(roomId: string): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  url.searchParams.set('mode', 'client');
  url.searchParams.set('room', roomId);
  window.history.replaceState(null, '', url.toString());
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
 * 1. 処理名: 全画面表示リクエストヘルパー
 * 2. 処理概要: Fullscreen API を安全に呼び出し、ブラウザ制約による拒否時は握りつぶす
 * 3. 実装理由: 起動時および初回タッチ時に警告や未処理Promise拒否を出さず全画面化を試行するため
 *
 * @returns なし
 */
function tryEnterFullscreen(): void {
  if (typeof document === 'undefined' || document.fullscreenElement) return;
  void document.documentElement.requestFullscreen?.().catch(() => {});
}

/**
 * 1. 処理名: 実機回転・論理解像度算出ヘルパー
 * 2. 処理概要: プロジェクト設定の向き固定と実機ビューポートから論理サイズと90度回転要否を計算する
 * 3. 実装理由: 縦横切り替え禁止時に縦持ち端末でも横表示画面を維持するため
 *
 * @param project 受信済み VPadProject（未受信時は null）
 * @param vw 実機ビューポート幅
 * @param vh 実機ビューポート高さ
 * @returns logicalW, logicalH, rotated
 */
function computeClientViewport(
  project: VPadProject | null,
  vw: number,
  vh: number,
): { logicalW: number; logicalH: number; rotated: boolean } {
  const safeW = Math.max(240, vw);
  const safeH = Math.max(240, vh);
  if (project?.canvas.allowOrientationSwitch !== false) {
    return { logicalW: safeW, logicalH: safeH, rotated: false };
  }
  const isDevicePortrait = safeH > safeW;
  const needRotate =
    (project.canvas.orientation === 'landscape' && isDevicePortrait) ||
    (project.canvas.orientation === 'portrait' && !isDevicePortrait);
  return {
    logicalW: needRotate ? safeH : safeW,
    logicalH: needRotate ? safeW : safeH,
    rotated: needRotate,
  };
}

/**
 * 1. 処理名: クライアントポインター座標変換ヘルパー
 * 2. 処理概要: CSS 90度回転の有無を考慮してクライアント座標を論理キャンバス座標へ変換する
 * 3. 実装理由: 縦画面での横表示強制時にもタッチ位置とUIヒット判定を完全一致させるため
 *
 * @param canvas HTMLCanvasElement
 * @param clientX ポインターX
 * @param clientY ポインターY
 * @param logicalW 論理幅
 * @param logicalH 論理高さ
 * @param rotated 90度回転中かどうか
 * @returns 論理座標 (x, y)
 */
function toClientLogicalCoords(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  logicalW: number,
  logicalH: number,
  rotated: boolean,
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  if (rotated) {
    return {
      x: ((clientY - rect.top) * logicalW) / Math.max(1, rect.height),
      y: ((rect.right - clientX) * logicalH) / Math.max(1, rect.width),
    };
  }
  return {
    x: ((clientX - rect.left) * logicalW) / Math.max(1, rect.width),
    y: ((clientY - rect.top) * logicalH) / Math.max(1, rect.height),
  };
}

/**
 * 1. 処理名: ConnectionSelectCard プロパティ型
 * 2. 処理概要: 接続選択カードに必要な前回ルームIDと操作コールバックを定義する
 * 3. 実装理由: JSDoc 規約と型安全性を満たすため
 */
interface ConnectionSelectCardProps {
  reconnectRoomId: string | null;
  onReconnect: (roomId: string) => void;
  onStartScan: () => void;
}

/**
 * 1. 処理名: 接続方法選択カードコンポーネント
 * 2. 処理概要: スナップショット受信待機前に「再接続」と「新規接続」ボタンを表示する
 * 3. 実装理由: MobilePreviewPage 本体の認知的複雑度を下げ接続選択UIを分離するため
 *
 * @param props ConnectionSelectCardProps
 * @returns JSX要素
 */
function ConnectionSelectCard(props: ConnectionSelectCardProps) {
  const { reconnectRoomId, onReconnect, onStartScan } = props;
  const { t } = useTranslation();
  return (
    <div className="mx-4 w-full max-w-xs rounded-xl border border-slate-800 bg-slate-900 p-5 text-center text-xs text-slate-300 shadow-xl">
      <div className="text-sm font-semibold text-slate-100">{t('client.title')}</div>
      <div className="mt-1 text-slate-400">{t('client.selectMethodHint')}</div>
      <div className="mt-4 flex flex-col gap-2.5">
        <button
          type="button"
          disabled={!reconnectRoomId}
          onClick={() => reconnectRoomId && onReconnect(reconnectRoomId)}
          className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
        >
          {reconnectRoomId
            ? t('client.reconnectWithRoom', { roomId: reconnectRoomId })
            : t('client.reconnectNoHistory')}
        </button>
        <button
          type="button"
          onClick={onStartScan}
          className="w-full rounded-lg border border-sky-600/70 bg-sky-950/60 px-4 py-2.5 font-semibold text-sky-200 hover:bg-sky-900/70"
        >
          {t('client.newConnectionQr')}
        </button>
      </div>
      <div className="mt-4 flex justify-center border-t border-slate-800 pt-3">
        <LanguageSwitcher />
      </div>
    </div>
  );
}

/**
 * 1. 処理名: WaitingSnapshotCard プロパティ型
 * 2. 処理概要: 待機カードに必要な接続中ルームIDと戻るコールバックを定義する
 * 3. 実装理由: JSDoc 規約と型安全性を満たすため
 */
interface WaitingSnapshotCardProps {
  roomId: string;
  onBack: () => void;
}

/**
 * 1. 処理名: スナップショット待機カードコンポーネント
 * 2. 処理概要: ルーム参加後にPCホストからの初回スナップショット受信を待機する表示を出す
 * 3. 実装理由: MobilePreviewPage 本体の認知的複雑度を下げ待機表示と接続変更導線を分離するため
 *
 * @param props WaitingSnapshotCardProps
 * @returns JSX要素
 */
function WaitingSnapshotCard(props: WaitingSnapshotCardProps) {
  const { roomId, onBack } = props;
  const { t } = useTranslation();
  return (
    <div className="mx-4 w-full max-w-xs rounded-xl border border-slate-800 bg-slate-900 px-5 py-4 text-center text-xs text-slate-300 shadow-xl">
      <div className="font-mono text-slate-200">{t('client.roomLabel', { roomId })}</div>
      <div className="mt-1.5 text-slate-400">{t('client.waitingSnapshot')}</div>
      <button
        type="button"
        onClick={onBack}
        className="mt-4 w-full rounded-lg border border-slate-700 bg-slate-800 py-2 text-slate-200 hover:bg-slate-700"
      >
        {t('client.changeTarget')}
      </button>
    </div>
  );
}

/**
 * 1. 処理名: クライアント接続フェーズビュープロパティ型
 * 2. 処理概要: 未受信時の画面分岐（接続選択 / QRスキャン / 待機中）に必要な状態を定義する
 * 3. 実装理由: MobilePreviewPage 本体の分岐を整理し認知的複雑度を抑えるため
 */
interface ClientPreSnapshotViewProps {
  activeRoomId: string | null;
  isScanning: boolean;
  reconnectRoomId: string | null;
  onConnect: (roomId: string) => void;
  onStartScan: () => void;
  onCancelScan: () => void;
  onBackToSelect: () => void;
}

/**
 * 1. 処理名: クライアント接続フェーズビュー
 * 2. 処理概要: スナップショット未受信時の状態に応じて接続選択・QRスキャン・待機カードを描画する
 * 3. 実装理由: MobilePreviewPage の認知的複雑度を10以下に保つため
 *
 * @param props ClientPreSnapshotViewProps
 * @returns JSX要素
 */
function ClientPreSnapshotView(props: ClientPreSnapshotViewProps) {
  const { activeRoomId, isScanning, reconnectRoomId, onConnect, onStartScan, onCancelScan, onBackToSelect } = props;
  if (activeRoomId) {
    return <WaitingSnapshotCard roomId={activeRoomId} onBack={onBackToSelect} />;
  }
  if (isScanning) {
    return <QrScannerPanel onDetected={onConnect} onCancel={onCancelScan} />;
  }
  return <ConnectionSelectCard reconnectRoomId={reconnectRoomId} onReconnect={onConnect} onStartScan={onStartScan} />;
}

/**
 * 1. 処理名: スマホ実機全画面検証クライアントページ
 * 2. 処理概要: 起動時全画面 + 100dvh + 実機サイズ適応レイヤー配置で WebRTC 同期実行する
 * 3. 実装理由: docs/specs/live-mobile-sync.md のスマホ実機UI仕様を完全再現するため
 *
 * @param props MobilePreviewPageProps
 * @returns JSX要素
 */
export function MobilePreviewPage(props: MobilePreviewPageProps) {
  const { initialRoomId } = props;
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const runtimeRef = useRef<VPadRuntime | null>(null);
  const routerRef = useRef<InputRouter | null>(null);
  const displayOptsRef = useRef<SyncDisplayOptions>({
    showGrid: true,
    showThumbZone: true,
    showAnnotations: true,
    showHud: true,
    showSafeArea: true,
  });

  const [reconnectRoomId, setReconnectRoomId] = useState<string | null>(() =>
    resolveInitialReconnectRoomId(initialRoomId),
  );
  const [activeRoomId, setActiveRoomId] = useState<string | null>(() => resolveInitialActiveRoomId(initialRoomId));
  const [isScanning, setIsScanning] = useState(false);
  const [status, setStatus] = useState<ClientConnectionStatus>('disconnected');
  const [rev, setRev] = useState<number | null>(null);
  const [project, setProject] = useState<VPadProject | null>(null);
  const [displayOpts, setDisplayOpts] = useState<SyncDisplayOptions>(displayOptsRef.current);
  const [toast, setToast] = useState<{ key: 'client.updatedToRev' | 'client.runtimeReset'; rev?: number } | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 760,
    h: typeof window !== 'undefined' ? window.innerHeight : 440,
  }));

  useEffect(() => {
    tryEnterFullscreen();
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  useEffect(() => {
    displayOptsRef.current = displayOpts;
  }, [displayOpts]);

  useEffect(() => {
    if (!activeRoomId) {
      setStatus('disconnected');
      return;
    }
    const session = new TrysteroClientSession(activeRoomId, {
      onSnapshot: (payload) => {
        setProject(payload.project);
        setRev(payload.rev);
        setDisplayOpts(payload.displayOptions);
        setToast({ key: 'client.updatedToRev', rev: payload.rev });
      },
      onDisplayOptions: (opts) => setDisplayOpts(opts),
      onStatusChange: (nextStatus) => setStatus(nextStatus),
    });
    return () => session.destroy();
  }, [activeRoomId]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const { logicalW, logicalH, rotated } = computeClientViewport(project, viewport.w, viewport.h);

  useEffect(() => {
    if (!project) return;
    const rt = new VPadRuntime(project);
    rt.setViewportSize(logicalW, logicalH);
    const loop = startRuntimeLoop(
      rt,
      () => canvasRef.current,
      () => displayOptsRef.current,
    );
    runtimeRef.current = loop.runtime;
    routerRef.current = loop.router;
    return () => loop.stop();
  }, [project, logicalW, logicalH]);

  const handlePointer = (type: 'down' | 'move' | 'up', e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const router = routerRef.current;
    if (!canvas || !router) return;
    if (type === 'down') {
      tryEnterFullscreen();
      canvas.setPointerCapture(e.pointerId);
    }
    const { x, y } = toClientLogicalCoords(canvas, e.clientX, e.clientY, logicalW, logicalH, rotated);
    if (type === 'down') {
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
    rt.setViewportSize(logicalW, logicalH);
    runtimeRef.current = rt;
    routerRef.current = new InputRouter(rt);
    setToast({ key: 'client.runtimeReset' });
  };

  const connectToRoom = (targetRoomId: string) => {
    saveLastRoomId(targetRoomId);
    syncClientRoomUrl(targetRoomId);
    setReconnectRoomId(targetRoomId);
    setProject(null);
    setRev(null);
    setIsScanning(false);
    setActiveRoomId(targetRoomId);
  };

  const handleBackToSelect = () => {
    setActiveRoomId(null);
    setIsScanning(false);
    setProject(null);
    setRev(null);
  };

  const handleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      tryEnterFullscreen();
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
        <button
          type="button"
          onClick={handleReset}
          title={t('client.resetTitle')}
          className="px-1 text-slate-300 hover:text-white"
        >
          ↺
        </button>
        <button
          type="button"
          onClick={() => setDisplayOpts((o) => ({ ...o, showThumbZone: !o.showThumbZone }))}
          title={t('client.thumbZoneTitle')}
          className={`px-1 ${displayOpts.showThumbZone ? 'text-emerald-300' : 'text-slate-500'}`}
        >
          T
        </button>
        <button
          type="button"
          onClick={() => setDisplayOpts((o) => ({ ...o, showAnnotations: !o.showAnnotations }))}
          title={t('client.annotationsTitle')}
          className={`px-1 ${displayOpts.showAnnotations ? 'text-sky-300' : 'text-slate-500'}`}
        >
          A
        </button>
        <button
          type="button"
          onClick={handleFullscreen}
          title={t('client.fullscreenTitle')}
          className="px-1 text-slate-300 hover:text-white"
        >
          ⛶
        </button>
      </div>

      {toast && (
        <div className="fixed top-11 left-1/2 z-50 -translate-x-1/2 rounded-full bg-emerald-600/90 px-3 py-1 text-xs font-medium text-white shadow">
          {toast.rev !== undefined ? t(toast.key, { rev: toast.rev }) : t(toast.key)}
        </div>
      )}

      {project ? (
        <canvas
          ref={canvasRef}
          width={logicalW}
          height={logicalH}
          onPointerDown={(e) => handlePointer('down', e)}
          onPointerMove={(e) => handlePointer('move', e)}
          onPointerUp={(e) => handlePointer('up', e)}
          onPointerCancel={(e) => handlePointer('up', e)}
          className="touch-none bg-white shadow-2xl"
          style={{
            width: `${logicalW}px`,
            height: `${logicalH}px`,
            transform: rotated ? 'rotate(90deg)' : undefined,
            transformOrigin: 'center center',
            flexShrink: 0,
          }}
        />
      ) : (
        <ClientPreSnapshotView
          activeRoomId={activeRoomId}
          isScanning={isScanning}
          reconnectRoomId={reconnectRoomId}
          onConnect={connectToRoom}
          onStartScan={() => setIsScanning(true)}
          onCancelScan={() => setIsScanning(false)}
          onBackToSelect={handleBackToSelect}
        />
      )}
    </div>
  );
}
