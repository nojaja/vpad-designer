import {
  getUsableBounds,
  mirrorRectXInUsableArea,
  mirrorXInUsableArea,
  resolveTouchArea,
  toAbsolutePosition,
} from '../schema/layout.ts';
import type {
  ActionBinding,
  ActionType,
  ActorNode,
  ControlNode,
  MenuButtonItem,
  MoveStickMode,
  RectBounds,
  SafeAreaInsets,
  StatePrimitive,
  UILayer,
  VPadProject,
} from '../schema/types.ts';
import { type ExpressionContext, evaluateExpression } from './ExpressionEval.ts';

/**
 * 1. 処理名: ランタイム初期化オプション型
 * 2. 処理概要: VPadRuntime の動作モード（編集プレビューモードか実行モードか）を指定する
 * 3. 実装理由: エディット時は visibleWhen を無視しレイヤーの editorVisible のみで表示制御するため
 */
export interface VPadRuntimeOptions {
  editMode?: boolean;
  previewStateId?: string;
}

/**
 * 1. 処理名: 解決済みコントロール型
 * 2. 処理概要: visibleWhen / stateOverrides / 左利き反転 / テンプレート展開後の実行時コントロール定義
 * 3. 実装理由: 入力ルーターと描画エンジンが同一の解決済み座標・外観を参照できるようにするため
 */
export interface ResolvedControl extends ControlNode {
  resolvedVisible: boolean;
}

/**
 * 1. 処理名: 実行時プレイヤー状態型
 * 2. 処理概要: 座標・向き・HP・弾薬・必殺ゲージ・乗車/ステルス/建築等の動的状態を表す
 * 3. 実装理由: 停止時に破棄可能なランタイム一時状態を定義データから分離するため
 */
export interface RuntimePlayerState {
  x: number;
  y: number;
  angle: number;
  aimAngle: number;
  moveX: number;
  moveY: number;
  speed: number;
  hp: number;
  maxHp: number;
  ammo: number;
  maxAmmo: number;
  ultCharge: number;
  inVehicle: boolean;
  stealth: boolean;
  autoMode: boolean;
  buildMode: boolean;
  buildSelected: 'wall' | 'turret';
  weaponIdx: number;
  weapons: string[];
  turboActive: boolean;
  paused: boolean;
  autoAttackMode: 'none' | 'on_stop' | 'in_vision_cone';
  autoAttackRange: number;
  autoAttackCooldown: number;
  autoAttackTimer: number;
  visionScanTimer: number;
  vehicleSpeed: number;
  vehicleMaxSpeed: number;
  vehicleSteerRate: number;
  squadCount: number;
  comboStep: number;
  dashTimer: number;
  jumpTimer: number;
}

/**
 * 1. 処理名: 実行時アクターエンティティ型
 * 2. 処理概要: 敵・宝箱・資源・車両・建築物のシミュレーション中の位置と状態を表す
 * 3. 実装理由: 攻撃・採取・開封・運転などのインタラクション結果を記録するため
 */
export interface RuntimeActorEntity {
  id: string;
  type: ActorNode['type'];
  name: string;
  x: number;
  y: number;
  angle: number;
  hp: number;
  maxHp: number;
  opened: boolean;
  occupied: boolean;
  patrolSpeed: number;
  patrolDir: number;
  respawn: boolean;
  respawnTimer: number;
  resourceKind?: 'tree' | 'rock';
  buildingKind?: 'wall' | 'turret';
  visible?: boolean;
  visibleInStates?: string[];
  controllableInStates?: string[];
}

/**
 * 1. 処理名: 弾丸・エフェクト型
 * 2. 処理概要: 発射された弾丸または範囲エフェクトの位置・速度・寿命を保持する
 * 3. 実装理由: 60fpsシミュレーションループで射撃や範囲攻撃を可視化・判定するため
 */
export interface RuntimeProjectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  ttl: number;
  damage: number;
  color: string;
  kind: 'bullet' | 'aoe' | 'slash';
}

/**
 * 1. 処理名: 波紋エフェクト型
 * 2. 処理概要: ジャンプ・回避・クラクション等の視覚波紋の位置・半径・寿命を保持する
 * 3. 実装理由: WireframeRenderer がアクションのフィードバックを視認可能に描画するため
 */
export interface RuntimeEffect {
  x: number;
  y: number;
  r: number;
  color: string;
  life: number;
  maxLife: number;
}

/**
 * 1. 処理名: フローティングテキスト型
 * 2. 処理概要: 画面上に浮かび上がって消えるテキスト表示の状態を保持する
 * 3. 実装理由: JUMP・HONK・COMBO・RELOAD 等の操作結果フィードバックを再現するため
 */
export interface RuntimeFloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

/**
 * 1. 処理名: アクション実行ペイロード型
 * 2. 処理概要: スティックの方向ベクトル・スライダー値・リリース座標等の入力値を渡す
 * 3. 実装理由: 各種UI部品の連続値入力を汎用アクションハンドラへ伝達するため
 */
export interface ActionPayload {
  dx?: number;
  dy?: number;
  mag?: number;
  value?: number;
  angle?: number;
  slotIndex?: number;
  moveMode?: MoveStickMode;
}

/**
 * 1. 処理名: アクションハンドラ関数型
 * 2. 処理概要: 組み込みアクション1種別の実行関数シグネチャを定義する
 * 3. 実装理由: 39種アクションをテーブル駆動で均一にディスパッチするため
 */
type ActionHandler = (runtime: VPadRuntime, binding: ActionBinding, payload: ActionPayload) => void;

const ACTOR_TYPE_ALIASES: Record<string, ActorNode['type']> = {
  chest: 'actor_chest',
  actor_chest: 'actor_chest',
  enemy: 'actor_enemy',
  actor_enemy: 'actor_enemy',
  resource: 'actor_resource',
  actor_resource: 'actor_resource',
  vehicle: 'actor_vehicle',
  car: 'actor_vehicle',
  actor_vehicle: 'actor_vehicle',
  building: 'actor_building',
  actor_building: 'actor_building',
  player: 'actor_player',
  actor_player: 'actor_player',
};

/**
 * 1. 処理名: ドットパス値設定ヘルパー
 * 2. 処理概要: "appearance.label" のようなドット区切りパスでネストオブジェクトのプロパティを上書きする
 * 3. 実装理由: stateOverrides.patch をデータ駆動で安全に適用するため
 *
 * @param target 上書き対象オブジェクト
 * @param dotPath ドット区切りキーパス
 * @param value 設定値
 * @returns なし
 */
function setByDotPath(target: Record<string, unknown>, dotPath: string, value: unknown): void {
  const parts = dotPath.split('.');
  let current: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = parts[i];
    const next = current[part];
    if (typeof next !== 'object' || next === null) {
      current[part] = {};
    }
    current = current[part] as Record<string, unknown>;
  }
  const lastKey = parts[parts.length - 1];
  if (lastKey) {
    current[lastKey] = value;
  }
}

/**
 * 1. 処理名: コントロール複製ヘルパー
 * 2. 処理概要: ControlNode をランタイム上書き用にディープクローンする
 * 3. 実装理由: stateOverrides やミラー変換が元の定義データを破壊しないようにするため
 *
 * @param ctrl 複製元の ControlNode
 * @returns 複製された ControlNode
 */
function cloneControl(ctrl: ControlNode): ControlNode {
  return JSON.parse(JSON.stringify(ctrl)) as ControlNode;
}

/**
 * 1. 処理名: テンプレート文字列展開ヘルパー
 * 2. 処理概要: subLabel 内の {ammo} や {ultCharge} 等のプレースホルダを現在値へ置換する
 * 3. 実装理由: 弾数やゲージ割合などの動的ラベルをデータ定義のみで表現するため
 *
 * @param template テンプレート文字列
 * @param player 現在のプレイヤー状態
 * @returns 展開後の文字列
 */
function formatSubLabel(template: string | undefined, player: RuntimePlayerState): string | undefined {
  if (!template) return template;
  const tokens: Record<string, string> = {
    '{ammo}': String(player.ammo),
    '{maxAmmo}': String(player.maxAmmo),
    '{ultCharge}': String(Math.floor(player.ultCharge)),
    '{weaponNum}': String(player.weaponIdx + 1),
    '{stealthText}': player.stealth ? 'ON' : 'OFF',
    '{autoText}': player.autoMode ? 'ON' : 'OFF',
    '{turboText}': player.turboActive ? 'ACTIVE' : 'HOLD',
    '{buildSelected}': player.buildSelected.toUpperCase(),
  };
  let result = template;
  for (const [key, val] of Object.entries(tokens)) {
    result = result.replaceAll(key, val);
  }
  return result;
}

/**
 * 1. 処理名: アクションハンドラマップ生成
 * 2. 処理概要: 全39種の組み込みアクションに対応する実行関数マップを構築する
 * 3. 実装理由: 巨大な switch 文による認知的複雑度超過を避け、アクションを均一に管理するため
 *
 * @returns ActionType ごとのハンドラマップ
 */
function buildActionHandlers(): Record<ActionType, ActionHandler> {
  return {
    move: (rt, _b, p) => rt.setMoveVector(p.dx ?? 0, p.dy ?? 0, p.moveMode),
    move_or_steer: (rt, _b, p) => {
      if (rt.player.inVehicle && !p.moveMode) {
        rt.steerInput = p.dx ?? 0;
      } else {
        rt.setMoveVector(p.dx ?? 0, p.dy ?? 0, p.moveMode);
      }
    },
    steer_button: (rt, b, p) => {
      const dir = typeof b.params?.dir === 'number' ? b.params.dir : (p.dx ?? 0);
      rt.steerInput = dir;
    },
    gas_button: (rt) => {
      rt.throttleInput = 1;
    },
    reverse_button: (rt) => {
      rt.throttleInput = -0.6;
    },
    analog_throttle: (rt, _b, p) => {
      rt.throttleInput = Math.max(0, Math.min(1, p.value ?? 0));
    },
    brake: (rt) => {
      rt.brakeInput = true;
      rt.throttleInput = 0;
    },
    handbrake: (rt) => {
      rt.handbrakeInput = true;
    },
    dash_roll: (rt) => rt.performDash(),
    jump: (rt) => rt.performJump(),
    toggle_vehicle: (rt) => rt.toggleVehicle(),
    fire_auto: (rt) => rt.fireAutoNearest(),
    fire_manual: (rt, _b, p) => {
      const a = rt.getDisplayAngle();
      rt.fireInDirection(p.dx ?? Math.cos(a), p.dy ?? Math.sin(a));
    },
    fire_spread: (rt, b, p) => {
      const a = rt.getDisplayAngle();
      rt.fireSpread(p.dx ?? Math.cos(a), p.dy ?? Math.sin(a), Number(b.params?.count ?? 3));
    },
    fire_aoe: (rt, _b, p) => rt.fireAoe(p.dx ?? 0, p.dy ?? 0),
    melee_combo: (rt) => rt.performMeleeCombo(),
    charge_shot: (rt) => rt.fireSpread(Math.cos(rt.player.angle), Math.sin(rt.player.angle), 5),
    ult_burst: (rt) => rt.performUltBurst(),
    rotate_vision: (rt, _b, p) => {
      const dx = p.dx ?? 0;
      const dy = p.dy ?? 0;
      if (Math.hypot(dx, dy) > 0.1) {
        rt.player.aimAngle = Math.atan2(dy, dx);
      }
    },
    reload: (rt) => {
      rt.player.ammo = rt.player.maxAmmo;
      rt.addFloatingText(rt.player.x, rt.player.y - 22, 'RELOAD', '#2563eb');
      rt.logEvent('RELOAD');
    },
    heal: (rt) => {
      rt.player.hp = Math.min(rt.player.maxHp, rt.player.hp + 30);
      rt.addFloatingText(rt.player.x, rt.player.y - 22, '+30 HP', '#16a34a');
      rt.logEvent('HEAL');
    },
    toggle_stealth: (rt) => {
      rt.player.stealth = !rt.player.stealth;
      rt.state.stealth = rt.player.stealth;
    },
    scan_vision: (rt) => {
      rt.player.visionScanTimer = 3.0;
      rt.addEffect(rt.player.x, rt.player.y, 120, '#0284c7');
      rt.logEvent('SCAN');
    },
    turbo_dual: (rt, _b, p) => {
      rt.player.turboActive = (p.value ?? 1) > 0;
    },
    cycle_weapon: (rt) => {
      rt.player.weaponIdx = (rt.player.weaponIdx + 1) % Math.max(1, rt.player.weapons.length);
      rt.state.weaponIdx = rt.player.weaponIdx;
      const wepName = rt.player.weapons[rt.player.weaponIdx] ?? `W${rt.player.weaponIdx + 1}`;
      rt.addFloatingText(rt.player.x, rt.player.y - 22, wepName, '#0f172a');
    },
    select_inventory_slot: (rt, b, p) => {
      const rawIdx = typeof p.slotIndex === 'number' ? p.slotIndex : Number(b.params?.slotIndex ?? 0);
      const idx = Number.isFinite(rawIdx) ? Math.max(0, Math.floor(rawIdx)) : 0;
      rt.player.weaponIdx = idx;
      rt.state.weaponIdx = idx;
      const wepName = rt.player.weapons[idx % Math.max(1, rt.player.weapons.length)] ?? `Slot ${idx + 1}`;
      rt.addFloatingText(rt.player.x, rt.player.y - 22, wepName, '#0284c7');
      rt.logEvent(`SLOT:${idx + 1}`);
    },
    horn: (rt) => rt.performHorn(),
    swap_character: (rt) => rt.logEvent('SWAP_CHARACTER'),
    interact_or_attack: (rt) => rt.interactOrAttack(),
    interact_nearest: (rt) => rt.interactNearestChest(),
    gather_or_attack: (rt) => rt.gatherOrAttack(),
    toggle_auto: (rt) => {
      rt.player.autoMode = !rt.player.autoMode;
      rt.state.autoMode = rt.player.autoMode;
    },
    toggle_build_mode: (rt) => {
      const states = rt.project.stateMachine?.states ?? [];
      if (states.some((s) => s.id === 'build_mode') && states.some((s) => s.id === 'on_foot')) {
        rt.transitionState(undefined, ['on_foot', 'build_mode']);
        rt.player.buildMode = rt.currentStateId === 'build_mode';
        rt.state.buildMode = rt.player.buildMode;
        return;
      }
      rt.player.buildMode = !rt.player.buildMode;
      rt.state.buildMode = rt.player.buildMode;
    },
    select_building: (rt, b) => {
      const kind = b.params?.kind === 'turret' ? 'turret' : 'wall';
      rt.player.buildSelected = kind;
      rt.state.buildSelected = kind;
    },
    place_building: (rt) => rt.placeBuilding(),
    toggle_pause: (rt) => {
      rt.player.paused = !rt.player.paused;
      rt.state.paused = rt.player.paused;
    },
    open_options_menu: (rt) => {
      rt.state.menuOpen = !rt.state.menuOpen;
    },
    toggle_state: (rt, b) => rt.toggleStateKey(String(b.params?.key ?? '')),
    set_state: (rt, b) => rt.setStateKey(String(b.params?.key ?? ''), b.params?.value as StatePrimitive),
    cycle_state: (rt, b) => rt.cycleStateKey(String(b.params?.key ?? ''), (b.params?.values as StatePrimitive[]) ?? []),
    transition_state: (rt, b) =>
      rt.transitionState(
        typeof b.params?.targetStateId === 'string' ? b.params.targetStateId : undefined,
        Array.isArray(b.params?.toggleStates) ? (b.params.toggleStates as [string, string]) : undefined,
      ),
  };
}

const ACTION_HANDLERS = buildActionHandlers();

/**
 * 1. 処理名: VPadデータ駆動ランタイムエンジン
 * 2. 処理概要: .vpad.json 定義からワールド状態・物理・AI・条件式・アクション実行を統合管理する
 * 3. 実装理由: PC実行モードとスマホ実機クライアントで100%同一の挙動を保証するため
 */
export class VPadRuntime {
  public readonly project: VPadProject;
  public state: Record<string, StatePrimitive>;
  public player: RuntimePlayerState;
  public actors: RuntimeActorEntity[];
  public projectiles: RuntimeProjectile[] = [];
  public effects: RuntimeEffect[] = [];
  public floatingTexts: RuntimeFloatingText[] = [];
  public inputLogs: string[] = [];
  public steerInput = 0;
  public throttleInput = 0;
  public brakeInput = false;
  public handbrakeInput = false;
  public viewportWidth: number;
  public viewportHeight: number;
  /** 実機セーフエリア（論理キャンバス基準）。null の場合は仮想ノッチ基準で配置する */
  public deviceSafeArea: SafeAreaInsets | null = null;
  public readonly editMode: boolean;
  public currentStateId: string;

  /**
   * 1. 処理名: ランタイム初期化
   * 2. 処理概要: プロジェクト定義のディープクローンから初期状態とアクター群を構築する
   * 3. 実装理由: 停止時に編集データへ安全に戻れるよう定義データを破壊せず実行状態を生成するため
   *
   * @param project VPadProject 定義
   * @param options ランタイム初期化オプション
   */
  constructor(project: VPadProject, options: VPadRuntimeOptions = {}) {
    this.project = project;
    this.editMode = Boolean(options.editMode);
    this.viewportWidth = project.canvas.width;
    this.viewportHeight = project.canvas.height;
    this.currentStateId = options.previewStateId ?? project.stateMachine?.initialStateId ?? '';
    this.state = { ...project.initialState };
    if (this.currentStateId) {
      this.state.currentState = this.currentStateId;
    }
    const playerActor = project.actors.find((a) => a.type === 'actor_player');
    const pProps = playerActor?.props ?? {};
    const vehicleActor = project.actors.find((a) => a.type === 'actor_vehicle');

    this.player = {
      x: playerActor?.x ?? project.canvas.width * 0.5,
      y: playerActor?.y ?? project.canvas.height * 0.45,
      angle: playerActor?.angle ?? 0,
      aimAngle: playerActor?.angle ?? 0,
      moveX: 0,
      moveY: 0,
      speed: pProps.speed ?? 185,
      hp: pProps.maxHp ?? 100,
      maxHp: pProps.maxHp ?? 100,
      ammo: pProps.maxAmmo ?? 12,
      maxAmmo: pProps.maxAmmo ?? 12,
      ultCharge: pProps.initialUlt ?? 40,
      inVehicle: Boolean(this.state.inVehicle),
      stealth: Boolean(this.state.stealth),
      autoMode: Boolean(this.state.autoMode),
      buildMode: Boolean(this.state.buildMode),
      buildSelected: 'wall',
      weaponIdx: 0,
      weapons: pProps.weapons ?? ['Primary', 'Secondary'],
      turboActive: false,
      paused: Boolean(this.state.paused),
      autoAttackMode: pProps.autoAttackMode ?? 'none',
      autoAttackRange: pProps.autoAttackRange ?? 240,
      autoAttackCooldown: pProps.autoAttackCooldown ?? 0.4,
      autoAttackTimer: 0,
      visionScanTimer: 0,
      vehicleSpeed: 0,
      vehicleMaxSpeed: vehicleActor?.props.maxSpeed ?? 300,
      vehicleSteerRate: vehicleActor?.props.steerRate ?? 2.8,
      squadCount: pProps.squadCount ?? 0,
      comboStep: 0,
      dashTimer: 0,
      jumpTimer: 0,
    };

    this.actors = project.actors
      .filter((a) => a.type !== 'actor_player')
      .map((a) => ({
        id: a.id,
        type: a.type,
        name: a.name,
        x: a.x,
        y: a.y,
        angle: a.angle ?? 0,
        hp: a.props.maxHp ?? 60,
        maxHp: a.props.maxHp ?? 60,
        opened: false,
        occupied: false,
        patrolSpeed: a.props.patrolSpeed ?? 45,
        patrolDir: 1,
        respawn: a.props.respawn ?? true,
        respawnTimer: 0,
        resourceKind: a.props.resourceKind,
        buildingKind: a.props.buildingKind,
        visible: a.visible,
        visibleInStates: a.visibleInStates,
        controllableInStates: a.controllableInStates,
      }));
  }

  /**
   * 1. 処理名: 実機ビューポートサイズ設定
   * 2. 処理概要: ランタイムの論理キャンバスサイズを動的に更新する
   * 3. 実装理由: クライアント実機ごとの画面サイズに合わせてレイヤー起点配置を再計算するため
   *
   * @param width 論理キャンバス幅
   * @param height 論理キャンバス高さ
   * @returns なし
   */
  public setViewportSize(width: number, height: number): void {
    this.viewportWidth = Math.max(200, Math.round(width));
    this.viewportHeight = Math.max(200, Math.round(height));
    this.player.x = this.clampX(this.player.x);
    this.player.y = this.clampY(this.player.y);
  }

  /**
   * 1. 処理名: 実機セーフエリア設定
   * 2. 処理概要: 論理キャンバス基準の実機セーフエリア（ノッチ・ホームインジケータ等）を設定または解除する
   * 3. 実装理由: スマホ実機クライアントで仮想ノッチではなく実機の env(safe-area-inset-*) を配置基準にするため
   *
   * @param insets 実機セーフエリア（null で解除し仮想ノッチ基準へ戻す）
   * @returns なし
   */
  public setDeviceSafeArea(insets: SafeAreaInsets | null): void {
    this.deviceSafeArea = insets ? { ...insets } : null;
  }

  /**
   * 1. 処理名: 式評価コンテキスト構築
   * 2. 処理概要: ExpressionEval へ渡す state / player / nearChecker のスナップショットを生成する
   * 3. 実装理由: 条件式から安全な範囲のランタイム状態のみを参照可能にするため
   *
   * @returns ExpressionContext オブジェクト
   */
  public getExpressionContext(): ExpressionContext {
    return {
      state: this.state,
      player: {
        hp: this.player.hp,
        maxHp: this.player.maxHp,
        ammo: this.player.ammo,
        maxAmmo: this.player.maxAmmo,
        ultCharge: this.player.ultCharge,
        inVehicle: this.player.inVehicle,
        stealth: this.player.stealth,
        autoMode: this.player.autoMode,
        buildMode: this.player.buildMode,
        weaponIdx: this.player.weaponIdx,
        x: this.player.x,
        y: this.player.y,
      },
      nearChecker: (actorType: string, distancePx: number) => this.isNearActor(actorType, distancePx),
    };
  }

  /**
   * 1. 処理名: 近接アクター判定
   * 2. 処理概要: 指定種別の未取得/生存アクターがプレイヤーから指定距離以内にあるか判定する
   * 3. 実装理由: 宝箱開封や車両乗車などのコンテキストUI変容をデータ駆動で判定するため
   *
   * @param actorType アクター種別または短縮名
   * @param distancePx 判定距離（px）
   * @returns 指定距離以内に存在すれば true
   */
  public isNearActor(actorType: string, distancePx: number): boolean {
    const resolvedType = ACTOR_TYPE_ALIASES[actorType] ?? (actorType as ActorNode['type']);
    return this.actors.some((actor) => {
      if (actor.type !== resolvedType) return false;
      if (actor.type === 'actor_chest' && actor.opened) return false;
      if (actor.hp <= 0 && (actor.type === 'actor_enemy' || actor.type === 'actor_resource')) return false;
      return Math.hypot(actor.x - this.player.x, actor.y - this.player.y) <= distancePx;
    });
  }

  /**
   * 1. 処理名: コントロール解決処理
   * 2. 処理概要: visibleWhen・stateOverrides・テンプレート・左利き反転を適用した表示コントロール一覧を返す
   * 3. 実装理由: 入力判定と描画の両方が同じ解決済みレイアウトを使用できるようにするため
   *
   * @returns 解決済みコントロール配列
   */
  public resolveControls(): ResolvedControl[] {
    const ctx = this.getExpressionContext();
    const leftHanded = Boolean(this.state.leftHanded);
    const layerMap = new Map<string, UILayer>();
    for (const layer of this.project.layers ?? []) {
      layerMap.set(layer.id, layer);
    }
    const resolved: ResolvedControl[] = [];

    for (const rawCtrl of this.project.controls) {
      const ctrl = this.resolveSingleControl(rawCtrl, ctx, leftHanded, layerMap);
      if (ctrl) resolved.push(ctrl);
    }

    return resolved.sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  }

  /**
   * 1. 処理名: コントロール表示可否判定ヘルパー
   * 2. 処理概要: 編集モード時は editorVisible、実行モード時はレイヤーおよび部品の visibleWhen を評価する
   * 3. 実装理由: 編集時のレイヤー単位表示切替と実行時の条件式表示切替を明確に分離するため
   *
   * @param rawCtrl 元コントロール定義
   * @param layerMap レイヤーIDマップ
   * @param ctx 式評価コンテキスト
   * @returns 表示可能なら true
   */
  private isControlVisible(rawCtrl: ControlNode, layerMap: Map<string, UILayer>, ctx: ExpressionContext): boolean {
    if (rawCtrl.visible === false) return false;
    const layer = rawCtrl.layerId ? layerMap.get(rawCtrl.layerId) : undefined;
    if (layer?.visibleInStates?.length && this.currentStateId && !layer.visibleInStates.includes(this.currentStateId)) {
      return false;
    }
    if (this.editMode) {
      return layer?.editorVisible !== false;
    }
    if (rawCtrl.visibleWhen && !evaluateExpression(rawCtrl.visibleWhen, ctx)) return false;
    return true;
  }

  /**
   * 1. 処理名: アクター表示判定
   * 2. 処理概要: アクターの visible およびステートマシンごとの visibleInStates を評価する
   * 3. 実装理由: ステート切替に応じてフィールド上のダミーアクター表示を切り替えるため
   *
   * @param actor 実行時アクターエンティティ
   * @returns 表示する場合 true
   */
  public isActorVisible(actor: RuntimeActorEntity): boolean {
    if (actor.visible === false) return false;
    if (actor.visibleInStates?.length && this.currentStateId) {
      return actor.visibleInStates.includes(this.currentStateId);
    }
    return true;
  }

  /**
   * 1. 処理名: ステートマシン状態遷移
   * 2. 処理概要: targetStateId または toggleStates に従ってステートマシンの現在状態を切り替える
   * 3. 実装理由: onPress 等のアクションからゲーム状態（徒歩/乗車/建築等）を宣言的に切り替えるため
   *
   * @param targetStateId 直接遷移先のステートID
   * @param toggleStates 2状態トグル用のステートIDペア
   * @returns なし
   */
  public transitionState(targetStateId?: string, toggleStates?: [string, string]): void {
    let nextId = targetStateId;
    if (!nextId && toggleStates && toggleStates.length >= 2) {
      nextId = this.currentStateId === toggleStates[0] ? toggleStates[1] : toggleStates[0];
    }
    if (!nextId) return;
    this.currentStateId = nextId;
    this.state.currentState = nextId;
    if (nextId === 'in_vehicle' || nextId === 'on_foot') {
      this.player.inVehicle = nextId === 'in_vehicle';
      this.state.inVehicle = this.player.inVehicle;
    }
    this.syncControlledVehicle();
    this.logEvent(`STATE:${nextId}`);
  }

  /**
   * 1. 処理名: 操作対象車両同期ヘルパー
   * 2. 処理概要: controllableInStates または inVehicle に応じて車両アクターの乗車状態を同期する
   * 3. 実装理由: ステート切替時に操作対象となるダミーアクターを切り替えるため
   *
   * @returns なし
   */
  private syncControlledVehicle(): void {
    for (const actor of this.actors) {
      if (actor.type !== 'actor_vehicle') continue;
      const controlled = actor.controllableInStates?.length
        ? Boolean(this.currentStateId && actor.controllableInStates.includes(this.currentStateId))
        : this.player.inVehicle;
      actor.occupied = controlled;
    }
  }

  /**
   * 1. 処理名: 単一コントロール解決ヘルパー
   * 2. 処理概要: 1つの ControlNode に対し表示判定・オーバーライド・起点座標解決・ミラー反転を行う
   * 3. 実装理由: resolveControls の認知的複雑度を10以下に抑えるため
   *
   * @param rawCtrl 元コントロール定義
   * @param ctx 式評価コンテキスト
   * @param leftHanded 左利き反転有効フラグ
   * @param layerMap レイヤーIDマップ
   * @returns 解決済みコントロール（非表示時は null）
   */
  private resolveSingleControl(
    rawCtrl: ControlNode,
    ctx: ExpressionContext,
    leftHanded: boolean,
    layerMap: Map<string, UILayer>,
  ): ResolvedControl | null {
    if (!this.isControlVisible(rawCtrl, layerMap, ctx)) return null;

    const ctrl = cloneControl(rawCtrl);
    this.applyOverrides(ctrl, ctx);
    const usable = getUsableBounds(
      this.viewportWidth,
      this.viewportHeight,
      this.project.canvas.orientation,
      this.project.canvas.notchPolicy,
      this.deviceSafeArea,
    );
    const absPos = toAbsolutePosition(
      ctrl.transform.x,
      ctrl.transform.y,
      ctrl.layer,
      this.viewportWidth,
      this.viewportHeight,
      usable,
    );
    ctrl.transform.x = absPos.x;
    ctrl.transform.y = absPos.y;
    if (ctrl.behavior?.touchArea) {
      ctrl.behavior.touchArea = resolveTouchArea(
        ctrl.behavior.touchArea,
        ctrl.layer,
        this.viewportWidth,
        this.viewportHeight,
        usable,
      );
    }
    ctrl.appearance.subLabel = formatSubLabel(ctrl.appearance.subLabel, this.player);

    if (leftHanded && ctrl.transform.mirrorOnLeftHanded) {
      this.applyMirrorTransform(ctrl, usable);
    }
    return { ...ctrl, resolvedVisible: true };
  }

  /**
   * 1. 処理名: 状態オーバーライド適用
   * 2. 処理概要: 条件式が真となったルールの patch を対象コントロールへ順番に適用する
   * 3. 実装理由: 接近変容・乗降・端末配列切替を宣言的に反映するため
   *
   * @param ctrl 複製済みコントロール
   * @param ctx 式評価コンテキスト
   * @returns なし
   */
  private applyOverrides(ctrl: ControlNode, ctx: ExpressionContext): void {
    if (!ctrl.stateOverrides) return;
    for (const rule of ctrl.stateOverrides) {
      if (evaluateExpression(rule.when, ctx)) {
        for (const [dotPath, value] of Object.entries(rule.patch)) {
          setByDotPath(ctrl as unknown as Record<string, unknown>, dotPath, value);
        }
      }
    }
  }

  /**
   * 1. 処理名: 左利きミラー座標変換
   * 2. 処理概要: コントロールの X 座標と touchArea をキャンバス左右反転する
   * 3. 実装理由: leftHanded モード時の片手/両手対称レイアウトを自動生成するため
   *
   * @param ctrl 複製済みコントロール
   * @param usableArea 配置可能エリア矩形
   * @returns なし
   */
  private applyMirrorTransform(ctrl: ControlNode, usableArea: RectBounds): void {
    ctrl.transform.x = mirrorXInUsableArea(ctrl.transform.x, usableArea);
    if (ctrl.behavior?.touchArea) {
      ctrl.behavior.touchArea.x = mirrorRectXInUsableArea(
        ctrl.behavior.touchArea.x,
        ctrl.behavior.touchArea.w,
        usableArea,
      );
    }
  }

  /**
   * 1. 処理名: 組み込みアクション実行
   * 2. 処理概要: ActionBinding に対応するハンドラを呼び出し状態を更新する
   * 3. 実装理由: UIイベントとゲームプレイ反応を汎用的に接続するため
   *
   * @param binding アクション定義
   * @param payload 入力ペイロード
   * @returns なし
   */
  public dispatchAction(binding: ActionBinding, payload: ActionPayload = {}): void {
    const handler = ACTION_HANDLERS[binding.type];
    if (handler) {
      handler(this, binding, payload);
    }
  }

  /**
   * 1. 処理名: 照準向き制御有無判定
   * 2. 処理概要: 現在表示中のUIに独立した照準/視界回転スティックが含まれるか判定する
   * 3. 実装理由: 移動スティックと照準スティックの向き干渉をデータ駆動で防ぐため
   *
   * @returns 独立した照準向きを使用すべきなら true
   */
  public hasAimAngleControl(): boolean {
    return this.resolveControls().some(
      (c) =>
        c.type === 'ui_aim_stick' &&
        (c.actions.onMove?.type === 'rotate_vision' ||
          Boolean(c.behavior?.visionConeOnly) ||
          Boolean(c.behavior?.outerFireThreshold)),
    );
  }

  /**
   * 1. 処理名: 移動のみスティック有効判定
   * 2. 処理概要: 現在の有効コントロールに moveMode === 'move_only' の移動スティックが含まれるか判定する
   * 3. 実装理由: 移動のみ方式のときにエイムスティック等による aimAngle を優先表示するため
   *
   * @returns move_only スティックが有効なら true
   */
  public hasMoveOnlyStick(): boolean {
    return this.resolveControls().some((c) => c.type === 'ui_move_stick' && c.behavior?.moveMode === 'move_only');
  }

  /**
   * 1. 処理名: 照準向き設定
   * 2. 処理概要: プレイヤーの照準向き角度 aimAngle を方向ベクトルから更新する
   * 3. 実装理由: エイムスティック操作時にキャラクターの向きを即時追従させるため
   *
   * @param dx X方向成分
   * @param dy Y方向成分
   * @returns なし
   */
  public setAimVector(dx: number, dy: number): void {
    if (Math.hypot(dx, dy) > 0.1) {
      this.player.aimAngle = Math.atan2(dy, dx);
    }
  }

  /**
   * 1. 処理名: 表示用プレイヤー向き取得
   * 2. 処理概要: 照準スティックまたは移動のみ方式有効時は aimAngle、それ以外は移動方向 angle を返す
   * 3. 実装理由: ツインスティック型や視界コーン型・移動のみ方式で移動方向と照準方向を分離表示するため
   *
   * @returns ラジアン角度
   */
  public getDisplayAngle(): number {
    return this.hasAimAngleControl() || this.hasMoveOnlyStick() ? this.player.aimAngle : this.player.angle;
  }

  /**
   * 1. 処理名: 移動ベクトル設定
   * 2. 処理概要: プレイヤーの移動入力ベクトルと移動向きを移動方式（moveMode）に応じて更新する
   * 3. 実装理由: 方向追随・移動のみ・方向のみの3方式および従来の自動判定を統一的に扱うため
   *
   * @param dx X方向成分 (-1..1)
   * @param dy Y方向成分 (-1..1)
   * @param moveMode 移動スティック方式（省略時は従来の自動判定）
   * @returns なし
   */
  public setMoveVector(dx: number, dy: number, moveMode?: MoveStickMode): void {
    const isDirectionOnly = moveMode === 'direction_only';
    this.player.moveX = isDirectionOnly ? 0 : dx;
    this.player.moveY = isDirectionOnly ? 0 : dy;
    if (moveMode === 'move_only' || Math.hypot(dx, dy) <= 0.1) {
      return;
    }
    this.player.angle = Math.atan2(dy, dx);
    if (moveMode === 'follow_direction' || isDirectionOnly || !this.hasAimAngleControl()) {
      this.player.aimAngle = this.player.angle;
    }
  }

  /**
   * 1. 処理名: フレーム更新ステップ
   * 2. 処理概要: 経過時間 dtSeconds 分の物理移動・AI・自動射撃・弾丸・エフェクト更新を進める
   * 3. 実装理由: 60fps シミュレーションループから呼ばれる中核更新処理のため
   *
   * @param dtSeconds 経過時間（秒）
   * @returns なし
   */
  public step(dtSeconds: number): void {
    if (this.player.paused || this.state.menuOpen) return;
    const dt = Math.min(0.05, Math.max(0, dtSeconds));

    this.updatePlayerMovement(dt);
    this.updateActors(dt);
    this.updateAutoAttack(dt);
    this.updateProjectiles(dt);
    this.updateEffectsAndTexts(dt);
  }

  /**
   * 1. 処理名: 徒歩移動ベクトル解決
   * 2. 処理概要: スティック入力・スロットル入力・AUTOモードの優先順位で徒歩移動ベクトルを算出する
   * 3. 実装理由: updatePlayerMovement の認知的複雑度を10以下に抑えるため
   *
   * @returns 移動ベクトル
   */
  private resolveFootMovementVector(): { mx: number; my: number } {
    const mx = this.player.moveX;
    const my = this.player.moveY;
    if (Math.hypot(mx, my) >= 0.05) {
      return { mx, my };
    }
    if (Math.abs(this.throttleInput) > 0.02) {
      const heading = this.getDisplayAngle();
      return { mx: Math.cos(heading) * this.throttleInput, my: Math.sin(heading) * this.throttleInput };
    }
    if (this.player.autoMode) {
      const autoVec = this.computeAutoModeVector();
      return { mx: autoVec.dx, my: autoVec.dy };
    }
    return { mx: 0, my: 0 };
  }

  /**
   * 1. 処理名: プレイヤー移動更新
   * 2. 処理概要: 徒歩移動・AUTO自動移動または車両物理を1フレーム分進める
   * 3. 実装理由: 乗車状態およびAUTOモードに応じて移動ロジックを切り替えるため
   *
   * @param dt 経過時間（秒）
   * @returns なし
   */
  private updatePlayerMovement(dt: number): void {
    if (this.player.dashTimer > 0) this.player.dashTimer = Math.max(0, this.player.dashTimer - dt);
    if (this.player.jumpTimer > 0) this.player.jumpTimer = Math.max(0, this.player.jumpTimer - dt);
    if (this.player.visionScanTimer > 0) this.player.visionScanTimer = Math.max(0, this.player.visionScanTimer - dt);

    if (this.player.inVehicle) {
      this.updateVehiclePhysics(dt);
      return;
    }

    const { mx, my } = this.resolveFootMovementVector();
    const speedMult = this.player.turboActive ? 1.55 : this.player.stealth ? 0.65 : 1.0;
    const vx = mx * this.player.speed * speedMult;
    const vy = my * this.player.speed * speedMult;
    this.player.x = this.clampX(this.player.x + vx * dt);
    this.player.y = this.clampY(this.player.y + vy * dt);
  }

  /**
   * 1. 処理名: AUTOモード移動ベクトル算出
   * 2. 処理概要: 最寄りの敵または資源へ向かう移動ベクトルを算出し、近接時は自動攻撃を行う
   * 3. 実装理由: パターン#10のAUTOトグル時の自動戦闘/採取挙動を再現するため
   *
   * @returns 正規化移動ベクトル
   */
  private computeAutoModeVector(): { dx: number; dy: number } {
    const target = this.findNearestTarget(420);
    if (!target) return { dx: 0, dy: 0 };
    const dist = Math.hypot(target.x - this.player.x, target.y - this.player.y);
    const ang = Math.atan2(target.y - this.player.y, target.x - this.player.x);
    this.player.angle = ang;
    if (dist > 48) {
      return { dx: Math.cos(ang) * 0.85, dy: Math.sin(ang) * 0.85 };
    }
    if (this.player.autoAttackTimer <= 0) {
      this.fireAutoNearest();
      this.player.autoAttackTimer = 0.55;
    }
    return { dx: 0, dy: 0 };
  }

  /**
   * 1. 処理名: 車両アクター位置同期
   * 2. 処理概要: プレイヤーの位置・向きを乗車中の車両アクターへ反映する
   * 3. 実装理由: 直接移動モードと通常スロットル物理モードの同期処理を共通化するため
   *
   * @returns なし
   */
  private syncVehicleActor(): void {
    const car = this.actors.find((a) => a.type === 'actor_vehicle');
    if (car) {
      car.x = this.player.x;
      car.y = this.player.y;
      car.angle = this.player.angle;
    }
  }

  /**
   * 1. 処理名: 移動スティックによる直接車両移動
   * 2. 処理概要: スロットル/ブレーキ未入力かつ移動ベクトル入力がある場合に車両を直接移動させる
   * 3. 実装理由: 車両乗車時の方向追随/移動のみモードを機能させつつ updateVehiclePhysics の複雑度を10以下に抑えるため
   *
   * @param dt 経過時間（秒）
   * @returns 直接移動を適用した場合は true
   */
  private applyDirectVehicleMove(dt: number): boolean {
    if (Math.hypot(this.player.moveX, this.player.moveY) <= 0.05) return false;
    if (Math.abs(this.throttleInput) > 0.02 || this.brakeInput) return false;
    const vx = this.player.moveX * this.player.vehicleMaxSpeed;
    const vy = this.player.moveY * this.player.vehicleMaxSpeed;
    this.player.x = this.clampX(this.player.x + vx * dt);
    this.player.y = this.clampY(this.player.y + vy * dt);
    this.syncVehicleActor();
    return true;
  }

  /**
   * 1. 処理名: 車両物理更新
   * 2. 処理概要: スロットル・操舵入力または移動スティック入力から車両の速度・向き・位置を更新し車両アクターへ同期する
   * 3. 実装理由: パターン#11/#12の車両操作感と移動スティックによる直接移動（moveMode設定時等）を両立するため
   *
   * @param dt 経過時間（秒）
   * @returns なし
   */
  private updateVehiclePhysics(dt: number): void {
    if (this.applyDirectVehicleMove(dt)) return;

    if (this.throttleInput > 0.02) {
      this.player.vehicleSpeed += this.throttleInput * 340 * dt;
    } else if (this.throttleInput < -0.02) {
      this.player.vehicleSpeed += this.throttleInput * 360 * dt;
    } else if (this.brakeInput) {
      this.player.vehicleSpeed -= 260 * dt;
    } else {
      this.player.vehicleSpeed *= 0.35 ** dt;
    }
    if (this.handbrakeInput) {
      this.player.vehicleSpeed *= 0.18 ** dt;
    }
    this.player.vehicleSpeed = Math.max(-110, Math.min(this.player.vehicleMaxSpeed, this.player.vehicleSpeed));
    if (Math.abs(this.steerInput) > 0.1 && (Math.abs(this.player.vehicleSpeed) > 6 || this.throttleInput > 0.05)) {
      const rate = this.handbrakeInput ? 4.6 : this.player.vehicleSteerRate;
      this.player.angle += this.steerInput * rate * dt;
    }
    const vx = Math.cos(this.player.angle) * this.player.vehicleSpeed;
    const vy = Math.sin(this.player.angle) * this.player.vehicleSpeed;
    this.player.x = this.clampX(this.player.x + vx * dt);
    this.player.y = this.clampY(this.player.y + vy * dt);
    this.syncVehicleActor();
  }

  /**
   * 1. 処理名: 全アクター更新
   * 2. 処理概要: パトロール移動および撃破後のリスポーンタイマーを更新する
   * 3. 実装理由: フィールド上のターゲットが常に検証可能な状態を保つため
   *
   * @param dt 経過時間（秒）
   * @returns なし
   */
  private updateActors(dt: number): void {
    const w = this.viewportWidth;
    for (const actor of this.actors) {
      this.updateSingleActor(actor, dt, w);
    }
  }

  /**
   * 1. 処理名: 単一アクター更新
   * 2. 処理概要: 1体の敵/資源のパトロールまたはリスポーンを進める
   * 3. 実装理由: updateActors の認知的複雑度を10以下に保つため
   *
   * @param actor 対象アクター
   * @param dt 経過時間（秒）
   * @param canvasW キャンバス幅
   * @returns なし
   */
  private updateSingleActor(actor: RuntimeActorEntity, dt: number, canvasW: number): void {
    if (actor.type === 'actor_enemy' && actor.hp > 0 && actor.patrolSpeed > 0) {
      actor.x += actor.patrolDir * actor.patrolSpeed * dt;
      if (actor.x < 40 || actor.x > canvasW - 40) {
        actor.patrolDir *= -1;
        actor.x = this.clampX(actor.x);
      }
    }
    if (actor.hp <= 0 && actor.respawn) {
      actor.respawnTimer -= dt;
      if (actor.respawnTimer <= 0) {
        actor.hp = actor.maxHp;
      }
    }
  }

  /**
   * 1. 処理名: 自動攻撃更新
   * 2. 処理概要: autoAttackMode に応じて停止時オート射撃または視界コーン内自動発砲を実行する
   * 3. 実装理由: パターン#01/#06/#09の自動射撃ギミックをデータ駆動で動かすため
   *
   * @param dt 経過時間（秒）
   * @returns なし
   */
  private updateAutoAttack(dt: number): void {
    const cooldownMult = this.player.turboActive && Math.hypot(this.player.moveX, this.player.moveY) < 0.1 ? 0.45 : 1.0;
    this.player.autoAttackTimer = Math.max(0, this.player.autoAttackTimer - dt);
    if (this.player.autoAttackTimer > 0) return;

    const isStopped = Math.hypot(this.player.moveX, this.player.moveY) < 0.1;
    if (this.player.autoAttackMode === 'on_stop' && isStopped && this.fireAutoNearest()) {
      this.player.autoAttackTimer = this.player.autoAttackCooldown * cooldownMult;
    } else if (this.player.autoAttackMode === 'in_vision_cone' && this.fireInVisionCone()) {
      this.player.autoAttackTimer = this.player.autoAttackCooldown;
    }
  }

  /**
   * 1. 処理名: 弾丸・エフェクト更新
   * 2. 処理概要: 弾丸の移動・寿命管理・命中判定を行う
   * 3. 実装理由: 発射した攻撃の命中フィードバックをシミュレートするため
   *
   * @param dt 経過時間（秒）
   * @returns なし
   */
  private updateProjectiles(dt: number): void {
    const alive: RuntimeProjectile[] = [];
    for (const proj of this.projectiles) {
      proj.x += proj.vx * dt;
      proj.y += proj.vy * dt;
      proj.ttl -= dt;
      if (proj.ttl > 0 && !this.checkProjectileHit(proj)) {
        alive.push(proj);
      }
    }
    this.projectiles = alive;
  }

  /**
   * 1. 処理名: 弾丸命中判定
   * 2. 処理概要: 弾丸と敵・資源の接触を判定し、命中時はダメージと必殺ゲージを加算する
   * 3. 実装理由: 射撃のヒット手応えとゲージ蓄積を連動させるため
   *
   * @param proj 弾丸オブジェクト
   * @returns 命中した場合 true
   */
  private checkProjectileHit(proj: RuntimeProjectile): boolean {
    if (proj.kind !== 'bullet') return false;
    const hitTarget = this.actors.find((actor) => this.isTargetHitByBullet(actor, proj));
    if (!hitTarget) return false;

    hitTarget.hp = Math.max(0, hitTarget.hp - proj.damage);
    if (hitTarget.hp <= 0) hitTarget.respawnTimer = 2.5;
    this.player.ultCharge = Math.min(100, this.player.ultCharge + 15);
    return true;
  }

  /**
   * 1. 処理名: 弾丸接触チェックヘルパー
   * 2. 処理概要: 指定アクターが攻撃対象かつ弾丸の当たり半径内にあるか判定する
   * 3. 実装理由: checkProjectileHit の認知的複雑度を10以下に抑えるため
   *
   * @param actor 判定対象アクター
   * @param proj 弾丸オブジェクト
   * @returns 接触していれば true
   */
  private isTargetHitByBullet(actor: RuntimeActorEntity, proj: RuntimeProjectile): boolean {
    const isDamageable = actor.type === 'actor_enemy' || actor.type === 'actor_resource';
    return isDamageable && actor.hp > 0 && Math.hypot(actor.x - proj.x, actor.y - proj.y) < proj.radius + 16;
  }

  /**
   * 1. 処理名: 最寄り敵へのオート射撃
   * 2. 処理概要: 射程内で最も近い敵または資源方向へ弾丸を発射する
   * 3. 実装理由: 停止オート射撃・ボタンオートエイムの両方を共通ロジックで処理するため
   *
   * @returns 発射に成功した場合 true
   */
  public fireAutoNearest(): boolean {
    const target = this.findNearestTarget(this.player.autoAttackRange);
    if (!target) return false;
    const angle = Math.atan2(target.y - this.player.y, target.x - this.player.x);
    this.player.angle = angle;
    this.fireInDirection(Math.cos(angle), Math.sin(angle));
    return true;
  }

  /**
   * 1. 処理名: 視界コーン内自動発砲
   * 2. 処理概要: 扇形視界コーン内の最寄り敵を捉えた瞬間に自動射撃する
   * 3. 実装理由: パターン#06の射撃ボタンなし自動発砲を実現するため
   *
   * @returns 発砲した場合 true
   */
  private fireInVisionCone(): boolean {
    const range = this.player.visionScanTimer > 0 ? 280 : 190;
    const target = this.findNearestTarget(range);
    if (!target) return false;
    const angleTo = Math.atan2(target.y - this.player.y, target.x - this.player.x);
    const diff = Math.abs(
      Math.atan2(Math.sin(angleTo - this.player.aimAngle), Math.cos(angleTo - this.player.aimAngle)),
    );
    if (diff <= 0.48) {
      this.fireInDirection(Math.cos(angleTo), Math.sin(angleTo));
      return true;
    }
    return false;
  }

  /**
   * 1. 処理名: 指定方向への射撃
   * 2. 処理概要: 弾薬を消費して指定ベクトル方向へ弾丸を生成する
   * 3. 実装理由: 手動スティック照準・視界コーン射撃・オート射撃の共通発射口とするため
   *
   * @param dx X方向成分
   * @param dy Y方向成分
   * @returns なし
   */
  public fireInDirection(dx: number, dy: number): void {
    const len = Math.hypot(dx, dy) || 1;
    this.projectiles.push({
      x: this.player.x,
      y: this.player.y,
      vx: (dx / len) * 420,
      vy: (dy / len) * 420,
      radius: 5,
      ttl: 1.2,
      damage: 20,
      color: '#2563eb',
      kind: 'bullet',
    });
    if (this.player.ammo > 0) {
      this.player.ammo -= 1;
    }
  }

  /**
   * 1. 処理名: 拡散射撃
   * 2. 処理概要: 指定方向を中心に扇状に複数発の弾丸を発射する
   * 3. 実装理由: スキル・スティック型やチャージショット等の範囲弾表現のため
   *
   * @param dx X方向成分
   * @param dy Y方向成分
   * @param count 発射弾数
   * @returns なし
   */
  public fireSpread(dx: number, dy: number, count: number): void {
    const baseAngle = Math.atan2(dy, dx);
    const spread = 0.16;
    const start = -((count - 1) * spread) / 2;
    for (let i = 0; i < count; i += 1) {
      const a = baseAngle + start + i * spread;
      this.fireInDirection(Math.cos(a), Math.sin(a));
    }
  }

  /**
   * 1. 処理名: 範囲攻撃（AoE）発射
   * 2. 処理概要: プレイヤー周辺の指定オフセット位置へ範囲攻撃エフェクトを生成する
   * 3. 実装理由: MOBAスキルやグレネード投擲・呪文ドラッグの着弾判定を再現するため
   *
   * @param dx 相対X入力
   * @param dy 相対Y入力
   * @returns なし
   */
  public fireAoe(dx: number, dy: number): void {
    const tx = this.clampX(this.player.x + dx * 120);
    const ty = this.clampY(this.player.y + dy * 120);
    this.projectiles.push({
      x: tx,
      y: ty,
      vx: 0,
      vy: 0,
      radius: 46,
      ttl: 0.45,
      damage: 45,
      color: '#7c3aed',
      kind: 'aoe',
    });
    for (const actor of this.actors) {
      if (actor.type === 'actor_enemy' && actor.hp > 0 && Math.hypot(actor.x - tx, actor.y - ty) <= 60) {
        actor.hp = Math.max(0, actor.hp - 45);
        if (actor.hp <= 0) actor.respawnTimer = 2.5;
      }
    }
  }

  /**
   * 1. 処理名: 近接コンボ実行
   * 2. 処理概要: コンボ段数を進めて前方へ斬撃エフェクトを生成する
   * 3. 実装理由: 全面ジェスチャー型の短タップ3段コンボ等をデータ駆動で再現するため
   *
   * @returns なし
   */
  public performMeleeCombo(): void {
    this.player.comboStep = (this.player.comboStep % 3) + 1;
    this.projectiles.push({
      x: this.player.x + Math.cos(this.player.angle) * 28,
      y: this.player.y + Math.sin(this.player.angle) * 28,
      vx: 0,
      vy: 0,
      radius: 28,
      ttl: 0.22,
      damage: 25,
      color: '#d97706',
      kind: 'slash',
    });
    this.logEvent(`MELEE_COMBO_${this.player.comboStep}`);
  }

  /**
   * 1. 処理名: 全方位必殺バースト
   * 2. 処理概要: 必殺ゲージを消費して8方向へ弾丸を発射する
   * 3. 実装理由: パターン#01等の必殺ボタン挙動を再現するため
   *
   * @returns なし
   */
  public performUltBurst(): void {
    this.player.ultCharge = 0;
    for (let i = 0; i < 8; i += 1) {
      const a = (Math.PI * 2 * i) / 8;
      this.fireInDirection(Math.cos(a), Math.sin(a));
    }
    this.logEvent('ULT_BURST');
  }

  /**
   * 1. 処理名: 回避ダッシュ実行
   * 2. 処理概要: 現在の向きへプレイヤーを瞬間移動させダッシュタイマーを設定する
   * 3. 実装理由: フリック回避や回避ボタンの移動感触を再現するため
   *
   * @returns なし
   */
  public performDash(): void {
    this.player.x = this.clampX(this.player.x + Math.cos(this.player.angle) * 48);
    this.player.y = this.clampY(this.player.y + Math.sin(this.player.angle) * 48);
    this.player.dashTimer = 0.25;
    this.addEffect(this.player.x, this.player.y, 34, '#2563eb');
    this.addFloatingText(this.player.x, this.player.y - 20, 'ROLL', '#2563eb');
    this.logEvent('DASH_ROLL');
  }

  /**
   * 1. 処理名: ジャンプアクション実行
   * 2. 処理概要: ジャンプアニメーションタイマー・波紋エフェクト・テキストフィードバックを生成する
   * 3. 実装理由: パターン#12の赤ジャンプボタンの視覚的フィードバックを再現するため
   *
   * @returns なし
   */
  public performJump(): void {
    this.player.jumpTimer = 0.35;
    this.addEffect(this.player.x, this.player.y, 28, '#dc2626');
    this.addFloatingText(this.player.x, this.player.y - 22, 'JUMP', '#dc2626');
    this.logEvent('JUMP');
  }

  /**
   * 1. 処理名: クラクションアクション実行
   * 2. 処理概要: 音波リングエフェクトとHONKテキストフィードバックを生成する
   * 3. 実装理由: パターン#12の灰クラクションボタンの視覚的フィードバックを再現するため
   *
   * @returns なし
   */
  public performHorn(): void {
    this.addEffect(this.player.x, this.player.y, 56, '#64748b');
    this.addFloatingText(this.player.x, this.player.y - 22, 'HONK! ♪', '#475569');
    this.logEvent('HORN');
  }

  /**
   * 1. 処理名: 波紋エフェクト追加
   * 2. 処理概要: 指定座標に広がる波紋エフェクトを登録する
   * 3. 実装理由: 回避・ジャンプ・クラクション等のアクションを直感的に視認させるため
   *
   * @param x X座標
   * @param y Y座標
   * @param r 最大半径
   * @param color 表示色
   * @returns なし
   */
  public addEffect(x: number, y: number, r: number, color: string): void {
    this.effects.push({ x, y, r, color, life: 0.38, maxLife: 0.38 });
  }

  /**
   * 1. 処理名: フローティングテキスト追加
   * 2. 処理概要: 指定座標から上昇フェードするテキストを登録する
   * 3. 実装理由: アクションや武器切替結果をキャンバス上で即時確認できるようにするため
   *
   * @param x X座標
   * @param y Y座標
   * @param text 表示文字列
   * @param color 表示色
   * @returns なし
   */
  public addFloatingText(x: number, y: number, text: string, color: string): void {
    this.floatingTexts.push({ x, y, text, color, life: 0.75, maxLife: 0.75 });
  }

  /**
   * 1. 処理名: エフェクト・テキスト寿命更新
   * 2. 処理概要: 波紋とフローティングテキストの残り寿命を減算し期限切れを除去する
   * 3. 実装理由: 60fpsループ内で視覚フィードバックを滑らかにフェードアウトさせるため
   *
   * @param dt 経過時間（秒）
   * @returns なし
   */
  private updateEffectsAndTexts(dt: number): void {
    this.effects = this.effects.filter((ef) => {
      ef.life -= dt;
      return ef.life > 0;
    });
    this.floatingTexts = this.floatingTexts.filter((ft) => {
      ft.y -= 28 * dt;
      ft.life -= dt;
      return ft.life > 0;
    });
  }

  /**
   * 1. 処理名: 車両乗降切替
   * 2. 処理概要: 徒歩状態と車両運転状態をトグルし、対応する state.inVehicle を同期する
   * 3. 実装理由: パターン#11・#12の乗降によるUI一括切替を実現するため
   *
   * @returns なし
   */
  public toggleVehicle(): void {
    const states = this.project.stateMachine?.states ?? [];
    const hasVehicleState = states.some((s) => s.id === 'in_vehicle');
    const hasOnFootState = states.some((s) => s.id === 'on_foot');
    if (hasVehicleState && hasOnFootState) {
      this.transitionState(undefined, ['on_foot', 'in_vehicle']);
      this.player.vehicleSpeed = 0;
      this.logEvent(this.player.inVehicle ? 'ENTER_VEHICLE' : 'EXIT_VEHICLE');
      return;
    }
    this.player.inVehicle = !this.player.inVehicle;
    this.state.inVehicle = this.player.inVehicle;
    this.player.vehicleSpeed = 0;
    this.syncControlledVehicle();
    this.logEvent(this.player.inVehicle ? 'ENTER_VEHICLE' : 'EXIT_VEHICLE');
  }

  /**
   * 1. 処理名: 宝箱開封または攻撃
   * 2. 処理概要: 近接する宝箱があれば開封し、なければオート攻撃を実行する
   * 3. 実装理由: パターン#07の接近コンテキスト変容ボタンの動作を実現するため
   *
   * @returns なし
   */
  public interactOrAttack(): void {
    if (!this.interactNearestChest()) {
      this.fireAutoNearest();
    }
  }

  /**
   * 1. 処理名: 最寄り宝箱開封
   * 2. 処理概要: 84px以内の未開封宝箱を開封済みにする
   * 3. 実装理由: 宝箱接近時の調べるボタンおよび兼用ボタンの動作を共通化するため
   *
   * @returns 開封した場合 true
   */
  public interactNearestChest(): boolean {
    const chest = this.actors.find(
      (a) => a.type === 'actor_chest' && !a.opened && Math.hypot(a.x - this.player.x, a.y - this.player.y) <= 84,
    );
    if (!chest) return false;
    chest.opened = true;
    this.logEvent('OPEN_CHEST');
    return true;
  }

  /**
   * 1. 処理名: 採取または攻撃
   * 2. 処理概要: 近接する資源・敵へダメージを与える
   * 3. 実装理由: パターン#10サバイバルの攻撃/採取兼用ボタンを実現するため
   *
   * @returns なし
   */
  public gatherOrAttack(): void {
    if (!this.fireAutoNearest()) {
      this.performMeleeCombo();
    }
  }

  /**
   * 1. 処理名: 建築物設置
   * 2. 処理概要: プレイヤー前方に選択中の建築物（壁または砲台）を配置する
   * 3. 実装理由: パターン#10の建築モード中の設置ボタンを実現するため
   *
   * @returns なし
   */
  public placeBuilding(): void {
    this.actors.push({
      id: `bld_${Date.now()}`,
      type: 'actor_building',
      name: this.player.buildSelected === 'turret' ? '砲台' : '壁',
      x: this.clampX(this.player.x + Math.cos(this.player.angle) * 44),
      y: this.clampY(this.player.y + Math.sin(this.player.angle) * 44),
      angle: 0,
      hp: 120,
      maxHp: 120,
      opened: false,
      occupied: false,
      patrolSpeed: 0,
      patrolDir: 1,
      respawn: false,
      respawnTimer: 0,
      buildingKind: this.player.buildSelected,
    });
    this.logEvent(`PLACE_${this.player.buildSelected.toUpperCase()}`);
  }

  /**
   * 1. 処理名: 状態フラグトグル
   * 2. 処理概要: state[key] の真偽値を反転しプレイヤー同期フラグへ反映する
   * 3. 実装理由: メニューや切替ボタンから汎用的に状態変数を操作するため
   *
   * @param key 状態変数名
   * @returns なし
   */
  public toggleStateKey(key: string): void {
    if (!key) return;
    this.state[key] = !this.state[key];
    this.syncPlayerFromState(key);
  }

  /**
   * 1. 処理名: 状態フラグ値設定
   * 2. 処理概要: state[key] へ指定値を設定しプレイヤー同期フラグへ反映する
   * 3. 実装理由: 固定値切替アクションをデータ駆動で実行するため
   *
   * @param key 状態変数名
   * @param value 設定値
   * @returns なし
   */
  public setStateKey(key: string, value: StatePrimitive): void {
    if (!key) return;
    this.state[key] = value;
    this.syncPlayerFromState(key);
  }

  /**
   * 1. 処理名: 状態値巡回切替
   * 2. 処理概要: 候補配列の次の値へ state[key] を順番に切り替える
   * 3. 実装理由: 端末レイアウト比率（tablet/phone）などの複数値切替に対応するため
   *
   * @param key 状態変数名
   * @param values 候補値配列
   * @returns なし
   */
  public cycleStateKey(key: string, values: StatePrimitive[]): void {
    if (!key || values.length === 0) return;
    const currentIdx = values.indexOf(this.state[key]);
    const nextIdx = (currentIdx + 1) % values.length;
    this.state[key] = values[nextIdx];
    this.syncPlayerFromState(key);
  }

  /**
   * 1. 処理名: 状態フラグ→プレイヤー同期
   * 2. 処理概要: state マップの特定キー変更をプレイヤー状態プロパティへ反映する
   * 3. 実装理由: 汎用アクション toggle_state 等からモード切替を即時反映させるため
   *
   * @param key 変更された状態キー
   * @returns なし
   */
  private syncPlayerFromState(key: string): void {
    if (key === 'inVehicle') this.player.inVehicle = Boolean(this.state.inVehicle);
    if (key === 'stealth') this.player.stealth = Boolean(this.state.stealth);
    if (key === 'autoMode') this.player.autoMode = Boolean(this.state.autoMode);
    if (key === 'buildMode') this.player.buildMode = Boolean(this.state.buildMode);
  }

  /**
   * 1. 処理名: 入力イベントログ記録
   * 2. 処理概要: 最新の入力イベントを先頭に追加し最大20件を保持する
   * 3. 実装理由: 実行モード下部バーやテストでアクション発火を確認するため
   *
   * @param message ログメッセージ
   * @returns なし
   */
  public logEvent(message: string): void {
    this.inputLogs.unshift(message);
    if (this.inputLogs.length > 20) {
      this.inputLogs.length = 20;
    }
  }

  /**
   * 1. 処理名: 最寄り攻撃対象検索
   * 2. 処理概要: 指定射程内でプレイヤーに最も近い生存中の敵または資源を返す
   * 3. 実装理由: オートエイムおよび視界コーン射撃の共通ターゲット選定のため
   *
   * @param maxRange 最大検索距離（px）
   * @returns 最寄りアクター（見つからない場合は undefined）
   */
  private findNearestTarget(maxRange: number): RuntimeActorEntity | undefined {
    let best: RuntimeActorEntity | undefined;
    let bestDist = maxRange;
    for (const actor of this.actors) {
      if ((actor.type === 'actor_enemy' || actor.type === 'actor_resource') && actor.hp > 0) {
        const d = Math.hypot(actor.x - this.player.x, actor.y - this.player.y);
        if (d <= bestDist) {
          bestDist = d;
          best = actor;
        }
      }
    }
    return best;
  }

  /**
   * 1. 処理名: X座標クランプ
   * 2. 処理概要: X座標をキャンバス内安全領域に収める
   * 3. 実装理由: プレイヤーや敵が画面外へ飛び出すのを防ぐため
   *
   * @param x 元のX座標
   * @returns クランプ後X座標
   */
  private clampX(x: number): number {
    return Math.max(20, Math.min(this.viewportWidth - 20, x));
  }

  /**
   * 1. 処理名: Y座標クランプ
   * 2. 処理概要: Y座標をHUD下部から画面下端までの安全領域に収める
   * 3. 実装理由: プレイヤーがHUD領域や画面外へ飛び出すのを防ぐため
   *
   * @param y 元のY座標
   * @returns クランプ後Y座標
   */
  private clampY(y: number): number {
    return Math.max(58, Math.min(this.viewportHeight - 20, y));
  }
}

/**
 * 1. 処理名: オプションメニューレイアウト型
 * 2. 処理概要: 展開中の [•••] オプションメニュー枠と各項目ボタンの矩形配置を定義する
 * 3. 実装理由: InputRouter のヒット判定と WireframeRenderer の描画座標を完全一致させるため
 */
export interface OptionsMenuLayout {
  panel: { x: number; y: number; w: number; h: number; title: string };
  buttons: Array<{
    id: string;
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
    action: ActionBinding;
  }>;
}

/**
 * 1. 処理名: オプションメニューレイアウト算出
 * 2. 処理概要: キャンバス幅と menuItems 配列からメニューパネルと項目ボタンの座標系を計算する
 * 3. 実装理由: データ駆動のメニュー項目数に応じた動的パネル高さを描画・入力間で共有するため
 *
 * @param canvasWidth キャンバス論理解像度幅
 * @param items メニュー項目一覧
 * @returns OptionsMenuLayout オブジェクト
 */
export function computeOptionsMenuLayout(canvasWidth: number, items: MenuButtonItem[]): OptionsMenuLayout {
  const px = Math.max(134, canvasWidth - 146);
  const w = 244;
  const itemW = 222;
  const itemH = 28;
  const itemGap = 33;
  const startY = 88;
  const panelY = 52;
  const h = Math.max(84, 46 + items.length * itemGap);

  return {
    panel: { x: px - w / 2, y: panelY, w, h, title: '••• Control Options' },
    buttons: items.map((item, idx) => ({
      id: item.id,
      label: item.label,
      x: px,
      y: startY + idx * itemGap,
      w: itemW,
      h: itemH,
      action: item.action,
    })),
  };
}
