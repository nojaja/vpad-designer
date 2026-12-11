# VPad Designer (`vpad-designer`)

**4-pane wireframe virtual controller UI designer & live mobile tester (WebRTC + QR) for top-down action games.**

> Design custom touch control layouts on PC in a clean wireframe editor, and test them immediately on real smartphones over serverless P2P sync (`WebRTC` + `trystero` + QR code) — no build step, no backend server required.

---

## 概要 / Overview

**VPad Designer**（`vpad-designer`）は、スマートフォン向け見下ろし型アクションゲームの仮想コントローラー（バーチャルパッド）UIを **PCブラウザ上で直感的な4ペインUIにより設計し、スマホ実機で即座に操作感を検証できるWebツール** です。

従来のモバイルゲーム開発では、ボタン配置やサイズ・サムゾーン（親指可動域）・フローティング原点・照準方式を調整するたびにビルドや実機転送が必要でした。VPad Designer は **データ駆動型のワイヤーフレーム・シミュレーター** と **サーバーレスP2P実機同期** を組み合わせることで、PCでのレイアウト変更からスマホ実機でのマルチタッチ検証までを「実行ボタン1クリック」に短縮します。

### 主な特徴（Key Features）

* **4ペイン構成のUI（PC Editor Mode）**
  * **ツールバー（9機能）:** `選択` / `グリッド` / `サムゾーン` / `設計注釈` / `HUD` / `保存` / `開く` / `実行（停止）` / `共有`
  * **レイヤーパネル:** 「ダミーアクター（プレイヤー・敵Mob・宝箱・資源・駐車車両・建築物）」と「コントローラUI（移動スティック・エイムスティック・ボタン・アナログスライダー・全面ジェスチャー・キャンセル領域・オプションメニュー）」をD&Dでキャンバスへ配置可能。
  * **キャンバス（Device Frame）:** スマホ画面を模したフレーム上でD&D配置・リサイズ・縦横切替・サイズ変更に対応。
  * **プロパティパネル:** 座標・サイズ・色・入力挙動・アクター紐づけ・イベント別アクション・条件付き表示（`visibleWhen`）・コンテキスト変容（`stateOverrides`）を直接編集可能。
* **WebRTC + `trystero` + QR によるライブ実機検証（Mobile Preview Mode）**
  * PC側「共有」からQRコードを発行し、スマホで読み取るだけで全画面コントローラー（`100dvh`＋セーフエリア対応）が起動。
  * PC側で **最後に「実行」を押下した設定（`lastRunSnapshot`）** を配信するため、編集中にスマホ画面が崩れず、再度「実行」を押すと接続中の全スマホ実機が自動で最新配置へ更新されます。
* **File System Access API によるローカル `.vpad.json` 編集**
  * ブラウザから直接ローカルの `.vpad.json` ファイルへ保存・上書き保存・読み込みが可能（非対応ブラウザでは自動フォールバック）。
* **見下ろし型アクション 12パターンのサンプルを完全再現同梱**
  * 市場の代表的な仮想コントローラー設計12種類を、ハードコードなしの汎用 `.vpad.json` サンプルとして同梱。そのまま試遊できるほか、改造ベースとしても活用できます。

---

## 同梱サンプル12種（Included 12 Sample Patterns）

`public/samples/` 配下に、以下の12種類の仮想コントローラー設計サンプル（`.vpad.json`）を同梱しています。

| # | サンプルファイル | 向き | 特徴・主なギミック |
| :-: | :--- | :---: | :--- |
| 01 | `01-onehand-floating.vpad.json` | 縦 | 片手フローティング移動、停止時オート射撃、右下必殺ボタン |
| 02 | `02-fullscreen-gesture.vpad.json` | 縦 | スティック枠なし全面ジェスチャー（Drag/Tap/Flick/Hold）＋下部スキルバー |
| 03 | `03-skill-stick.vpad.json` | 横 | タップ＝オートエイム／ドラッグ＝射線ガイド＆中心戻しキャンセルのスキル・スティック |
| 04 | `04-moba-arc.vpad.json` | 横 | 大型通常攻撃＋親指円弧状スキル群＋右上 `[× CANCEL]` ドロップ領域 |
| 05 | `05-twinstick-tactical.vpad.json` | 横 | 360°手動照準＆外周連射スティック＋リロード／回避／投擲／しゃがみステルス |
| 06 | `06-vision-autofire.vpad.json` | 横 | 射撃ボタンなし。右スティックで扇形視界コーンを回転し視界内の敵へ自動発砲 |
| 07 | `07-context-dual.vpad.json` | 横 | オート照準の大型攻撃ボタンが、宝箱接近時に自動で「調べる」へ変容 |
| 08 | `08-high-density-4btn.vpad.json` | 横 | 2×2高密度4ボタンクラスタ＋条件成立時のみ出現するコンテキスト／ゲージボタン |
| 09 | `09-turbo-squad.vpad.json` | 横 | 追従スクワッド＋移動中ダッシュ／停止中攻撃速度UPの二役ターボ＋単一範囲呪文 |
| 10 | `10-survival-build-layer.vpad.json` | 横 | 資源採取＋`AUTO`トグル＋右上「建築」ONによる右側UIレイヤー完全切替 |
| 11 | `11-vehicle-context-switch.vpad.json` | 横 | 離隔配置の乗降ボタンによる徒歩UI⇔車両専用UI（操舵・加速・後退・ドリフト）一括切替 |
| 12 | `12-gamepad-throttle.vpad.json` | 横 | ゲームパッド配色4クラスタ＋ピル型ボタン＋乗車時アナログアクセルスライダー（右端1/4フル）＋`•••`メニュー（サブスティック・浮遊/固定・左利き反転・端末配列切替） |

---

## 技術スタック（Tech Stack）

* **Frontend:** TypeScript, React, Vite, Tailwind CSS
* **Simulation & Wireframe Rendering:** HTML5 Canvas 2D API, Pointer Events API (Multi-touch ready)
* **Local File I/O:** File System Access API (with Blob / `<input type="file">` fallback)
* **Serverless P2P Live Sync:** `trystero` (WebRTC DataChannel), `qrcode`

---

## 開発の始め方（Getting Started）

```sh
# 依存パッケージのインストール
npm install

# 開発サーバー起動（PCエディタモード）
npm run dev

# 型チェック・ビルド
npm run build
```

スマホ実機でローカル開発サーバーへ接続する場合は、PCとスマホを同一ネットワークに接続したうえで Vite を `--host` 付きで起動するか、HTTPSトンネリング経由でアクセスしてください（WebRTC / File System Access API の動作には `localhost` または HTTPS 環境が推奨されます）。

---

## ドキュメント構成（Documentation）

設計書・仕様書・技術判断記録（ADR）はすべて `docs/` 配下に整理されています。詳細は **[`docs/INDEX.md`](./docs/INDEX.md)** を参照してください。

```text
vpad-designer/
├── docs/
│   ├── INDEX.md                                  # ドキュメント検索ハブ
│   ├── overview.md                               # プロジェクト概要・目的・スコープ
│   ├── architecture.md                           # システム構成・データフロー
│   ├── domain.md                                 # 仮想コントローラーUI/UXドメイン知識
│   ├── adr/                                      # 設計判断の記録（ADR）
│   ├── specs/                                    # 機能仕様書・受入条件
│   └── reference/
│       └── virtual_controller_encyclopedia.html  # 既存図鑑（12種再現の正解リファレンス原本）
├── public/
│   └── samples/                                  # 図鑑互換12種サンプル (.vpad.json)
├── src/                                          # アプリケーションソースコード
├── AGENTS.md                                     # AIエージェント向け開発ガイドライン
└── README.md
```

---

## ライセンス・表記について（License & Naming Policy）

* ソースコード・UIラベル・サンプルファイル名には特定の商用ゲーム名や製品名を使用せず、汎用的なUIパターン名称を採用しています。
* 外部のコピーレフト（AGPL等）コードは一切流用せず、UI/UX仕様の分析に基づく独自のデータ駆動ランタイムおよびワイヤーフレーム描画として実装しています。