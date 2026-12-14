import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintProject } from '../../src/schema/linter.ts';
import type { ControlNode, VPadProject } from '../../src/schema/types.ts';

/**
 * 1. 処理名: サンプル12読込ヘルパー
 * 2. 処理概要: テスト用に 12-gamepad-throttle.vpad.json を読み込む
 * 3. 実装理由: 実データに対する Lint 検知の受け入れ基準を検証するため
 *
 * @returns 読み込んだ VPadProject
 */
function loadSample12(): VPadProject {
  const filePath = resolve(process.cwd(), 'public/samples/12-gamepad-throttle.vpad.json');
  return JSON.parse(readFileSync(filePath, 'utf-8')) as VPadProject;
}

/**
 * 1. 処理名: テスト用ベースプロジェクト生成
 * 2. 処理概要: 最小構成の VPadProject を生成する
 * 3. 実装理由: 各 Lint ルールの単体テストで共通の初期プロジェクトを使うため
 *
 * @returns テスト用 VPadProject
 */
function createBaseProject(): VPadProject {
  return {
    schemaVersion: '1.0.0',
    meta: { id: 'test-lint', name: 'Test Lint' },
    canvas: {
      orientation: 'landscape',
      width: 760,
      height: 440,
      safeArea: { top: 10, right: 14, bottom: 10, left: 14 },
      hudClearanceZones: [{ x: 0, y: 0, w: 760, h: 52 }],
    },
    initialState: {
      inVehicle: false,
      leftHanded: false,
      layoutVariant: 'tablet',
    },
    layers: [
      { id: 'layer_default', name: '基本', editorVisible: true },
      { id: 'layer_onfoot', name: '徒歩', visibleWhen: '!state.inVehicle', editorVisible: true },
    ],
    actors: [],
    controls: [],
  };
}

/**
 * 1. 処理名: テスト用ボタン部品生成
 * 2. 処理概要: 指定IDと上書きプロパティを持つ ControlNode を生成する
 * 3. 実装理由: テストケースごとの部品定義を簡潔に記述するため
 *
 * @param id 部品ID
 * @param overrides 上書きプロパティ
 * @returns 生成された ControlNode
 */
function makeButton(id: string, overrides: Partial<ControlNode> = {}): ControlNode {
  return {
    id,
    type: 'ui_button',
    name: id,
    layer: 'left',
    layerId: 'layer_default',
    transform: { x: 120, y: -120, r: 24 },
    appearance: { shape: 'circle', label: id },
    actions: {},
    ...overrides,
  };
}

describe('lintProject', () => {
  it('ルール1: レイヤー条件と矛盾する stateOverrides を unreachable-state-override として検知する', () => {
    const project = createBaseProject();
    project.controls.push(
      makeButton('gp_jump', {
        layer: 'right',
        layerId: 'layer_onfoot',
        transform: { x: -120, y: -100, r: 24 },
        stateOverrides: [{ when: 'state.inVehicle', patch: { 'appearance.label': 'HB' } }],
      }),
    );

    const report = lintProject(project);
    const issue = report.issues.find((i) => i.ruleId === 'unreachable-state-override' && i.controlId === 'gp_jump');
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe('warning');
    expect(issue?.condition).toContain('state.inVehicle');
    expect(issue?.hint.length).toBeGreaterThan(0);
  });

  it('ルール1: near() を含む成立可能な stateOverrides は誤検知しない', () => {
    const project = createBaseProject();
    project.controls.push(
      makeButton('gp_enter', {
        layer: 'right',
        layerId: 'layer_default',
        transform: { x: -80, y: -120, r: 22 },
        stateOverrides: [
          {
            when: "near('vehicle', 105) && !state.inVehicle",
            patch: { 'appearance.contextMode': true },
          },
        ],
      }),
    );

    const report = lintProject(project);
    expect(report.issues.filter((i) => i.ruleId === 'unreachable-state-override')).toHaveLength(0);
  });

  it('ルール2: 状態上書き(phone)や左利き反転で画面外・セーフエリア外にはみ出す部品を検知する', () => {
    const project = createBaseProject();
    project.controls.push(
      makeButton('ui_button_mxlyi7v4_0', {
        layer: 'left',
        transform: { x: 100, y: -120, r: 22 },
        stateOverrides: [
          {
            when: "state.layoutVariant == 'phone'",
            patch: { 'transform.x': -102, 'transform.y': -180 },
          },
        ],
      }),
      makeButton('safe_warn_btn', {
        layer: 'left',
        transform: { x: 24, y: -120, r: 20 },
      }),
    );

    const report = lintProject(project);
    const oobError = report.issues.find((i) => i.ruleId === 'out-of-bounds' && i.controlId === 'ui_button_mxlyi7v4_0');
    expect(oobError).toBeDefined();
    expect(oobError?.severity).toBe('error');

    const safeWarn = report.issues.find((i) => i.ruleId === 'out-of-bounds' && i.controlId === 'safe_warn_btn');
    expect(safeWarn).toBeDefined();
    expect(safeWarn?.severity).toBe('warning');
  });

  it('ルール3: hudClearanceZones との干渉を検知し ignoreHudClearance: true で解消する', () => {
    const sample12 = loadSample12();
    const reportBefore = lintProject(sample12);
    const hudIssue = reportBefore.issues.find((i) => i.ruleId === 'hud-clearance-overlap' && i.controlId === 'gp_menu');
    expect(hudIssue).toBeDefined();

    const menuCtrl = sample12.controls.find((c) => c.id === 'gp_menu');
    if (menuCtrl) {
      menuCtrl.ignoreHudClearance = true;
    }
    const reportAfter = lintProject(sample12);
    expect(reportAfter.issues.some((i) => i.ruleId === 'hud-clearance-overlap' && i.controlId === 'gp_menu')).toBe(
      false,
    );
  });

  it.each([
    {
      name: 'rect に w/h が無く r のみ',
      ctrl: makeButton('bad_rect', {
        transform: { x: 120, y: -120, r: 17 },
        appearance: { shape: 'rect', label: 'MENU' },
      }),
    },
    {
      name: 'circle に r が無い',
      ctrl: makeButton('bad_circle', {
        transform: { x: 120, y: -120, w: 40, h: 40 },
        appearance: { shape: 'circle', label: 'BTN' },
      }),
    },
    {
      name: 'スティックの knobR >= r',
      ctrl: makeButton('bad_stick', {
        type: 'ui_move_stick',
        transform: { x: 120, y: -120, r: 30, knobR: 32 },
        appearance: { shape: 'circle', label: 'MOVE' },
      }),
    },
  ])('ルール4: shape とサイズ属性の不整合を検知する ($name)', ({ ctrl }) => {
    const project = createBaseProject();
    project.controls.push(ctrl);

    const report = lintProject(project);
    const issue = report.issues.find((i) => i.ruleId === 'invalid-shape-dimensions' && i.controlId === ctrl.id);
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe('error');
  });

  it('ルール5: 同一zIndex部品同士と浮遊スティックtouchAreaの重なりを control-overlap として検知する', () => {
    const project = createBaseProject();
    project.controls.push(
      makeButton('gp_move', {
        type: 'ui_move_stick',
        transform: { x: 112, y: -100, r: 56, knobR: 23 },
        behavior: {
          floating: true,
          touchArea: { x: 0, y: -380, w: 334, h: 380 },
        },
      }),
      makeButton('ui_button_mxlyi7v4_0', {
        transform: { x: 250, y: -120, r: 22 },
      }),
      makeButton('overlap_peer', {
        transform: { x: 260, y: -120, r: 22 },
      }),
    );

    const report = lintProject(project, { touchAreaOverlapSeverity: 'warning' });
    const touchOverlap = report.issues.find(
      (i) =>
        i.ruleId === 'control-overlap' && i.message.includes('gp_move') && i.message.includes('ui_button_mxlyi7v4_0'),
    );
    expect(touchOverlap).toBeDefined();
    expect(touchOverlap?.severity).toBe('warning');

    const bodyOverlap = report.issues.find(
      (i) =>
        i.ruleId === 'control-overlap' &&
        i.message.includes('ui_button_mxlyi7v4_0') &&
        i.message.includes('overlap_peer'),
    );
    expect(bodyOverlap).toBeDefined();
    expect(bodyOverlap?.severity).toBe('warning');
  });

  it('ルール6: 未定義の layerId や initialState 未定義キー参照を undefined-reference として検知する', () => {
    const project = createBaseProject();
    project.controls.push(
      makeButton('bad_ref', {
        layerId: 'missing_layer',
        visibleWhen: 'state.missingFlag',
        actions: {
          onPress: { type: 'toggle_state', params: { key: 'missingActionKey' } },
        },
        behavior: {
          menuItems: [
            {
              id: 'm1',
              label: 'Set',
              action: { type: 'set_state', params: { key: 'missingMenuKey', value: true } },
            },
          ],
        },
      }),
    );

    const report = lintProject(project);
    const refIssues = report.issues.filter((i) => i.ruleId === 'undefined-reference');
    expect(refIssues.length).toBeGreaterThanOrEqual(4);
    expect(refIssues.every((i) => i.severity === 'error')).toBe(true);
    expect(report.summary.passed).toBe(false);
  });
});
