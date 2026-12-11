# VPad Designer v0.1.0 (Phase 1) 仕様・監査記録

## 1. 概要
Phase 1 では、Vite + React + TypeScript + Tailwind CSS の初期構築、品質ゲート（Quality Baseline）の導入、およびデータ駆動コア（スキーマ・バリデータ・安全式評価・ランタイム・入力ルーター・ワイヤーフレーム描画・図鑑互換12種サンプルJSON）を TDD で実装する。

## 2. 受入条件（Acceptance Criteria）
* `npm run qa`（type-check, check:biome, lint, depcruise, cpd, test:dedup, test:ci, audit:deps, build, docs）が設定変更・抑制コメントなしで全通過すること。
* `public/samples/01-onehand-floating.vpad.json` 〜 `12-gamepad-throttle.vpad.json` の全12種が `validateProject` を通過すること。
* ランタイムおよびレンダラーにパターンID別のハードコード分岐が存在しないこと。
* `ExpressionEval` が `eval()` / `new Function()` を使用せず安全なAST評価を行うこと。

## 3. 設計判断
* `src/runtime/` は React に依存しない純粋 TypeScript として実装し、PC編集・PC実行・スマホ実機クライアントの3画面で共通利用する。
* 動的ラベル（`subLabel`）は `{ammo}/{maxAmmo}` 等のテンプレート展開をランタイム側で解決し、12種の動的表示を宣言的に再現する。
