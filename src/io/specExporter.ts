import { i18n, type SupportedLocale } from '../i18n/index.ts';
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
import { getActionIOSpec, getWidgetBehaviorSpec, type SpecTranslator } from './specDictionaries.ts';
import { collectHiddenConditionalControlIds, generateControlsSvg } from './svgExporter.ts';

const KEY_SPEC_NONE = 'spec.doc.none' as const;
const TABLE_SEP_3COLS = '| :--- | :--- | :--- |';
const TABLE_SEP_4COLS = '| :--- | :--- | :--- | :--- |';
const STATE_KEY_PATTERN = /\b(state|player)\.([a-zA-Z0-9_]+)/g;
const NEAR_CALL_PATTERN = /near\(\s*['"]([^'"]+)['"]\s*,\s*([0-9]+(?:\.[0-9]+)?)\s*\)/g;
const STATE_STR_CMP_PATTERN = /\bstate\.([a-zA-Z0-9_]+)\s*(?:==|!=)\s*['"]([^'"]+)['"]/g;

let activeSpecT: SpecTranslator = i18n.t;

/**
 * 1. 処理名: 設計書翻訳関数取得ヘルパー
 * 2. 処理概要: 現在の設計書生成コンテキストに設定された固定ロケール翻訳関数を返す
 * 3. 実装理由: options.locale 指定および現在の UI 言語設定に追従して設計書文言を出力するため
 *
 * @returns 翻訳関数
 */
function getSpecT(): SpecTranslator {
  return activeSpecT;
}

const ANCHOR_KEY_DEFINITIONS: ReadonlyArray<{
  key: ControlLayer;
  labelKey: `spec.doc.anchors.${ControlLayer}`;
}> = [
  { key: 'top-left', labelKey: 'spec.doc.anchors.top-left' },
  { key: 'top-center', labelKey: 'spec.doc.anchors.top-center' },
  { key: 'top-right', labelKey: 'spec.doc.anchors.top-right' },
  { key: 'middle-left', labelKey: 'spec.doc.anchors.middle-left' },
  { key: 'middle-center', labelKey: 'spec.doc.anchors.middle-center' },
  { key: 'middle-right', labelKey: 'spec.doc.anchors.middle-right' },
  { key: 'left', labelKey: 'spec.doc.anchors.left' },
  { key: 'center', labelKey: 'spec.doc.anchors.center' },
  { key: 'right', labelKey: 'spec.doc.anchors.right' },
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
  locale?: SupportedLocale;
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
  const prevT = activeSpecT;
  activeSpecT = options.locale ? i18n.getFixedT(options.locale) : i18n.t;
  try {
    const st = getSpecT();
    const report = options.lintReport ?? lintProject(project, { locale: options.locale });
    const sections = [st('spec.doc.title', { name: project.meta.name }), ''];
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
  } finally {
    activeSpecT = prevT;
  }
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
  const st = getSpecT();
  const { summary, issues } = report;
  const status = summary.passed ? 'PASS' : 'FAIL';
  const lines: string[] = [
    st('spec.doc.lint.heading'),
    '',
    st('spec.doc.lint.resultLine', {
      status,
      errorCount: summary.errorCount,
      warningCount: summary.warningCount,
      infoCount: summary.infoCount,
    }),
  ];
  if (includeDetails && issues.length > 0) {
    lines.push('', st('spec.doc.lint.tableHeader'), TABLE_SEP_4COLS);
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
  const st = getSpecT();
  const { width, height, notchPolicy } = canvas;
  if (notchPolicy === 'exclude') {
    return [
      st('spec.doc.overview.scalingExcludeTitle'),
      st('spec.doc.overview.scalingExclude1', { width, height }),
      st('spec.doc.overview.scalingExclude2'),
      st('spec.doc.overview.scalingExclude3'),
      st('spec.doc.overview.scalingExclude4'),
    ];
  }
  return [
    st('spec.doc.overview.scalingIncludeTitle'),
    st('spec.doc.overview.scalingInclude1', { width, height }),
    st('spec.doc.overview.scalingInclude2'),
    st('spec.doc.overview.scalingInclude3'),
    st('spec.doc.overview.scalingExclude4'),
  ];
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
  const st = getSpecT();
  const noneLabel = st(KEY_SPEC_NONE);
  const { meta, canvas } = project;
  const anchorLines = ANCHOR_KEY_DEFINITIONS.map(({ key, labelKey }) => {
    const pt = getLayerAnchor(key, canvas.width, canvas.height);
    return st('spec.doc.overview.anchorLine', { key, x: pt.x, y: pt.y, label: st(labelKey) });
  });

  const orientationRule =
    canvas.allowOrientationSwitch === false
      ? st('spec.doc.overview.orientationFixed', { orientation: canvas.orientation })
      : 'layoutVariant' in project.initialState
        ? st('spec.doc.overview.orientationVariant')
        : st('spec.doc.overview.orientationFollow');

  const lines: string[] = [
    st('spec.doc.overview.heading'),
    '',
    st('spec.doc.overview.notice0'),
    '>',
    st('spec.doc.overview.notice1'),
    st('spec.doc.overview.notice2'),
    '',
    st('spec.doc.overview.projectId', { id: meta.id }),
    st('spec.doc.overview.description', { description: meta.description || noneLabel }),
    st('spec.doc.overview.authorTags', {
      author: meta.author || st('spec.doc.unset'),
      tags: (meta.tags ?? []).join(', ') || noneLabel,
    }),
    st('spec.doc.overview.resolution', { width: canvas.width, height: canvas.height, orientation: canvas.orientation }),
    st('spec.doc.overview.allowSwitch', { allowed: String(canvas.allowOrientationSwitch !== false) }),
    st('spec.doc.overview.notchPolicy', {
      policy: canvas.notchPolicy ?? 'include',
      detail:
        canvas.notchPolicy === 'exclude' ? st('spec.doc.overview.notchExclude') : st('spec.doc.overview.notchInclude'),
    }),
    st('spec.doc.overview.safeArea', {
      top: canvas.safeArea.top,
      right: canvas.safeArea.right,
      bottom: canvas.safeArea.bottom,
      left: canvas.safeArea.left,
    }),
    '',
    st('spec.doc.overview.coordHeading'),
    st('spec.doc.overview.coordOrigin'),
    ...anchorLines,
    st('spec.doc.overview.pivotHeading'),
    st('spec.doc.overview.pivotTransform', { width: canvas.width, height: canvas.height }),
    st('spec.doc.overview.pivotCenter'),
    st('spec.doc.overview.pivotTouchArea'),
    ...buildScalingRuleLines(canvas),
    st('spec.doc.overview.leftHandedTitle'),
    st('spec.doc.overview.leftHandedRule'),
    st('spec.doc.overview.leftHandedCenter'),
    st('spec.doc.overview.leftHandedRect'),
    st('spec.doc.overview.orientationLine', { rule: orientationRule }),
    '',
    st('spec.doc.overview.hudHeading'),
  ];

  if (canvas.hudClearanceZones.length === 0) {
    lines.push(`- ${noneLabel}`);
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
  const st = getSpecT();
  const owner = project.stateMeta?.[key]?.owner;
  if (owner === 'game') return st('spec.doc.stateModel.ownerGame');
  if (owner === 'external') return st('spec.doc.stateModel.ownerExternal');
  if (owner === 'vpad') return st('spec.doc.stateModel.ownerVpad');

  const bindings = project.controls.flatMap((c) => [
    ...Object.values(c.actions),
    ...(c.behavior?.menuItems ?? []).map((m) => m.action),
  ]);
  if (bindings.some((b) => b && GAME_SSOT_ACTION_KEYS[b.type] === key)) {
    return st('spec.doc.stateModel.ownerInferredGame');
  }
  if (bindings.some((b) => b?.params?.key === key)) {
    return st('spec.doc.stateModel.ownerInferredVpad');
  }
  return st('spec.doc.stateModel.ownerUnspecified');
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
  const st = getSpecT();
  const noneLabel = st(KEY_SPEC_NONE);
  const lines: string[] = [
    '',
    st('spec.doc.stateModel.smHeading'),
    st('spec.doc.stateModel.smInitial', { initialStateId: sm.initialStateId }),
    '',
    st('spec.doc.stateModel.smTableHeader'),
    TABLE_SEP_3COLS,
  ];
  for (const stateItem of sm.states) {
    const visibleLayers = (project.layers ?? [])
      .filter((l) => !l.visibleInStates?.length || l.visibleInStates.includes(stateItem.id))
      .map((l) => `\`${l.id}\``)
      .join(', ');
    const tag = stateItem.id === sm.initialStateId ? st('spec.doc.stateModel.initialTag') : '';
    lines.push(`| \`${stateItem.id}\` | ${stateItem.name}${tag} | ${visibleLayers || noneLabel} |`);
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
  const st = getSpecT();
  const baseType = `\`${typeof val}\``;
  const metaAllowed = project.stateMeta?.[key]?.allowedValues;
  if (metaAllowed && metaAllowed.length > 0) {
    return st('spec.doc.stateModel.domainSuffix', {
      baseType,
      values: metaAllowed.map((v) => `\`${JSON.stringify(v)}\``).join(' / '),
    });
  }
  if (typeof val !== 'string') return baseType;

  const values = new Set<string>([val]);
  for (const ctrl of project.controls) {
    collectControlStringValuesForKey(ctrl, key, values);
  }
  if (values.size <= 1) return baseType;
  return st('spec.doc.stateModel.domainSuffix', {
    baseType,
    values: Array.from(values)
      .map((v) => `\`"${v}"\``)
      .join(' / '),
  });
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
  const st = getSpecT();
  const noneLabel = st(KEY_SPEC_NONE);
  const referenced = collectReferencedVariables(project.controls);
  const transitions = collectStateTransitions(project.controls);
  const lines: string[] = [st('spec.doc.stateModel.heading'), '', st('spec.doc.stateModel.initialHeading')];

  const initEntries = Object.entries(project.initialState);
  if (initEntries.length === 0) {
    lines.push(`- ${noneLabel}`);
  } else {
    lines.push(st('spec.doc.stateModel.initialTableHeader'));
    lines.push(TABLE_SEP_4COLS);
    for (const [key, val] of initEntries) {
      const ownerLabel = resolveStateOwnerLabel(project, key);
      const typeLabel = formatStateTypeWithDomain(project, key, val);
      lines.push(`| \`state.${key}\` | ${typeLabel} | \`${JSON.stringify(val)}\` | ${ownerLabel} |`);
    }
  }

  lines.push(...buildStateMachineLines(project));
  lines.push('', st('spec.doc.stateModel.refsHeading'));
  if (referenced.size === 0) {
    lines.push(`- ${noneLabel}`);
  } else {
    for (const v of Array.from(referenced).sort()) {
      lines.push(`- \`${v}\``);
    }
  }

  lines.push('', st('spec.doc.stateModel.triggersHeading'));
  if (transitions.length === 0) {
    lines.push(`- ${noneLabel}`);
  } else {
    lines.push(st('spec.doc.stateModel.triggersTableHeader'));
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
  const st = getSpecT();
  if (!layerId) return st('spec.doc.controls.layerUnassigned');
  const found = layers.find((l) => l.id === layerId);
  if (!found) return st('spec.doc.controls.layerUndefined', { layerId });
  const condition = found.visibleInStates?.length
    ? `states: [${found.visibleInStates.map((s) => `\`${s}\``).join(', ')}]`
    : st('spec.doc.controls.allStates');
  return st('spec.doc.controls.layerSummary', { id: found.id, name: found.name, condition });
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
  const st = getSpecT();
  const anchorKey = ctrl.layer ?? 'left';
  const anchor = getLayerAnchor(anchorKey, width, height);
  const abs = toAbsolutePosition(ctrl.transform.x, ctrl.transform.y, anchorKey, width, height);
  const sizeParts = formatControlSize(ctrl);
  const appearanceParts = [
    `label=\`${ctrl.appearance.label}\``,
    ctrl.appearance.subLabel ? `subLabel=\`${ctrl.appearance.subLabel}\`` : '',
    ctrl.appearance.color ? `color=\`${ctrl.appearance.color}\`` : '',
    ctrl.appearance.primary ? '`primary=true`' : '',
  ]
    .filter(Boolean)
    .join(', ');

  const lines: string[] = [
    `### ${ctrl.name} (\`${ctrl.id}\`)`,
    st('spec.doc.controls.kindZIndex', { type: ctrl.type, zIndex: ctrl.zIndex ?? 0 }),
    st('spec.doc.controls.anchor', { anchorKey, x: anchor.x, y: anchor.y }),
    st('spec.doc.controls.layerLine', { info: formatControlLayerInfo(ctrl.layerId, layers) }),
    st('spec.doc.controls.coordsLine', { rx: ctrl.transform.x, ry: ctrl.transform.y, ax: abs.x, ay: abs.y }),
    st('spec.doc.controls.sizeShapeLine', {
      shape: ctrl.appearance.shape ?? 'circle',
      size: sizeParts,
      mirror: String(Boolean(ctrl.transform.mirrorOnLeftHanded)),
    }),
    st('spec.doc.controls.appearanceLine', { parts: appearanceParts }),
  ];

  if (ctrl.appearance.annotation) {
    lines.push(st('spec.doc.controls.annotationLine', { annotation: ctrl.appearance.annotation }));
  }
  if (ctrl.visibleWhen) {
    lines.push(st('spec.doc.controls.visibleWhenLine', { expr: ctrl.visibleWhen }));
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
  const st = getSpecT();
  const { r, knobR, w, h } = ctrl.transform;
  const parts: string[] = [];
  if (r !== undefined) parts.push(`r=${r}`);
  if (knobR !== undefined) parts.push(`knobR=${knobR}`);
  if (w !== undefined) parts.push(`w=${w}`);
  if (h !== undefined) parts.push(`h=${h}`);
  return parts.length > 0 ? parts.join(', ') : st('spec.doc.controls.sizeUnspecified');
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

  const st = getSpecT();
  const formatted = entries.map(([key, val]) => `\`${key}\`: \`${JSON.stringify(val)}\``).join(', ');
  lines.push(st('spec.doc.controls.behaviorLine', { formatted }));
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

  const st = getSpecT();
  lines.push(st('spec.doc.controls.actionsHeading'));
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

  const st = getSpecT();
  lines.push(st('spec.doc.controls.overridesHeading'));
  for (const [idx, ov] of overrides.entries()) {
    lines.push(st('spec.doc.controls.overrideItem', { num: idx + 1, when: ov.when, patch: JSON.stringify(ov.patch) }));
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
  const st = getSpecT();
  const noneLabel = st(KEY_SPEC_NONE);
  const layers = project.layers ?? [];
  const lines: string[] = [st('spec.doc.controls.layersHeading')];
  if (layers.length === 0) {
    lines.push(`- ${noneLabel}`, '');
    return lines;
  }

  lines.push(st('spec.doc.controls.layersTableHeader'));
  lines.push(TABLE_SEP_4COLS);
  for (const layer of layers) {
    const cond = layer.visibleInStates?.length
      ? `states: [${layer.visibleInStates.map((s) => `\`${s}\``).join(', ')}]`
      : st('spec.doc.controls.allStates');
    const memberIds = project.controls.filter((c) => c.layerId === layer.id).map((c) => `\`${c.id}\``);
    const membersText = memberIds.length > 0 ? memberIds.join(', ') : noneLabel;
    lines.push(`| \`${layer.id}\` | ${layer.name} | ${cond} | ${membersText} |`);
  }
  lines.push('');
  return lines;
}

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
  const st = getSpecT();
  const lines = [generateControlsSvg(project, stateId)];
  const hiddenIds = collectHiddenConditionalControlIds(project, stateId);
  if (hiddenIds.length > 0) {
    const idList = hiddenIds.map((id) => `\`${id}\``).join(', ');
    lines.push('', st('spec.doc.controls.svgHiddenNote', { ids: idList }));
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
  const st = getSpecT();
  const sm = project.stateMachine;
  if (!sm || sm.states.length === 0) {
    return buildSingleStateWireframeBlock(project);
  }
  const lines: string[] = [];
  for (const stateItem of sm.states) {
    const suffix = stateItem.id === sm.initialStateId ? st('spec.doc.stateModel.initialTag') : '';
    lines.push(
      `#### ${stateItem.name} (\`${stateItem.id}\`)${suffix}`,
      '',
      ...buildSingleStateWireframeBlock(project, stateItem.id),
    );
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
  const st = getSpecT();
  const layers = project.layers ?? [];
  const lines: string[] = [
    st('spec.doc.controls.heading'),
    '',
    st('spec.doc.controls.svgHeading'),
    st('spec.doc.controls.svgNote'),
    '',
    ...buildStateWireframeLines(project),
    ...buildLayersTableLines(project),
  ];
  if (project.controls.length === 0) {
    lines.push(`- ${st(KEY_SPEC_NONE)}`, '');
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
  const st = getSpecT();
  const usedTypes = collectUsedWidgetTypes(controls);
  const lines: string[] = ['', st('spec.doc.runtime.widgetRefHeading')];
  if (usedTypes.length === 0) {
    lines.push(`- ${st(KEY_SPEC_NONE)}`);
    return lines;
  }
  for (const type of usedTypes) {
    const spec = getWidgetBehaviorSpec(type, st);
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
  const st = getSpecT();
  const parts: string[] = [];
  if (flags.hasStick && flags.hasSlider) {
    parts.push(st('spec.doc.runtime.resetStickSlider'));
  } else if (flags.hasStick) {
    parts.push(st('spec.doc.runtime.resetStick'));
  } else if (flags.hasSlider) {
    parts.push(st('spec.doc.runtime.resetSlider'));
  }
  if (flags.hasHoldButton) {
    parts.push(st('spec.doc.runtime.resetHoldButton'));
  }
  if (parts.length === 0) {
    return st('spec.doc.runtime.resetDefault');
  }
  return st('spec.doc.runtime.resetNotify', { parts: parts.join(st('spec.doc.runtime.resetJoin')) });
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
  const st = getSpecT();
  const targets: string[] = [];
  if (flags.hasFloatingMoveStick) {
    targets.push(st('spec.doc.runtime.exceptionFloating'));
  }
  if (flags.hasGestureZone) {
    targets.push(st('spec.doc.runtime.exceptionGesture'));
  }
  if (targets.length === 0) return undefined;
  const note = flags.hasFloatingMoveStick ? st('spec.doc.runtime.exceptionNoteFloating') : '';
  return st('spec.doc.runtime.exceptionLine', {
    targets: targets.join(st('spec.doc.runtime.exceptionJoin')),
    note,
  });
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
  const st = getSpecT();
  const parts: string[] = [];
  if (flags.hasCancelCenter) {
    parts.push(st('spec.doc.runtime.cancelCenter'));
  }
  if (flags.hasCancelZone) {
    parts.push(st('spec.doc.runtime.cancelZone'));
  }
  if (parts.length === 0) return undefined;
  return st('spec.doc.runtime.cancelRule', { parts: parts.join(st('spec.doc.runtime.resetJoin')) });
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
  const st = getSpecT();
  const flags = analyzeRuntimeFeatures(project.controls);
  const rules: string[][] = [];

  const resolutionSteps = [
    st('spec.doc.runtime.resolutionTitle'),
    st('spec.doc.runtime.resolution1'),
    st('spec.doc.runtime.resolution2'),
  ];
  if (flags.hasMirrorOnLeftHanded) {
    resolutionSteps.push(st('spec.doc.runtime.resolution3Mirror'));
  }
  const scaleStepNum = flags.hasMirrorOnLeftHanded ? 4 : 3;
  const scaleFormula =
    project.canvas.notchPolicy === 'exclude'
      ? st('spec.doc.runtime.scaleExcludeFormula')
      : st('spec.doc.runtime.scaleIncludeFormula');
  resolutionSteps.push(st('spec.doc.runtime.resolutionScale', { num: scaleStepNum, formula: scaleFormula }));
  rules.push(resolutionSteps);

  rules.push([st('spec.doc.runtime.unitRule')]);

  const triggerList =
    flags.continuousTriggers.length > 0
      ? `（${flags.continuousTriggers.map((t) => `\`${t}\``).join(' / ')}）`
      : st('spec.doc.runtime.triggerEventWord');
  rules.push([st('spec.doc.runtime.dtRule', { triggerList })]);
  rules.push([st('spec.doc.runtime.dslRule')]);

  const hitTestSteps = [
    st('spec.doc.runtime.hitTestTitle'),
    st('spec.doc.runtime.hitTest1'),
    st('spec.doc.runtime.hitTest2'),
  ];
  const exceptionRule = formatHitTestExceptionRule(flags);
  if (exceptionRule) hitTestSteps.push(exceptionRule);
  rules.push(hitTestSteps);

  const { externalKeys } = collectSsotStateKeys(project);
  const externalChangeClause =
    externalKeys.length > 0
      ? st('spec.doc.runtime.externalKeysLabel', { keys: externalKeys.map((k) => `\`state.${k}\``).join(' / ') })
      : flags.hasMirrorOnLeftHanded
        ? '`state.leftHanded`'
        : st('spec.doc.runtime.externalFallbackLabel');
  rules.push([
    st('spec.doc.runtime.cancelActiveRule', {
      externalChangeClause,
      resetClause: formatActiveCancelResetClause(flags),
    }),
  ]);

  if (flags.hasAimOrientation) {
    rules.push([st('spec.doc.runtime.aimOrientationRule')]);
  }

  const cancelRule = formatCancelRule(flags);
  if (cancelRule) {
    rules.push([cancelRule]);
  }

  const numberedRules = rules.flatMap((block, idx) => [`${idx + 1}. ${block[0]}`, ...block.slice(1)]);
  return [
    st('spec.doc.runtime.heading'),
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
  const st = getSpecT();
  const propsJson = JSON.stringify(actor.props);
  const vis = actor.visibleInStates?.length
    ? actor.visibleInStates.map((s) => `\`${s}\``).join(', ')
    : st('spec.doc.appendix.allStates');
  const ctrl = actor.controllableInStates?.length
    ? actor.controllableInStates.map((s) => `\`${s}\``).join(', ')
    : st(KEY_SPEC_NONE);
  return `| \`${actor.id}\` | \`${actor.type}\` | ${actor.name} | (${actor.x}, ${actor.y}) | ${vis} | ${ctrl} | \`${propsJson}\` |`;
}

/**
 * 1. 処理名: 使用アクション種別収集ヘルパー
 * 2. 処理概要: 全コントロールに紐づけられた ActionType 名を重複なく昇順リストで返す
 * 3. 実装理由: buildActorsAndInterfaceSection の認知的複雑度を下げるため
 */
const ACTION_TRIGGER_TIMING_KEYS = {
  onPress: 'spec.doc.interface.triggerTimings.onPress',
  onHold: 'spec.doc.interface.triggerTimings.onHold',
  onRelease: 'spec.doc.interface.triggerTimings.onRelease',
  onTap: 'spec.doc.interface.triggerTimings.onTap',
  onMove: 'spec.doc.interface.triggerTimings.onMove',
  onOuterHold: 'spec.doc.interface.triggerTimings.onOuterHold',
  onAimRelease: 'spec.doc.interface.triggerTimings.onAimRelease',
  onLongHoldRelease: 'spec.doc.interface.triggerTimings.onLongHoldRelease',
  onFlick: 'spec.doc.interface.triggerTimings.onFlick',
  onValueChange: 'spec.doc.interface.triggerTimings.onValueChange',
  onSlideHold: 'spec.doc.interface.triggerTimings.onSlideHold',
  menuItem: 'spec.doc.interface.triggerTimings.menuItem',
} as const;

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
  const st = getSpecT();
  const labels = Array.from(triggers)
    .map((trig) => {
      const key = ACTION_TRIGGER_TIMING_KEYS[trig as keyof typeof ACTION_TRIGGER_TIMING_KEYS];
      return key ? st(key) : `\`${trig}\``;
    })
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
  const st = getSpecT();
  const isKnownAction = Object.hasOwn(GAME_SSOT_ACTION_KEYS, actionType) || actionType !== '';
  let spec: ReturnType<typeof getActionIOSpec> | undefined;
  if (isKnownAction) {
    try {
      const candidate = getActionIOSpec(actionType as ActionType, st);
      if (candidate.timing && !candidate.timing.startsWith('spec.actions.')) {
        spec = candidate;
      }
    } catch {
      spec = undefined;
    }
  }
  if (!spec) {
    return `| \`${actionType}\` | ${formatBoundTiming(triggers, st('spec.doc.interface.customTimingFallback'))} | \`{}\` | ${st('spec.doc.interface.customActionNotes')} |`;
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
  const st = getSpecT();
  if (project.stateMachine && project.stateMachine.states.length > 0) {
    const stateIds = project.stateMachine.states.map((s) => `\`${s.id}\``).join(', ');
    items.push(
      st('spec.doc.interface.contractStateMachine', {
        stateIds,
        initialStateId: project.stateMachine.initialStateId,
      }),
    );
  }
  if (nearReqs.length > 0) {
    const targets = Array.from(new Set(nearReqs.map((r) => `\`near('${r.actorType}', ${r.distancePx})\``))).join(', ');
    items.push(st('spec.doc.interface.contractNear', { targets }));
  }
  const { gameKeys, externalKeys } = collectSsotStateKeys(project);
  if (gameKeys.length > 0) {
    const keyList = gameKeys.map((k) => `\`state.${k}\``).join(', ');
    items.push(st('spec.doc.interface.contractGameSsot', { keyList }));
  }
  if (externalKeys.length > 0) {
    const extList = externalKeys.map((k) => `\`state.${k}\``).join(', ');
    items.push(st('spec.doc.interface.contractExternalSsot', { extList }));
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
  const st = getSpecT();
  const controls = project.controls;
  const lines: string[] = ['', st('spec.doc.interface.contractHeading')];
  const items: string[] = [];

  appendSsotDataContractItems(project, nearReqs, items);

  const invControls = controls.filter((c) => c.type === 'ui_inventory_slots');
  if (invControls.length > 0) {
    const maxSlotsList = invControls.map((c) => `\`${c.id}\`: maxSlots=${c.behavior?.maxSlots ?? 6}`).join(', ');
    items.push(
      st('spec.doc.interface.contractInventoryTitle', { maxSlotsList }),
      st('spec.doc.interface.contractInventory1'),
      st('spec.doc.interface.contractInventory2'),
    );
  }

  if (controls.some((c) => c.type === 'ui_hud')) {
    items.push(st('spec.doc.interface.contractHud'));
  }

  const hasTemplateTokens = controls.some((c) => /\{[a-zA-Z0-9_]+\}/.test(c.appearance.subLabel ?? ''));
  if (hasTemplateTokens) {
    items.push(st('spec.doc.interface.contractDynamicLabel'));
  }

  lines.push(...(items.length > 0 ? items : [`- ${st(KEY_SPEC_NONE)}`]));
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
  const st = getSpecT();
  const noneLabel = st(KEY_SPEC_NONE);
  const lines: string[] = [st('spec.doc.interface.heading')];

  const nearReqs = collectNearRequirements(project.controls);
  lines.push('', st('spec.doc.interface.nearHeading'));
  if (nearReqs.length > 0) {
    lines.push(
      st('spec.doc.interface.nearUnitRule', { width: project.canvas.width, height: project.canvas.height }),
      ...nearReqs.map((r) =>
        st('spec.doc.interface.nearItem', {
          actorType: r.actorType,
          distancePx: r.distancePx,
          controlId: r.controlId,
        }),
      ),
    );
  } else {
    lines.push(`- ${noneLabel}`);
  }

  const usedActions = collectUsedActionTriggers(project.controls);
  lines.push('', st('spec.doc.interface.commandsHeading'));
  if (usedActions.length > 0) {
    lines.push(st('spec.doc.interface.commandsTableHeader'));
    lines.push(TABLE_SEP_4COLS);
    lines.push(...usedActions.map(([actionType, triggers]) => formatActionIOTableRow(actionType, triggers)));
  } else {
    lines.push(`- ${noneLabel}`);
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
  const st = getSpecT();
  const keys = Object.keys(patch);
  const categories: string[] = [];
  const hasSizeKey = keys.some(
    (k) => k === 'transform.r' || k === 'transform.knobR' || k === 'transform.w' || k === 'transform.h',
  );
  const hasPosKey = keys.some((k) => k.startsWith('transform.') || k === 'layer');

  if (hasSizeKey) {
    categories.push(st('spec.doc.acceptance.patchPosSize'));
  } else if (hasPosKey) {
    categories.push(st('spec.doc.acceptance.patchPos'));
  }
  if (keys.some((k) => k.startsWith('appearance.'))) categories.push(st('spec.doc.acceptance.patchAppearance'));
  if (keys.some((k) => k.startsWith('behavior.'))) categories.push(st('spec.doc.acceptance.patchBehavior'));
  if (keys.some((k) => k.startsWith('actions.'))) categories.push(st('spec.doc.acceptance.patchActions'));

  return categories.length > 0 ? categories : [st('spec.doc.acceptance.patchDefault')];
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
  const st = getSpecT();
  for (const item of ctrl.behavior?.menuItems ?? []) {
    const targetKey = typeof item.action.params?.key === 'string' ? ` (\`state.${item.action.params.key}\`)` : '';
    checks.push(
      st('spec.doc.acceptance.menuItemCheck', {
        ctrlId: ctrl.id,
        itemId: item.id,
        label: item.label,
        actionType: item.action.type,
        targetKey,
      }),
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
  const st = getSpecT();
  const checks: string[] = [];
  if (ctrl.visibleWhen) {
    checks.push(st('spec.doc.acceptance.visibleWhenCheck', { id: ctrl.id, expr: ctrl.visibleWhen }));
  }
  for (const ov of ctrl.stateOverrides ?? []) {
    const categories = classifyOverridePatchCategories(ov.patch).join(st('spec.doc.acceptance.listJoin'));
    if (unreachableOverrides.has(`${ctrl.id}::${ov.when}`)) {
      untestable.push(st('spec.doc.acceptance.overrideUnreachable', { id: ctrl.id, when: ov.when, categories }));
      continue;
    }
    checks.push(st('spec.doc.acceptance.overrideCheck', { id: ctrl.id, when: ov.when, categories }));
  }
  if (ctrl.behavior?.fullRatio !== undefined) {
    checks.push(st('spec.doc.acceptance.fullRatioCheck', { id: ctrl.id, fullRatio: ctrl.behavior.fullRatio }));
  }
  if (ctrl.behavior?.cancelMode && ctrl.behavior.cancelMode !== 'none') {
    checks.push(st('spec.doc.acceptance.cancelModeCheck', { id: ctrl.id, cancelMode: ctrl.behavior.cancelMode }));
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
  const st = getSpecT();
  const states = layer.visibleInStates ?? [];
  const stateList = states.map((s) => `\`${s}\``).join(', ');
  const coversAllStates = allStateIds.length > 0 && allStateIds.every((id) => states.includes(id));
  if (!coversAllStates) {
    return st('spec.doc.acceptance.layerSwitch', { id: layer.id, name: layer.name, stateList });
  }
  const hasConditionalChild = controls.some((c) => c.layerId === layer.id && Boolean(c.visibleWhen));
  const detail = hasConditionalChild
    ? st('spec.doc.acceptance.layerAllStatesConditional')
    : st('spec.doc.acceptance.layerAllStatesPlain');
  return st('spec.doc.acceptance.layerAllStates', { id: layer.id, name: layer.name, stateList, detail });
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
  const st = getSpecT();
  for (const layer of layers) {
    if (!layer.visibleInStates?.length) continue;
    if (unreachableLayers.has(layer.id)) {
      untestable.push(
        st('spec.doc.acceptance.layerUnreachable', {
          id: layer.id,
          name: layer.name,
          states: layer.visibleInStates.join(', '),
        }),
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

  const st = getSpecT();
  const flags = analyzeRuntimeFeatures(project.controls);
  const widgetNames = [
    flags.hasStick ? st('spec.doc.acceptance.stickWord') : '',
    flags.hasSlider ? st('spec.doc.acceptance.sliderWord') : '',
    flags.hasHoldButton ? st('spec.doc.acceptance.holdButtonWord') : '',
  ].filter(Boolean);
  const targetText = widgetNames.length > 0 ? widgetNames.join(', ') : st('spec.doc.acceptance.uiPartWord');
  const resetStates = [
    flags.hasStick || flags.hasSlider ? st('spec.doc.acceptance.neutralReset') : '',
    flags.hasHoldButton ? st('spec.doc.acceptance.releaseReset') : '',
  ].filter(Boolean);
  const resetText = resetStates.length > 0 ? resetStates.join(' / ') : st('spec.doc.acceptance.defaultReset');
  checks.push(st('spec.doc.acceptance.hiddenDuringOp', { targetText, resetText }));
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
  const st = getSpecT();
  const mirroredCount = project.controls.filter((c) => Boolean(c.transform.mirrorOnLeftHanded)).length;
  const nonMirroredCount = project.controls.length - mirroredCount;
  if (mirroredCount > 0 && nonMirroredCount > 0) {
    checks.push(st('spec.doc.acceptance.leftHandedPartial'));
  } else if (mirroredCount > 0) {
    checks.push(st('spec.doc.acceptance.leftHandedAll'));
  }
  if (project.canvas.allowOrientationSwitch !== false) {
    checks.push(st('spec.doc.acceptance.orientationSwitch'));
  }
  if (project.canvas.notchPolicy === 'exclude') {
    checks.push(st('spec.doc.acceptance.notchExclude'));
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
  const st = getSpecT();
  const { unreachableOverrides, unreachableLayers } = buildUnreachableIndex(lintReport);
  const ignoredIds = project.controls.filter((c) => c.ignoreHudClearance).map((c) => `\`${c.id}\``);
  const hudCheckLine =
    ignoredIds.length > 0
      ? st('spec.doc.acceptance.hudCheckWithIgnore', {
          width: project.canvas.width,
          height: project.canvas.height,
          ignored: ignoredIds.join(', '),
        })
      : st('spec.doc.acceptance.hudCheckAll', {
          width: project.canvas.width,
          height: project.canvas.height,
        });

  const checks: string[] = [hudCheckLine];
  const untestable: string[] = [];

  if (project.stateMachine && project.stateMachine.states.length > 0) {
    checks.push(
      st('spec.doc.acceptance.smCheck', {
        states: project.stateMachine.states.map((s) => `\`${s.id}\``).join(', '),
      }),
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

  const lines = [st('spec.doc.acceptance.heading'), '', ...checks];
  if (untestable.length > 0) {
    lines.push('', st('spec.doc.acceptance.untestableHeading'), ...untestable);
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
  const st = getSpecT();
  const lines: string[] = [
    st('spec.doc.appendix.actorsHeading'),
    '',
    st('spec.doc.appendix.actorsNote'),
    '',
    st('spec.doc.appendix.actorsSubheading'),
    st('spec.doc.appendix.actorsTableHeader'),
    '| :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
    ...project.actors.map(formatActorRow),
    '',
  ];
  const boundControls = project.controls.filter((c) => Boolean(c.targetActorId));
  if (boundControls.length > 0) {
    lines.push(
      st('spec.doc.appendix.bindingsSubheading'),
      st('spec.doc.appendix.bindingsTableHeader'),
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
  const st = getSpecT();
  const heading =
    project.actors.length > 0
      ? st('spec.doc.appendix.jsonHeadingWithActors')
      : st('spec.doc.appendix.jsonHeadingNoActors');
  return [heading, '', '```json', JSON.stringify(project, null, 2), '```', ''].join('\n');
}
