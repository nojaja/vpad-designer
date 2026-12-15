import { getLayerAnchor, toAbsolutePosition } from '../schema/layout.ts';
import { type LintReport, lintProject } from '../schema/linter.ts';
import type {
  ActionBinding,
  ActionType,
  ActorNode,
  ControlLayer,
  ControlNode,
  ControlType,
  UILayer,
  VPadProject,
} from '../schema/types.ts';
import { ACTION_IO_SPECS, WIDGET_BEHAVIOR_SPECS } from './specDictionaries.ts';
import { collectHiddenConditionalControlIds, generateControlsSvg } from './svgExporter.ts';

const SECTION_NONE = '（なし）';
const TABLE_SEP_3COLS = '| :--- | :--- | :--- |';
const TABLE_SEP_4COLS = '| :--- | :--- | :--- | :--- |';
const STATE_KEY_PATTERN = /\b(state|player)\.([a-zA-Z0-9_]+)/g;
const NEAR_CALL_PATTERN = /near\(\s*['"]([^'"]+)['"]\s*,\s*([0-9]+(?:\.[0-9]+)?)\s*\)/g;
const STATE_STR_CMP_PATTERN = /\bstate\.([a-zA-Z0-9_]+)\s*(?:==|!=)\s*['"]([^'"]+)['"]/g;

const ANCHOR_DEFINITIONS: ReadonlyArray<{ key: ControlLayer; label: string }> = [
  { key: 'top-left', label: '左上' },
  { key: 'top-center', label: '中央上' },
  { key: 'top-right', label: '右上' },
  { key: 'middle-left', label: '左中央' },
  { key: 'middle-center', label: '中心' },
  { key: 'middle-right', label: '右中央' },
  { key: 'left', label: '左下' },
  { key: 'center', label: '中央下' },
  { key: 'right', label: '右下' },
];

/**
 * 1. 処理名: 近接センサー要件型
 * 2. 処理概要: 条件式内の near(actorType, dist) から抽出したアクター種別と距離閾値を保持する
 * 3. 実装理由: ゲーム側実装エージェントに必要な近接判定仕様を一覧化するため
 */
interface NearRequirement {
  actorType: string;
  distancePx: number;
  controlId: string;
}

/**
 * 1. 処理名: 設計書出力オプション型
 * 2. 処理概要: バリデーション結果サマリーの付記有無と事前実行済みレポートを指定する
 * 3. 実装理由: レビュー時の確認コスト削減と再計算回避を両立するため
 */
export interface GenerateDesignSpecOptions {
  includeLintReport?: boolean;
  lintReport?: LintReport;
}

/**
 * 1. 処理名: 設計書Markdown生成
 * 2. 処理概要: VPadProject から他の開発エージェントが認識相違なく実装できる7セクション構成の設計書Markdownを生成する
 * 3. 実装理由: .vpad.json だけでは伝わりにくい座標規約・評価順序・境界条件・テスト観点を明文化するため
 *
 * @param project 出力対象の VPadProject
 * @param options 設計書生成オプション
 * @returns 生成された Markdown 文字列
 */
export function generateDesignSpecMarkdown(project: VPadProject, options: GenerateDesignSpecOptions = {}): string {
  const report = options.lintReport ?? lintProject(project);
  const sections = [`# VPad UI 設計書: ${project.meta.name}`, ''];
  sections.push(buildLintSummarySection(report, options.includeLintReport !== false));
  sections.push(
    buildOverviewSection(project),
    buildStateModelSection(project),
    buildControlsSection(project),
    buildRuntimeRulesSection(project),
    buildInterfaceRequirementsSection(project),
    buildAcceptanceCriteriaSection(project, report),
  );
  if (project.actors.length > 0) {
    sections.push(buildPreviewActorsAppendixSection(project));
  }
  sections.push(buildJsonAppendixSection(project));
  return sections.join('\n');
}

/**
 * 1. 処理名: バリデーション結果サマリー生成
 * 2. 処理概要: 静的バリデーション結果（Pass/Fail、件数、指摘一覧）を設計書冒頭向けの Markdown に整形する
 * 3. 実装理由: 設計書レビュー時に残存警告や強制出力時のエラー有無を即座に把握できるようにするため
 *
 * @param report 静的バリデーションレポート
 * @param includeDetails 指摘一覧テーブルを含めるかどうか
 * @returns サマリーMarkdown文字列
 */
function buildLintSummarySection(report: LintReport, includeDetails: boolean): string {
  const { summary, issues } = report;
  const status = summary.passed ? 'PASS' : 'FAIL';
  const lines: string[] = [
    '## 0. 静的バリデーション結果サマリー',
    '',
    `- **判定:** \`${status}\`（Error: ${summary.errorCount}件 / Warning: ${summary.warningCount}件 / Info: ${summary.infoCount}件）`,
  ];
  if (includeDetails && issues.length > 0) {
    lines.push('', '| 重要度 | ルール | 対象 | 内容 |', TABLE_SEP_4COLS);
    for (const issue of issues) {
      const target = issue.controlId ?? issue.layerId ?? '-';
      lines.push(`| \`${issue.severity}\` | \`${issue.ruleId}\` | \`${target}\` | ${issue.message} |`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * 1. 処理名: 異解像度スケーリング規約行生成ヘルパー
 * 2. 処理概要: notchPolicy に応じた実機スケーリング・safeArea・アンカー起点解決数式のMarkdown行を生成する
 * 3. 実装理由: notchPolicy:exclude 時と通常時で矛盾のない実機解決数式を第1章へ明文化するため
 *
 * @param canvas キャンバス設定
 * @returns スケーリング規約行配列
 */
function buildScalingRuleLines(canvas: VPadProject['canvas']): string[] {
  const { width, height, notchPolicy } = canvas;
  if (notchPolicy === 'exclude') {
    return [
      '- **異解像度スケーリング・ノッチ除外・`safeArea` 二重適用防止規約（`notchPolicy: "exclude"`）:**',
      `  1. OSから取得したノッチ／ディスプレイカットアウト領域 \`osNotch = { top, right, bottom, left }\` を画面外枠から差し引いた有効領域 \`usableW = realW - osNotch.left - osNotch.right\`、\`usableH = realH - osNotch.top - osNotch.bottom\` に対し、短辺基準スケールを \`scale = Math.min(usableW / ${width}, usableH / ${height})\` で算出する。`,
      '  2. `transform.x / y` には基準解像度上の `designSafeArea` 分の余白が既に含まれているため、ノッチ以外の残余セーフエリア（ホームバー等）による追加オフセットを各辺ごとに `extraSafe = Math.max(0, (osSafeArea - osNotch) - designSafeArea * scale)` として算出する（基準解像度等倍 `osNotch = 0, osSafeArea = 0` のときは `extraSafe = 0` となり第3章の絶対座標と完全一致する）。',
      '  3. 有効領域境界 `usableLeft = osNotch.left + extraSafe.left`, `usableRight = realW - osNotch.right - extraSafe.right`, `usableTop = osNotch.top + extraSafe.top`, `usableBottom = realH - osNotch.bottom - extraSafe.bottom`, `centerX = (usableLeft + usableRight) / 2`, `centerY = (usableTop + usableBottom) / 2` を算出し、実機アンカー起点 `(anchorX, anchorY)` を `top-left=(usableLeft, usableTop)`, `top-center=(centerX, usableTop)`, `top-right=(usableRight, usableTop)`, `middle-left=(usableLeft, centerY)`, `middle-center=(centerX, centerY)`, `middle-right=(usableRight, centerY)`, `left=(usableLeft, usableBottom)`, `center=(centerX, usableBottom)`, `right=(usableRight, usableBottom)` とする。',
      '  4. 部品本体は `absX = anchorX + x * scale`, `absY = anchorY + y * scale`（サイズ `r / knobR / w / h` も `* scale`）、`touchArea` 矩形は `absX = anchorX + touchArea.x * scale`, `absY = anchorY + touchArea.y * scale`, `rectW = touchArea.w * scale`, `rectH = touchArea.h * scale` へ解決する。',
    ];
  }
  return [
    '- **異解像度スケーリングと `safeArea` 二重適用防止規約:**',
    `  1. 実機画面（\`realW x realH\`）への**短辺基準スケール**を \`scale = Math.min(realW / ${width}, realH / ${height})\` で算出する。`,
    '  2. `transform.x / y` には基準解像度上の `designSafeArea` 分の余白が既に含まれているため、二重適用を防ぐ目的で、追加セーフエリアオフセットを各辺ごとに `extraSafe = Math.max(0, osSafeArea - designSafeArea * scale)` として算出する（基準解像度等倍 `osSafeArea = 0` のときは `extraSafe = 0` となり第3章の絶対座標と完全一致する）。',
    '  3. 実機アンカー起点 `(anchorX, anchorY)` を `top-left=(extraSafe.left, extraSafe.top)`, `top-center=(realW/2, extraSafe.top)`, `top-right=(realW - extraSafe.right, extraSafe.top)`, `middle-left=(extraSafe.left, realH/2)`, `middle-center=(realW/2, realH/2)`, `middle-right=(realW - extraSafe.right, realH/2)`, `left=(extraSafe.left, realH - extraSafe.bottom)`, `center=(realW/2, realH - extraSafe.bottom)`, `right=(realW - extraSafe.right, realH - extraSafe.bottom)` とする。',
    '  4. 部品本体は `absX = anchorX + x * scale`, `absY = anchorY + y * scale`（サイズ `r / knobR / w / h` も `* scale`）、`touchArea` 矩形は `absX = anchorX + touchArea.x * scale`, `absY = anchorY + touchArea.y * scale`, `rectW = touchArea.w * scale`, `rectH = touchArea.h * scale` へ解決する。',
  ];
}

/**
 * 1. 処理名: 設計ツール由来の読み替え注意書き
 * 2. 処理概要: 本設計書がバーチャルパッドUI設計ツールの出力であり、アクション名やデザインは組み込み先の既存動作・規約へ読み替える必要がある旨を示す
 * 3. 実装理由: 設計書のアクション名・配色を組み込み先の既存実装より優先して機械的に適用してしまう誤読を防ぐため
 */
const DESIGN_TOOL_NOTICE_LINES: readonly string[] = [
  '> **注意:** 本設計書は仮想コントローラー（バーチャルパッド）UI設計用のツールで作成したものです。組み込み時は以下の点に留意してください。',
  '>',
  '> - ボタン押下時のアクション名（`actions.*.type` 等）は設計ツール上の名称です。組み込み先ゲームの既存の動作・命名に合わせて設計書を読み替えてください。',
  '> - 同様に、ボタンのデザインや色合いについても、組み込み側の規約（UIガイドライン・テーマ等）があればそちらを優先してください。',
];

/**
 * 1. 処理名: セクション1（概要・座標規約）生成
 * 2. 処理概要: メタ情報・論理解像度・全アンカー起点・セーフエリア・HUD干渉禁止領域・左利き反転規約を出力する
 * 3. 実装理由: UI実装で最もズレやすい画面座標系とアンカー計算の前提を最初に確定させるため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildOverviewSection(project: VPadProject): string {
  const { meta, canvas } = project;
  const anchorLines = ANCHOR_DEFINITIONS.map(({ key, label }) => {
    const pt = getLayerAnchor(key, canvas.width, canvas.height);
    return `- \`${key}\`: \`(${pt.x}, ${pt.y})\`（${label}アンカー起点）`;
  });

  const orientationRule =
    canvas.allowOrientationSwitch === false
      ? `画面の向きは \`${canvas.orientation}\` に固定し、縦横回転を許可しない。`
      : 'layoutVariant' in project.initialState
        ? '縦画面（Portrait）切替時は `state.layoutVariant`（例: `portrait`）等の縦専用レイアウトが定義されていれば優先適用し、未定義時は現在幅基準でスケール縮小してアンカー起点へ追従配置する。'
        : '縦画面（Portrait）切替時は現在幅基準でスケール縮小してアンカー起点へ追従配置する。';

  const lines: string[] = [
    '## 1. 概要・キャンバス・座標規約',
    '',
    ...DESIGN_TOOL_NOTICE_LINES,
    '',
    `- **プロジェクトID:** \`${meta.id}\``,
    `- **概要:** ${meta.description || SECTION_NONE}`,
    `- **作成者 / タグ:** ${meta.author || '未設定'} / ${(meta.tags ?? []).join(', ') || SECTION_NONE}`,
    `- **基準論理解像度:** \`${canvas.width} x ${canvas.height}\`（向き: \`${canvas.orientation}\`）`,
    `- **縦横切替許可:** \`allowOrientationSwitch\`: \`${canvas.allowOrientationSwitch !== false}\``,
    `- **ノッチ領域の扱い:** \`notchPolicy\`: \`${canvas.notchPolicy ?? 'include'}\`（${canvas.notchPolicy === 'exclude' ? 'ノッチを除いた範囲でUIを構成' : 'ノッチを含めた範囲でUIを構成'}）`,
    `- **セーフエリア (px):** top=${canvas.safeArea.top}, right=${canvas.safeArea.right}, bottom=${canvas.safeArea.bottom}, left=${canvas.safeArea.left}`,
    '',
    '### 座標系とアンカー配置規約',
    '- 原点 `(0, 0)` は画面左上、X軸は右向き正、Y軸は下向き正とする。',
    ...anchorLines,
    '- **基準点（ピボット）と基準座標の定義:**',
    `  - \`transform.x / y\` および \`behavior.touchArea.x / y\` は、基準論理解像度（\`${canvas.width} x ${canvas.height}\`）の**画面外枠アンカー起点**（セーフエリア内側ではなく、設計マージン \`designSafeArea\` を織り込み済みの画面端・辺中央）からの相対オフセットとする。`,
    '  - 部品本体（`circle` / `rect` / `pill` 等）の `transform.x / y` は**すべて中心基準**とし、アンカー起点からの相対オフセット（`absX = anchorX + x`, `absY = anchorY + y`）が部品の幾何中心を表す（矩形・ピル等は左右端 `absX ± w/2`、上下端 `absY ± h/2`）。',
    '  - `behavior.touchArea`（`{ x, y, w, h }`）は所属アンカー起点からの**左上基準**（`absX = anchorX + touchArea.x`, `absY = anchorY + touchArea.y` が矩形の左上角、幅 `w`・高さ `h`）とする。',
    ...buildScalingRuleLines(canvas),
    '- **左利き反転規約（`state.leftHanded === true` かつ `mirrorOnLeftHanded === true`）:**',
    '  - 左右非対称ノッチを含む全端末でセーフエリア整合を保つため、**左右アンカー入替（`left⇔right`, `middle-left⇔middle-right`, `top-left⇔top-right`、中央系 `center` / `middle-center` / `top-center` は維持）＋ 相対X符号反転**を適用してから実機アンカー起点へ解決する：',
    "    - 中心基準の点（部品本体）: `x' = -x`",
    "    - 左上基準の矩形（`touchArea` 等）: `x' = -(x + w)`（`mirrorOnLeftHanded: true` のスティック部品は `touchArea` も連動して反転する）",
    `- **縦横切替規約:** ${orientationRule}`,
    '',
    '### HUD 非干渉領域（hudClearanceZones）',
  ];

  if (canvas.hudClearanceZones.length === 0) {
    lines.push(`- ${SECTION_NONE}`);
  } else {
    for (const [idx, z] of canvas.hudClearanceZones.entries()) {
      lines.push(`- Zone ${idx + 1}: \`x=${z.x}, y=${z.y}, w=${z.w}, h=${z.h}\``);
    }
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * 1. 処理名: 式文字列内変数・センサー抽出ヘルパー
 * 2. 処理概要: 条件式文字列から state.* / player.* 変数と near(...) 呼び出しを抽出してセットへ追加する
 * 3. 実装理由: collectReferencedVariables の認知的複雑度を下げ、近接判定関数の漏れを防ぐため
 *
 * @param expr 条件式文字列
 * @param vars 収集先セット
 * @returns なし
 */
function scanExpressionReferences(expr: string | undefined, vars: Set<string>): void {
  if (!expr) return;
  for (const match of expr.matchAll(STATE_KEY_PATTERN)) {
    vars.add(`${match[1]}.${match[2]}`);
  }
  for (const match of expr.matchAll(NEAR_CALL_PATTERN)) {
    vars.add(`near('${match[1]}', ${match[2]})`);
  }
}

/**
 * 1. 処理名: アクション内状態キー抽出ヘルパー
 * 2. 処理概要: ActionBinding の params.key で参照・変更される state.* キーを抽出する
 * 3. 実装理由: set_state / toggle_state / cycle_state 等が操作する状態キーを網羅するため
 *
 * @param binding 対象アクションバインディング
 * @param vars 収集先セット
 * @returns なし
 */
function scanActionStateKey(binding: ActionBinding | undefined, vars: Set<string>): void {
  const key = binding?.params?.key;
  if (typeof key === 'string' && key.length > 0) {
    vars.add(`state.${key}`);
  }
}

/**
 * 1. 処理名: 単一コントロール参照変数抽出ヘルパー
 * 2. 処理概要: コントロールの条件式・ミラー設定・アクション・メニュー項目から参照変数を収集する
 * 3. 実装理由: collectReferencedVariables の複雑度を抑え、状態変数の収集漏れをなくすため
 *
 * @param ctrl 対象コントロール
 * @param vars 収集先セット
 * @returns なし
 */
function scanControlVariableReferences(ctrl: ControlNode, vars: Set<string>): void {
  scanExpressionReferences(ctrl.visibleWhen, vars);
  for (const ov of ctrl.stateOverrides ?? []) {
    scanExpressionReferences(ov.when, vars);
  }
  if (ctrl.transform.mirrorOnLeftHanded) {
    vars.add('state.leftHanded');
  }
  for (const binding of Object.values(ctrl.actions)) {
    scanActionStateKey(binding, vars);
  }
  for (const item of ctrl.behavior?.menuItems ?? []) {
    scanActionStateKey(item.action, vars);
  }
}

/**
 * 1. 処理名: 条件式・操作内状態変数抽出ヘルパー
 * 2. 処理概要: visibleWhen・stateOverrides・左利き反転・menuItems から参照される変数・センサー名を収集する
 * 3. 実装理由: initialState に明示されていない暗黙の状態変数や近接判定も設計書へ網羅するため
 *
 * @param controls コントロール配列
 * @param layers レイヤー配列
 * @returns 抽出された変数名セット
 */
function collectReferencedVariables(controls: ControlNode[]): Set<string> {
  const vars = new Set<string>();
  for (const ctrl of controls) {
    scanControlVariableReferences(ctrl, vars);
  }
  return vars;
}

const STATE_ACTION_TYPES = new Set([
  'toggle_state',
  'set_state',
  'cycle_state',
  'toggle_vehicle',
  'toggle_build_mode',
  'toggle_stealth',
  'toggle_auto',
  'open_options_menu',
  'transition_state',
]);

/**
 * 1. 処理名: 状態変更テーブル行整形ヘルパー
 * 2. 処理概要: コントロール・トリガー名・ActionBinding から状態変更トリガー表の1行を生成する
 * 3. 実装理由: actions と menuItems の出力フォーマットを統一し重複を避けるため
 *
 * @param ctrl 対象コントロール
 * @param triggerLabel トリガー表示文字列
 * @param binding アクションバインディング
 * @returns テーブル行文字列（状態変更系でない場合は undefined）
 */
function formatStateTransitionRow(
  ctrl: ControlNode,
  triggerLabel: string,
  binding: ActionBinding | undefined,
): string | undefined {
  if (!binding || !STATE_ACTION_TYPES.has(binding.type)) return undefined;
  const paramsStr = binding.params ? JSON.stringify(binding.params) : '{}';
  return `| \`${ctrl.id}\` (${ctrl.name}) | ${triggerLabel} | \`${binding.type}\` | \`${paramsStr}\` |`;
}

/**
 * 1. 処理名: 単一コントロール状態変更抽出ヘルパー
 * 2. 処理概要: 1つのコントロールの actions および behavior.menuItems から状態変更系のアクション行を抽出する
 * 3. 実装理由: collectStateTransitions の認知的複雑度を低く保ち、メニュー項目の漏れを防ぐため
 *
 * @param ctrl 対象コントロール
 * @returns テーブル行配列
 */
function extractControlStateTransitions(ctrl: ControlNode): string[] {
  const rows: string[] = [];
  for (const [trigger, binding] of Object.entries(ctrl.actions)) {
    const row = formatStateTransitionRow(ctrl, `\`${trigger}\``, binding);
    if (row) rows.push(row);
  }
  for (const item of ctrl.behavior?.menuItems ?? []) {
    const row = formatStateTransitionRow(ctrl, `\`menuItem: ${item.id}\` (${item.label})`, item.action);
    if (row) rows.push(row);
  }
  return rows;
}

/**
 * 1. 処理名: 状態変更アクション収集ヘルパー
 * 2. 処理概要: コントロールの actions から状態フラグを操作するバインディングを抽出する
 * 3. 実装理由: どのUI操作がどの状態遷移を引き起こすかを一覧表で明示するため
 *
 * @param controls コントロール配列
 * @returns 状態変更アクション一覧
 */
function collectStateTransitions(controls: ControlNode[]): string[] {
  return controls.flatMap(extractControlStateTransitions);
}

const GAME_SSOT_ACTION_KEYS: Record<string, string> = {
  toggle_vehicle: 'inVehicle',
  toggle_pause: 'paused',
  toggle_stealth: 'stealth',
  toggle_auto: 'autoMode',
  toggle_build_mode: 'buildMode',
};

/**
 * 1. 処理名: 状態変数所有権ラベル解決ヘルパー
 * 2. 処理概要: stateMeta.owner またはUIアクション定義から状態変数の所有権（SSOT）表示ラベルを返す
 * 3. 実装理由: 第2章の初期状態表でゲーム側・UI側・外部設定のどこが真実のソースかを明示するため
 *
 * @param project プロジェクトデータ
 * @param key 状態変数キー名
 * @returns 所有権表示ラベル
 */
function resolveStateOwnerLabel(project: VPadProject, key: string): string {
  const owner = project.stateMeta?.[key]?.owner;
  if (owner === 'game') return '`game` (ゲーム側SSOT)';
  if (owner === 'external') return '`external` (外部設定)';
  if (owner === 'vpad') return '`vpad` (UI管理)';

  const bindings = project.controls.flatMap((c) => [
    ...Object.values(c.actions),
    ...(c.behavior?.menuItems ?? []).map((m) => m.action),
  ]);
  if (bindings.some((b) => b && GAME_SSOT_ACTION_KEYS[b.type] === key)) {
    return '`game` (推定: ゲーム側確定)';
  }
  if (bindings.some((b) => b?.params?.key === key)) {
    return '`vpad` (推定: UI管理)';
  }
  return '未指定';
}

/**
 * 1. 処理名: ステートマシン定義テーブル生成ヘルパー
 * 2. 処理概要: project.stateMachine の状態一覧・予約変数 state.currentState・表示レイヤーをMarkdown化する
 * 3. 実装理由: 第2章でコントローラ表示の前提となるゲーム側ステートマシン仕様をダミーアクターと分離して明文化するため
 *
 * @param project プロジェクトデータ
 * @returns ステートマシンセクション行配列
 */
function buildStateMachineLines(project: VPadProject): string[] {
  const sm = project.stateMachine;
  if (!sm || sm.states.length === 0) return [];
  const lines: string[] = [
    '',
    '### ステートマシン定義（UI表示状態）',
    `- **初期ステート:** \`${sm.initialStateId}\`（条件式からは予約変数 \`state.currentState\` で現在ステートIDを参照する。初期値: \`${sm.initialStateId}\`）`,
    '',
    '| ステートID | 名称 | 表示レイヤー |',
    TABLE_SEP_3COLS,
  ];
  for (const st of sm.states) {
    const visibleLayers = (project.layers ?? [])
      .filter((l) => !l.visibleInStates?.length || l.visibleInStates.includes(st.id))
      .map((l) => `\`${l.id}\``)
      .join(', ');
    lines.push(
      `| \`${st.id}\` | ${st.name}${st.id === sm.initialStateId ? ' (初期)' : ''} | ${visibleLayers || SECTION_NONE} |`,
    );
  }
  return lines;
}

/**
 * 1. 処理名: 条件式内文字列比較値抽出ヘルパー
 * 2. 処理概要: 式文字列中の state.<key> == '...' / != '...' から文字列リテラル候補を収集する
 * 3. 実装理由: string型状態変数の許容値域（enum）を自動推定するため
 *
 * @param expr 条件式文字列
 * @param key 対象状態キー
 * @param values 収集先セット
 * @returns なし
 */
function collectStringComparisonsForKey(expr: string | undefined, key: string, values: Set<string>): void {
  if (!expr) return;
  for (const m of expr.matchAll(STATE_STR_CMP_PATTERN)) {
    if (m[1] === key) values.add(m[2]);
  }
}

/**
 * 1. 処理名: アクション内文字列値候補収集ヘルパー
 * 2. 処理概要: cycle_state / set_state の params から指定キーの文字列候補値を収集する
 * 3. 実装理由: 条件式に現れない列挙値も含めて値域を網羅するため
 *
 * @param binding アクション定義
 * @param key 対象状態キー
 * @param values 収集先セット
 * @returns なし
 */
function collectActionStringValuesForKey(binding: ActionBinding | undefined, key: string, values: Set<string>): void {
  if (!binding || binding.params?.key !== key) return;
  if (binding.type === 'set_state' && typeof binding.params.value === 'string') {
    values.add(binding.params.value);
  }
  if (binding.type === 'cycle_state' && Array.isArray(binding.params.values)) {
    for (const v of binding.params.values) {
      if (typeof v === 'string') values.add(v);
    }
  }
}

/**
 * 1. 処理名: 単一コントロール文字列値候補収集ヘルパー
 * 2. 処理概要: コントロール内の式・アクション・メニュー項目から指定キーの文字列候補値を収集する
 * 3. 実装理由: formatStateTypeWithDomain の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl 対象コントロール
 * @param key 対象状態キー
 * @param values 収集先セット
 * @returns なし
 */
function collectControlStringValuesForKey(ctrl: ControlNode, key: string, values: Set<string>): void {
  collectStringComparisonsForKey(ctrl.visibleWhen, key, values);
  for (const ov of ctrl.stateOverrides ?? []) collectStringComparisonsForKey(ov.when, key, values);
  for (const b of Object.values(ctrl.actions)) collectActionStringValuesForKey(b, key, values);
  for (const item of ctrl.behavior?.menuItems ?? []) collectActionStringValuesForKey(item.action, key, values);
}

/**
 * 1. 処理名: 状態変数許容値域ラベル解決ヘルパー
 * 2. 処理概要: stateMeta.allowedValues または式・アクションから抽出した値域を型表示用文字列として返す
 * 3. 実装理由: 外部設定変数（layoutVariant 等）の取りうる文字列値を第2章初期状態表へ明記するため
 *
 * @param project プロジェクトデータ
 * @param key 状態キー
 * @param val 初期値
 * @returns 型および値域表示文字列
 */
function formatStateTypeWithDomain(project: VPadProject, key: string, val: unknown): string {
  const baseType = `\`${typeof val}\``;
  const metaAllowed = project.stateMeta?.[key]?.allowedValues;
  if (metaAllowed && metaAllowed.length > 0) {
    return `${baseType} (値域: ${metaAllowed.map((v) => `\`${JSON.stringify(v)}\``).join(' / ')})`;
  }
  if (typeof val !== 'string') return baseType;

  const values = new Set<string>([val]);
  for (const ctrl of project.controls) {
    collectControlStringValuesForKey(ctrl, key, values);
  }
  if (values.size <= 1) return baseType;
  return `${baseType} (値域: ${Array.from(values)
    .map((v) => `\`"${v}"\``)
    .join(' / ')})`;
}

/**
 * 1. 処理名: セクション2（状態モデル・遷移）生成
 * 2. 処理概要: 初期状態定義・所有権(SSOT)・参照変数一覧・状態遷移トリガー表を出力する
 * 3. 実装理由: 状態フラグの初期値と変更契機・状態所有権の認識齟齬を防ぐため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildStateModelSection(project: VPadProject): string {
  const referenced = collectReferencedVariables(project.controls);
  const transitions = collectStateTransitions(project.controls);
  const lines: string[] = ['## 2. 状態モデル・遷移', '', '### 初期状態（initialState）'];

  const initEntries = Object.entries(project.initialState);
  if (initEntries.length === 0) {
    lines.push(`- ${SECTION_NONE}`);
  } else {
    lines.push('| 変数キー | 型・値域 | 初期値 | 所有権 (SSOT) |');
    lines.push(TABLE_SEP_4COLS);
    for (const [key, val] of initEntries) {
      const ownerLabel = resolveStateOwnerLabel(project, key);
      const typeLabel = formatStateTypeWithDomain(project, key, val);
      lines.push(`| \`state.${key}\` | ${typeLabel} | \`${JSON.stringify(val)}\` | ${ownerLabel} |`);
    }
  }

  lines.push(...buildStateMachineLines(project));
  lines.push('', '### 条件式で参照される状態・プレイヤー変数');
  if (referenced.size === 0) {
    lines.push(`- ${SECTION_NONE}`);
  } else {
    for (const v of Array.from(referenced).sort()) {
      lines.push(`- \`${v}\``);
    }
  }

  lines.push('', '### 状態変更トリガー一覧');
  if (transitions.length === 0) {
    lines.push(`- ${SECTION_NONE}`);
  } else {
    lines.push('| 部品ID (名称) | トリガー | アクション | パラメータ |');
    lines.push(TABLE_SEP_4COLS);
    lines.push(...transitions);
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * 1. 処理名: コントロール所属レイヤー整形ヘルパー
 * 2. 処理概要: コントロールの layerId から対応する表示レイヤー名と表示条件のテキストを組み立てる
 * 3. 実装理由: 同一座標の部品がどの条件レイヤーで排他表示されるかを部品詳細で明示するため
 *
 * @param layerId 部品に設定されたレイヤーID
 * @param layers プロジェクトのレイヤー定義配列
 * @returns 整形済み表示レイヤー文字列
 */
function formatControlLayerInfo(layerId: string | undefined, layers: UILayer[]): string {
  if (!layerId) return '未指定 (常時表示)';
  const found = layers.find((l) => l.id === layerId);
  if (!found) return `\`${layerId}\` (未定義レイヤー)`;
  const condition = found.visibleInStates?.length
    ? `states: [${found.visibleInStates.map((s) => `\`${s}\``).join(', ')}]`
    : '全ステート表示';
  return `\`${found.id}\` (${found.name} / 表示: ${condition})`;
}

/**
 * 1. 処理名: 単一コントロール詳細整形ヘルパー
 * 2. 処理概要: 1つの ControlNode のジオメトリ・外観・挙動閾値・アクション・動的ルールをMarkdown化する
 * 3. 実装理由: buildControlsSection の複雑度を下げ、全プロパティを漏れなく構造化出力するため
 *
 * @param ctrl 対象コントロール
 * @param width 基準キャンバス幅
 * @param height 基準キャンバス高さ
 * @param layers プロジェクトの表示レイヤー一覧
 * @param usableArea 配置可能エリア矩形
 * @returns コントロール詳細Markdown文字列
 */
function formatControlDetail(ctrl: ControlNode, width: number, height: number, layers: UILayer[]): string {
  const anchorKey = ctrl.layer ?? 'left';
  const anchor = getLayerAnchor(anchorKey, width, height);
  const abs = toAbsolutePosition(ctrl.transform.x, ctrl.transform.y, anchorKey, width, height);
  const sizeParts = formatControlSize(ctrl);

  const lines: string[] = [
    `### ${ctrl.name} (\`${ctrl.id}\`)`,
    `- **種別 / zIndex:** \`${ctrl.type}\` / \`zIndex=${ctrl.zIndex ?? 0}\``,
    `- **配置アンカー:** \`${anchorKey}\` (起点 \`(${anchor.x}, ${anchor.y})\`)`,
    `- **表示レイヤー:** ${formatControlLayerInfo(ctrl.layerId, layers)}`,
    `- **座標:** 相対 \`(${ctrl.transform.x}, ${ctrl.transform.y})\` → 基準解像度絶対座標 \`(${abs.x}, ${abs.y})\``,
    `- **サイズ・形状:** 形状=\`${ctrl.appearance.shape ?? 'circle'}\`, ${sizeParts}, 左利き反転=\`${Boolean(ctrl.transform.mirrorOnLeftHanded)}\``,
    `- **外観:** label=\`${ctrl.appearance.label}\`${ctrl.appearance.subLabel ? `, subLabel=\`${ctrl.appearance.subLabel}\`` : ''}${ctrl.appearance.color ? `, color=\`${ctrl.appearance.color}\`` : ''}${ctrl.appearance.primary ? ', `primary=true`' : ''}`,
  ];

  if (ctrl.appearance.annotation) {
    lines.push(`- **設計注釈:** ${ctrl.appearance.annotation}`);
  }
  if (ctrl.visibleWhen) {
    lines.push(`- **表示条件 (visibleWhen):** \`${ctrl.visibleWhen}\``);
  }

  appendBehaviorLines(ctrl, lines);
  appendActionLines(ctrl, lines);
  appendOverrideLines(ctrl, lines);

  lines.push('');
  return lines.join('\n');
}

/**
 * 1. 処理名: 部品サイズ文字列表現ヘルパー
 * 2. 処理概要: ControlTransform の r / knobR / w / h を可読文字列に整形する
 * 3. 実装理由: 円形と矩形のパラメータ表記を簡潔に統一するため
 *
 * @param ctrl 対象コントロール
 * @returns サイズ文字列
 */
function formatControlSize(ctrl: ControlNode): string {
  const { r, knobR, w, h } = ctrl.transform;
  const parts: string[] = [];
  if (r !== undefined) parts.push(`r=${r}`);
  if (knobR !== undefined) parts.push(`knobR=${knobR}`);
  if (w !== undefined) parts.push(`w=${w}`);
  if (h !== undefined) parts.push(`h=${h}`);
  return parts.length > 0 ? parts.join(', ') : 'サイズ未指定';
}

/**
 * 1. 処理名: 挙動閾値行追記ヘルパー
 * 2. 処理概要: behavior オブジェクト内の定義済みプロパティを箇条書きとして追記する
 * 3. 実装理由: スティック・スライダー・ジェスチャーの判定境界値を欠落なく出力するため
 *
 * @param ctrl 対象コントロール
 * @param lines 出力行配列
 * @returns なし
 */
function appendBehaviorLines(ctrl: ControlNode, lines: string[]): void {
  if (!ctrl.behavior) return;
  const isHorizontalInv =
    ctrl.type === 'ui_inventory_slots' && (ctrl.behavior.slotLayout ?? 'horizontal') === 'horizontal';
  const entries = Object.entries(ctrl.behavior).filter(
    ([key, val]) => val !== undefined && !(isHorizontalInv && key === 'slotAngle'),
  );
  if (entries.length === 0) return;

  const formatted = entries.map(([key, val]) => `\`${key}\`: \`${JSON.stringify(val)}\``).join(', ');
  lines.push(`- **操作挙動・閾値 (behavior):** ${formatted}`);
}

/**
 * 1. 処理名: アクション結線行追記ヘルパー
 * 2. 処理概要: actions マップのトリガーと ActionBinding を箇条書きとして追記する
 * 3. 実装理由: 各イベントで発火するゲームコマンドを明確にするため
 *
 * @param ctrl 対象コントロール
 * @param lines 出力行配列
 * @returns なし
 */
function appendActionLines(ctrl: ControlNode, lines: string[]): void {
  const entries = Object.entries(ctrl.actions).filter(([, val]) => val !== undefined);
  if (entries.length === 0) return;

  lines.push('- **イベント結線 (actions):**');
  for (const [trigger, binding] of entries) {
    if (!binding) continue;
    const params = binding.params ? ` (params: \`${JSON.stringify(binding.params)}\`)` : '';
    lines.push(`  - \`${trigger}\` → \`${binding.type}\`${params}`);
  }
}

/**
 * 1. 処理名: 状態上書きルール行追記ヘルパー
 * 2. 処理概要: stateOverrides の適用順序付きリストを追記する
 * 3. 実装理由: 複数ルールが競合した場合の評価順を実装側へ正確に伝えるため
 *
 * @param ctrl 対象コントロール
 * @param lines 出力行配列
 * @returns なし
 */
function appendOverrideLines(ctrl: ControlNode, lines: string[]): void {
  const overrides = ctrl.stateOverrides ?? [];
  if (overrides.length === 0) return;

  lines.push('- **状態上書きルール (stateOverrides・上から順に適用):**');
  for (const [idx, ov] of overrides.entries()) {
    lines.push(`  ${idx + 1}. 条件 \`${ov.when}\` → \`${JSON.stringify(ov.patch)}\``);
  }
}

/**
 * 1. 処理名: 表示レイヤー一覧テーブル生成ヘルパー
 * 2. 処理概要: プロジェクト内の layers 定義と所属部品一覧をMarkdownテーブルとして生成する
 * 3. 実装理由: 排他表示されるUIグループ構成を部品詳細の前に一望できるようにするため
 *
 * @param project プロジェクトデータ
 * @returns 表示レイヤー一覧Markdown行配列
 */
function buildLayersTableLines(project: VPadProject): string[] {
  const layers = project.layers ?? [];
  const lines: string[] = ['### 表示レイヤー一覧'];
  if (layers.length === 0) {
    lines.push(`- ${SECTION_NONE}`, '');
    return lines;
  }

  lines.push('| レイヤーID | 名称 | 表示ステート (`visibleInStates`) | 所属部品 |');
  lines.push(TABLE_SEP_4COLS);
  for (const layer of layers) {
    const cond = layer.visibleInStates?.length
      ? `states: [${layer.visibleInStates.map((s) => `\`${s}\``).join(', ')}]`
      : '全ステート表示';
    const memberIds = project.controls.filter((c) => c.layerId === layer.id).map((c) => `\`${c.id}\``);
    const membersText = memberIds.length > 0 ? memberIds.join(', ') : SECTION_NONE;
    lines.push(`| \`${layer.id}\` | ${layer.name} | ${cond} | ${membersText} |`);
  }
  lines.push('');
  return lines;
}

/**
 * 1. 処理名: ステート別SVGワイヤーフレーム行生成ヘルパー
 * 2. 処理概要: stateMachine.states の全ステート（未定義時は単一図）ごとのSVGブロック行を生成する
 * 3. 実装理由: buildControlsSection の認知的複雑度を抑えつつ全ステートの配置を視覚化するため
 *
 * @param project プロジェクトデータ
 * @returns SVGセクション行配列
 */
/**
 * 1. 処理名: 単一ステートSVGワイヤーフレームブロック生成ヘルパー
 * 2. 処理概要: 指定ステートのSVG文字列と初期非表示の条件付き部品注記を生成する
 * 3. 実装理由: buildStateWireframeLines の複雑度を抑え、除外部品の注記漏れを防ぐため
 *
 * @param project プロジェクトデータ
 * @param stateId 表示対象ステートID
 * @returns SVGブロック行配列
 */
function buildSingleStateWireframeBlock(project: VPadProject, stateId?: string): string[] {
  const lines = [generateControlsSvg(project, stateId)];
  const hiddenIds = collectHiddenConditionalControlIds(project, stateId);
  if (hiddenIds.length > 0) {
    const idList = hiddenIds.map((id) => `\`${id}\``).join(', ');
    lines.push('', `> ※初期非表示の条件付き部品（${idList}）は図から除外しています。`);
  }
  lines.push('');
  return lines;
}

/**
 * 1. 処理名: ステート別SVGワイヤーフレーム行生成ヘルパー
 * 2. 処理概要: stateMachine.states の全ステート（未定義時は単一図）ごとのSVGブロック行を生成する
 * 3. 実装理由: buildControlsSection の認知的複雑度を抑えつつ全ステートの配置を視覚化するため
 *
 * @param project プロジェクトデータ
 * @returns SVGセクション行配列
 */
function buildStateWireframeLines(project: VPadProject): string[] {
  const sm = project.stateMachine;
  if (!sm || sm.states.length === 0) {
    return buildSingleStateWireframeBlock(project);
  }
  const lines: string[] = [];
  for (const st of sm.states) {
    const suffix = st.id === sm.initialStateId ? ' (初期)' : '';
    lines.push(`#### ${st.name} (\`${st.id}\`)${suffix}`, '', ...buildSingleStateWireframeBlock(project, st.id));
  }
  return lines;
}

/**
 * 1. 処理名: セクション3（UI部品インベントリ）生成
 * 2. 処理概要: 表示レイヤー一覧および全コントローラUI部品の詳細仕様を順番に出力する
 * 3. 実装理由: 各部品の配置・所属レイヤー・見た目・入力仕様を1箇所で確認可能にするため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildControlsSection(project: VPadProject): string {
  const layers = project.layers ?? [];
  const lines: string[] = [
    '## 3. UI部品インベントリ',
    '',
    '### UIレイアウト ワイヤーフレーム図 (SVG)',
    '> グリッド・サムゾーン・設計注釈・HUD・ノッチ・ダミーアクターを除いた純粋なUI構成図です。',
    '',
    ...buildStateWireframeLines(project),
    ...buildLayersTableLines(project),
  ];
  if (project.controls.length === 0) {
    lines.push(`- ${SECTION_NONE}`, '');
    return lines.join('\n');
  }

  for (const ctrl of project.controls) {
    lines.push(formatControlDetail(ctrl, project.canvas.width, project.canvas.height, layers));
  }
  return lines.join('\n');
}

/**
 * 1. 処理名: 使用中ウィジェット種別抽出ヘルパー
 * 2. 処理概要: コントロール配列から使用されているユニークな ControlType 一覧を出現順で返す
 * 3. 実装理由: 第4章に該当設計書で使用中のウィジェット標準挙動のみを出力するため
 *
 * @param controls コントロール配列
 * @returns ユニークな ControlType 配列
 */
function collectUsedWidgetTypes(controls: ControlNode[]): ControlType[] {
  const seen = new Set<ControlType>();
  const result: ControlType[] = [];
  for (const ctrl of controls) {
    if (!seen.has(ctrl.type)) {
      seen.add(ctrl.type);
      result.push(ctrl.type);
    }
  }
  return result;
}

/**
 * 1. 処理名: 使用中ウィジェット標準挙動リファレンス生成ヘルパー
 * 2. 処理概要: 使用中のウィジェット種別ごとに標準挙動・既定値・例外規定をMarkdown化する
 * 3. 実装理由: buildRuntimeRulesSection の複雑度を下げつつ、未使用ウィジェットのノイズを出力しないため
 *
 * @param controls コントロール配列
 * @returns リファレンス行配列
 */
/**
 * 1. 処理名: 照準スティックルール絞り込みヘルパー
 * 2. 処理概要: プロジェクト内で実際に使用されているオプション（outerFireThreshold / tapAutoAim / releaseFire）のみにルールを絞る
 * 3. 実装理由: 未使用オプションの記述による設計書ノイズを防ぐため
 *
 * @param rules 辞書上の全ルール配列
 * @param controls コントロール配列
 * @returns 絞り込み後のルール配列
 */
function filterAimStickRules(rules: readonly string[], controls: ControlNode[]): readonly string[] {
  const aimSticks = controls.filter((c) => c.type === 'ui_aim_stick');
  const hasOuterFire = aimSticks.some(
    (c) =>
      c.behavior?.outerFireThreshold !== undefined ||
      Boolean(c.actions.onOuterHold) ||
      (c.stateOverrides ?? []).some(
        (ov) => 'behavior.outerFireThreshold' in ov.patch || 'actions.onOuterHold' in ov.patch,
      ),
  );
  const hasTapAutoAim = aimSticks.some((c) => Boolean(c.behavior?.tapAutoAim));
  const hasReleaseFire = aimSticks.some((c) => Boolean(c.behavior?.releaseFire));
  return rules.filter((rule) => {
    if (rule.includes('outerFireThreshold') && !hasOuterFire) return false;
    if (rule.includes('tapAutoAim') && !hasTapAutoAim) return false;
    if (rule.includes('releaseFire') && !hasReleaseFire) return false;
    return true;
  });
}

/**
 * 1. 処理名: 使用中ウィジェット標準挙動リファレンス生成ヘルパー
 * 2. 処理概要: 使用中のウィジェット種別ごとに標準挙動・既定値・例外規定をMarkdown化する
 * 3. 実装理由: buildRuntimeRulesSection の複雑度を下げつつ、未使用ウィジェット・未使用オプションのノイズを出力しないため
 *
 * @param controls コントロール配列
 * @returns リファレンス行配列
 */
function buildWidgetReferenceLines(controls: ControlNode[]): string[] {
  const usedTypes = collectUsedWidgetTypes(controls);
  const lines: string[] = ['', '### 使用中ウィジェット標準挙動リファレンス'];
  if (usedTypes.length === 0) {
    lines.push(`- ${SECTION_NONE}`);
    return lines;
  }
  for (const type of usedTypes) {
    const spec = WIDGET_BEHAVIOR_SPECS[type];
    const rules = type === 'ui_aim_stick' ? filterAimStickRules(spec.rules, controls) : spec.rules;
    lines.push(`#### ${spec.title}`);
    for (const rule of rules) {
      lines.push(`- ${rule}`);
    }
  }
  return lines;
}

/**
 * 1. 処理名: ランタイム機能利用状況解析型
 * 2. 処理概要: コントロール配列から第4章で言及すべき機能フラグを保持する
 * 3. 実装理由: 未使用機能（ジェスチャー領域、キャンセルゾーン、左利き反転等）の記述を除外するため
 */
interface RuntimeFeatureFlags {
  hasMirrorOnLeftHanded: boolean;
  hasFloatingMoveStick: boolean;
  hasGestureZone: boolean;
  hasCancelCenter: boolean;
  hasCancelZone: boolean;
  hasAimOrientation: boolean;
  continuousTriggers: string[];
  hasStick: boolean;
  hasSlider: boolean;
  hasHoldButton: boolean;
}

const CONTINUOUS_TRIGGERS = ['onHold', 'onSlideHold', 'onMove', 'onOuterHold', 'onValueChange'] as const;

/**
 * 1. 処理名: 使用中継続発火トリガー収集ヘルパー
 * 2. 処理概要: コントロール配列の actions および stateOverrides から実際に結線されている継続発火イベントを抽出する
 * 3. 実装理由: プロジェクトに存在しない onValueChange 等のテンプレート文言を設計書へ出力しないため
 *
 * @param controls コントロール配列
 * @returns 使用中の継続発火イベント名配列
 */
function collectContinuousTriggers(controls: ControlNode[]): string[] {
  const used = new Set<string>();
  for (const ctrl of controls) {
    for (const trig of CONTINUOUS_TRIGGERS) {
      if (ctrl.actions[trig] || (ctrl.stateOverrides ?? []).some((ov) => `actions.${trig}` in ov.patch)) {
        used.add(trig);
      }
    }
  }
  return CONTINUOUS_TRIGGERS.filter((t) => used.has(t));
}

/**
 * 1. 処理名: 長押しボタン使用判定ヘルパー
 * 2. 処理概要: コントロール配列内に holdable または onHold を持つボタンが存在するか判定する
 * 3. 実装理由: キャンセル規約および異常系テストで長押しボタンの有無を正確に反映するため
 *
 * @param controls コントロール配列
 * @returns 長押しボタンが存在すれば true
 */
function hasHoldableButton(controls: ControlNode[]): boolean {
  return controls.some(
    (c) =>
      c.type === 'ui_button' &&
      (Boolean(c.behavior?.holdable) ||
        Boolean(c.actions.onHold) ||
        (c.stateOverrides ?? []).some((ov) => 'actions.onHold' in ov.patch || 'behavior.holdable' in ov.patch)),
  );
}

/**
 * 1. 処理名: ランタイム機能利用状況解析ヘルパー
 * 2. 処理概要: コントロール配列の type・transform・behavior・actions を走査して使用中機能フラグを返す
 * 3. 実装理由: 第4章の記述を対象プロジェクトで実際に使用している機能のみへ動的に絞るため
 *
 * @param controls コントロール配列
 * @returns 機能利用状況フラグ
 */
function analyzeRuntimeFeatures(controls: ControlNode[]): RuntimeFeatureFlags {
  return {
    hasMirrorOnLeftHanded: controls.some((c) => Boolean(c.transform.mirrorOnLeftHanded)),
    hasFloatingMoveStick: controls.some((c) => c.type === 'ui_move_stick' && Boolean(c.behavior?.floating)),
    hasGestureZone: controls.some((c) => c.type === 'ui_gesture_zone'),
    hasCancelCenter: controls.some((c) => c.behavior?.cancelMode === 'center'),
    hasCancelZone: controls.some((c) => c.behavior?.cancelMode === 'zone' || c.type === 'ui_cancel_zone'),
    hasAimOrientation: controls.some((c) => c.type === 'ui_aim_stick' || c.actions.onMove?.type === 'rotate_vision'),
    continuousTriggers: collectContinuousTriggers(controls),
    hasStick: controls.some((c) => c.type === 'ui_move_stick' || c.type === 'ui_aim_stick'),
    hasSlider: controls.some((c) => c.type === 'ui_slider'),
    hasHoldButton: hasHoldableButton(controls),
  };
}

/**
 * 1. 処理名: アクティブ入力キャンセルリセット文言生成ヘルパー
 * 2. 処理概要: 使用中のスティック・スライダー・長押しボタンに応じたキャンセル時通知文言を生成する
 * 3. 実装理由: 未使用のスライダーや長押しボタンに関する文言を第4章手順6から除外するため
 *
 * @param flags ランタイム機能利用状況フラグ
 * @returns リセット通知文言
 */
function formatActiveCancelResetClause(flags: RuntimeFeatureFlags): string {
  const parts: string[] = [];
  if (flags.hasStick && flags.hasSlider) {
    parts.push('スティック・スライダーはニュートラル値（移動量 `0` / 値 `0`）');
  } else if (flags.hasStick) {
    parts.push('スティックはニュートラル値（移動量 `0`）');
  } else if (flags.hasSlider) {
    parts.push('スライダーはニュートラル値（値 `0`）');
  }
  if (flags.hasHoldButton) {
    parts.push('ホールド中ボタンはリリース相当（継続入力停止・`onRelease` 通知）');
  }
  if (parts.length === 0) {
    return '操作中部品はニュートラル／リリース相当をゲーム側へ通知する';
  }
  return `${parts.join('、')}をゲーム側へ通知する`;
}

/**
 * 1. 処理名: ヒットテスト例外規約文言生成ヘルパー
 * 2. 処理概要: 浮遊移動スティックと全面ジェスチャー領域の使用状況に応じた例外規約文言を返す
 * 3. 実装理由: 未使用の ui_gesture_zone に関する説明を出力から除外するため
 *
 * @param flags ランタイム機能利用状況フラグ
 * @returns 例外規約行（該当なしの場合は undefined）
 */
function formatHitTestExceptionRule(flags: RuntimeFeatureFlags): string | undefined {
  const targets: string[] = [];
  if (flags.hasFloatingMoveStick) {
    targets.push('浮遊スティックの `touchArea`（`ui_move_stick` かつ `floating: true`）');
  }
  if (flags.hasGestureZone) {
    targets.push('全面ジェスチャー領域（`ui_gesture_zone`）');
  }
  if (targets.length === 0) return undefined;
  const note = flags.hasFloatingMoveStick ? '（`touchArea` 内のすべての通常部品が優先される）' : '';
  return `   3. **例外規約:** ${targets.join('および')}は、個別ボタン・インベントリスロット等の通常部品よりヒットテスト優先度を下げる${note}。`;
}

/**
 * 1. 処理名: キャンセル判定規約文言生成ヘルパー
 * 2. 処理概要: 使用されているキャンセル方式（center / zone）に応じた規約文言を返す
 * 3. 実装理由: cancelMode や ui_cancel_zone が未使用の場合に項目自体を省略するため
 *
 * @param flags ランタイム機能利用状況フラグ
 * @returns キャンセル判定規約文言（未使用時は undefined）
 */
function formatCancelRule(flags: RuntimeFeatureFlags): string | undefined {
  const parts: string[] = [];
  if (flags.hasCancelCenter) {
    parts.push(
      '`cancelMode: "center"` は一定時間経過後（`> 220ms`）にデッドゾーン内（`< 16px`）へ戻して離した場合にキャンセル',
    );
  }
  if (flags.hasCancelZone) {
    parts.push('`cancelMode: "zone"` は `ui_cancel_zone` 領域内で指を離した場合にキャンセル');
  }
  if (parts.length === 0) return undefined;
  return `**キャンセル判定規約:** ${parts.join('、')}とする。`;
}

/**
 * 1. 処理名: セクション4（ランタイム評価パイプラインと操作規約）生成
 * 2. 処理概要: 動的評価順序・条件式DSL・マルチタッチ優先順位・異常系キャンセル・使用中ウィジェット標準挙動を出力する
 * 3. 実装理由: MW非依存実装で解釈が割れる操作仕様・競合ルール・異常系挙動を、プロジェクト実態に即して明文化するため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildRuntimeRulesSection(project: VPadProject): string {
  const flags = analyzeRuntimeFeatures(project.controls);
  const rules: string[][] = [];

  const resolutionSteps = [
    '**毎フレーム／状態変更時の解決順序:**',
    '   1. 所属レイヤーの `visibleInStates`（設定時）に `state.currentState` が含まれ、かつ部品固有の `visibleWhen`（設定時）が真である場合のみ描画・ヒットテスト対象とする（いずれかを満たさない場合は除外する）。',
    '   2. 表示対象に対し `stateOverrides` を**ベース定義のコピーに対して非破壊で配列の上から順に適用**する（条件が偽に戻った属性は自動的にベース定義値へ戻る）。',
  ];
  if (flags.hasMirrorOnLeftHanded) {
    resolutionSteps.push(
      "   3. `state.leftHanded === true` かつ `mirrorOnLeftHanded === true` なら、左右アンカー入替（`left⇔right`, `middle-left⇔middle-right`, `top-left⇔top-right`、中央系 `center` / `middle-center` / `top-center` は維持）＋ 相対X符号反転（中心基準の点: `x' = -x`、左上基準の矩形: `x' = -(x + w)`）を適用する。",
    );
  }
  const scaleStepNum = flags.hasMirrorOnLeftHanded ? 4 : 3;
  const scaleFormula =
    project.canvas.notchPolicy === 'exclude'
      ? '有効領域（`usableW = realW - osNotch.left - osNotch.right`, `usableH = realH - osNotch.top - osNotch.bottom`）に対する短辺基準スケール（`scale = Math.min(usableW / W, usableH / H)`）および残余セーフエリア（`extraSafe = Math.max(0, (osSafeArea - osNotch) - designSafeArea * scale)`）'
      : '短辺基準スケール（`scale = Math.min(realW / W, realH / H)`）および追加セーフエリア（`extraSafe = Math.max(0, osSafeArea - designSafeArea * scale)`）';
  resolutionSteps.push(
    `   ${scaleStepNum}. ${scaleFormula}を用い、実機アンカー起点からスケーリング後の絶対座標（\`absX = anchorX + x * scale\`, \`absY = anchorY + y * scale\`）へ解決する。`,
  );
  rules.push(resolutionSteps);

  rules.push([
    '**ヒット判定拡張量・スワイプ／ドラッグ閾値の単位規約:** 各ウィジェット標準挙動リファレンスに記載するヒット判定拡張量・ドラッグ／スワイプ閾値等のピクセル値はすべて**基準論理解像度上の論理px**であり、実機実行時は `* scale` を乗じて判定する。',
  ]);

  const triggerList =
    flags.continuousTriggers.length > 0
      ? `（${flags.continuousTriggers.map((t) => `\`${t}\``).join(' / ')}）`
      : 'イベント';
  rules.push([
    `**フレームレート非依存性（\`dt\` 制御）と視覚表現の実装裁量:** 毎フレーム継続発火${triggerList}は入力継続中のステート通知として扱い、移動量・旋回量の積分や連射間隔はゲーム側のデルタタイム（\`dt\`）およびクールダウンで制御する。透過率（\`opacity\`）・押下アニメーション・\`primary\` / \`contextMode\` / \`active\` の具体的演出など数値を持たない視覚表現は実装先ゲームのデザインシステムに委ねる。`,
  ]);

  rules.push([
    '**条件式DSLの評価規約:** `eval()` / `new Function()` は禁止。サポート演算子は論理（`!`, `&&`, `||`）、括弧（`(...)`）、比較（`==`, `!=`, `>=`, `<=`, `>`, `<`）、変数（`state.*`・予約変数 `state.currentState`・`player.*`、未定義時は `false`）、リテラル（数値・単一/二重引用符文字列 `\'...\'` / `"..."`・`true`/`false`）、組み込み関数（`near(actorType, distancePx)`）に限定する。演算子優先順位は `!` > 比較 > `&&` > `||` とする。',
  ]);

  const hitTestSteps = [
    '**マルチタッチ・ヒットテスト順:** Pointer ID ごとに独立して押下状態を追跡し、以下の優先順位で判定する。',
    '   1. `zIndex` 降順（値が大きいほど優先）で判定する。',
    '   2. 同一 `zIndex` の場合は、コントロール配列の後ろ（描画順で手前）を優先するタイブレーク規則とする。',
  ];
  const exceptionRule = formatHitTestExceptionRule(flags);
  if (exceptionRule) hitTestSteps.push(exceptionRule);
  rules.push(hitTestSteps);

  const { externalKeys } = collectSsotStateKeys(project);
  const externalChangeClause =
    externalKeys.length > 0
      ? `外部設定状態（${externalKeys.map((k) => `\`state.${k}\``).join(' / ')}）`
      : flags.hasMirrorOnLeftHanded
        ? '`state.leftHanded`'
        : '画面向き・レイアウト設定';
  rules.push([
    `**状態遷移時のアクティブ入力キャンセル規約:** 操作中の部品が \`visibleWhen == false\` またはステート遷移（\`state.currentState\` の変化）による所属レイヤーの非表示化で非表示になった場合、あるいは ${externalChangeClause} が切り替わった場合は、即座に該当 Pointer ID の追跡を強制解除し、${formatActiveCancelResetClause(flags)}。`,
  ]);

  if (flags.hasAimOrientation) {
    rules.push([
      '**移動向きと照準向きの分離:** 移動向き（`angle`）とエイム／視界コーン向き（`aimAngle`）は独立して保持し、照準操作中に移動入力で `aimAngle` を上書きしない。',
    ]);
  }

  const cancelRule = formatCancelRule(flags);
  if (cancelRule) {
    rules.push([cancelRule]);
  }

  const numberedRules = rules.flatMap((block, idx) => [`${idx + 1}. ${block[0]}`, ...block.slice(1)]);
  return [
    '## 4. ランタイム評価パイプラインと操作規約',
    '',
    ...numberedRules,
    ...buildWidgetReferenceLines(project.controls),
    '',
  ].join('\n');
}

/**
 * 1. 処理名: 近接条件抽出ヘルパー
 * 2. 処理概要: visibleWhen と stateOverrides から near(actorType, dist) の呼び出しを収集する
 * 3. 実装理由: ゲーム側ワールドに必要な近接センサー仕様を明示するため
 *
 * @param controls コントロール配列
 * @returns 近接要件リスト
 */
function collectNearRequirements(controls: ControlNode[]): NearRequirement[] {
  const results: NearRequirement[] = [];
  const scan = (expr: string | undefined, controlId: string) => {
    if (!expr) return;
    for (const m of expr.matchAll(NEAR_CALL_PATTERN)) {
      results.push({
        actorType: m[1],
        distancePx: Number(m[2]),
        controlId,
      });
    }
  };

  for (const ctrl of controls) {
    scan(ctrl.visibleWhen, ctrl.id);
    for (const ov of ctrl.stateOverrides ?? []) {
      scan(ov.when, ctrl.id);
    }
  }
  return results;
}

/**
 * 1. 処理名: アクターフォーマットヘルパー
 * 2. 処理概要: ActorNode を Markdown テーブル行に整形する
 * 3. 実装理由: 配置アクターの初期パラメータおよびステート別表示・操作対象を付録Aで一覧確認しやすくするため
 *
 * @param actor 対象アクター
 * @returns テーブル行文字列
 */
function formatActorRow(actor: ActorNode): string {
  const propsJson = JSON.stringify(actor.props);
  const vis = actor.visibleInStates?.length ? actor.visibleInStates.map((s) => `\`${s}\``).join(', ') : '全ステート';
  const ctrl = actor.controllableInStates?.length
    ? actor.controllableInStates.map((s) => `\`${s}\``).join(', ')
    : SECTION_NONE;
  return `| \`${actor.id}\` | \`${actor.type}\` | ${actor.name} | (${actor.x}, ${actor.y}) | ${vis} | ${ctrl} | \`${propsJson}\` |`;
}

/**
 * 1. 処理名: 使用アクション種別収集ヘルパー
 * 2. 処理概要: 全コントロールに紐づけられた ActionType 名を重複なく昇順リストで返す
 * 3. 実装理由: buildActorsAndInterfaceSection の認知的複雑度を下げるため
 *
 * @param controls コントロール配列
 * @returns ソート済みアクション種別配列
 */
const ACTION_TRIGGER_TIMING_MAP: Record<string, string> = {
  onPress: '押下時1回 (`onPress`)',
  onHold: '押下中毎フレーム (`onHold`)',
  onRelease: '離上時1回 (`onRelease`)',
  onTap: '短タップ時1回 (`onTap`)',
  onMove: '操作中毎フレーム (`onMove`) + 離上時0復帰1回',
  onOuterHold: '閾値超過中毎フレーム (`onOuterHold`)',
  onAimRelease: 'ドラッグ離上時1回 (`onAimRelease`)',
  onLongHoldRelease: '長押し離上時1回 (`onLongHoldRelease`)',
  onFlick: 'フリック時1回 (`onFlick`)',
  onValueChange: '操作中毎フレーム (`onValueChange`) + 離上時 `0.0` 復帰',
  onSlideHold: '上スライド中毎フレーム (`onSlideHold`)',
  menuItem: '項目選択時1回',
};

/**
 * 1. 処理名: アクション別結線トリガー追記ヘルパー
 * 2. 処理概要: アクション種別ごとの結線トリガー集合へトリガー名を追加する
 * 3. 実装理由: collectUsedActionTriggers の複雑度を抑え、重複コードを防ぐため
 *
 * @param map 収集先マップ
 * @param actionType アクション種別
 * @param trigger トリガー名
 * @returns なし
 */
function addActionTrigger(map: Map<string, Set<string>>, actionType: string, trigger: string): void {
  const set = map.get(actionType) ?? new Set<string>();
  set.add(trigger);
  map.set(actionType, set);
}

/**
 * 1. 処理名: stateOverrides 内アクション結線収集ヘルパー
 * 2. 処理概要: stateOverrides[].patch に含まれる actions.* 上書きからアクション種別とトリガーを収集する
 * 3. 実装理由: collectUsedActionTriggers の認知的複雑度を10以下に抑えるため
 *
 * @param overrides 状態上書き配列
 * @param map 収集先マップ
 * @returns なし
 */
function collectOverrideActionTriggers(overrides: ControlNode['stateOverrides'], map: Map<string, Set<string>>): void {
  for (const ov of overrides ?? []) {
    for (const [key, val] of Object.entries(ov.patch)) {
      if (!key.startsWith('actions.') || typeof val !== 'object' || val === null || !('type' in val)) continue;
      const actionType = (val as { type: unknown }).type;
      if (typeof actionType === 'string') {
        addActionTrigger(map, actionType, key.slice('actions.'.length));
      }
    }
  }
}

/**
 * 1. 処理名: 単一コントロール内アクション結線収集ヘルパー
 * 2. 処理概要: 1つのコントロールの actions / menuItems / stateOverrides から結線トリガーを収集する
 * 3. 実装理由: collectUsedActionTriggers の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl 対象コントロール
 * @param map 収集先マップ
 * @returns なし
 */
function collectControlActionTriggers(ctrl: ControlNode, map: Map<string, Set<string>>): void {
  for (const [trigger, binding] of Object.entries(ctrl.actions)) {
    if (binding) addActionTrigger(map, binding.type, trigger);
  }
  for (const item of ctrl.behavior?.menuItems ?? []) {
    addActionTrigger(map, item.action.type, 'menuItem');
  }
  collectOverrideActionTriggers(ctrl.stateOverrides, map);
}

/**
 * 1. 処理名: 使用アクション種別・結線トリガー収集ヘルパー
 * 2. 処理概要: 全コントロールの actions / menuItems / stateOverrides から ActionType ごとの結線トリガー集合を収集する
 * 3. 実装理由: 第5章のアクション表へ設計書内で実際に結線されているトリガーのみを出力するため
 *
 * @param controls コントロール配列
 * @returns ソート済みアクション種別と結線トリガー集合のペア配列
 */
function collectUsedActionTriggers(controls: ControlNode[]): Array<[string, Set<string>]> {
  const map = new Map<string, Set<string>>();
  for (const ctrl of controls) {
    collectControlActionTriggers(ctrl, map);
  }
  return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
}

/**
 * 1. 処理名: 結線トリガー発火タイミング整形ヘルパー
 * 2. 処理概要: 実際に結線されているトリガー集合から発火タイミング文字列を組み立てる
 * 3. 実装理由: 未結線トリガーのノイズを第5章アクション表から除去するため
 *
 * @param triggers 結線トリガー集合
 * @param fallback 辞書既定タイミング
 * @returns 整形済み発火タイミング文字列
 */
function formatBoundTiming(triggers: Set<string>, fallback: string): string {
  const labels = Array.from(triggers)
    .map((t) => ACTION_TRIGGER_TIMING_MAP[t] ?? `\`${t}\``)
    .filter((v, idx, arr) => arr.indexOf(v) === idx);
  return labels.length > 0 ? labels.join(' / ') : fallback;
}

/**
 * 1. 処理名: アクションコマンドI/Oテーブル行生成ヘルパー
 * 2. 処理概要: ActionType に対応する結線済み発火タイミング・ペイロード仕様をMarkdownテーブル行に整形する
 * 3. 実装理由: buildActorsAndInterfaceSection の認知的複雑度を抑え、アクション仕様表を統一出力するため
 *
 * @param actionType アクション種別名
 * @param triggers 実際に結線されているトリガー集合
 * @returns テーブル行文字列
 */
function formatActionIOTableRow(actionType: string, triggers: Set<string>): string {
  const spec = ACTION_IO_SPECS[actionType as ActionType];
  if (!spec) {
    return `| \`${actionType}\` | ${formatBoundTiming(triggers, '定義イベント発火時')} | \`{}\` | カスタムアクション |`;
  }
  const safePayload = spec.payload.replaceAll('|', '\\|');
  const timing = formatBoundTiming(triggers, spec.timing);
  return `| \`${actionType}\` | ${timing} | ${safePayload} | ${spec.notes} |`;
}

/**
 * 1. 処理名: コントロール内ゲームSSOT状態キー収集ヘルパー
 * 2. 処理概要: コントロールの actions からゲーム側確定対象の状態キーを抽出してセットへ追加する
 * 3. 実装理由: collectSsotStateKeys の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl コントロールノード
 * @param initialState 初期状態マップ
 * @param gameSet 収集先セット
 * @returns なし
 */
function collectControlGameSsotKeys(
  ctrl: ControlNode,
  initialState: VPadProject['initialState'],
  gameSet: Set<string>,
): void {
  for (const binding of Object.values(ctrl.actions)) {
    const mapped = binding ? GAME_SSOT_ACTION_KEYS[binding.type] : undefined;
    if (mapped && mapped in initialState) {
      gameSet.add(mapped);
    }
  }
}

/**
 * 1. 処理名: ゲーム側SSOT・外部管理状態キー抽出ヘルパー
 * 2. 処理概要: ゲーム側確定対象の状態キーおよび外部設定画面管理の状態キーを抽出する
 * 3. 実装理由: 第5章のデータ供給契約へゲーム→UI方向の同期要件を網羅出力するため
 *
 * @param project プロジェクトデータ
 * @returns ゲーム側確定キー配列と外部管理キー配列
 */
function collectSsotStateKeys(project: VPadProject): { gameKeys: string[]; externalKeys: string[] } {
  const gameSet = new Set<string>();
  const externalSet = new Set<string>();

  for (const [key, meta] of Object.entries(project.stateMeta ?? {})) {
    if (!(key in project.initialState)) continue;
    if (meta.owner === 'game') gameSet.add(key);
    if (meta.owner === 'external') externalSet.add(key);
  }
  for (const ctrl of project.controls) {
    collectControlGameSsotKeys(ctrl, project.initialState, gameSet);
  }
  return { gameKeys: Array.from(gameSet).sort(), externalKeys: Array.from(externalSet).sort() };
}

/**
 * 1. 処理名: SSOT・近接センサーデータ供給契約追記ヘルパー
 * 2. 処理概要: near()・ゲーム側確定状態・外部設定同期の契約行をアイテム配列へ追記する
 * 3. 実装理由: buildGameToUiDataContractLines の認知的複雑度を10以下に抑えるため
 *
 * @param project プロジェクトデータ
 * @param nearReqs 近接センサー要件配列
 * @param items 追記先アイテム配列
 * @returns なし
 */
function appendSsotDataContractItems(project: VPadProject, nearReqs: NearRequirement[], items: string[]): void {
  if (project.stateMachine && project.stateMachine.states.length > 0) {
    const stateIds = project.stateMachine.states.map((s) => `\`${s.id}\``).join(', ');
    items.push(
      `- **ステートマシン状態同期（${stateIds}）:** UI側の表示切替はゲーム側の現在ステート（初期値: \`${project.stateMachine.initialStateId}\`）をSSOTとして参照し、\`transition_state\` 等の遷移リクエスト確定後に最新ステートIDをUIへ反映する。`,
    );
  }
  if (nearReqs.length > 0) {
    const targets = Array.from(new Set(nearReqs.map((r) => `\`near('${r.actorType}', ${r.distancePx})\``))).join(', ');
    items.push(
      `- **近接センサー判定結果（\`near\`）の供給:** ゲーム側ワールドが ${targets} の成否（\`boolean\`）を毎フレーム評価し、UIの \`visibleWhen\` / \`stateOverrides\` へ供給する。`,
    );
  }
  const { gameKeys, externalKeys } = collectSsotStateKeys(project);
  if (gameKeys.length > 0) {
    const keyList = gameKeys.map((k) => `\`state.${k}\``).join(', ');
    items.push(
      `- **ゲーム側確定状態（SSOT）のUI反映（${keyList}）:** UIからの \`toggle_vehicle\` / \`toggle_pause\` 等のリクエストに対してゲーム側が可否判定・確定した最新値を真実のソース（SSOT）としてUI状態へ即時反映する（UI単独で状態を先行確定させない）。`,
    );
  }
  if (externalKeys.length > 0) {
    const extList = externalKeys.map((k) => `\`state.${k}\``).join(', ');
    items.push(
      `- **外部設定状態の同期インターフェース（${extList}）:** ゲーム本編外のオプション画面等から変更される状態変数について、初期化時の設定値注入および設定変更時のUI状態同期インターフェース（\`setState\` 相当）を提供する。`,
    );
  }
}

/**
 * 1. 処理名: ゲーム→UI方向データ供給契約生成ヘルパー
 * 2. 処理概要: インベントリ・HUD・近接センサー・ゲーム側SSOT状態・外部設定同期の読み取り契約を出力する
 * 3. 実装理由: UI側がゲーム状態・外部設定を参照するための読み取りインターフェースとSSOTを明文化するため
 *
 * @param project プロジェクトデータ
 * @param nearReqs 近接センサー要件配列
 * @returns データ供給契約行配列
 */
function buildGameToUiDataContractLines(project: VPadProject, nearReqs: NearRequirement[]): string[] {
  const controls = project.controls;
  const lines: string[] = ['', '### ゲーム → UI 方向のデータ供給契約（SSOT同期）'];
  const items: string[] = [];

  appendSsotDataContractItems(project, nearReqs, items);

  const invControls = controls.filter((c) => c.type === 'ui_inventory_slots');
  if (invControls.length > 0) {
    const maxSlotsList = invControls.map((c) => `\`${c.id}\`: maxSlots=${c.behavior?.maxSlots ?? 6}`).join(', ');
    items.push(
      `- **\`ui_inventory_slots\` データ供給（${maxSlotsList}）:**`,
      '  - スロット配列（各要素: アイテムID・表示ラベル/アイコン・スタック数・クールダウン進捗、配列長 `<= maxSlots`）',
      '  - 選択中スロットインデックス（`selectedSlotIndex: number`、0始まり整数）',
    );
  }

  if (controls.some((c) => c.type === 'ui_hud')) {
    items.push(
      '- **`ui_hud` データ供給:** 表示種別（`hudKind`）に応じたプレイヤーHP・残弾・タイマー・ミニマップ座標等の読み取り専用状態。',
    );
  }

  const hasTemplateTokens = controls.some((c) => /\{[a-zA-Z0-9_]+\}/.test(c.appearance.subLabel ?? ''));
  if (hasTemplateTokens) {
    items.push(
      '- **動的ラベル展開用読み取り値:** `player.ammo`, `player.maxAmmo`, `player.ultCharge`, `player.weaponIdx` 等の現在値。',
    );
  }

  lines.push(...(items.length > 0 ? items : [`- ${SECTION_NONE}`]));
  return lines;
}

/**
 * 1. 処理名: セクション5（ゲーム側インターフェース要件）生成
 * 2. 処理概要: 近接センサー要件・アクションI/Oテーブル・ゲーム→UIデータ供給契約を出力する
 * 3. 実装理由: 設計ツール用プレビュー設定を除外し、本番ゲーム側で実装すべき純粋なI/F契約のみを明確化するため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildInterfaceRequirementsSection(project: VPadProject): string {
  const lines: string[] = ['## 5. ゲーム側インターフェース要件（I/F契約）'];

  const nearReqs = collectNearRequirements(project.controls);
  lines.push('', '### 必要な近接センサー要件 (`near`)');
  if (nearReqs.length > 0) {
    lines.push(
      `- **距離単位規約:** \`near(actorType, distance)\` の距離は**基準論理解像度（\`${project.canvas.width} x ${project.canvas.height}\`）上の論理px**におけるユークリッド距離とする（実ゲームのワールド座標系を用いる場合は、設計ツール基準の近接距離（例: \`105px\`）に対応するゲーム側インタラクション距離定数へマッピングして判定すること）。`,
      ...nearReqs.map(
        (r) => `- 対象 \`${r.actorType}\` との距離 \`${r.distancePx}px\` 以内判定（参照元: \`${r.controlId}\`）`,
      ),
    );
  } else {
    lines.push(`- ${SECTION_NONE}`);
  }

  const usedActions = collectUsedActionTriggers(project.controls);
  lines.push('', '### ゲーム側で実装すべきアクションコマンド');
  if (usedActions.length > 0) {
    lines.push('| コマンド名 | 発火タイミング | 引数ペイロード（型・値域・座標系） | 備考 |');
    lines.push(TABLE_SEP_4COLS);
    lines.push(...usedActions.map(([actionType, triggers]) => formatActionIOTableRow(actionType, triggers)));
  } else {
    lines.push(`- ${SECTION_NONE}`);
  }

  lines.push(...buildGameToUiDataContractLines(project, nearReqs));
  lines.push('');
  return lines.join('\n');
}

/**
 * 1. 処理名: 状態上書きパッチ変更カテゴリ抽出ヘルパー
 * 2. 処理概要: stateOverrides[].patch のキーを解析し、実際に変更される属性カテゴリ名の配列を返す
 * 3. 実装理由: 座標のみ上書きされる部品に対し「見た目・アクション」等の誤ったテスト観点を出力しないようにするため
 *
 * @param patch 上書きパッチオブジェクト
 * @returns 変更カテゴリ名配列
 */
function classifyOverridePatchCategories(patch: Record<string, unknown>): string[] {
  const keys = Object.keys(patch);
  const categories: string[] = [];
  const hasSizeKey = keys.some(
    (k) => k === 'transform.r' || k === 'transform.knobR' || k === 'transform.w' || k === 'transform.h',
  );
  const hasPosKey = keys.some((k) => k.startsWith('transform.') || k === 'layer');

  if (hasSizeKey) {
    categories.push('配置座標・サイズ');
  } else if (hasPosKey) {
    categories.push('配置座標');
  }
  if (keys.some((k) => k.startsWith('appearance.'))) categories.push('見た目・ラベル');
  if (keys.some((k) => k.startsWith('behavior.'))) categories.push('操作挙動・閾値');
  if (keys.some((k) => k.startsWith('actions.'))) categories.push('発火アクション');

  return categories.length > 0 ? categories : ['指定プロパティ'];
}

/**
 * 1. 処理名: メニュー項目受け入れ観点追記ヘルパー
 * 2. 処理概要: ui_menu_button の各メニュー項目に対する検証チェック項目を生成して追記する
 * 3. 実装理由: buildControlAcceptanceChecks の認知的複雑度を下げ、メニュー操作の検証漏れを防ぐため
 *
 * @param ctrl 対象コントロール
 * @param checks 追記先チェック項目配列
 * @returns なし
 */
function appendMenuItemAcceptanceChecks(ctrl: ControlNode, checks: string[]): void {
  if (ctrl.type !== 'ui_menu_button') return;
  for (const item of ctrl.behavior?.menuItems ?? []) {
    const targetKey = typeof item.action.params?.key === 'string' ? `（\`state.${item.action.params.key}\`）` : '';
    checks.push(
      `- [ ] \`${ctrl.id}\` メニュー項目 \`${item.id}\` (${item.label}): 選択により \`${item.action.type}\`${targetKey} が実行され、状態が正しく反映されてメニューが閉じること。`,
    );
  }
}

/**
 * 1. 処理名: 到達不能インデックス構築ヘルパー
 * 2. 処理概要: LintReport から到達不能な stateOverrides とレイヤーIDの集合を抽出する
 * 3. 実装理由: 第6章の受け入れテスト観点から到達不能項目を除外・分離するため
 *
 * @param lintReport 静的バリデーションレポート
 * @returns 到達不能オーバーライドキー集合と到達不能レイヤーID集合
 */
function buildUnreachableIndex(lintReport: LintReport): {
  unreachableOverrides: Set<string>;
  unreachableLayers: Set<string>;
} {
  const unreachableOverrides = new Set<string>();
  const unreachableLayers = new Set<string>();
  for (const issue of lintReport.issues) {
    if (issue.ruleId === 'unreachable-state-override' && issue.controlId && issue.condition) {
      unreachableOverrides.add(`${issue.controlId}::${issue.condition}`);
    }
    if (issue.ruleId === 'unreachable-layer' && issue.layerId) {
      unreachableLayers.add(issue.layerId);
    }
  }
  return { unreachableOverrides, unreachableLayers };
}

/**
 * 1. 処理名: 単一コントロール受け入れ観点生成ヘルパー
 * 2. 処理概要: 1つの ControlNode の動的ルール・閾値・メニュー項目に応じた検証チェック項目を生成する
 * 3. 実装理由: buildAcceptanceCriteriaSection の認知的複雑度を下げ、到達不能ルールを分離するため
 *
 * @param ctrl 対象コントロール
 * @param unreachableOverrides 到達不能オーバーライド集合
 * @param untestable テスト不可項目追記先配列
 * @returns チェック項目配列
 */
function buildControlAcceptanceChecks(
  ctrl: ControlNode,
  unreachableOverrides: Set<string>,
  untestable: string[],
): string[] {
  const checks: string[] = [];
  if (ctrl.visibleWhen) {
    checks.push(
      `- [ ] \`${ctrl.id}\`: 条件 \`${ctrl.visibleWhen}\` の真偽切り替わりで表示・非表示および入力可否が即時切り替わること。`,
    );
  }
  for (const ov of ctrl.stateOverrides ?? []) {
    const categories = classifyOverridePatchCategories(ov.patch);
    if (unreachableOverrides.has(`${ctrl.id}::${ov.when}`)) {
      untestable.push(
        `- ⚠️ \`${ctrl.id}\`: 条件 \`${ov.when}\`（${categories.join('・')}上書き）は到達不能のためテスト不可・データ要修正`,
      );
      continue;
    }
    checks.push(
      `- [ ] \`${ctrl.id}\`: 条件 \`${ov.when}\` 成立時に${categories.join('・')}が指定通り上書きされること。`,
    );
  }
  if (ctrl.behavior?.fullRatio !== undefined) {
    checks.push(
      `- [ ] \`${ctrl.id}\`: スライダー位置 \`fullRatio=${ctrl.behavior.fullRatio}\` 以上で100%出力（FULL状態）になること。`,
    );
  }
  if (ctrl.behavior?.cancelMode && ctrl.behavior.cancelMode !== 'none') {
    checks.push(
      `- [ ] \`${ctrl.id}\`: \`cancelMode="${ctrl.behavior.cancelMode}"\` の条件でリリースした際、発射アクションがキャンセルされること。`,
    );
  }
  appendMenuItemAcceptanceChecks(ctrl, checks);
  return checks;
}

/**
 * 1. 処理名: 単一レイヤー受け入れ観点行生成ヘルパー
 * 2. 処理概要: 全ステート有効レイヤー（部品固有 visibleWhen の有無を考慮）または部分ステート切替レイヤーのチェック項目を返す
 * 3. 実装理由: appendLayerAcceptanceChecks の認知的複雑度を10以下に抑えるため
 *
 * @param layer 対象レイヤー
 * @param controls コントロール定義配列
 * @param allStateIds 全ステートID配列
 * @returns 受け入れテスト観点行
 */
function formatLayerAcceptanceCheck(layer: UILayer, controls: ControlNode[], allStateIds: string[]): string {
  const states = layer.visibleInStates ?? [];
  const stateList = states.map((s) => `\`${s}\``).join(', ');
  const coversAllStates = allStateIds.length > 0 && allStateIds.every((id) => states.includes(id));
  if (!coversAllStates) {
    return `- [ ] レイヤー \`${layer.id}\` (${layer.name}): ステート [${stateList}] の切替に応じて所属部品の表示・非表示および入力可否が切り替わること。`;
  }
  const hasConditionalChild = controls.some((c) => c.layerId === layer.id && Boolean(c.visibleWhen));
  const detail = hasConditionalChild
    ? 'レイヤー有効状態を維持すること（各部品の表示可否は部品固有の `visibleWhen` に従う）。'
    : '表示および入力可能状態を維持すること。';
  return `- [ ] レイヤー \`${layer.id}\` (${layer.name}): 全ステート（${stateList}）を通じて${detail}`;
}

/**
 * 1. 処理名: レイヤー受け入れ観点追記ヘルパー
 * 2. 処理概要: 表示条件付きレイヤーのチェック項目（全ステート常時表示と部分ステート切替を区別）と到達不能レイヤーの分離出力を行う
 * 3. 実装理由: 全ステート表示レイヤーに対して誤った切替観点を出さないようにするため
 *
 * @param layers レイヤー定義配列
 * @param controls コントロール定義配列
 * @param allStateIds ステートマシン定義の全ステートID配列
 * @param unreachableLayers 到達不能レイヤーID集合
 * @param checks 通常チェック追記先
 * @param untestable テスト不可項目追記先
 * @returns なし
 */
function appendLayerAcceptanceChecks(
  layers: UILayer[],
  controls: ControlNode[],
  allStateIds: string[],
  unreachableLayers: Set<string>,
  checks: string[],
  untestable: string[],
): void {
  for (const layer of layers) {
    if (!layer.visibleInStates?.length) continue;
    if (unreachableLayers.has(layer.id)) {
      untestable.push(
        `- ⚠️ レイヤー \`${layer.id}\` (${layer.name}): 参照ステート [${layer.visibleInStates.join(', ')}] は到達不能のためテスト不可・データ要修正`,
      );
      continue;
    }
    checks.push(formatLayerAcceptanceCheck(layer, controls, allStateIds));
  }
}

/**
 * 1. 処理名: 操作中非表示の異常系受け入れ観点追記ヘルパー
 * 2. 処理概要: 条件付き表示が存在する場合に、使用中ウィジェット種別に応じた異常系テスト観点を追記する
 * 3. 実装理由: appendGlobalAcceptanceChecks の認知的複雑度を10以下に保ちつつ未使用種別文言を除外するため
 *
 * @param project プロジェクトデータ
 * @param checks 受け入れ観点配列
 * @returns なし
 */
function appendHiddenDuringOperationCheck(project: VPadProject, checks: string[]): void {
  const hasConditionalVisibility =
    (project.layers ?? []).some((l) => Boolean(l.visibleInStates?.length)) ||
    project.controls.some((c) => Boolean(c.visibleWhen));
  if (!hasConditionalVisibility) return;

  const flags = analyzeRuntimeFeatures(project.controls);
  const widgetNames = [
    flags.hasStick ? 'スティック' : '',
    flags.hasSlider ? 'スライダー' : '',
    flags.hasHoldButton ? '長押しボタン' : '',
  ].filter(Boolean);
  const targetText = widgetNames.length > 0 ? widgetNames.join('・') : 'UI部品';
  const resetStates = [
    flags.hasStick || flags.hasSlider ? 'ニュートラル（`0`）' : '',
    flags.hasHoldButton ? 'リリース（`onRelease`）' : '',
  ].filter(Boolean);
  const resetText = resetStates.length > 0 ? resetStates.join('／') : 'ニュートラル／リリース相当';
  checks.push(
    `- [ ] 異常系（操作中非表示）: ${targetText}の操作中に \`visibleWhen\` 条件が偽へ遷移した際、またはステート遷移（\`state.currentState\` の変化）により所属レイヤーが非表示になった際、入力が張り付かず即座に${resetText}扱いとなること。`,
  );
}

/**
 * 1. 処理名: 左利き・画面向き・異常系受け入れ観点追記ヘルパー
 * 2. 処理概要: mirrorOnLeftHanded 件数・画面向き切替可否・条件付き表示有無に応じた受け入れ観点を追記する
 * 3. 実装理由: buildAcceptanceCriteriaSection の認知的複雑度を10以下に保ちつつ動的文言を出し分けるため
 *
 * @param project プロジェクトデータ
 * @param checks 受け入れ観点配列
 * @returns なし
 */
function appendGlobalAcceptanceChecks(project: VPadProject, checks: string[]): void {
  const mirroredCount = project.controls.filter((c) => Boolean(c.transform.mirrorOnLeftHanded)).length;
  const nonMirroredCount = project.controls.length - mirroredCount;
  if (mirroredCount > 0 && nonMirroredCount > 0) {
    checks.push(
      '- [ ] `state.leftHanded=true` 切替時、`mirrorOnLeftHanded=true` の部品のみ左右反転し、`false` の部品は元の位置を維持すること。',
    );
  } else if (mirroredCount > 0) {
    checks.push(
      '- [ ] `state.leftHanded=true` 切替時、全部品（`mirrorOnLeftHanded=true`）が左右反転規約通りに反転配置されること。',
    );
  }
  if (project.canvas.allowOrientationSwitch !== false) {
    checks.push(
      '- [ ] 画面向き切替（縦／横）時、各アンカー起点への追従再配置によりレイアウト破綻や操作不能が発生しないこと。',
    );
  }
  if (project.canvas.notchPolicy === 'exclude') {
    checks.push('- [ ] 実機のノッチ／ディスプレイカットアウト領域へ部品本体および `touchArea` が侵入しないこと。');
  }
  appendHiddenDuringOperationCheck(project, checks);
}

/**
 * 1. 処理名: セクション6（受け入れテスト観点）生成
 * 2. 処理概要: プロジェクト内の動的機能・レイヤー・メニュー・画面向き・異常系に応じた検証チェックリストを自動生成する
 * 3. 実装理由: 実装担当エージェントが実装後に自己検証できる正確な基準を提供し、到達不能項目を分離するため
 *
 * @param project プロジェクトデータ
 * @param lintReport 静的バリデーションレポート
 * @returns セクションMarkdown文字列
 */
function buildAcceptanceCriteriaSection(project: VPadProject, lintReport: LintReport): string {
  const { unreachableOverrides, unreachableLayers } = buildUnreachableIndex(lintReport);
  const ignoredIds = project.controls.filter((c) => c.ignoreHudClearance).map((c) => `\`${c.id}\``);
  const hudCheckLine =
    ignoredIds.length > 0
      ? `- [ ] 基準解像度 \`${project.canvas.width}x${project.canvas.height}\` で全部品がアンカー起点規約通りに配置され、${ignoredIds.join('、')} を除く全部品が \`hudClearanceZones\` と重ならないこと。`
      : `- [ ] 基準解像度 \`${project.canvas.width}x${project.canvas.height}\` で全部品がアンカー起点規約通りに配置され、\`hudClearanceZones\` と重ならないこと。`;

  const checks: string[] = [hudCheckLine];
  const untestable: string[] = [];

  if (project.stateMachine && project.stateMachine.states.length > 0) {
    checks.push(
      `- [ ] ステートマシン遷移: 各状態（${project.stateMachine.states.map((s) => `\`${s.id}\``).join(', ')}）への切替時、レイヤーの \`visibleInStates\` に応じてUI表示が切り替わること。`,
    );
  }

  const allStateIds = (project.stateMachine?.states ?? []).map((s) => s.id);
  appendLayerAcceptanceChecks(
    project.layers ?? [],
    project.controls,
    allStateIds,
    unreachableLayers,
    checks,
    untestable,
  );
  checks.push(...project.controls.flatMap((c) => buildControlAcceptanceChecks(c, unreachableOverrides, untestable)));
  appendGlobalAcceptanceChecks(project, checks);

  const lines = ['## 6. 受け入れテスト観点', '', ...checks];
  if (untestable.length > 0) {
    lines.push('', '### ⚠️ 到達不能のためテスト不可（データ要修正）', ...untestable);
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * 1. 処理名: 付録A（プレビュー／シミュレータ設定）生成
 * 2. 処理概要: .vpad.json の actors 配列を設計ツール動作確認用の参考情報として出力する
 * 3. 実装理由: 本番ゲーム側I/F要件（第5章）と設計ツール上のプレビュー用テストデータを明確に分離するため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildPreviewActorsAppendixSection(project: VPadProject): string {
  const lines: string[] = [
    '## 7. 付録A: 設計ツール用プレビュー／シミュレータ設定（参考）',
    '',
    '> **注記:** 本セクションの内容は設計ツール上の動作確認用データであり、本番ゲーム側の必須実装要件ではありません。',
    '',
    '### 配置アクター一覧（参考）',
    '| ID | 種別 | 名称 | 初期座標 | 表示ステート | 操作対象ステート | プロパティ |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
    ...project.actors.map(formatActorRow),
    '',
  ];
  const boundControls = project.controls.filter((c) => Boolean(c.targetActorId));
  if (boundControls.length > 0) {
    lines.push(
      '### プレビュー用コントロール→アクターバインド（参考）',
      '| 部品ID | 名称 | 対象アクターID |',
      TABLE_SEP_3COLS,
      ...boundControls.map((c) => `| \`${c.id}\` | ${c.name} | \`${c.targetActorId}\` |`),
      '',
    );
  }
  return lines.join('\n');
}

/**
 * 1. 処理名: 付録JSONセクション生成
 * 2. 処理概要: 検証および機械可読参照用の .vpad.json 全文をコードブロックとして出力する
 * 3. 実装理由: 設計書単体で人間・AI双方への完全な情報伝達を完結させるため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildJsonAppendixSection(project: VPadProject): string {
  const heading = project.actors.length > 0 ? '## 8. 付録B（.vpad.json）' : '## 7. 付録（.vpad.json）';
  return [heading, '', '```json', JSON.stringify(project, null, 2), '```', ''].join('\n');
}
