import { useEffect, useState } from 'react';
import { CanvasViewport } from './editor/CanvasViewport.tsx';
import { LayerPanel } from './editor/LayerPanel.tsx';
import { PropertyPanel } from './editor/PropertyPanel.tsx';
import { useEditorStore } from './editor/store/editorStore.ts';
import { Toolbar } from './editor/Toolbar.tsx';

/**
 * 1. 処理名: ルートアプリケーションコンポーネント
 * 2. 処理概要: 4ペインエディタ画面（Toolbar / LayerPanel / CanvasViewport / PropertyPanel）とトースト通知を構成する
 * 3. 実装理由: PCエディタモードの統合レイアウトを提供するため（Phase 3でClient分岐を追加）
 *
 * @returns JSX要素
 */
export function App() {
  const [shareOpen, setShareOpen] = useState(false);
  const toastMessage = useEditorStore((s) => s.toastMessage);
  const setToast = useEditorStore((s) => s.setToast);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toastMessage, setToast]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      <Toolbar connectedPeerCount={0} isRoomActive={false} onOpenShareModal={() => setShareOpen(true)} />
      <div className="flex min-h-0 flex-1">
        <LayerPanel />
        <CanvasViewport />
        <PropertyPanel />
      </div>

      {toastMessage && (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-md border border-slate-700 bg-slate-900 px-4 py-2 text-xs text-slate-100 shadow-lg">
          {toastMessage}
        </div>
      )}

      {shareOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="w-96 rounded-lg border border-slate-700 bg-slate-900 p-5 text-sm shadow-2xl">
            <h2 className="font-semibold text-slate-100">スマホ実機共有 (Phase 3 で実装)</h2>
            <p className="mt-2 text-xs text-slate-400">
              WebRTC + trystero + QRコード同期モーダルは次の Phase 3 で接続されます。
            </p>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setShareOpen(false)}
                className="rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
