# GitHub Pages 自動デプロイガイド

本ドキュメントでは、`vpad-designer` を GitHub Actions でビルド・品質検証し、GitHub Pages へ自動公開するための構成およびセットアップ手順を説明します。

---

## 1. ワークフローの概要

デプロイ用ワークフローは [`.github/workflows/build-and-deploy.yml`](../.github/workflows/build-and-deploy.yml) に定義されています。`build` ジョブと `deploy` ジョブの2段階で構成されています。

### `build` ジョブ（Build and QA Check）
1. **リポジトリのチェックアウト** (`actions/checkout@v5`)
2. **Node.js セットアップ** (`actions/setup-node@v5` / Node.js `22` / `npm` キャッシュ有効化)
3. **依存パッケージのインストール** (`npm ci`)
4. **品質チェック実行**
   - `npm run type-check` / `npm run check:biome` / `npm run lint` / `npm run depcruise` / `npm run cpd` / `npm run test:dedup` / `npm run test:ci` を実行します。
5. **ビルド実行** (`npm run build`)
   - `tsc -b && vite build` を実行し、`dist/` ディレクトリへ出力します。
6. **GitHub Pages 用アーティファクトのアップロード** (`actions/upload-pages-artifact@v5`)
   - `main` ブランチへの `push` 時のみ、`dist` ディレクトリをアーティファクトとしてアップロードします。

### `deploy` ジョブ（Deploy to GitHub Pages）
- `build` ジョブ成功後、`main` ブランチへの `push` イベント時のみ実行されます（`if: github.ref == 'refs/heads/main' && github.event_name == 'push'`）。
- `actions/deploy-pages@v5` を使用し、`github-pages` 環境へデプロイします。
- `concurrency` 設定により同時デプロイの競合を防止しています。

---

## 2. トリガーイベント

| イベント | 対象ブランチ | 実行内容 |
| :--- | :--- | :--- |
| `push` | `main` | 品質チェック → ビルド → GitHub Pages へデプロイ |
| `pull_request` | `main` | 品質チェック → ビルドのみ実行（デプロイは行わない） |
| `workflow_dispatch` | 任意 | GitHub Actions UI からの手動トリガー（`main` 上での実行時はビルドのみ、または `push` 条件外の挙動に準拠） |

---

## 3. GitHub リポジトリの設定手順

初回のみ、GitHub リポジトリ側で Pages の公開ソースを **GitHub Actions** に切り替える必要があります。

1. GitHub 上でリポジトリの **Settings** タブを開きます。
2. 左側メニューの **Code and automation** 配下にある **Pages** を選択します。
3. **Build and deployment** → **Source** のドロップダウンから **GitHub Actions** を選択します。
4. 設定後、`main` ブランチへプッシュすると自動的にワークフローが起動し、公開が完了します。

---

## 4. ビルド成果物の構成

`npm run build`（`tsc -b && vite build`）により、プロジェクトルートの `dist/` ディレクトリへ以下の静的ファイルが出力されます。

- `dist/index.html`: エントリーHTML（`vite.config.ts` で `base: './'` が設定されているため、サブパス配下でも相対パスで解決されます）
- `dist/assets/`: バンドルされた JS / CSS ファイル
- `dist/samples/`: `public/samples/` 配下の12種サンプル `.vpad.json` ファイル

> [!NOTE]
> `docs/reference/virtual_controller_encyclopedia.html` は正解リファレンス原本であり、`dist/` には含まれません。

---

## 5. デプロイ URL の形式

GitHub Pages への公開完了後、以下の形式の URL でアクセスできます。

```text
https://<GitHubユーザー名またはOrganization名>.github.io/<リポジトリ名>/
```

本リポジトリ（`nojaja/vpad-designer`）の場合の公開 URL：

```text
https://nojaja.github.io/vpad-designer/
```

スマホ実機クライアントモードも同一オリジン上のクエリパラメータ（`?mode=client&room=<roomId>`）で動作するため、追加のサーバー設定は不要です。

---

## 6. 手動ビルド・ローカル検証の方法

デプロイ前にローカル環境で CI と同等の検証およびビルド成果物のプレビューを行えます。

```bash
# 1. CI モードの品質ゲート（型チェック・リント・テスト・ビルド等）を実行
npm run qa:ci

# 2. ビルドのみ実行する場合
npm run build

# 3. ビルド済み dist/ をローカルサーバーでプレビュー
npm run preview
```

---

## 7. トラブルシューティング

### `deploy` ジョブが権限エラーで失敗する
- リポジトリの **Settings → Actions → General → Workflow permissions** や **Settings → Pages → Source** を確認してください。
- ワークフロー内の `permissions`（`contents: read`, `pages: write`, `id-token: write`）が維持されていること、およびリポジトリの **Settings → Environments → github-pages** にブランチ制限等がかかっていないか確認してください。

### `npm run qa:ci` が失敗してデプロイされない
- 型エラー、Biome / ESLint 違反、テスト失敗、重複コード検出などが原因で `build` ジョブが停止しています。
- ローカルで `npm run qa:ci` を実行し、`.cache/qa-last.log` または標準出力のエラー内容を確認して修正してください。

### 公開後にアセット（JS/CSS/サンプルJSON）が 404 になる
- `vite.config.ts` の `base: './'` 設定が変更されていないか確認してください。GitHub Pages のプロジェクトサイト（`/<repo>/` サブパス）では絶対パス `/assets/...` だと 404 になります。
