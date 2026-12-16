import type { SafeAreaInsets, VPadProject } from '../schema/types.ts';

/**
 * 1. 処理名: クライアント論理ビューポート型
 * 2. 処理概要: 論理キャンバスサイズと90度回転要否を保持する
 * 3. 実装理由: 回転表示・ポインター逆変換・セーフエリア変換で同一の判定結果を共有するため
 */
export interface ClientViewport {
  logicalW: number;
  logicalH: number;
  rotated: boolean;
}

/**
 * 1. 処理名: 矩形サイズ参照型
 * 2. 処理概要: getBoundingClientRect() の戻り値のうち座標変換に必要な項目のみを定義する
 * 3. 実装理由: DOM に依存せず座標変換を単体テストできるようにするため
 */
export interface ClientRectLike {
  left: number;
  top: number;
  right: number;
  width: number;
  height: number;
}

const MIN_VIEWPORT_PX = 240;

/**
 * 1. 処理名: 実機回転・論理解像度算出
 * 2. 処理概要: プロジェクト設定の向き固定と実測コンテナサイズから論理サイズと90度回転要否を計算する
 * 3. 実装理由: 縦横切り替え禁止時に縦持ち端末でも横表示画面を維持するため
 *
 * @param project 受信済み VPadProject（未受信時は null）
 * @param vw 実測コンテナ幅
 * @param vh 実測コンテナ高さ
 * @returns 論理ビューポート
 */
export function computeClientViewport(project: VPadProject | null, vw: number, vh: number): ClientViewport {
  const safeW = Math.max(MIN_VIEWPORT_PX, vw);
  const safeH = Math.max(MIN_VIEWPORT_PX, vh);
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
 * 1. 処理名: 実機セーフエリアの論理座標変換
 * 2. 処理概要: 物理画面基準の safe-area インセットを、時計回り90度回転の有無に応じて論理キャンバス基準へ変換する
 * 3. 実装理由: 回転表示時にもノッチ／ホームインジケータ側の辺を正しく配置除外するため
 *
 * @param physical 物理画面基準のインセット
 * @param rotated 時計回り90度回転表示中かどうか
 * @returns 論理キャンバス基準のインセット
 */
export function mapDeviceInsetsToLogical(physical: SafeAreaInsets, rotated: boolean): SafeAreaInsets {
  if (!rotated) return { ...physical };
  return {
    top: physical.right,
    right: physical.bottom,
    bottom: physical.left,
    left: physical.top,
  };
}

/**
 * 1. 処理名: インセットpx文字列の数値化
 * 2. 処理概要: 計算済みスタイルの "47px" 形式文字列を数値へ変換し、不正値・負値は 0 とする
 * 3. 実装理由: env(safe-area-inset-*) 非対応ブラウザでも安全に 0 として扱うため
 *
 * @param value 計算済みスタイル値
 * @returns インセット（px、0以上）
 */
export function parseInsetPx(value: string): number {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * 1. 処理名: クライアントポインター座標変換
 * 2. 処理概要: CSS 90度回転の有無を考慮してクライアント座標を論理キャンバス座標へ変換する
 * 3. 実装理由: 縦画面での横表示強制時にもタッチ位置とUIヒット判定を完全一致させるため
 *
 * @param rect キャンバスの表示矩形
 * @param clientX ポインターX
 * @param clientY ポインターY
 * @param logicalW 論理幅
 * @param logicalH 論理高さ
 * @param rotated 90度回転中かどうか
 * @returns 論理座標 (x, y)
 */
export function toClientLogicalCoords(
  rect: ClientRectLike,
  clientX: number,
  clientY: number,
  logicalW: number,
  logicalH: number,
  rotated: boolean,
): { x: number; y: number } {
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
 * 1. 処理名: ホーム画面追加案内の要否判定
 * 2. 処理概要: iOS / iPadOS の Safari タブ内で開かれており、スタンドアロン起動でない場合に true を返す
 * 3. 実装理由: iPhone Safari は要素の Fullscreen API に非対応のため、ホーム画面Webアプリ起動で全画面化を案内するため
 *
 * @param userAgent navigator.userAgent
 * @param isStandalone スタンドアロン（ホーム画面）起動中かどうか
 * @param maxTouchPoints navigator.maxTouchPoints（iPadOS のデスクトップ表記判定用）
 * @returns 案内を表示すべきなら true
 */
export function shouldSuggestHomeScreenInstall(
  userAgent: string,
  isStandalone: boolean,
  maxTouchPoints: number,
): boolean {
  if (isStandalone) return false;
  const isIOSDevice = /iPhone|iPad|iPod/.test(userAgent);
  const isIPadOSDesktopUA = /Macintosh/.test(userAgent) && maxTouchPoints > 1;
  return isIOSDevice || isIPadOSDesktopUA;
}
