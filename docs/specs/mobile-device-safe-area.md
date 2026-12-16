# スマホ実機クライアントの全面描画と実機セーフエリア適用 仕様書

本仕様は、スマホ実機検証クライアント（`?mode=client`）において、キャンバスを**物理画面の端まで全面描画**しつつ、操作部品を**実機の `env(safe-area-inset-*)`（ノッチ／Dynamic Island／ホームインジケータ）の内側**へ配置するためのルールを定義する。
親仕様: [`live-mobile-sync.md`](./live-mobile-sync.md)（§5 スマホ実機UI仕様）

---

## 1. 背景（解決する不具合）

iPhone 13 Pro（縦持ち・横向き固定サンプルを90度回転表示）で次の不具合が確認された。

| 症状 | 原因 |
| :--- | :--- |
| 実機ノッチの内側にアプリの仮想ノッチ（`notch_overlay`）が二重に描画される | エディタ用の仮想ノッチ（`computeNotchRect`）をクライアントでも描画し、`notchPolicy: "exclude"` の除外量も仮想ノッチ幅で計算していた |
| 画面の片端（ホームインジケータ側）に黒帯が残る | 論理キャンバスサイズを `window.innerWidth/innerHeight` で算出する一方、コンテナは `100dvh` + 非対称な `padding: env(safe-area-inset-*)` で中央寄せしており、3つの基準が不一致だった |
| ノッチと描画領域の境界にブラーが掛かる | キャンバスがステータスバー下に潜り込み、iOS Safari のバー境界エフェクト（ぼかし）の対象になっていた。また iPhone Safari は要素の Fullscreen API に非対応でブラウザUIを消せない |

## 2. 方針

* **(A) 全面描画＋部品のみ実機セーフエリア内配置:** 背景・グリッド・サムゾーン等はノッチ下を含む物理画面全体に描画し、操作部品のレイヤー起点のみ実機セーフエリアの内側を基準とする。
* **ブラー回避（ホーム画面Webアプリ起動）:** `apple-mobile-web-app-capable` と `apple-mobile-web-app-status-bar-style: black-translucent` を宣言し、ホーム画面に追加したスタンドアロン起動で Safari のバー（およびバー境界エフェクト）自体を出さない。

## 3. 詳細仕様

### 3.1 ビューポート計測
* クライアントのルートコンテナは `100dvh × 100vw` とし、**パディングを持たない**（`env(safe-area-inset-*)` をコンテナのパディングに使わない）。
* 論理キャンバスサイズは `window.innerWidth/innerHeight` ではなく、**ルートコンテナの実測サイズ（`ResizeObserver` / `getBoundingClientRect`）**から算出する。これによりキャンバスはコンテナと常に同寸となり、黒帯が発生しない。
* 向き固定（`allowOrientationSwitch: false`）で端末の向きと異なる場合の90度回転ルール（`computeClientViewport`）は従来どおり。

### 3.2 実機セーフエリアの取得と論理座標への変換
* `padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)` を持つ不可視プローブ要素の計算済みスタイルから、物理画面基準のインセット（px）を取得する。値が数値化できない場合は `0` とする。
* キャンバスを `rotate(90deg)`（時計回り）で表示している場合、物理インセットを次の対応で論理キャンバスのインセットへ変換する（ポインター逆変換 `toClientLogicalCoords` と同じ向き）。

| 論理キャンバス | 物理画面 |
| :--- | :--- |
| `left` | `top` |
| `top` | `right` |
| `right` | `bottom` |
| `bottom` | `left` |

* 回転なしの場合は物理インセットをそのまま用いる。

### 3.3 ランタイムへの適用（`VPadRuntime.setDeviceSafeArea`）
* `VPadRuntime.setDeviceSafeArea(insets | null)` で論理キャンバス基準の実機セーフエリアを設定する。既定は `null`（エディタのプレビュー／実行モードは従来どおり仮想ノッチを使用）。
* 配置可能エリア `getUsableBounds(width, height, orientation, notchPolicy, deviceInsets?)`:
  * `deviceInsets` 指定かつ `notchPolicy: "exclude"`: 実機セーフエリアの4辺すべてを除いた矩形 `{x: left, y: top, w: width-left-right, h: height-top-bottom}`（幅・高さは0未満にしない）。
  * `deviceInsets` 指定かつ `notchPolicy: "include"`（または未指定）: キャンバス全面（ノッチ下にも配置を許可する設計意図を尊重）。
  * `deviceInsets` 未指定: 従来どおり仮想ノッチ（`computeNotchRect`）基準。
* 左利き反転（`mirrorXInUsableArea`）は上記の配置可能エリア基準で行う。
* `.vpad.json` スキーマには変更を加えない（実機セーフエリアは実行時の端末情報であり、保存対象外）。

### 3.4 描画（`WireframeRenderer`）
* ランタイムに実機セーフエリアが設定されている場合、仮想ノッチ（`notch_overlay` および外側警戒ガイド）を**描画しない**。実機には本物のノッチが存在するため。
* `canvas.safeArea`（設計上のインセット）ガイドと `hudClearanceZones` の描画は従来どおり `showSafeArea` に従う。

### 3.5 ステータスチップ
* 極小ステータスチップは `top: calc(env(safe-area-inset-top) + 8px)` に配置し、物理ノッチ／ステータスバーと重ならないようにする。

### 3.6 ホーム画面Webアプリ起動（ブラー回避）
* `index.html` に以下を宣言する。
  * `<meta name="apple-mobile-web-app-capable" content="yes">`
  * `<meta name="mobile-web-app-capable" content="yes">`
  * `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`
  * `<meta name="apple-mobile-web-app-title" content="VPad Client">`
  * `<meta name="theme-color" content="#020617">`
* Web App Manifest は配置しない（iOS は manifest 非存在時、追加操作時の現在URL＝`?mode=client&room=...` を起動URLとして保持するため、ルームIDを維持したまま起動できる）。
* iOS Safari のブラウザタブ内で開いており、スタンドアロン起動でない場合（`navigator.standalone !== true` かつ `display-mode: standalone` 非該当）は、接続前画面に「共有メニューの『ホーム画面に追加』から起動すると全画面表示になります」という案内を表示する。
* 判定は純粋関数 `shouldSuggestHomeScreenInstall(userAgent, isStandalone)` で行う（iPhone / iPad / iPod、および Touch 対応 Macintosh 表記の iPadOS を対象）。

## 4. 受入条件（Acceptance Criteria）

- [ ] クライアントのキャンバスはルートコンテナ（`100dvh × 100vw`）と同寸で、物理画面の端に黒帯が生じない。
- [ ] 回転表示時、物理インセット `{top:47,right:0,bottom:34,left:0}` は論理インセット `{top:0,right:34,bottom:0,left:47}` に変換される。
- [ ] 実機セーフエリア設定時、`notchPolicy: "exclude"` の部品は実機セーフエリアの内側を起点に配置され、`include` では全面起点となる。
- [ ] 実機セーフエリア設定時、仮想ノッチ（`notch_overlay`）は描画されない。未設定（エディタ）では従来どおり描画される。
- [ ] ステータスチップが物理ノッチ／ステータスバーと重ならない。
- [ ] iOS Safari のタブ内で開いた場合のみホーム画面追加の案内が表示され、スタンドアロン起動時・非iOS端末では表示されない。
- [ ] ホーム画面から起動した場合、Safari のバーおよびバー境界のぼかしが表示されない（実機確認項目）。
