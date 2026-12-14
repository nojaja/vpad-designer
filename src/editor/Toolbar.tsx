import { useState } from 'react';
import { exportDesignSpecToFile, openProjectFromFile, resetFileHandle, saveProjectToFile } from '../io/fileAccess.ts';
import { generateDesignSpecMarkdown } from '../io/specExporter.ts';
import { type LintReport, lintProject } from '../schema/linter.ts';
import { validateProject } from '../schema/validator.ts';
import { LintModal } from './LintModal.tsx';
import { SAMPLE_CATALOG } from './samplesCatalog.ts';
import { type EditorDisplayOptions, useEditorStore } from './store/editorStore.ts';

/**
 * 1. 処理名: Toolbar プロパティ型
 * 2. 処理概要: 共有モーダル開閉コールバックと接続中クライアント数を定義する
 * 3. 実装理由: WebRTC 同期状態とツールバーの「共有」バッジを疎結合に連携するため
 */
export interface ToolbarProps {
  connectedPeerCount: number;
  isRoomActive: boolean;
  onOpenShareModal: () => void;
}

const DISPLAY_TOGGLES: Array<{ key: keyof EditorDisplayOptions; label: string; title?: string }> = [
  { key: 'showGrid', label: 'グリッド' },
  { key: 'showThumbZone', label: 'サムゾーン' },
  { key: 'showAnnotations', label: '設計注釈' },
  { key: 'showHud', label: 'HUD', title: 'Game HUD 表示切替' },
  { key: 'showSafeArea', label: 'Safe Area', title: 'Safe Area / Safe Area Insets / ノッチ表示切替' },
];

/**
 * 1. 処理名: エディタ上部ツールバーコンポーネント
 * 2. 処理概要: 必須9項目（選択・グリッド・サムゾーン・設計注釈・HUD・保存・開く・実行/停止・共有）を提供する
 * 3. 実装理由: docs/specs/editor-ui.md のツールバー仕様を欠損なく実装するため
 *
 * @param props ツールバープロパティ
 * @returns JSX要素
 */
export function Toolbar(props: ToolbarProps) {
  const { connectedPeerCount, isRoomActive, onOpenShareModal } = props;
  const [openMenuVisible, setOpenMenuVisible] = useState(false);
  const [lintModal, setLintModal] = useState<{ open: boolean; mode: 'inspect' | 'export'; report: LintReport } | null>(
    null,
  );

  const isRunning = useEditorStore((s) => s.isRunning);
  const displayOptions = useEditorStore((s) => s.displayOptions);
  const draftDocument = useEditorStore((s) => s.draftDocument);
  const toggleDisplayOption = useEditorStore((s) => s.toggleDisplayOption);
  const loadProject = useEditorStore((s) => s.loadProject);
  const startRun = useEditorStore((s) => s.startRun);
  const stopRun = useEditorStore((s) => s.stopRun);
  const setToast = useEditorStore((s) => s.setToast);
  const selectCanvas = useEditorStore((s) => s.selectCanvas);
  const selectItem = useEditorStore((s) => s.selectItem);
  const canUndo = useEditorStore((s) => s.past.length > 0);
  const canRedo = useEditorStore((s) => s.future.length > 0);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);

  const handleSave = async (forceSaveAs: boolean) => {
    const res = await saveProjectToFile(draftDocument, forceSaveAs);
    setToast(res.ok ? `保存完了: ${res.fileName ?? 'project.vpad.json'}` : `保存中断: ${res.error ?? ''}`);
  };

  const performExportSpec = async (includeLintReport: boolean, report: LintReport) => {
    const markdown = generateDesignSpecMarkdown(draftDocument, { includeLintReport, lintReport: report });
    const res = await exportDesignSpecToFile(draftDocument, markdown);
    setLintModal(null);
    setToast(res.ok ? `設計書出力完了: ${res.fileName ?? 'vpad-spec.md'}` : `設計書出力中断: ${res.error ?? ''}`);
  };

  const handleInspectLint = () => {
    const report = lintProject(draftDocument);
    setLintModal({ open: true, mode: 'inspect', report });
  };

  const handleExportSpec = async () => {
    const report = lintProject(draftDocument);
    if (report.issues.length > 0) {
      setLintModal({ open: true, mode: 'export', report });
      return;
    }
    await performExportSpec(true, report);
  };

  const handleOpenLocal = async () => {
    setOpenMenuVisible(false);
    const res = await openProjectFromFile();
    if (res.ok && res.project) {
      loadProject(res.project);
      setToast(`読込完了: ${res.fileName ?? res.project.meta.name}`);
    } else if (res.error) {
      setToast(`読込エラー: ${res.error}`);
    }
  };

  const handleLoadSample = async (file: string) => {
    setOpenMenuVisible(false);
    try {
      const response = await fetch(`./samples/${file}`);
      const json = (await response.json()) as unknown;
      const valid = validateProject(json);
      if (valid.ok) {
        resetFileHandle();
        loadProject(valid.project);
        setToast(`サンプル読込: ${valid.project.meta.name}`);
      } else {
        setToast(`サンプル検証エラー: ${valid.errors[0] ?? 'Invalid'}`);
      }
    } catch (err) {
      setToast(`サンプル取得失敗: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const btnBase = 'rounded px-2.5 py-1.5 text-xs font-medium transition-colors';
  const btnDisabled = 'cursor-not-allowed bg-slate-800/40 text-slate-600';
  const btnDefault = 'bg-slate-800 text-slate-200 hover:bg-slate-700';

  return (
    <header className="relative z-20 flex h-12 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 px-3">
      <div className="flex items-center gap-2">
        <span className="mr-2 text-sm font-bold tracking-tight text-slate-100">VPad Designer</span>
        <button
          type="button"
          disabled={isRunning}
          onClick={selectCanvas}
          title="選択ツール (V)"
          className={`${btnBase} ${isRunning ? btnDisabled : 'bg-blue-600 text-white'}`}
        >
          選択
        </button>

        <button
          type="button"
          disabled={isRunning || !canUndo}
          onClick={undo}
          title="元に戻す (Ctrl+Z)"
          className={`${btnBase} ${isRunning || !canUndo ? btnDisabled : btnDefault}`}
        >
          ↶ 戻す
        </button>

        <button
          type="button"
          disabled={isRunning || !canRedo}
          onClick={redo}
          title="やり直す (Ctrl+Shift+Z / Ctrl+Y)"
          className={`${btnBase} ${isRunning || !canRedo ? btnDisabled : btnDefault}`}
        >
          ↷ やり直す
        </button>

        <div className="mx-1 h-5 w-px bg-slate-700" />

        {DISPLAY_TOGGLES.map((item) => {
          const active = displayOptions[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => toggleDisplayOption(item.key)}
              title={item.title ?? item.label}
              className={`${btnBase} ${active ? 'bg-slate-700 text-sky-300 ring-1 ring-sky-500/50' : 'bg-slate-800 text-slate-400 hover:text-slate-200'}`}
            >
              {item.label}
            </button>
          );
        })}

        <div className="mx-1 h-5 w-px bg-slate-700" />

        <button
          type="button"
          onClick={() => void handleSave(false)}
          title="上書き保存 (Ctrl+S)"
          className={`${btnBase} ${btnDefault}`}
        >
          上書き
        </button>

        <button
          type="button"
          onClick={() => void handleSave(true)}
          title="名前を付けて保存"
          className={`${btnBase} ${btnDefault}`}
        >
          別名保存
        </button>

        <button
          type="button"
          onClick={handleInspectLint}
          title="設計データの静的バリデーション (Lint) を実行"
          className={`${btnBase} ${btnDefault}`}
        >
          検証
        </button>

        <button
          type="button"
          onClick={() => void handleExportSpec()}
          title="開発エージェント向け設計書を出力 (.md)"
          className={`${btnBase} ${btnDefault}`}
        >
          設計書
        </button>

        <div className="relative">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setOpenMenuVisible((v) => !v)}
            className={`${btnBase} ${isRunning ? btnDisabled : btnDefault}`}
          >
            開く ▾
          </button>
          {openMenuVisible && !isRunning && (
            <div className="absolute left-0 top-10 z-50 w-72 rounded-md border border-slate-700 bg-slate-900 p-1.5 shadow-xl">
              <button
                type="button"
                onClick={() => void handleOpenLocal()}
                className="w-full rounded px-2.5 py-1.5 text-left text-xs font-semibold text-sky-300 hover:bg-slate-800"
              >
                ローカルファイルを開く (.vpad.json)...
              </button>
              <div className="my-1 border-t border-slate-800" />
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                サンプル12種から開く
              </div>
              <div className="max-h-64 overflow-y-auto">
                {SAMPLE_CATALOG.map((sample) => (
                  <button
                    key={sample.file}
                    type="button"
                    onClick={() => void handleLoadSample(sample.file)}
                    className="w-full truncate rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={isRunning ? stopRun : startRun}
          className={`${btnBase} font-semibold text-white ${isRunning ? 'bg-red-600 hover:bg-red-500' : 'bg-emerald-600 hover:bg-emerald-500'}`}
        >
          {isRunning ? '■ 停止' : '▶ 実行'}
        </button>
        <button
          type="button"
          onClick={onOpenShareModal}
          className={`${btnBase} flex items-center gap-1.5 bg-slate-800 text-slate-100 hover:bg-slate-700`}
        >
          {isRoomActive && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
          <span>共有{connectedPeerCount > 0 ? ` (${connectedPeerCount})` : ''}</span>
        </button>
      </div>

      {lintModal && (
        <LintModal
          open={lintModal.open}
          mode={lintModal.mode}
          report={lintModal.report}
          onClose={() => setLintModal(null)}
          onSelectControl={(id) => selectItem('control', id)}
          onExportSpec={(includeLintReport) => void performExportSpec(includeLintReport, lintModal.report)}
        />
      )}
    </header>
  );
}
