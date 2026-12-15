import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LintIssue, LintReport, LintSeverity } from '../schema/linter.ts';

/**
 * 1. 処理名: LintModal プロパティ型
 * 2. 処理概要: バリデーション結果モーダルの表示状態・レポート・出力コールバックを定義する
 * 3. 実装理由: ツールバーからの通常検証と設計書エクスポート時確認を共通モーダルで扱うため
 */
export interface LintModalProps {
  open: boolean;
  mode: 'inspect' | 'export';
  report: LintReport;
  onClose: () => void;
  onSelectControl: (controlId: string) => void;
  onExportSpec: (includeLintReport: boolean) => void;
}

const SEVERITY_BADGE_MAP: Record<LintSeverity, string> = {
  error: 'bg-red-500/20 text-red-300 border-red-500/40',
  warning: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  info: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
};

/**
 * 1. 処理名: LintIssueCard プロパティ型
 * 2. 処理概要: 指摘カードコンポーネントへ渡す指摘項目と部品選択コールバックを定義する
 * 3. 実装理由: props のインラインオブジェクト型展開による JSDoc 検証エラーを回避するため
 */
interface LintIssueCardProps {
  issue: LintIssue;
  onSelectControl: (id: string) => void;
}

/**
 * 1. 処理名: Lint指摘カードコンポーネント
 * 2. 処理概要: 単一の LintIssue（重要度・ルールID・対象・条件・修正ヒント）を描画する
 * 3. 実装理由: LintModal の認知的複雑度を10以下に抑え見やすく一覧表示するため
 *
 * @param props 指摘項目と部品選択コールバック
 * @returns JSX要素
 */
function LintIssueCard(props: LintIssueCardProps) {
  const { issue, onSelectControl } = props;
  const { t } = useTranslation();
  return (
    <div className="rounded border border-slate-700/80 bg-slate-800/60 p-3 text-xs">
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <span
          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${SEVERITY_BADGE_MAP[issue.severity]}`}
        >
          {issue.severity}
        </span>
        <span className="font-mono text-[11px] text-slate-300">{issue.ruleId}</span>
        {issue.controlId && (
          <button
            type="button"
            onClick={() => onSelectControl(issue.controlId ?? '')}
            className="rounded bg-slate-700 px-1.5 py-0.5 font-mono text-[11px] text-sky-300 hover:bg-slate-600"
          >
            {issue.controlId}
          </button>
        )}
        {issue.relatedControlIds?.map((relId) => (
          <button
            key={relId}
            type="button"
            onClick={() => onSelectControl(relId)}
            className="rounded bg-slate-700 px-1.5 py-0.5 font-mono text-[11px] text-sky-300 hover:bg-slate-600"
          >
            {relId}
          </button>
        ))}
        {issue.condition && (
          <span className="font-mono text-[10px] text-slate-400">
            {t('lintModal.conditionLabel', { condition: issue.condition })}
          </span>
        )}
      </div>
      <div className="text-slate-100">{issue.message}</div>
      <div className="mt-1 text-[11px] text-emerald-300/90">{t('lintModal.hintLabel', { hint: issue.hint })}</div>
    </div>
  );
}

/**
 * 1. 処理名: LintExportFooter プロパティ型
 * 2. 処理概要: エクスポートフッターコンポーネントへ渡す出力制御プロパティを定義する
 * 3. 実装理由: props の構造を型定義として明確化し JSDoc 規約に準拠するため
 */
interface LintExportFooterProps {
  hasErrors: boolean;
  includeReport: boolean;
  onToggleInclude: (checked: boolean) => void;
  onClose: () => void;
  onExportSpec: (includeLintReport: boolean) => void;
}

/**
 * 1. 処理名: エクスポートフッター操作コンポーネント
 * 2. 処理概要: 設計書出力モード時にエラーブロック・強制出力・サマリー付記オプションを提供する
 * 3. 実装理由: LintModal の分岐を分離しコードの可読性を保つため
 *
 * @param props エラー有無・サマリー付記状態・各種コールバック
 * @returns JSX要素
 */
function LintExportFooter(props: LintExportFooterProps) {
  const { hasErrors, includeReport, onToggleInclude, onClose, onExportSpec } = props;
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-3">
      <label className="flex items-center gap-2 text-xs text-slate-300">
        <input type="checkbox" checked={includeReport} onChange={(e) => onToggleInclude(e.target.checked)} />
        <span>{t('lintModal.includeReportLabel')}</span>
      </label>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onClose}
          className="rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-700"
        >
          {t('common.cancel')}
        </button>
        {hasErrors ? (
          <button
            type="button"
            onClick={() => onExportSpec(includeReport)}
            className="rounded bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
          >
            {t('lintModal.forceExportWithErrors')}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onExportSpec(includeReport)}
            className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            {t('lintModal.exportSpec')}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * 1. 処理名: 静的バリデーション結果モーダルコンポーネント
 * 2. 処理概要: lintProject の結果一覧と修正ヒントを表示し、設計書出力の継続・強制判断を行う
 * 3. 実装理由: 設計矛盾を視覚的に確認して修正または納得の上で設計書を出力できるようにするため
 *
 * @param props モーダルプロパティ
 * @returns JSX要素または null
 */
export function LintModal(props: LintModalProps) {
  const { open, mode, report, onClose, onSelectControl, onExportSpec } = props;
  const { t } = useTranslation();
  const [includeReport, setIncludeReport] = useState(true);
  if (!open) return null;

  const { summary, issues } = report;
  const hasErrors = summary.errorCount > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-lg border border-slate-700 bg-slate-900 p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2">
          <div>
            <h2 className="text-sm font-bold text-slate-100">
              {mode === 'export' ? t('lintModal.exportTitle') : t('lintModal.inspectTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {t('lintModal.summary', {
                errorCount: summary.errorCount,
                warningCount: summary.warningCount,
                infoCount: summary.infoCount,
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            ✕
          </button>
        </div>

        <div className="mb-3 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {issues.length === 0 ? (
            <div className="rounded border border-emerald-500/30 bg-emerald-500/10 p-4 text-center text-xs text-emerald-300">
              {t('lintModal.passMessage')}
            </div>
          ) : (
            issues.map((issue) => (
              <LintIssueCard
                key={`${issue.ruleId}-${issue.controlId ?? 'global'}-${issue.condition ?? ''}-${issue.message}`}
                issue={issue}
                onSelectControl={(id) => {
                  onSelectControl(id);
                  onClose();
                }}
              />
            ))
          )}
        </div>

        {mode === 'export' ? (
          <LintExportFooter
            hasErrors={hasErrors}
            includeReport={includeReport}
            onToggleInclude={setIncludeReport}
            onClose={onClose}
            onExportSpec={onExportSpec}
          />
        ) : (
          <div className="flex justify-end border-t border-slate-800 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              {t('common.close')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
