import {
  computeInventorySlotPositions,
  getLayerAnchor,
  getUsableBounds,
  toAbsolutePosition,
} from '../schema/layout.ts';
import type { ActorNode, ControlLayer, ControlNode, RectBounds, VPadCanvasConfig } from '../schema/types.ts';

/**
 * 1. 処理名: 選択ボックス矩形型
 * 2. 処理概要: 選択枠およびリサイズハンドル描画用のバウンディングボックスを表す
 * 3. 実装理由: 円形・矩形・アクターで共通の選択枠描画ロジックを使うため
 */
export interface SelectionBox {
  x: number;
  y: number;
  w: number;
  h: number;
  isCircle: boolean;
  rotationDeg?: number;
}

/**
 * 1. 処理名: キャンバスヒットテスト結果型
 * 2. 処理概要: クリック座標に該当する要素種別とIDを表す
 * 3. 実装理由: 編集モードでのコントロール・アクター・背景選択を統一判定するため
 */
export type CanvasHitResult = { kind: 'control'; id: string } | { kind: 'actor'; id: string } | null;

/**
 * 1. 処理名: コントロール選択枠算出
 * 2. 処理概要: ControlNode の中心座標とサイズからバウンディングボックスを計算する
 * 3. 実装理由: 選択枠描画・リサイズハンドル位置計算・スマートガイド吸着を統一するため
 *
 * @param ctrl 対象コントロール
 * @param canvasWidth キャンバス幅
 * @param canvasHeight キャンバス高さ
 * @param usableArea 配置可能エリア矩形
 * @returns バウンディングボックス
 */
export function getControlBox(
  ctrl: ControlNode,
  canvasWidth = 760,
  canvasHeight = 440,
  usableArea?: RectBounds,
): SelectionBox {
  const { r = 34, w, h } = ctrl.transform;
  const abs = toAbsolutePosition(ctrl.transform.x, ctrl.transform.y, ctrl.layer, canvasWidth, canvasHeight, usableArea);
  if (ctrl.type === 'ui_inventory_slots') {
    const geom = computeInventorySlotPositions(ctrl.behavior, abs.x, abs.y, 0, w, h);
    if (geom.layoutMode === 'diagonal') {
      return {
        x: abs.x - geom.layout.barWidth / 2,
        y: abs.y - geom.layout.barHeight / 2,
        w: geom.layout.barWidth,
        h: geom.layout.barHeight,
        isCircle: false,
        rotationDeg: geom.angleDeg,
      };
    }
    return { x: geom.bounds.x, y: geom.bounds.y, w: geom.bounds.w, h: geom.bounds.h, isCircle: false };
  }
  const isRect =
    ctrl.type === 'ui_slider' ||
    ctrl.type === 'ui_gesture_zone' ||
    ctrl.type === 'ui_hud' ||
    ctrl.appearance.shape === 'rect' ||
    ctrl.appearance.shape === 'pill' ||
    Boolean(w && h);
  const bw = isRect ? (w ?? r * 2) : r * 2;
  const bh = isRect ? (h ?? 32) : r * 2;
  return { x: abs.x - bw / 2, y: abs.y - bh / 2, w: bw, h: bh, isCircle: !isRect };
}

/**
 * 1. 処理名: 選択ボックス内座標判定ヘルパー
 * 2. 処理概要: 回転角 rotationDeg を考慮して論理座標 (x, y) が選択ボックス内にあるか判定する
 * 3. 実装理由: diagonal 配置インベントリバーの傾いた枠に対するクリック選択を正確に行うため
 *
 * @param x 論理X座標
 * @param y 論理Y座標
 * @param box 選択ボックス
 * @returns 選択ボックス内であれば true
 */
function isPointInSelectionBox(x: number, y: number, box: SelectionBox): boolean {
  if (!box.rotationDeg) {
    return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h;
  }
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const rad = (-box.rotationDeg * Math.PI) / 180;
  const dx = x - cx;
  const dy = y - cy;
  const lx = cx + dx * Math.cos(rad) - dy * Math.sin(rad);
  const ly = cy + dx * Math.sin(rad) + dy * Math.cos(rad);
  return lx >= box.x && lx <= box.x + box.w && ly >= box.y && ly <= box.y + box.h;
}

/**
 * 1. 処理名: コントロールヒットテスト優先順ソートヘルパー
 * 2. 処理概要: zIndex 降順（同一 zIndex は配列後ろ優先）の走査順配列を返す
 * 3. 実装理由: 画面全面を覆う部品の zIndex を下げた際に手前の部品を確実に選択できるようにするため
 *
 * @param controls コントロール配列
 * @returns 優先度順（先頭が最前面）のコントロール配列
 */
function sortControlsByHitOrder(controls: ControlNode[]): ControlNode[] {
  return controls
    .map((ctrl, idx) => ({ ctrl, idx }))
    .sort((a, b) => {
      const dz = (b.ctrl.zIndex ?? 0) - (a.ctrl.zIndex ?? 0);
      return dz !== 0 ? dz : b.idx - a.idx;
    })
    .map((entry) => entry.ctrl);
}

/**
 * 1. 処理名: 編集モードコントロール検索
 * 2. 処理概要: クリック座標に重なる最前面のコントロールを検索する
 * 3. 実装理由: zIndex と描画順に基づいて直感的なクリック選択を実現するため
 *
 * @param x 論理X座標
 * @param y 論理Y座標
 * @param controls コントロール配列
 * @param canvasWidth キャンバス幅
 * @param canvasHeight キャンバス高さ
 * @param usableArea 配置可能エリア矩形
 * @returns ヒットしたコントロール（なければ null）
 */
function findHitControl(
  x: number,
  y: number,
  controls: ControlNode[],
  canvasWidth: number,
  canvasHeight: number,
  usableArea?: RectBounds,
): ControlNode | null {
  for (const ctrl of sortControlsByHitOrder(controls)) {
    if (ctrl.visible === false || ctrl.locked) continue;
    const box = getControlBox(ctrl, canvasWidth, canvasHeight, usableArea);
    if (isPointInSelectionBox(x, y, box)) {
      return ctrl;
    }
  }
  return null;
}

/**
 * 1. 処理名: 編集モードアクター検索
 * 2. 処理概要: クリック座標に重なる最前面のアクターを検索する
 * 3. 実装理由: hitTestEditorElements の認知的複雑度を10以下に保つため
 *
 * @param x 論理X座標
 * @param y 論理Y座標
 * @param actors アクター配列
 * @returns ヒット結果（なければ null）
 */
function findHitActor(x: number, y: number, actors: ActorNode[]): CanvasHitResult {
  for (let i = actors.length - 1; i >= 0; i -= 1) {
    const actor = actors[i];
    if (actor.visible === false || actor.locked) continue;
    if (Math.hypot(x - actor.x, y - actor.y) <= 20) {
      return { kind: 'actor', id: actor.id };
    }
  }
  return null;
}

/**
 * 1. 処理名: 編集モード要素ヒット判定
 * 2. 処理概要: コントロール優先でクリック座標に重なる最前面の要素を検索する
 * 3. 実装理由: D&D編集時の直感的なクリック選択を実現するため
 *
 * @param x 論理X座標
 * @param y 論理Y座標
 * @param controls コントロール配列
 * @param actors アクター配列
 * @param canvasWidth キャンバス幅
 * @param canvasHeight キャンバス高さ
 * @param usableArea 配置可能エリア矩形
 * @returns ヒット結果
 */
export function hitTestEditorElements(
  x: number,
  y: number,
  controls: ControlNode[],
  actors: ActorNode[],
  canvasWidth = 760,
  canvasHeight = 440,
  usableArea?: RectBounds,
): CanvasHitResult {
  const hitControl = findHitControl(x, y, controls, canvasWidth, canvasHeight, usableArea);
  if (hitControl && hitControl.type !== 'ui_gesture_zone') {
    return { kind: 'control', id: hitControl.id };
  }
  const hitActor = findHitActor(x, y, actors);
  if (hitActor) return hitActor;
  return hitControl ? { kind: 'control', id: hitControl.id } : null;
}

/**
 * 1. 処理名: グリッドスナップ計算
 * 2. 処理概要: 指定座標を最も近い12pxグリッドへ吸着させる
 * 3. 実装理由: 24px方眼および半グリッド単位での整列配置を容易にするため
 *
 * @param value 元の座標値
 * @param enabled スナップ有効フラグ
 * @returns 調整後座標値
 */
export function snapValue(value: number, enabled: boolean): number {
  return enabled ? Math.round(value / 12) * 12 : Math.round(value);
}

/**
 * 1. 処理名: スマートガイド吸着計算
 * 2. 処理概要: 他コントロールの中心X/Y座標に6px以内で近づいた場合に吸着座標とガイド線位置を返す
 * 3. 実装理由: ボタン群の中心揃え・水平/垂直整列を視覚補助するため
 *
 * @param targetId ドラッグ中コントロールID
 * @param rawX ドラッグ先絶対X
 * @param rawY ドラッグ先絶対Y
 * @param controls 全コントロール配列
 * @param canvasWidth キャンバス幅
 * @param canvasHeight キャンバス高さ
 * @param usableArea 配置可能エリア矩形
 * @returns 吸着後絶対座標とガイド線座標
 */
export function computeSmartSnap(
  targetId: string,
  rawX: number,
  rawY: number,
  controls: ControlNode[],
  canvasWidth = 760,
  canvasHeight = 440,
  usableArea?: RectBounds,
): { x: number; y: number; guideX: number | null; guideY: number | null } {
  let x = rawX;
  let y = rawY;
  let guideX: number | null = null;
  let guideY: number | null = null;

  for (const other of controls) {
    if (other.id === targetId) continue;
    const abs = toAbsolutePosition(
      other.transform.x,
      other.transform.y,
      other.layer,
      canvasWidth,
      canvasHeight,
      usableArea,
    );
    if (Math.abs(abs.x - rawX) <= 6) {
      x = abs.x;
      guideX = abs.x;
    }
    if (Math.abs(abs.y - rawY) <= 6) {
      y = abs.y;
      guideY = abs.y;
    }
  }

  return { x, y, guideX, guideY };
}

/**
 * 1. 処理名: アスペクト比維持キャンバス表示サイズ算出
 * 2. 処理概要: 論理解像度の縦横比を維持したまま指定された最大表示枠内に収まる幅・高さを計算する
 * 3. 実装理由: Preview Device変更時やウィンドウ縮小時に円形スティック等が楕円に歪むのを防ぐため
 *
 * @param canvasW 論理キャンバス幅
 * @param canvasH 論理キャンバス高さ
 * @param maxW 表示可能最大幅
 * @param maxH 表示可能最大高さ
 * @returns 縦横比を維持した表示サイズ
 */
export function computeFittedCanvasSize(
  canvasW: number,
  canvasH: number,
  maxW: number,
  maxH: number,
): { width: number; height: number } {
  const safeW = Math.max(1, canvasW);
  const safeH = Math.max(1, canvasH);
  const scale = Math.min(1, Math.max(1, maxW) / safeW, Math.max(1, maxH) / safeH);
  return {
    width: Math.round(safeW * scale * 100) / 100,
    height: Math.round(safeH * scale * 100) / 100,
  };
}

/**
 * 1. 処理名: 向き固定制約付きキャンバス寸法解決
 * 2. 処理概要: 縦横切り替え禁止時に固定向き（縦のみ/横のみ）に合わせて幅・高さを回転正規化する
 * 3. 実装理由: 固定向き設定時に逆向きの端末プリセットを選んだ場合でも端末を回転させた正しい画面比率で表示するため
 *
 * @param width 選択された幅
 * @param height 選択された高さ
 * @param presetOrientation 選択元の向き
 * @param allowOrientationSwitch クライアント側での縦横切り替え許可フラグ
 * @param fixedOrientation 固定対象の向き
 * @returns 正規化後の幅・高さ・向き
 */
export function resolveOrientedCanvasSize(
  width: number,
  height: number,
  presetOrientation: 'portrait' | 'landscape',
  allowOrientationSwitch: boolean,
  fixedOrientation: 'portrait' | 'landscape',
): { width: number; height: number; orientation: 'portrait' | 'landscape' } {
  if (allowOrientationSwitch) {
    return { width, height, orientation: presetOrientation };
  }
  const shortSide = Math.min(width, height);
  const longSide = Math.max(width, height);
  return fixedOrientation === 'landscape'
    ? { width: longSide, height: shortSide, orientation: 'landscape' }
    : { width: shortSide, height: longSide, orientation: 'portrait' };
}

/**
 * 1. 処理名: SafeArea フィット座標・サイズ算出
 * 2. 処理概要: キャンバスの safeArea 内側に厳密に収まる中心座標(アンカー相対)と幅・高さを算出する
 * 3. 実装理由: 全面ジェスチャー領域の「画面にフィット」実行時にキャンバス外・SafeArea外 Lint 警告を防ぐため
 *
 * @param canvas キャンバス設定
 * @param layer 配置起点アンカー
 * @returns アンカー相対座標 (x, y) と幅・高さ (w, h)
 */
export function computeSafeAreaFitTransform(
  canvas: VPadCanvasConfig,
  layer: ControlLayer | undefined,
): { x: number; y: number; w: number; h: number } {
  const usable = getUsableBounds(canvas.width, canvas.height, canvas.orientation, canvas.notchPolicy);
  const anchor = getLayerAnchor(layer, canvas.width, canvas.height, usable);
  const safeLeft = Math.ceil(canvas.safeArea.left);
  const safeTop = Math.ceil(canvas.safeArea.top);
  const safeRight = Math.floor(canvas.width - canvas.safeArea.right);
  const safeBottom = Math.floor(canvas.height - canvas.safeArea.bottom);

  const x = Math.round((safeLeft + safeRight) / 2 - anchor.x);
  const y = Math.round((safeTop + safeBottom) / 2 - anchor.y);
  const centerX = anchor.x + x;
  const centerY = anchor.y + y;

  const maxHalfW = Math.max(12, Math.min(centerX - safeLeft, safeRight - centerX));
  const maxHalfH = Math.max(12, Math.min(centerY - safeTop, safeBottom - centerY));

  return {
    x,
    y,
    w: Math.max(24, Math.floor(maxHalfW * 2)),
    h: Math.max(24, Math.floor(maxHalfH * 2)),
  };
}
