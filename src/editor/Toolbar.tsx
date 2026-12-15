import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '../components/LanguageSwitcher.tsx';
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

/**
 * 1. 処理名: 表示切替キー型
 * 2. 処理概要: ツールバー上の表示オプションボタンに割り当てる翻訳キーの組を定義する
 * 3. 実装理由: 動的キー組み立てを避け型安全に表示オプションを翻訳するため
 */
type DisplayToggleEntry = {
  key: keyof EditorDisplayOptions;
  labelKey:
    | 'toolbar.toggleGrid'
    | 'toolbar.toggleThumbZone'
    | 'toolbar.toggleAnnotations'
    | 'toolbar.toggleHud'
    | 'toolbar.toggleSafeArea';
  titleKey?: 'toolbar.toggleHudTitle' | 'toolbar.toggleSafeAreaTitle';
};

const DISPLAY_TOGGLES: DisplayToggleEntry[] = [
  { key: 'showGrid', labelKey: 'toolbar.toggleGrid' },
  { key: 'showThumbZone', labelKey: 'toolbar.toggleThumbZone' },
  { key: 'showAnnotations', labelKey: 'toolbar.toggleAnnotations' },
  { key: 'showHud', labelKey: 'toolbar.toggleHud', titleKey: 'toolbar.toggleHudTitle' },
  { key: 'showSafeArea', labelKey: 'toolbar.toggleSafeArea', titleKey: 'toolbar.toggleSafeAreaTitle' },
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
  const { t } = useTranslation();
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
    setToast(
      res.ok
        ? { key: 'toast.saved', params: { fileName: res.fileName ?? 'project.vpad.json' } }
        : { key: 'toast.saveCancelled', params: { error: res.error ?? '' } },
    );
  };

  const performExportSpec = async (includeLintReport: boolean, report: LintReport) => {
    const markdown = generateDesignSpecMarkdown(draftDocument, { includeLintReport, lintReport: report });
    const res = await exportDesignSpecToFile(draftDocument, markdown);
    setLintModal(null);
    setToast(
      res.ok
        ? { key: 'toast.specExported', params: { fileName: res.fileName ?? 'vpad-spec.md' } }
        : { key: 'toast.specExportCancelled', params: { error: res.error ?? '' } },
    );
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
      setToast({ key: 'toast.loaded', params: { name: res.fileName ?? res.project.meta.name } });
    } else if (res.error) {
      setToast({ key: 'toast.loadError', params: { error: res.error } });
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
        setToast({ key: 'toast.sampleLoaded', params: { name: valid.project.meta.name } });
      } else {
        setToast({ key: 'toast.sampleValidationError', params: { error: valid.errors[0] ?? 'Invalid' } });
      }
    } catch (err) {
      setToast({ key: 'toast.sampleFetchError', params: { error: err instanceof Error ? err.message : 'Error' } });
    }
  };

  const btnBase = 'whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-medium transition-colors';
  const btnDisabled = 'cursor-not-allowed bg-slate-800/40 text-slate-600';
  const btnDefault = 'bg-slate-800 text-slate-200 hover:bg-slate-700';

  return (
    <header className="relative z-20 flex h-12 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 px-3">
      <div className="flex items-center gap-2">
        <span className="mr-2 whitespace-nowrap text-sm font-bold tracking-tight text-slate-100">
          {t('common.appName')}
        </span>
        <button
          type="button"
          disabled={isRunning}
          onClick={selectCanvas}
          title={t('toolbar.selectTitle')}
          className={`${btnBase} ${isRunning ? btnDisabled : 'bg-blue-600 text-white'}`}
        >
          {t('toolbar.select')}
        </button>

        <button
          type="button"
          disabled={isRunning || !canUndo}
          onClick={undo}
          title={t('toolbar.undoTitle')}
          className={`${btnBase} ${isRunning || !canUndo ? btnDisabled : btnDefault}`}
        >
          {t('toolbar.undo')}
        </button>

        <button
          type="button"
          disabled={isRunning || !canRedo}
          onClick={redo}
          title={t('toolbar.redoTitle')}
          className={`${btnBase} ${isRunning || !canRedo ? btnDisabled : btnDefault}`}
        >
          {t('toolbar.redo')}
        </button>

        <div className="mx-1 h-5 w-px bg-slate-700" />

        {DISPLAY_TOGGLES.map((item) => {
          const active = displayOptions[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => toggleDisplayOption(item.key)}
              title={item.titleKey ? t(item.titleKey) : t(item.labelKey)}
              className={`${btnBase} ${active ? 'bg-slate-700 text-sky-300 ring-1 ring-sky-500/50' : 'bg-slate-800 text-slate-400 hover:text-slate-200'}`}
            >
              {t(item.labelKey)}
            </button>
          );
        })}

        <div className="mx-1 h-5 w-px bg-slate-700" />

        <button
          type="button"
          onClick={() => void handleSave(false)}
          title={t('toolbar.saveTitle')}
          className={`${btnBase} ${btnDefault}`}
        >
          {t('toolbar.save')}
        </button>

        <button
          type="button"
          onClick={() => void handleSave(true)}
          title={t('toolbar.saveAsTitle')}
          className={`${btnBase} ${btnDefault}`}
        >
          {t('toolbar.saveAs')}
        </button>

        <button
          type="button"
          onClick={handleInspectLint}
          title={t('toolbar.lintTitle')}
          className={`${btnBase} ${btnDefault}`}
        >
          {t('toolbar.lint')}
        </button>

        <button
          type="button"
          onClick={() => void handleExportSpec()}
          title={t('toolbar.exportSpecTitle')}
          className={`${btnBase} ${btnDefault}`}
        >
          {t('toolbar.exportSpec')}
        </button>

        <div className="relative">
          <button
            type="button"
            disabled={isRunning}
            onClick={() => setOpenMenuVisible((v) => !v)}
            className={`${btnBase} ${isRunning ? btnDisabled : btnDefault}`}
          >
            {t('toolbar.openMenu')}
          </button>
          {openMenuVisible && !isRunning && (
            <div className="absolute left-0 top-10 z-50 w-72 rounded-md border border-slate-700 bg-slate-900 p-1.5 shadow-xl">
              <button
                type="button"
                onClick={() => void handleOpenLocal()}
                className="w-full rounded px-2.5 py-1.5 text-left text-xs font-semibold text-sky-300 hover:bg-slate-800"
              >
                {t('toolbar.openLocalFile')}
              </button>
              <div className="my-1 border-t border-slate-800" />
              <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                {t('toolbar.samplesHeading')}
              </div>
              <div className="max-h-64 overflow-y-auto">
                {SAMPLE_CATALOG.map((sample) => (
                  <button
                    key={sample.file}
                    type="button"
                    onClick={() => void handleLoadSample(sample.file)}
                    className="w-full truncate rounded px-2.5 py-1.5 text-left text-xs text-slate-200 hover:bg-slate-800"
                  >
                    {t(sample.labelKey)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <LanguageSwitcher />
        <button
          type="button"
          onClick={isRunning ? stopRun : startRun}
          className={`${btnBase} font-semibold text-white ${isRunning ? 'bg-red-600 hover:bg-red-500' : 'bg-emerald-600 hover:bg-emerald-500'}`}
        >
          {isRunning ? t('toolbar.stop') : t('toolbar.run')}
        </button>
        <button
          type="button"
          onClick={onOpenShareModal}
          className={`${btnBase} flex items-center gap-1.5 bg-slate-800 text-slate-100 hover:bg-slate-700`}
        >
          {isRoomActive && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
          <span>
            {connectedPeerCount > 0 ? t('toolbar.shareWithCount', { count: connectedPeerCount }) : t('toolbar.share')}
          </span>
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
