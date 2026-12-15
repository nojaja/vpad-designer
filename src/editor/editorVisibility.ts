import { evaluateExpression } from '../schema/expressionEval.ts';
import type { Point2D } from '../schema/layout.ts';
import type { ActorNode, ControlNode, RectBounds, StatePrimitive, UILayer, VPadProject } from '../schema/types.ts';
import { getControlBox, type SelectionBox } from './canvasGeometry.ts';
import { setValueByPath } from './stateOverrideEditing.ts';

/**
 * 1. 処理名: 範囲選択結果型
 * 2. 処理概要: ドラッグ矩形で選択された要素種別とID一覧を表す
 * 3. 実装理由: コントロールとアクターの選択種別を単一の選択状態へ変換するため
 */
export interface RectSelectionResult {
  kind: 'control' | 'actor';
  ids: string[];
}

/**
 * 1. 処理名: レイヤー表示判定ヘルパー
 * 2. 処理概要: レイヤーのエディタ表示フラグとプレビューステートの表示ステートを評価する
 * 3. 実装理由: 編集プレビュー描画（VPadRuntime editMode）と同じ表示判定で選択可否を決めるため
 *
 * @param layer 所属レイヤー
 * @param previewStateId プレビュー中ステートID
 * @returns 表示中なら true
 */
function isLayerShownInEditor(layer: UILayer | undefined, previewStateId: string): boolean {
  if (layer?.editorVisible === false) return false;
  if (layer?.visibleInStates?.length && previewStateId && !layer.visibleInStates.includes(previewStateId)) {
    return false;
  }
  return true;
}

/**
 * 1. 処理名: 上書き条件安全評価
 * 2. 処理概要: stateOverrides.when を編集プレビュー用の状態環境で評価し、構文エラー時は偽とする
 * 3. 実装理由: 入力途中の不正な条件式で選択処理が例外停止しないようにするため
 *
 * @param when 条件式
 * @param state 状態環境
 * @returns 評価結果
 */
function safeEvaluate(when: string, state: Record<string, StatePrimitive>): boolean {
  try {
    return evaluateExpression(when, { state, player: {}, nearChecker: () => false });
  } catch {
    return false;
  }
}

/**
 * 1. 処理名: プレビュー上書き適用ヘルパー
 * 2. 処理概要: プレビュー状態環境で真となる stateOverrides をコントロール複製へ適用する
 * 3. 実装理由: 描画と同じ上書き後の座標・サイズでヒット判定と選択枠を計算するため
 *
 * @param ctrl 元コントロール
 * @param state 状態環境
 * @returns 上書き適用済み複製
 */
function applyPreviewOverrides(ctrl: ControlNode, state: Record<string, StatePrimitive>): ControlNode {
  const copy = JSON.parse(JSON.stringify(ctrl)) as ControlNode;
  for (const rule of ctrl.stateOverrides ?? []) {
    if (!safeEvaluate(rule.when, state)) continue;
    for (const [path, value] of Object.entries(rule.patch)) {
      setValueByPath(copy as unknown as Record<string, unknown>, path, value);
    }
  }
  return copy;
}

/**
 * 1. 処理名: 編集時選択対象コントロール解決
 * 2. 処理概要: プレビューステートで表示中のコントロールのみを抽出し、有効な stateOverrides を適用して返す
 * 3. 実装理由: 画面に表示されている部品だけを選択可能にし、描画位置とヒット判定を一致させるため
 *
 * @param doc 編集中プロジェクト
 * @param previewStateId プレビュー中ステートID（空文字はステート判定なし）
 * @returns 表示中コントロールの上書き適用済み複製配列（元の配列順を維持）
 */
export function resolveEditorControls(doc: VPadProject, previewStateId: string): ControlNode[] {
  const layerMap = new Map((doc.layers ?? []).map((l) => [l.id, l]));
  const state: Record<string, StatePrimitive> = {
    ...doc.initialState,
    ...(previewStateId ? { currentState: previewStateId } : {}),
  };
  return doc.controls
    .filter((c) => c.visible !== false)
    .filter((c) => isLayerShownInEditor(c.layerId ? layerMap.get(c.layerId) : undefined, previewStateId))
    .map((c) => applyPreviewOverrides(c, state));
}

/**
 * 1. 処理名: 編集時選択対象アクター抽出
 * 2. 処理概要: 非表示アクターおよびプレビューステートで表示されないアクターを除外する
 * 3. 実装理由: 画面に表示されているダミーアクターだけを選択可能にするため
 *
 * @param doc 編集中プロジェクト
 * @param previewStateId プレビュー中ステートID
 * @returns 表示中アクター配列
 */
export function getEditorSelectableActors(doc: VPadProject, previewStateId: string): ActorNode[] {
  return doc.actors.filter((a) => {
    if (a.visible === false) return false;
    if (a.visibleInStates?.length && previewStateId) return a.visibleInStates.includes(previewStateId);
    return true;
  });
}

/**
 * 1. 処理名: ドラッグ矩形正規化
 * 2. 処理概要: 始点と終点から幅・高さが正の矩形を生成する
 * 3. 実装理由: 左上以外の方向へドラッグした範囲選択でも同じ判定を行うため
 *
 * @param a 始点
 * @param b 終点
 * @returns 正規化済み矩形
 */
export function normalizeRect(a: Point2D, b: Point2D): RectBounds {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/**
 * 1. 処理名: 矩形交差判定
 * 2. 処理概要: 選択ボックスと範囲矩形が重なるかを判定する
 * 3. 実装理由: 範囲選択で一部でも重なる部品を選択対象にするため
 *
 * @param box 部品の選択ボックス
 * @param rect 範囲矩形
 * @returns 交差していれば true
 */
function intersects(box: SelectionBox, rect: RectBounds): boolean {
  return box.x <= rect.x + rect.w && box.x + box.w >= rect.x && box.y <= rect.y + rect.h && box.y + box.h >= rect.y;
}

/**
 * 1. 処理名: 矩形包含判定
 * 2. 処理概要: 選択ボックスが範囲矩形に完全に含まれるかを判定する
 * 3. 実装理由: 画面全体を覆う全面ジェスチャー領域が範囲選択へ常に混入しないようにするため
 *
 * @param box 部品の選択ボックス
 * @param rect 範囲矩形
 * @returns 完全に含まれていれば true
 */
function contains(box: SelectionBox, rect: RectBounds): boolean {
  return box.x >= rect.x && box.y >= rect.y && box.x + box.w <= rect.x + rect.w && box.y + box.h <= rect.y + rect.h;
}

/**
 * 1. 処理名: 範囲選択対象収集
 * 2. 処理概要: 範囲矩形と重なるコントロールを優先して返し、該当がなければ矩形内のアクターを返す
 * 3. 実装理由: ドラッグ矩形による複数選択と一括移動を実現するため
 *
 * @param rect 範囲矩形（論理座標）
 * @param controls 選択対象コントロール（表示中のみ）
 * @param actors 選択対象アクター（表示中のみ）
 * @param canvasWidth キャンバス幅
 * @param canvasHeight キャンバス高さ
 * @param usableArea 配置可能エリア矩形
 * @returns 選択結果（該当なしは null）
 */
export function collectItemsInRect(
  rect: RectBounds,
  controls: ControlNode[],
  actors: ActorNode[],
  canvasWidth: number,
  canvasHeight: number,
  usableArea?: RectBounds,
): RectSelectionResult | null {
  const controlIds = controls
    .filter((c) => !c.locked)
    .filter((c) => {
      const box = getControlBox(c, canvasWidth, canvasHeight, usableArea);
      return c.type === 'ui_gesture_zone' ? contains(box, rect) : intersects(box, rect);
    })
    .map((c) => c.id);
  if (controlIds.length > 0) return { kind: 'control', ids: controlIds };

  const actorIds = actors
    .filter((a) => !a.locked)
    .filter((a) => intersects({ x: a.x - 20, y: a.y - 20, w: 40, h: 40, isCircle: true }, rect))
    .map((a) => a.id);
  return actorIds.length > 0 ? { kind: 'actor', ids: actorIds } : null;
}
