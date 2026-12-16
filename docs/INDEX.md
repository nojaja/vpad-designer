# VPad Designer ドキュメント目次（INDEX）

本ファイルは `vpad-designer`（表示名：**VPad Designer**）のドキュメント検索ハブです。
開発者およびAIエージェントは、タスクに着手する前に本目次から該当ドキュメントを参照してください。

## 1. ディレクトリ構成とファイル一覧

| パス | 役割・内容 | 参照タイミング |
| :--- | :--- | :--- |
| [`overview.md`](./overview.md) | なぜ作るか・何を作るか・目的・目標・できること・やらないこと・名称/SEO方針 | プロジェクト理解・要件のスコープ判断時 |
| [`architecture.md`](./architecture.md) | システム構成・技術スタック・ディレクトリ構成・データフロー全体像 | 実装設計・モジュール分割・依存追加時 |
| [`domain.md`](./domain.md) | 見下ろし型アクション向け仮想コントローラーのUI/UXドメイン知識・業務ルール | 描画・入力判定・レイアウト挙動の実装時 |
| [`adr/0001-initial-tech-stack.md`](./adr/0001-initial-tech-stack.md) | 初期技術選定の理由と却下案（React/Canvas/trystero/File System Access API） | ライブラリ変更や構成見直しを検討する前 |
| [`adr/0002-snapshot-sync-and-declarative-schema.md`](./adr/0002-snapshot-sync-and-declarative-schema.md) | 「実行時スナップショット同期」と「12種完全データ駆動スキーマ」採用の理由 | 同期仕様・サンプル再現方法の実装前 |
| [`adr/0003-threejs-renderer.md`](./adr/0003-threejs-renderer.md) | 描画エンジンを Canvas 2D から Three.js へ移行する設計決定 | 描画処理・テスト実装前 |
| [`specs/editor-ui.md`](./specs/editor-ui.md) | 4ペイン構成のUI・ツールバー9機能・レイヤー・キャンバス・プロパティ・ファイルI/O仕様 | エディタUI・ファイル保存読込の実装時 |
| [`specs/schema-and-runtime.md`](./specs/schema-and-runtime.md) | `.vpad.json` 汎用スキーマ・全部品/アクター定義・条件式・ワイヤーフレームランタイム仕様 | ランタイム・描画・JSONパース実装時 |
| [`specs/live-mobile-sync.md`](./specs/live-mobile-sync.md) | WebRTC＋`trystero`＋QRコード共有・スマホ実機全画面クライアント・同期プロトコル仕様 | 共有モーダル・P2P同期・スマホ画面実装時 |
| [`specs/mobile-device-safe-area.md`](./specs/mobile-device-safe-area.md) | スマホ実機クライアントの全面描画・実機セーフエリア（ノッチ）適用・ホーム画面Webアプリ起動仕様 | スマホ実機の表示サイズ・ノッチ・全画面化の実装時 |
| [`specs/sample-12-patterns.md`](./specs/sample-12-patterns.md) | 仮想コントローラーUI図鑑の全12種サンプル完全再現仕様と受入条件 | 12種サンプルデータ作成・再現テスト時 |
| [`github-pages-deployment.md`](./github-pages-deployment.md) | GitHub Actions による GitHub Pages 自動ビルド＆デプロイ設定・運用ガイド | CI/CD構築・公開設定・デプロイ確認時 |
| [`reference/virtual_controller_encyclopedia.html`](./reference/virtual_controller_encyclopedia.html) | 既存の「仮想コントローラーUI図鑑（全12種）」単一HTML原本（※本番配信対象外の正解リファレンス） | 12種の見た目・座標・挙動を完全再現するための照合時 |

## 2. タスク別クイック参照ガイド（エージェント向け）

* **画面UIやD&D編集を実装したい:** `architecture.md` → `specs/editor-ui.md` → `domain.md`
* **ボタン・スティック・スライダーの入力挙動や描画を作りたい:** `domain.md` → `specs/schema-and-runtime.md` → `reference/virtual_controller_encyclopedia.html`
* **PCとスマホのQR・WebRTC連携を作りたい:** `adr/0002-snapshot-sync-and-declarative-schema.md` → `specs/live-mobile-sync.md` → `specs/mobile-device-safe-area.md`
* **サンプル12種をJSONで作成・検証したい:** `specs/schema-and-runtime.md` → `specs/sample-12-patterns.md` → `reference/virtual_controller_encyclopedia.html`
* **技術構成や同期方式を変更したくなった:** 必ず `adr/` 配下の既存決定を先に確認すること