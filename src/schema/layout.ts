import type {
  ControlBehavior,
  ControlLayer,
  ControlType,
  InventorySlotLayoutMode,
  RectBounds,
  SafeAreaInsets,
} from './types.ts';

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
  'top-left': { xFactor: 0, yFactor: 0 },
  'top-center': { xFactor: 0.5, yFactor: 0 },
  'top-right': { xFactor: 1, yFactor: 0 },
  'middle-left': { xFactor: 0, yFactor: 0.5 },
  'middle-center': { xFactor: 0.5, yFactor: 0.5 },
  'middle-right': { xFactor: 1, yFactor: 0.5 },
  left: { xFactor: 0, yFactor: 1 },
  center: { xFactor: 0.5, yFactor: 1 },
  right: { xFactor: 1, yFactor: 1 },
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
/**
 * 1. 処理名: ノッチ方針に基づく配置可能エリア算出
 * 2. 処理概要: notchPolicy が 'exclude' の場合はノッチ領域（実機セーフエリア指定時はその4辺）を除いた配置可能矩形を返し、それ以外は全面を返す
 * 3. 実装理由: ノッチ除外モード時にアンカー起点および左利きミラー反転をノッチ除外領域基準で行うため
 *
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @param orientation 画面の向き
 * @param notchPolicy ノッチ領域の扱い
 * @param deviceInsets 実機セーフエリア（論理キャンバス基準、省略時は仮想ノッチ基準）
 * @returns 配置可能エリア矩形
 */
export function getUsableBounds(
  width: number,
  height: number,
  orientation: 'portrait' | 'landscape',
  notchPolicy?: 'exclude' | 'include',
  deviceInsets?: SafeAreaInsets | null,
): RectBounds {
  if (notchPolicy !== 'exclude') {
    return { x: 0, y: 0, w: width, h: height };
  }
  if (deviceInsets) {
    return {
      x: deviceInsets.left,
      y: deviceInsets.top,
      w: Math.max(0, width - deviceInsets.left - deviceInsets.right),
      h: Math.max(0, height - deviceInsets.top - deviceInsets.bottom),
    };
  }
  const notch = computeNotchRect(width, height, orientation);
  if (orientation === 'portrait') {
    const top = notch.y + notch.h;
    return { x: 0, y: top, w: width, h: Math.max(0, height - top) };
  }
  const left = notch.x + notch.w;
  return { x: left, y: 0, w: Math.max(0, width - left), h: height };
}

/**
 * 1. 処理名: 配置可能エリア基準の点左右反転
 * 2. 処理概要: 配置可能エリア [x, x + w] の範囲内で絶対X座標を左右対称反転する
 * 3. 実装理由: ノッチ除外時に左利き反転した部品がノッチ領域へ侵入するのを防ぐため
 *
 * @param absX 絶対X座標
 * @param usableArea 配置可能エリア矩形
 * @returns 反転後の絶対X座標
 */
export function mirrorXInUsableArea(absX: number, usableArea: RectBounds): number {
  return usableArea.x + (usableArea.x + usableArea.w) - absX;
}

/**
 * 1. 処理名: 配置可能エリア基準の矩形左右反転
 * 2. 処理概要: 配置可能エリア [x, x + w] の範囲内で矩形の左端X座標を左右対称反転する
 * 3. 実装理由: ノッチ除外時に左利き反転した touchArea がノッチ領域へ侵入するのを防ぐため
 *
 * @param rectX 矩形左端X座標
 * @param rectW 矩形幅
 * @param usableArea 配置可能エリア矩形
 * @returns 反転後の矩形左端X座標
 */
export function mirrorRectXInUsableArea(rectX: number, rectW: number, usableArea: RectBounds): number {
  return usableArea.x + (usableArea.x + usableArea.w) - (rectX + rectW);
}

/**
 * 1. 処理名: レイヤー配置起点取得
 * 2. 処理概要: 所属レイヤーとキャンバスサイズ（または配置可能エリア）から配置起点座標を算出する
 * 3. 実装理由: 実機端末サイズやノッチ除外設定に応じて上下左右端・中央基準でUIを整列させるため
 *
 * @param layer 所属レイヤー（省略時は left）
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @param usableArea 配置可能エリア（省略時は全面）
 * @returns 起点座標
 */
export function getLayerAnchor(
  layer: ControlLayer | undefined,
  width: number,
  height: number,
  usableArea?: RectBounds,
): Point2D {
  const factor = LAYER_ANCHOR_FACTORS[layer ?? 'left'] ?? LAYER_ANCHOR_FACTORS.left;
  const area = usableArea ?? { x: 0, y: 0, w: width, h: height };
  return { x: area.x + area.w * factor.xFactor, y: area.y + area.h * factor.yFactor };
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
 * @param usableArea 配置可能エリア（省略時は全面）
 * @returns キャンバス絶対座標
 */
export function toAbsolutePosition(
  x: number,
  y: number,
  layer: ControlLayer | undefined,
  width: number,
  height: number,
  usableArea?: RectBounds,
): Point2D {
  const anchor = getLayerAnchor(layer, width, height, usableArea);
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
 * @param usableArea 配置可能エリア（省略時は全面）
 * @returns レイヤー起点からの相対座標
 */
export function toLayerRelativePosition(
  absX: number,
  absY: number,
  layer: ControlLayer | undefined,
  width: number,
  height: number,
  usableArea?: RectBounds,
): Point2D {
  const anchor = getLayerAnchor(layer, width, height, usableArea);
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
 * @param usableArea 配置可能エリア（省略時は全面）
 * @returns 絶対座標の矩形領域
 */
export function resolveTouchArea(
  touchArea: RectBounds,
  layer: ControlLayer | undefined,
  width: number,
  height: number,
  usableArea?: RectBounds,
): RectBounds {
  const pos = toAbsolutePosition(touchArea.x, touchArea.y, layer, width, height, usableArea);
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
 * 2. 処理概要: キャンバス上のX/Y座標から9起点（上中下×左中央右）のいずれのレイヤーに属すべきかを判定する
 * 3. 実装理由: D&D追加時にドロップ位置に最も自然な配置起点アンカーを自動割り当てするため
 *
 * @param absX キャンバス絶対X座標
 * @param absY キャンバス絶対Y座標
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @returns 推定された ControlLayer
 */
export function inferLayerFromPoint(absX: number, absY: number, width: number, height: number): ControlLayer {
  const horiz = inferLayerFromX(absX, width);
  if (absY < height * 0.35) {
    if (horiz === 'left') return 'top-left';
    if (horiz === 'right') return 'top-right';
    return 'top-center';
  }
  if (absY > height * 0.65) {
    return horiz;
  }
  if (horiz === 'left') return 'middle-left';
  if (horiz === 'right') return 'middle-right';
  return 'middle-center';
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
  angleDeg: number;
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
/**
 * 1. 処理名: 回転バー最小包含矩形算出ヘルパー
 * 2. 処理概要: 中心 (absX, absY)・幅 barWidth・高さ barHeight・角度 angleDeg の回転長方形を囲む軸並行矩形を返す
 * 3. 実装理由: diagonal 配置時の選択枠・Linter境界判定を実際の傾き形状に合わせるため
 *
 * @param barWidth バー幅
 * @param barHeight バー高さ
 * @param angleDeg 回転角（度）
 * @param absX 中心X座標
 * @param absY 中心Y座標
 * @returns 最小包含矩形
 */
function buildRotatedBarBounds(
  barWidth: number,
  barHeight: number,
  angleDeg: number,
  absX: number,
  absY: number,
): RectBounds {
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.abs(Math.cos(rad));
  const sinA = Math.abs(Math.sin(rad));
  const w = barWidth * cosA + barHeight * sinA;
  const h = barWidth * sinA + barHeight * cosA;
  return { x: absX - w / 2, y: absY - h / 2, w, h };
}

/**
 * 1. 処理名: バー型スロット座標算出ヘルパー
 * 2. 処理概要: horizontal / diagonal 共通の水平バー基準座標から角度 angleDeg を適用した各スロット座標を算出する
 * 3. 実装理由: diagonal 配置でも水平バーと同じ内部レイアウト・スクロール仕様を維持するため
 *
 * @param layout 算出済みインベントリレイアウト
 * @param scrollX 横スクロール量
 * @param angleDeg 回転角（度、horizontal時は0）
 * @param absX 中心X座標
 * @param absY 中心Y座標
 * @returns スロット位置配列
 */
function buildBarSlotPositions(
  layout: InventorySlotLayout,
  scrollX: number,
  angleDeg: number,
  absX: number,
  absY: number,
): InventorySlotItemPosition[] {
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const clampedScroll = Math.max(0, Math.min(layout.maxScrollX, scrollX));
  const startLocalX = -layout.barWidth / 2 + layout.padding;
  const slots: InventorySlotItemPosition[] = [];
  for (let i = 0; i < layout.maxSlots; i += 1) {
    const localCenterX = startLocalX + i * (layout.slotSize + layout.slotGap) - clampedScroll + layout.slotSize / 2;
    const centerX = absX + localCenterX * cosA;
    const centerY = absY + localCenterX * sinA;
    slots.push({
      index: i,
      centerX,
      centerY,
      left: centerX - layout.slotSize / 2,
      top: centerY - layout.slotSize / 2,
      size: layout.slotSize,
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
    const angleDeg = behavior?.slotAngle ?? -30;
    const slots = buildBarSlotPositions(layout, scrollX, angleDeg, absX, absY);
    return {
      layoutMode,
      angleDeg,
      layout,
      slots,
      bounds: buildRotatedBarBounds(layout.barWidth, layout.barHeight, angleDeg, absX, absY),
    };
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
    return { layoutMode, angleDeg: 0, layout, slots, bounds: computeBoundsFromSlots(slots, layout.padding) };
  }

  const slots = buildBarSlotPositions(layout, scrollX, 0, absX, absY);
  return {
    layoutMode,
    angleDeg: 0,
    layout,
    slots,
    bounds: { x: absX - layout.barWidth / 2, y: absY - layout.barHeight / 2, w: layout.barWidth, h: layout.barHeight },
  };
}

/**
 * 1. 処理名: ヒット拡張対象型
 * 2. 処理概要: resolveHitSlop が参照する最小限の部品情報（type と behavior）を定義する
 * 3. 実装理由: JSDoc パラメータ検証と型互換性を両立しつつ、任意のプロパティ参照を簡潔に保つため
 */
export interface HitSlopTarget {
  type: ControlType;
  behavior?: ControlBehavior;
}

/**
 * 1. 処理名: ヒット判定拡張量解決ヘルパー
 * 2. 処理概要: 部品種別ごとの既定値（ui_button=6, ui_cancel_zone=12, その他=0）または behavior.hitSlop 明示値を返す
 * 3. 実装理由: ランタイムのヒット判定とリンターの hitbox-overlap 検知で同一の拡張量規約を共有するため
 *
 * @param ctrl 対象コントロール（type と behavior）
 * @returns 基準論理px単位のヒット判定拡張量（0以上）
 */
export function resolveHitSlop(ctrl: HitSlopTarget): number {
  const explicit = ctrl.behavior?.hitSlop;
  if (typeof explicit === 'number' && Number.isFinite(explicit)) {
    return Math.max(0, explicit);
  }
  if (ctrl.type === 'ui_button') return 6;
  if (ctrl.type === 'ui_cancel_zone') return 12;
  return 0;
}

/**
 * 1. 処理名: ノッチ領域矩形算出
 * 2. 処理概要: 画面サイズと向き（縦/横）に応じてノッチ／Dynamic Island シルエット矩形と角丸半径を算出する
 * 3. 実装理由: WireframeRenderer のオーバーレイ描画と Linter のノッチ衝突判定で同一の幾何定義を共有するため
 *
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @param orientation 画面の向き
 * @returns ノッチ領域矩形と角丸半径
 */
export function computeNotchRect(
  width: number,
  height: number,
  orientation: 'portrait' | 'landscape',
): RectBounds & { radius: number } {
  const isPortrait = orientation === 'portrait';
  const w = isPortrait ? Math.min(126, width * 0.34) : Math.min(34, width * 0.065);
  const h = isPortrait ? Math.min(34, height * 0.065) : Math.min(126, height * 0.34);
  const x = isPortrait ? (width - w) / 2 : 8;
  const y = isPortrait ? 8 : (height - h) / 2;
  return { x, y, w, h, radius: Math.min(w, h) / 2 };
}

/**
 * 1. 処理名: サムゾーン（親指可動域）仕様型
 * 2. 処理概要: 親指付け根のピボット座標と快適・ストレッチ到達半径を保持する
 * 3. 実装理由: 縦持ち（片手）・横持ち（両手）の人間工学モデルを純粋関数で算出・検証するため
 */
export interface ThumbZoneSpec {
  originX: number;
  originY: number;
  comfortR: number;
  stretchR: number;
}

/**
 * 1. 処理名: サムゾーン（親指可動域）算出
 * 2. 処理概要: 画面サイズと向き（縦/横）に応じた親指付け根ピボットと快適・ストレッチ到達半径を算出する
 * 3. 実装理由: 端末の縦横やサイズ差に応じて、実際のグリップ位置と親指長の上限に即したサムゾーンを表示するため
 *
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @param isPortrait 縦持ちフラグ
 * @returns サムゾーン定義配列（縦持ち=右手片手1基点、横持ち=左右両手2基点）
 */
export function computeThumbZoneSpecs(width: number, height: number, isPortrait: boolean): ThumbZoneSpec[] {
  if (isPortrait) {
    // 縦持ち片手操作: 右手親指の付け根（端末右下ベゼル付近）をピボットに、画面幅基準＋物理親指長上限で算出
    const comfortR = Math.min(width * 0.68, 290);
    const stretchR = Math.min(width * 0.98, 410);
    return [
      {
        originX: width * 0.98,
        originY: height * 0.91,
        comfortR,
        stretchR,
      },
    ];
  }
  // 横持ち両手操作: 左右端グリップ位置（下端から約14%上・ベゼル端）をピボットに、短辺基準＋上限クランプで算出
  const comfortR = Math.min(height * 0.48, width * 0.28, 230);
  const stretchR = Math.min(height * 0.68, width * 0.39, 320);
  const originY = height * 0.86;
  return [
    {
      originX: width * 0.015,
      originY,
      comfortR,
      stretchR,
    },
    {
      originX: width * 0.985,
      originY,
      comfortR,
      stretchR,
    },
  ];
}
