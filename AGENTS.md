# AGENTS.md — AIエージェント向け開発ガイドライン（`vpad-designer`）

本ファイルは、VPad Designer（`vpad-designer`）リポジトリで作業するすべてのAIコーディングエージェントに向けた行動規範・参照手順・禁止事項を定義する。

---

## 1. 作業開始前の必須手順（Documentation First）

タスクに着手する前に、必ず **[`docs/INDEX.md`](./docs/INDEX.md)** を起点として関連ドキュメントを読み込むこと。

1. 全体像・目的・Non-Goalsの確認 → [`docs/overview.md`](./docs/overview.md)
2. 構成・状態分離・ディレクトリ規約の確認 → [`docs/architecture.md`](./docs/architecture.md)
3. UI/UX固有ルール（サムゾーン、入力閾値、左利き反転等）の確認 → [`docs/domain.md`](./docs/domain.md)
4. 過去の技術選定・却下案の確認 → [`docs/adr/`](./docs/adr/) 配下の全ADR
5. 担当機能の要件・受入条件の確認 → [`docs/specs/`](./docs/specs/) 配下の該当仕様書
6. 12種サンプルの見た目・座標・挙動照合 → [`docs/reference/virtual_controller_encyclopedia.html`](./docs/reference/virtual_controller_encyclopedia.html)

---

## 2. 絶対に守るべき設計原則・禁止事項（Hard Constraints）

以下のルールに反する実装・リファクタリングを行ってはならない。変更が必要な場合は、先に新しい ADR を提案しユーザーの合意を得ること。

### 2.1 完全データ駆動（12パターンのハードコード禁止）
* **禁止:** ランタイムやレンダラー内に `if (project.id === 'moba')` や `switch (patternId)` のようなサンプル固有のハードコード分岐を持ち込まないこと（[`ADR-0002`](./docs/adr/0002-snapshot-sync-and-declarative-schema.md)）。
* **必須:** すべてのサンプル12種およびユーザー独自設計は、汎用スキーマ（`.vpad.json`）の `actors` / `controls` / `actions` / `visibleWhen` / `stateOverrides` の組み合わせのみで動作させること。

### 2.2 状態分離と「実行時スナップショット同期」の維持
* **禁止:** 編集中（ドラッグ中やプロパティ入力中）の変更をスマホ実機クライアントへリアルタイム自動送信しないこと。
* **必須:** `draftDocument`（編集中）と `lastRunSnapshot`（最後に「実行」を押下した確定スナップショット）を分離し、PC側で **「実行」ボタンを押下したタイミングでのみ** `lastRunSnapshot` を更新して WebRTC（`trystero`）経由で全クライアントへブロードキャストすること（[`docs/specs/live-mobile-sync.md`](./docs/specs/live-mobile-sync.md)）。
* **必須:** 「停止」押下時は、実行中のランタイム一時状態（位置・HP・弾薬・乗車状態等）を破棄し、`draftDocument` の編集状態へ完全に復帰すること。

### 2.3 安全な条件式評価（`eval` 禁止）
* **禁止:** `visibleWhen` や `stateOverrides.when` の評価に `eval()` や `new Function()` を使用してはならない。
* **必須:** `src/runtime/ExpressionEval.ts` にて、仕様で許可された変数（`state.*`, `player.*`）・比較演算子・論理演算子・ホワイトリスト関数（`near(actorType, dist)` 等）のみを解釈する安全なパーサー／評価器を実装すること。

### 2.4 名称・表記およびクリーンルーム実装ルール
* **禁止:** ソースコード（変数名・型名・ID・ファイル名・コメント）、キャンバス上のUIラベル、サンプルのファイル名・`meta.name` に、具体的な商用ゲーム名・製品名・ハード機種名を入れないこと。具体的な代表タイトルや類似操作リサーチの記載は `meta.description` または `docs/` 内の事例解説のみに留めること。
* **禁止:** 外部プロジェクト（特に AGPL 等のコピーレフトライセンス）のコードをコピーまたは機械変換して組み込まないこと。
* **禁止:** `docs/reference/virtual_controller_encyclopedia.html` を本番ビルド（`dist/`）へバンドルしたり、編集したりしないこと（読み取り専用の正解リファレンス原本として扱う）。

### 2.5 パフォーマンスと描画の一貫性
* PCの編集プレビュー・PCの実行モード・スマホ実機クライアントの3画面すべてで、共通の `WireframeRenderer` を使用して見た目と座標の乖離を防ぐこと。
* 実行モードの60fpsループ（`requestAnimationFrame`）内で React の状態更新（`setState`）を毎フレーム発火させないこと。入力イベントログ等のUI更新は必要時のみ（スロットリングまたはイベント発火時のみ）行うこと。
* スマホ実機クライアントでは `touch-action: none`、`user-select: none`、`100dvh` および `env(safe-area-inset-*)` を適用し、各種モバイルブラウザでスクロール・ズーム干渉が起きないようにすること。

---

## 3. モジュール責務と編集境界

| ディレクトリ | 責務 | 注意事項 |
| :--- | :--- | :--- |
| `src/schema/` | `.vpad.json` の型定義・バリデータ・プリセット | スキーマ変更時は `docs/specs/schema-and-runtime.md` と全12サンプルも同時更新する |
| `src/runtime/` | 物理・入力ルーター・条件式評価・ワイヤーフレーム描画 | React への直接依存を持たせず純粋 TypeScript で実装し、Host/Client双方で再利用する |
| `src/editor/` | 4ペイン構成のUI・ツールバー・ストア | ツールバー必須9項目（選択・グリッド・サムゾーン・設計注釈・HUD・保存・開く・実行/停止・共有）を欠損させない |
| `src/client/` | スマホ実機検証モード（`?mode=client&room=...`） | フレーム専用全画面表示を維持し、極小ステータスチップ以外でタッチ領域を塞がない |
| `src/sync/` | `trystero` WebRTC 通信プロトコル実装 | AppID `vpad-designer-v1`・リビジョン番号（`rev`）・ACK同期を維持する |
| `src/io/` | File System Access API とフォールバックI/O | 非対応ブラウザでも保存・読込が動作するフォールバックを壊さない |
| `public/samples/` | 図鑑互換12種サンプル `.vpad.json` | すべてバリデーションを通過し、`docs/reference/` の原本と見た目・挙動が一致すること |

---

## 4. 開発プロセス（TDD）と変更時の確認チェックリスト

本プロジェクトは **TDD（テスト駆動開発：Red → Green → Refactor）** に沿って実装を進めること。
新機能・ロジック変更時は、まず失敗する単体テストを `tests/` に記述し（Red）、最小限の実装でテストを通過させ（Green）、重複排除・関数分割・JSDoc整備を行った上で（Refactor）、品質ゲート `npm run qa` を全通過させること。

コードを変更・追加した際は、完了報告の前に以下を検証すること。

1. **型チェック＆ビルド:** TypeScript エラーおよび Vite ビルドエラーが 0 件であること。
2. **受入条件の照合:** 変更対象に対応する `docs/specs/*.md` の受入条件（Acceptance Criteria）を満たしていること。
3. **リファレンス照合（ランタイム／サンプル変更時）:** 変更によって12種サンプルのいずれかの見た目・入力挙動（フローティング移動、ジェスチャー、ドラッグ照準＆キャンセル、視界コーン、接近変容、条件出現、建築切替、車両切替、アナログスロットル右端1/4フル等）が退行していないこと。
4. **ドキュメント同期:** 仕様やスキーマ、ディレクトリ構成を変更した場合は、該当する `docs/` ファイルおよび `docs/INDEX.md` も同じコミット／変更内で更新すること。