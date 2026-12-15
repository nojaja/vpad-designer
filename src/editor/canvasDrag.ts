import { getUsableBounds, type Point2D, toAbsolutePosition } from '../schema/layout.ts';
import type { ActorNode, ControlNode, VPadProject } from '../schema/types.ts';
import {
  buildTransformEditPatch,
  getEffectiveControlForState,
  resolveOverrideTargetStateId,
} from './stateOverrideEditing.ts';

/**
 * 1. 処理名: ドラッグ対象起点型
 * 2. 処理概要: 一括移動対象1件の開始時座標（コントロールは起点相対、アクターは絶対）と書き込み先ステートを保持する
 * 3. 実装理由: 複数選択の一括移動で各要素へ同じ移動量を適用するため
 */
export interface DragItemOrigin {
  id: string;
  x: number;
  y: number;
  stateId: string;
}

/**
 * 1. 処理名: 編集ドラッグセッション型
 * 2. 処理概要: キャンバス上での部品移動またはリサイズ開始時の初期座標とサイズを保持する
 * 3. 実装理由: ドラッグ中の相対移動量計算と Undo 履歴境界を明確にするため
 */
export interface EditDragSession {
  mode: 'move' | 'resize';
  kind: 'control' | 'actor';
  id: string;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origR: number;
  origW: number;
  origH: number;
  isBox: boolean;
  items: DragItemOrigin[];
  origDoc: VPadProject;
  dirty: boolean;
}

/**
 * 1. 処理名: ドラッグ開始コンテキスト型
 * 2. 処理概要: 対象プロジェクト・選択中ID一覧・Overrides 編集ステートを保持する
 * 3. 実装理由: createDragSession の引数を簡潔に保つため
 */
export interface DragContext {
  doc: VPadProject;
  ids: string[];
  overrideStateId: string;
}

/**
 * 1. 処理名: 更新パッチ型
 * 2. 処理概要: ストアの一括更新アクションへ渡す ID と部分パッチの組を表す
 * 3. 実装理由: コントロール・アクター共通の一括更新形式とするため
 */
export interface ItemUpdate<T> {
  id: string;
  patch: Partial<T>;
}

/**
 * 1. 処理名: 矩形系部品判定
 * 2. 処理概要: リサイズ時に w/h を変更する部品か、半径 r を変更する部品かを判定する
 * 3. 実装理由: 円形・矩形部品で直感的なリサイズ方式を切り替えるため
 *
 * @param ctrl 対象コントロール
 * @returns 矩形系なら true
 */
function isBoxControl(ctrl: ControlNode): boolean {
  return Boolean(
    ctrl.transform.w ||
      ctrl.transform.h ||
      ctrl.type === 'ui_slider' ||
      ctrl.type === 'ui_gesture_zone' ||
      ctrl.type === 'ui_inventory_slots',
  );
}

/**
 * 1. 処理名: コントロール起点情報生成
 * 2. 処理概要: 書き込み先ステートを解決し、そのステートで有効な座標を起点として返す
 * 3. 実装理由: Overrides 編集中は表示中の上書き座標を基準に移動させるため
 *
 * @param ctrl 対象コントロール
 * @param ctx ドラッグ開始コンテキスト
 * @returns 起点情報と有効コントロール
 */
function resolveControlOrigin(ctrl: ControlNode, ctx: DragContext): { origin: DragItemOrigin; effective: ControlNode } {
  const stateId = resolveOverrideTargetStateId(ctrl, ctx.doc.layers, ctx.overrideStateId);
  const effective = getEffectiveControlForState(ctrl, stateId);
  return { origin: { id: ctrl.id, x: effective.transform.x, y: effective.transform.y, stateId }, effective };
}

/**
 * 1. 処理名: アクタードラッグセッション生成
 * 2. 処理概要: 選択中アクター群の開始座標からドラッグセッションを構築する
 * 3. 実装理由: createDragSession の認知的複雑度を抑えるため
 *
 * @param mode ドラッグ種別
 * @param id 主対象アクターID
 * @param pt 開始論理座標
 * @param ctx ドラッグ開始コンテキスト
 * @returns セッション（対象なしは null）
 */
function createActorDragSession(
  mode: 'move' | 'resize',
  id: string,
  pt: Point2D,
  ctx: DragContext,
): EditDragSession | null {
  const actor = ctx.doc.actors.find((a) => a.id === id);
  if (!actor) return null;
  const items = ctx.doc.actors
    .filter((a) => a.id === id || ctx.ids.includes(a.id))
    .map((a) => ({ id: a.id, x: a.x, y: a.y, stateId: '' }));
  return {
    mode,
    kind: 'actor',
    id,
    startClientX: pt.x,
    startClientY: pt.y,
    origX: actor.x,
    origY: actor.y,
    origR: 20,
    origW: 20,
    origH: 20,
    isBox: false,
    items,
    origDoc: JSON.parse(JSON.stringify(ctx.doc)) as VPadProject,
    dirty: false,
  };
}

/**
 * 1. 処理名: ドラッグセッション生成
 * 2. 処理概要: 主対象と選択中の同種要素群の初期状態から EditDragSession を構築する
 * 3. 実装理由: 単体移動・一括移動・リサイズを同一のセッション構造で扱うため
 *
 * @param mode ドラッグ種別
 * @param kind 要素種別
 * @param id 主対象ID（スナップ基準）
 * @param pt 開始論理座標
 * @param ctx ドラッグ開始コンテキスト
 * @returns 構築された EditDragSession（見つからない場合は null）
 */
export function createDragSession(
  mode: 'move' | 'resize',
  kind: 'control' | 'actor',
  id: string,
  pt: Point2D,
  ctx: DragContext,
): EditDragSession | null {
  if (kind === 'actor') return createActorDragSession(mode, id, pt, ctx);
  const ctrl = ctx.doc.controls.find((c) => c.id === id);
  if (!ctrl) return null;
  const { effective } = resolveControlOrigin(ctrl, ctx);
  const targets = mode === 'resize' ? [ctrl] : ctx.doc.controls.filter((c) => c.id === id || ctx.ids.includes(c.id));
  const { width, height, orientation, notchPolicy } = ctx.doc.canvas;
  const usable = getUsableBounds(width, height, orientation, notchPolicy);
  const abs = toAbsolutePosition(effective.transform.x, effective.transform.y, effective.layer, width, height, usable);
  return {
    mode,
    kind,
    id,
    startClientX: pt.x,
    startClientY: pt.y,
    origX: abs.x,
    origY: abs.y,
    origR: effective.transform.r ?? 34,
    origW: effective.transform.w ?? 120,
    origH: effective.transform.h ?? 34,
    isBox: isBoxControl(effective),
    items: targets.map((c) => resolveControlOrigin(c, ctx).origin),
    origDoc: JSON.parse(JSON.stringify(ctx.doc)) as VPadProject,
    dirty: false,
  };
}

/**
 * 1. 処理名: コントロール一括移動パッチ計算
 * 2. 処理概要: ドラッグ対象の各コントロールへ同じ移動量を加え、書き込み先ステートに応じたパッチを返す
 * 3. 実装理由: 範囲選択・複数選択した部品をまとめて移動するため
 *
 * @param drag ドラッグセッション
 * @param doc 現在のプロジェクト
 * @param dx X移動量
 * @param dy Y移動量
 * @returns 更新パッチ配列
 */
export function computeControlMoveUpdates(
  drag: EditDragSession,
  doc: VPadProject,
  dx: number,
  dy: number,
): Array<ItemUpdate<ControlNode>> {
  const updates: Array<ItemUpdate<ControlNode>> = [];
  for (const item of drag.items) {
    const ctrl = doc.controls.find((c) => c.id === item.id);
    if (!ctrl) continue;
    updates.push({
      id: item.id,
      patch: buildTransformEditPatch(ctrl, item.stateId, { x: item.x + dx, y: item.y + dy }),
    });
  }
  return updates;
}

/**
 * 1. 処理名: アクター一括移動パッチ計算
 * 2. 処理概要: ドラッグ対象の各アクターへ同じ移動量を加えた座標パッチを返す
 * 3. 実装理由: 複数選択したダミーアクターをまとめて移動するため
 *
 * @param drag ドラッグセッション
 * @param dx X移動量
 * @param dy Y移動量
 * @returns 更新パッチ配列
 */
export function computeActorMoveUpdates(drag: EditDragSession, dx: number, dy: number): Array<ItemUpdate<ActorNode>> {
  return drag.items.map((item) => ({ id: item.id, patch: { x: item.x + dx, y: item.y + dy } }));
}

/**
 * 1. 処理名: コントロールリサイズパッチ計算
 * 2. 処理概要: ドラッグ差分を円形半径 r または矩形幅高 w/h に変換し、書き込み先ステートに応じたパッチを返す
 * 3. 実装理由: Overrides 編集中のリサイズを上書き値として保存するため
 *
 * @param drag ドラッグセッション
 * @param doc 現在のプロジェクト
 * @param dx X移動量
 * @param dy Y移動量
 * @returns 更新パッチ（対象なしは null）
 */
export function computeControlResizeUpdate(
  drag: EditDragSession,
  doc: VPadProject,
  dx: number,
  dy: number,
): ItemUpdate<ControlNode> | null {
  const ctrl = doc.controls.find((c) => c.id === drag.id);
  const stateId = drag.items[0]?.stateId ?? '';
  if (!ctrl) return null;
  const transformPatch = drag.isBox
    ? { w: Math.max(24, Math.round(drag.origW + dx * 2)), h: Math.max(24, Math.round(drag.origH + dy * 2)) }
    : { r: Math.max(16, Math.round(drag.origR + Math.max(dx, dy))) };
  return { id: ctrl.id, patch: buildTransformEditPatch(ctrl, stateId, transformPatch) };
}

/**
 * 1. 処理名: 矢印キー移動パッチ計算
 * 2. 処理概要: 選択中のコントロールまたはアクター全件を指定量移動するパッチを返す
 * 3. 実装理由: 複数選択の一括微調整と Overrides 編集中の上書き保存を両立するため
 *
 * @param doc 現在のプロジェクト
 * @param selection 選択状態
 * @param overrideStateId Overrides 編集ステートID
 * @param dx X移動量
 * @param dy Y移動量
 * @returns コントロール・アクターそれぞれの更新パッチ配列
 */
export function computeNudgeUpdates(
  doc: VPadProject,
  selection: { kind: 'canvas' } | { kind: 'control' | 'actor'; ids: string[] },
  overrideStateId: string,
  dx: number,
  dy: number,
): { controls: Array<ItemUpdate<ControlNode>>; actors: Array<ItemUpdate<ActorNode>> } {
  if (selection.kind === 'actor') {
    const actors = doc.actors
      .filter((a) => selection.ids.includes(a.id) && !a.locked)
      .map((a) => ({ id: a.id, patch: { x: a.x + dx, y: a.y + dy } }));
    return { controls: [], actors };
  }
  if (selection.kind !== 'control') return { controls: [], actors: [] };
  const ctx: DragContext = { doc, ids: selection.ids, overrideStateId };
  const controls = doc.controls
    .filter((c) => selection.ids.includes(c.id) && !c.locked)
    .map((c) => {
      const { origin } = resolveControlOrigin(c, ctx);
      return { id: c.id, patch: buildTransformEditPatch(c, origin.stateId, { x: origin.x + dx, y: origin.y + dy }) };
    });
  return { controls, actors: [] };
}
