import type { ControlNode, ControlTransform, StateOverrideRule, UILayer } from '../schema/types.ts';

/**
 * 1. 処理名: ステート上書き条件式生成
 * 2. 処理概要: 指定ステートIDに一致する stateOverrides.when の正準条件式を生成する
 * 3. 実装理由: プロパティパネルの Overrides 編集で生成するルールを既存サンプルと同一形式に統一するため
 *
 * @param stateId ステートマシンのステートID
 * @returns 条件式文字列（例: state.currentState == 'in_vehicle'）
 */
export function buildStateOverrideWhen(stateId: string): string {
  return `state.currentState == '${stateId.replaceAll("'", '')}'`;
}

/**
 * 1. 処理名: Overrides 編集対象ステート一覧取得
 * 2. 処理概要: レイヤーの表示ステートが2つ以上設定されている場合のみ、そのステートID一覧を返す
 * 3. 実装理由: 複数ステートで共有表示される部品だけにステート別上書き編集UIを提供するため
 *
 * @param layer 所属レイヤー
 * @returns 上書き編集可能なステートID配列（対象外なら空配列）
 */
export function getOverrideEditableStates(layer: UILayer | undefined): string[] {
  const states = layer?.visibleInStates ?? [];
  return states.length >= 2 ? [...states] : [];
}

/**
 * 1. 処理名: 上書き編集対象ステート解決
 * 2. 処理概要: エディタで選択中の Overrides ステートが部品の所属レイヤーで有効な場合のみそのIDを返す
 * 3. 実装理由: 対象外の部品（単一ステートレイヤー等）では常に基本設定を編集させるため
 *
 * @param ctrl 対象コントロール
 * @param layers レイヤー一覧
 * @param overrideStateId エディタで選択中の Overrides ステートID（空文字は基本設定）
 * @returns 有効な上書きステートID（基本設定なら空文字）
 */
export function resolveOverrideTargetStateId(
  ctrl: ControlNode,
  layers: UILayer[] | undefined,
  overrideStateId: string,
): string {
  if (!overrideStateId) return '';
  const layer = (layers ?? []).find((l) => l.id === ctrl.layerId);
  return getOverrideEditableStates(layer).includes(overrideStateId) ? overrideStateId : '';
}

/**
 * 1. 処理名: ドットパス値取得
 * 2. 処理概要: オブジェクトからドット区切りパスで値を取り出す
 * 3. 実装理由: 基本設定値をプレースホルダとして表示するため
 *
 * @param source 取得元オブジェクト
 * @param dotPath ドット区切りパス（例: transform.x）
 * @returns 値（存在しなければ undefined）
 */
export function getValueByPath(source: unknown, dotPath: string): unknown {
  let cur: unknown = source;
  for (const key of dotPath.split('.')) {
    if (typeof cur !== 'object' || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

/**
 * 1. 処理名: ドットパス値設定
 * 2. 処理概要: オブジェクトへドット区切りパスで値を設定し、undefined の場合はキーを削除する
 * 3. 実装理由: 複製済みコントロールへ上書き値・基本設定値を反映するため
 *
 * @param target 設定先オブジェクト（破壊的に更新）
 * @param dotPath ドット区切りパス
 * @param value 設定値（undefined で削除）
 * @returns なし
 */
export function setValueByPath(target: Record<string, unknown>, dotPath: string, value: unknown): void {
  const keys = dotPath.split('.');
  let cur = target;
  for (const key of keys.slice(0, -1)) {
    if (typeof cur[key] !== 'object' || cur[key] === null) cur[key] = {};
    cur = cur[key] as Record<string, unknown>;
  }
  const last = keys[keys.length - 1];
  if (value === undefined) delete cur[last];
  else cur[last] = value;
}

/**
 * 1. 処理名: コントロール複製
 * 2. 処理概要: ControlNode を JSON 経由で深く複製する
 * 3. 実装理由: 上書き適用やパッチ生成で元データを破壊しないため
 *
 * @param ctrl 複製元
 * @returns 複製
 */
function cloneControl(ctrl: ControlNode): ControlNode {
  return JSON.parse(JSON.stringify(ctrl)) as ControlNode;
}

/**
 * 1. 処理名: 基本設定値パッチ生成
 * 2. 処理概要: ドットパスで指定した基本設定値を変更した updateControl 用の部分パッチを生成する
 * 3. 実装理由: transform / appearance / behavior などネストした値をパス指定で安全に更新するため
 *
 * @param ctrl 対象コントロール
 * @param dotPath ドット区切りパス
 * @param value 設定値（undefined で削除）
 * @returns updateControl へ渡す部分パッチ
 */
export function buildControlValuePatch(ctrl: ControlNode, dotPath: string, value: unknown): Partial<ControlNode> {
  return buildControlValuesPatch(ctrl, { [dotPath]: value });
}

/**
 * 1. 処理名: 基本設定値一括パッチ生成
 * 2. 処理概要: 複数のドットパス値を同時に変更した updateControl 用の部分パッチを生成する
 * 3. 実装理由: 「画面にフィット」等で複数プロパティを1回の履歴で更新するため
 *
 * @param ctrl 対象コントロール
 * @param values パスと値の組（undefined はそのパスを削除）
 * @returns updateControl へ渡す部分パッチ
 */
export function buildControlValuesPatch(ctrl: ControlNode, values: Record<string, unknown>): Partial<ControlNode> {
  const copy = cloneControl(ctrl) as unknown as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const [dotPath, value] of Object.entries(values)) {
    setValueByPath(copy, dotPath, value);
  }
  for (const dotPath of Object.keys(values)) {
    const topKey = dotPath.split('.')[0];
    patch[topKey] = copy[topKey];
  }
  return patch as Partial<ControlNode>;
}

/**
 * 1. 処理名: 上書き値取得
 * 2. 処理概要: 指定ステートの上書きルールに保存されたパスの値を返す
 * 3. 実装理由: ユーザーが入力した上書き値のみをプロパティ欄へ表示するため
 *
 * @param ctrl 対象コントロール
 * @param stateId ステートID
 * @param dotPath ドット区切りパス
 * @returns 上書き値（未設定なら undefined）
 */
export function getStateOverrideValue(ctrl: ControlNode, stateId: string, dotPath: string): unknown {
  const when = buildStateOverrideWhen(stateId);
  const rule = (ctrl.stateOverrides ?? []).find((r) => r.when === when);
  if (!rule || !Object.hasOwn(rule.patch, dotPath)) return undefined;
  return rule.patch[dotPath];
}

/**
 * 1. 処理名: 上書き値一括設定
 * 2. 処理概要: 指定ステートの上書きルールへ値を設定・削除し、空になったルールは除去した stateOverrides を返す
 * 3. 実装理由: 入力されたプロパティのみを上書き値として保存し、未入力は基本設定へ委ねるため
 *
 * @param ctrl 対象コントロール
 * @param stateId ステートID
 * @param values パスと値の組（undefined はそのパスの上書きを削除）
 * @returns 更新後の stateOverrides（空なら undefined）
 */
export function setStateOverrideValues(
  ctrl: ControlNode,
  stateId: string,
  values: Record<string, unknown>,
): StateOverrideRule[] | undefined {
  const when = buildStateOverrideWhen(stateId);
  const rules: StateOverrideRule[] = JSON.parse(JSON.stringify(ctrl.stateOverrides ?? []));
  let rule = rules.find((r) => r.when === when);
  if (!rule) {
    rule = { when, patch: {} };
    rules.push(rule);
  }
  for (const [path, value] of Object.entries(values)) {
    if (value === undefined) delete rule.patch[path];
    else rule.patch[path] = value;
  }
  const next = rules.filter((r) => Object.keys(r.patch).length > 0);
  return next.length > 0 ? next : undefined;
}

/**
 * 1. 処理名: ステート適用済みコントロール取得
 * 2. 処理概要: 指定ステートの上書きルールのみを適用したコントロール複製を返す（空文字なら基本設定の複製）
 * 3. 実装理由: キャンバス上のドラッグ開始時に現在表示中の座標・サイズを起点とするため
 *
 * @param ctrl 対象コントロール
 * @param stateId ステートID（空文字は基本設定）
 * @returns 上書き適用済み複製
 */
export function getEffectiveControlForState(ctrl: ControlNode, stateId: string): ControlNode {
  const copy = cloneControl(ctrl);
  if (!stateId) return copy;
  const when = buildStateOverrideWhen(stateId);
  for (const rule of ctrl.stateOverrides ?? []) {
    if (rule.when !== when) continue;
    for (const [path, value] of Object.entries(rule.patch)) {
      setValueByPath(copy as unknown as Record<string, unknown>, path, value);
    }
  }
  return copy;
}

/**
 * 1. 処理名: 座標・サイズ編集パッチ生成
 * 2. 処理概要: 編集ステートが空なら transform を、指定ありなら上書きルールの transform.* を更新するパッチを返す
 * 3. 実装理由: キャンバス上の移動・リサイズ・矢印キー移動を Overrides 編集状態と一貫させるため
 *
 * @param ctrl 対象コントロール
 * @param stateId 編集ステートID（空文字は基本設定）
 * @param transformPatch 変更する transform 値
 * @returns updateControl へ渡す部分パッチ
 */
export function buildTransformEditPatch(
  ctrl: ControlNode,
  stateId: string,
  transformPatch: Partial<ControlTransform>,
): Partial<ControlNode> {
  if (!stateId) return { transform: { ...ctrl.transform, ...transformPatch } };
  const values: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(transformPatch)) {
    values[`transform.${key}`] = value;
  }
  return { stateOverrides: setStateOverrideValues(ctrl, stateId, values) };
}
