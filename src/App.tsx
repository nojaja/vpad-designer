/**
 * 1. 処理名: ルートアプリケーションコンポーネント
 * 2. 処理概要: Phase 1 時点の最小エントリポイント（Phase 2/3 で Editor と Client を分岐する）
 * 3. 実装理由: Vite ビルドと品質ゲート検証を可能にするため最小構成を定義する
 *
 * @returns アプリケーションのJSX要素
 */
export function App() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-100">
      <div className="rounded-lg border border-slate-800 bg-slate-900 px-6 py-4 text-center">
        <h1 className="text-lg font-semibold">VPad Designer</h1>
        <p className="mt-1 text-sm text-slate-400">Phase 1 Core Runtime &amp; 12 Samples Ready</p>
      </div>
    </main>
  );
}
