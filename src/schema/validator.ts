import { createDefaultLayers, DEFAULT_LAYER_ID } from './presets.ts';
import type {
  ActorNode,
  ActorType,
  ControlLayer,
  ControlNode,
  ControlType,
  StateOwner,
  UILayer,
  VPadProject,
} from './types.ts';

/**
 * 1. 処理名: バリデーション結果型
 * 2. 処理概要: validateProject の成功時プロジェクトまたは失敗時エラー配列を表現する
 * 3. 実装理由: 読み込み時のエラー内容をUIトーストやテストで型安全に扱うため
 */
export type ValidationResult = { ok: true; project: VPadProject } | { ok: false; errors: string[] };

const VALID_ACTOR_TYPES = new Set<ActorType>([
  'actor_player',
  'actor_enemy',
  'actor_chest',
  'actor_resource',
  'actor_vehicle',
  'actor_building',
]);

const VALID_CONTROL_TYPES = new Set<ControlType>([
  'ui_move_stick',
  'ui_aim_stick',
  'ui_button',
  'ui_slider',
  'ui_shift_slider',
  'ui_gesture_zone',
  'ui_cancel_zone',
  'ui_menu_button',
  'ui_inventory_slots',
  'ui_hud',
]);

const VALID_LAYERS = new Set<ControlLayer>([
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'middle-center',
  'middle-right',
  'left',
  'center',
  'right',
]);
const VALID_STATE_OWNERS = new Set<StateOwner>(['vpad', 'game', 'external']);

/**
 * 1. 処理名: レコード型判定ヘルパー
 * 2. 処理概要: 値が null でないプレーンオブジェクトであるかを判定する
 * 3. 実装理由: unknown 入力の段階的バリデーションで型安全性を確保するため
 *
 * @param value 判定対象の値
 * @returns オブジェクトであれば true
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 1. 処理名: メタデータ検証
 * 2. 処理概要: プロジェクトの meta フィールドに必須の id と name が含まれるか検証する
 * 3. 実装理由: バリデーションロジックの認知的複雑度を抑え単一責務に保つため
 *
 * @param meta 検証対象の meta オブジェクト
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateMeta(meta: unknown, errors: string[]): void {
  if (!isRecord(meta)) {
    errors.push('meta must be an object');
    return;
  }
  if (typeof meta.id !== 'string' || meta.id.trim().length === 0) {
    errors.push('meta.id must be a non-empty string');
  }
  if (typeof meta.name !== 'string' || meta.name.trim().length === 0) {
    errors.push('meta.name must be a non-empty string');
  }
}

/**
 * 1. 処理名: キャンバス任意オプション検証ヘルパー
 * 2. 処理概要: allowOrientationSwitch および notchPolicy が指定されている場合の型・値域を検証する
 * 3. 実装理由: validateCanvas の認知的複雑度を10以下に抑えるため
 *
 * @param canvas 検証対象キャンバスオブジェクト
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateCanvasOptions(canvas: Record<string, unknown>, errors: string[]): void {
  if (canvas.allowOrientationSwitch !== undefined && typeof canvas.allowOrientationSwitch !== 'boolean') {
    errors.push('canvas.allowOrientationSwitch must be a boolean');
  }
  if (canvas.notchPolicy !== undefined && !['exclude', 'include'].includes(String(canvas.notchPolicy))) {
    errors.push('canvas.notchPolicy must be "exclude" or "include"');
  }
}

/**
 * 1. 処理名: キャンバス設定検証
 * 2. 処理概要: canvas の向き・幅・高さ・セーフエリア・HUD領域の妥当性を検証する
 * 3. 実装理由: 論理座標系が0以下になる不正データの混入を防止するため
 *
 * @param canvas 検証対象の canvas オブジェクト
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateCanvas(canvas: unknown, errors: string[]): void {
  if (!isRecord(canvas)) {
    errors.push('canvas must be an object');
    return;
  }
  if (canvas.orientation !== 'portrait' && canvas.orientation !== 'landscape') {
    errors.push('canvas.orientation must be portrait or landscape');
  }
  validateCanvasOptions(canvas, errors);
  if (typeof canvas.width !== 'number' || canvas.width <= 0) {
    errors.push('canvas.width must be a positive number');
  }
  if (typeof canvas.height !== 'number' || canvas.height <= 0) {
    errors.push('canvas.height must be a positive number');
  }
  if (!isRecord(canvas.safeArea)) {
    errors.push('canvas.safeArea must be an object');
  }
  if (!Array.isArray(canvas.hudClearanceZones)) {
    errors.push('canvas.hudClearanceZones must be an array');
  }
}

/**
 * 1. 処理名: 単一アクター検証
 * 2. 処理概要: ActorNode の id・type・座標の妥当性を検証する
 * 3. 実装理由: 未知のアクター種別や数値欠損によるランタイム障害を防ぐため
 *
 * @param actor 検証対象のアクターノード
 * @param index 配列インデックス
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateActor(actor: unknown, index: number, errors: string[]): void {
  if (!isRecord(actor)) {
    errors.push(`actors[${index}] must be an object`);
    return;
  }
  if (typeof actor.id !== 'string' || actor.id.length === 0) {
    errors.push(`actors[${index}].id must be a non-empty string`);
  }
  if (!VALID_ACTOR_TYPES.has(actor.type as ActorType)) {
    errors.push(`actors[${index}].type is invalid: ${String(actor.type)}`);
  }
  if (typeof actor.x !== 'number' || typeof actor.y !== 'number') {
    errors.push(`actors[${index}] must have numeric x and y`);
  }
}

/**
 * 1. 処理名: 単一コントローラ部品検証
 * 2. 処理概要: ControlNode の id・type・transform・appearance の妥当性を検証する
 * 3. 実装理由: 必須フィールド欠損による描画・入力判定エラーを事前検知するため
 *
 * @param control 検証対象のコントローラ部品ノード
 * @param index 配列インデックス
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateControl(control: unknown, index: number, errors: string[]): void {
  if (!isRecord(control)) {
    errors.push(`controls[${index}] must be an object`);
    return;
  }
  if (typeof control.id !== 'string' || control.id.length === 0) {
    errors.push(`controls[${index}].id must be a non-empty string`);
  }
  if (!VALID_CONTROL_TYPES.has(control.type as ControlType)) {
    errors.push(`controls[${index}].type is invalid: ${String(control.type)}`);
  }
  validateControlLayerFields(control, index, errors);
  validateControlBehaviorFields(control, index, errors);
  if (
    !isRecord(control.transform) ||
    typeof control.transform.x !== 'number' ||
    typeof control.transform.y !== 'number'
  ) {
    errors.push(`controls[${index}].transform must have numeric x and y`);
  }
  if (!isRecord(control.appearance) || typeof control.appearance.label !== 'string') {
    errors.push(`controls[${index}].appearance.label must be a string`);
  }
}

/**
 * 1. 処理名: コントロールレイヤー関連属性検証
 * 2. 処理概要: layer・layerId・ignoreHudClearance の型妥当性を検証する
 * 3. 実装理由: validateControl の認知的複雑度を10以下に抑えるため
 *
 * @param control 検証対象のコントロールオブジェクト
 * @param index 配列インデックス
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateControlLayerFields(control: Record<string, unknown>, index: number, errors: string[]): void {
  if (control.layer !== undefined && !VALID_LAYERS.has(control.layer as ControlLayer)) {
    errors.push(`controls[${index}].layer is invalid: ${String(control.layer)}`);
  }
  if (control.layerId !== undefined && (typeof control.layerId !== 'string' || control.layerId.trim().length === 0)) {
    errors.push(`controls[${index}].layerId must be a non-empty string`);
  }
  if (control.ignoreHudClearance !== undefined && typeof control.ignoreHudClearance !== 'boolean') {
    errors.push(`controls[${index}].ignoreHudClearance must be a boolean`);
  }
}

/**
 * 1. 処理名: コントロール挙動拡張属性検証
 * 2. 処理概要: behavior.hitSlop・behavior.mirrorSlotOrder・behavior.switchRatio の型・値域妥当性を検証する
 * 3. 実装理由: validateControl の認知的複雑度を抑えつつ新規拡張プロパティの不正値を検知するため
 *
 * @param control 検証対象のコントロールオブジェクト
 * @param index 配列インデックス
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateControlBehaviorFields(control: Record<string, unknown>, index: number, errors: string[]): void {
  if (!isRecord(control.behavior)) return;
  const { hitSlop, mirrorSlotOrder, switchRatio } = control.behavior;
  if (hitSlop !== undefined && (typeof hitSlop !== 'number' || !Number.isFinite(hitSlop) || hitSlop < 0)) {
    errors.push(`controls[${index}].behavior.hitSlop must be a non-negative number`);
  }
  if (mirrorSlotOrder !== undefined && typeof mirrorSlotOrder !== 'boolean') {
    errors.push(`controls[${index}].behavior.mirrorSlotOrder must be a boolean`);
  }
  if (
    switchRatio !== undefined &&
    (typeof switchRatio !== 'number' || !Number.isFinite(switchRatio) || switchRatio <= 0 || switchRatio > 1)
  ) {
    errors.push(`controls[${index}].behavior.switchRatio must be a number in (0, 1]`);
  }
}

/**
 * 1. 処理名: レイヤー定義配列検証
 * 2. 処理概要: layers が省略または有効な UILayer 配列であるかを検証する
 * 3. 実装理由: レイヤー単位の visibleWhen やエディタ表示状態の破損データを事前検知するため
 *
 * @param layers 検証対象の layers 値
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateLayers(layers: unknown, errors: string[]): void {
  if (layers === undefined) return;
  if (!Array.isArray(layers)) {
    errors.push('layers must be an array');
    return;
  }
  layers.forEach((layer: unknown, idx: number) => {
    if (!isRecord(layer)) {
      errors.push(`layers[${idx}] must be an object`);
      return;
    }
    if (typeof layer.id !== 'string' || layer.id.trim().length === 0) {
      errors.push(`layers[${idx}].id must be a non-empty string`);
    }
    if (typeof layer.name !== 'string' || layer.name.trim().length === 0) {
      errors.push(`layers[${idx}].name must be a non-empty string`);
    }
  });
}

/**
 * 1. 処理名: 単一状態メタデータエントリ検証
 * 2. 処理概要: stateMeta の1エントリの型および owner・description を検証する
 * 3. 実装理由: validateStateMeta の認知的複雑度を10以下に抑えるため
 *
 * @param key 状態キー名
 * @param meta 検証対象エントリ
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateStateMetaEntry(key: string, meta: unknown, errors: string[]): void {
  if (!isRecord(meta)) {
    errors.push(`stateMeta.${key} must be an object`);
    return;
  }
  if (meta.owner !== undefined && !VALID_STATE_OWNERS.has(meta.owner as StateOwner)) {
    errors.push(`stateMeta.${key}.owner is invalid: ${String(meta.owner)}`);
  }
  if (meta.description !== undefined && typeof meta.description !== 'string') {
    errors.push(`stateMeta.${key}.description must be a string`);
  }
}

/**
 * 1. 処理名: 状態変数メタデータ検証
 * 2. 処理概要: stateMeta が省略または有効な owner を持つマップであるかを検証する
 * 3. 実装理由: 不正な所有権指定による設計書出力・Lint判定の誤動作を防ぐため
 *
 * @param stateMeta 検証対象の stateMeta 値
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateStateMeta(stateMeta: unknown, errors: string[]): void {
  if (stateMeta === undefined) return;
  if (!isRecord(stateMeta)) {
    errors.push('stateMeta must be an object');
    return;
  }
  for (const [key, meta] of Object.entries(stateMeta)) {
    validateStateMetaEntry(key, meta, errors);
  }
}

/**
 * 1. 処理名: ステートマシン定義検証
 * 2. 処理概要: stateMachine が省略または有効な initialStateId・states 配列を持つか検証する
 * 3. 実装理由: ステート参照先の不整合や破損データによるランタイムエラーを防ぐため
 *
 * @param stateMachine 検証対象の stateMachine 値
 * @param errors エラーメッセージ格納先配列
 * @returns なし
 */
function validateStateMachine(stateMachine: unknown, errors: string[]): void {
  if (stateMachine === undefined) return;
  if (!isRecord(stateMachine)) {
    errors.push('stateMachine must be an object');
    return;
  }
  if (typeof stateMachine.initialStateId !== 'string' || stateMachine.initialStateId.trim().length === 0) {
    errors.push('stateMachine.initialStateId must be a non-empty string');
  }
  if (!Array.isArray(stateMachine.states) || stateMachine.states.length === 0) {
    errors.push('stateMachine.states must be a non-empty array');
    return;
  }
  stateMachine.states.forEach((st: unknown, idx: number) => {
    if (!isRecord(st) || typeof st.id !== 'string' || st.id.trim().length === 0 || typeof st.name !== 'string') {
      errors.push(`stateMachine.states[${idx}] must have valid id and name`);
    }
  });
}

/**
 * 1. 処理名: VPadプロジェクトスキーマ検証
 * 2. 処理概要: 未知のJSONデータが VPadProject v1.0.0 仕様に適合しているか検証する
 * 3. 実装理由: サンプル12種およびファイル読み込み・WebRTC受信時の安全性を保証するため
 *
 * @param input 検証対象の未知データ
 * @returns 検証結果（成功時は正規化済みプロジェクト、失敗時はエラー一覧）
 */
export function validateProject(input: unknown): ValidationResult {
  if (!isRecord(input)) {
    return { ok: false, errors: ['Root value must be an object'] };
  }

  const errors: string[] = [];
  if (input.schemaVersion !== '1.0.0') {
    errors.push(`Unsupported schemaVersion: ${String(input.schemaVersion)}`);
  }

  validateMeta(input.meta, errors);
  validateCanvas(input.canvas, errors);
  validateStateMachine(input.stateMachine, errors);
  validateLayers(input.layers, errors);
  validateStateMeta(input.stateMeta, errors);

  if (!isRecord(input.initialState)) {
    errors.push('initialState must be an object');
  }

  if (!Array.isArray(input.actors)) {
    errors.push('actors must be an array');
  } else {
    input.actors.forEach((actor: ActorNode | unknown, idx: number) => {
      validateActor(actor, idx, errors);
    });
  }

  if (!Array.isArray(input.controls)) {
    errors.push('controls must be an array');
  } else {
    input.controls.forEach((ctrl: ControlNode | unknown, idx: number) => {
      validateControl(ctrl, idx, errors);
    });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const raw = input as unknown as VPadProject;
  const normalizedLayers: UILayer[] =
    raw.layers && raw.layers.length > 0
      ? raw.layers.map((layer) => ({ ...layer, editorVisible: layer.editorVisible ?? true }))
      : createDefaultLayers();
  const fallbackLayerId = normalizedLayers[0]?.id ?? DEFAULT_LAYER_ID;

  const normalized: VPadProject = {
    ...raw,
    canvas: {
      ...raw.canvas,
      allowOrientationSwitch: raw.canvas.allowOrientationSwitch ?? true,
    },
    layers: normalizedLayers,
    controls: raw.controls.map((ctrl) => ({
      ...ctrl,
      layer: ctrl.layer ?? 'left',
      layerId: ctrl.layerId ?? fallbackLayerId,
    })),
  };

  return { ok: true, project: normalized };
}
