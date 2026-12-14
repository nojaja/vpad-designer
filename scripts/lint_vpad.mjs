import fs from 'node:fs';
import path from 'node:path';
import { lintProject } from '../src/schema/linter.ts';
import { validateProject } from '../src/schema/validator.ts';

/**
 * 1. 処理名: VPad Lint CLI エントリポイント
 * 2. 処理概要: 指定された .vpad.json ファイルを読み込み、スキーマ検証と静的Lintを実行して結果を出力する
 * 3. 実装理由: エディタを開かずにコマンドラインから設計データの整合性とエラーを検証できるようにするため
 *
 * @returns なし
 */
function main() {
  const args = process.argv.slice(2);
  const jsonFlag = args.includes('--json');
  const targets = args.filter((a) => !a.startsWith('--'));

  if (targets.length === 0) {
    console.error('Usage: npm run lint:vpad -- <path-to.vpad.json> [--json]');
    process.exit(2);
  }

  let hasFailure = false;
  for (const target of targets) {
    const absPath = path.resolve(target);
    if (!fs.existsSync(absPath)) {
      console.error(`[ERROR] File not found: ${absPath}`);
      hasFailure = true;
      continue;
    }

    const raw = JSON.parse(fs.readFileSync(absPath, 'utf-8'));
    const validation = validateProject(raw);
    if (!validation.ok) {
      console.error(`[SCHEMA FAIL] ${absPath}`);
      for (const err of validation.errors) {
        console.error(`  - ${err}`);
      }
      hasFailure = true;
      continue;
    }

    const report = lintProject(validation.project);
    if (jsonFlag) {
      console.log(JSON.stringify({ file: absPath, ...report }, null, 2));
    } else {
      printHumanReport(absPath, report);
    }
    if (!report.summary.passed) {
      hasFailure = true;
    }
  }

  process.exit(hasFailure ? 1 : 0);
}

/**
 * 1. 処理名: CLI人間可読レポート出力
 * 2. 処理概要: LintReport のサマリーと各指摘事項（重要度・ルールID・対象・メッセージ・ヒント）を標準出力へ整形表示する
 * 3. 実装理由: 修正対象と原因をCLI上で即座に把握できるようにするため
 *
 * @param filePath 対象ファイルパス
 * @param report 静的バリデーションレポート
 * @returns なし
 */
function printHumanReport(filePath, report) {
  const { summary, issues } = report;
  const status = summary.passed ? 'PASS' : 'FAIL';
  console.log(
    `[${status}] ${filePath} (Error: ${summary.errorCount}, Warning: ${summary.warningCount}, Info: ${summary.infoCount})`,
  );
  for (const issue of issues) {
    const target = issue.controlId ?? issue.layerId ?? '-';
    const cond = issue.condition ? ` [${issue.condition}]` : '';
    console.log(`  [${issue.severity.toUpperCase()}] (${issue.ruleId}) target=${target}${cond}`);
    console.log(`    ${issue.message}`);
    console.log(`    ヒント: ${issue.hint}`);
  }
}

main();
