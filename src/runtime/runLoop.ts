import { InputRouter } from './InputRouter.ts';
import type { VPadRuntime } from './VPadRuntime.ts';
import { type RenderOptions, WireframeRenderer } from './WireframeRenderer.ts';

/**
 * 1. 処理名: ランタイム実行ループ制御ハンドル型
 * 2. 処理概要: 60fpsシミュレーションループの停止関数と InputRouter 参照を提供する
 * 3. 実装理由: PC実行モードとスマホ実機クライアントでループ管理を共通化するため
 */
export interface RuntimeLoopHandle {
  runtime: VPadRuntime;
  router: InputRouter;
  stop: () => void;
}

/**
 * 1. 処理名: ランタイム 60fps ループ開始
 * 2. 処理概要: VPadRuntime と InputRouter を初期化し requestAnimationFrame で描画・物理更新を駆動する
 * 3. 実装理由: CanvasViewport と MobilePreviewPage の重複ループ実装を排除し描画の一貫性を保つため
 *
 * @param runtime 実行対象 VPadRuntime
 * @param getCanvas Canvas要素取得関数
 * @param getOptions 描画オプション取得関数
 * @param onLogChange 最新入力ログ変化時コールバック
 * @returns RuntimeLoopHandle
 */
export function startRuntimeLoop(
  runtime: VPadRuntime,
  getCanvas: () => HTMLCanvasElement | null,
  getOptions: () => RenderOptions,
  onLogChange?: (topLog: string) => void,
): RuntimeLoopHandle {
  const router = new InputRouter(runtime);
  const renderer = new WireframeRenderer();
  let rafId = 0;
  let prevTs = performance.now();
  let prevTopLog = '';

  const frame = (now: number) => {
    const dt = (now - prevTs) / 1000;
    prevTs = now;
    router.tick(now);
    runtime.step(dt);
    const canvas = getCanvas();
    if (canvas) {
      renderer.renderToCanvas(canvas, runtime, router.getVisualState(), getOptions());
    }
    const topLog = runtime.inputLogs[0] ?? 'Running';
    if (onLogChange && topLog !== prevTopLog) {
      prevTopLog = topLog;
      onLogChange(topLog);
    }
    rafId = requestAnimationFrame(frame);
  };
  rafId = requestAnimationFrame(frame);

  return {
    runtime,
    router,
    stop: () => {
      cancelAnimationFrame(rafId);
      renderer.dispose();
    },
  };
}
