import { computeInventorySlotPositions, resolveHitSlop } from '../schema/layout.ts';
import type { ActionBinding } from '../schema/types.ts';
import { type ActionPayload, computeOptionsMenuLayout, type ResolvedControl, type VPadRuntime } from './VPadRuntime.ts';

/**
 * 1. 処理名: スティック描画状態型
 * 2. 処理概要: 操作中のスティックの原点・現在ノブ方向・大きさを保持する
 * 3. 実装理由: WireframeRenderer がフローティング原点や射線ガイドを正確に描画するため
 */
export interface ActiveStickVisual {
  controlId: string;
  originX: number;
  originY: number;
  dx: number;
  dy: number;
  mag: number;
  aoePreview: boolean;
  visionConeOnly: boolean;
  cancelled: boolean;
  color?: string;
}

/**
 * 1. 処理名: ジェスチャー描画状態型
 * 2. 処理概要: 全面ジェスチャー領域操作中の開始点・現在点・チャージ状態を保持する
 * 3. 実装理由: WireframeRenderer が操作中ガイド円と方向線を描画するため
 */
export interface ActiveGestureVisual {
  controlId: string;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  charging: boolean;
}

/**
 * 1. 処理名: 上スライド切替スライダー描画状態型
 * 2. 処理概要: 操作中の上スライド切替スライダーの実行段階（A/B）と上スライド量（0..1）を保持する
 * 3. 実装理由: WireframeRenderer がバー位置と段階別の強調色を描画するため
 */
export interface ShiftSliderVisual {
  stage: 'A' | 'B';
  progress: number;
}

/**
 * 1. 処理名: 入力視覚状態スナップショット型
 * 2. 処理概要: 現在の全アクティブポインターの視覚フィードバック情報をまとめる
 * 3. 実装理由: InputRouter の内部ポインター管理を隠蔽しつつ描画層へ必要情報のみ公開するため
 */
export interface InputVisualState {
  activeMoveStick?: ActiveStickVisual;
  activeAimSticks: Map<string, ActiveStickVisual>;
  activeGesture?: ActiveGestureVisual;
  pressedButtons: Set<string>;
  sliderValues: Map<string, number>;
  sliderRawRatios: Map<string, number>;
  activeSliders: Set<string>;
  shiftSliders: Map<string, ShiftSliderVisual>;
  inventoryScrollX: Map<string, number>;
  cancelHovered: boolean;
  anyAimDragging: boolean;
}

/**
 * 1. 処理名: ポインターセッション型
 * 2. 処理概要: 個別ポインターIDごとの開始位置・現在位置・ドラッグ状態を追跡する
 * 3. 実装理由: マルチタッチ操作時に複数の指の入力状態を独立して管理するため
 */
interface PointerSession {
  pointerId: number;
  control: ResolvedControl;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  originX: number;
  originY: number;
  startTime: number;
  isDragging: boolean;
  holdFired: boolean;
  initialScrollX?: number;
}

/**
 * 1. 処理名: バーローカル座標変換ヘルパー
 * 2. 処理概要: 回転角 angleDeg のバー中心 (cx, cy) を基準にポインタ座標を逆回転して水平バー座標系へ変換する
 * 3. 実装理由: diagonal 配置インベントリバーのヒットテスト・タップ位置計算を horizontal と共通化するため
 *
 * @param x ポインタX座標
 * @param y ポインタY座標
 * @param cx バー中心X座標
 * @param cy バー中心Y座標
 * @param angleDeg 回転角（度）
 * @returns 逆回転後の座標
 */
function toBarLocalPoint(x: number, y: number, cx: number, cy: number, angleDeg: number): { x: number; y: number } {
  if (angleDeg === 0) return { x, y };
  const rad = (-angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const dx = x - cx;
  const dy = y - cy;
  return { x: cx + dx * cosA - dy * sinA, y: cy + dx * sinA + dy * cosA };
}

/**
 * 1. 処理名: インベントリ幾何情報取得ヘルパー
 * 2. 処理概要: ResolvedControl から現在のスクロール量を反映したインベントリ幾何情報を算出する
 * 3. 実装理由: ヒット判定・スクロール・タップ処理での computeInventorySlotPositions 呼び出し重複を排除するため
 *
 * @param ctrl 解決済みコントロール
 * @param scrollX 横スクロール量
 * @returns インベントリ幾何情報
 */
function getInventoryGeometry(ctrl: ResolvedControl, scrollX = 0) {
  return computeInventorySlotPositions(
    ctrl.behavior,
    ctrl.transform.x,
    ctrl.transform.y,
    scrollX,
    ctrl.transform.w,
    ctrl.transform.h,
  );
}

/**
 * 1. 処理名: コントロールヒット判定ヘルパー
 * 2. 処理概要: 指定座標 (x, y) がコントロールのタッチ領域内にあるか判定する
 * 3. 実装理由: 円形・矩形・フローティング領域のヒット判定を一箇所に集約するため
 *
 * @param ctrl 解決済みコントロール
 * @param x 論理X座標
 * @param y 論理Y座標
 * @returns ヒットしていれば true
 */
function hitTestControl(ctrl: ResolvedControl, x: number, y: number): boolean {
  if (ctrl.type === 'ui_cancel_zone' || ctrl.type === 'ui_hud') return false;
  const hitSlop = resolveHitSlop(ctrl);
  if (ctrl.type === 'ui_inventory_slots') {
    const geom = getInventoryGeometry(ctrl);
    if (geom.layoutMode === 'horizontal' || geom.layoutMode === 'diagonal') {
      const local = toBarLocalPoint(x, y, ctrl.transform.x, ctrl.transform.y, geom.angleDeg);
      return (
        Math.abs(local.x - ctrl.transform.x) <= geom.layout.barWidth / 2 + hitSlop &&
        Math.abs(local.y - ctrl.transform.y) <= geom.layout.barHeight / 2 + hitSlop
      );
    }
    return geom.slots.some(
      (slot) =>
        x >= slot.left - hitSlop &&
        x <= slot.left + slot.size + hitSlop &&
        y >= slot.top - hitSlop &&
        y <= slot.top + slot.size + hitSlop,
    );
  }
  if (ctrl.type === 'ui_move_stick' && ctrl.behavior?.floating && ctrl.behavior.touchArea) {
    const a = ctrl.behavior.touchArea;
    return x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h;
  }
  const { transform, appearance } = ctrl;
  if (
    ctrl.type === 'ui_slider' ||
    ctrl.type === 'ui_gesture_zone' ||
    appearance.shape === 'rect' ||
    appearance.shape === 'pill'
  ) {
    const w = (transform.w ?? (transform.r ?? 30) * 2) + hitSlop * 2;
    const h = (transform.h ?? (transform.r ?? 30) * 2) + hitSlop * 2;
    return Math.abs(x - transform.x) <= w / 2 && Math.abs(y - transform.y) <= h / 2;
  }
  const r = (transform.r ?? 30) + hitSlop;
  return Math.hypot(x - transform.x, y - transform.y) <= r;
}

/**
 * 1. 処理名: ヒット優先度計算ヘルパー
 * 2. 処理概要: 複数部品が重なった場合にボタンや小スティックを全面領域より優先するスコアを返す
 * 3. 実装理由: 全面ジェスチャー領域上の下部スキルバー等を確実に優先タップさせるため
 *
 * @param ctrl 解決済みコントロール
 * @returns 優先度数値（大きいほど優先）
 */
function getHitPriority(ctrl: ResolvedControl): number {
  const baseZ = (ctrl.zIndex ?? 0) * 1000;
  if (ctrl.type === 'ui_gesture_zone') return baseZ - 100;
  if (ctrl.type === 'ui_move_stick' && ctrl.behavior?.floating) return baseZ - 50;
  return baseZ + 10;
}

/**
 * 1. 処理名: スライダー正規化値計算ヘルパー
 * 2. 処理概要: タッチX座標から fullRatio（右端1/4フル等）を考慮した 0..1 値と生比率を算出する
 * 3. 実装理由: パターン#12のアナログスロットル仕様とノブ位置描画を両立するため
 *
 * @param ctrl スライダーコントロール
 * @param x 論理X座標
 * @returns 正規化値と生比率
 */
function computeSliderMetrics(ctrl: ResolvedControl, x: number): { value: number; rawRatio: number } {
  const w = ctrl.transform.w ?? 180;
  const left = ctrl.transform.x - w / 2;
  const rawRatio = Math.max(0, Math.min(1, (x - left) / w));
  const fullRatio = ctrl.behavior?.fullRatio ?? 1.0;
  const value = rawRatio >= fullRatio ? 1.0 : Math.max(0, Math.min(1, rawRatio / fullRatio));
  return { value, rawRatio };
}

/**
 * 1. 処理名: 上スライド切替スライダー状態計算ヘルパー
 * 2. 処理概要: タッチ開始点からの上方向移動量を部品高さの1/2で正規化し、switchRatio 以上なら段階 B とする
 * 3. 実装理由: タッチで A（例: ブレーキ）、そのまま上スライドで B（例: 後進）へ切り替える2段操作を実現するため
 *
 * @param ctrl 上スライド切替スライダーコントロール
 * @param startY タッチ開始Y座標
 * @param currentY 現在Y座標
 * @returns 実行段階と上スライド量
 */
export function computeShiftSliderState(ctrl: ResolvedControl, startY: number, currentY: number): ShiftSliderVisual {
  const travel = (ctrl.transform.h ?? 84) / 2;
  const progress = travel > 0 ? Math.max(0, Math.min(1, (startY - currentY) / travel)) : 0;
  const switchRatio = ctrl.behavior?.switchRatio ?? 0.5;
  return { stage: progress >= switchRatio ? 'B' : 'A', progress };
}

/**
 * 1. 処理名: スティック正規化ベクトル計算ヘルパー
 * 2. 処理概要: 原点からのオフセットをデッドゾーンと半径で正規化する
 * 3. 実装理由: 移動スティックとエイムスティックのベクトル算出を共通化するため
 *
 * @param dxRaw 原点からのX差分
 * @param dyRaw 原点からのY差分
 * @param radius スティック半径
 * @param deadzone デッドゾーン閾値
 * @returns 正規化ベクトルと大きさ
 */
function computeStickVector(
  dxRaw: number,
  dyRaw: number,
  radius: number,
  deadzone: number,
): { dx: number; dy: number; mag: number } {
  const dist = Math.hypot(dxRaw, dyRaw);
  const clamped = Math.min(dist, radius);
  const mag = radius > 0 ? clamped / radius : 0;
  if (mag < deadzone || dist === 0) {
    return { dx: 0, dy: 0, mag };
  }
  return { dx: (dxRaw / dist) * mag, dy: (dyRaw / dist) * mag, mag };
}

/**
 * 1. 処理名: マルチタッチ＆キーボード入力ルーター
 * 2. 処理概要: Pointer Events と WASD キー入力を解決済み UI 部品へ振り分け VPadRuntime を駆動する
 * 3. 実装理由: PC実行モードとスマホ実機クライアントのマルチタッチ操作を完全に統一するため
 */
export class InputRouter {
  private readonly sessions = new Map<number, PointerSession>();
  private readonly sliderValues = new Map<string, number>();
  private readonly sliderRawRatios = new Map<string, number>();
  private readonly inventoryScrollX = new Map<string, number>();
  private readonly pressedKeys = new Set<string>();

  /**
   * 1. 処理名: InputRouter 初期化
   * 2. 処理概要: 入力を流し込む対象の VPadRuntime インスタンスを保持する
   * 3. 実装理由: ランタイムと入力判定の責務を疎結合に分離するため
   *
   * @param runtime 対象 VPadRuntime
   */
  constructor(private readonly runtime: VPadRuntime) {}

  /**
   * 1. 処理名: ポインター押下処理
   * 2. 処理概要: 座標にヒットする最優先コントロールを特定しポインターセッションを開始する
   * 3. 実装理由: pointerId 単位で独立追跡しマルチタッチ干渉を防ぐため
   *
   * @param pointerId ポインター識別子
   * @param x 論理X座標
   * @param y 論理Y座標
   * @param nowMs 現在時刻（ms）
   * @returns なし
   */
  public pointerDown(pointerId: number, x: number, y: number, nowMs: number): void {
    const resolved = this.runtime.resolveControls();
    if (this.runtime.state.menuOpen && this.handleOptionsMenuClick(resolved, x, y)) {
      return;
    }
    const candidates = resolved
      .filter((c) => hitTestControl(c, x, y))
      .sort((a, b) => getHitPriority(b) - getHitPriority(a));

    const target = candidates[0];
    if (!target) return;

    const isFloatingMove = target.type === 'ui_move_stick' && Boolean(target.behavior?.floating);
    const originX = isFloatingMove || target.type === 'ui_gesture_zone' ? x : target.transform.x;
    const originY = isFloatingMove || target.type === 'ui_gesture_zone' ? y : target.transform.y;

    const session: PointerSession = {
      pointerId,
      control: target,
      startX: x,
      startY: y,
      currentX: x,
      currentY: y,
      originX,
      originY,
      startTime: nowMs,
      isDragging: false,
      holdFired: false,
      initialScrollX: target.type === 'ui_inventory_slots' ? (this.inventoryScrollX.get(target.id) ?? 0) : undefined,
    };
    this.sessions.set(pointerId, session);
    this.handleSessionStart(session);
  }

  /**
   * 1. 処理名: セッション座標更新ヘルパー
   * 2. 処理概要: ポインターIDに紐づくセッションを取得し現在座標を更新する
   * 3. 実装理由: pointerMove と pointerUp の重複コードを排除するため
   *
   * @param pointerId ポインター識別子
   * @param x 論理X座標
   * @param y 論理Y座標
   * @returns 更新済みセッション（存在しない場合は undefined）
   */
  private updateSessionPosition(pointerId: number, x: number, y: number): PointerSession | undefined {
    const session = this.sessions.get(pointerId);
    if (!session) return undefined;
    session.currentX = x;
    session.currentY = y;
    return session;
  }

  /**
   * 1. 処理名: ポインター移動処理
   * 2. 処理概要: 追跡中ポインターの最新座標を更新し、スティック・スライダー・ジェスチャー入力を反映する
   * 3. 実装理由: ドラッグ中の追従および連続値アクション発火を行うため
   *
   * @param pointerId ポインター識別子
   * @param x 論理X座標
   * @param y 論理Y座標
   * @param nowMs 現在時刻（ms）
   * @returns なし
   */
  public pointerMove(pointerId: number, x: number, y: number, nowMs: number): void {
    const session = this.updateSessionPosition(pointerId, x, y);
    if (!session) return;
    if (Math.hypot(x - session.startX, y - session.startY) > 10) {
      session.isDragging = true;
    }

    const ctrl = session.control;
    if (ctrl.type === 'ui_move_stick') {
      this.applyMoveStick(session);
    } else if (ctrl.type === 'ui_aim_stick') {
      this.applyAimStickMove(session);
    } else if (ctrl.type === 'ui_slider') {
      this.applySliderMove(session);
    } else if (ctrl.type === 'ui_inventory_slots') {
      this.applyInventoryScroll(session);
    } else if (ctrl.type === 'ui_gesture_zone' && session.isDragging) {
      this.applyGestureMove(session, nowMs);
    }
  }

  /**
   * 1. 処理名: ポインター離上処理
   * 2. 処理概要: タップ・ドラッグリリース・キャンセル・フリック等を判定しセッションを終了する
   * 3. 実装理由: スキル・スティックや全面ジェスチャーの離上時アクションを正確に発火するため
   *
   * @param pointerId ポインター識別子
   * @param x 論理X座標
   * @param y 論理Y座標
   * @param nowMs 現在時刻（ms）
   * @returns なし
   */
  public pointerUp(pointerId: number, x: number, y: number, nowMs: number): void {
    const session = this.updateSessionPosition(pointerId, x, y);
    if (!session) return;

    const ctrl = session.control;
    if (ctrl.type === 'ui_move_stick') {
      this.dispatchIfBound(ctrl.actions.onMove, { dx: 0, dy: 0, mag: 0, moveMode: ctrl.behavior?.moveMode });
    } else if (ctrl.type === 'ui_aim_stick') {
      this.handleAimStickRelease(session, nowMs);
    } else if (ctrl.type === 'ui_button') {
      this.handleButtonRelease(session, nowMs);
    } else if (ctrl.type === 'ui_slider') {
      this.sliderValues.set(ctrl.id, 0);
      this.sliderRawRatios.set(ctrl.id, 0);
    } else if (ctrl.type === 'ui_shift_slider') {
      this.dispatchIfBound(ctrl.actions.onRelease);
    } else if (ctrl.type === 'ui_inventory_slots') {
      this.handleInventoryTap(session, x, y);
    } else if (ctrl.type === 'ui_gesture_zone') {
      this.handleGestureRelease(session, nowMs);
    }
    this.sessions.delete(pointerId);
  }

  /**
   * 1. 処理名: ボタン離上処理
   * 2. 処理概要: onRelease を発火し、非ドラッグかつ tapMaxMs 以内の離上であれば onTap も発火する
   * 3. 実装理由: pointerUp の認知的複雑度を10以下に抑えるため
   *
   * @param session ポインターセッション
   * @param nowMs 現在時刻（ms）
   * @returns なし
   */
  private handleButtonRelease(session: PointerSession, nowMs: number): void {
    const ctrl = session.control;
    this.dispatchIfBound(ctrl.actions.onRelease);
    if (!session.isDragging && nowMs - session.startTime <= (ctrl.behavior?.tapMaxMs ?? 260)) {
      this.dispatchIfBound(ctrl.actions.onTap);
    }
  }

  /**
   * 1. 処理名: 継続押下・タイマー更新
   * 2. 処理概要: holdable ボタンや外周連射スティック、長押しチャージのフレーム単位更新を行う
   * 3. 実装理由: 60fpsループと連動して長押し中の継続アクションを駆動するため
   *
   * @param nowMs 現在時刻（ms）
   * @returns なし
   */
  public tick(nowMs: number): void {
    this.runtime.throttleInput = 0;
    this.runtime.steerInput = 0;
    this.runtime.brakeInput = false;
    this.runtime.handbrakeInput = false;

    for (const session of this.sessions.values()) {
      this.tickSingleSession(session, nowMs);
    }
    if (this.pressedKeys.size > 0) {
      this.applyKeyboardInput();
    }
  }

  /**
   * 1. 処理名: 単一セッション継続更新
   * 2. 処理概要: 単一のアクティブポインターに対する移動スティック・長押し・スライダー・外周連射を更新する
   * 3. 実装理由: tick メソッドの認知的複雑度を10以下に保ちつつ、保持中の操舵・加速入力を毎フレーム維持するため
   *
   * @param session ポインターセッション
   * @param nowMs 現在時刻（ms）
   * @returns なし
   */
  private tickSingleSession(session: PointerSession, nowMs: number): void {
    const ctrl = session.control;
    if (ctrl.type === 'ui_move_stick') {
      this.applyMoveStick(session);
      return;
    }
    if (ctrl.type === 'ui_button' && ctrl.actions.onHold) {
      this.runtime.dispatchAction(ctrl.actions.onHold);
      return;
    }
    if (ctrl.type === 'ui_shift_slider') {
      this.dispatchShiftSliderHold(session);
      return;
    }
    if (ctrl.type === 'ui_slider' && ctrl.actions.onValueChange) {
      const val = this.sliderValues.get(ctrl.id) ?? 0;
      this.runtime.dispatchAction(ctrl.actions.onValueChange, { value: val });
      return;
    }
    if (ctrl.type === 'ui_aim_stick' && ctrl.behavior?.outerFireThreshold) {
      this.tickAimOuterFire(session);
      return;
    }
    if (ctrl.type === 'ui_gesture_zone') {
      this.tickGestureCharge(session, nowMs);
    }
  }

  /**
   * 1. 処理名: ジェスチャー長押しチャージ更新
   * 2. 処理概要: 全面ジェスチャー領域の非ドラッグ長押しがチャージ閾値に達したら通知する
   * 3. 実装理由: tickSingleSession の認知的複雑度を10以下に抑えるため
   *
   * @param session ポインターセッション
   * @param nowMs 現在時刻（ms）
   * @returns なし
   */
  private tickGestureCharge(session: PointerSession, nowMs: number): void {
    if (session.isDragging || session.holdFired) return;
    if (nowMs - session.startTime >= (session.control.behavior?.holdChargeMs ?? 380)) {
      session.holdFired = true;
      this.runtime.logEvent('CHARGE_READY');
    }
  }

  /**
   * 1. 処理名: キーボード入力状態設定
   * 2. 処理概要: WASD / 矢印キーの押下状態を更新し移動ベクトルおよび車両操舵を反映する
   * 3. 実装理由: PCエディタ実行モードで左移動／操舵＋右マウス操作の同時検証を可能にするため
   *
   * @param code KeyboardEvent.code
   * @param pressed 押下中なら true
   * @returns なし
   */
  public setKeyState(code: string, pressed: boolean): void {
    if (pressed) {
      this.pressedKeys.add(code);
    } else {
      this.pressedKeys.delete(code);
    }
    this.applyKeyboardInput();
  }

  /**
   * 1. 処理名: キーボード入力適用
   * 2. 処理概要: 押下中の WASD / 矢印キーから正規化ベクトルを算出し移動または車両操舵へ反映する
   * 3. 実装理由: tick ごとの入力リセット後もキーボード操舵を継続適用し、setKeyState との重複を防ぐため
   *
   * @returns なし
   */
  private applyKeyboardInput(): void {
    if (this.pressedKeys.size === 0) {
      this.runtime.setMoveVector(0, 0);
      return;
    }
    let dx = 0;
    let dy = 0;
    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) dx -= 1;
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) dx += 1;
    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) dy -= 1;
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) dy += 1;
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      dx /= len;
      dy /= len;
    }
    if (this.runtime.player.inVehicle) {
      this.runtime.steerInput = dx;
    } else {
      this.runtime.setMoveVector(dx, dy);
    }
  }

  /**
   * 1. 処理名: 視覚フィードバック状態取得
   * 2. 処理概要: 現在アクティブなスティック・ボタン・スライダー・キャンセル状態を描画用に集計する
   * 3. 実装理由: WireframeRenderer が操作中のノブ位置や射線ガイドを描画できるようにするため
   *
   * @returns InputVisualState オブジェクト
   */
  public getVisualState(): InputVisualState {
    const state: InputVisualState = {
      activeAimSticks: new Map<string, ActiveStickVisual>(),
      pressedButtons: new Set<string>(),
      sliderValues: this.sliderValues,
      sliderRawRatios: this.sliderRawRatios,
      activeSliders: new Set<string>(),
      shiftSliders: new Map<string, ShiftSliderVisual>(),
      inventoryScrollX: this.inventoryScrollX,
      cancelHovered: false,
      anyAimDragging: false,
    };
    for (const session of this.sessions.values()) {
      this.collectSessionVisual(session, state);
    }
    return state;
  }

  /**
   * 1. 処理名: 単一セッション視覚状態集計
   * 2. 処理概要: 1つのポインターセッションを InputVisualState へ反映する
   * 3. 実装理由: getVisualState の認知的複雑度を10以下に抑えるため
   *
   * @param session ポインターセッション
   * @param state 集計先視覚状態
   * @returns なし
   */
  private collectSessionVisual(session: PointerSession, state: InputVisualState): void {
    const ctrl = session.control;
    if (ctrl.type === 'ui_button') {
      state.pressedButtons.add(ctrl.id);
    } else if (ctrl.type === 'ui_slider') {
      state.activeSliders.add(ctrl.id);
    } else if (ctrl.type === 'ui_shift_slider') {
      state.shiftSliders.set(ctrl.id, computeShiftSliderState(ctrl, session.startY, session.currentY));
    } else if (ctrl.type === 'ui_gesture_zone') {
      state.activeGesture = {
        controlId: ctrl.id,
        startX: session.startX,
        startY: session.startY,
        currentX: session.currentX,
        currentY: session.currentY,
        charging: session.holdFired,
      };
    } else if (ctrl.type === 'ui_move_stick') {
      state.activeMoveStick = this.buildStickVisual(session, 56, false);
    } else if (ctrl.type === 'ui_aim_stick') {
      const aimVis = this.buildStickVisual(session, 44, this.isAimCancelled(session, 999));
      if (aimVis.cancelled) state.cancelHovered = true;
      if (aimVis.mag > 0.1) state.anyAimDragging = true;
      state.activeAimSticks.set(ctrl.id, aimVis);
    }
  }

  /**
   * 1. 処理名: インベントリスロット横スクロール更新
   * 2. 処理概要: ポインター横移動量に応じてスロットバーのスクロール位置を更新し最大スクロール範囲内に収める
   * 3. 実装理由: 表示スロット数を超える最大スロット数がある場合にスワイプで残りのスロットを閲覧可能にするため
   *
   * @param session ポインターセッション
   * @returns なし
   */
  private applyInventoryScroll(session: PointerSession): void {
    const ctrl = session.control;
    const geom = getInventoryGeometry(ctrl);
    if ((geom.layoutMode !== 'horizontal' && geom.layoutMode !== 'diagonal') || geom.layout.maxScrollX <= 0) return;
    const rad = (geom.angleDeg * Math.PI) / 180;
    const dx =
      (session.startX - session.currentX) * Math.cos(rad) + (session.startY - session.currentY) * Math.sin(rad);
    const nextScroll = Math.max(0, Math.min(geom.layout.maxScrollX, (session.initialScrollX ?? 0) + dx));
    this.inventoryScrollX.set(ctrl.id, nextScroll);
  }

  /**
   * 1. 処理名: インベントリスロットタップ判定
   * 2. 処理概要: 移動量が12px以内のタップ離上時に該当スロット番号を算出し onTap アクションを発火する
   * 3. 実装理由: 水平・斜め・扇形いずれの配置でもタップしたスロットを正確に選択させるため
   *
   * @param session ポインターセッション
   * @param x 離上時論理X座標
   * @param y 離上時論理Y座標
   * @returns なし
   */
  private handleInventoryTap(session: PointerSession, x: number, y: number): void {
    if (Math.hypot(x - session.startX, y - session.startY) > 12) return;
    const ctrl = session.control;
    const scrollX = this.inventoryScrollX.get(ctrl.id) ?? 0;
    const geom = getInventoryGeometry(ctrl, scrollX);
    if (geom.layoutMode === 'horizontal' || geom.layoutMode === 'diagonal') {
      const local = toBarLocalPoint(x, y, ctrl.transform.x, ctrl.transform.y, geom.angleDeg);
      const barLeft = ctrl.transform.x - geom.layout.barWidth / 2;
      const relX = local.x - (barLeft + geom.layout.padding) + scrollX;
      const step = geom.layout.slotSize + geom.layout.slotGap;
      const slotIndex = Math.max(0, Math.min(geom.layout.maxSlots - 1, Math.floor(relX / step)));
      this.dispatchIfBound(ctrl.actions.onTap, { slotIndex });
      return;
    }
    let bestIdx = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const slot of geom.slots) {
      const dist = Math.hypot(x - slot.centerX, y - slot.centerY);
      if (dist <= slot.size * 0.75 && dist < bestDist) {
        bestDist = dist;
        bestIdx = slot.index;
      }
    }
    if (bestIdx >= 0) {
      this.dispatchIfBound(ctrl.actions.onTap, { slotIndex: bestIdx });
    }
  }

  /**
   * 1. 処理名: セッションベクトル算出ヘルパー
   * 2. 処理概要: ポインターセッションの現在位置から正規化スティックベクトルを計算する
   * 3. 実装理由: 各スティック処理での重複計算を排除するため
   *
   * @param session ポインターセッション
   * @param defaultRadius デフォルト半径
   * @returns 正規化ベクトルと大きさ
   */
  private computeSessionVector(
    session: PointerSession,
    defaultRadius: number,
  ): { dx: number; dy: number; mag: number } {
    const ctrl = session.control;
    return computeStickVector(
      session.currentX - session.originX,
      session.currentY - session.originY,
      ctrl.transform.r ?? defaultRadius,
      ctrl.behavior?.deadzone ?? 0.14,
    );
  }

  /**
   * 1. 処理名: スティック視覚状態構築
   * 2. 処理概要: セッション情報から ActiveStickVisual オブジェクトを生成する
   * 3. 実装理由: getVisualState の認知的複雑度を10以下に保つため
   *
   * @param session ポインターセッション
   * @param defaultRadius デフォルト半径
   * @param cancelled キャンセル状態フラグ
   * @returns ActiveStickVisual
   */
  private buildStickVisual(session: PointerSession, defaultRadius: number, cancelled: boolean): ActiveStickVisual {
    const ctrl = session.control;
    const vec = this.computeSessionVector(session, defaultRadius);
    return {
      controlId: ctrl.id,
      originX: session.originX,
      originY: session.originY,
      ...vec,
      aoePreview: Boolean(ctrl.behavior?.aoePreview),
      visionConeOnly: Boolean(ctrl.behavior?.visionConeOnly),
      cancelled,
      color: ctrl.appearance.color,
    };
  }

  /**
   * 1. 処理名: セッション開始時アクション処理
   * 2. 処理概要: 押下直後に発火すべきボタンまたはスライダーの初期アクションを実行する
   * 3. 実装理由: pointerDown 処理を簡潔に保つため
   *
   * @param session 開始されたセッション
   * @returns なし
   */
  private handleSessionStart(session: PointerSession): void {
    const ctrl = session.control;
    if (ctrl.type === 'ui_button' || ctrl.type === 'ui_menu_button') {
      this.dispatchIfBound(ctrl.actions.onPress);
      if (ctrl.actions.onHold) {
        this.dispatchIfBound(ctrl.actions.onHold);
      }
    } else if (ctrl.type === 'ui_slider') {
      this.applySliderMove(session);
    } else if (ctrl.type === 'ui_shift_slider') {
      this.dispatchIfBound(ctrl.actions.onPress);
      this.dispatchShiftSliderHold(session);
    }
  }

  /**
   * 1. 処理名: 上スライド切替スライダー継続アクション発火
   * 2. 処理概要: 現在の上スライド量から段階を判定し、A なら onHold、B なら onSlideHold を発火する
   * 3. 実装理由: 押下直後と毎フレームの継続発火で同じ段階判定を共有するため
   *
   * @param session ポインターセッション
   * @returns なし
   */
  private dispatchShiftSliderHold(session: PointerSession): void {
    const ctrl = session.control;
    const { stage, progress } = computeShiftSliderState(ctrl, session.startY, session.currentY);
    this.dispatchIfBound(stage === 'B' ? ctrl.actions.onSlideHold : ctrl.actions.onHold, { value: progress });
  }

  /**
   * 1. 処理名: 移動スティック更新処理
   * 2. 処理概要: 移動スティックのベクトルを算出して onMove アクションを発火する
   * 3. 実装理由: pointerMove 内の分岐を単一責務メソッドへ分離するため
   *
   * @param session ポインターセッション
   * @returns なし
   */
  private applyMoveStick(session: PointerSession): void {
    const vec = this.computeSessionVector(session, 56);
    this.dispatchIfBound(session.control.actions.onMove, { ...vec, moveMode: session.control.behavior?.moveMode });
  }

  /**
   * 1. 処理名: エイムスティック移動更新処理
   * 2. 処理概要: エイムスティックのベクトルを算出して onMove アクション発火または照準向き更新を行う
   * 3. 実装理由: 視界コーン回転および移動のみ方式でのリアルタイム照準追従を行うため
   *
   * @param session ポインターセッション
   * @returns なし
   */
  private applyAimStickMove(session: PointerSession): void {
    const vec = this.computeSessionVector(session, 44);
    if (session.control.actions.onMove) {
      this.runtime.dispatchAction(session.control.actions.onMove, vec);
    } else if (this.runtime.hasMoveOnlyStick()) {
      this.runtime.setAimVector(vec.dx, vec.dy);
    }
  }

  /**
   * 1. 処理名: スライダー移動更新処理
   * 2. 処理概要: 現在X座標からスライダー値を算出し onValueChange を発火する
   * 3. 実装理由: スライダー押下時・ドラッグ時の共通更新処理とするため
   *
   * @param session ポインターセッション
   * @returns なし
   */
  private applySliderMove(session: PointerSession): void {
    const { value, rawRatio } = computeSliderMetrics(session.control, session.currentX);
    this.sliderValues.set(session.control.id, value);
    this.sliderRawRatios.set(session.control.id, rawRatio);
    this.dispatchIfBound(session.control.actions.onValueChange, { value });
  }

  /**
   * 1. 処理名: ジェスチャー移動更新処理
   * 2. 処理概要: 90ms以上継続ドラッグされたジェスチャー入力を移動ベクトルとして発火する
   * 3. 実装理由: 短タップ・フリックとドラッグ移動を明確に区別するため
   *
   * @param session ポインターセッション
   * @param nowMs 現在時刻（ms）
   * @returns なし
   */
  private applyGestureMove(session: PointerSession, nowMs: number): void {
    if (nowMs - session.startTime > 90) {
      const vec = computeStickVector(session.currentX - session.originX, session.currentY - session.originY, 56, 0.12);
      this.dispatchIfBound(session.control.actions.onMove, vec);
    }
  }

  /**
   * 1. 処理名: 外周連射更新処理
   * 2. 処理概要: エイムスティックの倒し量が閾値以上の間 onOuterHold を継続発火する
   * 3. 実装理由: パターン#05/#12の外周自動連射を実現するため
   *
   * @param session ポインターセッション
   * @returns なし
   */
  private tickAimOuterFire(session: PointerSession): void {
    const ctrl = session.control;
    const vec = this.computeSessionVector(session, 44);
    if (vec.mag >= (ctrl.behavior?.outerFireThreshold ?? 0.62) && ctrl.actions.onOuterHold) {
      this.runtime.dispatchAction(ctrl.actions.onOuterHold, vec);
    }
  }

  /**
   * 1. 処理名: エイムスティック離上処理
   * 2. 処理概要: キャンセル・短タップオートエイム・リリース発射の優先順位で離上イベントを処理する
   * 3. 実装理由: スキル・スティック型およびMOBA扇状型の操作仕様を統一処理するため
   *
   * @param session ポインターセッション
   * @param nowMs 現在時刻（ms）
   * @returns なし
   */
  private handleAimStickRelease(session: PointerSession, nowMs: number): void {
    const ctrl = session.control;
    const dt = nowMs - session.startTime;
    if (this.isAimCancelled(session, dt)) {
      this.runtime.logEvent('AIM_CANCELLED');
      return;
    }
    const vec = this.computeSessionVector(session, 44);
    if (ctrl.behavior?.tapAutoAim && dt < 240 && vec.mag < 0.24 && ctrl.actions.onTap) {
      this.runtime.dispatchAction(ctrl.actions.onTap);
      return;
    }
    if (ctrl.behavior?.releaseFire && ctrl.actions.onAimRelease && vec.mag >= 0.18) {
      this.runtime.dispatchAction(ctrl.actions.onAimRelease, vec);
    }
  }

  /**
   * 1. 処理名: 全面ジェスチャー離上処理
   * 2. 処理概要: 長押しチャージ・フリック・短タップを時間と移動距離から判定する
   * 3. 実装理由: パターン#02の1指4役ジェスチャー優先順位を実装するため
   *
   * @param session ポインターセッション
   * @param nowMs 現在時刻（ms）
   * @returns なし
   */
  private handleGestureRelease(session: PointerSession, nowMs: number): void {
    const ctrl = session.control;
    const dt = nowMs - session.startTime;
    const dist = Math.hypot(session.currentX - session.startX, session.currentY - session.startY);
    this.dispatchIfBound(ctrl.actions.onMove, { dx: 0, dy: 0, mag: 0 });

    if (session.holdFired && ctrl.actions.onLongHoldRelease) {
      this.runtime.dispatchAction(ctrl.actions.onLongHoldRelease);
    } else if (dt <= (ctrl.behavior?.flickMaxMs ?? 230) && dist >= (ctrl.behavior?.flickMinDist ?? 34)) {
      this.dispatchIfBound(ctrl.actions.onFlick);
    } else if (dt <= (ctrl.behavior?.tapMaxMs ?? 260) && dist < 18) {
      this.dispatchIfBound(ctrl.actions.onTap);
    }
  }

  /**
   * 1. 処理名: 照準キャンセル判定
   * 2. 処理概要: center 方式または zone 方式のキャンセル条件を満たしているか判定する
   * 3. 実装理由: 誤発射を防ぐ2種類のキャンセル方式をサポートするため
   *
   * @param session ポインターセッション
   * @param dtMs 経過時間（ms）
   * @returns キャンセル対象なら true
   */
  private isAimCancelled(session: PointerSession, dtMs: number): boolean {
    const mode = session.control.behavior?.cancelMode ?? 'none';
    if (mode === 'center' && dtMs > 220) {
      return Math.hypot(session.currentX - session.originX, session.currentY - session.originY) < 16;
    }
    if (mode === 'zone') {
      const cancelZones = this.runtime.resolveControls().filter((c) => c.type === 'ui_cancel_zone');
      return cancelZones.some(
        (z) =>
          Math.hypot(session.currentX - z.transform.x, session.currentY - z.transform.y) <= (z.transform.r ?? 34) + 12,
      );
    }
    return false;
  }

  /**
   * 1. 処理名: バインディング存在時アクション実行
   * 2. 処理概要: ActionBinding が定義されている場合のみランタイムへアクションを配送する
   * 3. 実装理由: オプショナルなイベントトリガー呼び出しの null チェックを共通化するため
   *
   * @param binding アクションバインディング
   * @param payload ペイロード
   * @returns なし
   */
  private dispatchIfBound(binding: ActionBinding | undefined, payload?: ActionPayload): void {
    if (binding) {
      this.runtime.dispatchAction(binding, payload);
    }
  }

  /**
   * 1. 処理名: オプションメニュー項目クリック判定
   * 2. 処理概要: menuOpen 展開中にメニュー項目が押された場合はそのアクションを実行し、メニューを閉じる
   * 3. 実装理由: 12番サンプルの [•••] メニュー展開中の排他操作をデータ駆動で実現するため
   *
   * @param resolved 解決済みコントロール一覧
   * @param x 論理X座標
   * @param y 論理Y座標
   * @returns メニュー操作として消費した場合は true
   */
  private handleOptionsMenuClick(resolved: ResolvedControl[], x: number, y: number): boolean {
    const menuCtrl = resolved.find((c) => c.type === 'ui_menu_button' && c.behavior?.menuItems?.length);
    if (!menuCtrl?.behavior?.menuItems) return false;

    const layout = computeOptionsMenuLayout(this.runtime.viewportWidth, menuCtrl.behavior.menuItems);
    const hit = layout.buttons.find((b) => Math.abs(x - b.x) <= b.w / 2 && Math.abs(y - b.y) <= b.h / 2);
    if (hit) {
      this.runtime.dispatchAction(hit.action);
    }
    this.runtime.state.menuOpen = false;
    return true;
  }
}
