import type { ControlLayer, RectBounds } from './types.ts';

/**
 * 1. 処理名: 2D座標点型
 * 2. 処理概要: キャンバス上のX/Y座標ペアを表現する
 * 3. 実装理由: レイヤー起点および変換結果の戻り値型を統一するため
 */
export interface Point2D {
  x: number;
  y: number;
}

/**
 * 1. 処理名: レイヤー配置起点取得
 * 2. 処理概要: 所属レイヤーとキャンバスサイズから配置起点座標（左下/中央下/右下）を算出する
 * 3. 実装理由: 実機端末サイズの違いによらず画面端・中央基準でUIを自動整列させるため
 *
 * @param layer 所属レイヤー（省略時は left）
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @returns 起点座標
 */
export function getLayerAnchor(layer: ControlLayer | undefined, width: number, height: number): Point2D {
  if (layer === 'right') {
    return { x: width, y: height };
  }
  if (layer === 'center') {
    return { x: width / 2, y: height };
  }
  return { x: 0, y: height };
}

/**
 * 1. 処理名: 相対座標→絶対座標変換
 * 2. 処理概要: 所属レイヤー起点からのオフセット座標をキャンバス左上基準の絶対座標へ変換する
 * 3. 実装理由: ランタイム描画・ヒット判定・編集枠計算で統一した絶対座標を得るため
 *
 * @param x レイヤー起点からの相対X座標
 * @param y レイヤー起点からの相対Y座標
 * @param layer 所属レイヤー
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @returns キャンバス絶対座標
 */
export function toAbsolutePosition(
  x: number,
  y: number,
  layer: ControlLayer | undefined,
  width: number,
  height: number,
): Point2D {
  const anchor = getLayerAnchor(layer, width, height);
  return { x: anchor.x + x, y: anchor.y + y };
}

/**
 * 1. 処理名: 絶対座標→相対座標変換
 * 2. 処理概要: キャンバス左上基準の絶対座標を指定レイヤー起点からの相対座標へ変換する
 * 3. 実装理由: キャンバス上のドラッグ移動・D&D配置・レイヤー変更時に相対座標を保存するため
 *
 * @param absX キャンバス絶対X座標
 * @param absY キャンバス絶対Y座標
 * @param layer 所属レイヤー
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @returns レイヤー起点からの相対座標
 */
export function toLayerRelativePosition(
  absX: number,
  absY: number,
  layer: ControlLayer | undefined,
  width: number,
  height: number,
): Point2D {
  const anchor = getLayerAnchor(layer, width, height);
  return { x: absX - anchor.x, y: absY - anchor.y };
}

/**
 * 1. 処理名: タッチ領域絶対座標解決
 * 2. 処理概要: レイヤー起点基準の touchArea をキャンバス絶対座標の矩形へ変換する
 * 3. 実装理由: フローティングスティックの入力範囲を実機サイズに合わせて配置するため
 *
 * @param touchArea 相対基準の矩形領域
 * @param layer 所属レイヤー
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @returns 絶対座標の矩形領域
 */
export function resolveTouchArea(
  touchArea: RectBounds,
  layer: ControlLayer | undefined,
  width: number,
  height: number,
): RectBounds {
  const pos = toAbsolutePosition(touchArea.x, touchArea.y, layer, width, height);
  return {
    x: pos.x,
    y: pos.y,
    w: touchArea.w,
    h: touchArea.h,
  };
}

/**
 * 1. 処理名: ドロップ位置からのレイヤー推定
 * 2. 処理概要: キャンバス上のX座標から左・中央・右のいずれのレイヤーに属すべきかを判定する
 * 3. 実装理由: パレットからのD&D追加時に直感的な起点レイヤーを自動割り当てするため
 *
 * @param absX キャンバス絶対X座標
 * @param width キャンバス幅
 * @returns 推定された ControlLayer
 */
export function inferLayerFromX(absX: number, width: number): ControlLayer {
  if (absX < width * 0.35) return 'left';
  if (absX > width * 0.65) return 'right';
  return 'center';
}
