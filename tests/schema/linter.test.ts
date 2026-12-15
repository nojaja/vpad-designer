import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { i18n } from '../../src/i18n/index.ts';
import { lintProject } from '../../src/schema/linter.ts';
import { createDefaultControl } from '../../src/schema/presets.ts';
import type { ControlNode, VPadProject } from '../../src/schema/types.ts';

const RULE_CONTROL_OVERLAP = 'control-overlap';
const RULE_HITBOX_OVERLAP = 'hitbox-overlap';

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
    stateMachine: {
      initialStateId: 'on_foot',
      states: [
        { id: 'on_foot', name: '徒歩' },
        { id: 'in_vehicle', name: '乗車' },
      ],
    },
    initialState: {
      inVehicle: false,
      leftHanded: false,
      layoutVariant: 'tablet',
    },
    layers: [
      { id: 'layer_default', name: '基本', editorVisible: true },
      { id: 'layer_onfoot', name: '徒歩', visibleInStates: ['on_foot'], editorVisible: true },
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
  beforeEach(() => {
    void i18n.changeLanguage('ja');
  });
  it('ルール1: レイヤー条件と矛盾する stateOverrides を unreachable-state-override として検知する', () => {
    const project = createBaseProject();
    project.controls.push(
      makeButton('gp_jump', {
        layer: 'right',
        layerId: 'layer_onfoot',
        transform: { x: -120, y: -100, r: 24 },
        stateOverrides: [{ when: "state.currentState == 'in_vehicle'", patch: { 'appearance.label': 'HB' } }],
      }),
    );

    const report = lintProject(project);
    const issue = report.issues.find((i) => i.ruleId === 'unreachable-state-override' && i.controlId === 'gp_jump');
    expect(issue).toBeDefined();
    expect(issue?.severity).toBe('warning');
    expect(issue?.condition).toContain('in_vehicle');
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

    const safeWarn = report.issues.find((i) => i.ruleId === 'safe-area-breach' && i.controlId === 'safe_warn_btn');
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
        i.ruleId === RULE_CONTROL_OVERLAP &&
        i.message.includes('gp_move') &&
        i.message.includes('ui_button_mxlyi7v4_0'),
    );
    expect(touchOverlap).toBeDefined();
    expect(touchOverlap?.severity).toBe('warning');
    expect(touchOverlap?.message).toMatch(/条件 \[.+\] において/);
    expect(touchOverlap?.message).toMatch(/約\d+px重なっています/);
    expect(touchOverlap?.message).not.toContain('上での touchArea');

    const bodyOverlap = report.issues.find(
      (i) =>
        i.ruleId === RULE_CONTROL_OVERLAP &&
        i.message.includes('ui_button_mxlyi7v4_0') &&
        i.message.includes('overlap_peer'),
    );
    expect(bodyOverlap).toBeDefined();
    expect(bodyOverlap?.severity).toBe('warning');
    expect(bodyOverlap?.message).toMatch(/条件 \[.+\] において/);
    expect(bodyOverlap?.message).toMatch(/約\d+px重なっています/);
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

  it('新規ルール: untriggered-state / unused-state / unreachable-layer / always-true-state-override を検知する', () => {
    const project = createBaseProject();
    project.initialState = {
      inVehicle: false,
      leftHanded: false,
      layoutVariant: 'tablet',
      orphanFlag: false,
      externalOpt: true,
    };
    project.stateMeta = {
      externalOpt: { owner: 'external' },
      inVehicle: { owner: 'game' },
    };
    project.layers?.push({
      id: 'layer_dead',
      name: '到達不能レイヤー',
      visibleInStates: ['desktop_only'],
    });
    project.controls.push(
      makeButton('btn_test', {
        layerId: 'layer_onfoot',
        visibleWhen: 'state.externalOpt',
        stateOverrides: [{ when: "state.currentState == 'on_foot'", patch: { 'appearance.label': 'WALK' } }],
        actions: { onPress: { type: 'toggle_vehicle' } },
      }),
    );

    const report = lintProject(project);
    expect(report.issues.some((i) => i.ruleId === 'untriggered-state' && i.message.includes('orphanFlag'))).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'untriggered-state' && i.message.includes('externalOpt'))).toBe(
      false,
    );
    expect(report.issues.some((i) => i.ruleId === 'unused-state' && i.message.includes('orphanFlag'))).toBe(true);
    expect(report.issues.some((i) => i.ruleId === 'unreachable-layer' && i.layerId === 'layer_dead')).toBe(true);
    expect(
      report.issues.some(
        (i) => i.ruleId === 'always-true-state-override' && i.controlId === 'btn_test' && i.severity === 'info',
      ),
    ).toBe(true);
    expect(
      report.issues.some(
        (i) => i.ruleId === 'redundant-state-condition' && i.controlId === 'btn_test' && i.severity === 'info',
      ),
    ).toBe(true);
  });

  it('新規ルール: holdable-action-mismatch と hitbox-overlap を検知する', () => {
    const project = createBaseProject();
    project.controls.push(
      makeButton('btn_hold_no_flag', {
        transform: { x: 100, y: -100, r: 24 },
        actions: { onHold: { type: 'handbrake' } },
      }),
      makeButton('btn_flag_no_hold', {
        transform: { x: 154, y: -100, r: 24 },
        behavior: { holdable: true },
        actions: { onPress: { type: 'jump' } },
      }),
    );

    const report = lintProject(project);
    const mismatches = report.issues.filter((i) => i.ruleId === 'holdable-action-mismatch');
    expect(mismatches).toHaveLength(2);
    expect(mismatches.every((i) => i.severity === 'warning')).toBe(true);

    // 中心間距離 54px、半径24+24=48px なので本体は重ならないが、+6px拡張（30+30=60px）では重なる
    const hitboxIssues = report.issues.filter((i) => i.ruleId === RULE_HITBOX_OVERLAP);
    expect(hitboxIssues.length).toBeGreaterThanOrEqual(1);
    expect(hitboxIssues[0]?.severity).toBe('info');
    expect(report.issues.some((i) => i.ruleId === RULE_CONTROL_OVERLAP)).toBe(false);
  });

  it('12-gamepad-throttle.vpad.json の control-overlap 警告すべてに発生条件と重複量(px)が含まれる', () => {
    const sample12 = loadSample12();
    const report = lintProject(sample12);
    const overlaps = report.issues.filter((i) => i.ruleId === RULE_CONTROL_OVERLAP);
    expect(overlaps.length).toBeGreaterThan(0);
    for (const issue of overlaps) {
      expect(issue.message).toMatch(/条件 \[.+\] において/);
      expect(issue.message).toMatch(/約\d+px重なっています/);
      expect(issue.message).not.toContain('上での touchArea');
    }
  });

  it('ステートマシンに存在しないステートIDをレイヤーやアクターが参照している場合 undefined-reference を検知する', () => {
    const project = createBaseProject();
    project.stateMachine = {
      initialStateId: 'on_foot',
      states: [{ id: 'on_foot', name: '徒歩' }],
    };
    project.layers = [{ id: 'l1', name: 'L1', visibleInStates: ['missing_state'] }];
    project.actors = [
      { id: 'a1', type: 'actor_vehicle', name: 'Car', x: 100, y: 100, controllableInStates: ['bad_state'], props: {} },
    ];

    const report = lintProject(project);
    const issues = report.issues.filter((i) => i.ruleId === 'undefined-reference');
    expect(issues.some((i) => i.layerId === 'l1')).toBe(true);
    expect(issues.some((i) => i.message.includes('a1'))).toBe(true);
  });

  it('左利き反転時のみ発生する円形ボタンと非反転インベントリスロットの衝突を control-overlap として検知する', () => {
    const project = createBaseProject();
    project.controls = [
      makeButton('ui_button_mxlyi7v4_0', {
        layer: 'left',
        transform: { x: 72, y: -176, r: 22, mirrorOnLeftHanded: true },
      }),
      {
        id: 'ui_inventory_slots_mxlz7spv',
        type: 'ui_inventory_slots',
        name: 'インベントリ',
        layer: 'right',
        transform: { x: -148, y: -212, w: 148, h: 52, mirrorOnLeftHanded: false },
        appearance: { shape: 'rect', label: 'INV' },
        behavior: { visibleSlots: 3, maxSlots: 6, slotLayout: 'horizontal' },
        actions: { onTap: { type: 'select_inventory_slot' } },
      },
    ];

    const report = lintProject(project);
    const overlap = report.issues.find(
      (i) =>
        i.ruleId === RULE_CONTROL_OVERLAP &&
        i.controlId === 'ui_button_mxlyi7v4_0' &&
        i.message.includes('ui_inventory_slots_mxlz7spv'),
    );
    expect(overlap).toBeDefined();
    expect(overlap?.severity).toBe('warning');
    expect(overlap?.condition).toContain('leftHanded=true');
    expect(overlap?.message).toContain('約12px重なっています');
  });

  it('floating: false の ui_move_stick は touchArea 重複を判定せず、複数状態の共通条件積集合を出力する', () => {
    const project = createBaseProject();
    project.initialState = { floatingStick: true, layoutVariant: 'tablet' };
    project.controls = [
      {
        id: 'stick_move',
        type: 'ui_move_stick',
        name: '移動スティック',
        layer: 'left',
        transform: { x: 120, y: -100, r: 56, knobR: 22 },
        appearance: { shape: 'circle', label: 'MOVE' },
        behavior: {
          floating: true,
          touchArea: { x: 0, y: -300, w: 300, h: 300 },
        },
        actions: { onMove: { type: 'move' } },
        stateOverrides: [{ when: '!state.floatingStick', patch: { 'behavior.floating': false } }],
      },
      makeButton('btn_inner', {
        layer: 'left',
        transform: { x: 40, y: -220, r: 22 },
        stateOverrides: [{ when: "state.layoutVariant == 'phone'", patch: { 'transform.x': 400 } }],
      }),
    ];

    const report = lintProject(project, { touchAreaOverlapSeverity: 'info' });
    const touchIssue = report.issues.find(
      (i) => i.ruleId === RULE_CONTROL_OVERLAP && i.controlId === 'stick_move' && i.message.includes('btn_inner'),
    );
    expect(touchIssue).toBeDefined();
    expect(touchIssue?.condition).toBe('state.floatingStick=true, state.layoutVariant="tablet" (他1状態)');
    expect(touchIssue?.relatedControlIds).toEqual(['btn_inner']);
  });

  it('ノッチ領域と重なる通常部品を notch-overlap (warning) として検知し、ui_hud と ui_gesture_zone は除外する', () => {
    const project = createBaseProject();
    project.controls = [
      makeButton('btn_notch_hit', {
        layer: 'left',
        transform: { x: 30, y: -220, r: 22 },
      }),
      {
        id: 'hud_notch',
        type: 'ui_hud',
        name: 'HUD',
        layer: 'left',
        transform: { x: 25, y: -220, w: 30, h: 30 },
        appearance: { shape: 'rect', label: 'HUD' },
        actions: {},
      },
      {
        id: 'gesture_notch',
        type: 'ui_gesture_zone',
        name: 'Gesture',
        layer: 'center',
        transform: { x: 0, y: -220, w: 760, h: 440 },
        appearance: { shape: 'rect', label: 'G' },
        actions: {},
      },
    ];

    const report = lintProject(project);
    const notchIssues = report.issues.filter((i) => i.ruleId === 'notch-overlap');
    expect(notchIssues).toHaveLength(1);
    expect(notchIssues[0]?.severity).toBe('warning');
    expect(notchIssues[0]?.controlId).toBe('btn_notch_hit');

    project.canvas.notchPolicy = 'include';
    const reportInclude = lintProject(project);
    expect(reportInclude.issues.filter((i) => i.ruleId === 'notch-overlap')).toHaveLength(0);
  });

  it('behavior.hitSlop の明示指定が hitbox-overlap 判定に反映される', () => {
    const project = createBaseProject();
    // 中心間距離 62px、半径 24+24=48px。既定 hitSlop=6 (30+30=60px) では重ならないが、hitSlop=8 (32+32=64px) では重なる
    project.controls.push(
      makeButton('btn_slop_a', {
        transform: { x: 100, y: -100, r: 24 },
        behavior: { hitSlop: 8 },
        actions: { onPress: { type: 'jump' } },
      }),
      makeButton('btn_slop_b', {
        transform: { x: 162, y: -100, r: 24 },
        behavior: { hitSlop: 8 },
        actions: { onPress: { type: 'dash_roll' } },
      }),
    );

    const report = lintProject(project);
    const hitboxIssues = report.issues.filter((i) => i.ruleId === RULE_HITBOX_OVERLAP);
    expect(hitboxIssues.length).toBeGreaterThanOrEqual(1);

    // hitSlop を 0 にすると重ならない
    project.controls[0].behavior = { hitSlop: 0 };
    project.controls[1].behavior = { hitSlop: 0 };
    const reportZero = lintProject(project);
    expect(reportZero.issues.filter((i) => i.ruleId === RULE_HITBOX_OVERLAP)).toHaveLength(0);
  });

  it('initialState に存在しないキーが stateMeta に残っている場合 orphan-state-meta (warning) を検知する', () => {
    const project = createBaseProject();
    project.initialState = { leftHanded: false };
    project.stateMeta = {
      leftHanded: { owner: 'external' },
      floatingStick: { owner: 'external' },
      layoutVariant: { owner: 'external' },
    };

    const report = lintProject(project);
    const orphanIssues = report.issues.filter((i) => i.ruleId === 'orphan-state-meta');
    expect(orphanIssues).toHaveLength(2);
    expect(orphanIssues.every((i) => i.severity === 'warning')).toBe(true);
    expect(orphanIssues.some((i) => i.message.includes('floatingStick'))).toBe(true);
    expect(orphanIssues.some((i) => i.message.includes('layoutVariant'))).toBe(true);
  });
  it('ui_shift_slider は holdable 未指定でも onHold を持つことが前提のため holdable-action-mismatch の対象外とする', () => {
    const project = createBaseProject();
    project.controls.push(createDefaultControl('ui_shift_slider', 0, -100, 'shift_1', 'center', 'layer_default'));

    const report = lintProject(project);
    expect(report.issues.some((i) => i.ruleId === 'holdable-action-mismatch' && i.controlId === 'shift_1')).toBe(false);
  });

  it.each([
    { locale: 'en' as const, expectedSnippet: 'extends outside the canvas.' },
    { locale: 'ja' as const, expectedSnippet: 'キャンバス外にはみ出しています。' },
  ])('outputs localized lint messages for locale=$locale', ({ locale, expectedSnippet }) => {
    const project = createBaseProject();
    project.controls.push(
      makeButton('oob_btn', {
        layer: 'left',
        transform: { x: -200, y: 0, r: 24 },
      }),
    );

    const report = lintProject(project, { locale });
    const issue = report.issues.find((i) => i.ruleId === 'out-of-bounds' && i.controlId === 'oob_btn');
    expect(issue).toBeDefined();
    expect(issue?.message).toContain(expectedSnippet);
  });
});
