import { describe, expect, test } from 'vitest';
import { generateControlsSvg } from '../../src/io/svgExporter.ts';
import { createDefaultControl, createEmptyProject } from '../../src/schema/presets.ts';
import type { VPadProject } from '../../src/schema/types.ts';

describe('svgExporter', () => {
  test('グリッド・サムゾーン・設計注釈・HUD・ノッチ・ダミーアクターを除外したUIのみのSVGを生成する', () => {
    const base = createEmptyProject();
    const project: VPadProject = {
      ...base,
      stateMachine: {
        initialStateId: 'on_foot',
        states: [
          { id: 'on_foot', name: '徒歩' },
          { id: 'in_vehicle', name: '乗車' },
        ],
      },
      layers: [
        { id: 'layer_default', name: '基本' },
        { id: 'layer_vehicle', name: '車両', visibleInStates: ['in_vehicle'] },
      ],
      actors: [
        {
          id: 'actor_should_exclude',
          type: 'actor_enemy',
          name: '除外対象アクター',
          x: 200,
          y: 200,
          props: {},
        },
      ],
      controls: [
        {
          id: 'ctrl_move',
          type: 'ui_move_stick',
          name: '移動',
          layer: 'left',
          layerId: 'layer_default',
          transform: { x: 112, y: -104, r: 56, knobR: 23 },
          appearance: { shape: 'circle', label: 'MOVE', annotation: 'ANNOTATION_MUST_NOT_APPEAR' },
          actions: {},
        },
        {
          id: 'ctrl_hud',
          type: 'ui_hud',
          name: '除外対象HUD',
          layer: 'top-center',
          layerId: 'layer_default',
          transform: { x: 0, y: 24, w: 200, h: 32 },
          appearance: { shape: 'rect', label: 'HUD_MUST_NOT_APPEAR' },
          actions: {},
        },
        {
          id: 'ctrl_gas',
          type: 'ui_slider',
          name: 'アクセル',
          layer: 'right',
          layerId: 'layer_vehicle',
          transform: { x: -118, y: -60, w: 180, h: 34 },
          appearance: { shape: 'pill', label: 'GAS' },
          actions: {},
        },
      ],
    };

    const svgOnFoot = generateControlsSvg(project);
    expect(svgOnFoot).toContain('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 440"');
    expect(svgOnFoot).toContain('id="on_foot-ctrl_move"');
    expect(svgOnFoot).toContain('MOVE');
    expect(svgOnFoot).not.toContain('ANNOTATION_MUST_NOT_APPEAR');
    expect(svgOnFoot).not.toContain('HUD_MUST_NOT_APPEAR');
    expect(svgOnFoot).not.toContain('ctrl_hud');
    expect(svgOnFoot).not.toContain('actor_should_exclude');
    expect(svgOnFoot).not.toContain('ctrl_gas');

    const svgVehicle = generateControlsSvg(project, 'in_vehicle');
    expect(svgVehicle).toContain('id="in_vehicle-ctrl_move"');
    expect(svgVehicle).toContain('id="in_vehicle-ctrl_gas"');
    expect(svgVehicle).toContain('GAS');
  });

  test('ui_inventory_slots の水平レイアウトでコンテナ外枠・clipPath・スクロールインジケータを出力する', () => {
    const base = createEmptyProject();
    const project: VPadProject = {
      ...base,
      controls: [
        {
          id: 'inv_clip',
          type: 'ui_inventory_slots',
          name: 'アイテム欄',
          layer: 'right',
          transform: { x: -90, y: -40, w: 148, h: 52 },
          appearance: { shape: 'rect', label: 'INV' },
          behavior: { visibleSlots: 3, maxSlots: 6, slotLayout: 'horizontal' },
          actions: { onTap: { type: 'select_inventory_slot' } },
        },
      ],
    };

    const svg = generateControlsSvg(project);
    expect(svg).toContain('<clipPath id="clip-on_foot-inv_clip">');
    expect(svg).toContain('clip-path="url(#clip-on_foot-inv_clip)"');
    expect(svg).toContain('width="148.0" height="52.0"');
    expect(svg).toContain('3/6 ›');
  });

  test('ui_inventory_slots の diagonal 配置は水平バー形状を保ったまま rotate() で傾けて出力する', () => {
    const base = createEmptyProject();
    const project: VPadProject = {
      ...base,
      controls: [
        {
          id: 'inv_diag',
          type: 'ui_inventory_slots',
          name: '斜めアイテム欄',
          layer: 'right',
          transform: { x: -120, y: -80, w: 148, h: 52 },
          appearance: { shape: 'rect', label: 'INV' },
          behavior: { visibleSlots: 3, maxSlots: 6, slotLayout: 'diagonal', slotAngle: -25 },
          actions: { onTap: { type: 'select_inventory_slot' } },
        },
      ],
    };

    const svg = generateControlsSvg(project);
    expect(svg).toContain('transform="rotate(-25 640 360)"');
    expect(svg).toContain('<clipPath id="clip-on_foot-inv_diag">');
    expect(svg).toContain('3/6 ›');
  });
  test('ui_shift_slider は角丸枠・上段 B / 下段 A ラベル・下段の切替バーを出力する', () => {
    const base = createEmptyProject();
    const project: VPadProject = {
      ...base,
      controls: [createDefaultControl('ui_shift_slider', 0, -100, 'shift_1', 'center')],
    };

    const svg = generateControlsSvg(project);
    // 中心 (380, 340)、w=96, h=84 → 枠 (332, 298)、下段 A 行 y=361、上段 B 行 y=319
    expect(svg).toContain('<rect x="332" y="298" width="96" height="84" rx="10"');
    expect(svg).toContain('>後進</text>');
    expect(svg).toContain('>ブレーキ</text>');
    expect(svg.indexOf('>後進</text>')).toBeLessThan(svg.indexOf('>ブレーキ</text>'));
    expect(svg).toMatch(/<rect x="[\d.]+" y="[\d.]+" width="80\.6" height="30\.0" rx="15\.0"/);
  });
});
