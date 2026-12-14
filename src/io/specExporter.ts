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

const SECTION_NONE = '（なし）';
const TABLE_SEP_4COLS = '| :--- | :--- | :--- | :--- |';
const STATE_KEY_PATTERN = /\b(state|player)\.([a-zA-Z0-9_]+)/g;
const NEAR_CALL_PATTERN = /near\(\s*['"]([^'"]+)['"]\s*,\s*([0-9]+(?:\.[0-9]+)?)\s*\)/g;

const ANCHOR_DEFINITIONS: ReadonlyArray<{ key: ControlLayer; label: string }> = [
  { key: 'top-left', label: '左上' },
  { key: 'top-center', label: '中央上' },
  { key: 'top-right', label: '右上' },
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
  const sections = [`# VPad UI 設計書: ${project.meta.name}`, ''];
  if (options.includeLintReport) {
    const report = options.lintReport ?? lintProject(project);
    sections.push(buildLintSummarySection(report));
  }
  sections.push(
    buildOverviewSection(project),
    buildStateModelSection(project),
    buildControlsSection(project),
    buildRuntimeRulesSection(project),
    buildActorsAndInterfaceSection(project),
    buildAcceptanceCriteriaSection(project),
    buildAppendixSection(project),
  );
  return sections.join('\n');
}

/**
 * 1. 処理名: バリデーション結果サマリー生成
 * 2. 処理概要: 静的バリデーション結果（Pass/Fail、件数、指摘一覧）を設計書冒頭向けの Markdown に整形する
 * 3. 実装理由: 設計書レビュー時に残存警告や強制出力時のエラー有無を即座に把握できるようにするため
 *
 * @param report 静的バリデーションレポート
 * @returns サマリーMarkdown文字列
 */
function buildLintSummarySection(report: LintReport): string {
  const { summary, issues } = report;
  const status = summary.passed ? 'PASS' : 'FAIL';
  const lines: string[] = [
    '## 0. 静的バリデーション結果サマリー',
    '',
    `- **判定:** \`${status}\`（Error: ${summary.errorCount}件 / Warning: ${summary.warningCount}件 / Info: ${summary.infoCount}件）`,
  ];
  if (issues.length > 0) {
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
    canvas.allowOrientationSwitch !== false
      ? '縦画面（Portrait）切替時は `state.layoutVariant`（例: `portrait`）等の縦専用レイアウトが定義されていれば優先適用し、未定義時は現在幅基準でスケール縮小してアンカー起点へ追従配置する。'
      : `画面の向きは \`${canvas.orientation}\` に固定し、縦横回転を許可しない。`;

  const lines: string[] = [
    '## 1. 概要・キャンバス・座標規約',
    '',
    `- **プロジェクトID:** \`${meta.id}\``,
    `- **概要:** ${meta.description || SECTION_NONE}`,
    `- **作成者 / タグ:** ${meta.author || '未設定'} / ${(meta.tags ?? []).join(', ') || SECTION_NONE}`,
    `- **基準論理解像度:** \`${canvas.width} x ${canvas.height}\`（向き: \`${canvas.orientation}\`）`,
    `- **縦横切替許可:** \`allowOrientationSwitch\`: \`${canvas.allowOrientationSwitch !== false}\``,
    `- **セーフエリア (px):** top=${canvas.safeArea.top}, right=${canvas.safeArea.right}, bottom=${canvas.safeArea.bottom}, left=${canvas.safeArea.left}`,
    '',
    '### 座標系とアンカー配置規約',
    '- 原点 `(0, 0)` は画面左上、X軸は右向き正、Y軸は下向き正とする。',
    ...anchorLines,
    '- **基準点（ピボット）規約:**',
    '  - 部品本体（`circle` / `rect` / `pill` 等）の `transform.x / y` は**すべて中心基準**とし、所属アンカー起点からの相対オフセット（`absX = anchorX + x`, `absY = anchorY + y`）が部品の幾何中心を表す（矩形・ピル等は左右端 `absX ± w/2`、上下端 `absY ± h/2`）。',
    '  - `behavior.touchArea`（`{ x, y, w, h }`）は所属アンカー起点からの**左上基準**（`absX = anchorX + touchArea.x`, `absY = anchorY + touchArea.y` が矩形の左上角、幅 `w`・高さ `h`）とする。',
    '- **左利き反転式（`state.leftHanded === true` かつ `mirrorOnLeftHanded === true`）:**',
    '  - 中心基準の点（部品本体）: `absX = W - absX`',
    '  - 左上基準の矩形（`touchArea` 等）: `absX = W - (absX + w)`（`mirrorOnLeftHanded: true` のスティック部品は `touchArea` も連動して反転する）',
    '- **異解像度スケーリングと `safeArea` 適用規約:**',
    `  - 実機画面（\`realW x realH\`）へは基準論理解像度（\`${canvas.width} x ${canvas.height}\`）からの**短辺基準スケール**（\`scale = Math.min(realW / ${canvas.width}, realH / ${canvas.height})\`）で部品サイズ・相対オフセットをスケーリングし、各アンカー起点を実機画面端・辺中央へ追従配置する。`,
    '  - `safeArea` は設計時の最小マージン（論理px）であり、実機実行時は OS 取得のノッチ／ホームバー領域（`osSafeArea`）との最大値 `max(designSafeArea, osSafeArea)` を各辺アンカー起点へのオフセット（左 `+left`, 右 `-right`, 上 `+top`, 下 `-bottom`）として加算適用する。',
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
function collectReferencedVariables(controls: ControlNode[], layers: VPadProject['layers'] = []): Set<string> {
  const vars = new Set<string>();
  for (const layer of layers ?? []) {
    scanExpressionReferences(layer.visibleWhen, vars);
  }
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

/**
 * 1. 処理名: セクション2（状態モデル・遷移）生成
 * 2. 処理概要: 初期状態定義・参照変数一覧・状態遷移トリガー表を出力する
 * 3. 実装理由: 状態フラグの初期値と変更契機の認識齟齬を防ぐため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildStateModelSection(project: VPadProject): string {
  const referenced = collectReferencedVariables(project.controls, project.layers);
  const transitions = collectStateTransitions(project.controls);
  const lines: string[] = ['## 2. 状態モデル・遷移', '', '### 初期状態（initialState）'];

  const initEntries = Object.entries(project.initialState);
  if (initEntries.length === 0) {
    lines.push(`- ${SECTION_NONE}`);
  } else {
    lines.push('| 変数キー | 型 | 初期値 |');
    lines.push('| :--- | :--- | :--- |');
    for (const [key, val] of initEntries) {
      lines.push(`| \`state.${key}\` | \`${typeof val}\` | \`${JSON.stringify(val)}\` |`);
    }
  }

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
  const condition = found.visibleWhen ? `\`${found.visibleWhen}\`` : '常時表示';
  return `\`${found.id}\` (${found.name} / 条件: ${condition})`;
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
  if (ctrl.targetActorId) {
    lines.push(`- **対象アクターID:** \`${ctrl.targetActorId}\``);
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
  const entries = Object.entries(ctrl.behavior).filter(([, val]) => val !== undefined);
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

  lines.push('| レイヤーID | 名称 | 表示条件 (`visibleWhen`) | 所属部品 |');
  lines.push(TABLE_SEP_4COLS);
  for (const layer of layers) {
    const cond = layer.visibleWhen ? `\`${layer.visibleWhen}\`` : '常時表示';
    const memberIds = project.controls.filter((c) => c.layerId === layer.id).map((c) => `\`${c.id}\``);
    const membersText = memberIds.length > 0 ? memberIds.join(', ') : SECTION_NONE;
    lines.push(`| \`${layer.id}\` | ${layer.name} | ${cond} | ${membersText} |`);
  }
  lines.push('');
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
  const lines: string[] = ['## 3. UI部品インベントリ', '', ...buildLayersTableLines(project)];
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
function buildWidgetReferenceLines(controls: ControlNode[]): string[] {
  const usedTypes = collectUsedWidgetTypes(controls);
  const lines: string[] = ['', '### 使用中ウィジェット標準挙動リファレンス'];
  if (usedTypes.length === 0) {
    lines.push(`- ${SECTION_NONE}`);
    return lines;
  }
  for (const type of usedTypes) {
    const spec = WIDGET_BEHAVIOR_SPECS[type];
    lines.push(`#### ${spec.title}`);
    for (const rule of spec.rules) {
      lines.push(`- ${rule}`);
    }
  }
  return lines;
}

/**
 * 1. 処理名: セクション4（ランタイム評価パイプラインと操作規約）生成
 * 2. 処理概要: 動的評価順序・条件式DSL・マルチタッチ優先順位・異常系キャンセル・使用中ウィジェット標準挙動を出力する
 * 3. 実装理由: MW非依存実装で解釈が割れる操作仕様・競合ルール・異常系挙動を明文化するため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildRuntimeRulesSection(project: VPadProject): string {
  return [
    '## 4. ランタイム評価パイプラインと操作規約',
    '',
    '1. **毎フレーム／状態変更時の解決順序:**',
    '   1. 所属する表示レイヤーおよび部品固有の `visibleWhen` を評価し、偽の場合は描画・ヒットテスト対象から除外する。',
    '   2. 表示対象に対し `stateOverrides` を**ベース定義のコピーに対して非破壊で配列の上から順に適用**する（条件が偽に戻った属性は自動的にベース定義値へ戻る）。',
    '   3. 所属アンカー起点（`top-left` / `top-center` / `top-right` / `left` / `center` / `right`）から絶対座標へ解決する。',
    '   4. `state.leftHanded === true` かつ `mirrorOnLeftHanded === true` なら左右ミラー反転を適用する。',
    '2. **条件式DSLの評価規約:** `eval()` / `new Function()` は禁止。サポート演算子は論理（`!`, `&&`, `||`, `(...)`）、比較（`==`, `!=`, `>=`, `<=`, `>`, `<`）、変数（`state.*`, `player.*`、未定義時は `false`）、リテラル（数値・文字列・`true`/`false`）、組み込み関数（`near(actorType, distancePx)`）に限定する。',
    '3. **マルチタッチ・ヒットテスト順:** Pointer ID ごとに独立して押下状態を追跡し、以下の優先順位で判定する。',
    '   1. `zIndex` 降順（値が大きいほど優先）で判定する。',
    '   2. 同一 `zIndex` の場合は、コントロール配列の後ろ（描画順で手前）を優先するタイブレーク規則とする。',
    '   3. **例外規約:** 浮遊スティックの `touchArea`（`ui_move_stick` かつ `floating: true`）および全面ジェスチャー領域（`ui_gesture_zone`）は、個別ボタン等の通常部品よりヒットテスト優先度を下げる（`touchArea` 内に個別ボタンがあっても押下可能とする）。',
    '4. **状態遷移時のアクティブ入力キャンセル規約:** 操作中の部品が状態遷移により非表示（`visibleWhen == false`）になった場合、または `state.leftHanded` / `state.layoutVariant` が切り替わった場合は、即座に該当 Pointer ID の追跡を強制解除し、スティック・スライダーはニュートラル値（移動量 `0` / 値 `0`）、ホールド中ボタンはリリース相当（継続入力停止・`onRelease` 通知）をゲーム側へ通知する。',
    '5. **移動向きと照準向きの分離:** 移動向き（`angle`）とエイム／視界コーン向き（`aimAngle`）は独立して保持し、照準操作中に移動入力で `aimAngle` を上書きしない。',
    '6. **キャンセル判定規約:** `cancelMode: "center"` は一定時間経過後（`> 220ms`）にデッドゾーン内（`< 16px`）へ戻して離した場合にキャンセル、`cancelMode: "zone"` は `ui_cancel_zone` 領域内で指を離した場合にキャンセルとする。',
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
 * 3. 実装理由: 配置アクターの初期パラメータを一覧確認しやすくするため
 *
 * @param actor 対象アクター
 * @returns テーブル行文字列
 */
function formatActorRow(actor: ActorNode): string {
  const propsJson = JSON.stringify(actor.props);
  return `| \`${actor.id}\` | \`${actor.type}\` | ${actor.name} | (${actor.x}, ${actor.y}) | \`${propsJson}\` |`;
}

/**
 * 1. 処理名: 使用アクション種別収集ヘルパー
 * 2. 処理概要: 全コントロールに紐づけられた ActionType 名を重複なく昇順リストで返す
 * 3. 実装理由: buildActorsAndInterfaceSection の認知的複雑度を下げるため
 *
 * @param controls コントロール配列
 * @returns ソート済みアクション種別配列
 */
function collectUsedActionTypes(controls: ControlNode[]): string[] {
  const used = new Set<string>();
  for (const ctrl of controls) {
    for (const binding of Object.values(ctrl.actions)) {
      if (binding) used.add(binding.type);
    }
    for (const item of ctrl.behavior?.menuItems ?? []) {
      used.add(item.action.type);
    }
  }
  return Array.from(used).sort();
}

/**
 * 1. 処理名: アクションコマンドI/Oテーブル行生成ヘルパー
 * 2. 処理概要: ActionType に対応する発火タイミング・ペイロード仕様をMarkdownテーブル行に整形する
 * 3. 実装理由: buildActorsAndInterfaceSection の認知的複雑度を抑え、アクション仕様表を統一出力するため
 *
 * @param actionType アクション種別名
 * @returns テーブル行文字列
 */
function formatActionIOTableRow(actionType: string): string {
  const spec = ACTION_IO_SPECS[actionType as ActionType];
  if (!spec) {
    return `| \`${actionType}\` | 定義イベント発火時 | \`{}\` | カスタムアクション |`;
  }
  return `| \`${actionType}\` | ${spec.timing} | ${spec.payload} | ${spec.notes} |`;
}

/**
 * 1. 処理名: ゲーム→UI方向データ供給契約生成ヘルパー
 * 2. 処理概要: インベントリスロット等のデータ表示系ウィジェットや動的ラベルに必要な読み取り契約を出力する
 * 3. 実装理由: UI側がゲーム状態を参照するための読み取りインターフェースを明文化するため
 *
 * @param controls コントロール配列
 * @returns データ供給契約行配列
 */
function buildGameToUiDataContractLines(controls: ControlNode[]): string[] {
  const lines: string[] = ['', '### ゲーム → UI 方向のデータ供給契約'];
  const items: string[] = [];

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
 * 1. 処理名: セクション5（対象アクター・I/F要件）生成
 * 2. 処理概要: 配置アクター・近接センサー要件・アクションI/Oテーブル・ゲーム→UIデータ供給契約を出力する
 * 3. 実装理由: UI側とゲームロジック側の双方向インターフェースを曖昧さなく接続するため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildActorsAndInterfaceSection(project: VPadProject): string {
  const lines: string[] = ['## 5. 対象アクター・ゲーム側インターフェース要件', '', '### 配置アクター一覧'];

  if (project.actors.length === 0) {
    lines.push(`- ${SECTION_NONE}`);
  } else {
    lines.push('| ID | 種別 | 名称 | 初期座標 | プロパティ |');
    lines.push('| :--- | :--- | :--- | :--- | :--- |');
    lines.push(...project.actors.map(formatActorRow));
  }

  const nearReqs = collectNearRequirements(project.controls);
  lines.push('', '### 必要な近接センサー要件 (`near`)');
  if (nearReqs.length > 0) {
    lines.push(
      `- **距離単位規約:** \`near(actorType, distance)\` の距離は**基準論理解像度（\`${project.canvas.width} x ${project.canvas.height}\`）上の論理px**におけるユークリッド距離とする（ワールド座標系を用いる場合は論理px相当へ換算して判定すること）。`,
      ...nearReqs.map(
        (r) => `- 対象 \`${r.actorType}\` との距離 \`${r.distancePx}px\` 以内判定（参照元: \`${r.controlId}\`）`,
      ),
    );
  } else {
    lines.push(`- ${SECTION_NONE}`);
  }

  const usedActions = collectUsedActionTypes(project.controls);
  lines.push('', '### ゲーム側で実装すべきアクションコマンド');
  if (usedActions.length > 0) {
    lines.push('| コマンド名 | 発火タイミング | 引数ペイロード（型・値域・座標系） | 備考 |');
    lines.push(TABLE_SEP_4COLS);
    lines.push(...usedActions.map(formatActionIOTableRow));
  } else {
    lines.push(`- ${SECTION_NONE}`);
  }

  lines.push(...buildGameToUiDataContractLines(project.controls));
  lines.push('');
  return lines.join('\n');
}

/**
 * 1. 処理名: 単一コントロール受け入れ観点生成ヘルパー
 * 2. 処理概要: 1つの ControlNode の動的ルール・閾値に応じた検証チェック項目を生成する
 * 3. 実装理由: buildAcceptanceCriteriaSection の認知的複雑度を下げるため
 *
 * @param ctrl 対象コントロール
 * @returns チェック項目配列
 */
function buildControlAcceptanceChecks(ctrl: ControlNode): string[] {
  const checks: string[] = [];
  if (ctrl.visibleWhen) {
    checks.push(
      `- [ ] \`${ctrl.id}\`: 条件 \`${ctrl.visibleWhen}\` の真偽切り替わりで表示・非表示および入力可否が即時切り替わること。`,
    );
  }
  if ((ctrl.stateOverrides ?? []).length > 0) {
    checks.push(
      `- [ ] \`${ctrl.id}\`: \`stateOverrides\` の条件成立時に見た目・ラベル・アクションが指定通り上書きされること。`,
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
  return checks;
}

/**
 * 1. 処理名: セクション6（受け入れテスト観点）生成
 * 2. 処理概要: プロジェクト内の動的機能・閾値設定に応じた検証チェックリストを自動生成する
 * 3. 実装理由: 実装担当エージェントが実装後に自己検証できる基準を提供するため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildAcceptanceCriteriaSection(project: VPadProject): string {
  const ignoredIds = project.controls.filter((c) => c.ignoreHudClearance).map((c) => `\`${c.id}\``);
  const hudCheckLine =
    ignoredIds.length > 0
      ? `- [ ] 基準解像度 \`${project.canvas.width}x${project.canvas.height}\` で全部品がアンカー起点規約通りに配置され、${ignoredIds.join('、')} を除く全部品が \`hudClearanceZones\` と重ならないこと。`
      : `- [ ] 基準解像度 \`${project.canvas.width}x${project.canvas.height}\` で全部品がアンカー起点規約通りに配置され、\`hudClearanceZones\` と重ならないこと。`;

  const checks: string[] = [hudCheckLine, ...project.controls.flatMap(buildControlAcceptanceChecks)];

  if (project.controls.some((c) => c.transform.mirrorOnLeftHanded)) {
    checks.push(
      '- [ ] `state.leftHanded=true` 切替時、`mirrorOnLeftHanded=true` の部品のみ左右反転し、`false` の部品は元の位置を維持すること。',
    );
  }

  return ['## 6. 受け入れテスト観点', '', ...checks, ''].join('\n');
}

/**
 * 1. 処理名: セクション7（付録JSON）生成
 * 2. 処理概要: 検証および機械可読参照用の .vpad.json 全文をコードブロックとして出力する
 * 3. 実装理由: 設計書単体で人間・AI双方への完全な情報伝達を完結させるため
 *
 * @param project プロジェクトデータ
 * @returns セクションMarkdown文字列
 */
function buildAppendixSection(project: VPadProject): string {
  return ['## 7. 付録（.vpad.json）', '', '```json', JSON.stringify(project, null, 2), '```', ''].join('\n');
}
