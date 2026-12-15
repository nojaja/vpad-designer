import type { ActionType, ControlType } from '../schema/types.ts';

/**
 * 1. 処理名: ウィジェット標準挙動仕様型
 * 2. 処理概要: コントロール種別ごとの表示名と標準挙動ルール配列を保持する
 * 3. 実装理由: 第4章へ使用中ウィジェット種別の標準挙動リファレンスをデータ駆動で出力するため
 */
export interface WidgetBehaviorSpec {
  title: string;
  rules: readonly string[];
}

/**
 * 1. 処理名: アクションI/O仕様型
 * 2. 処理概要: アクションコマンドの発火タイミング・ペイロード型/値域・備考を保持する
 * 3. 実装理由: 第5章でゲーム側実装者が迷わずI/Fを実装できるテーブルを生成するため
 */
export interface ActionIOSpec {
  timing: string;
  payload: string;
  notes: string;
}

const TIMING_PRESS_ONCE = '押下時1回 (`onPress`)';
const TIMING_HOLD_FRAME = '押下中毎フレーム (`onHold`)';
const TIMING_TAP_OR_PRESS = '押下時1回 (`onPress`) / 短タップ時1回 (`onTap`)';
const TIMING_STICK_FRAME = '操作中毎フレーム (`onMove`) + 離上時0復帰1回';
const TIMING_AIM_ACTION = 'ドラッグ離上時1回 (`onAimRelease`) / 短タップ時1回 (`onTap`)';
const TIMING_STATE_CHANGE = '押下／項目選択時1回';

const PAYLOAD_NONE = '`なし` (`{}`)';
const PAYLOAD_STICK_VEC =
  '`{ dx: number, dy: number, mag: number }` (`dx, dy ∈ [-1.0, 1.0]`, `mag ∈ [0.0, 1.0]`, Y軸下向き正。`(dx, dy)` は大きさ `mag` を含むベクトル: `dx = mag * cos(angle)`, `dy = mag * sin(angle)`, `sqrt(dx^2 + dy^2) = mag`)';
const PAYLOAD_AIM_OPT = '`{ dx?: number, dy?: number, mag?: number }` (未指定時は現在の照準/移動向きを使用)';
const PAYLOAD_STATE_KEY = '`params.key: string`';

/**
 * 1. 処理名: ウィジェット種別標準挙動辞書
 * 2. 処理概要: 全10種別のウィジェットに対するMW非依存の標準操作挙動・既定値・視覚規約を定義する
 * 3. 実装理由: 設計書に出力するウィジェット挙動仕様を1箇所で管理し、使用中種別のみ抽出可能にするため
 */
export const WIDGET_BEHAVIOR_SPECS: Record<ControlType, WidgetBehaviorSpec> = {
  ui_move_stick: {
    title: '移動スティック (`ui_move_stick`)',
    rules: [
      '`floating: true` 時: `behavior.touchArea` 内のタッチ開始座標をスティック中心（原点）として動的に配置し、**スティック中心点（原点）**を `touchArea` 内にクランプする（外周円 `r` 全体ではなく中心点基準）。ドラッグ距離が `r` を超えても原点はタッチ開始位置に固定し（指を追ってスライドするリーシュ追従は行わない）、離上時はニュートラル値（`dx=0, dy=0, mag=0`）を1回通知して初期配置位置へ復帰する。',
      '`floating: false` 時: `behavior.touchArea` は無視し、初期配置位置のスティック円内（中心距離 `<= r * scale`、ヒット拡張なし）のみタッチ開始を受け付け、初期配置位置を固定原点として中心からの相対ベクトルで入力を算出する。',
      '**ポインタキャプチャとクランプ:** タッチ開始後は指が `touchArea` やスティック円の外へ出ても離上までポインタを追従（キャプチャ）し、ノブ表示および出力は半径 `r * scale` 上限（`mag = 1.0`）へクランプする。',
      '`mag` 算出式と `deadzone`: ドラッグ距離 `dist` から正規化大きさ `mag = Math.min(1.0, dist / (r * scale))` を算出する。`deadzone` 既定値: `0.14`（`mag < deadzone` は無入力 `{ dx: 0, dy: 0, mag: 0 }` とする）。`mag >= deadzone` 時は連続リマップを行わず生の `[deadzone, 1.0]` をそのまま通知する（`0.0` 起点が必要な場合はゲーム側で `(mag - deadzone) / (1 - deadzone)` を適用する）。',
      '**出力ベクトル定義:** `(dx, dy)` は大きさ `mag` を含むベクトル（`dx = mag * cos(angle)`, `dy = mag * sin(angle)`, `sqrt(dx^2 + dy^2) = mag`）とする（単位方向ベクトルではない）。',
      '`moveMode`: `"follow_direction"`（移動と向きを同期・既定）、`"move_only"`（移動のみ行い向きを変更しない）、`"direction_only"`（移動せず向きのみ変更）。',
    ],
  },
  ui_aim_stick: {
    title: '照準スティック (`ui_aim_stick`)',
    rules: [
      'タッチ開始ヒット判定形状は中心距離 `<= r * scale`（拡張なし）とする。タッチ開始後は指がスティック円の外へ出ても離上までポインタを追従（キャプチャ）し、ノブ表示および出力は半径 `r * scale` 上限（`mag = 1.0`）へクランプする。ドラッグ距離 `dist` から正規化大きさ `mag = Math.min(1.0, dist / (r * scale))` を算出し、方向ベクトルで照準向き（`aimAngle`）を更新して `onMove` を発火する（`deadzone` 既定値 `0.14`、`mag >= deadzone` 時は連続リマップせず生の `[deadzone, 1.0]` を通知）。`(dx, dy)` は大きさ `mag` を含むベクトル（`dx = mag * cos(angle)`, `dy = mag * sin(angle)`, `sqrt(dx^2 + dy^2) = mag`）とする。',
      '**離上・デッドゾーン時の向き保持:** `mag == 0`（デッドゾーン内および離上時）は `aimAngle` を更新せず、直前の向きを保持する（`0 rad` へリセットしない）。',
      '`outerFireThreshold`（既定 `0.62`）以上倒している間（`mag >= outerFireThreshold`）は、`onOuterHold` を毎フレーム継続発火する。',
      '`tapAutoAim: true` 時: 短時間かつ微小移動（`< 240ms` かつ `mag < 0.24`）の離上で `onTap`（オートエイム）を発火する。',
      '`releaseFire: true` 時: 離上時に `mag >= 0.18` で `onAimRelease` を発火する（`cancelMode` 設定時はキャンセル条件を満たさない場合のみ発火）。',
    ],
  },
  ui_button: {
    title: 'ボタン (`ui_button`)',
    rules: [
      '`onPress` と `onHold` の併用規則: 押下直後に `onPress` を1回発火し、指を離すまで `onHold` を毎フレーム継続発火する。`onRelease` は離上時に毎回発火する。',
      '`behavior.holdable` 規約: `holdable` は長押し継続操作ボタンであることを示す視覚フィードバック／設計メタフラグであり、`onHold` の発火自体は `actions.onHold` バインディングの有無で決定する（`holdable: false`／未指定でも `actions.onHold` が定義されていれば発火する）。',
      '**押下中の領域外スライドとヒット判定形状:** 一度押下を開始したポインタは離上まで該当ボタンへロック（キャプチャ）し、領域外へスライドしても押下・ホールドを継続して離上時に `onRelease` を発火する（領域外離上キャンセルは行わない）。ヒット判定形状は `circle` が中心距離 `<= (r + hitSlop) * scale`（既定 `(r + 6) * scale`）、`rect` / `pill` が軸並行矩形 `(w + hitSlop * 2) * scale × (h + hitSlop * 2) * scale`（既定 `(w + 12) * scale × (h + 12) * scale`）とする（`hitSlop` 既定値は `6`）。',
      '`onTap` 併用時は指移動量がドラッグ閾値（`10px`）未満かつ `tapMaxMs`（既定 `260ms`）以内の離上で `onTap` を1回発火する。',
      '`appearance.primary: true` は主アクション強調表示、`appearance.contextMode: true` は接近等の文脈変容ハイライト表示を行う（具体的な透過率・アニメーション・演出表現は実装先ゲームのデザインシステムに委ねる）。',
      '`appearance.annotation` は設計意図メモであり、**実機プレイUI上には描画しない（非表示）**。',
    ],
  },
  ui_slider: {
    title: 'スライダー (`ui_slider`)',
    rules: [
      '`axis`（既定 `"x"`）方向のドラッグ位置から生比率 `rawRatio ∈ [0.0, 1.0]` を算出し、押下中毎フレーム `onValueChange` を通知する。',
      '`fullRatio`（例: `0.75`）指定時は、`rawRatio >= fullRatio` の領域（右端 `1 - fullRatio` 部分）をすべて `1.0`（FULL出力）へクランプし、`0 <= rawRatio < fullRatio` を `rawRatio / fullRatio` で `0.0..1.0` に正規化する。',
      '離上時は出力値を `0.0` へ復帰する。`showPedalGlyph: true` はペダル風グリフ装飾を描画する。',
    ],
  },
  ui_shift_slider: {
    title: '上スライド切替スライダー (`ui_shift_slider`)',
    rules: [
      'タッチ開始で段階 A となり、押下直後から離上まで `onHold`（A）を毎フレーム継続発火する（`onPress` 定義時は押下直後に1回発火）。',
      'タッチ開始点からの上方向移動量を部品高さの 1/2（`h / 2`）で正規化した上スライド量 `progress ∈ [0.0, 1.0]` を算出し、`progress >= switchRatio`（既定 `0.5`）の間は段階 B として `onHold` の代わりに `onSlideHold`（B）を毎フレーム継続発火する。下へ戻して閾値を下回ると A へ復帰する。各継続発火のペイロードは `{ value: progress }`。',
      'タッチ開始位置は問わず必ず A から始まる（B を直接押下して開始することはできない）。これにより「A（例: ブレーキ）で減速してから B（例: 後進）へ移る」順序を操作で強制する。',
      '離上時は継続発火を停止し、`onRelease` 定義時は1回発火する。ヒット判定は軸並行矩形 `w × h`（`hitSlop` 既定 `0`）。タッチ開始後は領域外へ出ても離上までポインタをキャプチャする。',
      '`appearance.label` は下段（A）、`appearance.subLabel` は上段（B）のラベルとして表示する。操作中は段階 A を緑、段階 B を琥珀色で強調し、バーを上スライド量に追従させる。',
    ],
  },
  ui_gesture_zone: {
    title: '全面ジェスチャー領域 (`ui_gesture_zone`)',
    rules: [
      '他部品のタッチ領域外で機能し、1指でドラッグ移動（`> 90ms`）・フリック（`<= flickMaxMs` 既定 `230ms` かつ `>= flickMinDist` 既定 `34px`）・短タップ（`<= tapMaxMs` 既定 `260ms` かつ `< 18px`）・長押しチャージ離上（`>= holdChargeMs` 既定 `380ms`）を排他判定する。',
    ],
  },
  ui_cancel_zone: {
    title: 'キャンセル領域 (`ui_cancel_zone`)',
    rules: [
      '`cancelMode: "zone"` の照準ドラッグ中にこの領域内（半径 `r + 12px` 以内）へ指を運んで離上した場合、発射アクションをキャンセルする。単体タップの対象にはしない。',
    ],
  },
  ui_menu_button: {
    title: 'オプションメニューボタン (`ui_menu_button`)',
    rules: [
      'タップ（`onPress` / `open_options_menu`）で `behavior.menuItems` をオーバーレイ展開する。',
      'メニュー展開中は背景のゲーム操作入力をすべてブロックし、メニュー項目タップ時は該当アクションを実行してメニューを閉じる（項目外タップ時はアクションを実行せず閉じる）。',
      '`state.paused` との連動: メニュー展開中はゲーム進行を一時停止状態として扱い、`menuItems` 内の `set_state` 等による `state.paused` 明示制御と協調する。',
    ],
  },
  ui_inventory_slots: {
    title: 'インベントリスロット (`ui_inventory_slots`)',
    rules: [
      '並び方向: `slotLayout`（`"horizontal"` 水平 / `"diagonal"` 斜め / `"fan"` 扇形、既定 `"horizontal"`）に従いスロットを配置する。`slotAngle` は `slotLayout` が `"diagonal"` または `"fan"` の場合のみ適用され、`"horizontal"` では無視される。`"diagonal"` 配置時は水平バー形状（外枠・クリッピング・スクロール）を保ったまま中心周りに `slotAngle` 度回転させて配置する。',
      '左利き反転時のスロット順とスワイプ方向: `mirrorOnLeftHanded: true` 指定時、`behavior.mirrorSlotOrder`（既定 `false`）が `false` の場合はコンテナ位置のみ反転し、内部スロットの並び順（0始まり・左→右）および横スワイプ方向は維持する（`mirrorSlotOrder: true` 指定時のみ並び順・スワイプ方向を反転する）。',
      '内部スロット配置・`maxScrollX` 算出規約（水平配置・すべて基準論理px、`padding = 4`, `slotGap = 4`）: `barHeight = Math.max(32, Math.round(h ?? 52))`、`slotSize = Math.max(24, barHeight - 8)`、`barWidth = Math.max(slotSize + 8, Math.round(w ?? 8 + visibleSlots * slotSize + (visibleSlots - 1) * 4))`、`contentWidth = 8 + maxSlots * slotSize + (maxSlots - 1) * 4`、`maxScrollX = Math.max(0, contentWidth - barWidth)`。各スロット `i`（`0 .. maxSlots - 1`）の左上座標は `(barLeft + 4 + i * (slotSize + 4) - clampedScrollX, barTop + 4)`、サイズは `slotSize × slotSize` とする（`barLeft = absX - barWidth / 2`, `barTop = absY - barHeight / 2`）。',
      '`visibleSlots < maxSlots` 時: 水平ドラッグ（横スワイプ、移動量 `> 12px`）で連続ピクセルスクロール（`[0, maxScrollX]` クランプ、離上時スナップは任意）を行い、移動量 `<= 12px` の短タップ離上で該当 `slotIndex`（0始まり）の `onTap` を発火する。',
      '各スロットのタップ判定はコンテナ矩形（`barWidth × barHeight`）内にクリップされた可視領域のみ有効とする。',
      '空スロットのタップ: アイテム未格納の空スロットタップ時は `onTap` を発火しない（またはゲーム側で無操作として無視する）。',
    ],
  },
  ui_hud: {
    title: 'HUDウィジェット (`ui_hud`)',
    rules: ['情報表示専用の非インタラクティブ部品であり、タップ・ドラッグのヒットテスト対象から除外する。'],
  },
};

/**
 * 1. 処理名: アクションI/O仕様辞書
 * 2. 処理概要: 全40種の組み込みアクションに対する発火タイミング・引数ペイロード・備考を定義する
 * 3. 実装理由: 第5章のアクション一覧をMW非依存の厳密なI/F契約テーブルとして出力するため
 */
export const ACTION_IO_SPECS: Record<ActionType, ActionIOSpec> = {
  move: {
    timing: TIMING_STICK_FRAME,
    payload: `${PAYLOAD_STICK_VEC} + \`{ moveMode?: 'follow_direction' | 'move_only' | 'direction_only' }\``,
    notes: 'deadzone未満は `(0,0)`。リマップ不要（必要に応じゲーム側で実施）',
  },
  move_or_steer: {
    timing: TIMING_STICK_FRAME,
    payload: `${PAYLOAD_STICK_VEC} + \`{ moveMode?: MoveStickMode }\``,
    notes:
      '徒歩時は移動ベクトル、車両乗車時（`moveMode` 未指定）は `dx` をステアリング入力（`-1.0..1.0`）として解釈。車両乗車時に `moveMode: "follow_direction"` 指定時は、倒した方向 `(dx, dy)` を目標進行方向・`mag` を目標スロットル強度として扱い車両向きを追従旋回させる',
  },
  steer_button: {
    timing: TIMING_HOLD_FRAME,
    payload: '`params.dir?: number` (`-1` 左 / `1` 右) または `{ dx?: number }`',
    notes: 'ステアリングボタン押下中の操舵入力',
  },
  gas_button: {
    timing: TIMING_HOLD_FRAME,
    payload: PAYLOAD_NONE,
    notes: '車両スロットル `1.0` として扱う',
  },
  reverse_button: {
    timing: TIMING_HOLD_FRAME,
    payload: PAYLOAD_NONE,
    notes: '車両後退スロットル（例: `-0.6`）として扱う',
  },
  analog_throttle: {
    timing: '操作中毎フレーム (`onValueChange`) + 離上時 `0.0` 復帰',
    payload: '`{ value: number }` (`0.0 .. 1.0`, `fullRatio` 以上は `1.0` クランプ)',
    notes: 'アナログスロットル出力値',
  },
  brake: {
    timing: TIMING_HOLD_FRAME,
    payload: PAYLOAD_NONE,
    notes: '車両ブレーキ入力（スロットルを `0` に抑制）',
  },
  handbrake: {
    timing: TIMING_HOLD_FRAME,
    payload: PAYLOAD_NONE,
    notes: '車両ハンドブレーキ／ドリフト入力',
  },
  dash_roll: {
    timing: TIMING_TAP_OR_PRESS,
    payload: PAYLOAD_NONE,
    notes: '現在の移動向き方向へ回避ダッシュを実行',
  },
  jump: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: 'ジャンプアクションを実行',
  },
  toggle_vehicle: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '近接車両への乗車／降車と `state.inVehicle` の切替を実行',
  },
  fire_auto: {
    timing: TIMING_TAP_OR_PRESS,
    payload: PAYLOAD_NONE,
    notes: '最寄りの敵方向へオートエイム射撃を実行',
  },
  fire_manual: {
    timing: '押下時1回 (`onPress`) / 閾値超過中毎フレーム (`onOuterHold`) / 離上時1回 (`onAimRelease`)',
    payload: PAYLOAD_AIM_OPT,
    notes: '`onOuterHold` 時は `mag >= outerFireThreshold` 中継続通知（連射間隔はゲーム側クールダウンで制御）',
  },
  fire_spread: {
    timing: TIMING_AIM_ACTION,
    payload: `${PAYLOAD_AIM_OPT}, \`params.count?: number\` (既定 \`3\`)`,
    notes: '扇状拡散弾を発射',
  },
  fire_aoe: {
    timing: TIMING_AIM_ACTION,
    payload: '`{ dx: number, dy: number, mag: number }` (着弾相対ベクトル)',
    notes: '指定地点へ範囲攻撃を発射',
  },
  melee_combo: {
    timing: TIMING_TAP_OR_PRESS,
    payload: PAYLOAD_NONE,
    notes: '近接コンボ攻撃を段階進行で実行',
  },
  charge_shot: {
    timing: '長押し離上時1回 (`onLongHoldRelease`)',
    payload: PAYLOAD_NONE,
    notes: 'チャージ完了後の強化射撃を実行',
  },
  ult_burst: {
    timing: TIMING_AIM_ACTION,
    payload: PAYLOAD_AIM_OPT,
    notes: '必殺ゲージ満タン時に全周囲／指定方向へ必殺技を発動',
  },
  rotate_vision: {
    timing: TIMING_STICK_FRAME,
    payload:
      '`{ dx: number, dy: number, mag: number }` (`(dx, dy)` は大きさ `mag` を含むベクトル: `dx = mag * cos(angle)`, `dy = mag * sin(angle)`, `sqrt(dx^2 + dy^2) = mag` / `angle = atan2(dy, dx)`, 単位: ラジアン `[-π, π]`, `0 rad` = 右向き `+X`, 画面座標系時計回り正)',
    notes:
      '視界コーンおよび照準向き `aimAngle` を回転更新（`mag == 0` のデッドゾーン内・離上時は更新せず直前の `aimAngle` を保持）',
  },
  reload: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '弾薬を最大値へリロード',
  },
  heal: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: 'HPを回復',
  },
  toggle_stealth: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: 'ステルス状態（`state.stealth`）を反転',
  },
  scan_vision: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '周囲の索敵スキャンを実行',
  },
  turbo_dual: {
    timing: TIMING_HOLD_FRAME,
    payload: PAYLOAD_NONE,
    notes: '移動中はダッシュ加速、停止中は攻撃速度強化として機能',
  },
  cycle_weapon: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '所持武器リストを順送り／逆送り切替',
  },
  select_inventory_slot: {
    timing: 'スロット短タップ離上時1回 (`onTap`, 移動量 `<= 12px`)',
    payload: '`{ slotIndex: number }` (**0始まり**整数, `0 .. maxSlots - 1`)',
    notes: '選択中スロットを切り替え',
  },
  horn: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '車両クラクションを鳴動',
  },
  swap_character: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '操作キャラクターを切替',
  },
  interact_or_attack: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '近接対象があればインタラクト、なければ攻撃を実行',
  },
  interact_nearest: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '最寄りのインタラクト対象を操作',
  },
  gather_or_attack: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '資源採取または攻撃を実行',
  },
  toggle_auto: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: 'オート行動モード（`state.autoMode`）を反転',
  },
  toggle_build_mode: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '建築モード（`state.buildMode`）を反転',
  },
  select_building: {
    timing: TIMING_PRESS_ONCE,
    payload: "`params.buildingKind?: 'wall' | 'turret'`",
    notes: '建築物の種別を選択',
  },
  place_building: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: '選択中の建築物を自機前方に配置',
  },
  toggle_pause: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: 'ポーズ状態（`state.paused`）を反転',
  },
  open_options_menu: {
    timing: TIMING_PRESS_ONCE,
    payload: PAYLOAD_NONE,
    notes: 'オプションメニューオーバーレイを展開（展開中は背景入力ブロック）',
  },
  toggle_state: {
    timing: TIMING_STATE_CHANGE,
    payload: PAYLOAD_STATE_KEY,
    notes: '指定状態フラグの真偽を反転',
  },
  set_state: {
    timing: TIMING_STATE_CHANGE,
    payload: '`params: { key: string, value: boolean | number | string }`',
    notes: '指定状態キーへ値を直接設定',
  },
  cycle_state: {
    timing: TIMING_STATE_CHANGE,
    payload: '`params: { key: string, values: (boolean | number | string)[] }`',
    notes: '候補リストから次の値へ循環切替',
  },
  transition_state: {
    timing: TIMING_PRESS_ONCE,
    payload: '`params: { targetStateId?: string, toggleStates?: [string, string] }`',
    notes:
      'ゲーム側へステート遷移リクエストを通知する（UI側で先行遷移せず、ゲーム側が可否確定後に最新ステートIDをUIへ反映するSSOT準拠）。`toggleStates: [A, B]` 指定時は現在ステートが `A` なら `B`、`B` なら `A`（いずれでもない場合は `A`）への遷移リクエストを通知する',
  },
};
