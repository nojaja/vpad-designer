/**
 * 1. 処理名: プロジェクトメタデータ型
 * 2. 処理概要: .vpad.json プロジェクトの識別子・表示名・説明・タグ等を保持する
 * 3. 実装理由: サンプル12種およびユーザー保存プロジェクトのメタ情報を統一管理するため
 */
export interface VPadMeta {
  id: string;
  name: string;
  description?: string;
  author?: string;
  tags?: string[];
}

/**
 * 1. 処理名: セーフエリア余白型
 * 2. 処理概要: 端末の上下左右のセーフエリア余白（px）を定義する
 * 3. 実装理由: スマホ実機およびDevice Frameの非干渉ガイド描画に使用するため
 */
export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * 1. 処理名: 矩形領域型
 * 2. 処理概要: 論理キャンバス上の矩形座標 (x, y, w, h) を表す
 * 3. 実装理由: HUDクリアランス領域やフローティングスティックのタッチ領域定義で共通利用するため
 */
export interface RectBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * 1. 処理名: キャンバス設定型
 * 2. 処理概要: 端末の向き・論理解像度・セーフエリア・HUD非干渉領域を定義する
 * 3. 実装理由: 縦持ち/横持ちおよび端末比率変更をデータ駆動で表現するため
 */
export interface VPadCanvasConfig {
  orientation: 'portrait' | 'landscape';
  allowOrientationSwitch?: boolean;
  width: number;
  height: number;
  safeArea: SafeAreaInsets;
  hudClearanceZones: RectBounds[];
  notchPolicy?: 'exclude' | 'include';
}

/**
 * 1. 処理名: ダミーアクター種別型
 * 2. 処理概要: 仮想コントローラーの検証対象となる6種類のダミーアクター種別を定義する
 * 3. 実装理由: 仕様書 schema-and-runtime に準拠した汎用アクター分類を型安全に扱うため
 */
export type ActorType =
  | 'actor_player'
  | 'actor_enemy'
  | 'actor_chest'
  | 'actor_resource'
  | 'actor_vehicle'
  | 'actor_building';

/**
 * 1. 処理名: ダミーアクター固有プロパティ型
 * 2. 処理概要: プレイヤー・敵・資源・建築物・車両ごとのシミュレーションパラメータを保持する
 * 3. 実装理由: 12パターンの挙動をハードコードせずデータ定義のみで再現するため
 */
export interface ActorProps {
  speed?: number;
  maxHp?: number;
  maxAmmo?: number;
  initialUlt?: number;
  autoAttackMode?: 'none' | 'on_stop' | 'in_vision_cone';
  autoAttackRange?: number;
  autoAttackCooldown?: number;
  squadCount?: number;
  weapons?: string[];
  patrolSpeed?: number;
  respawn?: boolean;
  resourceKind?: 'tree' | 'rock';
  buildingKind?: 'wall' | 'turret';
  maxSpeed?: number;
  steerRate?: number;
}

/**
 * 1. 処理名: ダミーアクターノード型
 * 2. 処理概要: キャンバス上に配置されるダミーアクターの初期座標・向き・プロパティを定義する
 * 3. 実装理由: レイヤーパネルとキャンバスD&Dによるアクター配置・編集を可能にするため
 */
export interface ActorNode {
  id: string;
  type: ActorType;
  name: string;
  x: number;
  y: number;
  angle?: number;
  visible?: boolean;
  locked?: boolean;
  visibleInStates?: string[];
  controllableInStates?: string[];
  props: ActorProps;
}

/**
 * 1. 処理名: コントローラUI所属レイヤー型
 * 2. 処理概要: コントローラUIの配置起点（9アンカー：上中下×左中央右）を定義する
 * 3. 実装理由: クライアント端末ごとの画面サイズ差に対して上下左右・中央の起点基準で柔軟に配置するため
 */
export type ControlLayer =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'middle-center'
  | 'middle-right'
  | 'left'
  | 'center'
  | 'right';

/**
 * 1. 処理名: 移動スティック動作方式型
 * 2. 処理概要: ui_move_stick の移動と向きの連動方式（方向追随 / 移動のみ / 方向のみ）を定義する
 * 3. 実装理由: ツインスティックやスロットル併用など操作体系に応じた移動・旋回制御を切り替えるため
 */
export type MoveStickMode = 'follow_direction' | 'move_only' | 'direction_only';

/**
 * 1. 処理名: UI表示レイヤー定義型
 * 2. 処理概要: 表示条件式（visibleWhen）とエディタ上での表示有無をレイヤー単位で管理する
 * 3. 実装理由: 条件付きUIのグループ管理と編集時の視認性切替を容易にするため
 */
export interface UILayer {
  id: string;
  name: string;
  visibleInStates?: string[];
  editorVisible?: boolean;
}

/**
 * 1. 処理名: コントローラUI部品種別型
 * 2. 処理概要: キャンバスに配置可能な10種類の仮想コントローラー部品種別を定義する
 * 3. 実装理由: 図鑑12種およびユーザー設計を汎用部品の組み合わせで構築するため
 */
export type ControlType =
  | 'ui_move_stick'
  | 'ui_aim_stick'
  | 'ui_button'
  | 'ui_slider'
  | 'ui_shift_slider'
  | 'ui_gesture_zone'
  | 'ui_cancel_zone'
  | 'ui_menu_button'
  | 'ui_inventory_slots'
  | 'ui_hud';

/**
 * 1. 処理名: インベントリスロット配置方式型
 * 2. 処理概要: インベントリスロットの水平・斜め・扇形配置モードを定義する
 * 3. 実装理由: 水平バーに加えて斜め・扇形の自由なスロット配置をデータ駆動で表現するため
 */
export type InventorySlotLayoutMode = 'horizontal' | 'diagonal' | 'fan';

/**
 * 1. 処理名: HUDウィジェット種別型
 * 2. 処理概要: HUD部品（ui_hud）の表示スタイルを定義する
 * 3. 実装理由: ステータスバー・ミニマップ・残弾表示・タイマー・カスタムHUDを部品として配置可能にするため
 */
export type HudWidgetKind = 'status_bar' | 'minimap' | 'ammo_counter' | 'timer' | 'custom';

/**
 * 1. 処理名: 組み込みアクション種別型
 * 2. 処理概要: ランタイムが実行可能な全39種の組み込みアクション識別子を定義する
 * 3. 実装理由: コントローラUI部品のイベントトリガーとアクター/状態操作を宣言的に紐づけるため
 */
export type ActionType =
  | 'move'
  | 'move_or_steer'
  | 'steer_button'
  | 'gas_button'
  | 'reverse_button'
  | 'analog_throttle'
  | 'brake'
  | 'handbrake'
  | 'dash_roll'
  | 'jump'
  | 'toggle_vehicle'
  | 'fire_auto'
  | 'fire_manual'
  | 'fire_spread'
  | 'fire_aoe'
  | 'melee_combo'
  | 'charge_shot'
  | 'ult_burst'
  | 'rotate_vision'
  | 'reload'
  | 'heal'
  | 'toggle_stealth'
  | 'scan_vision'
  | 'turbo_dual'
  | 'cycle_weapon'
  | 'select_inventory_slot'
  | 'horn'
  | 'swap_character'
  | 'interact_or_attack'
  | 'interact_nearest'
  | 'gather_or_attack'
  | 'toggle_auto'
  | 'toggle_build_mode'
  | 'select_building'
  | 'place_building'
  | 'toggle_pause'
  | 'open_options_menu'
  | 'toggle_state'
  | 'set_state'
  | 'cycle_state'
  | 'transition_state';

/**
 * 1. 処理名: アクションバインディング型
 * 2. 処理概要: 入力イベント発火時に実行するアクション種別と任意パラメータを定義する
 * 3. 実装理由: 同一アクションでも速度・範囲・対象状態キーなどを柔軟に指定可能にするため
 */
export interface ActionBinding {
  type: ActionType;
  params?: Record<string, unknown>;
}

/**
 * 1. 処理名: アクションイベントトリガー型
 * 2. 処理概要: コントローラUI部品が発火しうる入力イベント名の一覧を定義する
 * 3. 実装理由: 押下・長押し・離上・ドラッグ照準・フリック等の多様な入力を統一的に扱うため
 */
export type ActionTrigger =
  | 'onPress'
  | 'onHold'
  | 'onRelease'
  | 'onTap'
  | 'onMove'
  | 'onAimRelease'
  | 'onOuterHold'
  | 'onFlick'
  | 'onLongHoldRelease'
  | 'onValueChange'
  | 'onSlideHold';

/**
 * 1. 処理名: 部品座標・サイズ型
 * 2. 処理概要: コントローラUI部品の位置・半径・幅高・左利き反転フラグを保持する
 * 3. 実装理由: 円形・矩形・ピル型・スライダー部品の幾何情報を統一管理するため
 */
export interface ControlTransform {
  x: number;
  y: number;
  r?: number;
  knobR?: number;
  w?: number;
  h?: number;
  mirrorOnLeftHanded?: boolean;
}

/**
 * 1. 処理名: 部品外観設定型
 * 2. 処理概要: 部品の形状・ラベル・サブテキスト・色・強調状態・設計注釈を保持する
 * 3. 実装理由: WireframeRenderer の描画属性をデータから完全に制御するため
 */
export interface ControlAppearance {
  shape?: 'circle' | 'rect' | 'pill';
  label: string;
  subLabel?: string;
  color?: string;
  primary?: boolean;
  contextMode?: boolean;
  active?: boolean;
  highlight?: boolean;
  annotation?: string;
}

/**
 * 1. 処理名: メニュー項目定義型
 * 2. 処理概要: ui_menu_button 展開時に表示される各項目のラベルと実行アクションを定義する
 * 3. 実装理由: パターン#12のオプションメニュー等をデータ駆動で表現するため
 */
export interface MenuButtonItem {
  id: string;
  label: string;
  action: ActionBinding;
}

/**
 * 1. 処理名: 部品入力挙動設定型
 * 2. 処理概要: スティック・スライダー・ジェスチャー・メニュー部品固有の入力閾値や動作オプションを保持する
 * 3. 実装理由: フローティング原点・外周連射・キャンセル方式等を宣言的に構成するため
 */
export interface ControlBehavior {
  floating?: boolean;
  touchArea?: RectBounds;
  deadzone?: number;
  moveMode?: MoveStickMode;
  outerFireThreshold?: number;
  tapAutoAim?: boolean;
  releaseFire?: boolean;
  aoePreview?: boolean;
  visionConeOnly?: boolean;
  cancelMode?: 'none' | 'center' | 'zone';
  holdable?: boolean;
  hitSlop?: number;
  axis?: 'x' | 'y';
  fullRatio?: number;
  showPedalGlyph?: boolean;
  /** ui_shift_slider: 上スライド量（0..1、部品高さの1/2を1とする）がこの値以上で onSlideHold へ切り替える。既定 0.5 */
  switchRatio?: number;
  tapMaxMs?: number;
  flickMinDist?: number;
  flickMaxMs?: number;
  holdChargeMs?: number;
  menuItems?: MenuButtonItem[];
  visibleSlots?: number;
  maxSlots?: number;
  slotLayout?: InventorySlotLayoutMode;
  slotAngle?: number;
  mirrorSlotOrder?: boolean;
  fanRadius?: number;
  fanStartAngle?: number;
  fanSweepAngle?: number;
  hudKind?: HudWidgetKind;
}

/**
 * 1. 処理名: 状態別オーバーライド型
 * 2. 処理概要: 条件式が真のときに部品プロパティをドットパス形式で上書きするルールを定義する
 * 3. 実装理由: 接近変容・乗降切替・端末比率別配列をハードコードなしで実現するため
 */
export interface StateOverrideRule {
  when: string;
  patch: Record<string, unknown>;
}

/**
 * 1. 処理名: コントローラUI部品ノード型
 * 2. 処理概要: 画面上に配置される1つのコントローラUI部品の完全な定義を表す
 * 3. 実装理由: .vpad.json の controls 配列要素およびエディタ/ランタイム間の共通データモデルとするため
 */
export interface ControlNode {
  id: string;
  type: ControlType;
  name: string;
  layer?: ControlLayer;
  layerId?: string;
  targetActorId?: string;
  zIndex?: number;
  visible?: boolean;
  locked?: boolean;
  ignoreHudClearance?: boolean;
  visibleWhen?: string;
  transform: ControlTransform;
  appearance: ControlAppearance;
  behavior?: ControlBehavior;
  actions: Partial<Record<ActionTrigger, ActionBinding>>;
  stateOverrides?: StateOverrideRule[];
}

/**
 * 1. 処理名: ステートマシン状態定義型
 * 2. 処理概要: エディタ側で定義するUI表示切替・アクター制御用の1つの状態（ステート）を表す
 * 3. 実装理由: コントローラ内部の状態遷移を持たせず、ゲーム側の状態遷移をデータとして表現するため
 */
export interface StateMachineState {
  id: string;
  name: string;
  description?: string;
}

/**
 * 1. 処理名: VPadステートマシン定義型
 * 2. 処理概要: コントローラ表示とダミーアクター操作対象を切り替えるステートマシン全体を保持する
 * 3. 実装理由: レイヤー表示・アクター表示/操作対象・アクション遷移を一元的に参照するため
 */
export interface VPadStateMachine {
  initialStateId: string;
  states: StateMachineState[];
}

/**
 * 1. 処理名: 状態変数所有権型
 * 2. 処理概要: 状態変数の真実のソース（SSOT）と変更主体（VPad UI / ゲーム側 / 外部設定）を定義する
 * 3. 実装理由: 設計書出力および Lint における状態所有権の明文化と未トリガー誤検知の防止のため
 */
export type StateOwner = 'vpad' | 'game' | 'external';

/**
 * 1. 処理名: 状態変数メタデータ型
 * 2. 処理概要: initialState 各キーの所有権（owner）・許容値域（allowedValues）・補足説明を保持する
 * 3. 実装理由: ゲーム側SSOT状態や外部設定画面からの注入状態・値域をスキーマ上で宣言可能にするため
 */
export interface StateVariableMeta {
  owner?: StateOwner;
  allowedValues?: StatePrimitive[];
  description?: string;
}

/**
 * 1. 処理名: 状態値型
 * 2. 処理概要: initialState および実行時状態マップに格納できるプリミティブ値を定義する
 * 3. 実装理由: JSONシリアライズ可能かつ式評価器で安全に扱える型に限定するため
 */
export type StatePrimitive = boolean | number | string;

/**
 * 1. 処理名: VPadプロジェクトルートスキーマ型
 * 2. 処理概要: .vpad.json ファイル全体のルートデータ構造を定義する
 * 3. 実装理由: 保存・読込・WebRTCスナップショット同期・ランタイム初期化の単一正準スキーマとするため
 */
export interface VPadProject {
  schemaVersion: '1.0.0';
  meta: VPadMeta;
  canvas: VPadCanvasConfig;
  stateMachine?: VPadStateMachine;
  initialState: Record<string, StatePrimitive>;
  stateMeta?: Record<string, StateVariableMeta>;
  layers?: UILayer[];
  actors: ActorNode[];
  controls: ControlNode[];
}
