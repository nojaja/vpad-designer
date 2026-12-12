import type { ActiveStickVisual, InputVisualState } from './InputRouter.ts';
import type { ResolvedControl, RuntimeActorEntity, VPadRuntime } from './VPadRuntime.ts';

/**
 * 1. 処理名: 描画オプション型
 * 2. 処理概要: グリッド・サムゾーン・設計注釈・HUDクリアランスの表示トグルを定義する
 * 3. 実装理由: ツールバーや実機クライアントの表示切替を同一レンダラーで制御するため
 */
export interface RenderOptions {
  showGrid: boolean;
  showThumbZone: boolean;
  showAnnotations: boolean;
  showHud: boolean;
}

const COLORS = {
  bg: '#ffffff',
  grid: 'rgba(148, 163, 184, 0.22)',
  centerGuide: 'rgba(148, 163, 184, 0.42)',
  ink: '#0f172a',
  inkSub: '#334155',
  primary: '#2563eb',
  context: '#d97706',
  danger: '#dc2626',
  success: '#16a34a',
  annotationBg: 'rgba(15, 23, 42, 0.86)',
  guideBlue: 'rgba(37, 99, 235, 0.25)',
};

/**
 * 1. 処理名: 角丸矩形パス描画ヘルパー
 * 2. 処理概要: Canvas 2D コンテキストに角丸矩形のパスを追加する
 * 3. 実装理由: ブラウザ互換性とピル型ボタン・注釈チップの共通描画のため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param x 左端X座標
 * @param y 上端Y座標
 * @param w 幅
 * @param h 高さ
 * @param r 角丸半径
 * @returns なし
 */
function pathRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arc(x + w - rad, y + rad, rad, -Math.PI / 2, 0);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arc(x + w - rad, y + h - rad, rad, 0, Math.PI / 2);
  ctx.lineTo(x + rad, y + h);
  ctx.arc(x + rad, y + h - rad, rad, Math.PI / 2, Math.PI);
  ctx.lineTo(x, y + rad);
  ctx.arc(x + rad, y + rad, rad, Math.PI, Math.PI * 1.5);
  ctx.closePath();
}

/**
 * 1. 処理名: 方眼グリッド描画
 * 2. 処理概要: 24px方眼グリッドおよび画面中央の補助線を描画する
 * 3. 実装理由: 設計図スタイルの統一ビジュアル言語を再現するため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param w キャンバス幅
 * @param h キャンバス高さ
 * @returns なし
 */
function drawBlueprintGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.save();
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 24; x < w; x += 24) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = 24; y < h; y += 24) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  ctx.strokeStyle = COLORS.centerGuide;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(w / 2, 0);
  ctx.lineTo(w / 2, h);
  ctx.moveTo(0, h / 2);
  ctx.lineTo(w, h / 2);
  ctx.stroke();
  ctx.restore();
}

/**
 * 1. 処理名: サムゾーンオーバーレイ描画
 * 2. 処理概要: 縦持ち/横持ちに応じた親指快適到達領域（緑）とストレッチ領域（黄）を描画する
 * 3. 実装理由: UI部品配置の操作性検証ガイドを提供するため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param w キャンバス幅
 * @param h キャンバス高さ
 * @param isPortrait 縦持ちかどうか
 * @returns なし
 */
function drawThumbZoneOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, isPortrait: boolean): void {
  const origins = isPortrait
    ? [{ x: w * 0.5, y: h - 20, r: 220 }]
    : [
        { x: 40, y: h - 20, r: 210 },
        { x: w - 40, y: h - 20, r: 210 },
      ];
  ctx.save();
  for (const o of origins) {
    ctx.fillStyle = 'rgba(234, 179, 8, 0.08)';
    ctx.strokeStyle = 'rgba(202, 138, 4, 0.28)';
    ctx.beginPath();
    ctx.arc(o.x, o.y, o.r * 1.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(22, 163, 74, 0.09)';
    ctx.strokeStyle = 'rgba(22, 163, 74, 0.32)';
    ctx.beginPath();
    ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 1. 処理名: HUDクリアランスおよびセーフエリア描画
 * 2. 処理概要: 上部HUD領域と端末セーフエリア枠を破線ガイドとして描画する
 * 3. 実装理由: コントローラ部品がHUDと干渉しないか視覚確認できるようにするため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param runtime ランタイムインスタンス
 * @returns なし
 */
function drawHudAndSafeArea(ctx: CanvasRenderingContext2D, runtime: VPadRuntime): void {
  const { width: w, height: h, safeArea, hudClearanceZones } = runtime.project.canvas;
  ctx.save();
  ctx.strokeStyle = COLORS.guideBlue;
  ctx.setLineDash([5, 5]);
  ctx.strokeRect(safeArea.left, safeArea.top, w - safeArea.left - safeArea.right, h - safeArea.top - safeArea.bottom);

  for (const zone of hudClearanceZones) {
    ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
    ctx.fillRect(zone.x, zone.y, zone.w, zone.h);
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
    ctx.strokeRect(zone.x, zone.y, zone.w, zone.h);
  }

  ctx.fillStyle = COLORS.ink;
  ctx.font = 'bold 11px ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `HP ${runtime.player.hp}/${runtime.player.maxHp}  AMMO ${runtime.player.ammo}/${runtime.player.maxAmmo}`,
    18,
    22,
  );
  ctx.restore();
}

/**
 * 1. 処理名: 設計注釈チップ描画
 * 2. 処理概要: 部品の上部に濃紺角丸の設計注釈タグを描画する
 * 3. 実装理由: ワイヤーフレーム図鑑の解説ラベルを再現するため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param x 中心X座標
 * @param y 基準Y座標
 * @param text 注釈文字列
 * @returns なし
 */
function drawAnnotationTag(ctx: CanvasRenderingContext2D, x: number, y: number, text: string): void {
  ctx.save();
  ctx.font = '600 9px ui-monospace, monospace';
  const tw = ctx.measureText(text).width + 12;
  pathRoundRect(ctx, x - tw / 2, y - 10, tw, 17, 5);
  ctx.fillStyle = COLORS.annotationBg;
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y - 1.5);
  ctx.restore();
}

/**
 * 1. 処理名: 敵アクター描画ヘルパー
 * 2. 処理概要: 敵円本体と頭上HPバーを描画する
 * 3. 実装理由: drawActorEntity の認知的複雑度を10以下に抑えるため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param actor 敵アクター
 * @returns なし
 */
function drawEnemyActor(ctx: CanvasRenderingContext2D, actor: RuntimeActorEntity): void {
  ctx.fillStyle = 'rgba(220, 38, 38, 0.14)';
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = COLORS.danger;
  ctx.fillRect(-14, -22, (28 * actor.hp) / Math.max(1, actor.maxHp), 3);
}

/**
 * 1. 処理名: 宝箱・車両アクター描画ヘルパー
 * 2. 処理概要: 宝箱および車両のワイヤーフレーム図形を描画する
 * 3. 実装理由: drawActorEntity の認知的複雑度を10以下に抑えるため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param actor 対象アクター
 * @returns なし
 */
function drawChestOrVehicle(ctx: CanvasRenderingContext2D, actor: RuntimeActorEntity): void {
  if (actor.type === 'actor_chest') {
    ctx.fillStyle = actor.opened ? 'rgba(148, 163, 184, 0.2)' : 'rgba(217, 119, 6, 0.22)';
    ctx.strokeStyle = actor.opened ? '#94a3b8' : COLORS.context;
    ctx.fillRect(-13, -10, 26, 20);
    ctx.strokeRect(-13, -10, 26, 20);
    return;
  }
  ctx.rotate(actor.angle);
  ctx.fillStyle = actor.occupied ? 'rgba(37, 99, 235, 0.16)' : 'rgba(15, 23, 42, 0.08)';
  ctx.fillRect(-20, -11, 40, 22);
  ctx.strokeRect(-20, -11, 40, 22);
}

/**
 * 1. 処理名: ダミーアクター描画
 * 2. 処理概要: 敵・宝箱・資源・車両・建築物をそれぞれのワイヤーフレーム形状で描画する
 * 3. 実装理由: フィールド上のインタラクション対象を直感的に視認できるようにするため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param actor 実行時アクターエンティティ
 * @returns なし
 */
function drawActorEntity(ctx: CanvasRenderingContext2D, actor: RuntimeActorEntity): void {
  if ((actor.type === 'actor_enemy' || actor.type === 'actor_resource') && actor.hp <= 0) return;
  ctx.save();
  ctx.translate(actor.x, actor.y);
  ctx.strokeStyle = COLORS.inkSub;
  ctx.lineWidth = 1.6;

  if (actor.type === 'actor_enemy') {
    drawEnemyActor(ctx, actor);
  } else if (actor.type === 'actor_chest' || actor.type === 'actor_vehicle') {
    drawChestOrVehicle(ctx, actor);
  } else {
    ctx.fillStyle = 'rgba(22, 163, 74, 0.16)';
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 1. 処理名: スクワッド追従ミニユニット描画
 * 2. 処理概要: player.squadCount に応じて自機周囲に追従するミニユニットを描画する
 * 3. 実装理由: パターン#09のスクワッド編成の見た目をワイヤーフレームで再現するため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param px プレイヤーX座標
 * @param py プレイヤーY座標
 * @param squadCount 追従ユニット数
 * @returns なし
 */
function drawSquadUnits(ctx: CanvasRenderingContext2D, px: number, py: number, squadCount: number): void {
  if (squadCount <= 0) return;
  ctx.save();
  ctx.fillStyle = 'rgba(37, 99, 235, 0.45)';
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < squadCount; i += 1) {
    const a = (Math.PI * 2 * i) / squadCount + 0.6;
    const ux = px + Math.cos(a) * 24;
    const uy = py + Math.sin(a) * 24;
    ctx.beginPath();
    ctx.arc(ux, uy, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 1. 処理名: プレイヤー＆弾丸描画
 * 2. 処理概要: 自機・スクワッド追従機・視界コーン・発射済み弾丸を描画する
 * 3. 実装理由: コントローラー操作の結果を60fpsでフィードバックするため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param runtime ランタイムインスタンス
 * @returns なし
 */
function drawPlayerAndProjectiles(ctx: CanvasRenderingContext2D, runtime: VPadRuntime): void {
  const p = runtime.player;
  ctx.save();
  if (p.autoAttackMode === 'in_vision_cone') {
    const range = p.visionScanTimer > 0 ? 280 : 190;
    ctx.fillStyle = 'rgba(2, 132, 199, 0.12)';
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.arc(p.x, p.y, range, p.angle - 0.48, p.angle + 0.48);
    ctx.closePath();
    ctx.fill();
  }

  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);
  ctx.fillStyle = p.stealth ? 'rgba(37, 99, 235, 0.25)' : 'rgba(37, 99, 235, 0.85)';
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(4, 0);
  ctx.lineTo(18, 0);
  ctx.stroke();
  ctx.restore();

  drawSquadUnits(ctx, p.x, p.y, p.squadCount);

  for (const proj of runtime.projectiles) {
    ctx.save();
    ctx.fillStyle = proj.color;
    ctx.globalAlpha = proj.kind === 'bullet' ? 0.9 : 0.32;
    ctx.beginPath();
    ctx.arc(proj.x, proj.y, proj.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * 1. 処理名: スティック部品描画
 * 2. 処理概要: 外周リング・十字破線・デッドゾーン円・ノブ・操作中ベクトル線を描画する
 * 3. 実装理由: 移動スティックとエイムスティックの共通ワイヤーフレーム表現を提供するため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param ctrl 解決済みコントロール
 * @param active 操作中ビジュアル状態
 * @param showAnnotations 設計注釈表示フラグ
 * @returns なし
 */
function drawStickControl(
  ctx: CanvasRenderingContext2D,
  ctrl: ResolvedControl,
  active: ActiveStickVisual | undefined,
  showAnnotations: boolean,
): void {
  const ox = active ? active.originX : ctrl.transform.x;
  const oy = active ? active.originY : ctrl.transform.y;
  const r = ctrl.transform.r ?? 52;
  const knobR = ctrl.transform.knobR ?? Math.round(r * 0.4);
  const accent = ctrl.appearance.color ?? COLORS.primary;

  ctx.save();
  if (showAnnotations && ctrl.behavior?.touchArea) {
    const a = ctrl.behavior.touchArea;
    ctx.strokeStyle = COLORS.guideBlue;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(a.x, a.y, a.w, a.h);
  }
  ctx.setLineDash([]);
  ctx.fillStyle = active ? 'rgba(37, 99, 235, 0.08)' : 'rgba(15, 23, 42, 0.04)';
  ctx.strokeStyle = active ? accent : COLORS.inkSub;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(ox, oy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const kx = ox + (active ? active.dx * r : 0);
  const ky = oy + (active ? active.dy * r : 0);
  ctx.fillStyle = active ? accent : COLORS.ink;
  ctx.beginPath();
  ctx.arc(kx, ky, knobR, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = COLORS.inkSub;
  ctx.font = 'bold 10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ctrl.appearance.label, ox, oy - r - 10);
  ctx.restore();
}

/**
 * 1. 処理名: ボタン形状パス描画ヘルパー
 * 2. 処理概要: 円形または矩形/ピル型のボタン外形を描画する
 * 3. 実装理由: drawButtonControl の認知的複雑度を10以下に抑えるため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param ctrl 解決済みコントロール
 * @returns なし
 */
function drawButtonShape(ctx: CanvasRenderingContext2D, ctrl: ResolvedControl): void {
  const { x, y, r = 34, w, h } = ctrl.transform;
  const shape = ctrl.appearance.shape;
  if (shape === 'rect' || shape === 'pill' || (w && h)) {
    const bw = w ?? r * 2;
    const bh = h ?? 32;
    pathRoundRect(ctx, x - bw / 2, y - bh / 2, bw, bh, shape === 'pill' ? bh / 2 : 8);
    ctx.fill();
    ctx.stroke();
    return;
  }
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

/**
 * 1. 処理名: ボタン部品描画
 * 2. 処理概要: 円形・矩形・ピル型ボタンとラベル・サブテキスト・強調リングを描画する
 * 3. 実装理由: プライマリ・コンテキスト変容・キャンセル領域等のボタン表現を統一するため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param ctrl 解決済みコントロール
 * @param pressed 押下中かどうか
 * @returns なし
 */
function drawButtonControl(ctx: CanvasRenderingContext2D, ctrl: ResolvedControl, pressed: boolean): void {
  const { x, y } = ctrl.transform;
  const app = ctrl.appearance;
  const accent = app.contextMode ? COLORS.context : (app.color ?? (app.primary ? COLORS.primary : COLORS.ink));
  const isFilled = Boolean(pressed || app.active);

  ctx.save();
  ctx.fillStyle = isFilled ? accent : 'rgba(255, 255, 255, 0.92)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = app.primary ? 2.4 : 1.8;
  drawButtonShape(ctx, ctrl);

  ctx.fillStyle = isFilled ? '#ffffff' : accent;
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(app.label, x, app.subLabel ? y - 6 : y);

  if (app.subLabel) {
    ctx.font = '600 9px ui-monospace, monospace';
    ctx.fillText(app.subLabel, x, y + 9);
  }
  ctx.restore();
}

/**
 * 1. 処理名: スライダー部品描画
 * 2. 処理概要: カプセル枠・fullRatio 区切り線・FULLゾーン塗りと現在値ノブを描画する
 * 3. 実装理由: パターン#12のアナログアクセルスライダーの視覚仕様を完全再現するため
 *
 * @param ctx Canvas 2D コンテキスト
 * @param ctrl 解決済みコントロール
 * @param value 現在値 (0..1)
 * @returns なし
 */
function drawSliderControl(ctx: CanvasRenderingContext2D, ctrl: ResolvedControl, value: number): void {
  const { x, y, w = 184, h = 34 } = ctrl.transform;
  const fullRatio = ctrl.behavior?.fullRatio ?? 0.75;
  const left = x - w / 2;
  const top = y - h / 2;
  const splitX = left + w * fullRatio;

  ctx.save();
  pathRoundRect(ctx, left, top, w, h, h / 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fill();
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = 'rgba(22, 163, 74, 0.16)';
  ctx.fillRect(splitX, top + 2, left + w - splitX - 8, h - 4);
  ctx.beginPath();
  ctx.moveTo(splitX, top);
  ctx.lineTo(splitX - 6, top + h);
  ctx.strokeStyle = COLORS.success;
  ctx.stroke();

  ctx.fillStyle = COLORS.success;
  ctx.font = 'bold 9px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FULL', splitX + (left + w - splitX) / 2, y);

  const knobX = left + 14 + (w - 28) * Math.min(1, value * fullRatio);
  ctx.fillStyle = value >= 0.98 ? COLORS.success : COLORS.primary;
  ctx.beginPath();
  ctx.arc(knobX, y, h * 0.38, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * 1. 処理名: ワイヤーフレーム共通描画エンジン
 * 2. 処理概要: ランタイム状態と入力視覚状態を Canvas 2D コンテキストへ描画する
 * 3. 実装理由: PC編集プレビュー・PC実行モード・スマホ実機クライアントの3画面で描画を100%共有するため
 */
export class WireframeRenderer {
  /**
   * 1. 処理名: フレーム一括描画
   * 2. 処理概要: 背景・ガイド・アクター・弾丸・解決済みコントロール群を順に描画する
   * 3. 実装理由: 60fps ループおよび編集キャンバスの単一描画エントリポイントを提供するため
   *
   * @param ctx Canvas 2D コンテキスト
   * @param runtime ランタイムインスタンス
   * @param visual 入力視覚状態
   * @param options 表示トグルオプション
   * @returns なし
   */
  public render(
    ctx: CanvasRenderingContext2D,
    runtime: VPadRuntime,
    visual: InputVisualState,
    options: RenderOptions,
  ): void {
    const { width: w, height: h, orientation } = runtime.project.canvas;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w, h);

    if (options.showGrid) drawBlueprintGrid(ctx, w, h);
    if (options.showThumbZone) drawThumbZoneOverlay(ctx, w, h, orientation === 'portrait');
    if (options.showHud) drawHudAndSafeArea(ctx, runtime);

    for (const actor of runtime.actors) {
      drawActorEntity(ctx, actor);
    }
    drawPlayerAndProjectiles(ctx, runtime);

    const resolved = runtime.resolveControls();
    for (const ctrl of resolved) {
      this.drawSingleControl(ctx, ctrl, visual, options.showAnnotations);
    }
  }

  /**
   * 1. 処理名: 単一コントロール描画
   * 2. 処理概要: 部品種別に応じた描画関数を呼び出し、設計注釈があれば重畳表示する
   * 3. 実装理由: render メソッドのループ内見通しを良くするため
   *
   * @param ctx Canvas 2D コンテキスト
   * @param ctrl 解決済みコントロール
   * @param visual 入力視覚状態
   * @param showAnnotations 設計注釈表示フラグ
   * @returns なし
   */
  private drawSingleControl(
    ctx: CanvasRenderingContext2D,
    ctrl: ResolvedControl,
    visual: InputVisualState,
    showAnnotations: boolean,
  ): void {
    if (ctrl.type === 'ui_move_stick') {
      drawStickControl(ctx, ctrl, visual.activeMoveStick, showAnnotations);
    } else if (ctrl.type === 'ui_aim_stick') {
      drawStickControl(ctx, ctrl, visual.activeAimSticks.get(ctrl.id), showAnnotations);
    } else if (ctrl.type === 'ui_slider') {
      drawSliderControl(ctx, ctrl, visual.sliderValues.get(ctrl.id) ?? 0);
    } else if (ctrl.type === 'ui_cancel_zone') {
      if (visual.anyAimDragging || showAnnotations) {
        drawButtonControl(ctx, ctrl, visual.cancelHovered);
      }
    } else if (ctrl.type === 'ui_button' || ctrl.type === 'ui_menu_button') {
      drawButtonControl(ctx, ctrl, visual.pressedButtons.has(ctrl.id));
    }

    if (showAnnotations && ctrl.appearance.annotation) {
      const offsetY = (ctrl.transform.r ?? (ctrl.transform.h ?? 32) / 2) + 14;
      drawAnnotationTag(ctx, ctrl.transform.x, ctrl.transform.y - offsetY, ctrl.appearance.annotation);
    }
  }
}
