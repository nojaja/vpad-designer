# 機能仕様書：図鑑互換サンプル12種データ仕様（`sample-12-patterns`）

## 1. 概要

既存の「見下ろし型アクション 仮想コントローラーUI図鑑」に収録された全12パターンのコントローラーを、VPad Designerの標準フォーマット（`.vpad.json`）として `public/samples/` に同梱する。

これらのサンプルはツールバーの「開く → サンプルから開く」からいつでも読み込み可能であり、**ランタイム上で既存の図鑑と完全に同じ見た目・動作が再現されること**を必須要件とする。また、読み込んだ後はそのまま自由に部品を追加・移動・プロパティ変更して独自のコントローラー設計のベースにできる。

* **正解リファレンス原本:** [`../reference/virtual_controller_encyclopedia.html`](../reference/virtual_controller_encyclopedia.html)
  * 実装・サンプルJSON作成時は、上記リファレンス原本のレイアウト座標・サイズ・配色・入力閾値・ギミック挙動を照合基準とする（本番ビルド `dist/` には含めない）。

## 2. 名称ガイドライン（厳守事項）

* サンプルファイル名、プロジェクト名（`meta.name`）、キャンバス上のボタンラベル、コード内IDには **具体的な商用ゲーム名・製品名・機種名を使用しない**。

* 具体的な代表タイトルや類似操作リサーチ情報は、`meta.description`（概要欄）の記載に留める。

## 3. 全12種サンプル一覧・再現マッピング

| \# | ファイル名 | 向き・サイズ | 必須再現ギミック（見た目・動作） | 主な使用部品・スキーマ機能 | 
| ----- | ----- | ----- | ----- | ----- | 
| 01 | `01-onehand-floating.vpad.json` | 縦 `390×680` | 画面下半分全面フローティング移動、停止時オート連射、右下必殺ボタン `[!]`（ゲージ表示＆全方位バースト） | `ui_move_stick`（下半分広域）, `player.autoAttackMode: "on_stop"`, `ui_button` | 
| 02 | `02-fullscreen-gesture.vpad.json` | 縦 `390×680` | スティック枠なし全面ジェスチャー（Drag移動 / Tap 3段コンボ / Flick回避ロール / Hold長押しチャージ）、下部スキルバー `[S1/S2/S3/交代]` | `ui_gesture_zone`, 矩形 `ui_button` ×4 | 
| 03 | `03-skill-stick.vpad.json` | 横 `760×440` | 攻撃＆必殺の2本のスキル・スティック（短タップ＝オートエイム、ドラッグ＝射線ガイド＆リリース発射、中心戻しキャンセル）、周囲に `[GD]` `[HC]` | `ui_move_stick`, `ui_aim_stick` ×2 (`tapAutoAim`, `cancelMode: "center"`), `ui_button` ×2 | 
| 04 | `04-moba-arc.vpad.json` | 横 `760×440` | 右下大型通常攻撃＋親指円弧状スキル `[S1/S2/ULT]`（方向弾・範囲円ドラッグ照準）、右上 `[× CANCEL]` ドロップキャンセル、下端 `[回避][回復]` | 大型 `ui_button`, 円弧 `ui_aim_stick` ×3 (`cancelMode: "zone"`), `ui_cancel_zone`, 補助 `ui_button` ×2 | 
| 05 | `05-twinstick-tactical.vpad.json` | 横 `760×440` | 右スティック360°照準＋外周62%以上で自動連射（弾倉消費）、`[リロ]`・`[回避]`・`[投擲]`、左 `[しゃがみ]` ステルストグル、右上 `[武器切替]` ピル | `ui_aim_stick` (`outerFireThreshold: 0.62`), `ui_button` ×5 | 
| 06 | `06-vision-autofire.vpad.json` | 横 `760×440` | **射撃ボタンなし**。右スティックで扇形視界コーンを回転、敵がコーン内に入った瞬間に自動発砲、`[スキル]`（視界拡大スキャン）＋`[回復][リロ][拾う/替]` | `ui_aim_stick` (`visionConeOnly: true`), `player.autoAttackMode: "in_vision_cone"`, `ui_button` ×4 | 
| 07 | `07-context-dual.vpad.json` | 横 `760×440` | オート照準の大型攻撃ボタンが、フィールドの宝箱 `[CHEST]` 接近時に自動で `[調べる / OPEN CHEST]` へ色・ラベル・動作ごと変容。周囲に `[スキル][特殊][武器替]` | `actor_chest`, `ui_button` + `stateOverrides` (`near('chest', 76)`) | 
| 08 | `08-high-density-4btn.vpad.json` | 横 `760×440` | 2×2密集4ボタン `[攻撃][回避][特殊][魔弾]`。宝箱接近時のみ `[調べる*]` が出現、ゲージ100%時のみ `[神呼出*]` が条件出現 | 2×2 `ui_button` ×4, 条件出現 `ui_button` ×2 (`visibleWhen`) | 
| 09 | `09-turbo-squad.vpad.json` | 横 `760×440` | 追従ミニユニット付きスクワッド。停止中オート攻撃、大型 `[ターボ]` 長押し（移動中＝ダッシュ加速／停止中＝攻撃速度UPの二役）、単一 `[呪文]` 範囲ドラッグ | `player.squadCount: 3`, `turbo_dual` 長押し `ui_button`, AoE `ui_aim_stick` | 
| 10 | `10-survival-build-layer.vpad.json` | 横 `760×440` | 木・岩の資源配置、左 `[AUTO]` 自動戦闘/採取トグル＆`[隠密]`、右上 `[建築]` ONで右側UI全体が `[設置][壁][砲台]` レイヤーへ完全切替 | `actor_resource`, `visibleWhen: "!state.buildMode"` / `"state.buildMode"` の右側UIセット | 
| 11 | `11-vehicle-context-switch.vpad.json` | 横 `760×440` | 駐車車両配置。上側へ隔離された `[乗車/降車]` ボタンで、徒歩UI（移動スティック＋攻撃/回避/ダッシュ）と乗車UI（`[◀左][右▶]` 操舵＋加速/後退/ドリフト/発砲）を一括切替 | `actor_vehicle`, `visibleWhen: "!state.inVehicle"` / `"state.inVehicle"` の2レイヤー完全切替 | 
| 12 | `12-gamepad-throttle.vpad.json` | 横 `760×440` | ゲームパッド配色4クラスタ（緑`[◎]`・赤`[↑/P]`・灰`[🚗/🚶]`・灰`[🔊]`）＋ピル型 `[«][»][⏸]`、左スティック（乗車時`STEER`/固定時`[FIX]`・`FLOATING TOUCH AREA`/`FIXED STICK AREA`表示）、乗車時の紫ブレーキ `[≡]`（減速＋バック）＋アナログアクセルスライダー（ペダル記号・進捗バー・右端1/4フル）、右上 `[•••]` メニュー（黄色サブスティック表示・浮遊/固定原点・左利き左右反転・タブレット/スマホ横持ち配列切替） | `ui_slider` (`fullRatio: 0.75`), `ui_menu_button`, 複数 `stateOverrides` (`inVehicle`, `layoutVariant`, `floatingStick`, `leftHanded`) | 

## 4. 受入条件（Acceptance Criteria）

* [ ] 12種類すべての `.vpad.json` ファイルがスキーマバリデーションを通過し、「開く」メニューからエラーなくロードできること。

* [ ] 全12種を実行モードおよびスマホ実機クライアントで起動した際、正解リファレンス原本（`docs/reference/virtual_controller_encyclopedia.html`）と同じ画面配置・ワイヤーフレーム表現・ギミック挙動が再現されること。

* [ ] 12種のいずれかをロードした状態で、エディタ上でボタン位置の変更・追加・プロパティ変更を行い、保存およびスマホ実機への同期実行ができること。

* [ ] #12（および他全パターン）において、具体的な製品名・作品名がUIラベルやファイル名・IDに混入しておらず、`meta.description` のみに留まっていること。