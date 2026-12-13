# 機能仕様書：汎用スキーマ・ワイヤーフレームランタイム（`schema-and-runtime`）

## 1. 概要

PCエディタの実行モードおよびスマホ実機検証クライアントで共通動作する、データ駆動型ランタイム（`VPadRuntime`）とワイヤーフレーム描画エンジン（`WireframeRenderer`）、およびプロジェクトファイル（`.vpad.json`）のデータスキーマを定義する。

## 2. `.vpad.json` ルートスキーマ構造

```ts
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
    width: number;  // 例: portrait=390, landscape=760
    height: number; // 例: portrait=680, landscape=440
    safeArea: { top: number; right: number; bottom: number; left: number };
    hudClearanceZones: Array<{ x: number; y: number; w: number; h: number }>;
  };
  initialState: Record<string, boolean | number | string>;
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
  | 'ui_gesture_zone'
  | 'ui_cancel_zone'
  | 'ui_menu_button';

export interface ControlNode {
  id: string;
  type: ControlType;
  name: string;
  targetActorId?: string;
  zIndex?: number;
  visible?: boolean;
  locked?: boolean;
  visibleWhen?: string; // 省略時は常時表示
  transform: {
    x: number;
    y: number;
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
    outerFireThreshold?: number; // >0 で外周連射（#05, #12）
    tapAutoAim?: boolean;        // タップ＝オートエイム（#03）
    releaseFire?: boolean;       // ドラッグリリース発射（#03, #04, #09）
    aoePreview?: boolean;        // 着弾円ガイド表示（#04, #09）
    visionConeOnly?: boolean;    // 視界コーン回転専用（#06）
    cancelMode?: 'none' | 'center' | 'zone';
    // Button
    holdable?: boolean;
    // Slider
    axis?: 'x' | 'y';
    fullRatio?: number;          // 例: 0.75（右端1/4で100%）
    showPedalGlyph?: boolean;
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
  };
  actions: Partial<Record<
    'onPress' | 'onHold' | 'onRelease' | 'onTap' | 'onMove' | 'onAimRelease' | 'onOuterHold' | 'onFlick' | 'onLongHoldRelease' | 'onValueChange',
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
| **戦術・補助** | `reload`, `heal`, `toggle_stealth`, `scan_vision`, `turbo_dual`, `cycle_weapon`, `horn`, `swap_character` | リロード、HP回復、ステルス切替、視界拡大スキャン、ターボ（移動加速／停止連射二役）、武器切替、クラクション、キャラ交代 |
| **探索・建築** | `interact_or_attack`, `interact_nearest`, `gather_or_attack`, `toggle_auto`, `toggle_build_mode`, `select_building`, `place_building` | 宝箱開封／攻撃兼用、最寄り対象インタラクト、資源採取、AUTOトグル、建築モード切替、壁/砲台設置 |
| **システム・状態** | `toggle_pause`, `open_options_menu`, `toggle_state`, `set_state`, `cycle_state` | 一時停止、オプションメニュー展開、任意の状態フラグ（`showAimStick`, `floatingStick`, `leftHanded`, `layoutVariant`等）の切替 |

## 6. 条件式・状態オーバーライド評価仕様（`ExpressionEval`）

セキュリティ確保のため `eval()` は禁止し、以下の安全構文のみを評価する。

* **参照可能変数:** `state.<key>`, `player.hp`, `player.ultCharge`, `player.ammo`, `player.inVehicle`, `player.stealth`, `player.autoMode`, `player.buildMode`
* **ビルトイン関数:** `near(actorType, distancePx)`（対象アクターが指定距離以内に未取得/存在するか判定）
* **演算子:** `!`, `&&`, `||`, `==`, `!=`, `>=`, `<=`, `>`, `<`
* **評価順序:** 毎フレーム（または状態変更時）に `visibleWhen` を評価して表示有無を決定し、表示対象に対して `stateOverrides` を上から順に適用して実効レイアウト（`ResolvedControl`）を生成する。その後 `state.leftHanded === true` かつ `mirrorOnLeftHanded === true` の部品へミラー座標変換を適用する。

## 7. ワイヤーフレーム描画仕様（`WireframeRenderer`）

既存の「仮想コントローラーUI図鑑」と完全に同一のビジュアル言語を踏襲する。

* **色設計:** 設計図ホワイト背景（`#ffffff`）＋24px方眼グリッド（`rgba(148,163,184,0.22)`）＋高コントラスト線画（`#0f172a` / `#334155`）＋意味別アクセントカラー（プライマリ青 `#2563eb`、コンテキスト変容琥珀 `#d97706`、パッド配色 緑 `#16a34a` / 赤 `#dc2626` / 紫 `#7c3aed` / 黄 `#ca8a04`）。
* **部品固有表現:**
  * サムゾーン：縦持ち時は右下起点（`W * 0.86, H * 0.94`）で快適 `r=210`・ストレッチ `r=320`、横持ち時は左右下隅（`36, H - 24` と `W - 36, H - 24`）で快適 `r=195`・ストレッチ `r=265` の破線円弧を描画する
  * スティック：外周リング＋十字破線ガイド＋デッドゾーン円＋操作時ベクトル線＋ノブ内ラベル＋設計注釈ON時の `FLOATING TOUCH AREA` / `FIXED STICK AREA` ラベル付き破線枠
  * プライマリボタン：内周破線リング強調
  * アナログスライダー：カプセル枠＋左側ペダル記号＋`fullRatio` 位置の斜め区切り線＋`FULL` ゾーン薄緑塗り＋現在スロットル進捗バー＋`GAS SLIDER →` / `GAS XX% [FULL]` ラベル＋操作中タッチノブ
  * 全面ジェスチャー領域：破線矩形枠＋`FULL-SCREEN GESTURE ZONE`・操作ヒントテキスト＋操作中ガイド（開始点円・チャージ中琥珀色・方向線）
  * オプションメニュー：`ui_menu_button` 展開時（`state.menuOpen == true`）にメニューパネル枠と各 `menuItems` ボタンをキャンバス上へ描画・操作可能にする
  * 設計注釈：濃紺角丸チップ（`rgba(15,23,42,0.86)`）＋白等幅フォント（`JetBrains Mono`）

## 8. 受入条件（Acceptance Criteria）

- [ ] すべての操作・描画・物理が `.vpad.json` のデータ定義のみから駆動され、パターンIDによるハードコード分岐が存在しないこと。
- [ ] `Pointer Events API` により、スマホ実機およびタッチ対応PCで複数指の同時入力（左スティック＋右ボタン／スライダー／エイムスティック）が干渉なく動作すること。
- [ ] `visibleWhen` と `stateOverrides` により、接近変容・条件出現・建築レイヤー・乗車切替・左利き反転・端末配列切替が正しく評価・描画されること。
- [ ] 既存の仮想コントローラーUI図鑑と視覚的・操作的に同等の60fps描画を維持すること。