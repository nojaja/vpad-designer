import { i18n, type SupportedLocale } from '../i18n/index.ts';
import { evaluateExpression } from './expressionEval.ts';
import {
  computeInventorySlotPositions,
  computeNotchRect,
  getUsableBounds,
  mirrorRectXInUsableArea,
  mirrorXInUsableArea,
  resolveHitSlop,
  resolveTouchArea,
  toAbsolutePosition,
} from './layout.ts';
import type { ActionBinding, ControlNode, RectBounds, StatePrimitive, UILayer, VPadProject } from './types.ts';

/**
 * 1. 処理名: 静的バリデーション重要度型
 * 2. 処理概要: Lint 指摘事項の重要度（error / warning / info）を定義する
 * 3. 実装理由: ブロッキング対象のエラーと警告・参考情報を明確に区別するため
 */
export type LintSeverity = 'error' | 'warning' | 'info';

/**
 * 1. 処理名: 静的バリデーションルールID型
 * 2. 処理概要: 実装されている11種類の静的チェックルール識別子を定義する
 * 3. 実装理由: テストやUI上でルール単位のフィルタリング・識別を行うため
 */
export type LintRuleId =
  | 'unreachable-state-override'
  | 'always-true-state-override'
  | 'redundant-state-condition'
  | 'unreachable-layer'
  | 'untriggered-state'
  | 'unused-state'
  | 'out-of-bounds'
  | 'safe-area-breach'
  | 'hud-clearance-overlap'
  | 'notch-overlap'
  | 'invalid-shape-dimensions'
  | 'holdable-action-mismatch'
  | 'control-overlap'
  | 'hitbox-overlap'
  | 'orphan-state-meta'
  | 'undefined-reference';

/**
 * 1. 処理名: 静的バリデーション指摘項目型
 * 2. 処理概要: 検知された設計矛盾のルールID・重要度・対象部品・発生条件・修正ヒントを保持する
 * 3. 実装理由: 設計者および実装エージェントが原因と対処法を即座に特定できるようにするため
 */
export interface LintIssue {
  ruleId: LintRuleId;
  severity: LintSeverity;
  controlId?: string;
  relatedControlIds?: string[];
  layerId?: string;
  condition?: string;
  message: string;
  hint: string;
}

/**
 * 1. 処理名: 静的バリデーション集計型
 * 2. 処理概要: 重要度別の件数とパス可否（error 0件）を保持する
 * 3. 実装理由: UIバッジ表示および設計書エクスポート時のブロック判定に利用するため
 */
export interface LintSummary {
  errorCount: number;
  warningCount: number;
  infoCount: number;
  passed: boolean;
}

/**
 * 1. 処理名: 静的バリデーションレポート型
 * 2. 処理概要: 指摘一覧と集計サマリーをまとめたバリデーション結果を表現する
 * 3. 実装理由: エディタ・エクスポート・CLI/テスト間で統一された結果オブジェクトを扱うため
 */
export interface LintReport {
  issues: LintIssue[];
  summary: LintSummary;
}

/**
 * 1. 処理名: 静的バリデーションオプション型
 * 2. 処理概要: 浮遊スティック touchArea 重複時の重要度など、ルール挙動の調整オプションを保持する
 * 3. 実装理由: ヒットテスト優先度規約に応じた柔軟な重要度設定を可能にするため
 */
export interface LintOptions {
  touchAreaOverlapSeverity?: LintSeverity;
  locale?: SupportedLocale;
}

let activeLintT: typeof i18n.t = i18n.t;

/**
 * 1. 処理名: Lint翻訳ヘルパー
 * 2. 処理概要: 現在の Lint 実行コンテキストに設定された言語の翻訳関数を呼び出す
 * 3. 実装理由: lintProject のオプション指定および i18n の現在言語に追従してメッセージを生成するため
 *
 * @returns 現在有効な翻訳関数
 */
function getLintT(): typeof i18n.t {
  return activeLintT;
}

/**
 * 1. 処理名: 状態評価環境型
 * 2. 処理概要: 直積展開された1通りの state 変数マップと near() 判定結果マップを保持する
 * 3. 実装理由: 任意の単一状態における可視性・オーバーライド・座標を再現するため
 */
interface StateEnv {
  state: Record<string, StatePrimitive>;
  nearValues: Record<string, boolean>;
}

/**
 * 1. 処理名: 幾何形状付き矩形型
 * 2. 処理概要: 部品の AABB（x, y, w, h）と円形判定・半径を保持する
 * 3. 実装理由: 円同士の衝突判定と矩形ベースの境界判定を同一構造で扱うため
 */
interface ControlGeometry {
  x: number;
  y: number;
  w: number;
  h: number;
  isCircle: boolean;
  r: number;
}

/**
 * 1. 処理名: 解決済みコントロール情報型
 * 2. 処理概要: ある状態環境下で表示される部品の最終形状・touchArea・zIndex を保持する
 * 3. 実装理由: 全状態組み合わせでの境界チェックと衝突判定を共通化するため
 */
interface LintResolvedControl {
  ctrl: ControlNode;
  box: ControlGeometry;
  touchArea?: RectBounds;
  zIndex: number;
}

const MAX_COMBINATIONS = 2048;
const EPSILON = 0.01;
const STATE_MUTATING_ACTIONS = new Set(['set_state', 'toggle_state', 'cycle_state']);
const RULE_UNREACHABLE: LintRuleId = 'unreachable-state-override';
const RULE_ALWAYS_TRUE_OVERRIDE: LintRuleId = 'always-true-state-override';
const RULE_REDUNDANT_STATE: LintRuleId = 'redundant-state-condition';
const RULE_UNREACHABLE_LAYER: LintRuleId = 'unreachable-layer';
const RULE_UNTRIGGERED_STATE: LintRuleId = 'untriggered-state';
const RULE_UNUSED_STATE: LintRuleId = 'unused-state';
const RULE_OOB: LintRuleId = 'out-of-bounds';
const RULE_SAFE_AREA_BREACH: LintRuleId = 'safe-area-breach';
const RULE_HUD: LintRuleId = 'hud-clearance-overlap';
const RULE_NOTCH: LintRuleId = 'notch-overlap';
const RULE_SHAPE: LintRuleId = 'invalid-shape-dimensions';
const RULE_HOLDABLE_MISMATCH: LintRuleId = 'holdable-action-mismatch';
const RULE_OVERLAP: LintRuleId = 'control-overlap';
const RULE_HITBOX_OVERLAP: LintRuleId = 'hitbox-overlap';
const RULE_UNDEF: LintRuleId = 'undefined-reference';

const BUILTIN_STATE_ACTIONS: Record<string, string> = {
  toggle_vehicle: 'inVehicle',
  toggle_pause: 'paused',
  open_options_menu: 'menuOpen',
  toggle_stealth: 'stealth',
  toggle_auto: 'autoMode',
  toggle_build_mode: 'buildMode',
};

const STATE_KEY_RE = /\bstate\.([a-zA-Z0-9_]+)/g;
const NEAR_CALL_RE = /near\(\s*['"]([^'"]+)['"]\s*,\s*([0-9]+(?:\.[0-9]+)?)\s*\)/g;
const STRING_CMP_RE = /\bstate\.([a-zA-Z0-9_]+)\s*(?:==|!=)\s*['"]([^'"]+)['"]/g;
const NUM_CMP_RE = /\bstate\.([a-zA-Z0-9_]+)\s*(?:==|!=|>=|<=|>|<)\s*(-?[0-9]+(?:\.[0-9]+)?)/g;

/**
 * 1. 処理名: near 呼び出しキー生成
 * 2. 処理概要: アクター種別と距離閾値から正規化キーを生成する
 * 3. 実装理由: 同一の near() 呼び出しを状態空間の1軸として一意に扱うため
 *
 * @param actorType 対象アクター種別
 * @param dist 距離閾値
 * @returns 正規化キー文字列
 */
function nearKey(actorType: string, dist: number): string {
  return `near:${actorType}:${dist}`;
}

/**
 * 1. 処理名: 表現内状態キー・候補値抽出
 * 2. 処理概要: 条件式文字列から state.* キー・比較リテラル・near() 呼び出しを収集する
 * 3. 実装理由: 状態組み合わせ直積に必要なドメイン値を漏れなく抽出するため
 *
 * @param expr 条件式文字列
 * @param stateKeys 状態キー収集先
 * @param valueHints 状態キーごとの候補値マップ
 * @param nearKeys near 呼び出しキー収集先
 * @returns なし
 */
function scanExpressionHints(
  expr: string | undefined,
  stateKeys: Set<string>,
  valueHints: Map<string, Set<StatePrimitive>>,
  nearKeys: Set<string>,
): void {
  if (!expr) return;
  for (const m of expr.matchAll(STATE_KEY_RE)) {
    stateKeys.add(m[1]);
  }
  for (const m of expr.matchAll(STRING_CMP_RE)) {
    addHintValue(valueHints, m[1], m[2]);
  }
  for (const m of expr.matchAll(NUM_CMP_RE)) {
    const num = Number(m[2]);
    addHintValue(valueHints, m[1], num);
    addHintValue(valueHints, m[1], num - 1);
    addHintValue(valueHints, m[1], num + 1);
  }
  for (const m of expr.matchAll(NEAR_CALL_RE)) {
    nearKeys.add(nearKey(m[1], Number(m[2])));
  }
}

/**
 * 1. 処理名: 候補値追加ヘルパー
 * 2. 処理概要: 指定キーの候補値セットへプリミティブ値を追加する
 * 3. 実装理由: scanExpressionHints 等の記述を簡潔にし複雑度を抑えるため
 *
 * @param map 候補値マップ
 * @param key 状態キー
 * @param value 候補値
 * @returns なし
 */
function addHintValue(map: Map<string, Set<StatePrimitive>>, key: string, value: StatePrimitive): void {
  let set = map.get(key);
  if (!set) {
    set = new Set<StatePrimitive>();
    map.set(key, set);
  }
  set.add(value);
}

/**
 * 1. 処理名: プリミティブ値抽出・候補追加ヘルパー
 * 2. 処理概要: 未知値がプリミティブ型であれば候補値マップへ追加する
 * 3. 実装理由: scanActionValueHints の認知的複雑度を10以下に抑えるため
 *
 * @param map 候補値マップ
 * @param key 状態キー
 * @param val 未知値
 * @returns なし
 */
function addPrimitiveHint(map: Map<string, Set<StatePrimitive>>, key: string, val: unknown): void {
  if (typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') {
    addHintValue(map, key, val);
  }
}

/**
 * 1. 処理名: アクション内候補値抽出
 * 2. 処理概要: set_state / cycle_state のパラメータから取りうる状態値を収集する
 * 3. 実装理由: 条件式に直接現れない選択肢も状態空間に含めるため
 *
 * @param binding アクション定義
 * @param valueHints 候補値マップ
 * @returns なし
 */
function scanActionValueHints(binding: ActionBinding | undefined, valueHints: Map<string, Set<StatePrimitive>>): void {
  if (!binding || !STATE_MUTATING_ACTIONS.has(binding.type)) return;
  const key = binding.params?.key;
  if (typeof key !== 'string' || key.length === 0) return;

  if (binding.type === 'set_state') {
    addPrimitiveHint(valueHints, key, binding.params?.value);
  } else if (binding.type === 'cycle_state' && Array.isArray(binding.params?.values)) {
    for (const v of binding.params.values) {
      addPrimitiveHint(valueHints, key, v);
    }
  }
}

/**
 * 1. 処理名: プロジェクト全体状態軸収集
 * 2. 処理概要: initialState・レイヤー・コントロールから全状態変数と候補値を収集する
 * 3. 実装理由: 全状態組み合わせの直積生成と未定義参照チェックの基盤を作るため
 *
 * @param project 対象プロジェクト
 * @returns 状態軸リストと near キー集合
 */
function collectProjectAxes(project: VPadProject): {
  stateDomains: Array<{ key: string; values: StatePrimitive[] }>;
  nearKeys: string[];
} {
  const referencedKeys = new Set<string>();
  const valueHints = new Map<string, Set<StatePrimitive>>();
  const nearKeys = new Set<string>();

  for (const st of project.stateMachine?.states ?? []) {
    addHintValue(valueHints, 'currentState', st.id);
  }

  for (const [k, v] of Object.entries(project.initialState)) {
    addHintValue(valueHints, k, v);
    if (typeof v === 'boolean') {
      addHintValue(valueHints, k, !v);
    }
  }

  for (const ctrl of project.controls) {
    scanControlExpressions(ctrl, referencedKeys, valueHints, nearKeys);
  }

  for (const key of referencedKeys) {
    if (!valueHints.has(key)) {
      addHintValue(valueHints, key, false);
      addHintValue(valueHints, key, true);
    }
  }

  const stateDomains = Array.from(valueHints.entries()).map(([key, set]) => ({
    key,
    values: Array.from(set),
  }));
  return { stateDomains, nearKeys: Array.from(nearKeys) };
}

/**
 * 1. 処理名: 単一コントロール式・アクション走査
 * 2. 処理概要: 1つの ControlNode 内の式とアクションから状態変数と候補値を抽出する
 * 3. 実装理由: collectProjectAxes の認知的複雑度を10以下に保つため
 *
 * @param ctrl コントロールノード
 * @param referencedKeys 参照キー収集先
 * @param valueHints 候補値マップ
 * @param nearKeys near キー収集先
 * @returns なし
 */
function scanControlExpressions(
  ctrl: ControlNode,
  referencedKeys: Set<string>,
  valueHints: Map<string, Set<StatePrimitive>>,
  nearKeys: Set<string>,
): void {
  scanExpressionHints(ctrl.visibleWhen, referencedKeys, valueHints, nearKeys);
  for (const rule of ctrl.stateOverrides ?? []) {
    scanExpressionHints(rule.when, referencedKeys, valueHints, nearKeys);
  }
  for (const binding of Object.values(ctrl.actions ?? {})) {
    scanActionValueHints(binding, valueHints);
  }
  for (const item of ctrl.behavior?.menuItems ?? []) {
    scanActionValueHints(item.action, valueHints);
  }
  if (ctrl.transform.mirrorOnLeftHanded) {
    referencedKeys.add('leftHanded');
  }
}

/**
 * 1. 処理名: 単一状態軸直積展開ヘルパー
 * 2. 処理概要: 既存の状態環境配列に1つの状態変数ドメインを掛け合わせる
 * 3. 実装理由: expandStateEnvs の認知的複雑度を10以下に抑えるため
 *
 * @param envs 現在の状態環境配列
 * @param key 状態キー
 * @param values 取りうる値配列
 * @returns 展開後の状態環境配列
 */
function expandSingleStateAxis(envs: StateEnv[], key: string, values: StatePrimitive[]): StateEnv[] {
  if (values.length <= 1 && envs[0]?.state[key] === values[0]) {
    return envs;
  }
  const next: StateEnv[] = [];
  for (const env of envs) {
    for (const val of values) {
      next.push({ state: { ...env.state, [key]: val }, nearValues: env.nearValues });
      if (next.length >= MAX_COMBINATIONS) return next;
    }
  }
  return next;
}

/**
 * 1. 処理名: 単一near軸直積展開ヘルパー
 * 2. 処理概要: 既存の状態環境配列に1つの near() 真偽軸を掛け合わせる
 * 3. 実装理由: expandStateEnvs の認知的複雑度を10以下に抑えるため
 *
 * @param envs 現在の状態環境配列
 * @param nearAxisKey near 呼び出しキー
 * @returns 展開後の状態環境配列
 */
function expandSingleNearAxis(envs: StateEnv[], nearAxisKey: string): StateEnv[] {
  const next: StateEnv[] = [];
  for (const env of envs) {
    for (const flag of [false, true]) {
      next.push({ state: env.state, nearValues: { ...env.nearValues, [nearAxisKey]: flag } });
      if (next.length >= MAX_COMBINATIONS) return next;
    }
  }
  return next;
}

/**
 * 1. 処理名: 状態環境直積展開
 * 2. 処理概要: 状態ドメイン配列と near 軸から全組み合わせ（上限 MAX_COMBINATIONS）を生成する
 * 3. 実装理由: 初期状態以外の全バリエーションでの境界・重複・到達可能性を網羅検証するため
 *
 * @param stateDomains 状態変数ドメイン配列
 * @param nearKeys near 呼び出しキー配列
 * @param initialState 初期状態フォールバック
 * @returns 展開された状態環境配列
 */
function expandStateEnvs(
  stateDomains: Array<{ key: string; values: StatePrimitive[] }>,
  nearKeys: string[],
  initialState: Record<string, StatePrimitive>,
): StateEnv[] {
  let envs: StateEnv[] = [{ state: { ...initialState }, nearValues: {} }];
  for (const domain of stateDomains) {
    envs = expandSingleStateAxis(envs, domain.key, domain.values);
  }
  for (const nk of nearKeys) {
    envs = expandSingleNearAxis(envs, nk);
  }
  return envs;
}

/**
 * 1. 処理名: 安全条件式評価ヘルパー
 * 2. 処理概要: StateEnv 上で条件式を評価し、構文エラー時は false を返す
 * 3. 実装理由: 不正な式が混入してもバリデータ自体がクラッシュしないようにするため
 *
 * @param expr 条件式文字列
 * @param env 状態環境
 * @returns 評価結果
 */
function safeEvalExpr(expr: string, env: StateEnv): boolean {
  try {
    return evaluateExpression(expr, {
      state: env.state,
      player: {},
      nearChecker: (actorType, dist) => Boolean(env.nearValues[nearKey(actorType, dist)]),
    });
  } catch {
    return false;
  }
}

/**
 * 1. 処理名: ドットパス上書きヘルパー
 * 2. 処理概要: stateOverrides.patch のドット区切りキーをオブジェクトへ反映する
 * 3. 実装理由: ランタイムの applyOverrides と同一のオーバーライド挙動を再現するため
 *
 * @param target 更新対象オブジェクト
 * @param dotPath ドット区切りパス
 * @param value 設定値
 * @returns なし
 */
function applyDotPath(target: Record<string, unknown>, dotPath: string, value: unknown): void {
  const parts = dotPath.split('.');
  let current: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i];
    if (typeof current[key] !== 'object' || current[key] === null) {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }
  current[parts[parts.length - 1]] = value;
}

/**
 * 1. 処理名: コントロール幾何形状算出
 * 2. 処理概要: 絶対座標解決済みの ControlNode からバウンディングボックスと円形情報を求める
 * 3. 実装理由: 画面外判定・HUD重なり判定・部品重複判定を同一の幾何基準で行うため
 *
 * @param ctrl 絶対座標解決済みコントロール
 * @returns 幾何形状
 */
function computeControlGeometry(ctrl: ControlNode): ControlGeometry {
  const { x, y, r = 34, w, h } = ctrl.transform;
  if (ctrl.type === 'ui_inventory_slots') {
    const geom = computeInventorySlotPositions(ctrl.behavior, x, y, 0, w, h);
    return { x: geom.bounds.x, y: geom.bounds.y, w: geom.bounds.w, h: geom.bounds.h, isCircle: false, r: 0 };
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
  return { x: x - bw / 2, y: y - bh / 2, w: bw, h: bh, isCircle: !isRect, r };
}

/**
 * 1. 処理名: コントロール上書き適用ヘルパー
 * 2. 処理概要: 指定環境で条件を満たす stateOverrides を複製コントロールへ適用する
 * 3. 実装理由: resolveControlInEnv の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl 複製済みコントロール
 * @param env 状態環境
 * @returns なし
 */
function applyMatchingOverrides(ctrl: ControlNode, env: StateEnv): void {
  for (const rule of ctrl.stateOverrides ?? []) {
    if (!safeEvalExpr(rule.when, env)) continue;
    for (const [dotPath, value] of Object.entries(rule.patch)) {
      applyDotPath(ctrl as unknown as Record<string, unknown>, dotPath, value);
    }
  }
}

/**
 * 1. 処理名: 状態環境下コントロール表示判定
 * 2. 処理概要: 部品自身の visible / visibleWhen および所属レイヤーの visibleWhen を評価する
 * 3. 実装理由: resolveControlInEnv の分岐を簡潔に保つため
 *
 * @param rawCtrl 元コントロール
 * @param layerMap レイヤーIDマップ
 * @param env 状態環境
 * @returns 表示される場合 true
 */
function isVisibleInEnv(rawCtrl: ControlNode, layerMap: Map<string, UILayer>, env: StateEnv): boolean {
  if (rawCtrl.visible === false) return false;
  const layer = rawCtrl.layerId ? layerMap.get(rawCtrl.layerId) : undefined;
  const curState = typeof env.state.currentState === 'string' ? env.state.currentState : undefined;
  if (layer?.visibleInStates?.length && curState && !layer.visibleInStates.includes(curState)) return false;
  if (rawCtrl.visibleWhen && !safeEvalExpr(rawCtrl.visibleWhen, env)) return false;
  return true;
}

/**
 * 1. 処理名: 状態環境下コントロール解決
 * 2. 処理概要: 指定された StateEnv における表示可否・オーバーライド・絶対座標・左利き反転を適用する
 * 3. 実装理由: 全状態組み合わせでの配置シミュレーションを正確に行うため
 *
 * @param rawCtrl 元コントロール
 * @param layerMap レイヤーIDマップ
 * @param env 状態環境
 * @param width キャンバス幅
 * @param height キャンバス高さ
 * @param usableArea 配置可能エリア矩形
 * @returns 解決済みコントロール情報（非表示時は null）
 */
function resolveControlInEnv(
  rawCtrl: ControlNode,
  layerMap: Map<string, UILayer>,
  env: StateEnv,
  width: number,
  height: number,
  usableArea?: RectBounds,
): LintResolvedControl | null {
  if (!isVisibleInEnv(rawCtrl, layerMap, env)) return null;

  const ctrl = JSON.parse(JSON.stringify(rawCtrl)) as ControlNode;
  applyMatchingOverrides(ctrl, env);

  const area = usableArea ?? { x: 0, y: 0, w: width, h: height };
  const abs = toAbsolutePosition(ctrl.transform.x, ctrl.transform.y, ctrl.layer, width, height, area);
  ctrl.transform.x = abs.x;
  ctrl.transform.y = abs.y;
  const usesTouchArea = ctrl.type !== 'ui_move_stick' || Boolean(ctrl.behavior?.floating);
  let touchArea =
    usesTouchArea && ctrl.behavior?.touchArea
      ? resolveTouchArea(ctrl.behavior.touchArea, ctrl.layer, width, height, area)
      : undefined;

  if (env.state.leftHanded && ctrl.transform.mirrorOnLeftHanded) {
    ctrl.transform.x = mirrorXInUsableArea(ctrl.transform.x, area);
    if (touchArea) {
      touchArea = { ...touchArea, x: mirrorRectXInUsableArea(touchArea.x, touchArea.w, area) };
    }
  }

  return {
    ctrl,
    box: computeControlGeometry(ctrl),
    touchArea,
    zIndex: ctrl.zIndex ?? 0,
  };
}

/**
 * 1. 処理名: 状態条件文字列表現生成
 * 2. 処理概要: StateEnv の主要差分または状態値リストを読みやすい条件文字列へ整形する
 * 3. 実装理由: エラー報告にどの状態組み合わせで発生したかを明示するため
 *
 * @param env 状態環境
 * @param initialState 初期状態
 * @returns 条件説明文字列
 */
/**
 * 1. 処理名: 発生条件スナップショット型
 * 2. 処理概要: 単一状態の差分条件文字列と全状態変数の文字列表現配列を保持する
 * 3. 実装理由: 複数状態で同一指摘が発生した際に初期値を含む共通条件の積集合を算出するため
 */
interface CondSnapshot {
  diffCond: string;
  fullEntries: string[];
}

/**
 * 1. 処理名: 状態条件スナップショット生成
 * 2. 処理概要: StateEnv の差分条件と全変数エントリ配列を生成する
 * 3. 実装理由: 単一状態時の簡潔な表示と複数状態時の共通条件積集合表示を両立するため
 *
 * @param env 状態環境
 * @param initialState 初期状態
 * @returns 発生条件スナップショット
 */
function formatEnvCondition(env: StateEnv, initialState: Record<string, StatePrimitive>): CondSnapshot {
  const diffs: string[] = [];
  const fullEntries: string[] = [];
  for (const [k, v] of Object.entries(env.state)) {
    const entry = `state.${k}=${JSON.stringify(v)}`;
    fullEntries.push(entry);
    if (initialState[k] !== v) {
      diffs.push(entry);
    }
  }
  for (const [k, v] of Object.entries(env.nearValues)) {
    const entry = `${k}=${String(v)}`;
    fullEntries.push(entry);
    if (v) diffs.push(entry);
  }
  return {
    diffCond: diffs.length > 0 ? diffs.join(', ') : '初期状態',
    fullEntries,
  };
}

/**
 * 1. 処理名: 矩形重なりピクセル量算出
 * 2. 処理概要: 2つの矩形が面積を持って重なっている場合の最小重なり幅（px）を返す
 * 3. 実装理由: 境界接線の誤検知を防ぎつつ、Lintメッセージにおおよその重複量（px）を出力するため
 *
 * @param a 矩形A
 * @param b 矩形B
 * @returns 重なり量（px、重なっていない場合は 0）
 */
function computeRectOverlapPx(a: RectBounds, b: RectBounds): number {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (ox <= EPSILON || oy <= EPSILON) return 0;
  return Math.max(1, Math.round(Math.min(ox, oy)));
}

/**
 * 1. 処理名: 矩形交差判定
 * 2. 処理概要: 2つの矩形が面積を持って重なっているかを判定する
 * 3. 実装理由: HUD領域との交差判定など真偽値のみ必要な箇所を簡潔に保つため
 *
 * @param a 矩形A
 * @param b 矩形B
 * @returns 重なっていれば true
 */
function rectsOverlap(a: RectBounds, b: RectBounds): boolean {
  return computeRectOverlapPx(a, b) > 0;
}

/**
 * 1. 処理名: 円と矩形の重なりピクセル量算出
 * 2. 処理概要: 円の中心から矩形上の最近接点までの距離と半径の差から重複量（px）を算出する
 * 3. 実装理由: 円形ボタンと矩形・インベントリスロット間の衝突をAABB角誤検知なしで正確に判定するため
 *
 * @param circle 円形幾何形状
 * @param rect 矩形幾何形状
 * @returns 重複量（px、重なっていない場合は 0）
 */
function computeCircleRectOverlapPx(circle: ControlGeometry, rect: ControlGeometry): number {
  const cx = circle.x + circle.w / 2;
  const cy = circle.y + circle.h / 2;
  const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  const diff = circle.r - Math.hypot(cx - closestX, cy - closestY);
  return diff <= EPSILON ? 0 : Math.max(1, Math.round(diff));
}

/**
 * 1. 処理名: コントロール本体衝突量算出
 * 2. 処理概要: 2つの解決済みコントロール本体（円・矩形）が重なっている場合の重複量（px）を算出する
 * 3. 実装理由: 円形ボタン同士・円と矩形の角領域による誤検知を防ぎつつ重なり量を報告するため
 *
 * @param a 幾何形状A
 * @param b 幾何形状B
 * @returns 重複量（px、重なっていない場合は 0）
 */
function computeBodyOverlapPx(a: ControlGeometry, b: ControlGeometry): number {
  if (a.isCircle && b.isCircle) {
    const cxA = a.x + a.w / 2;
    const cyA = a.y + a.h / 2;
    const cxB = b.x + b.w / 2;
    const cyB = b.y + b.h / 2;
    const diff = a.r + b.r - Math.hypot(cxA - cxB, cyA - cyB);
    return diff <= EPSILON ? 0 : Math.max(1, Math.round(diff));
  }
  if (a.isCircle) return computeCircleRectOverlapPx(a, b);
  if (b.isCircle) return computeCircleRectOverlapPx(b, a);
  return computeRectOverlapPx(a, b);
}

/**
 * 1. 処理名: ルール到達可能性判定ヘルパー
 * 2. 処理概要: 局所状態環境のいずれかで部品表示条件と上書き条件が同時に成立するか判定する
 * 3. 実装理由: checkUnreachableOverrides の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl 対象コントロール
 * @param layer 所属レイヤー
 * @param ruleWhen 上書き条件式
 * @param localEnvs 局所状態環境配列
 * @returns 到達可能であれば true
 */
/**
 * 1. 処理名: レイヤーステート一致判定ヘルパー
 * 2. 処理概要: 状態環境内の currentState がレイヤーの visibleInStates に含まれるか判定する
 * 3. 実装理由: isRuleReachable と isRuleAlwaysTrue の複雑度を抑え一貫したステート判定を行うため
 *
 * @param layer 対象レイヤー
 * @param env 状態環境
 * @returns 一致する場合 true
 */
function isLayerStateMatched(layer: UILayer | undefined, env: StateEnv): boolean {
  if (!layer?.visibleInStates?.length) return true;
  const curState = typeof env.state.currentState === 'string' ? env.state.currentState : undefined;
  return !curState || layer.visibleInStates.includes(curState);
}

/**
 * 1. 処理名: ルール到達可能性判定ヘルパー
 * 2. 処理概要: 局所状態環境のいずれかで部品表示条件と上書き条件が同時に成立するか判定する
 * 3. 実装理由: checkUnreachableOverrides の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl 対象コントロール
 * @param layer 所属レイヤー
 * @param ruleWhen 上書き条件式
 * @param localEnvs 局所状態環境配列
 * @returns 到達可能であれば true
 */
function isRuleReachable(
  ctrl: ControlNode,
  layer: UILayer | undefined,
  ruleWhen: string,
  localEnvs: StateEnv[],
): boolean {
  return localEnvs.some((env) => {
    if (!isLayerStateMatched(layer, env)) return false;
    if (ctrl.visibleWhen && !safeEvalExpr(ctrl.visibleWhen, env)) return false;
    return safeEvalExpr(ruleWhen, env);
  });
}

/**
 * 1. 処理名: ルール恒真判定ヘルパー
 * 2. 処理概要: 表示可能な全状態環境において stateOverrides の条件式が常に真となるか判定する
 * 3. 実装理由: ベース定義が常に上書きされ死んでいる冗長ルールを info として検知するため
 *
 * @param ctrl 対象コントロール
 * @param layer 所属レイヤー
 * @param ruleWhen 上書き条件式
 * @param localEnvs 局所状態環境配列
 * @returns 表示可能環境が1つ以上あり、すべてで真であれば true
 */
function isRuleAlwaysTrue(
  ctrl: ControlNode,
  layer: UILayer | undefined,
  ruleWhen: string,
  localEnvs: StateEnv[],
): boolean {
  let visibleCount = 0;
  for (const env of localEnvs) {
    if (!isLayerStateMatched(layer, env)) continue;
    if (ctrl.visibleWhen && !safeEvalExpr(ctrl.visibleWhen, env)) continue;
    visibleCount += 1;
    if (!safeEvalExpr(ruleWhen, env)) return false;
  }
  return visibleCount > 0;
}

/**
 * 1. 処理名: レイヤーステート制約下の恒真判定ヘルパー
 * 2. 処理概要: 所属レイヤーの visibleInStates が限定されており、その下で条件式が常に真となるか判定する
 * 3. 実装理由: レイヤーで既に絞られているステートを stateOverrides で重複判定する冗長ルールを検知するため
 *
 * @param layer 所属レイヤー
 * @param ruleWhen 上書き条件式
 * @param localEnvs 局所状態環境配列
 * @returns レイヤー制約下で恒真であれば true
 */
function isRedundantStateCondition(layer: UILayer | undefined, ruleWhen: string, localEnvs: StateEnv[]): boolean {
  if (!layer?.visibleInStates?.length || !/\bstate\.currentState\b/.test(ruleWhen)) {
    return false;
  }
  let matchedCount = 0;
  for (const env of localEnvs) {
    if (!isLayerStateMatched(layer, env)) continue;
    matchedCount += 1;
    if (!safeEvalExpr(ruleWhen, env)) return false;
  }
  return matchedCount > 0;
}

/**
 * 1. 処理名: 単一部品到達不能オーバーライド検査
 * 2. 処理概要: 1つの部品の stateOverrides を走査し到達不能ルール・恒真ルール・冗長ステート条件を指摘配列へ追加する
 * 3. 実装理由: checkUnreachableOverrides の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl 対象コントロール
 * @param layer 所属レイヤー
 * @param initialState 初期状態
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkSingleControlOverrides(
  ctrl: ControlNode,
  layer: UILayer | undefined,
  initialState: Record<string, StatePrimitive>,
  issues: LintIssue[],
): void {
  const lt = getLintT();
  const localEnvs = buildLocalEnvsForControl(ctrl, layer, initialState);
  const hint = layer?.visibleInStates?.length
    ? lt('linter.override.unreachableHintLayer', { states: layer.visibleInStates.join(', ') })
    : lt('linter.override.unreachableHintVisibleWhen');

  for (const rule of ctrl.stateOverrides ?? []) {
    if (!isRuleReachable(ctrl, layer, rule.when, localEnvs)) {
      issues.push({
        ruleId: RULE_UNREACHABLE,
        severity: 'warning',
        controlId: ctrl.id,
        condition: rule.when,
        message: lt('linter.override.unreachableMessage', { controlId: ctrl.id, when: rule.when }),
        hint,
      });
      continue;
    }
    if (isRedundantStateCondition(layer, rule.when, localEnvs)) {
      issues.push({
        ruleId: RULE_REDUNDANT_STATE,
        severity: 'info',
        controlId: ctrl.id,
        condition: rule.when,
        message: lt('linter.override.redundantStateMessage', {
          controlId: ctrl.id,
          when: rule.when,
          layerId: layer?.id ?? '',
        }),
        hint: lt('linter.override.redundantStateHint'),
      });
    }
    if (isRuleAlwaysTrue(ctrl, layer, rule.when, localEnvs)) {
      issues.push({
        ruleId: RULE_ALWAYS_TRUE_OVERRIDE,
        severity: 'info',
        controlId: ctrl.id,
        condition: rule.when,
        message: lt('linter.override.alwaysTrueMessage', { controlId: ctrl.id, when: rule.when }),
        hint: lt('linter.override.alwaysTrueHint'),
      });
    }
  }
}

/**
 * 1. 処理名: ルール1 到達不能な stateOverrides 検知
 * 2. 処理概要: 部品および所属レイヤーの表示条件と矛盾し絶対に成立しない stateOverrides を抽出する
 * 3. 実装理由: 発火し得ないデッドルールによる設計書とランタイムの齟齬を防ぐため
 *
 * @param project 対象プロジェクト
 * @param layerMap レイヤーIDマップ
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkUnreachableOverrides(project: VPadProject, layerMap: Map<string, UILayer>, issues: LintIssue[]): void {
  for (const ctrl of project.controls) {
    if (ctrl.visible === false || !ctrl.stateOverrides?.length) continue;
    const layer = ctrl.layerId ? layerMap.get(ctrl.layerId) : undefined;
    checkSingleControlOverrides(ctrl, layer, project.initialState, issues);
  }
}

/**
 * 1. 処理名: 単一部品向け局所状態環境構築
 * 2. 処理概要: 1つの部品とそのレイヤーが参照する変数のみに絞った直積環境を生成する
 * 3. 実装理由: プロジェクト全体の変数数に左右されず正確に到達可能性を判定するため
 *
 * @param ctrl 対象コントロール
 * @param layer 所属レイヤー
 * @param initialState 初期状態
 * @returns 局所状態環境配列
 */
function buildLocalEnvsForControl(
  ctrl: ControlNode,
  layer: UILayer | undefined,
  initialState: Record<string, StatePrimitive>,
): StateEnv[] {
  const keys = new Set<string>();
  const hints = new Map<string, Set<StatePrimitive>>();
  const nearKeys = new Set<string>();

  for (const sid of layer?.visibleInStates ?? []) {
    addHintValue(hints, 'currentState', sid);
  }
  scanExpressionHints(ctrl.visibleWhen, keys, hints, nearKeys);
  for (const rule of ctrl.stateOverrides ?? []) {
    scanExpressionHints(rule.when, keys, hints, nearKeys);
  }

  for (const key of keys) {
    const initVal = initialState[key];
    if (initVal !== undefined) {
      addHintValue(hints, key, initVal);
      if (typeof initVal === 'boolean') addHintValue(hints, key, !initVal);
    } else if (!hints.has(key)) {
      addHintValue(hints, key, false);
      addHintValue(hints, key, true);
    }
  }

  const domains = Array.from(hints.entries()).map(([key, set]) => ({ key, values: Array.from(set) }));
  return expandStateEnvs(domains, Array.from(nearKeys), initialState);
}

/**
 * 1. 処理名: 境界・HUD干渉収集結果型
 * 2. 処理概要: 状態組み合わせ走査中に集約する境界外・HUD干渉マップ群をまとめる
 * 3. 実装理由: checkBoundsAndHud から単一部品評価ヘルパーへ引数を簡潔に渡すため
 */
interface BoundsHudCollectors {
  oobCanvasMap: Map<string, CondSnapshot[]>;
  oobSafeMap: Map<string, CondSnapshot[]>;
  hudMap: Map<string, { zoneIdx: number; conds: CondSnapshot[] }>;
  notchMap: Map<string, CondSnapshot[]>;
}

/**
 * 1. 処理名: 矩形領域はみ出し判定ヘルパー
 * 2. 処理概要: 部品矩形が指定された境界（left/top/right/bottom）の外に出ていないか判定する
 * 3. 実装理由: キャンバス外とセーフエリア外の判定ロジックを共通化し複雑度を下げるため
 *
 * @param box 部品矩形
 * @param minX 左端許容値
 * @param minY 上端許容値
 * @param maxX 右端許容値
 * @param maxY 下端許容値
 * @returns はみ出していれば true
 */
function isOutsideRect(box: RectBounds, minX: number, minY: number, maxX: number, maxY: number): boolean {
  return (
    box.x < minX - EPSILON || box.y < minY - EPSILON || box.x + box.w > maxX + EPSILON || box.y + box.h > maxY + EPSILON
  );
}

/**
 * 1. 処理名: 単一部品境界・HUD評価ヘルパー
 * 2. 処理概要: 1つの環境・1つのコントロールに対してキャンバス外・セーフエリア外・HUD干渉を判定する
 * 3. 実装理由: checkBoundsAndHud の認知的複雑度を10以下に抑えるため
 *
 * @param rawCtrl 対象コントロール
 * @param env 状態環境
 * @param cond 発生条件文字列
 * @param project プロジェクト設定
 * @param layerMap レイヤーIDマップ
 * @param collectors 収集先マップ群
 * @returns なし
 */
/**
 * 1. 処理名: 単一部品HUD干渉判定ヘルパー
 * 2. 処理概要: ignoreHudClearance 未設定の部品が hudClearanceZones と重なっているか判定する
 * 3. 実装理由: evaluateControlBoundsInEnv の認知的複雑度を10以下に抑えるため
 *
 * @param rawCtrl 対象コントロール
 * @param box 解決済み矩形
 * @param hudClearanceZones HUD非干渉領域配列
 * @param cond 発生条件文字列
 * @param hudMap HUD干渉記録マップ
 * @returns なし
 */
function checkHudOverlapInEnv(
  rawCtrl: ControlNode,
  box: RectBounds,
  hudClearanceZones: RectBounds[],
  cond: CondSnapshot,
  hudMap: Map<string, { zoneIdx: number; conds: CondSnapshot[] }>,
): void {
  if (rawCtrl.ignoreHudClearance || rawCtrl.type === 'ui_hud') return;
  const hitIdx = hudClearanceZones.findIndex((z) => rectsOverlap(box, z));
  if (hitIdx >= 0) {
    recordHudHit(hudMap, rawCtrl.id, hitIdx, cond);
  }
}

/**
 * 1. 処理名: 単一部品境界・HUD評価ヘルパー
 * 2. 処理概要: 1つの環境・1つのコントロールに対してキャンバス外・セーフエリア外・HUD干渉を判定する
 * 3. 実装理由: checkBoundsAndHud の認知的複雑度を10以下に抑えるため
 *
 * @param rawCtrl 対象コントロール
 * @param env 状態環境
 * @param cond 発生条件文字列
 * @param project プロジェクト設定
 * @param layerMap レイヤーIDマップ
 * @param collectors 収集先マップ群
 * @returns なし
 */
function evaluateControlBoundsInEnv(
  rawCtrl: ControlNode,
  env: StateEnv,
  cond: CondSnapshot,
  project: VPadProject,
  layerMap: Map<string, UILayer>,
  collectors: BoundsHudCollectors,
): void {
  const { width: w, height: h, safeArea, hudClearanceZones, orientation, notchPolicy } = project.canvas;
  const usable = getUsableBounds(w, h, orientation, notchPolicy);
  const resolved = resolveControlInEnv(rawCtrl, layerMap, env, w, h, usable);
  if (!resolved) return;

  const box = resolved.box;
  if (isOutsideRect(box, 0, 0, w, h)) {
    pushCondition(collectors.oobCanvasMap, rawCtrl.id, cond);
  } else if (isOutsideRect(box, safeArea.left, safeArea.top, w - safeArea.right, h - safeArea.bottom)) {
    pushCondition(collectors.oobSafeMap, rawCtrl.id, cond);
  }

  checkHudOverlapInEnv(rawCtrl, box, hudClearanceZones, cond, collectors.hudMap);
  if (project.canvas.notchPolicy !== 'include' && rawCtrl.type !== 'ui_hud' && rawCtrl.type !== 'ui_gesture_zone') {
    const notch = computeNotchRect(w, h, project.canvas.orientation);
    const notchGeom: ControlGeometry = { ...notch, isCircle: false, r: 0 };
    if (computeBodyOverlapPx(box, notchGeom) > 0) {
      pushCondition(collectors.notchMap, rawCtrl.id, cond);
    }
  }
}

/**
 * 1. 処理名: ルール2・3 画面外およびHUD領域干渉検知
 * 2. 処理概要: 全状態組み合わせにおいてキャンバス外・セーフエリア外・HUD禁止領域への侵入を集約検知する
 * 3. 実装理由: layoutVariant や左利き反転時のみ発生するレイアウト破綻を網羅検知するため
 *
 * @param project 対象プロジェクト
 * @param envs 状態環境配列
 * @param layerMap レイヤーIDマップ
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkBoundsAndHud(
  project: VPadProject,
  envs: StateEnv[],
  layerMap: Map<string, UILayer>,
  issues: LintIssue[],
): void {
  const collectors: BoundsHudCollectors = {
    oobCanvasMap: new Map<string, CondSnapshot[]>(),
    oobSafeMap: new Map<string, CondSnapshot[]>(),
    hudMap: new Map<string, { zoneIdx: number; conds: CondSnapshot[] }>(),
    notchMap: new Map<string, CondSnapshot[]>(),
  };

  for (const env of envs) {
    const cond = formatEnvCondition(env, project.initialState);
    for (const rawCtrl of project.controls) {
      evaluateControlBoundsInEnv(rawCtrl, env, cond, project, layerMap, collectors);
    }
  }

  const lt = getLintT();
  emitBoundsIssues(
    collectors.oobCanvasMap,
    RULE_OOB,
    'error',
    lt('linter.bounds.canvas'),
    lt('linter.bounds.canvasHint'),
    issues,
  );
  emitBoundsIssues(
    collectors.oobSafeMap,
    RULE_SAFE_AREA_BREACH,
    'warning',
    lt('linter.bounds.safeArea'),
    lt('linter.bounds.safeAreaHint'),
    issues,
  );
  emitHudIssues(collectors.hudMap, issues);
  emitBoundsIssues(
    collectors.notchMap,
    RULE_NOTCH,
    'warning',
    lt('linter.bounds.notch'),
    lt('linter.bounds.notchHint'),
    issues,
  );
}

/**
 * 1. 処理名: 条件文字列マップ追加ヘルパー
 * 2. 処理概要: コントロールIDをキーに発生条件文字列を重複なく追加する
 * 3. 実装理由: 同一原因の複数状態での重複指摘を1件に集約するため
 *
 * @param map 収集先マップ
 * @param id コントロールID
 * @param cond 発生条件文字列
 * @returns なし
 */
function pushCondition(map: Map<string, CondSnapshot[]>, id: string, cond: CondSnapshot): void {
  const list = map.get(id) ?? [];
  if (!list.some((item) => item.diffCond === cond.diffCond)) list.push(cond);
  map.set(id, list);
}

/**
 * 1. 処理名: HUD干渉記録ヘルパー
 * 2. 処理概要: HUD非干渉領域と重なった部品IDとゾーン番号・条件を記録する
 * 3. 実装理由: checkBoundsAndHud の認知的複雑度を10以下に抑えるため
 *
 * @param map 記録先マップ
 * @param id コントロールID
 * @param zoneIdx 干渉したゾーンの0始まりインデックス
 * @param cond 発生条件文字列
 * @returns なし
 */
function recordHudHit(
  map: Map<string, { zoneIdx: number; conds: CondSnapshot[] }>,
  id: string,
  zoneIdx: number,
  cond: CondSnapshot,
): void {
  const existing = map.get(id);
  if (!existing) {
    map.set(id, { zoneIdx, conds: [cond] });
    return;
  }
  if (!existing.conds.some((item) => item.diffCond === cond.diffCond)) existing.conds.push(cond);
}

/**
 * 1. 処理名: 境界はみ出し指摘出力ヘルパー
 * 2. 処理概要: 収集された境界外マップから LintIssue を生成して追加する
 * 3. 実装理由: 画面外エラーとセーフエリア外警告の生成処理を共通化するため
 *
 * @param map 条件マップ
 * @param ruleId ルールID
 * @param severity 重要度
 * @param label 領域ラベル
 * @param hint 修正ヒント
 * @param issues 出力先配列
 * @returns なし
 */
function emitBoundsIssues(
  map: Map<string, CondSnapshot[]>,
  ruleId: LintRuleId,
  severity: LintSeverity,
  label: string,
  hint: string,
  issues: LintIssue[],
): void {
  const lt = getLintT();
  for (const [controlId, conds] of map.entries()) {
    issues.push({
      ruleId,
      severity,
      controlId,
      condition: formatCondSummary(conds),
      message: lt('linter.bounds.message', { controlId, label }),
      hint,
    });
  }
}

/**
 * 1. 処理名: HUD干渉指摘出力ヘルパー
 * 2. 処理概要: 収集された HUD 干渉マップから LintIssue を生成して追加する
 * 3. 実装理由: checkBoundsAndHud の複雑度を低く保つため
 *
 * @param map HUD干渉マップ
 * @param issues 出力先配列
 * @returns なし
 */
function emitHudIssues(map: Map<string, { zoneIdx: number; conds: CondSnapshot[] }>, issues: LintIssue[]): void {
  const lt = getLintT();
  for (const [controlId, entry] of map.entries()) {
    issues.push({
      ruleId: RULE_HUD,
      severity: 'warning',
      controlId,
      condition: formatCondSummary(entry.conds),
      message: lt('linter.hud.message', { controlId, zone: entry.zoneIdx + 1 }),
      hint: lt('linter.hud.hint'),
    });
  }
}

/**
 * 1. 処理名: 発生条件サマリー整形
 * 2. 処理概要: 単一条件は差分表記、複数条件は全状態に共通する変数値（積集合）と他状態数を出力する
 * 3. 実装理由: 初期値側の変数（例: layoutVariant="tablet"）を含む共通制約を省略せず明示するため
 *
 * @param conds 条件スナップショット配列
 * @returns 整形済み条件文字列
 */
function formatCondSummary(conds: CondSnapshot[]): string {
  const lt = getLintT();
  if (conds.length === 0) return lt('linter.cond.initialState');
  if (conds.length === 1) return conds[0].diffCond;
  const common = conds[0].fullEntries.filter((entry) => conds.every((c) => c.fullEntries.includes(entry)));
  const head = common.length > 0 ? common.join(', ') : conds[0].diffCond;
  return lt('linter.cond.otherStates', { head, count: conds.length - 1 });
}

/**
 * 1. 処理名: ルール4 shapeとサイズ属性不整合検知
 * 2. 処理概要: shape (circle/rect/pill) に必要な r / knobR / w / h の欠損・矛盾を検証する
 * 3. 実装理由: ランタイム描画時の意図しないフォールバックやサイズ破綻を防ぐため
 *
 * @param project 対象プロジェクト
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkShapeDimensions(project: VPadProject, issues: LintIssue[]): void {
  const lt = getLintT();
  for (const ctrl of project.controls) {
    if (ctrl.type === 'ui_inventory_slots') continue;
    const shape = ctrl.appearance.shape ?? 'circle';
    const { r, knobR, w, h } = ctrl.transform;

    if (shape === 'circle') {
      checkCircleDimensions(ctrl, r, knobR, issues);
    } else if (shape === 'rect' || shape === 'pill') {
      if (typeof w !== 'number' || w <= 0 || typeof h !== 'number' || h <= 0) {
        issues.push({
          ruleId: RULE_SHAPE,
          severity: 'error',
          controlId: ctrl.id,
          message: lt('linter.shape.rectMissingSizeMessage', { controlId: ctrl.id, shape }),
          hint: lt('linter.shape.rectMissingSizeHint'),
        });
      }
    }
  }
}

/**
 * 1. 処理名: 円形部品サイズ検証ヘルパー
 * 2. 処理概要: shape="circle" の部品に対する r およびスティック系 knobR の妥当性を検証する
 * 3. 実装理由: checkShapeDimensions の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl 対象コントロール
 * @param r 外周半径
 * @param knobR ノブ半径
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkCircleDimensions(
  ctrl: ControlNode,
  r: number | undefined,
  knobR: number | undefined,
  issues: LintIssue[],
): void {
  const lt = getLintT();
  if (typeof r !== 'number' || r <= 0) {
    issues.push({
      ruleId: RULE_SHAPE,
      severity: 'error',
      controlId: ctrl.id,
      message: lt('linter.shape.circleMissingRadiusMessage', { controlId: ctrl.id }),
      hint: lt('linter.shape.circleMissingRadiusHint'),
    });
    return;
  }
  const isStick = ctrl.type === 'ui_move_stick' || ctrl.type === 'ui_aim_stick';
  if (isStick && (typeof knobR !== 'number' || knobR <= 0 || knobR >= r)) {
    issues.push({
      ruleId: RULE_SHAPE,
      severity: 'error',
      controlId: ctrl.id,
      message: lt('linter.shape.stickInvalidKnobMessage', { controlId: ctrl.id, knobR: String(knobR), r }),
      hint: lt('linter.shape.stickInvalidKnobHint'),
    });
  }
}

/**
 * 1. 処理名: 衝突ペア記録型
 * 2. 処理概要: 重なりが検知された2部品のID・発生条件一覧・最大重複量（px）を保持する
 * 3. 実装理由: 衝突条件と重複量を合わせて Lint メッセージへ出力するため
 */
interface OverlapPairRecord {
  a: string;
  b: string;
  conds: CondSnapshot[];
  maxOverlapPx: number;
}

/**
 * 1. 処理名: ヒット拡張済み幾何形状算出ヘルパー
 * 2. 処理概要: 第4章のヒット判定拡張量（ボタン +6px / +12px、キャンセル領域 +12px）を適用した幾何形状を返す
 * 3. 実装理由: 描画上の重なりとは別に、操作時のヒット領域競合を hitbox-overlap として検知するため
 *
 * @param ctrl 対象コントロール
 * @param box ベース幾何形状
 * @returns 拡張後幾何形状
 */
function computeExpandedHitbox(ctrl: ControlNode, box: ControlGeometry): ControlGeometry {
  if (ctrl.type === 'ui_cancel_zone' && !box.isCircle) return box;
  const pad = resolveHitSlop(ctrl);
  if (pad <= 0) return box;
  return {
    ...box,
    x: box.x - pad,
    y: box.y - pad,
    w: box.w + pad * 2,
    h: box.h + pad * 2,
    r: box.isCircle ? box.r + pad : box.r,
  };
}

/**
 * 1. 処理名: holdable と onHold の不整合検知
 * 2. 処理概要: actions.onHold の有無と behavior.holdable === true の不一致を warning として検知する（onHold 前提の ui_shift_slider は対象外）
 * 3. 実装理由: 視覚フィードバックや設計メタ情報と実際の継続入力バインディングの齟齬を防ぐため
 *
 * @param project 対象プロジェクト
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkHoldableActionMismatch(project: VPadProject, issues: LintIssue[]): void {
  const lt = getLintT();
  for (const ctrl of project.controls) {
    if (ctrl.type === 'ui_shift_slider') continue;
    const hasOnHold = Boolean(ctrl.actions?.onHold);
    const isHoldable = ctrl.behavior?.holdable === true;
    if (hasOnHold === isHoldable) continue;
    const message = hasOnHold
      ? lt('linter.holdable.missingFlagMessage', { controlId: ctrl.id })
      : lt('linter.holdable.missingActionMessage', { controlId: ctrl.id });
    issues.push({
      ruleId: RULE_HOLDABLE_MISMATCH,
      severity: 'warning',
      controlId: ctrl.id,
      message,
      hint: lt('linter.holdable.hint'),
    });
  }
}

/**
 * 1. 処理名: ルール5 部品・touchArea・ヒット拡張衝突検知
 * 2. 処理概要: 同時表示されうる同一 zIndex の部品本体同士・touchArea・ヒット拡張領域の重なりを検知する
 * 3. 実装理由: 誤タップや操作優先度の曖昧さを設計段階で検知するため
 *
 * @param project 対象プロジェクト
 * @param envs 状態環境配列
 * @param layerMap レイヤーIDマップ
 * @param touchSeverity touchArea 重なり時の重要度
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkControlOverlaps(
  project: VPadProject,
  envs: StateEnv[],
  layerMap: Map<string, UILayer>,
  touchSeverity: LintSeverity,
  issues: LintIssue[],
): void {
  const { width: w, height: h, orientation, notchPolicy } = project.canvas;
  const usable = getUsableBounds(w, h, orientation, notchPolicy);
  const bodyPairs = new Map<string, OverlapPairRecord>();
  const touchPairs = new Map<string, OverlapPairRecord>();
  const hitboxPairs = new Map<string, OverlapPairRecord>();

  for (const env of envs) {
    const cond = formatEnvCondition(env, project.initialState);
    const resolvedList = project.controls
      .map((c) => resolveControlInEnv(c, layerMap, env, w, h, usable))
      .filter((item): item is LintResolvedControl => item !== null);

    scanEnvOverlaps(resolvedList, cond, bodyPairs, touchPairs, hitboxPairs);
  }

  const lt = getLintT();
  emitOverlapIssues(bodyPairs, RULE_OVERLAP, 'warning', 'body', lt('linter.overlap.bodyHint'), issues);
  emitOverlapIssues(hitboxPairs, RULE_HITBOX_OVERLAP, 'info', 'hitbox', lt('linter.overlap.hitboxHint'), issues);
  emitOverlapIssues(touchPairs, RULE_OVERLAP, touchSeverity, 'touch', lt('linter.overlap.touchHint'), issues);
}

/**
 * 1. 処理名: ペア単位衝突判定ヘルパー
 * 2. 処理概要: 2つの解決済みコントロール間の本体衝突・ヒット拡張衝突・touchArea 衝突を判定して記録する
 * 3. 実装理由: scanEnvOverlaps の認知的複雑度を10以下に抑えるため
 *
 * @param a コントロールA
 * @param b コントロールB
 * @param cond 発生条件文字列
 * @param bodyPairs 本体衝突マップ
 * @param touchPairs touchArea衝突マップ
 * @param hitboxPairs ヒット拡張衝突マップ
 * @returns なし
 */
function checkPairOverlap(
  a: LintResolvedControl,
  b: LintResolvedControl,
  cond: CondSnapshot,
  bodyPairs: Map<string, OverlapPairRecord>,
  touchPairs: Map<string, OverlapPairRecord>,
  hitboxPairs: Map<string, OverlapPairRecord>,
): void {
  if (a.zIndex !== b.zIndex) return;
  if (a.ctrl.type === 'ui_gesture_zone' || b.ctrl.type === 'ui_gesture_zone') return;

  const bodyOverlapPx = computeBodyOverlapPx(a.box, b.box);
  if (bodyOverlapPx > 0) {
    recordPairHit(bodyPairs, a.ctrl.id, b.ctrl.id, cond, bodyOverlapPx);
  } else {
    const hitOverlapPx = computeBodyOverlapPx(
      computeExpandedHitbox(a.ctrl, a.box),
      computeExpandedHitbox(b.ctrl, b.box),
    );
    if (hitOverlapPx > 0) {
      recordPairHit(hitboxPairs, a.ctrl.id, b.ctrl.id, cond, hitOverlapPx);
    }
  }
  const touchOverlapAB = a.touchArea ? computeRectOverlapPx(a.touchArea, b.box) : 0;
  if (touchOverlapAB > 0) {
    recordPairHit(touchPairs, a.ctrl.id, b.ctrl.id, cond, touchOverlapAB);
    return;
  }
  const touchOverlapBA = b.touchArea ? computeRectOverlapPx(b.touchArea, a.box) : 0;
  if (touchOverlapBA > 0) {
    recordPairHit(touchPairs, b.ctrl.id, a.ctrl.id, cond, touchOverlapBA);
  }
}

/**
 * 1. 処理名: 単一状態環境内ペア衝突走査
 * 2. 処理概要: 1つの StateEnv で表示されるコントロール全ペアの本体衝突・touchArea衝突・ヒット拡張衝突を記録する
 * 3. 実装理由: checkControlOverlaps のネストを浅くし複雑度を抑えるため
 *
 * @param items 解決済みコントロール配列
 * @param cond 発生条件文字列
 * @param bodyPairs 本体衝突マップ
 * @param touchPairs touchArea衝突マップ
 * @param hitboxPairs ヒット拡張衝突マップ
 * @returns なし
 */
function scanEnvOverlaps(
  items: LintResolvedControl[],
  cond: CondSnapshot,
  bodyPairs: Map<string, OverlapPairRecord>,
  touchPairs: Map<string, OverlapPairRecord>,
  hitboxPairs: Map<string, OverlapPairRecord>,
): void {
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      checkPairOverlap(items[i], items[j], cond, bodyPairs, touchPairs, hitboxPairs);
    }
  }
}

/**
 * 1. 処理名: ペア衝突記録ヘルパー
 * 2. 処理概要: 2部品のペアキーを生成して発生条件と最大重複量（px）を蓄積する
 * 3. 実装理由: 複数状態で同じペアが重複報告されないように集約しつつ最大重なり量を保持するため
 *
 * @param map 記録先マップ
 * @param idA 部品AのID
 * @param idB 部品BのID
 * @param cond 発生条件文字列
 * @param overlapPx 重複量（px）
 * @returns なし
 */
function recordPairHit(
  map: Map<string, OverlapPairRecord>,
  idA: string,
  idB: string,
  cond: CondSnapshot,
  overlapPx: number,
): void {
  const key = `${idA}::${idB}`;
  const entry = map.get(key);
  if (!entry) {
    map.set(key, { a: idA, b: idB, conds: [cond], maxOverlapPx: overlapPx });
    return;
  }
  if (!entry.conds.some((item) => item.diffCond === cond.diffCond)) entry.conds.push(cond);
  if (overlapPx > entry.maxOverlapPx) entry.maxOverlapPx = overlapPx;
}

/**
 * 1. 処理名: 衝突指摘出力ヘルパー
 * 2. 処理概要: 集約された衝突ペアマップから発生条件・重複量付きの LintIssue を生成する
 * 3. 実装理由: 本体衝突・ヒット拡張衝突・touchArea 衝突のメッセージ生成を共通化し可読性を高めるため
 *
 * @param map ペアマップ
 * @param ruleId 適用ルールID
 * @param severity 重要度
 * @param kind 衝突種別（body / touch / hitbox）
 * @param hint 修正ヒント
 * @param issues 出力先配列
 * @returns なし
 */
function emitOverlapIssues(
  map: Map<string, OverlapPairRecord>,
  ruleId: LintRuleId,
  severity: LintSeverity,
  kind: 'body' | 'touch' | 'hitbox',
  hint: string,
  issues: LintIssue[],
): void {
  const lt = getLintT();
  const keyMap = {
    body: 'linter.overlap.bodyMessage',
    touch: 'linter.overlap.touchMessage',
    hitbox: 'linter.overlap.hitboxMessage',
  } as const;
  for (const entry of map.values()) {
    const condText = formatCondSummary(entry.conds);
    issues.push({
      ruleId,
      severity,
      controlId: entry.a,
      relatedControlIds: [entry.b],
      condition: condText,
      message: lt(keyMap[kind], { condText, a: entry.a, b: entry.b, px: entry.maxOverlapPx }),
      hint,
    });
  }
}

/**
 * 1. 処理名: ルール6 未定義参照・孤立定義検知
 * 2. 処理概要: 存在しない layerId 参照および initialState 未定義の state.* キー参照を検知する
 * 3. 実装理由: ランタイムや設計書での状態不整合・表示漏れを未然に防ぐため
 *
 * @param project 対象プロジェクト
 * @param layerMap レイヤーIDマップ
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
/**
 * 1. 処理名: ステートID配列検証ヘルパー
 * 2. 処理概要: 指定されたステートID配列に未定義IDが含まれていないか検証する
 * 3. 実装理由: checkStateMachineReferences の認知的複雑度を10以下に抑えるため
 *
 * @param stateIds 検証対象ステートID配列
 * @param validStates 有効ステートID集合
 * @param refLabel 指摘メッセージ用対象名
 * @param layerId レイヤーID（任意）
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkStateIdArrayRefs(
  stateIds: string[] | undefined,
  validStates: Set<string>,
  refLabel: string,
  layerId: string | undefined,
  issues: LintIssue[],
): void {
  const lt = getLintT();
  for (const sid of stateIds ?? []) {
    if (!validStates.has(sid)) {
      issues.push({
        ruleId: RULE_UNDEF,
        severity: 'error',
        layerId,
        message: lt('linter.undef.stateMissingMessage', { refLabel, stateId: sid }),
        hint: lt('linter.undef.stateMissingHint'),
      });
    }
  }
}

/**
 * 1. 処理名: ステートマシン参照整合性検証ヘルパー
 * 2. 処理概要: レイヤー・アクターが参照するステートIDが stateMachine.states に存在するか検証する
 * 3. 実装理由: 存在しないステートID参照による表示漏れ・遷移失敗を設計段階で検知するため
 *
 * @param project 対象プロジェクト
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkStateMachineReferences(project: VPadProject, issues: LintIssue[]): void {
  const validStates = new Set((project.stateMachine?.states ?? []).map((s) => s.id));
  if (validStates.size === 0) return;

  const lt = getLintT();
  for (const layer of project.layers ?? []) {
    checkStateIdArrayRefs(
      layer.visibleInStates,
      validStates,
      lt('linter.undef.layerVisibleInStatesRef', { layerId: layer.id }),
      layer.id,
      issues,
    );
  }
  for (const actor of project.actors) {
    const actorRef = lt('linter.undef.actorRef', { actorId: actor.id });
    checkStateIdArrayRefs(actor.visibleInStates, validStates, actorRef, undefined, issues);
    checkStateIdArrayRefs(actor.controllableInStates, validStates, actorRef, undefined, issues);
  }
}

/**
 * 1. 処理名: ルール6 未定義参照・孤立定義検知
 * 2. 処理概要: 存在しない layerId 参照・ステートID参照および initialState 未定義の state.* キー参照を検知する
 * 3. 実装理由: ランタイムや設計書での状態不整合・表示漏れを未然に防ぐため
 *
 * @param project 対象プロジェクト
 * @param layerMap レイヤーIDマップ
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkUndefinedReferences(project: VPadProject, layerMap: Map<string, UILayer>, issues: LintIssue[]): void {
  const stateKeys = new Set(Object.keys(project.initialState));
  if (project.stateMachine && project.stateMachine.states.length > 0) {
    stateKeys.add('currentState');
  }
  checkStateMachineReferences(project, issues);

  const lt = getLintT();
  for (const ctrl of project.controls) {
    if (ctrl.layerId && !layerMap.has(ctrl.layerId)) {
      issues.push({
        ruleId: RULE_UNDEF,
        severity: 'error',
        controlId: ctrl.id,
        layerId: ctrl.layerId,
        message: lt('linter.undef.layerMissingMessage', { controlId: ctrl.id, layerId: ctrl.layerId }),
        hint: lt('linter.undef.layerMissingHint'),
      });
    }
    checkExprStateKeys(ctrl.visibleWhen, stateKeys, { controlId: ctrl.id }, issues);
    for (const rule of ctrl.stateOverrides ?? []) {
      checkExprStateKeys(rule.when, stateKeys, { controlId: ctrl.id }, issues);
    }
    checkControlActionKeys(ctrl, stateKeys, issues);
  }
}

/**
 * 1. 処理名: 式参照対象識別子型
 * 2. 処理概要: 条件式が紐づくコントロールIDまたはレイヤーIDを保持する
 * 3. 実装理由: JSDoc パラメータ定義を単一オブジェクト型として簡潔に保つため
 */
interface ExprTargetRef {
  controlId?: string;
  layerId?: string;
}

/**
 * 1. 処理名: 式内未定義状態キー検証
 * 2. 処理概要: 条件式中の state.<key> が initialState に存在するか検証する
 * 3. 実装理由: タイポ等による常に false 評価となるバグを防止するため
 *
 * @param expr 条件式文字列
 * @param stateKeys 定義済み状態キーセット
 * @param target 対象要素ID情報
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkExprStateKeys(
  expr: string | undefined,
  stateKeys: Set<string>,
  target: ExprTargetRef,
  issues: LintIssue[],
): void {
  if (!expr) return;
  const lt = getLintT();
  for (const match of expr.matchAll(STATE_KEY_RE)) {
    const key = match[1];
    if (!stateKeys.has(key)) {
      issues.push({
        ruleId: RULE_UNDEF,
        severity: 'error',
        controlId: target.controlId,
        layerId: target.layerId,
        condition: expr,
        message: lt('linter.undef.exprStateMissingMessage', { expr, key }),
        hint: lt('linter.undef.exprStateMissingHint', { key }),
      });
    }
  }
}

/**
 * 1. 処理名: アクション内未定義状態キー検証
 * 2. 処理概要: コントロールの actions および menuItems 内の状態操作キーが initialState に存在するか検証する
 * 3. 実装理由: メニュー操作やボタン押下で未定義キーを書き換えてしまう不整合を防ぐため
 *
 * @param ctrl 対象コントロール
 * @param stateKeys 定義済み状態キーセット
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkControlActionKeys(ctrl: ControlNode, stateKeys: Set<string>, issues: LintIssue[]): void {
  const bindings: Array<{ label: string; binding: ActionBinding | undefined }> = Object.entries(ctrl.actions ?? {}).map(
    ([trigger, binding]) => ({ label: `actions.${trigger}`, binding }),
  );

  for (const item of ctrl.behavior?.menuItems ?? []) {
    bindings.push({ label: `menuItems.${item.id}`, binding: item.action });
  }

  const lt = getLintT();
  for (const { label, binding } of bindings) {
    if (!binding || !STATE_MUTATING_ACTIONS.has(binding.type)) continue;
    const key = binding.params?.key;
    if (typeof key !== 'string' || !stateKeys.has(key)) {
      issues.push({
        ruleId: RULE_UNDEF,
        severity: 'error',
        controlId: ctrl.id,
        message: lt('linter.undef.actionStateMissingMessage', {
          controlId: ctrl.id,
          label,
          actionType: binding.type,
          key: String(key),
        }),
        hint: lt('linter.undef.actionStateMissingHint'),
      });
    }
  }
}

/**
 * 1. 処理名: 状態変数利用状況集計型
 * 2. 処理概要: 参照済みキー・UIトリガー済みキー・外部管理キー・到達可能値ドメインを保持する
 * 3. 実装理由: untriggered-state / unused-state / unreachable-layer の判定を共通の走査結果で行うため
 */
interface StateUsageSummary {
  referencedKeys: Set<string>;
  triggeredKeys: Set<string>;
  externallyManagedKeys: Set<string>;
  reachableValues: Map<string, Set<StatePrimitive>>;
}

/**
 * 1. 処理名: 式内参照状態キー収集ヘルパー
 * 2. 処理概要: 条件式中の state.<key> をすべて referencedKeys へ追加する
 * 3. 実装理由: unused-state 判定のために参照元を漏れなく記録するため
 *
 * @param expr 条件式文字列
 * @param referencedKeys 参照キー収集先セット
 * @returns なし
 */
function collectExprStateKeys(expr: string | undefined, referencedKeys: Set<string>): void {
  if (!expr) return;
  for (const m of expr.matchAll(STATE_KEY_RE)) {
    referencedKeys.add(m[1]);
  }
}

/**
 * 1. 処理名: ステート遷移アクションパラメータ記録ヘルパー
 * 2. 処理概要: transition_state の targetStateId / toggleStates を到達可能ステートドメインへ記録する
 * 3. 実装理由: recordTriggeredBinding の認知的複雑度を10以下に抑えるため
 *
 * @param binding transition_state バインディング
 * @param triggeredKeys トリガー済みキー集合
 * @param reachableValues 到達可能値マップ
 * @returns なし
 */
function recordTransitionStateBinding(
  binding: ActionBinding,
  triggeredKeys: Set<string>,
  reachableValues: Map<string, Set<StatePrimitive>>,
): void {
  triggeredKeys.add('currentState');
  addPrimitiveHint(reachableValues, 'currentState', binding.params?.targetStateId);
  if (Array.isArray(binding.params?.toggleStates)) {
    for (const sid of binding.params.toggleStates) {
      addPrimitiveHint(reachableValues, 'currentState', sid);
    }
  }
}

/**
 * 1. 処理名: 汎用状態変更アクション記録ヘルパー
 * 2. 処理概要: toggle_state / set_state / cycle_state の到達可能値を記録する
 * 3. 実装理由: recordTriggeredBinding の認知的複雑度を10以下に抑えるため
 *
 * @param binding 状態変更アクション定義
 * @param key 対象状態キー
 * @param reachableValues 到達可能値マップ
 * @returns なし
 */
function recordMutatingStateBinding(
  binding: ActionBinding,
  key: string,
  reachableValues: Map<string, Set<StatePrimitive>>,
): void {
  if (binding.type === 'toggle_state') {
    addHintValue(reachableValues, key, false);
    addHintValue(reachableValues, key, true);
  } else if (binding.type === 'set_state') {
    addPrimitiveHint(reachableValues, key, binding.params?.value);
  } else if (binding.type === 'cycle_state' && Array.isArray(binding.params?.values)) {
    for (const v of binding.params.values) {
      addPrimitiveHint(reachableValues, key, v);
    }
  }
}

/**
 * 1. 処理名: アクションによる状態変更記録ヘルパー
 * 2. 処理概要: 1つの ActionBinding が変更しうる状態キーと到達可能値を記録する
 * 3. 実装理由: UI内トリガーの有無と到達可能状態ドメインを正確に把握するため
 *
 * @param binding アクション定義
 * @param triggeredKeys トリガー済みキー集合
 * @param reachableValues 到達可能値マップ
 * @returns なし
 */
function recordTriggeredBinding(
  binding: ActionBinding | undefined,
  triggeredKeys: Set<string>,
  reachableValues: Map<string, Set<StatePrimitive>>,
): void {
  if (!binding) return;
  if (binding.type === 'transition_state') {
    recordTransitionStateBinding(binding, triggeredKeys, reachableValues);
    return;
  }
  const builtinKey = BUILTIN_STATE_ACTIONS[binding.type];
  if (builtinKey) {
    triggeredKeys.add(builtinKey);
    addHintValue(reachableValues, builtinKey, false);
    addHintValue(reachableValues, builtinKey, true);
    return;
  }
  if (!STATE_MUTATING_ACTIONS.has(binding.type)) return;
  const key = binding.params?.key;
  if (typeof key !== 'string' || key.length === 0) return;
  triggeredKeys.add(key);
  recordMutatingStateBinding(binding, key, reachableValues);
}

/**
 * 1. 処理名: 単一コントロール状態利用収集ヘルパー
 * 2. 処理概要: 1つの ControlNode から参照キー・ミラー参照・変更トリガーを収集する
 * 3. 実装理由: collectStateUsage の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl 対象コントロール
 * @param usage 状態利用状況集計先
 * @returns なし
 */
function collectControlStateUsage(ctrl: ControlNode, usage: StateUsageSummary): void {
  collectExprStateKeys(ctrl.visibleWhen, usage.referencedKeys);
  for (const rule of ctrl.stateOverrides ?? []) {
    collectExprStateKeys(rule.when, usage.referencedKeys);
  }
  if (ctrl.transform.mirrorOnLeftHanded) {
    usage.referencedKeys.add('leftHanded');
  }
  if (ctrl.type === 'ui_menu_button') {
    usage.referencedKeys.add('paused');
    usage.triggeredKeys.add('menuOpen');
  }
  for (const binding of Object.values(ctrl.actions ?? {})) {
    recordTriggeredBinding(binding, usage.triggeredKeys, usage.reachableValues);
  }
  for (const item of ctrl.behavior?.menuItems ?? []) {
    recordTriggeredBinding(item.action, usage.triggeredKeys, usage.reachableValues);
  }
}

/**
 * 1. 処理名: プロジェクト全体状態利用状況収集
 * 2. 処理概要: initialState・stateMeta・layers・controls を走査して状態利用状況を集計する
 * 3. 実装理由: untriggered-state / unused-state / unreachable-layer の基盤データを構築するため
 *
 * @param project 対象プロジェクト
 * @returns StateUsageSummary
 */
function collectStateUsage(project: VPadProject): StateUsageSummary {
  const usage: StateUsageSummary = {
    referencedKeys: new Set<string>(),
    triggeredKeys: new Set<string>(),
    externallyManagedKeys: new Set<string>(),
    reachableValues: new Map<string, Set<StatePrimitive>>(),
  };

  if (project.stateMachine?.initialStateId) {
    addHintValue(usage.reachableValues, 'currentState', project.stateMachine.initialStateId);
    usage.triggeredKeys.add('currentState');
    usage.referencedKeys.add('currentState');
  }
  for (const [k, v] of Object.entries(project.initialState)) {
    addHintValue(usage.reachableValues, k, v);
  }
  for (const [k, meta] of Object.entries(project.stateMeta ?? {})) {
    if (meta.owner === 'game' || meta.owner === 'external') {
      usage.externallyManagedKeys.add(k);
    }
  }
  for (const ctrl of project.controls) {
    collectControlStateUsage(ctrl, usage);
  }
  return usage;
}

/**
 * 1. 処理名: 到達可能状態環境構築
 * 2. 処理概要: initialState から UIトリガーまたは外部/ゲーム管理で到達しうる状態環境を展開する
 * 3. 実装理由: 到達不能な表示レイヤー（unreachable-layer）を正確に検知するため
 *
 * @param project 対象プロジェクト
 * @param usage 状態利用状況集計
 * @param nearKeys near 呼び出しキー配列
 * @param fullDomains プロジェクト全状態ドメイン
 * @returns 到達可能な StateEnv 配列
 */
function buildReachableEnvs(
  project: VPadProject,
  usage: StateUsageSummary,
  nearKeys: string[],
  fullDomains: Array<{ key: string; values: StatePrimitive[] }>,
): StateEnv[] {
  const fullMap = new Map(fullDomains.map((d) => [d.key, d.values]));
  const reachableDomains: Array<{ key: string; values: StatePrimitive[] }> = [];

  for (const [key, fullValues] of fullMap.entries()) {
    if (usage.externallyManagedKeys.has(key)) {
      reachableDomains.push({ key, values: fullValues });
      continue;
    }
    const vals = usage.reachableValues.get(key);
    if (vals && vals.size > 0) {
      reachableDomains.push({ key, values: Array.from(vals) });
    }
  }
  return expandStateEnvs(reachableDomains, nearKeys, project.initialState);
}

/**
 * 1. 処理名: 未トリガー・未使用状態変数検査ヘルパー
 * 2. 処理概要: initialState 各キーについて untriggered-state と unused-state を検知する
 * 3. 実装理由: checkStateLifecycleAndLayers の認知的複雑度を10以下に抑えるため
 *
 * @param project 対象プロジェクト
 * @param usage 状態利用状況集計
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkUnusedAndUntriggeredStates(project: VPadProject, usage: StateUsageSummary, issues: LintIssue[]): void {
  const lt = getLintT();
  for (const key of Object.keys(project.initialState)) {
    if (!usage.triggeredKeys.has(key) && !usage.externallyManagedKeys.has(key)) {
      issues.push({
        ruleId: RULE_UNTRIGGERED_STATE,
        severity: 'warning',
        message: lt('linter.lifecycle.untriggeredMessage', { key }),
        hint: lt('linter.lifecycle.untriggeredHint', { key }),
      });
    }
    if (!usage.referencedKeys.has(key)) {
      issues.push({
        ruleId: RULE_UNUSED_STATE,
        severity: 'info',
        message: lt('linter.lifecycle.unusedMessage', { key }),
        hint: lt('linter.lifecycle.unusedHint'),
      });
    }
  }
}

/**
 * 1. 処理名: 到達不能表示レイヤー検査ヘルパー
 * 2. 処理概要: 到達可能状態環境上で visibleWhen が一度も真にならない表示レイヤーを検知する
 * 3. 実装理由: checkStateLifecycleAndLayers の認知的複雑度を10以下に抑えるため
 *
 * @param project 対象プロジェクト
 * @param reachableEnvs 到達可能な状態環境配列
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkUnreachableLayers(project: VPadProject, reachableEnvs: StateEnv[], issues: LintIssue[]): void {
  const lt = getLintT();
  for (const layer of project.layers ?? []) {
    if (!layer.visibleInStates?.length) continue;
    const states = layer.visibleInStates;
    const reachable = reachableEnvs.some(
      (env) => typeof env.state.currentState === 'string' && states.includes(env.state.currentState),
    );
    if (!reachable) {
      issues.push({
        ruleId: RULE_UNREACHABLE_LAYER,
        severity: 'warning',
        layerId: layer.id,
        condition: `states: [${states.join(', ')}]`,
        message: lt('linter.lifecycle.unreachableLayerMessage', {
          layerId: layer.id,
          layerName: layer.name,
          states: states.join(', '),
        }),
        hint: lt('linter.lifecycle.unreachableLayerHint'),
      });
    }
  }
}

/**
 * 1. 処理名: 状態ライフサイクル・レイヤー到達可能性検証
 * 2. 処理概要: untriggered-state / unused-state / unreachable-layer を検知して指摘配列へ追加する
 * 3. 実装理由: 変更手段のない状態変数・未使用変数・表示されない死んだレイヤーを早期発見するため
 *
 * @param project 対象プロジェクト
 * @param nearKeys near 呼び出しキー配列
 * @param fullDomains プロジェクト全状態ドメイン
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkStateLifecycleAndLayers(
  project: VPadProject,
  nearKeys: string[],
  fullDomains: Array<{ key: string; values: StatePrimitive[] }>,
  issues: LintIssue[],
): void {
  const usage = collectStateUsage(project);
  checkUnusedAndUntriggeredStates(project, usage, issues);
  checkOrphanStateMeta(project, issues);
  const reachableEnvs = buildReachableEnvs(project, usage, nearKeys, fullDomains);
  checkUnreachableLayers(project, reachableEnvs, issues);
}

/**
 * 1. 処理名: 孤立状態メタデータ検証
 * 2. 処理概要: stateMeta に定義されているが initialState に存在しないキーを orphan-state-meta (warning) として検知する
 * 3. 実装理由: initialState から削除された変数が stateMeta に残存して設計書へ不要なI/Fが出力されるのを防ぐため
 *
 * @param project 対象プロジェクト
 * @param issues 指摘事項追加先配列
 * @returns なし
 */
function checkOrphanStateMeta(project: VPadProject, issues: LintIssue[]): void {
  const lt = getLintT();
  for (const key of Object.keys(project.stateMeta ?? {})) {
    if (key in project.initialState) continue;
    issues.push({
      ruleId: 'orphan-state-meta',
      severity: 'warning',
      message: lt('linter.lifecycle.orphanMetaMessage', { key }),
      hint: lt('linter.lifecycle.orphanMetaHint', { key }),
    });
  }
}

/**
 * 1. 処理名: プロジェクト静的バリデーション実行
 * 2. 処理概要: VPadProject に対して全11種の静的チェックルールを実行しレポートを返す
 * 3. 実装理由: 設計書出力前およびエディタ編集中にレイアウト・状態・参照の矛盾を自動検知するため
 *
 * @param project 検証対象の VPadProject
 * @param options バリデーション調整オプション
 * @returns 指摘事項一覧と集計サマリーを含む LintReport
 */
export function lintProject(project: VPadProject, options: LintOptions = {}): LintReport {
  const prevT = activeLintT;
  activeLintT = options.locale ? i18n.getFixedT(options.locale) : i18n.t;
  try {
    const issues: LintIssue[] = [];
    const layerMap = new Map<string, UILayer>();
    for (const layer of project.layers ?? []) {
      layerMap.set(layer.id, layer);
    }

    const { stateDomains, nearKeys } = collectProjectAxes(project);
    const envs = expandStateEnvs(stateDomains, nearKeys, project.initialState);

    checkUndefinedReferences(project, layerMap, issues);
    checkShapeDimensions(project, issues);
    checkHoldableActionMismatch(project, issues);
    checkUnreachableOverrides(project, layerMap, issues);
    checkStateLifecycleAndLayers(project, nearKeys, stateDomains, issues);
    checkBoundsAndHud(project, envs, layerMap, issues);
    checkControlOverlaps(project, envs, layerMap, options.touchAreaOverlapSeverity ?? 'info', issues);

    const errorCount = issues.filter((i) => i.severity === 'error').length;
    const warningCount = issues.filter((i) => i.severity === 'warning').length;
    const infoCount = issues.filter((i) => i.severity === 'info').length;

    return {
      issues,
      summary: {
        errorCount,
        warningCount,
        infoCount,
        passed: errorCount === 0,
      },
    };
  } finally {
    activeLintT = prevT;
  }
}
