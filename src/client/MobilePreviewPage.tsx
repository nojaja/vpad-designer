import { type PointerEvent, type RefObject, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '../components/LanguageSwitcher.tsx';
import { InputRouter } from '../runtime/InputRouter.ts';
import { startRuntimeLoop } from '../runtime/runLoop.ts';
import { VPadRuntime } from '../runtime/VPadRuntime.ts';
import type { SafeAreaInsets, VPadProject } from '../schema/types.ts';
import {
  getRelaySocketSummary,
  type RelaySocketSummary,
  type SyncDisplayOptions,
  type SyncSessionError,
} from '../sync/protocol.ts';
import { type ClientConnectionStatus, TrysteroClientSession } from '../sync/trysteroClient.ts';
import { resolveInitialActiveRoomId, resolveInitialReconnectRoomId, saveLastRoomId } from './clientConnection.ts';
import {
  computeClientViewport,
  mapDeviceInsetsToLogical,
  parseInsetPx,
  shouldSuggestHomeScreenInstall,
  toClientLogicalCoords,
} from './clientViewport.ts';
import { QrScannerPanel } from './QrScannerPanel.tsx';
import { resolveWaitingStatus, type WaitingStatusInfo } from './waitingStatus.ts';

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

const ZERO_INSETS: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * 1. 処理名: 画面計測結果型
 * 2. 処理概要: ルートコンテナの実測サイズと物理画面基準の実機セーフエリアを保持する
 * 3. 実装理由: キャンバスサイズとセーフエリアを同一タイミングで更新し不整合を防ぐため
 */
interface ClientScreenMetrics {
  size: { w: number; h: number };
  insets: SafeAreaInsets;
}

/**
 * 1. 処理名: 実機セーフエリア読み取り
 * 2. 処理概要: env(safe-area-inset-*) をパディングに持つプローブ要素の計算済みスタイルから物理インセットを取得する
 * 3. 実装理由: 実機のノッチ／ホームインジケータ領域を JavaScript から参照するため
 *
 * @param probe プローブ要素（未マウント時は null）
 * @returns 物理画面基準のインセット
 */
function readPhysicalSafeArea(probe: HTMLElement | null): SafeAreaInsets {
  if (!probe) return ZERO_INSETS;
  const cs = window.getComputedStyle(probe);
  return {
    top: parseInsetPx(cs.paddingTop),
    right: parseInsetPx(cs.paddingRight),
    bottom: parseInsetPx(cs.paddingBottom),
    left: parseInsetPx(cs.paddingLeft),
  };
}

/**
 * 1. 処理名: 画面計測結果の同値判定
 * 2. 処理概要: サイズとインセットの全項目が一致するかを判定する
 * 3. 実装理由: 変化がない場合の不要な再レンダリング・ランタイム再生成を防ぐため
 *
 * @param a 比較元
 * @param b 比較先
 * @returns 一致すれば true
 */
function isSameMetrics(a: ClientScreenMetrics, b: ClientScreenMetrics): boolean {
  return (
    a.size.w === b.size.w &&
    a.size.h === b.size.h &&
    a.insets.top === b.insets.top &&
    a.insets.right === b.insets.right &&
    a.insets.bottom === b.insets.bottom &&
    a.insets.left === b.insets.left
  );
}

/**
 * 1. 処理名: クライアント画面計測フック
 * 2. 処理概要: ResizeObserver でルートコンテナの実測サイズと実機セーフエリアを計測し、変化時のみ状態更新する
 * 3. 実装理由: innerWidth/innerHeight と 100dvh の不一致による黒帯を防ぎ、キャンバスをコンテナと同寸にするため
 *
 * @param containerRef 計測対象のルートコンテナ参照
 * @param probeRef セーフエリアプローブ要素参照
 * @returns 画面計測結果
 */
function useClientScreenMetrics(
  containerRef: RefObject<HTMLElement | null>,
  probeRef: RefObject<HTMLElement | null>,
): ClientScreenMetrics {
  const [metrics, setMetrics] = useState<ClientScreenMetrics>(() => ({
    size: {
      w: typeof window !== 'undefined' ? window.innerWidth : 760,
      h: typeof window !== 'undefined' ? window.innerHeight : 440,
    },
    insets: ZERO_INSETS,
  }));
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const next = {
        size: { w: Math.round(rect.width), h: Math.round(rect.height) },
        insets: readPhysicalSafeArea(probeRef.current),
      };
      setMetrics((prev) => (isSameMetrics(prev, next) ? prev : next));
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    window.addEventListener('orientationchange', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('orientationchange', measure);
    };
  }, [containerRef, probeRef]);
  return metrics;
}

/**
 * 1. 処理名: スタンドアロン起動判定
 * 2. 処理概要: ホーム画面Webアプリ（display-mode: standalone / navigator.standalone）として起動中かを判定する
 * 3. 実装理由: Safari タブ内で開いている場合のみホーム画面追加を案内するため
 *
 * @returns スタンドアロン起動中なら true
 */
function isStandaloneLaunch(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true;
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
 * 2. 処理概要: 待機カードに必要な接続中ルームID、P2P接続状態、再試行・戻るコールバックを定義する
 * 3. 実装理由: 通信フェーズや経過時間に応じた状況表示と再接続操作を提供するため
 */
interface WaitingSnapshotCardProps {
  roomId: string;
  status: ClientConnectionStatus;
  lastError: SyncSessionError | null;
  onRetry: () => void;
  onBack: () => void;
}

/**
 * 1. 処理名: 待機ステップ行プロパティ型
 * 2. 処理概要: 接続進捗ステップのラベルと状態（完了・進行中・待機）を定義する
 * 3. 実装理由: ステップ行のマークアップ重複を避け認知的複雑度を抑えるため
 */
interface WaitingStepRowProps {
  label: string;
  state: 'done' | 'active' | 'pending';
}

const STEP_STYLES: Record<'done' | 'active' | 'pending', { dot: string; text: string; icon: string }> = {
  done: { dot: 'bg-emerald-400 text-slate-950', text: 'text-emerald-300', icon: '✓' },
  active: { dot: 'animate-pulse bg-amber-400 text-slate-950', text: 'text-slate-100', icon: '•' },
  pending: { dot: 'bg-slate-700 text-slate-400', text: 'text-slate-400/70', icon: '•' },
};

/**
 * 1. 処理名: 待機進捗ステップ行コンポーネント
 * 2. 処理概要: 1つの接続ステップのアイコンとラベルを表示する
 * 3. 実装理由: ユーザーが現在どの通信段階で待機しているか直感的に把握できるようにするため
 *
 * @param props WaitingStepRowProps
 * @returns JSX要素
 */
function WaitingStepRow(props: WaitingStepRowProps) {
  const { label, state } = props;
  const style = STEP_STYLES[state];
  return (
    <li className="flex items-center gap-2">
      <span
        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${style.dot}`}
      >
        {style.icon}
      </span>
      <span className={style.text}>{label}</span>
    </li>
  );
}

/**
 * 1. 処理名: 待機ステータスバナー色クラス取得ヘルパー
 * 2. 処理概要: WaitingStatusInfo の状態に応じたバナー配色クラスを返す
 * 3. 実装理由: WaitingSnapshotCard の分岐を減らし視認性を統一するため
 *
 * @param info 待機ステータス情報
 * @returns Tailwind クラス文字列
 */
function getWaitingBannerClass(info: WaitingStatusInfo): string {
  if (info.isStalled) return 'border-amber-700/60 bg-amber-950/50 text-amber-200';
  if (info.hasHostPeer) return 'border-emerald-700/60 bg-emerald-950/40 text-emerald-200';
  return 'border-slate-700/80 bg-slate-800/70 text-slate-300';
}

/**
 * 1. 処理名: スナップショット待機カードコンポーネント
 * 2. 処理概要: ルーム参加後の通信フェーズ、経過時間、進捗ステップ、応答遅延時の対処ヒントを表示する
 * 3. 実装理由: 長時間応答がない場合に原因の切り分けと再試行を容易にするため
 *
 * @param props WaitingSnapshotCardProps
 * @returns JSX要素
 */
function WaitingSnapshotCard(props: WaitingSnapshotCardProps) {
  const { roomId, status, lastError, onRetry, onBack } = props;
  const { t } = useTranslation();
  const [elapsedSec, setElapsedSec] = useState(0);
  const [relaySummary, setRelaySummary] = useState<RelaySocketSummary>(() => getRelaySocketSummary());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
      setRelaySummary(getRelaySocketSummary());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const info = resolveWaitingStatus(status, elapsedSec, {
    totalRelays: relaySummary.totalRelays,
    openRelays: relaySummary.openRelays,
    lastErrorCode: lastError?.code ?? null,
  });
  const step1State = info.hasHostPeer ? 'done' : status === 'connecting' ? 'active' : 'pending';
  const step2State = info.hasHostPeer ? 'done' : 'pending';
  const step3State = info.hasHostPeer ? 'active' : 'pending';

  return (
    <div className="mx-4 w-full max-w-xs rounded-xl border border-slate-800 bg-slate-900 px-5 py-4 text-left text-xs text-slate-300 shadow-xl">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono font-semibold text-slate-200">{t('client.roomLabel', { roomId })}</span>
        <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-400">
          {t('client.elapsedSeconds', { seconds: elapsedSec })}
        </span>
      </div>

      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
        <span>{t('client.relayStatusLabel')}</span>
        <span className={`font-mono ${relaySummary.openRelays > 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
          {t('client.relayCount', { open: relaySummary.openRelays, total: relaySummary.totalRelays })}
        </span>
      </div>

      <div className={`mt-2.5 flex items-center gap-2 rounded-lg border px-3 py-2 ${getWaitingBannerClass(info)}`}>
        <span className={`h-2 w-2 shrink-0 rounded-full ${getStatusDotClass(status)}`} />
        <span className="leading-snug">{t(info.statusMessageKey)}</span>
      </div>

      {lastError && (
        <div className="mt-2 rounded border border-red-800/60 bg-red-950/40 px-2.5 py-1.5 font-mono text-[10px] text-red-200">
          [{lastError.code}] {lastError.message}
        </div>
      )}

      <ul className="mt-3 space-y-1.5 text-[11px]">
        <WaitingStepRow label={t('client.stepJoinRelay')} state={step1State} />
        <WaitingStepRow label={t('client.stepPeerConnected')} state={step2State} />
        <WaitingStepRow label={t('client.stepReceiveSnapshot')} state={step3State} />
      </ul>

      {info.hintKeys.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-800/50 bg-amber-950/30 p-2.5 text-[11px] text-amber-200/90">
          <div className="font-semibold text-amber-300">{t('client.troubleshootingTitle')}</div>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            {info.hintKeys.map((hintKey) => (
              <li key={hintKey}>{t(hintKey)}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onRetry}
          className="flex-1 rounded-lg bg-sky-600 py-2 font-semibold text-white hover:bg-sky-500"
        >
          {t('client.retryConnection')}
        </button>
        <button
          type="button"
          onClick={onBack}
          className="flex-1 rounded-lg border border-slate-700 bg-slate-800 py-2 text-slate-200 hover:bg-slate-700"
        >
          {t('client.changeTarget')}
        </button>
      </div>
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
  sessionKey: number;
  status: ClientConnectionStatus;
  lastError: SyncSessionError | null;
  isScanning: boolean;
  reconnectRoomId: string | null;
  onConnect: (roomId: string) => void;
  onRetry: () => void;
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
  const {
    activeRoomId,
    sessionKey,
    status,
    lastError,
    isScanning,
    reconnectRoomId,
    onConnect,
    onRetry,
    onStartScan,
    onCancelScan,
    onBackToSelect,
  } = props;
  if (activeRoomId) {
    return (
      <WaitingSnapshotCard
        key={`${activeRoomId}-${sessionKey}`}
        roomId={activeRoomId}
        status={status}
        lastError={lastError}
        onRetry={onRetry}
        onBack={onBackToSelect}
      />
    );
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
  const [sessionKey, setSessionKey] = useState(0);
  const [isScanning, setIsScanning] = useState(false);
  const [status, setStatus] = useState<ClientConnectionStatus>('disconnected');
  const [lastError, setLastError] = useState<SyncSessionError | null>(null);
  const [rev, setRev] = useState<number | null>(null);
  const [project, setProject] = useState<VPadProject | null>(null);
  const [displayOpts, setDisplayOpts] = useState<SyncDisplayOptions>(displayOptsRef.current);
  const [toast, setToast] = useState<{ key: 'client.updatedToRev' | 'client.runtimeReset'; rev?: number } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const safeAreaProbeRef = useRef<HTMLDivElement | null>(null);
  const { size: viewport, insets: physicalInsets } = useClientScreenMetrics(containerRef, safeAreaProbeRef);
  const [suggestHomeScreen] = useState(() =>
    typeof navigator !== 'undefined'
      ? shouldSuggestHomeScreenInstall(navigator.userAgent, isStandaloneLaunch(), navigator.maxTouchPoints ?? 0)
      : false,
  );

  useEffect(() => {
    tryEnterFullscreen();
  }, []);

  useEffect(() => {
    displayOptsRef.current = displayOpts;
  }, [displayOpts]);

  useEffect(() => {
    if (!activeRoomId || sessionKey < 0) {
      setStatus('disconnected');
      return;
    }
    setLastError(null);
    const session = new TrysteroClientSession(activeRoomId, {
      onSnapshot: (payload) => {
        setLastError(null);
        setProject(payload.project);
        setRev(payload.rev);
        setDisplayOpts(payload.displayOptions);
        setToast({ key: 'client.updatedToRev', rev: payload.rev });
      },
      onDisplayOptions: (opts) => setDisplayOpts(opts),
      onStatusChange: (nextStatus) => setStatus(nextStatus),
      onError: (err) => setLastError(err),
    });
    return () => session.destroy();
  }, [activeRoomId, sessionKey]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  const { logicalW, logicalH, rotated } = computeClientViewport(project, viewport.w, viewport.h);
  const logicalInsets = mapDeviceInsetsToLogical(physicalInsets, rotated);
  const { top: insetT, right: insetR, bottom: insetB, left: insetL } = logicalInsets;

  useEffect(() => {
    if (!project) return;
    const rt = new VPadRuntime(project);
    rt.setViewportSize(logicalW, logicalH);
    rt.setDeviceSafeArea({ top: insetT, right: insetR, bottom: insetB, left: insetL });
    const loop = startRuntimeLoop(
      rt,
      () => canvasRef.current,
      () => displayOptsRef.current,
    );
    runtimeRef.current = loop.runtime;
    routerRef.current = loop.router;
    return () => loop.stop();
  }, [project, logicalW, logicalH, insetT, insetR, insetB, insetL]);

  const handlePointer = (type: 'down' | 'move' | 'up', e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const router = routerRef.current;
    if (!canvas || !router) return;
    if (type === 'down') {
      tryEnterFullscreen();
      canvas.setPointerCapture(e.pointerId);
    }
    const { x, y } = toClientLogicalCoords(
      canvas.getBoundingClientRect(),
      e.clientX,
      e.clientY,
      logicalW,
      logicalH,
      rotated,
    );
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
    rt.setDeviceSafeArea(logicalInsets);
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

  const handleRetryConnection = () => {
    setProject(null);
    setRev(null);
    setSessionKey((prev) => prev + 1);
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
      ref={containerRef}
      className="relative flex h-[100dvh] w-screen select-none items-center justify-center overflow-hidden bg-slate-950"
      style={{ touchAction: 'none' }}
    >
      <div
        ref={safeAreaProbeRef}
        aria-hidden="true"
        className="pointer-events-none invisible fixed left-0 top-0"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingRight: 'env(safe-area-inset-right)',
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingLeft: 'env(safe-area-inset-left)',
        }}
      />
      <div
        style={{ top: 'calc(env(safe-area-inset-top) + 8px)' }}
        className="fixed left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-700/70 bg-slate-900/75 px-3 py-1 text-[11px] text-slate-200 backdrop-blur"
      >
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
        <div
          style={{ top: 'calc(env(safe-area-inset-top) + 44px)' }}
          className="fixed left-1/2 z-50 -translate-x-1/2 rounded-full bg-emerald-600/90 px-3 py-1 text-xs font-medium text-white shadow"
        >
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
          sessionKey={sessionKey}
          status={status}
          lastError={lastError}
          isScanning={isScanning}
          reconnectRoomId={reconnectRoomId}
          onConnect={connectToRoom}
          onRetry={handleRetryConnection}
          onStartScan={() => setIsScanning(true)}
          onCancelScan={() => setIsScanning(false)}
          onBackToSelect={handleBackToSelect}
        />
      )}

      {!project && suggestHomeScreen && (
        <div
          style={{ bottom: 'calc(env(safe-area-inset-bottom) + 12px)' }}
          className="fixed left-1/2 z-30 w-[min(90vw,22rem)] -translate-x-1/2 rounded-lg border border-sky-700/60 bg-sky-950/80 px-3 py-2 text-center text-[11px] text-sky-100"
        >
          {t('client.homeScreenHint')}
        </div>
      )}
    </div>
  );
}
