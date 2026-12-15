# 機能仕様書：汎用スキーマ・ワイヤーフレームランタイム（`schema-and-runtime`）

## 1. 概要

PCエディタの実行モードおよびスマホ実機検証クライアントで共通動作する、データ駆動型ランタイム（`VPadRuntime`）とワイヤーフレーム描画エンジン（`WireframeRenderer`）、およびプロジェクトファイル（`.vpad.json`）のデータスキーマを定義する。

## 2. `.vpad.json` ルートスキーマ構造

```ts
export interface UILayer {
  id: string;
  name: string;
  visibleInStates?: string[];
  editorVisible?: boolean;
}

export interface VPadStateMachine {
  initialStateId: string;
  states: Array<{ id: string; name: string; description?: string }>;
}

export interface VPadProject {
  schemaVersion: '1.0.0';
  meta: {
    id: string;
    name: string;
    description?: string;
    author?: string;
    tags?: string[];
  };
  canvas: {
    orientation: 'portrait' | 'landscape';
    allowOrientationSwitch?: boolean; // 既定 true。false の場合はクライアント側でも向きを固定表示
    width: number;  // 設計確認用サイズ 例: portrait=390, landscape=760
    height: number; // 設計確認用サイズ 例: portrait=680, landscape=440
    safeArea: { top: number; right: number; bottom: number; left: number };
    hudClearanceZones: Array<{ x: number; y: number; w: number; h: number }>;
  };
  stateMachine?: VPadStateMachine;
  initialState: Record<string, boolean | number | string>;
  stateMeta?: Record<string, { owner?: 'vpad' | 'game' | 'external'; description?: string }>;
  layers?: UILayer[];
  actors: ActorNode[];
  controls: ControlNode[];
}
```

## 3. ダミーアクター定義（`ActorNode`）

```ts
export type ActorType =
  | 'actor_player'
  | 'actor_enemy'
  | 'actor_chest'
  | 'actor_resource'
  | 'actor_vehicle'
  | 'actor_building';

export interface ActorNode {
  id: string;
  type: ActorType;
  name: string;
  x: number;
  y: number;
  angle?: number;
  visible?: boolean;
  locked?: boolean;
  props: {
    // Player
    speed?: number;
    maxHp?: number;
    maxAmmo?: number;
    initialUlt?: number;
    autoAttackMode?: 'none' | 'on_stop' | 'in_vision_cone';
    autoAttackRange?: number;
    autoAttackCooldown?: number;
    squadCount?: number;
    weapons?: string[];
    // Enemy
    patrolSpeed?: number;
    respawn?: boolean;
    // Resource / Building
    resourceKind?: 'tree' | 'rock';
    buildingKind?: 'wall' | 'turret';
    // Vehicle
    maxSpeed?: number;
    steerRate?: number;
  };
}
```

## 4. コントローラUI部品定義（`ControlNode`）

```ts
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

export interface ControlNode {
  id: string;
  type: ControlType;
  name: string;
  layer?: ControlLayer; // 配置起点アンカー（省略時は 'left'）。配置起点（左下/右下/中央下/左上/右上/中央上）を決定
  layerId?: string;     // 所属する UILayer の ID
  targetActorId?: string;
  zIndex?: number;
  visible?: boolean;
  locked?: boolean;
  ignoreHudClearance?: boolean; // true の場合、HUD非干渉領域との重なりLintチェック対象外
  visibleWhen?: string; // 省略時は常時表示
  transform: {
    x: number; // 所属レイヤー起点からのオフセットX（left/top-left: 0, center/top-center: W/2, right/top-right: W）
    y: number; // 所属レイヤー起点からのオフセットY（left/center/right: H, top-left/top-center/top-right: 0）
    r?: number;         // 円形部品・スティック外周半径
    knobR?: number;     // スティックノブ半径
    w?: number;         // 矩形・ピル・スライダー・ジェスチャー領域幅
    h?: number;         // 矩形・ピル・スライダー・ジェスチャー領域高さ
    mirrorOnLeftHanded?: boolean;
  };
  appearance: {
    shape?: 'circle' | 'rect' | 'pill';
    label: string;
    subLabel?: string;
    color?: string;
    primary?: boolean;
    annotation?: string;
  };
  behavior?: {
    // Stick
    floating?: boolean;
    touchArea?: { x: number; y: number; w: number; h: number };
    deadzone?: number;
    moveMode?: 'follow_direction' | 'move_only' | 'direction_only'; // 移動スティック方式（方向追随 / 移動のみ / 方向のみ）
    outerFireThreshold?: number; // >0 で外周連射（#05, #12）
    tapAutoAim?: boolean;        // タップ＝オートエイム（#03）
    releaseFire?: boolean;       // ドラッグリリース発射（#03, #04, #09）
    aoePreview?: boolean;        // 着弾円ガイド表示（#04, #09）
    visionConeOnly?: boolean;    // 視界コーン回転専用（#06）
    cancelMode?: 'none' | 'center' | 'zone';
    // Button
    holdable?: boolean;
    hitSlop?: number;            // タッチ開始ヒット領域の拡張量（論理px。既定: ui_button=6, ui_cancel_zone=12, 他=0）
    // Slider
    axis?: 'x' | 'y';
    fullRatio?: number;          // 例: 0.75（右端1/4で100%）
    showPedalGlyph?: boolean;
    // Shift Slider（上スライド切替スライダー）
    switchRatio?: number;        // 上スライド量（h/2 を 1.0 とする）がこの値以上で onSlideHold へ切替（0 < x <= 1、既定 0.5）
    // Gesture Zone
    tapMaxMs?: number;
    flickMinDist?: number;
    flickMaxMs?: number;
    holdChargeMs?: number;
    // Menu Button
    menuItems?: Array<{
      id: string;
      label: string;
      action: ActionBinding;
    }>;
    // Inventory Slots
    visibleSlots?: number;
    maxSlots?: number;
    slotLayout?: 'horizontal' | 'diagonal' | 'fan';
    slotAngle?: number;
    mirrorSlotOrder?: boolean;   // 左利き反転時に内部スロット並び順・横スワイプ方向も反転するか（既定 false）
    fanRadius?: number;
    fanStartAngle?: number;
    fanSweepAngle?: number;
    // HUD
    hudKind?: 'status_bar' | 'minimap' | 'ammo_counter' | 'timer' | 'custom';
  };
  actions: Partial<Record<
    'onPress' | 'onHold' | 'onRelease' | 'onTap' | 'onMove' | 'onAimRelease' | 'onOuterHold' | 'onFlick' | 'onLongHoldRelease' | 'onValueChange' | 'onSlideHold',
    ActionBinding
  >>;
  stateOverrides?: Array<{
    when: string; // 条件式
    patch: Record<string, unknown>; // ドットパスでの上書き（例: "appearance.label": "調べる"）
  }>;
}

export interface ActionBinding {
  type: ActionType;
  params?: Record<string, unknown>;
}
```

## 5. 組み込みアクション一覧（`ActionType`）

| カテゴリ | ActionType | 動作概要 |
| :--- | :--- | :--- |
| **移動・車両** | `move`, `move_or_steer`, `steer_button`, `gas_button`, `reverse_button`, `analog_throttle`, `brake`, `handbrake`, `dash_roll`, `jump`, `toggle_vehicle` | 徒歩移動、車両操舵（スティック／左右ボタン）、デジタル／アナログ加減速、ブレーキ（長押しで減速→停止後バック）、ハンドブレーキ、回避、ジャンプ、乗降切替 |
| **攻撃・照準** | `fire_auto`, `fire_manual`, `fire_spread`, `fire_aoe`, `melee_combo`, `charge_shot`, `ult_burst`, `rotate_vision` | オート照準弾、手動方向弾、拡散弾、着弾範囲攻撃、近接コンボ、長押しチャージ、全方位必殺、視界コーン回転 |
| **戦術・補助** | `reload`, `heal`, `toggle_stealth`, `scan_vision`, `turbo_dual`, `cycle_weapon`, `select_inventory_slot`, `horn`, `swap_character` | リロード、HP回復、ステルス切替、視界拡大スキャン、ターボ（移動加速／停止連射二役）、武器切替、スロット選択、クラクション、キャラ交代 |
| **探索・建築** | `interact_or_attack`, `interact_nearest`, `gather_or_attack`, `toggle_auto`, `toggle_build_mode`, `select_building`, `place_building` | 宝箱開封／攻撃兼用、最寄り対象インタラクト、資源採取、AUTOトグル、建築モード切替、壁/砲台設置 |
| **システム・状態** | `toggle_pause`, `open_options_menu`, `toggle_state`, `set_state`, `cycle_state` | 一時停止、オプションメニュー展開、任意の状態フラグ（`showAimStick`, `floatingStick`, `leftHanded`, `layoutVariant`等）の切替 |

## 6. 条件式・状態オーバーライド評価仕様（`ExpressionEval`）

セキュリティ確保のため `eval()` は禁止し、以下の安全構文のみを評価する。

* **参照可能変数:** `state.<key>`, `player.hp`, `player.ultCharge`, `player.ammo`, `player.inVehicle`, `player.stealth`, `player.autoMode`, `player.buildMode`
* **ビルトイン関数:** `near(actorType, distancePx)`（対象アクターが指定距離以内に未取得/存在するか判定）
* **演算子:** `!`, `&&`, `||`, `==`, `!=`, `>=`, `<=`, `>`, `<`
* **評価順序:** 毎フレーム（または状態変更時）に `visibleWhen` を評価して表示有無を決定し、表示対象に対して `stateOverrides` を上から順に適用する。次に所属レイヤー（`left`: `(0, H)` / `center`: `(W / 2, H)` / `right`: `(W, H)` / `top-left`: `(0, 0)` / `top-center`: `(W / 2, 0)` / `top-right`: `(W, 0)`）の起点から絶対座標（`absX = anchorX + x`, `absY = anchorY + y`）へ解決し、実効レイアウト（`ResolvedControl`）を生成する。その後 `state.leftHanded === true` かつ `mirrorOnLeftHanded === true` の部品へミラー座標変換を適用する。
* **移動向きと照準向きの分離・移動スティック方式（`moveMode`）:**
  * プレイヤーは移動入力で更新される `angle` と、`rotate_vision` / エイムスティックで更新される `aimAngle` を独立して保持する。
  * `ui_move_stick` の `behavior.moveMode` に応じて以下の通り動作する：
    * `'follow_direction'`（方向追随）: 移動入力に応じて移動し、移動方向にキャラクターの向き（`angle` および `aimAngle`）が合わせて変わる。
    * `'move_only'`（移動のみ）: 移動入力に応じて移動するが、キャラクターの向きは変更せず、`ui_aim_stick` 等の操作で更新される `aimAngle` を描画・射撃の向きとして使用する。
    * `'direction_only'`（方向のみ）: キャラクターの向き（`angle` および `aimAngle`）のみを変更し、移動スティック自体では移動しない。徒歩時の移動は `ui_slider`（`analog_throttle`）や `gas_button` 等のスロットル入力により現在向いている方向へ前進制御する。
  * `moveMode` 未指定時は、視界コーン（`in_vision_cone`）や外周連射型・照準回転型スティックが有効な場合のみ `aimAngle` を優先し、それ以外は方向追随として動作する（後方互換維持）。

## 7. ワイヤーフレーム描画仕様（`WireframeRenderer` / Three.js）

`Three.js`（`WebGLRenderer` + `OrthographicCamera(0, W, 0, H, -100, 100)`）を用い、既存の「仮想コントローラーUI図鑑」と完全に同一のビジュアル言語を踏襲する。

* **色設計:** 設計図ホワイト背景（`#ffffff`）＋24px方眼グリッド（`rgba(148,163,184,0.22)`）＋高コントラスト線画（`#0f172a` / `#334155`）＋意味別アクセントカラー（プライマリ青 `#2563eb`、コンテキスト変容琥珀 `#d97706`、パッド配色 緑 `#16a34a` / 赤 `#dc2626` / 紫 `#7c3aed` / 黄 `#ca8a04`）。
* **部品・ワールド固有表現:**
  * サムゾーン：縦持ち時は右下起点（`W * 0.86, H * 0.94`）で快適 `r=210`・ストレッチ `r=320`、横持ち時は左右下隅（`36, H - 24` と `W - 36, H - 24`）で快適 `r=195`・ストレッチ `r=265` の破線円弧を描画する
  * スティック：外周リング＋十字破線ガイド＋デッドゾーン円＋操作時ベクトル線＋ノブ内ラベル＋設計注釈ON時の `FLOATING TOUCH AREA` / `FIXED STICK AREA` ラベル付き破線枠
  * エイム／スキル照準ガイド：ドラッグ中（`mag > 0.16` かつ `!visionConeOnly`）に、自機から目標方向への破線射線ガイド（210px）または `aoePreview` 時の着弾円（半径54px）を描画し、キャンセル状態時は赤色（`#dc2626`）で強調する
  * エフェクト＆フローティングテキスト：ジャンプ・回避・クラクション・武器切替・リロード等の波紋エフェクトおよび上昇フェードするテキストを描画する
  * プライマリボタン：内周破線リング強調
  * アナログスライダー：カプセル枠＋左側ペダル記号（縦枠＋横スリット3本）＋`fullRatio` 位置の斜め区切り線＋カプセル形状に沿ってクリップされた `FULL` ゾーン薄緑塗り（`rgba(22,163,74,0.1)`）および現在スロットル進捗バー＋`GAS SLIDER →` / `GAS XX% [FULL]` ラベル＋操作中タッチノブ。カプセル端は真円弧（リファレンスの `arcTo` 相当）とし、線幅はリファレンスどおり外枠 1.6px（操作中 2.2px・緑）、斜め区切り線 1.4px、ペダル記号 1.3px とする（WebGL の 1px 固定線ではなく塗りメッシュの太線で描画）。設計注釈タグはカプセル上端から 11px 上に、文字幅＋8px × 高さ 14px・角丸 3px で描画し、キャンバス左右端からはみ出さないようクランプする
  * 上スライド切替スライダー（`ui_shift_slider`）：角丸矩形枠（角丸 10px）の上段に `appearance.subLabel`（B）、下段に `appearance.label`（A）を表示し、ピル型の切替バーを下段（A）位置に描画する。操作中はバーが上スライド量に追従し、段階 A ではバーを緑（`#16a34a`）で塗り強調、段階 B ではバーと枠全体を琥珀色（`#d97706`）で塗り強調する
  * 車両操舵の継続入力：乗車中（`inVehicle == true`）に `ui_move_stick`（`move_or_steer`）を保持操作している間、およびキーボード左右入力中は、毎フレーム `steerInput` を維持・更新し、`ui_slider` 等での加速・走行と並行して方向転換できること
  * 全面ジェスチャー領域：破線矩形枠＋`FULL-SCREEN GESTURE ZONE`・操作ヒントテキスト＋操作中ガイド（開始点円・チャージ中琥珀色・方向線）
  * オプションメニュー：`ui_menu_button` 展開時（`state.menuOpen == true`）にワールド更新を停止し、メニューパネル枠と各 `menuItems` ボタンをキャンバス上へ描画・操作可能にする
  * 設計注釈：濃紺角丸チップ（`rgba(15,23,42,0.86)`）＋白等幅フォント（`JetBrains Mono`）

### 7.1 上スライド切替スライダー（`ui_shift_slider`）の入力仕様

1つの部品で「A をかけてから B へ移る」順序付きの2段操作を表現する（例：A＝ブレーキ `brake`、B＝後進 `reverse_button`。ブレーキで減速してからでないと後進に入れないUI）。

| 状態 | 表示 | 発火するアクション |
| :--- | :--- | :--- |
| 未操作 | バーは下段 A 位置・枠線のみ | なし |
| タッチ中（上スライド量 < `switchRatio`） | バーを緑で塗り強調 | `actions.onHold`（A）を毎フレーム |
| 上スライド中（上スライド量 >= `switchRatio`） | バーを上段 B 位置へ移動し琥珀色で強調 | `actions.onSlideHold`（B）を毎フレーム |

* 上スライド量 `progress = clamp((startY - currentY) / (h / 2), 0, 1)`。タッチ開始位置に関わらず必ず A から始まり、下へ戻して閾値を下回れば A へ復帰する。
* 押下直後に `onPress`（任意）と A の継続アクションを即時発火し、離上時は継続発火を停止して `onRelease`（任意）を1回発火する。継続発火のペイロードは `{ value: progress }`。
* `behavior.holdable` は不要（Linter の `holdable-action-mismatch` 対象外）。

## 8. 受入条件（Acceptance Criteria）

- [ ] すべての操作・描画・物理が `.vpad.json` のデータ定義のみから駆動され、パターンIDによるハードコード分岐が存在しないこと。
- [ ] `Pointer Events API` により、スマホ実機およびタッチ対応PCで複数指の同時入力（左スティック＋右ボタン／スライダー／エイムスティック）が干渉なく動作すること。
- [ ] `visibleWhen` と `stateOverrides` により、接近変容・条件出現・建築レイヤー・乗車切替・左利き反転・端末配列切替が正しく評価・描画されること。
- [ ] 既存の仮想コントローラーUI図鑑と視覚的・操作的に同等の60fps描画を維持すること。
- [ ] `ui_shift_slider` がタッチで `onHold`（A）、閾値以上の上スライドで `onSlideHold`（B）、下へ戻すと A、離上で停止となり、表示（バー位置・緑/琥珀強調）が段階と一致すること。