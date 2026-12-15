# VPad Designer システムアーキテクチャ（Architecture）

## 1. システム全体構成

VPad Designerは単一の静的Webアプリケーション（SPA）としてデプロイされ、URLクエリパラメータによって **エディタモード（Host）** と **実機検証モード（Client）** を切り替える。両者はバックエンドサーバーを介さず、`trystero`（WebRTC DataChannel）によって直接P2P接続される。

```text
+------------------------------------------------------------------------+
|  [PC] VPad Designer — Editor Mode (Host)                               |
|  URL: https://<host>/vpad-designer/                                    |
|                                                                        |
|  +-----------------+   +----------------------+   +-----------------+  |
|  | Editor Core     |-->| Snapshot Manager     |-->| Sync Host (P2P) |  |
|  | (4-Pane UI)     |   | draftDocument        |   | trystero/WebRTC |  |
|  |                 |   | lastRunSnapshot      |   | AppID: vpad-    |  |
|  +--------+--------+   +----------------------+   | designer-v1     |  |
|           |                                       +--------+--------+  |
|  File System Access API                                    |           |
|  (.vpad.json 保存/読込)                             QR Code 発行        |
|                                                     (?mode=client      |
|                                                      &room=<ROOM_ID>)  |
+------------------------------------------------------------|-----------+
                                                             | WebRTC DataChannel
                                                             | (syncSnapshot Push)
                                                             v
+------------------------------------------------------------------------+
|  [Smartphone] VPad Designer — Live Preview Mode (Client)               |
|  URL: https://<host>/vpad-designer/?mode=client&room=<ROOM_ID>         |
|                                                                        |
|  +-----------------+   +----------------------+   +-----------------+  |
|  | Sync Client     |-->| VPad Runtime Engine  |-->| Fullscreen      |  |
|  | trystero/WebRTC |   | (共通データ駆動実行系) |   | Canvas (100dvh) |  |
|  +-----------------+   +----------------------+   +-----------------+  |
+------------------------------------------------------------------------+
```

## 2. 技術スタック

| レイヤー | 採用技術 | 役割 |
| :--- | :--- | :--- |
| UIフレームワーク | TypeScript + React + Vite + Tailwind CSS | 4ペイン構成のUI、型安全なスキーマ編集、レスポンシブ管理 |
| 描画・マルチタッチ入力 | Three.js (`WebGLRenderer` + `OrthographicCamera`) + Pointer Events API | 60fpsワイヤーフレーム描画、最大10点マルチタッチ・マウス統合入力 |
| 状態管理・履歴 | Zustand + Immer（または Command Pattern） | 編集ドキュメント状態、Undo/Redo、選択状態、実行スナップショット分離 |
| ローカルファイルI/O | File System Access API + Blob/Input フォールバック | `.vpad.json` の保存・上書き保存・読み込み |
| P2P同期通信 | `trystero`（WebRTC DataChannel） | サーバーレスでのルーム開設、ピア接続管理、JSONスナップショット配信 |
| QRコード生成 | `qrcode` | 共有モーダル上でのクライアントURL QRコード即時描画 |

※選定理由と却下案の詳細は [`adr/0001-initial-tech-stack.md`](./adr/0001-initial-tech-stack.md) を参照。

## 3. モジュール・ディレクトリ構成

```text
vpad-designer/
├── docs/                            # 設計・仕様・ADRドキュメント群（※本番ビルド対象外）
│   ├── INDEX.md
│   ├── overview.md
│   ├── architecture.md
│   ├── domain.md
│   ├── adr/
│   ├── specs/
│   └── reference/
│       └── virtual_controller_encyclopedia.html  # 既存図鑑（12種完全再現の正解リファレンス原本）
├── public/
│   └── samples/                     # 図鑑互換サンプル .vpad.json（全12種）
│       ├── 01-onehand-floating.vpad.json
│       ├── ...
│       └── 12-gamepad-throttle.vpad.json
└── src/
    ├── main.tsx
    ├── App.tsx                      # ?mode=client による Host / Client 分岐
    ├── schema/
    │   ├── types.ts                 # VPadProject / Actor / Control / Action 型定義
    │   ├── validator.ts             # 読み込みJSONの検証・マイグレーション
    │   ├── linter.ts                # 静的バリデーション（6ルール：矛盾・画面外・HUD干渉等）
    │   ├── expressionEval.ts        # visibleWhen / stateOverrides の安全な評価器
    │   └── presets.ts               # 部品パレット初期値・端末サイズプリセット
    ├── runtime/
    │   ├── VPadRuntime.ts           # ワールド更新（移動/車両/戦闘/AI/タイマー）
    │   ├── InputRouter.ts           # Pointer Events & WASD → 各UI部品への入力振分
    │   ├── ExpressionEval.ts        # visibleWhen / stateOverrides の安全な評価器
    │   ├── WireframeRenderer.ts     # ワイヤーフレーム描画（グリッド/サムゾーン/HUD/部品）
    │   └── runLoop.ts               # Host/Client共通 60fps requestAnimationFrame ループ
    ├── editor/
    │   ├── store/editorStore.ts     # draftDocument / lastRunSnapshot / mode / selection
    │   ├── canvasGeometry.ts        # 選択枠・ヒット判定・スナップ・スマートガイド計算
    │   ├── canvasDrag.ts            # 一括移動・リサイズ・矢印キー移動の更新パッチ計算（Overrides 連動）
    │   ├── editorVisibility.ts      # プレビューステートで表示中の部品/アクター抽出・範囲選択判定
    │   ├── stateOverrideEditing.ts  # ステート別 Overrides（stateOverrides.patch）の読み書き
    │   ├── commitValue.ts           # プロパティ入力確定時の値解釈（空欄=上書き解除 等）
    │   ├── CommitInput.tsx          # フォーカスアウト／Enter で確定する入力欄
    │   ├── BoundFields.tsx          # 基本設定／Overrides 両対応のプロパティ入力部品群
    │   ├── samplesCatalog.ts        # 図鑑互換12種サンプルカタログ
    │   ├── Toolbar.tsx              # ツールバー9項目
    │   ├── LayerPanel.tsx           # ダミーアクター／コントローラUI 部品箱＆階層ツリー
    │   ├── CanvasViewport.tsx       # Device Frame・D&D・選択枠・ハンドル・スマートガイド
    │   ├── PropertyPanel.tsx        # 選択対象別インライン数値・アクション編集パネル
    │   ├── LintModal.tsx            # 静的バリデーション結果・修正ヒント表示モーダル
    │   └── ShareModal.tsx           # QRコード・接続クライアント一覧・再送ボタン
    ├── client/
    │   └── MobilePreviewPage.tsx    # スマホ実機向け100dvh全画面ランタイム画面
    ├── sync/
    │   ├── protocol.ts              # メッセージ型定義（syncSnapshot / clientAck等）
    │   ├── trysteroHost.ts          # ホスト側ルーム管理・配信
    │   └── trysteroClient.ts        # クライアント側接続・受信ハンドラ
    └── io/
        ├── fileAccess.ts            # File System Access API ラッパー＆フォールバック
        └── specExporter.ts          # 開発エージェント向け Markdown 設計書ジェネレーター
```

### リファレンス原本（`docs/reference/`）の扱い
* 既存の「見下ろし型アクション 仮想コントローラーUI図鑑」単一HTMLは `docs/reference/virtual_controller_encyclopedia.html` に配置し、**本番ビルド（`dist/`）には含めない**。
* 開発者およびAIエージェントが `WireframeRenderer`・`VPadRuntime`・`public/samples/*.vpad.json`（全12種）を実装・検証する際の「見た目・座標・挙動の正解リファレンス（読み取り専用原本）」として参照する。

## 4. 状態分離とデータフローの全体像

エディタ画面では、**編集データ**・**実行確定スナップショット**・**ランタイム一時状態** の3層を厳密に分離する。

```text
[1. draftDocument] ────(ユーザーが編集・保存する設計データ)
       │
       │ 「▶ 実行」ボタン押下時のみ deepClone ＆ rev++
       ▼
[2. lastRunSnapshot] ──(最後に「実行」した確定スナップショット)
       │                                    │
       │ PCキャンバスで実行起動               │ WebRTC Push (syncSnapshot)
       ▼                                    ▼
[3a. PC VPadRuntime]                  [3b. Smartphone VPadRuntime]
 (一時的なHP・位置・弾丸・             (各スマホ端末で独立動作する
  乗車状態など。「■ 停止」で破棄)       実機検証ランタイム)
```

### 状態分離によって保証される振る舞い
1. **停止時の完全復元:** 実行中にプレイヤーを移動させたり敵を倒したり宝箱を開けても、「■ 停止」を押すと `draftDocument` の初期配置へ完全に復帰する。
2. **スマホ側の安定性:** PC側で「■ 停止」して編集作業をしていても、スマホ実機側は `lastRunSnapshot` の状態を維持し続ける。PC側で再び「▶ 実行」を押した瞬間にのみ、スマホ側へ新しい `lastRunSnapshot` が配信されて画面が更新される。
3. **描画コードの100%共有:** PCの編集プレビュー、PCの実行モード、スマホ実機クライアントの3箇所すべてで同一の `WireframeRenderer` を使用し、見た目・座標・ヒット判定の乖離を防ぐ。

## 5. 開発プロセスと品質ゲート（TDD）

* **TDD（Red → Green → Refactor）:** `src/schema/`・`src/runtime/`・`src/sync/`・`src/io/` 等のロジック実装は、先に `tests/` 配下へ単体テストを作成してから実装を行う。
* **一括品質ゲート（`npm run qa`）:** 型チェック・Biome・ESLint・dependency-cruiser・jscpd・vitest-dedup・Vitestカバレッジ（50%以上）・`npm audit`・ビルド・TypeDoc生成をすべて通過させることを完了条件とする。