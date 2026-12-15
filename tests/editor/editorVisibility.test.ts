import { describe, expect, test } from 'vitest';
import { getControlBox } from '../../src/editor/canvasGeometry.ts';
import {
  collectItemsInRect,
  getEditorSelectableActors,
  normalizeRect,
  resolveEditorControls,
} from '../../src/editor/editorVisibility.ts';
import { createDefaultActor, createDefaultControl, createEmptyProject } from '../../src/schema/presets.ts';
import type { VPadProject } from '../../src/schema/types.ts';

/**
 * 1. 処理名: ステート付きテストプロジェクト生成
 * 2. 処理概要: 徒歩専用レイヤー・両ステートレイヤー・非表示レイヤーを持つプロジェクトを生成する
 * 3. 実装理由: 表示中部品のみ選択可能であることを検証するため
 *
 * @returns VPadProject
 */
function makeProject(): VPadProject {
  const project = createEmptyProject();
  project.stateMachine = {
    initialStateId: 'on_foot',
    states: [
      { id: 'on_foot', name: '徒歩' },
      { id: 'in_vehicle', name: '乗車' },
    ],
  };
  project.layers = [
    { id: 'foot', name: 'foot', visibleInStates: ['on_foot'], editorVisible: true },
    { id: 'both', name: 'both', visibleInStates: ['on_foot', 'in_vehicle'], editorVisible: true },
    { id: 'hidden', name: 'hidden', editorVisible: false },
  ];
  project.controls = [
    createDefaultControl('ui_button', 100, 100, 'foot_btn', 'top-left', 'foot'),
    {
      ...createDefaultControl('ui_button', 200, 100, 'both_btn', 'top-left', 'both'),
      stateOverrides: [{ when: "state.currentState == 'in_vehicle'", patch: { 'transform.x': 300 } }],
    },
    createDefaultControl('ui_button', 100, 200, 'hidden_btn', 'top-left', 'hidden'),
    { ...createDefaultControl('ui_button', 200, 200, 'invisible_btn', 'top-left', 'both'), visible: false },
  ];
  project.actors = [
    createDefaultActor('actor_player', 50, 50, 'player'),
    { ...createDefaultActor('actor_vehicle', 400, 50, 'car'), visibleInStates: ['in_vehicle'] },
  ];
  return project;
}

describe('editorVisibility', () => {
  test('プレビューステートで非表示のレイヤー・部品は選択対象から除外される', () => {
    const project = makeProject();
    expect(resolveEditorControls(project, 'on_foot').map((c) => c.id)).toEqual(['foot_btn', 'both_btn']);
    expect(resolveEditorControls(project, 'in_vehicle').map((c) => c.id)).toEqual(['both_btn']);
  });

  test('選択対象コントロールはプレビューステートの上書き座標を反映する', () => {
    const project = makeProject();
    const onFoot = resolveEditorControls(project, 'on_foot').find((c) => c.id === 'both_btn');
    const inVehicle = resolveEditorControls(project, 'in_vehicle').find((c) => c.id === 'both_btn');
    expect(onFoot?.transform.x).toBe(200);
    expect(inVehicle?.transform.x).toBe(300);
    expect(project.controls[1].transform.x).toBe(200);
  });

  test('アクターもプレビューステートの表示有無で選択対象が決まる', () => {
    const project = makeProject();
    expect(getEditorSelectableActors(project, 'on_foot').map((a) => a.id)).toEqual(['player']);
    expect(getEditorSelectableActors(project, 'in_vehicle').map((a) => a.id)).toEqual(['player', 'car']);
  });

  test('ドラッグ矩形は始点終点の向きに関係なく正規化される', () => {
    expect(normalizeRect({ x: 50, y: 80 }, { x: 10, y: 20 })).toEqual({ x: 10, y: 20, w: 40, h: 60 });
  });

  test('範囲選択は矩形と交差するコントロールを優先し、なければアクターを返す', () => {
    const project = makeProject();
    const { width, height } = project.canvas;
    const controls = resolveEditorControls(project, 'on_foot');
    const actors = getEditorSelectableActors(project, 'on_foot');

    const footBox = getControlBox(controls[0], width, height);
    const hitControls = collectItemsInRect(
      { x: footBox.x - 4, y: footBox.y - 4, w: 140, h: 10 },
      controls,
      actors,
      width,
      height,
    );
    expect(hitControls).toEqual({ kind: 'control', ids: ['foot_btn', 'both_btn'] });

    const hitActors = collectItemsInRect({ x: 40, y: 40, w: 20, h: 20 }, controls, actors, width, height);
    expect(hitActors).toEqual({ kind: 'actor', ids: ['player'] });

    expect(collectItemsInRect({ x: 600, y: 380, w: 4, h: 4 }, controls, actors, width, height)).toBeNull();
  });

  test('全面ジェスチャー領域は矩形に完全に含まれる場合のみ範囲選択される', () => {
    const project = makeProject();
    const { width, height } = project.canvas;
    const zone = createDefaultControl('ui_gesture_zone', 0, 0, 'zone', 'middle-center', 'both');
    const result = collectItemsInRect({ x: 0, y: 0, w: 30, h: 30 }, [zone], [], width, height);
    expect(result).toBeNull();
    const all = collectItemsInRect({ x: -2000, y: -2000, w: 5000, h: 5000 }, [zone], [], width, height);
    expect(all).toEqual({ kind: 'control', ids: ['zone'] });
  });
});
