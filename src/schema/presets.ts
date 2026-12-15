import type {
  ActorNode,
  ActorType,
  ControlLayer,
  ControlNode,
  ControlType,
  UILayer,
  VPadProject,
  VPadStateMachine,
} from './types.ts';

/**
 * 1. 処理名: デフォルトレイヤーID定数
 * 2. 処理概要: プロジェクト初期化時に作成される基本レイヤーの識別子
 * 3. 実装理由: レイヤー未指定のコントロールを統一的に紐づけるため
 */
export const DEFAULT_LAYER_ID = 'layer_default';

/**
 * 1. 処理名: HUDレイヤーID定数
 * 2. 処理概要: HUD部品を自動配置する標準HUDレイヤーの識別子
 * 3. 実装理由: HUD部品を専用のHUDレイヤーで一括表示・管理できるようにするため
 */
export const HUD_LAYER_ID = 'layer_hud';

/**
 * 1. 処理名: デフォルトレイヤー配列生成
 * 2. 処理概要: 常時表示の基本UIレイヤーとHUDレイヤーを含む初期配列を返す
 * 3. 実装理由: 新規プロジェクトや既存JSON読込時の初期レイヤー構成を統一するため
 *
 * @returns UILayer 配列
 */
export function createDefaultLayers(): UILayer[] {
  return [
    { id: DEFAULT_LAYER_ID, name: '基本レイヤー', editorVisible: true },
    { id: HUD_LAYER_ID, name: 'HUD', editorVisible: true },
  ];
}

/**
 * 1. 処理名: 端末サイズプリセット型
 * 2. 処理概要: キャンバス設定パネルで選択可能な端末解像度と向きのプリセットを定義する
 * 3. 実装理由: 縦持ち/横持ちやタブレット比率のワンクリック切替を共通データで管理するため
 */
export interface DevicePreset {
  id: string;
  label: string;
  orientation: 'portrait' | 'landscape';
  width: number;
  height: number;
}

/**
 * 1. 処理名: 端末サイズプリセット一覧
 * 2. 処理概要: 代表的なスマホ縦・横およびタブレット横の論理解像度プリセットを提供する
 * 3. 実装理由: 図鑑12種（390x680, 760x440）を含む標準レイアウト基準を統一するため
 */
export const DEVICE_PRESETS: readonly DevicePreset[] = [
  { id: 'portrait-standard', label: 'スマホ縦 (390×680)', orientation: 'portrait', width: 390, height: 680 },
  { id: 'mobile-s', label: 'Mobile S (360×640)', orientation: 'portrait', width: 360, height: 640 },
  { id: 'mobile-l', label: 'Mobile L (412×915)', orientation: 'portrait', width: 412, height: 915 },
  { id: 'landscape-standard', label: 'スマホ横 (760×440)', orientation: 'landscape', width: 760, height: 440 },
  { id: 'landscape-wide', label: 'スマホワイド横 (844×390)', orientation: 'landscape', width: 844, height: 390 },
  { id: 'tablet-landscape', label: 'タブレット横 (960×720)', orientation: 'landscape', width: 960, height: 720 },
];

/**
 * 1. 処理名: デフォルトアクター生成関数
 * 2. 処理概要: 指定されたアクター種別と座標から標準初期プロパティを持つ ActorNode を生成する
 * 3. 実装理由: レイヤーパネルからのD&D追加時に即座に検証可能な初期値を付与するため
 *
 * @param type アクター種別
 * @param x 初期X座標
 * @param y 初期Y座標
 * @param id 一意ID
 * @returns 生成された ActorNode
 */
export function createDefaultActor(type: ActorType, x: number, y: number, id: string): ActorNode {
  const presets: Record<ActorType, Omit<ActorNode, 'id' | 'x' | 'y'>> = {
    actor_player: {
      type: 'actor_player',
      name: 'プレイヤー',
      angle: 0,
      props: {
        speed: 185,
        maxHp: 100,
        maxAmmo: 12,
        initialUlt: 40,
        autoAttackMode: 'none',
        autoAttackRange: 260,
        autoAttackCooldown: 0.45,
      },
    },
    actor_enemy: {
      type: 'actor_enemy',
      name: '敵Mob',
      props: { maxHp: 60, patrolSpeed: 48, respawn: true },
    },
    actor_chest: {
      type: 'actor_chest',
      name: '宝箱',
      props: {},
    },
    actor_resource: {
      type: 'actor_resource',
      name: '採取資源',
      props: { resourceKind: 'tree', maxHp: 50, respawn: true },
    },
    actor_vehicle: {
      type: 'actor_vehicle',
      name: '駐車車両',
      angle: 0,
      props: { maxSpeed: 310, steerRate: 2.8 },
    },
    actor_building: {
      type: 'actor_building',
      name: '建築物',
      props: { buildingKind: 'wall', maxHp: 120 },
    },
  };

  return {
    id,
    x,
    y,
    ...presets[type],
  };
}

/**
 * 1. 処理名: デフォルトコントローラ部品生成関数
 * 2. 処理概要: 指定された部品種別と座標から標準プロパティを持つ ControlNode を生成する
 * 3. 実装理由: D&Dパレットから配置した直後から入力反応する部品テンプレートを提供するため
 *
 * @param type 部品種別
 * @param x 初期X座標（レイヤー起点からの相対値）
 * @param y 初期Y座標（レイヤー起点からの相対値）
 * @param id 一意ID
 * @param layer 所属レイヤー（省略時は left）
 * @param layerId 所属UIレイヤーID（省略時は DEFAULT_LAYER_ID）
 * @returns 生成された ControlNode
 */
export function createDefaultControl(
  type: ControlType,
  x: number,
  y: number,
  id: string,
  layer: ControlLayer = 'left',
  layerId: string = DEFAULT_LAYER_ID,
): ControlNode {
  const presets: Record<ControlType, Omit<ControlNode, 'id' | 'layer'>> = {
    ui_move_stick: {
      type: 'ui_move_stick',
      name: '移動スティック',
      transform: { x, y, r: 56, knobR: 23, mirrorOnLeftHanded: true },
      appearance: { shape: 'circle', label: 'MOVE', color: '#2563eb' },
      behavior: { floating: true, deadzone: 0.14 },
      actions: { onMove: { type: 'move' } },
    },
    ui_aim_stick: {
      type: 'ui_aim_stick',
      name: 'エイムスティック',
      transform: { x, y, r: 44, knobR: 18, mirrorOnLeftHanded: true },
      appearance: { shape: 'circle', label: 'AIM', color: '#dc2626' },
      behavior: { tapAutoAim: true, releaseFire: true, cancelMode: 'center', deadzone: 0.16 },
      actions: { onTap: { type: 'fire_auto' }, onAimRelease: { type: 'fire_manual' } },
    },
    ui_button: {
      type: 'ui_button',
      name: 'アクションボタン',
      transform: { x, y, r: 36, mirrorOnLeftHanded: true },
      appearance: { shape: 'circle', label: '攻撃', subLabel: 'ACT', primary: true },
      behavior: { holdable: false },
      actions: { onPress: { type: 'fire_auto' } },
    },
    ui_slider: {
      type: 'ui_slider',
      name: 'アナログスライダー',
      transform: { x, y, w: 186, h: 34, mirrorOnLeftHanded: true },
      appearance: { shape: 'pill', label: 'GAS SLIDER' },
      behavior: { axis: 'x', fullRatio: 0.75, showPedalGlyph: true },
      actions: { onValueChange: { type: 'analog_throttle' } },
    },
    ui_shift_slider: {
      type: 'ui_shift_slider',
      name: '上スライド切替スライダー',
      transform: { x, y, w: 96, h: 84, mirrorOnLeftHanded: true },
      appearance: { shape: 'rect', label: 'ブレーキ', subLabel: '後進' },
      behavior: { switchRatio: 0.5 },
      actions: { onHold: { type: 'brake' }, onSlideHold: { type: 'reverse_button' } },
    },
    ui_gesture_zone: {
      type: 'ui_gesture_zone',
      name: '全面ジェスチャー',
      transform: { x, y, w: 390, h: 520 },
      appearance: { shape: 'rect', label: 'GESTURE PAD' },
      behavior: { tapMaxMs: 260, flickMinDist: 34, flickMaxMs: 230, holdChargeMs: 380 },
      actions: {
        onMove: { type: 'move' },
        onTap: { type: 'melee_combo' },
        onFlick: { type: 'dash_roll' },
        onLongHoldRelease: { type: 'charge_shot' },
      },
    },
    ui_cancel_zone: {
      type: 'ui_cancel_zone',
      name: 'キャンセル領域',
      transform: { x, y, r: 34, mirrorOnLeftHanded: true },
      appearance: { shape: 'circle', label: '×', subLabel: 'CANCEL', color: '#dc2626' },
      actions: {},
    },
    ui_menu_button: {
      type: 'ui_menu_button',
      name: 'オプションメニュー',
      transform: { x, y, r: 18, mirrorOnLeftHanded: false },
      appearance: { shape: 'circle', label: '•••', color: '#0f172a' },
      behavior: {
        menuItems: [
          { id: 'toggle_lh', label: '左利き反転', action: { type: 'toggle_state', params: { key: 'leftHanded' } } },
        ],
      },
      actions: { onPress: { type: 'open_options_menu' } },
    },
    ui_inventory_slots: {
      type: 'ui_inventory_slots',
      name: 'インベントリスロット',
      transform: { x, y, w: 196, h: 52, mirrorOnLeftHanded: false },
      appearance: { shape: 'rect', label: 'SLOTS', color: '#2563eb' },
      behavior: {
        visibleSlots: 4,
        maxSlots: 6,
        slotLayout: 'horizontal',
        slotAngle: -30,
        fanRadius: 92,
        fanStartAngle: -150,
        fanSweepAngle: 90,
      },
      actions: { onTap: { type: 'select_inventory_slot' } },
    },
    ui_hud: {
      type: 'ui_hud',
      name: 'HUD',
      transform: { x, y, w: 164, h: 38, mirrorOnLeftHanded: false },
      appearance: { shape: 'rect', label: 'STATUS HUD', subLabel: 'HP / ULT', color: '#0f172a' },
      behavior: { hudKind: 'status_bar' },
      actions: {},
    },
  };

  return { id, layer, layerId, ...presets[type] };
}

/**
 * 1. 処理名: デフォルトステートマシン生成関数
 * 2. 処理概要: 徒歩と車両乗車の2状態を持つ標準ステートマシン定義を返す
 * 3. 実装理由: エディタ上でステートマシンを新規追加・初期化する際の標準テンプレートとするため
 *
 * @returns VPadStateMachine オブジェクト
 */
export function createDefaultStateMachine(): VPadStateMachine {
  return {
    initialStateId: 'on_foot',
    states: [
      { id: 'on_foot', name: '徒歩' },
      { id: 'in_vehicle', name: '車両乗車' },
    ],
  };
}

/**
 * 1. 処理名: 空プロジェクト雛形生成関数
 * 2. 処理概要: 新規作成時の標準 VPadProject（横持ち 760×440・基本アクター付き）を返す
 * 3. 実装理由: エディタ初回起動時にすぐ編集・実行できるベース状態を提供するため
 *
 * @returns 初期 VPadProject オブジェクト
 */
export function createEmptyProject(): VPadProject {
  return {
    schemaVersion: '1.0.0',
    meta: {
      id: 'untitled-project',
      name: '新規コントローラー設計',
      description: 'カスタム仮想コントローラー設計',
    },
    canvas: {
      orientation: 'landscape',
      allowOrientationSwitch: true,
      width: 760,
      height: 440,
      safeArea: { top: 10, right: 14, bottom: 10, left: 14 },
      hudClearanceZones: [{ x: 0, y: 0, w: 760, h: 52 }],
    },
    stateMachine: createDefaultStateMachine(),
    initialState: {
      leftHanded: false,
    },
    layers: createDefaultLayers(),
    actors: [
      createDefaultActor('actor_player', 380, 220, 'player_1'),
      createDefaultActor('actor_enemy', 520, 150, 'enemy_1'),
    ],
    controls: [
      createDefaultControl('ui_move_stick', 112, -104, 'ctrl_move', 'left'),
      createDefaultControl('ui_button', -96, -96, 'ctrl_atk', 'right'),
    ],
  };
}
