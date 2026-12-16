import * as THREE from 'three';
import { computeInventorySlotPositions, computeNotchRect, computeThumbZoneSpecs } from '../schema/layout.ts';
import type { ActiveGestureVisual, ActiveStickVisual, InputVisualState, ShiftSliderVisual } from './InputRouter.ts';
import {
  addCircleFill,
  addCircleLine,
  addClippedRoundRectFill,
  addPolyline,
  addRectFill,
  addRoundRectFill,
  addRoundRectLine,
  addSectorFill,
  addTextMesh,
  addThickPolyline,
  addThickRoundRectLine,
  disposeSceneResources,
  estimateTextBoxWidth,
  TextTextureCache,
} from './threePrimitives.ts';
import {
  computeOptionsMenuLayout,
  type ResolvedControl,
  type RuntimeActorEntity,
  type VPadRuntime,
} from './VPadRuntime.ts';

/**
 * 1. 処理名: 編集オーバーレイ描画データ型
 * 2. 処理概要: エディタ編集モード時に重畳する選択枠とスマートガイド座標を保持する
 * 3. 実装理由: 同一の Three.js WebGL キャンバス上で編集ガイドも統合描画するため
 */
export interface EditOverlayData {
  boxes: Array<{ x: number; y: number; w: number; h: number; rotationDeg?: number }>;
  guideX: number | null;
  guideY: number | null;
  /** 範囲選択中のドラッグ矩形（論理座標） */
  marquee?: { x: number; y: number; w: number; h: number } | null;
}

/**
 * 1. 処理名: 描画トグルオプション型
 * 2. 処理概要: グリッド・サムゾーン・設計注釈・モックHUD・編集オーバーレイの指定を保持する
 * 3. 実装理由: ツールバーやスマホクライアントのトグルボタン状態をそのまま描画へ反映するため
 */
export interface RenderOptions {
  showGrid: boolean;
  showThumbZone: boolean;
  showAnnotations: boolean;
  showHud: boolean;
  showSafeArea?: boolean;
  editOverlay?: EditOverlayData;
}

const COLORS = {
  bg: '#ffffff',
  grid: '#cbd5e1',
  ink: '#0f172a',
  inkSub: '#334155',
  muted: '#64748b',
  primary: '#2563eb',
  context: '#d97706',
  danger: '#dc2626',
  success: '#16a34a',
  purple: '#7c3aed',
} as const;

const FONT_MONO_8 = '700 8px "JetBrains Mono", ui-monospace, monospace';
const FONT_MONO_9 = '700 9px "JetBrains Mono", ui-monospace, monospace';
const FONT_MONO_10 = '700 10px ui-monospace, monospace';
const FONT_SANS_11 = '700 11px sans-serif';
const FONT_ANNOTATION = '700 8.5px "JetBrains Mono", ui-monospace, monospace';

/**
 * 1. 処理名: アナログスライダー線幅定数
 * 2. 処理概要: 図鑑リファレンス GAS SLIDER の lineWidth（外枠 1.6 / 操作中 2.2・区切り線 1.4・ペダル記号 1.3）を保持する
 * 3. 実装理由: WebGL 既定の 1px 線ではリファレンスと太さが一致しないため
 */
const SLIDER_STROKE = {
  outline: 1.6,
  outlineActive: 2.2,
  divider: 1.4,
  pedal: 1.3,
} as const;

/**
 * 1. 処理名: 24px方眼グリッド構築
 * 2. 処理概要: 設計図風の24px間隔方眼と中央十字補助線を Three.js シーンへ追加する
 * 3. 実装理由: 部品整列の基準線と図鑑の設計図背景を再現するため
 *
 * @param scene 追加先シーン
 * @param w キャンバス幅
 * @param h キャンバス高さ
 * @returns なし
 */
function buildBlueprintGrid(scene: THREE.Scene, w: number, h: number): void {
  const step = 24;
  for (let x = step; x < w; x += step) {
    addPolyline(
      scene,
      [
        [x, 0],
        [x, h],
      ],
      -8,
      COLORS.grid,
      0.38,
      false,
      false,
      { kind: 'grid' },
    );
  }
  for (let y = step; y < h; y += step) {
    addPolyline(
      scene,
      [
        [0, y],
        [w, y],
      ],
      -8,
      COLORS.grid,
      0.38,
      false,
      false,
      { kind: 'grid' },
    );
  }
  addPolyline(
    scene,
    [
      [w / 2, 0],
      [w / 2, h],
    ],
    -7.5,
    '#94a3b8',
    0.45,
    true,
    false,
    { kind: 'grid' },
  );
  addPolyline(
    scene,
    [
      [0, h / 2],
      [w, h / 2],
    ],
    -7.5,
    '#94a3b8',
    0.45,
    true,
    false,
    { kind: 'grid' },
  );
}

/**
 * 1. 処理名: サムゾーン（親指可動域）構築
 * 2. 処理概要: 縦持ち/横持ちに応じた親指の快適到達域（緑）とストレッチ到達域（黄）の円弧を追加する
 * 3. 実装理由: 片手・両手操作時の到達性を設計時に視覚確認できるようにするため
 *
 * @param scene 追加先シーン
 * @param w キャンバス幅
 * @param h キャンバス高さ
 * @param isPortrait 縦持ちフラグ
 * @returns なし
 */
function buildThumbZoneOverlay(scene: THREE.Scene, w: number, h: number, isPortrait: boolean): void {
  const specs = computeThumbZoneSpecs(w, h, isPortrait);

  for (const { originX: ox, originY: oy, comfortR, stretchR } of specs) {
    addCircleFill(scene, ox, oy, stretchR, -6.5, '#eab308', 0.08, {
      kind: 'thumb_zone',
      originX: ox,
      originY: oy,
      comfortR,
      stretchR,
    });
    addCircleLine(scene, ox, oy, stretchR, -6.4, '#ca8a04', 0.5, true);
    addCircleFill(scene, ox, oy, comfortR, -6.2, '#22c55e', 0.11);
    addCircleLine(scene, ox, oy, comfortR, -6.1, '#16a34a', 0.55, true);
  }
}

/**
 * 1. 処理名: Game HUD オーバーレイ構築
 * 2. 処理概要: ゲーム側のステータスモックHUD（HP / ULT）を描画する
 * 3. 実装理由: コントローラUI設計時にゲーム側HUDの視認性を確認できるようにするため
 *
 * @param scene 追加先シーン
 * @param runtime ランタイムインスタンス
 * @param cache テキストテクスチャキャッシュ
 * @returns なし
 */
function buildGameHud(scene: THREE.Scene, runtime: VPadRuntime, cache: TextTextureCache): void {
  const p = runtime.player;
  addRoundRectFill(scene, 14, 14, 146, 26, 4, -4.5, '#ffffff', 0.9);
  addRoundRectLine(scene, 14, 14, 146, 26, 4, -4.4, '#cbd5e1', 1);
  addTextMesh(
    scene,
    `HP ${p.hp}  ULT ${Math.floor(p.ultCharge)}%`,
    22,
    27,
    -4.2,
    {
      font: FONT_MONO_10,
      color: COLORS.ink,
      align: 'left',
    },
    cache,
  );
}

/**
 * 1. 処理名: セーフエリア・ノッチ領域オーバーレイ構築
 * 2. 処理概要: 端末セーフエリア枠・Safe Area Insets 領域・ノッチ/Dynamic Island 領域を描画する
 * 3. 実装理由: スマホの物理・OS制約を回避する Safe Area とコントローラUIの干渉を防止するため
 *
 * @param scene 追加先シーン
 * @param runtime ランタイムインスタンス
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildSafeAreaOverlay(scene: THREE.Scene, runtime: VPadRuntime, cache: TextTextureCache): void {
  const w = runtime.viewportWidth;
  const h = runtime.viewportHeight;
  const orientation = runtime.project.canvas.orientation;
  const { safeArea, hudClearanceZones } = runtime.project.canvas;

  const sx = safeArea.left;
  const sy = safeArea.top;
  const sw = Math.max(0, w - safeArea.left - safeArea.right);
  const sh = Math.max(0, h - safeArea.top - safeArea.bottom);
  addRoundRectLine(scene, sx, sy, sw, sh, 4, -5, '#94a3b8', 0.45, true);

  for (const zone of hudClearanceZones) {
    const zw = Math.min(zone.w, w - zone.x);
    addRectFill(scene, zone.x, zone.y, zw, zone.h, -4.8, '#64748b', 0.06);
    addTextMesh(
      scene,
      'Safe Area Insets',
      zone.x + zw / 2,
      zone.y + 11,
      -4.6,
      {
        font: FONT_MONO_9,
        color: '#64748b',
        opacity: 0.75,
      },
      cache,
    );
  }

  // 実機セーフエリア適用中（スマホ実機クライアント）は本物のノッチがあるため仮想ノッチを描画しない
  if (runtime.deviceSafeArea) return;

  const isPortrait = orientation === 'portrait';
  const { x: left, y: top, w: notchW, h: notchH, radius } = computeNotchRect(w, h, orientation);
  const centerX = left + notchW / 2;
  const centerY = top + notchH / 2;

  // 外側セーフエリア干渉警戒ガイド
  addRoundRectLine(scene, left - 4, top - 4, notchW + 8, notchH + 8, radius + 3, 19.2, '#ef4444', 0.65, true);
  // ノッチ／Dynamic Island シルエット本体
  addRoundRectFill(scene, left, top, notchW, notchH, radius, 19.4, '#0f172a', 0.88, {
    kind: 'notch_overlay',
    orientation,
    centerX,
    centerY,
    width: notchW,
    height: notchH,
  });
  addRoundRectLine(scene, left, top, notchW, notchH, radius, 19.5, '#334155', 0.9);
  addTextMesh(
    scene,
    isPortrait ? 'NOTCH' : 'N',
    centerX,
    centerY,
    19.6,
    { font: FONT_MONO_8, color: '#94a3b8' },
    cache,
  );
}

/**
 * 1. 処理名: HUD部品描画
 * 2. 処理概要: HUDレイヤー等に配置された ui_hud 部品を種別（status_bar / minimap / ammo_counter / timer / custom）に応じて描画する
 * 3. 実装理由: HUDを他の部品と同様に自由配置・編集・表示切替できるようにするため
 *
 * @param scene 追加先シーン
 * @param ctrl 解決済みコントロール
 * @param runtime ランタイムインスタンス
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildHudWidgetControl(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  runtime: VPadRuntime,
  cache: TextTextureCache,
): void {
  const w = ctrl.transform.w ?? 164;
  const h = ctrl.transform.h ?? 38;
  const cx = ctrl.transform.x;
  const cy = ctrl.transform.y;
  const left = cx - w / 2;
  const top = cy - h / 2;
  const hudKind = ctrl.behavior?.hudKind ?? 'status_bar';
  const accent = ctrl.appearance.color ?? COLORS.ink;

  addRoundRectFill(scene, left, top, w, h, 6, 2.0, '#ffffff', 0.9, {
    kind: 'hud_widget',
    hudKind,
    controlId: ctrl.id,
  });
  addThickRoundRectLine(scene, left, top, w, h, 6, 2.1, accent, 1.3);

  if (hudKind === 'status_bar') {
    const p = runtime.player;
    const hpRatio = Math.max(0, Math.min(1, p.hp / Math.max(1, p.maxHp)));
    const barW = Math.max(24, w - 16);
    addRoundRectFill(scene, left + 8, top + h - 10, barW, 4, 2, 2.2, '#e2e8f0', 1);
    addRoundRectFill(scene, left + 8, top + h - 10, barW * hpRatio, 4, 2, 2.3, COLORS.success, 0.9);
    addTextMesh(
      scene,
      `HP ${p.hp}  ULT ${Math.floor(p.ultCharge)}%`,
      cx,
      top + Math.max(11, h * 0.38),
      2.4,
      { font: FONT_MONO_9, color: COLORS.ink },
      cache,
    );
    return;
  }

  if (hudKind === 'minimap') {
    const r = Math.max(10, Math.min(w, h) * 0.36);
    addCircleLine(scene, cx, cy, r, 2.2, COLORS.muted, 0.55);
    addPolyline(
      scene,
      [
        [cx - r, cy],
        [cx + r, cy],
      ],
      2.2,
      COLORS.muted,
      0.35,
    );
    addPolyline(
      scene,
      [
        [cx, cy - r],
        [cx, cy + r],
      ],
      2.2,
      COLORS.muted,
      0.35,
    );
    addCircleFill(scene, cx, cy, 3, 2.3, COLORS.primary, 0.9);
    addTextMesh(
      scene,
      ctrl.appearance.label || 'MAP',
      left + 18,
      top + 10,
      2.4,
      { font: FONT_MONO_8, color: COLORS.muted },
      cache,
    );
    return;
  }

  if (hudKind === 'ammo_counter') {
    const wep = runtime.player.weapons[runtime.player.weaponIdx] ?? 'MAIN';
    addTextMesh(scene, `${wep}  ${runtime.player.ammo}`, cx, cy, 2.4, { font: FONT_MONO_10, color: COLORS.ink }, cache);
    return;
  }

  const mainText = hudKind === 'timer' ? `${ctrl.appearance.label || 'TIME'} 02:45` : ctrl.appearance.label || 'HUD';
  addTextMesh(
    scene,
    mainText,
    cx,
    cy - (ctrl.appearance.subLabel ? 5 : 0),
    2.4,
    { font: FONT_MONO_10, color: COLORS.ink },
    cache,
  );
  if (ctrl.appearance.subLabel) {
    addTextMesh(scene, ctrl.appearance.subLabel, cx, cy + 8, 2.4, { font: FONT_MONO_8, color: COLORS.muted }, cache);
  }
}

/**
 * 1. 処理名: ワイヤーフレーム車両構築
 * 2. 処理概要: 丸角矩形車体とフロントガラス、CAR/DRIVEラベルを追加する
 * 3. 実装理由: パターン#11/#12の駐車車両および運転中車両の表現を統一するため
 *
 * @param scene 追加先シーン
 * @param x 中心X
 * @param y 中心Y
 * @param angle 回転角
 * @param occupied 乗車中かどうか
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildWireframeCar(
  scene: THREE.Scene,
  x: number,
  y: number,
  angle: number,
  occupied: boolean,
  cache: TextTextureCache,
): void {
  const group = new THREE.Group();
  group.position.set(x, y, 1.5);
  group.rotation.z = angle;
  group.userData = { kind: 'actor_vehicle' };

  const stroke = occupied ? COLORS.primary : COLORS.inkSub;
  addRoundRectFill(group, -24, -13, 48, 26, 6, 0, occupied ? '#dbeafe' : '#f8fafc', 0.95);
  addRoundRectLine(group, -24, -13, 48, 26, 6, 0.1, stroke, 1);
  addRoundRectLine(group, 4, -9, 9, 18, 1, 0.1, stroke, 1);
  addTextMesh(
    group,
    occupied ? 'DRIVE' : 'CAR',
    -6,
    0,
    0.2,
    {
      font: FONT_MONO_9,
      color: occupied ? '#1d4ed8' : '#475569',
    },
    cache,
  );
  scene.add(group);
}

/**
 * 1. 処理名: ダミーアクター群構築
 * 2. 処理概要: 敵・宝箱・資源・車両・建築物をそれぞれのワイヤーフレーム形状でシーンへ追加する
 * 3. 実装理由: フィールド上のインタラクション対象を直感的に視認できるようにするため
 *
 * @param scene 追加先シーン
 * @param runtime ランタイムインスタンス
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildActorEntities(scene: THREE.Scene, runtime: VPadRuntime, cache: TextTextureCache): void {
  for (const actor of runtime.actors) {
    const isDepleted = (actor.type === 'actor_enemy' || actor.type === 'actor_resource') && actor.hp <= 0;
    if (!runtime.isActorVisible(actor) || isDepleted) continue;
    if (actor.type === 'actor_vehicle') {
      if (!runtime.player.inVehicle) {
        buildWireframeCar(scene, actor.x, actor.y, actor.angle, false, cache);
      }
      continue;
    }
    buildSingleNonVehicleActor(scene, actor, cache);
  }
}

/**
 * 1. 処理名: 非車両アクター個別構築
 * 2. 処理概要: 敵・宝箱・資源・建築物を形状別にシーンへ追加する
 * 3. 実装理由: buildActorEntities の認知的複雑度を10以下に抑えるため
 *
 * @param scene 追加先シーン
 * @param actor アクターエンティティ
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildSingleNonVehicleActor(scene: THREE.Scene, actor: RuntimeActorEntity, cache: TextTextureCache): void {
  if (actor.type === 'actor_enemy') {
    const r = 15;
    addPolyline(
      scene,
      [
        [actor.x, actor.y - r],
        [actor.x + r, actor.y],
        [actor.x, actor.y + r],
        [actor.x - r, actor.y],
      ],
      1.2,
      '#475569',
      1,
      false,
      true,
      { kind: 'actor_enemy' },
    );
    addRectFill(scene, actor.x - 14, actor.y - r - 8, 28, 4, 1.3, '#e2e8f0', 1);
    addRectFill(scene, actor.x - 14, actor.y - r - 8, 28 * Math.max(0, actor.hp / actor.maxHp), 4, 1.4, '#ef4444', 1);
    return;
  }

  if (actor.type === 'actor_chest') {
    if (actor.opened) return;
    addRoundRectFill(scene, actor.x - 14, actor.y - 11, 28, 22, 2, 1.1, '#fef3c7', 1);
    addRoundRectLine(scene, actor.x - 14, actor.y - 11, 28, 22, 2, 1.2, COLORS.context, 1);
    addPolyline(
      scene,
      [
        [actor.x - 14, actor.y],
        [actor.x + 14, actor.y],
      ],
      1.3,
      COLORS.context,
      1,
    );
    addTextMesh(scene, 'CHEST', actor.x, actor.y - 17, 1.4, { font: FONT_MONO_9, color: '#b45309' }, cache);
    return;
  }

  if (actor.type === 'actor_building') {
    addRoundRectFill(scene, actor.x - 13, actor.y - 13, 26, 26, 2, 1.1, '#dbeafe', 0.9);
    addRoundRectLine(scene, actor.x - 13, actor.y - 13, 26, 26, 2, 1.2, COLORS.primary, 1);
    const lbl = actor.buildingKind === 'turret' ? 'GUN' : 'WALL';
    addTextMesh(scene, lbl, actor.x, actor.y, 1.3, { font: FONT_MONO_9, color: '#1d4ed8' }, cache);
    return;
  }

  addCircleFill(scene, actor.x, actor.y, 14, 1.1, '#dcfce7', 0.9);
  addCircleLine(scene, actor.x, actor.y, 14, 1.2, COLORS.success, 1);
  addTextMesh(
    scene,
    (actor.resourceKind ?? 'tree').toUpperCase(),
    actor.x,
    actor.y,
    1.3,
    {
      font: FONT_MONO_9,
      color: COLORS.inkSub,
    },
    cache,
  );
}

/**
 * 1. 処理名: 徒歩プレイヤー＆スクワッド構築
 * 2. 処理概要: 徒歩状態のプレイヤー本体・向き矢印・ステルス枠・スクワッド追従機を構築する
 * 3. 実装理由: buildPlayerAndWorldEffects の認知的複雑度を10以下に抑えるため
 *
 * @param scene 追加先シーン
 * @param runtime ランタイムインスタンス
 * @param displayAngle 表示向き角度
 * @returns なし
 */
function buildWalkingPlayer(scene: THREE.Scene, runtime: VPadRuntime, displayAngle: number): void {
  const p = runtime.player;
  const jumpScale = p.jumpTimer > 0 ? 1 + Math.sin((p.jumpTimer / 0.35) * Math.PI) * 0.38 : 1;
  const pGroup = new THREE.Group();
  pGroup.position.set(p.x, p.y, 2);
  pGroup.scale.set(jumpScale, jumpScale, 1);
  pGroup.userData = { kind: 'player' };

  if (p.stealth) {
    addCircleLine(pGroup, 0, 0, 22, 0.1, COLORS.muted, 0.8, true);
  }
  addCircleFill(pGroup, 0, 0, 14, 0.2, p.dashTimer > 0 ? '#bfdbfe' : '#ffffff', p.stealth ? 0.45 : 0.95);
  addCircleLine(pGroup, 0, 0, 14, 0.3, COLORS.ink, 1);
  const tipX = Math.cos(displayAngle) * 20;
  const tipY = Math.sin(displayAngle) * 20;
  addPolyline(
    pGroup,
    [
      [Math.cos(displayAngle) * 6, Math.sin(displayAngle) * 6],
      [tipX, tipY],
    ],
    0.4,
    COLORS.primary,
    1,
  );
  scene.add(pGroup);

  for (let i = 0; i < p.squadCount; i += 1) {
    const a = (Math.PI * 2 * i) / p.squadCount + 0.6;
    const ux = p.x + Math.cos(a) * 24;
    const uy = p.y + Math.sin(a) * 24;
    addCircleFill(scene, ux, uy, 6, 1.8, '#eff6ff', 0.95);
    addCircleLine(scene, ux, uy, 6, 1.9, COLORS.primary, 1);
  }
}

/**
 * 1. 処理名: 自機・視界コーン・弾丸・エフェクト構築
 * 2. 処理概要: 自機（徒歩または車両）、視界コーン、弾丸、波紋、テキストを構築する
 * 3. 実装理由: コントローラー操作結果を60fpsで直感的にフィードバックするため
 *
 * @param scene 追加先シーン
 * @param runtime ランタイムインスタンス
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildPlayerAndWorldEffects(scene: THREE.Scene, runtime: VPadRuntime, cache: TextTextureCache): void {
  const p = runtime.player;
  const displayAngle = runtime.getDisplayAngle();

  if (p.autoAttackMode === 'in_vision_cone') {
    const range = p.visionScanTimer > 0 ? 280 : 190;
    addSectorFill(scene, p.x, p.y, range, displayAngle - 0.48, displayAngle + 0.48, 0.8, '#0284c7', 0.14, {
      kind: 'vision_cone',
    });
  }

  if (p.inVehicle) {
    buildWireframeCar(scene, p.x, p.y, p.angle, true, cache);
  } else {
    buildWalkingPlayer(scene, runtime, displayAngle);
  }

  for (const proj of runtime.projectiles) {
    addCircleFill(scene, proj.x, proj.y, proj.radius, 2.4, proj.color, proj.kind === 'bullet' ? 0.92 : 0.32);
  }
  for (const ef of runtime.effects) {
    const ratio = 1 - ef.life / ef.maxLife;
    addCircleLine(
      scene,
      ef.x,
      ef.y,
      ef.r * (0.35 + ratio * 0.75),
      2.6,
      ef.color,
      Math.max(0, ef.life / ef.maxLife),
      false,
      {
        kind: 'effect',
      },
    );
  }
  for (const ft of runtime.floatingTexts) {
    addTextMesh(
      scene,
      ft.text,
      ft.x,
      ft.y,
      2.8,
      {
        font: FONT_MONO_10,
        color: ft.color,
        opacity: Math.max(0, ft.life / ft.maxLife),
        userData: { kind: 'floating_text' },
      },
      cache,
    );
  }
}

/**
 * 1. 処理名: エイム照準ガイド＆AoE着弾円構築
 * 2. 処理概要: ドラッグ中のエイムスティックに対し自機からの破線射線ガイドまたはAoE着弾円を描画する
 * 3. 実装理由: パターン#03/#04/#05/#09/#12 の照準フィードバックを正確に再現するため
 *
 * @param scene 追加先シーン
 * @param runtime ランタイムインスタンス
 * @param visual 入力視覚状態
 * @returns なし
 */
function buildAimGuides(scene: THREE.Scene, runtime: VPadRuntime, visual: InputVisualState): void {
  const px = runtime.player.x;
  const py = runtime.player.y;
  for (const aim of visual.activeAimSticks.values()) {
    if (aim.mag <= 0.16 || aim.visionConeOnly) continue;
    const ang = Math.atan2(aim.dy, aim.dx);
    const color = aim.cancelled ? COLORS.danger : (aim.color ?? COLORS.primary);

    if (aim.aoePreview) {
      const dist = 60 + aim.mag * 120;
      const tx = px + Math.cos(ang) * dist;
      const ty = py + Math.sin(ang) * dist;
      addPolyline(
        scene,
        [
          [px, py],
          [tx, ty],
        ],
        3,
        color,
        0.9,
        true,
        false,
        { kind: 'aim_guide' },
      );
      addCircleFill(scene, tx, ty, 54, 2.9, color, 0.14, { kind: 'aim_aoe' });
      addCircleLine(scene, tx, ty, 54, 3, color, 0.9, false, { kind: 'aim_aoe' });
    } else {
      const tx = px + Math.cos(ang) * 210;
      const ty = py + Math.sin(ang) * 210;
      addPolyline(
        scene,
        [
          [px, py],
          [tx, ty],
        ],
        3,
        color,
        0.9,
        true,
        false,
        { kind: 'aim_guide' },
      );
    }
  }
}

/**
 * 1. 処理名: スティック入力領域ガイド構築
 * 2. 処理概要: 設計注釈ON時に FLOATING TOUCH AREA または FIXED STICK AREA の破線枠を追加する
 * 3. 実装理由: フローティング/固定原点の違いをキャンバス上で明示するため
 *
 * @param scene 追加先シーン
 * @param ctrl 解決済みコントロール
 * @param ox 原点X
 * @param oy 原点Y
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildStickTouchArea(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  ox: number,
  oy: number,
  cache: TextTextureCache,
): void {
  const isFloating = ctrl.behavior?.floating !== false;
  const area = isFloating ? ctrl.behavior?.touchArea : { x: ox - 64, y: oy - 64, w: 128, h: 128 };
  if (!area) return;

  addRoundRectLine(scene, area.x + 4, area.y + 4, area.w - 8, area.h - 8, 4, 5, COLORS.primary, 0.35, true);
  addTextMesh(
    scene,
    isFloating ? 'FLOATING TOUCH AREA' : 'FIXED STICK AREA',
    area.x + 10,
    area.y + 16,
    5.2,
    {
      font: FONT_MONO_9,
      color: COLORS.primary,
      align: 'left',
    },
    cache,
  );
}

/**
 * 1. 処理名: スティックノブ＆ラベル構築
 * 2. 処理概要: スティックノブ円・中央ラベル・サブラベルを構築する
 * 3. 実装理由: buildStickControl の認知的複雑度を10以下に抑えるため
 *
 * @param scene 追加先シーン
 * @param ctrl コントロール
 * @param kx ノブ中心X
 * @param ky ノブ中心Y
 * @param knobR ノブ半径
 * @param accent アクセント色
 * @param isActive 操作中フラグ
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildStickKnob(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  kx: number,
  ky: number,
  knobR: number,
  accent: string,
  isActive: boolean,
  cache: TextTextureCache,
): void {
  addCircleFill(scene, kx, ky, knobR, 7, isActive ? accent : '#ffffff', 1);
  addCircleLine(scene, kx, ky, knobR, 7.2, isActive ? accent : COLORS.ink, 1);
  const labelColor = isActive ? '#ffffff' : COLORS.ink;
  const subColor = isActive ? '#ffffff' : COLORS.muted;
  addTextMesh(
    scene,
    ctrl.appearance.label,
    kx,
    ky + (ctrl.appearance.subLabel ? -3 : 0),
    7.5,
    { font: '700 10px sans-serif', color: labelColor },
    cache,
  );
  if (ctrl.appearance.subLabel) {
    addTextMesh(
      scene,
      ctrl.appearance.subLabel,
      kx,
      ky + 9,
      7.5,
      { font: '700 8px ui-monospace, monospace', color: subColor },
      cache,
    );
  }
}

/**
 * 1. 処理名: スティック部品構築
 * 2. 処理概要: スティック外周・十字ガイド・デッドゾーン・ベクトル線・ノブ・ラベルを構築する
 * 3. 実装理由: 移動スティックとエイムスティックの共通ワイヤーフレーム表現を提供するため
 *
 * @param scene 追加先シーン
 * @param ctrl 解決済みコントロール
 * @param active 操作中ビジュアル状態
 * @param showAnnotations 設計注釈表示フラグ
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildStickControl(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  active: ActiveStickVisual | undefined,
  showAnnotations: boolean,
  cache: TextTextureCache,
): void {
  const ox = active ? active.originX : ctrl.transform.x;
  const oy = active ? active.originY : ctrl.transform.y;
  const r = ctrl.transform.r ?? 52;
  const knobR = ctrl.transform.knobR ?? Math.round(r * 0.4);
  const accent = ctrl.appearance.color ?? COLORS.primary;
  const isActive = Boolean(active);

  if (showAnnotations) {
    buildStickTouchArea(scene, ctrl, ox, oy, cache);
  }

  addCircleFill(scene, ox, oy, r, 6, isActive ? accent : '#ffffff', isActive ? 0.1 : 0.78, { kind: 'control' });
  addCircleLine(scene, ox, oy, r, 6.2, isActive ? accent : '#475569', 1);
  addPolyline(
    scene,
    [
      [ox - r + 6, oy],
      [ox + r - 6, oy],
    ],
    6.3,
    '#94a3b8',
    0.55,
    true,
  );
  addPolyline(
    scene,
    [
      [ox, oy - r + 6],
      [ox, oy + r - 6],
    ],
    6.3,
    '#94a3b8',
    0.55,
    true,
  );
  addCircleLine(scene, ox, oy, r * 0.25, 6.3, '#94a3b8', 0.55, true);

  const kx = ox + (active ? active.dx * r : 0);
  const ky = oy + (active ? active.dy * r : 0);
  if (isActive) {
    addPolyline(
      scene,
      [
        [ox, oy],
        [kx, ky],
      ],
      6.5,
      accent,
      1,
    );
  }

  buildStickKnob(scene, ctrl, kx, ky, knobR, accent, isActive, cache);
}

/**
 * 1. 処理名: ボタン配色解決ヘルパー
 * 2. 処理概要: 押下・アクティブ・コンテキスト・カスタム色から塗りと線の色を決定する
 * 3. 実装理由: buildButtonControl の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl 解決済みコントロール
 * @param pressed 押下中フラグ
 * @returns accent, fill, fillOpacity, labelColor
 */
function resolveButtonStyle(
  ctrl: ResolvedControl,
  pressed: boolean,
): { accent: string; fill: string; fillOpacity: number; labelColor: string } {
  const app = ctrl.appearance;
  const isActive = pressed || Boolean(app.active);
  const accent = app.color ?? (app.contextMode ? COLORS.context : app.primary ? COLORS.primary : COLORS.inkSub);
  let fill = '#ffffff';
  let fillOpacity = 0.9;
  if (isActive) {
    fill = accent;
    fillOpacity = 0.22;
  } else if (app.contextMode) {
    fill = '#fef3c7';
    fillOpacity = 0.92;
  } else if (app.color) {
    fill = app.color;
    fillOpacity = 0.12;
  }
  const labelColor = app.color && app.color !== COLORS.muted ? app.color : COLORS.ink;
  return { accent, fill, fillOpacity, labelColor };
}

/**
 * 1. 処理名: ボタン外形構築ヘルパー
 * 2. 処理概要: 円形・矩形・ピル型のボタン外形とプライマリ二重リングを構築する
 * 3. 実装理由: buildButtonControl の認知的複雑度を10以下に抑えるため
 *
 * @param scene 追加先シーン
 * @param ctrl 解決済みコントロール
 * @param accent 枠線色
 * @param fill 塗り色
 * @param fillOpacity 塗り不透明度
 * @returns なし
 */
function buildButtonShape(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  accent: string,
  fill: string,
  fillOpacity: number,
): void {
  const { x, y, r = 34, w, h } = ctrl.transform;
  const app = ctrl.appearance;
  if (app.shape === 'rect' || app.shape === 'pill' || (w && h)) {
    const bw = w ?? r * 2;
    const bh = h ?? 32;
    const rad = app.shape === 'pill' ? bh / 2 : 8;
    addRoundRectFill(scene, x - bw / 2, y - bh / 2, bw, bh, rad, 8, fill, fillOpacity, { kind: 'control' });
    addRoundRectLine(scene, x - bw / 2, y - bh / 2, bw, bh, rad, 8.2, accent, 1);
    return;
  }
  addCircleFill(scene, x, y, r, 8, fill, fillOpacity, { kind: 'control' });
  addCircleLine(scene, x, y, r, 8.2, accent, 1);
  if (app.primary) {
    addCircleLine(scene, x, y, Math.max(4, r - 5), 8.3, accent, 0.85, true);
  }
}

/**
 * 1. 処理名: ボタン部品構築
 * 2. 処理概要: 円形・矩形・ピル型のボタン外形とラベル・サブラベルを構築する
 * 3. 実装理由: 攻撃・スキル・コンテキスト変容・ゲームパッド配色のボタン表現を再現するため
 *
 * @param scene 追加先シーン
 * @param ctrl 解決済みコントロール
 * @param pressed 押下中フラグ
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildButtonControl(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  pressed: boolean,
  cache: TextTextureCache,
): void {
  const { x, y, r = 34 } = ctrl.transform;
  const app = ctrl.appearance;
  const { accent, fill, fillOpacity, labelColor } = resolveButtonStyle(ctrl, pressed);

  buildButtonShape(scene, ctrl, accent, fill, fillOpacity);

  addTextMesh(
    scene,
    app.label,
    x,
    y + (app.subLabel ? -3 : 0),
    8.6,
    { font: r >= 34 ? '700 12px sans-serif' : '700 10.5px sans-serif', color: labelColor },
    cache,
  );
  if (app.subLabel) {
    addTextMesh(
      scene,
      app.subLabel,
      x,
      y + 10,
      8.6,
      { font: '700 8px ui-monospace, monospace', color: app.contextMode ? '#b45309' : COLORS.muted },
      cache,
    );
  }
}

/**
 * 1. 処理名: スライダーペダル記号構築
 * 2. 処理概要: スライダー左側のアクセルペダル枠と3本の横スリットを構築する
 * 3. 実装理由: buildSliderOverlayElements の認知的複雑度を10以下に抑えるため
 *
 * @param scene 追加先シーン
 * @param left 左端X
 * @param y 中心Y
 * @param active 操作中フラグ
 * @returns なし
 */
function buildSliderPedalGlyph(scene: THREE.Scene, left: number, y: number, active: boolean): void {
  const px = left + 20;
  const pedalColor = active ? '#15803d' : '#475569';
  addThickPolyline(
    scene,
    [
      [px - 5, y - 7],
      [px + 5, y - 7],
      [px + 5, y + 7],
      [px - 5, y + 7],
    ],
    8.5,
    pedalColor,
    SLIDER_STROKE.pedal,
    1,
    true,
    { kind: 'slider_pedal_box' },
  );
  for (const dy of [-3, 1, 4]) {
    addThickPolyline(
      scene,
      [
        [px - 3, y + dy],
        [px + 3, y + dy],
      ],
      8.55,
      pedalColor,
      SLIDER_STROKE.pedal,
      1,
      false,
      { kind: 'slider_pedal_slit' },
    );
  }
}

/**
 * 1. 処理名: スライダー記号・ノブ・テキスト構築
 * 2. 処理概要: ペダル記号・操作中ノブ・スロットル%・FULLラベルを構築する
 * 3. 実装理由: buildSliderControl の認知的複雑度を10以下に抑えるため
 *
 * @param scene 追加先シーン
 * @param ctrl コントロール
 * @param left 左端X
 * @param fullX FULL境界X
 * @param value 実効値
 * @param rawRatio 生比率
 * @param active 操作中フラグ
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildSliderOverlayElements(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  left: number,
  fullX: number,
  value: number,
  rawRatio: number,
  active: boolean,
  cache: TextTextureCache,
): void {
  const { x, y, w = 186 } = ctrl.transform;
  const fullRatio = ctrl.behavior?.fullRatio ?? 0.75;
  if (ctrl.behavior?.showPedalGlyph !== false) {
    buildSliderPedalGlyph(scene, left, y, active);
  }
  if (active) {
    const kx = Math.max(left + 12, Math.min(left + w - 12, left + w * rawRatio));
    addCircleFill(scene, kx, y, 7.5, 8.6, value >= 1 ? COLORS.success : COLORS.primary, 1);
  }
  const suffix = value >= 1 ? ' [FULL]' : '';
  const baseLabel = ctrl.appearance.label?.trim() || 'GAS SLIDER';
  const idleText = baseLabel.endsWith('→') ? baseLabel : `${baseLabel} →`;
  const pctText = value > 0.01 ? `GAS ${Math.round(value * 100)}%${suffix}` : idleText;
  addTextMesh(
    scene,
    pctText,
    x - 2,
    y,
    8.8,
    { font: '700 10px "JetBrains Mono", ui-monospace, monospace', color: COLORS.ink },
    cache,
  );
  addTextMesh(scene, 'FULL', fullX + (w * (1 - fullRatio)) / 2, y, 8.8, { font: FONT_MONO_8, color: '#15803d' }, cache);
}

/**
 * 1. 処理名: インベントリ描画用プレイヤー情報型
 * 2. 処理概要: 現在選択中スロット番号・武器一覧・残弾数を保持する
 * 3. 実装理由: インベントリスロット描画時の JSDoc 型定義を簡潔に保つため
 */
interface InventoryPlayerInfo {
  weaponIdx: number;
  weapons: string[];
  ammo: number;
}

/**
 * 1. 処理名: 単一インベントリスロット描画パラメータ型
 * 2. 処理概要: 個別スロットの描画位置・寸法・選択状態・表示ラベルを保持する
 * 3. 実装理由: buildSingleInventorySlot の引数定義を明確化するため
 */
interface InventorySlotDrawParams {
  slotIndex: number;
  slotLeft: number;
  slotTop: number;
  slotSize: number;
  innerLeft: number;
  innerRight: number;
  selected: boolean;
  accentColor: string;
  topLabel: string;
  subLabel: string;
  cache: TextTextureCache;
}

/**
 * 1. 処理名: インベントリスロット単一枠描画
 * 2. 処理概要: 可視範囲に収まる単一インベントリスロットの枠・背景・ラベルを構築する
 * 3. 実装理由: buildInventorySlotsControl の認知的複雑度を10以下に保つため
 *
 * @param scene 追加先シーン
 * @param params スロット描画パラメータ
 * @returns なし
 */
function buildSingleInventorySlot(scene: THREE.Object3D, params: InventorySlotDrawParams): void {
  const {
    slotIndex,
    slotLeft,
    slotTop,
    slotSize,
    innerLeft,
    innerRight,
    selected,
    accentColor,
    topLabel,
    subLabel,
    cache,
  } = params;
  const clampedLeft = Math.max(innerLeft, slotLeft);
  const clampedRight = Math.min(innerRight, slotLeft + slotSize);
  const clampedW = clampedRight - clampedLeft;
  if (clampedW < 6) return;

  const fillCol = selected ? accentColor : '#f8fafc';
  const fillAlpha = selected ? 0.18 : 0.92;
  const borderCol = selected ? accentColor : COLORS.muted;
  addRoundRectFill(scene, clampedLeft, slotTop, clampedW, slotSize, 6, 8.2, fillCol, fillAlpha, {
    kind: 'inventory_slot',
    slotIndex,
    selected,
  });
  addThickRoundRectLine(scene, clampedLeft, slotTop, clampedW, slotSize, 6, 8.3, borderCol, selected ? 1.8 : 1.0, {
    kind: 'inventory_slot_outline',
  });

  const centerX = slotLeft + slotSize / 2;
  if (centerX >= innerLeft + 6 && centerX <= innerRight - 6) {
    addTextMesh(
      scene,
      topLabel,
      centerX,
      slotTop + slotSize * 0.34,
      8.5,
      { font: FONT_MONO_8, color: COLORS.ink },
      cache,
    );
    addTextMesh(
      scene,
      subLabel,
      centerX,
      slotTop + slotSize * 0.72,
      8.5,
      { font: '700 8px "JetBrains Mono", ui-monospace, monospace', color: selected ? accentColor : COLORS.muted },
      cache,
    );
  }
}

/**
 * 1. 処理名: インベントリスロット群描画ヘルパー
 * 2. 処理概要: 算出済みスロット配列をクリップ範囲付きで順番に描画する
 * 3. 実装理由: 水平・斜め・扇形の各配置でスロット描画ループの重複をなくすため
 *
 * @param scene 追加先シーン
 * @param slots スロット座標配列
 * @param playerInfo プレイヤー武器・残弾情報
 * @param selectedIdx 選択中インデックス
 * @param accentColor アクセント色
 * @param innerLeft クリップ左端
 * @param innerRight クリップ右端
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildInventorySlotList(
  scene: THREE.Object3D,
  slots: ReturnType<typeof computeInventorySlotPositions>['slots'],
  playerInfo: InventoryPlayerInfo,
  selectedIdx: number,
  accentColor: string,
  innerLeft: number,
  innerRight: number,
  cache: TextTextureCache,
): void {
  for (const slot of slots) {
    const wepName = playerInfo.weapons[slot.index];
    const topLabel = wepName ? wepName.slice(0, 4) : `#${slot.index + 1}`;
    const subLabel = slot.index === selectedIdx ? String(playerInfo.ammo) : `${slot.index + 1}`;
    buildSingleInventorySlot(scene, {
      slotIndex: slot.index,
      slotLeft: slot.left,
      slotTop: slot.top,
      slotSize: slot.size,
      innerLeft,
      innerRight,
      selected: slot.index === selectedIdx,
      accentColor,
      topLabel,
      subLabel,
      cache,
    });
  }
}

/**
 * 1. 処理名: 非水平インベントリガイド描画ヘルパー
 * 2. 処理概要: 扇形・斜め配置時の中心ピボットとガイド線を描画する
 * 3. 実装理由: buildInventorySlotsControl の認知的複雑度を10以下に保つため
 *
 * @param scene 追加先シーン
 * @param layoutMode 配置モード
 * @param centerX 中心X
 * @param centerY 中心Y
 * @param slots スロット座標配列
 * @returns なし
 */
function buildNonHorizontalInventoryGuides(
  scene: THREE.Scene,
  layoutMode: 'diagonal' | 'fan',
  centerX: number,
  centerY: number,
  slots: ReturnType<typeof computeInventorySlotPositions>['slots'],
): void {
  if (layoutMode === 'fan') {
    addCircleFill(scene, centerX, centerY, 4, 7.9, COLORS.muted, 0.45);
    for (const slot of slots) {
      addPolyline(
        scene,
        [
          [centerX, centerY],
          [slot.centerX, slot.centerY],
        ],
        7.8,
        COLORS.muted,
        0.28,
      );
    }
    return;
  }
  if (slots.length >= 2) {
    const first = slots[0];
    const last = slots[slots.length - 1];
    addPolyline(
      scene,
      [
        [first.centerX, first.centerY],
        [last.centerX, last.centerY],
      ],
      7.8,
      COLORS.muted,
      0.28,
    );
  }
}

/**
 * 1. 処理名: インベントリスロット部品構築
 * 2. 処理概要: 表示スロット数・最大スロット数・配置モード（水平/斜め/扇形）に応じてスロット群を構築する
 * 3. 実装理由: 横スクロールおよび斜め・扇形配置インベントリUIを3画面共通で描画するため
 *
 * @param scene 追加先シーン
 * @param ctrl 解決済みコントロール
 * @param scrollX 現在の横スクロール量（px）
 * @param playerInfo プレイヤー武器・残弾情報
 * @param cache テキストキャッシュ
 * @returns なし
 */
/**
 * 1. 処理名: バー型インベントリ本体描画ヘルパー
 * 2. 処理概要: 指定座標中心に水平バー（外枠・スロット群・スクロールサム）を描画する
 * 3. 実装理由: horizontal と diagonal（Group回転）でバー描画処理を完全共通化するため
 *
 * @param parent 描画先 Object3D（Scene または回転 Group）
 * @param cx ローカル中心X
 * @param cy ローカル中心Y
 * @param ctrl 解決済みコントロール
 * @param scrollX 横スクロール量
 * @param playerInfo プレイヤー武器・残弾情報
 * @param accentColor アクセント色
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildInventoryBarElements(
  parent: THREE.Object3D,
  cx: number,
  cy: number,
  ctrl: ResolvedControl,
  scrollX: number,
  playerInfo: InventoryPlayerInfo,
  accentColor: string,
  cache: TextTextureCache,
): void {
  const localGeom = computeInventorySlotPositions(
    { ...ctrl.behavior, slotLayout: 'horizontal' },
    cx,
    cy,
    scrollX,
    ctrl.transform.w,
    ctrl.transform.h,
  );
  const { layout, slots } = localGeom;
  const selectedIdx = Math.max(0, Math.min(layout.maxSlots - 1, playerInfo.weaponIdx));
  const left = cx - layout.barWidth / 2;
  const top = cy - layout.barHeight / 2;
  const innerLeft = left + layout.padding;
  const innerRight = left + layout.barWidth - layout.padding;
  const clampedScroll = Math.max(0, Math.min(layout.maxScrollX, scrollX));

  addRoundRectFill(parent, left, top, layout.barWidth, layout.barHeight, 10, 8, COLORS.bg, 0.9, {
    kind: 'inventory_bar',
  });
  addThickRoundRectLine(parent, left, top, layout.barWidth, layout.barHeight, 10, 8.1, COLORS.inkSub, 1.5, {
    kind: 'inventory_bar_outline',
  });
  buildInventorySlotList(parent, slots, playerInfo, selectedIdx, accentColor, innerLeft, innerRight, cache);

  if (layout.maxScrollX > 0) {
    const trackW = Math.max(12, innerRight - innerLeft);
    const thumbW = Math.max(10, trackW * (layout.barWidth / layout.contentWidth));
    const thumbX = innerLeft + (clampedScroll / layout.maxScrollX) * (trackW - thumbW);
    addRoundRectFill(parent, thumbX, top + layout.barHeight - 3, thumbW, 2, 1, 8.6, accentColor, 0.85, {
      kind: 'inventory_scroll_thumb',
    });
  }
}

/**
 * 1. 処理名: インベントリスロット部品構築
 * 2. 処理概要: 表示スロット数・最大スロット数・配置モード（水平/斜め/扇形）に応じてスロット群を構築する
 * 3. 実装理由: 横スクロールおよび斜め・扇形配置インベントリUIを3画面共通で描画するため
 *
 * @param scene 追加先シーン
 * @param ctrl 解決済みコントロール
 * @param scrollX 現在の横スクロール量（px）
 * @param playerInfo プレイヤー武器・残弾情報
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildInventorySlotsControl(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  scrollX: number,
  playerInfo: InventoryPlayerInfo,
  cache: TextTextureCache,
): void {
  const geom = computeInventorySlotPositions(
    ctrl.behavior,
    ctrl.transform.x,
    ctrl.transform.y,
    scrollX,
    ctrl.transform.w,
    ctrl.transform.h,
  );
  const { layout, layoutMode, slots } = geom;
  const accentColor = ctrl.appearance.color ?? COLORS.primary;
  const selectedIdx = Math.max(0, Math.min(layout.maxSlots - 1, playerInfo.weaponIdx));

  if (layoutMode === 'horizontal') {
    buildInventoryBarElements(scene, ctrl.transform.x, ctrl.transform.y, ctrl, scrollX, playerInfo, accentColor, cache);
    return;
  }
  if (layoutMode === 'diagonal') {
    const group = new THREE.Group();
    group.position.set(ctrl.transform.x, ctrl.transform.y, 0);
    group.rotation.z = (geom.angleDeg * Math.PI) / 180;
    buildInventoryBarElements(group, 0, 0, ctrl, scrollX, playerInfo, accentColor, cache);
    scene.add(group);
    return;
  }

  buildNonHorizontalInventoryGuides(scene, layoutMode, ctrl.transform.x, ctrl.transform.y, slots);
  buildInventorySlotList(scene, slots, playerInfo, selectedIdx, accentColor, -10000, 10000, cache);
}

/**
 * 1. 処理名: 設計注釈タグ構築
 * 2. 処理概要: 文字幅+8px・高さ14px・角丸3pxの濃紺タグと白文字注釈を、キャンバス左右端からはみ出さない位置に構築する
 * 3. 実装理由: 図鑑リファレンス drawAnnotationTag と同じ寸法・配置で注釈を描画するため（固定幅だと長文がはみ出す）
 *
 * @param scene 追加先シーン
 * @param text 注釈文字列
 * @param anchorX 基準X（タグ中心）
 * @param anchorY 基準Y（リファレンスの cy。タグは cy-8〜cy+6 に描かれる）
 * @param viewportWidth キャンバス論理幅
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildAnnotationTag(
  scene: THREE.Scene,
  text: string,
  anchorX: number,
  anchorY: number,
  viewportWidth: number,
  cache: TextTextureCache,
): void {
  const entry = cache.getOrCreate(text, FONT_ANNOTATION, '#f8fafc');
  const tagW = entry ? entry.width : estimateTextBoxWidth(text, FONT_ANNOTATION);
  const tagH = 14;
  const cx = Math.max(tagW / 2 + 6, Math.min(viewportWidth - tagW / 2 - 6, anchorX));
  const cy = Math.max(14, anchorY);
  addRoundRectFill(scene, cx - tagW / 2, cy - 8, tagW, tagH, 3, 29, COLORS.ink, 0.86, {
    kind: 'annotation_tag',
    width: tagW,
    height: tagH,
    centerX: cx,
    centerY: cy,
  });
  addTextMesh(scene, text, cx, cy - 1, 29.2, { font: FONT_ANNOTATION, color: '#f8fafc' }, cache);
}

/**
 * 1. 処理名: カプセル上下インセット算出ヘルパー
 * 2. 処理概要: 指定X座標における角丸カプセルの上下端インセット量を計算する
 * 3. 実装理由: 斜め区切り線をカプセル外枠内にクリップするため
 *
 * @param px 対象X座標
 * @param left カプセル左端X
 * @param w カプセル幅
 * @param rad カプセル角丸半径
 * @returns 上下端インセット量（px）
 */
function capsuleInsetAtX(px: number, left: number, w: number, rad: number): number {
  const cxL = left + rad;
  const cxR = left + w - rad;
  const dx = px < cxL ? cxL - px : px > cxR ? px - cxR : 0;
  return rad - Math.sqrt(Math.max(0, rad * rad - dx * dx));
}

/**
 * 1. 処理名: アナログスライダー部品構築
 * 2. 処理概要: カプセル枠・FULLゾーン・斜め区切り線・ペダル記号・進捗バー・ノブを構築する
 * 3. 実装理由: パターン#12の右端1/4フルスロットル・アナログアクセルUIを忠実に再現するため
 *
 * @param scene 追加先シーン
 * @param ctrl 解決済みコントロール
 * @param value 実効出力値 (0..1)
 * @param rawRatio 生ドラッグ位置比率 (0..1)
 * @param active 操作中フラグ
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildSliderControl(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  value: number,
  rawRatio: number,
  active: boolean,
  cache: TextTextureCache,
): void {
  const { x, y, w = 186, h = 34 } = ctrl.transform;
  const fullRatio = ctrl.behavior?.fullRatio ?? 0.75;
  const left = x - w / 2;
  const top = y - h / 2;
  const rad = h / 2;
  const fullX = left + w * fullRatio;
  const accentColor = value >= 1 ? COLORS.success : COLORS.primary;

  addRoundRectFill(scene, left, top, w, h, rad, 8, '#ffffff', 0.9, { kind: 'control' });
  addClippedRoundRectFill(scene, left, top, w, h, rad, fullX, left + w, 8.1, COLORS.success, 0.1, {
    kind: 'slider_full_zone',
  });
  if (value > 0.01) {
    const fillW = Math.max(12, w * Math.min(1, rawRatio));
    const fillOpacity = value >= 1 ? 0.34 : 0.24;
    addClippedRoundRectFill(scene, left, top, w, h, rad, left, left + fillW, 8.2, accentColor, fillOpacity, {
      kind: 'slider_fill_bar',
    });
  }
  const topInset = capsuleInsetAtX(fullX - 4, left, w, rad);
  const bottomInset = capsuleInsetAtX(fullX + 4, left, w, rad);
  addThickPolyline(
    scene,
    [
      [fullX - 4, top + topInset],
      [fullX + 4, top + h - bottomInset],
    ],
    8.3,
    COLORS.muted,
    SLIDER_STROKE.divider,
    1,
    false,
    { kind: 'slider_divider' },
  );
  addThickRoundRectLine(
    scene,
    left,
    top,
    w,
    h,
    rad,
    8.4,
    active ? COLORS.success : COLORS.inkSub,
    active ? SLIDER_STROKE.outlineActive : SLIDER_STROKE.outline,
    { kind: 'slider_outline' },
  );
  buildSliderOverlayElements(scene, ctrl, left, fullX, value, rawRatio, active, cache);
}

/**
 * 1. 処理名: 上スライド切替スライダー部品構築
 * 2. 処理概要: 角丸枠・上段 B / 下段 A のラベル・スライドバーを構築し、操作中は段階 A を緑、段階 B を琥珀色で強調する
 * 3. 実装理由: タッチで A（例: ブレーキ）、上スライドで B（例: 後進）へ切り替わる2段操作の状態を視覚化するため
 *
 * @param scene 追加先シーン
 * @param ctrl 解決済みコントロール
 * @param active 操作中の段階・上スライド量（未操作時は undefined）
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildShiftSliderControl(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  active: ShiftSliderVisual | undefined,
  cache: TextTextureCache,
): void {
  const { x, y, w = 96, h = 84 } = ctrl.transform;
  const left = x - w / 2;
  const top = y - h / 2;
  const travel = h / 2;
  const rowA = y + h / 4;
  const rowB = y - h / 4;
  const stage = active?.stage ?? 'A';
  const accent = stage === 'B' ? COLORS.context : COLORS.success;
  const barW = w * 0.84;
  const barH = Math.min(h * 0.38, 30);
  const barY = rowA - (active?.progress ?? 0) * travel;

  addRoundRectFill(scene, left, top, w, h, 10, 8, '#ffffff', 0.9, { kind: 'control' });
  if (active?.stage === 'B') {
    addRoundRectFill(scene, left, top, w, h, 10, 8.05, COLORS.context, 0.16, { kind: 'shift_slider_tint' });
  }
  if (active) {
    addRoundRectFill(scene, x - barW / 2, barY - barH / 2, barW, barH, barH / 2, 8.2, accent, 0.22, {
      kind: 'shift_slider_bar_fill',
      stage,
    });
  }
  addThickRoundRectLine(
    scene,
    x - barW / 2,
    barY - barH / 2,
    barW,
    barH,
    barH / 2,
    8.3,
    active ? accent : COLORS.inkSub,
    1.6,
    {
      kind: 'shift_slider_bar',
      stage,
      centerY: barY,
    },
  );
  addThickRoundRectLine(scene, left, top, w, h, 10, 8.4, active ? accent : COLORS.inkSub, active ? 2.2 : 1.6, {
    kind: 'shift_slider_outline',
  });
  const labelA = ctrl.appearance.label?.trim() || 'A';
  const labelB = ctrl.appearance.subLabel?.trim() || 'B';
  const rows: Array<[string, number, 'A' | 'B']> = [
    [labelB, rowB, 'B'],
    [labelA, rowA, 'A'],
  ];
  for (const [text, rowY, rowStage] of rows) {
    addTextMesh(
      scene,
      text,
      x,
      rowY,
      8.6,
      {
        font: FONT_SANS_11,
        color: active && stage === rowStage ? COLORS.ink : COLORS.inkSub,
        userData: { kind: 'shift_slider_label', stage: rowStage },
      },
      cache,
    );
  }
}

/**
 * 1. 処理名: 全面ジェスチャー領域構築
 * 2. 処理概要: 破線矩形枠と操作ヒントテキスト、およびドラッグ/チャージ中ガイドを構築する
 * 3. 実装理由: パターン#02のスティックレス全面ジェスチャーUIを可視化するため
 *
 * @param scene 追加先シーン
 * @param ctrl 解決済みコントロール
 * @param active 操作中ジェスチャー視覚状態
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildGestureZoneControl(
  scene: THREE.Scene,
  ctrl: ResolvedControl,
  active: ActiveGestureVisual | undefined,
  cache: TextTextureCache,
): void {
  const { x, y, w = 390, h = 540 } = ctrl.transform;
  const left = x - w / 2;
  const top = y - h / 2;
  addRoundRectLine(scene, left + 10, top + 6, w - 20, h - 12, 4, -2, COLORS.primary, 0.35, true, { kind: 'control' });
  addTextMesh(
    scene,
    'FULL-SCREEN GESTURE ZONE',
    x,
    top + h - 24,
    -1.8,
    {
      font: FONT_MONO_10,
      color: COLORS.muted,
      opacity: 0.78,
    },
    cache,
  );
  addTextMesh(
    scene,
    'DRAG: MOVE / TAP: COMBO / FLICK: ROLL / HOLD: CHARGE',
    x,
    top + h - 10,
    -1.8,
    {
      font: FONT_MONO_9,
      color: COLORS.muted,
      opacity: 0.72,
    },
    cache,
  );

  if (active && active.controlId === ctrl.id) {
    const color = active.charging ? COLORS.context : COLORS.primary;
    addCircleLine(scene, active.startX, active.startY, active.charging ? 28 : 16, 4, color, 1);
    addPolyline(
      scene,
      [
        [active.startX, active.startY],
        [active.currentX, active.currentY],
      ],
      4.1,
      color,
      1,
    );
  }
}

/**
 * 1. 処理名: オプションメニュー展開オーバーレイ構築
 * 2. 処理概要: menuOpen 時にメニューパネル枠と各項目ボタンを最前面へ追加する
 * 3. 実装理由: パターン#12の [•••] メニュー展開UIをデータ駆動で再現するため
 *
 * @param scene 追加先シーン
 * @param resolved 解決済みコントロール一覧
 * @param runtime ランタイムインスタンス
 * @param cache テキストキャッシュ
 * @returns なし
 */
function buildOptionsMenuOverlay(
  scene: THREE.Scene,
  resolved: ResolvedControl[],
  runtime: VPadRuntime,
  cache: TextTextureCache,
): void {
  const menuCtrl = resolved.find((c) => c.type === 'ui_menu_button' && c.behavior?.menuItems?.length);
  if (!menuCtrl?.behavior?.menuItems) return;

  const { panel, buttons } = computeOptionsMenuLayout(runtime.viewportWidth, menuCtrl.behavior.menuItems);
  addRoundRectFill(scene, panel.x, panel.y, panel.w, panel.h, 12, 32, '#ffffff', 0.96);
  addRoundRectLine(scene, panel.x, panel.y, panel.w, panel.h, 12, 32.2, COLORS.ink, 1);
  addTextMesh(
    scene,
    panel.title,
    panel.x + 12,
    panel.y + 17,
    32.4,
    {
      font: FONT_MONO_10,
      color: COLORS.ink,
      align: 'left',
    },
    cache,
  );

  for (const btn of buttons) {
    addRoundRectFill(scene, btn.x - btn.w / 2, btn.y - btn.h / 2, btn.w, btn.h, 8, 33, '#ffffff', 0.95);
    addRoundRectLine(scene, btn.x - btn.w / 2, btn.y - btn.h / 2, btn.w, btn.h, 8, 33.2, COLORS.inkSub, 1);
    addTextMesh(scene, btn.label, btn.x, btn.y, 33.4, { font: FONT_SANS_11, color: COLORS.ink }, cache);
  }
}

/**
 * 1. 処理名: 編集オーバーレイ構築
 * 2. 処理概要: 選択中部品の青枠・リサイズハンドル・スマートガイド線を Three.js で描画する
 * 3. 実装理由: Canvas 2D に依存せず Three.js 単独でエディタ表示を完結させるため
 *
 * @param scene 追加先シーン
 * @param overlay 編集オーバーレイデータ
 * @param w キャンバス幅
 * @param h キャンバス高さ
 * @returns なし
 */
function buildEditOverlay(scene: THREE.Scene, overlay: EditOverlayData, w: number, h: number): void {
  if (overlay.marquee) {
    const m = overlay.marquee;
    addRectFill(scene, m.x, m.y, m.w, m.h, 47.5, COLORS.primary, 0.08, { kind: 'marquee' });
    addPolyline(
      scene,
      [
        [m.x, m.y],
        [m.x + m.w, m.y],
        [m.x + m.w, m.y + m.h],
        [m.x, m.y + m.h],
      ],
      48.6,
      COLORS.primary,
      0.9,
      true,
      true,
      { kind: 'marquee' },
    );
  }
  for (const box of overlay.boxes) {
    if (box.rotationDeg) {
      const group = new THREE.Group();
      group.position.set(box.x + box.w / 2, box.y + box.h / 2, 0);
      group.rotation.z = (box.rotationDeg * Math.PI) / 180;
      addRoundRectLine(group, -box.w / 2 - 2, -box.h / 2 - 2, box.w + 4, box.h + 4, 2, 48, COLORS.primary, 1);
      addRectFill(group, box.w / 2 - 3, box.h / 2 - 3, 8, 8, 49, COLORS.primary, 1);
      scene.add(group);
      continue;
    }
    addRoundRectLine(scene, box.x - 2, box.y - 2, box.w + 4, box.h + 4, 2, 48, COLORS.primary, 1);
    addRectFill(scene, box.x + box.w - 3, box.y + box.h - 3, 8, 8, 49, COLORS.primary, 1);
  }
  if (overlay.guideX !== null) {
    addPolyline(
      scene,
      [
        [overlay.guideX, 0],
        [overlay.guideX, h],
      ],
      48.5,
      '#0284c7',
      0.9,
      true,
    );
  }
  if (overlay.guideY !== null) {
    addPolyline(
      scene,
      [
        [0, overlay.guideY],
        [w, overlay.guideY],
      ],
      48.5,
      '#0284c7',
      0.9,
      true,
    );
  }
}

/**
 * 1. 処理名: Three.js ワイヤーフレーム共通描画エンジン
 * 2. 処理概要: ランタイム状態と入力視覚状態から Three.js シーンを構築し WebGLRenderer で描画する
 * 3. 実装理由: PC編集プレビュー・PC実行モード・スマホ実機クライアントの3画面で Three.js 描画を共有するため
 */
export class WireframeRenderer {
  private readonly textCache = new TextTextureCache();
  private glRenderer: THREE.WebGLRenderer | null = null;
  private attachedCanvas: HTMLCanvasElement | null = null;

  /**
   * 1. 処理名: Three.js シーン構築
   * 2. 処理概要: ランタイム状態・視覚状態・表示オプションから完全な Three.js シーンとカメラを生成する
   * 3. 実装理由: ブラウザ描画とヘッドレス単体テストで同一の描画構築ロジックを共有するため
   *
   * @param runtime ランタイムインスタンス
   * @param visual 入力視覚状態
   * @param options 表示オプション
   * @returns scene と camera
   */
  public buildScene(
    runtime: VPadRuntime,
    visual: InputVisualState,
    options: RenderOptions,
  ): { scene: THREE.Scene; camera: THREE.OrthographicCamera } {
    const w = runtime.viewportWidth;
    const h = runtime.viewportHeight;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(COLORS.bg);

    const camera = new THREE.OrthographicCamera(0, w, 0, h, 0.1, 200);
    camera.position.set(0, 0, 100);

    addRectFill(scene, 0, 0, w, h, -10, COLORS.bg, 1);
    if (options.showGrid) buildBlueprintGrid(scene, w, h);
    if (options.showThumbZone) buildThumbZoneOverlay(scene, w, h, runtime.project.canvas.orientation === 'portrait');
    if (options.showHud) buildGameHud(scene, runtime, this.textCache);
    if (options.showSafeArea) buildSafeAreaOverlay(scene, runtime, this.textCache);

    buildActorEntities(scene, runtime, this.textCache);
    buildPlayerAndWorldEffects(scene, runtime, this.textCache);
    buildAimGuides(scene, runtime, visual);

    const resolved = runtime.resolveControls();
    const playerInfo = {
      weaponIdx: runtime.player.weaponIdx,
      weapons: runtime.player.weapons,
      ammo: runtime.player.ammo,
    };
    for (const ctrl of resolved) {
      if (ctrl.type === 'ui_hud' && !options.showHud) continue;
      this.buildSingleControl(scene, ctrl, visual, options.showAnnotations, w, playerInfo, runtime);
    }
    if (runtime.state.menuOpen) {
      buildOptionsMenuOverlay(scene, resolved, runtime, this.textCache);
    }
    if (options.editOverlay) {
      buildEditOverlay(scene, options.editOverlay, w, h);
    }

    return { scene, camera };
  }

  /**
   * 1. 処理名: Canvas要素への WebGL 描画
   * 2. 処理概要: 指定された HTMLCanvasElement に対して Three.js WebGLRenderer でフレームを描画する
   * 3. 実装理由: 60fps ループおよび編集ビューポートの単一描画エントリポイントを提供するため
   *
   * @param canvas 出力先 HTMLCanvasElement
   * @param runtime ランタイムインスタンス
   * @param visual 入力視覚状態
   * @param options 表示オプション
   * @returns なし
   */
  public renderToCanvas(
    canvas: HTMLCanvasElement,
    runtime: VPadRuntime,
    visual: InputVisualState,
    options: RenderOptions,
  ): void {
    const gl = this.ensureWebGLRenderer(canvas);
    if (!gl) return;
    const w = runtime.viewportWidth;
    const h = runtime.viewportHeight;
    gl.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    gl.setSize(w, h, false);

    const { scene, camera } = this.buildScene(runtime, visual, options);
    gl.render(scene, camera);
    disposeSceneResources(scene);
  }

  /**
   * 1. 処理名: リソース解放
   * 2. 処理概要: TextTextureCache と WebGLRenderer を破棄し GPU メモリを解放する
   * 3. 実装理由: コンポーネントアンマウント時のリソースリークを防止するため
   *
   * @returns なし
   */
  public dispose(): void {
    this.textCache.dispose();
    this.glRenderer?.dispose();
    this.glRenderer = null;
    this.attachedCanvas = null;
  }

  /**
   * 1. 処理名: WebGLRenderer 確保ヘルパー
   * 2. 処理概要: 対象キャンバスに紐づく WebGLRenderer を取得または初期化する
   * 3. 実装理由: キャンバス要素の差し替え時に安全にコンテキストを再生成するため
   *
   * @param canvas HTMLCanvasElement
   * @returns WebGLRenderer（非対応環境では null）
   */
  private ensureWebGLRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer | null {
    if (this.glRenderer && this.attachedCanvas === canvas) {
      return this.glRenderer;
    }
    this.glRenderer?.dispose();
    this.glRenderer = null;
    this.attachedCanvas = canvas;
    try {
      this.glRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
      return this.glRenderer;
    } catch {
      return null;
    }
  }

  /**
   * 1. 処理名: 単一コントロール構築
   * 2. 処理概要: 部品種別に応じた Three.js 構築関数を呼び出し、設計注釈があれば追加する
   * 3. 実装理由: buildScene の見通しを保ち認知的複雑度を10以下に抑えるため
   *
   * @param scene 追加先シーン
   * @param ctrl 解決済みコントロール
   * @param visual 入力視覚状態
   * @param showAnnotations 設計注釈表示フラグ
   * @param viewportWidth キャンバス論理幅（注釈タグの左右クランプ用）
   * @param playerInfo プレイヤー武器・残弾情報
   * @param runtime ランタイムインスタンス
   * @returns なし
   */
  private buildSingleControl(
    scene: THREE.Scene,
    ctrl: ResolvedControl,
    visual: InputVisualState,
    showAnnotations: boolean,
    viewportWidth: number,
    playerInfo: InventoryPlayerInfo,
    runtime: VPadRuntime,
  ): void {
    this.dispatchControlBuilder(scene, ctrl, visual, showAnnotations, playerInfo, runtime);
    if (showAnnotations && ctrl.appearance.annotation) {
      const { x, y, r, h } = ctrl.transform;
      // スライダーはリファレンス drawWireframeSlider 準拠で上端から 11px 上、その他は従来どおり 14px 上
      const extent = ctrl.type === 'ui_slider' ? (h ?? 34) / 2 + 11 : (r ?? (h ?? 32) / 2) + 14;
      buildAnnotationTag(scene, ctrl.appearance.annotation, x, y - extent, viewportWidth, this.textCache);
    }
  }

  /**
   * 1. 処理名: コントロール種別別構築ディスパッチ
   * 2. 処理概要: 部品種別ごとの構築関数を呼び分ける
   * 3. 実装理由: buildSingleControl の認知的複雑度を10以下に抑えるため
   *
   * @param scene 追加先シーン
   * @param ctrl 解決済みコントロール
   * @param visual 入力視覚状態
   * @param showAnnotations 設計注釈表示フラグ
   * @param playerInfo プレイヤー武器・残弾情報
   * @param runtime ランタイムインスタンス
   * @returns なし
   */
  private dispatchControlBuilder(
    scene: THREE.Scene,
    ctrl: ResolvedControl,
    visual: InputVisualState,
    showAnnotations: boolean,
    playerInfo: InventoryPlayerInfo,
    runtime: VPadRuntime,
  ): void {
    if (ctrl.type === 'ui_hud') {
      buildHudWidgetControl(scene, ctrl, runtime, this.textCache);
      return;
    }
    if (ctrl.type === 'ui_move_stick') {
      buildStickControl(scene, ctrl, visual.activeMoveStick, showAnnotations, this.textCache);
      return;
    }
    if (ctrl.type === 'ui_aim_stick') {
      buildStickControl(scene, ctrl, visual.activeAimSticks.get(ctrl.id), showAnnotations, this.textCache);
      return;
    }
    if (ctrl.type === 'ui_gesture_zone') {
      buildGestureZoneControl(scene, ctrl, visual.activeGesture, this.textCache);
      return;
    }
    if (ctrl.type === 'ui_slider') {
      const val = visual.sliderValues.get(ctrl.id) ?? 0;
      const rawRatio = visual.sliderRawRatios.get(ctrl.id) ?? val * (ctrl.behavior?.fullRatio ?? 0.75);
      buildSliderControl(scene, ctrl, val, rawRatio, visual.activeSliders.has(ctrl.id), this.textCache);
      return;
    }
    if (ctrl.type === 'ui_shift_slider') {
      buildShiftSliderControl(scene, ctrl, visual.shiftSliders.get(ctrl.id), this.textCache);
      return;
    }
    if (ctrl.type === 'ui_inventory_slots') {
      const scrollX = visual.inventoryScrollX.get(ctrl.id) ?? 0;
      buildInventorySlotsControl(scene, ctrl, scrollX, playerInfo, this.textCache);
      return;
    }
    if (ctrl.type === 'ui_cancel_zone') {
      if (visual.anyAimDragging || showAnnotations) {
        buildButtonControl(scene, ctrl, visual.cancelHovered, this.textCache);
      }
      return;
    }
    buildButtonControl(scene, ctrl, visual.pressedButtons.has(ctrl.id), this.textCache);
  }
}
