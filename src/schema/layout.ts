import type { ControlBehavior, ControlLayer, InventorySlotLayoutMode, RectBounds } from './types.ts';

/**
 * 1. 処理名: 2D座標点型
 * 2. 処理概要: キャンバス上のX/Y座標ペアを表現する
 * 3. 実装理由: レイヤー起点および変換結果の戻り値型を統一するため
 */
export interface Point2D {
  x: number;
  y: number;
}

const LAYER_ANCHOR_FACTORS: Record<ControlLayer, { xFactor: number; yFactor: number }> = {
  left: { xFactor: 0, yFactor: 1 },
  center: { xFactor: 0.5, yFactor: 1 },
  right: { xFactor: 1, yFactor: 1 },
  'top-left': { xFactor: 0, yFactor: 0 },
  'top-center': { xFactor: 0.5, yFactor: 0 },
  'top-right': { xFactor: 1, yFactor: 0 },
};

/**
 * 1. 処理名: レイヤー配置起点取得
 * 2. 処理概要: 所属レイヤーとキャンバスサイズから配置起点座標（左下/中央下/右下/左上/中央上/右上）を算出する
 * 3. 実装理由: 実機端末サイズの違いによらず画面上下端・中央基準でUIを自動整列させるため
 *
 * @param layer 所属レイヤー（省略時は left）
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @returns 起点座標
 */
export function getLayerAnchor(layer: ControlLayer | undefined, width: number, height: number): Point2D {
  const factor = LAYER_ANCHOR_FACTORS[layer ?? 'left'] ?? LAYER_ANCHOR_FACTORS.left;
  return { x: width * factor.xFactor, y: height * factor.yFactor };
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

/**
 * 1. 処理名: ドロップXY座標からのレイヤー推定
 * 2. 処理概要: キャンバス上のX/Y座標から上下6起点のいずれのレイヤーに属すべきかを判定する
 * 3. 実装理由: 上部HUD付近へのD&D追加時に上側アンカー（top-left/top-center/top-right）を自動割り当てするため
 *
 * @param absX キャンバス絶対X座標
 * @param absY キャンバス絶対Y座標
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @returns 推定された ControlLayer
 */
export function inferLayerFromPoint(absX: number, absY: number, width: number, height: number): ControlLayer {
  const horiz = inferLayerFromX(absX, width);
  if (absY >= height * 0.4) return horiz;
  if (horiz === 'left') return 'top-left';
  if (horiz === 'right') return 'top-right';
  return 'top-center';
}

/**
 * 1. 処理名: インベントリスロット寸法計算結果型
 * 2. 処理概要: 表示スロット数・最大スロット数に基づくバー幅・スロットサイズ・最大スクロール量を保持する
 * 3. 実装理由: 描画・入力判定・プロパティ編集・選択枠計算で同一の幾何計算を共有するため
 */
export interface InventorySlotLayout {
  visibleSlots: number;
  maxSlots: number;
  slotSize: number;
  slotGap: number;
  padding: number;
  barWidth: number;
  barHeight: number;
  contentWidth: number;
  maxScrollX: number;
}

const INVENTORY_BAR_PADDING = 4;
const INVENTORY_SLOT_GAP = 4;

/**
 * 1. 処理名: インベントリスロットバー幅算出
 * 2. 処理概要: 表示スロット数とバー高さからバー全体の標準幅（px）を算出する
 * 3. 実装理由: PropertyPanel でのスロット数変更時に transform.w を自動同期させるため
 *
 * @param visibleSlots 表示するスロット数
 * @param barHeight バー高さ（px）
 * @returns バー幅（px）
 */
export function computeInventoryBarWidth(visibleSlots: number, barHeight = 52): number {
  const safeVisible = Math.max(1, Math.round(visibleSlots));
  const safeH = Math.max(32, Math.round(barHeight));
  const slotSize = Math.max(24, safeH - INVENTORY_BAR_PADDING * 2);
  return INVENTORY_BAR_PADDING * 2 + safeVisible * slotSize + (safeVisible - 1) * INVENTORY_SLOT_GAP;
}

/**
 * 1. 処理名: インベントリスロットレイアウト算出
 * 2. 処理概要: コントロール設定から表示スロット数・最大スロット数・各スロット寸法・スクロール上限を計算する
 * 3. 実装理由: ワイヤーフレーム描画とタップ/スワイプ判定の座標系を完全に一致させるため
 *
 * @param visibleSlotsProp 表示スロット数設定値
 * @param maxSlotsProp 最大スロット数設定値
 * @param widthProp コントロール幅設定値
 * @param heightProp コントロール高さ設定値
 * @returns 算出済みレイアウト情報
 */
export function computeInventorySlotLayout(
  visibleSlotsProp?: number,
  maxSlotsProp?: number,
  widthProp?: number,
  heightProp?: number,
): InventorySlotLayout {
  const maxSlots = Math.max(1, Math.round(maxSlotsProp ?? 6));
  const visibleSlots = Math.max(1, Math.min(maxSlots, Math.round(visibleSlotsProp ?? 4)));
  const barHeight = Math.max(32, Math.round(heightProp ?? 52));
  const slotSize = Math.max(24, barHeight - INVENTORY_BAR_PADDING * 2);
  const barWidth = Math.max(
    slotSize + INVENTORY_BAR_PADDING * 2,
    Math.round(widthProp ?? computeInventoryBarWidth(visibleSlots, barHeight)),
  );
  const contentWidth = INVENTORY_BAR_PADDING * 2 + maxSlots * slotSize + (maxSlots - 1) * INVENTORY_SLOT_GAP;
  const maxScrollX = Math.max(0, contentWidth - barWidth);
  return {
    visibleSlots,
    maxSlots,
    slotSize,
    slotGap: INVENTORY_SLOT_GAP,
    padding: INVENTORY_BAR_PADDING,
    barWidth,
    barHeight,
    contentWidth,
    maxScrollX,
  };
}

/**
 * 1. 処理名: 個別インベントリスロット座標型
 * 2. 処理概要: 水平・斜め・扇形の各スロットの描画・判定用絶対座標を表す
 * 3. 実装理由: WireframeRenderer・InputRouter・canvasGeometry でスロット配置を共有するため
 */
export interface InventorySlotItemPosition {
  index: number;
  centerX: number;
  centerY: number;
  left: number;
  top: number;
  size: number;
}

/**
 * 1. 処理名: インベントリスロット幾何情報型
 * 2. 処理概要: レイアウト種別・基本寸法・全スロット位置・包含矩形を保持する
 * 3. 実装理由: 配置モードごとの描画・ヒットテスト・編集選択枠を一元化するため
 */
export interface InventorySlotsGeometry {
  layoutMode: InventorySlotLayoutMode;
  layout: InventorySlotLayout;
  slots: InventorySlotItemPosition[];
  bounds: RectBounds;
}

/**
 * 1. 処理名: スロット配列包含矩形計算ヘルパー
 * 2. 処理概要: スロット群の最小包含矩形 (x, y, w, h) を算出する
 * 3. 実装理由: 斜め・扇形配置でも編集選択枠とクリック判定が正確に機能するようにするため
 *
 * @param slots スロット位置配列
 * @param padding 外周余白
 * @returns 包含矩形
 */
function computeBoundsFromSlots(slots: InventorySlotItemPosition[], padding: number): RectBounds {
  if (slots.length === 0) return { x: 0, y: 0, w: 48, h: 48 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const s of slots) {
    minX = Math.min(minX, s.left);
    minY = Math.min(minY, s.top);
    maxX = Math.max(maxX, s.left + s.size);
    maxY = Math.max(maxY, s.top + s.size);
  }
  return {
    x: minX - padding,
    y: minY - padding,
    w: maxX - minX + padding * 2,
    h: maxY - minY + padding * 2,
  };
}

/**
 * 1. 処理名: 斜め配置スロット座標算出ヘルパー
 * 2. 処理概要: 中心 (absX, absY) を基準に指定角度方向へ均等間隔でスロットを配置する
 * 3. 実装理由: computeInventorySlotPositions の複雑度を抑え斜め配置を純粋計算するため
 *
 * @param count 表示スロット数
 * @param slotSize スロット1辺サイズ
 * @param slotGap スロット間隔
 * @param angleDeg 配置角度（度）
 * @param absX 中心X座標
 * @param absY 中心Y座標
 * @returns スロット位置配列
 */
function buildDiagonalSlotPositions(
  count: number,
  slotSize: number,
  slotGap: number,
  angleDeg: number,
  absX: number,
  absY: number,
): InventorySlotItemPosition[] {
  const step = slotSize + slotGap;
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const slots: InventorySlotItemPosition[] = [];
  for (let i = 0; i < count; i += 1) {
    const offset = (i - (count - 1) / 2) * step;
    const centerX = absX + cosA * offset;
    const centerY = absY + sinA * offset;
    slots.push({
      index: i,
      centerX,
      centerY,
      left: centerX - slotSize / 2,
      top: centerY - slotSize / 2,
      size: slotSize,
    });
  }
  return slots;
}

/**
 * 1. 処理名: 扇形配置スロット座標算出ヘルパー
 * 2. 処理概要: 中心 (absX, absY) から半径 fanRadius・開始角・展開角の円弧上にスロットを配置する
 * 3. 実装理由: 親指周りのラジアル/扇形インベントリUIを直感的に配置できるようにするため
 *
 * @param count 表示スロット数
 * @param slotSize スロット1辺サイズ
 * @param radius 扇の半径
 * @param startDeg 開始角度（度）
 * @param sweepDeg 展開角度（度）
 * @param absX 中心X座標
 * @param absY 中心Y座標
 * @returns スロット位置配列
 */
function buildFanSlotPositions(
  count: number,
  slotSize: number,
  radius: number,
  startDeg: number,
  sweepDeg: number,
  absX: number,
  absY: number,
): InventorySlotItemPosition[] {
  const slots: InventorySlotItemPosition[] = [];
  for (let i = 0; i < count; i += 1) {
    const deg = count === 1 ? startDeg + sweepDeg / 2 : startDeg + (sweepDeg * i) / (count - 1);
    const rad = (deg * Math.PI) / 180;
    const centerX = absX + Math.cos(rad) * radius;
    const centerY = absY + Math.sin(rad) * radius;
    slots.push({
      index: i,
      centerX,
      centerY,
      left: centerX - slotSize / 2,
      top: centerY - slotSize / 2,
      size: slotSize,
    });
  }
  return slots;
}

/**
 * 1. 処理名: インベントリスロット配置座標統合算出
 * 2. 処理概要: horizontal / diagonal / fan の各レイアウトに応じたスロット座標と包含矩形を算出する
 * 3. 実装理由: 描画・入力判定・編集選択枠の3箇所で同一の配置座標系を保証するため
 *
 * @param behavior コントロール挙動設定
 * @param absX 中心絶対X座標
 * @param absY 中心絶対Y座標
 * @param scrollX 横スクロール量（horizontal時のみ使用）
 * @param widthProp コントロール幅設定値
 * @param heightProp コントロール高さ設定値
 * @returns 算出済みインベントリ幾何情報
 */
export function computeInventorySlotPositions(
  behavior: ControlBehavior | undefined,
  absX: number,
  absY: number,
  scrollX = 0,
  widthProp?: number,
  heightProp?: number,
): InventorySlotsGeometry {
  const layoutMode: InventorySlotLayoutMode = behavior?.slotLayout ?? 'horizontal';
  const layout = computeInventorySlotLayout(behavior?.visibleSlots, behavior?.maxSlots, widthProp, heightProp);

  if (layoutMode === 'diagonal') {
    const slots = buildDiagonalSlotPositions(
      layout.visibleSlots,
      layout.slotSize,
      layout.slotGap,
      behavior?.slotAngle ?? -30,
      absX,
      absY,
    );
    return { layoutMode, layout, slots, bounds: computeBoundsFromSlots(slots, layout.padding) };
  }

  if (layoutMode === 'fan') {
    const radius = Math.max(24, behavior?.fanRadius ?? 92);
    const slots = buildFanSlotPositions(
      layout.visibleSlots,
      layout.slotSize,
      radius,
      behavior?.fanStartAngle ?? -150,
      behavior?.fanSweepAngle ?? 90,
      absX,
      absY,
    );
    return { layoutMode, layout, slots, bounds: computeBoundsFromSlots(slots, layout.padding) };
  }

  const left = absX - layout.barWidth / 2;
  const top = absY - layout.barHeight / 2;
  const innerLeft = left + layout.padding;
  const clampedScroll = Math.max(0, Math.min(layout.maxScrollX, scrollX));
  const slots: InventorySlotItemPosition[] = [];
  for (let i = 0; i < layout.maxSlots; i += 1) {
    const slotLeft = innerLeft + i * (layout.slotSize + layout.slotGap) - clampedScroll;
    const slotTop = top + layout.padding;
    slots.push({
      index: i,
      centerX: slotLeft + layout.slotSize / 2,
      centerY: slotTop + layout.slotSize / 2,
      left: slotLeft,
      top: slotTop,
      size: layout.slotSize,
    });
  }
  return {
    layoutMode,
    layout,
    slots,
    bounds: { x: left, y: top, w: layout.barWidth, h: layout.barHeight },
  };
}
