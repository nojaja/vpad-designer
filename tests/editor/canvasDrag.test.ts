import { describe, expect, test } from 'vitest';
import {
  computeActorMoveUpdates,
  computeControlMoveUpdates,
  computeControlResizeUpdate,
  computeNudgeUpdates,
  createDragSession,
} from '../../src/editor/canvasDrag.ts';
import { buildStateOverrideWhen } from '../../src/editor/stateOverrideEditing.ts';
import { createDefaultActor, createDefaultControl, createEmptyProject } from '../../src/schema/presets.ts';
import type { VPadProject } from '../../src/schema/types.ts';

/**
 * 1. 処理名: ドラッグ検証用プロジェクト生成
 * 2. 処理概要: 2ステート共有レイヤーに2つのボタンと2体のアクターを持つプロジェクトを生成する
 * 3. 実装理由: 一括移動と Overrides 連動の座標書き込み先を検証するため
 *
 * @returns VPadProject
 */
function makeProject(): VPadProject {
  const project = createEmptyProject();
  project.layers = [{ id: 'both', name: 'both', visibleInStates: ['on_foot', 'in_vehicle'], editorVisible: true }];
  project.controls = [
    createDefaultControl('ui_button', 100, 100, 'a', 'top-left', 'both'),
    createDefaultControl('ui_button', -80, -80, 'b', 'right', 'both'),
  ];
  project.actors = [createDefaultActor('actor_player', 50, 50, 'p1'), createDefaultActor('actor_enemy', 90, 70, 'e1')];
  return project;
}

describe('canvasDrag', () => {
  test('複数選択コントロールは同じ移動量で一括移動する', () => {
    const doc = makeProject();
    const drag = createDragSession(
      'move',
      'control',
      'a',
      { x: 100, y: 100 },
      { doc, ids: ['a', 'b'], overrideStateId: '' },
    );
    expect(drag?.items.map((i) => i.id)).toEqual(['a', 'b']);
    if (!drag) return;
    const updates = computeControlMoveUpdates(drag, doc, 12, -6);
    expect(updates).toEqual([
      { id: 'a', patch: { transform: { ...doc.controls[0].transform, x: 112, y: 94 } } },
      { id: 'b', patch: { transform: { ...doc.controls[1].transform, x: -68, y: -86 } } },
    ]);
  });

  test('Overrides 編集中はステート上書き座標を起点に上書きルールへ書き込む', () => {
    const doc = makeProject();
    doc.controls[0].stateOverrides = [{ when: buildStateOverrideWhen('in_vehicle'), patch: { 'transform.x': 150 } }];
    const drag = createDragSession(
      'move',
      'control',
      'a',
      { x: 150, y: 100 },
      { doc, ids: ['a'], overrideStateId: 'in_vehicle' },
    );
    expect(drag?.origX).toBe(150);
    if (!drag) return;
    const [update] = computeControlMoveUpdates(drag, doc, 10, 5);
    expect(update.patch).toEqual({
      stateOverrides: [
        { when: buildStateOverrideWhen('in_vehicle'), patch: { 'transform.x': 160, 'transform.y': 105 } },
      ],
    });
  });

  test('アクターは一括移動し、リサイズは上書き対象の寸法を更新する', () => {
    const doc = makeProject();
    const actorDrag = createDragSession(
      'move',
      'actor',
      'p1',
      { x: 50, y: 50 },
      { doc, ids: ['p1', 'e1'], overrideStateId: '' },
    );
    if (!actorDrag) throw new Error('drag not created');
    expect(computeActorMoveUpdates(actorDrag, 5, 5)).toEqual([
      { id: 'p1', patch: { x: 55, y: 55 } },
      { id: 'e1', patch: { x: 95, y: 75 } },
    ]);

    const resize = createDragSession(
      'resize',
      'control',
      'a',
      { x: 0, y: 0 },
      { doc, ids: ['a'], overrideStateId: 'on_foot' },
    );
    if (!resize) throw new Error('drag not created');
    const update = computeControlResizeUpdate(resize, doc, 10, 4);
    expect(update?.patch.stateOverrides?.[0].patch).toEqual({
      'transform.r': (doc.controls[0].transform.r ?? 34) + 10,
    });
  });

  test('矢印キー移動は選択中の全コントロールを移動し、上書き編集ステートを尊重する', () => {
    const doc = makeProject();
    const result = computeNudgeUpdates(doc, { kind: 'control', ids: ['a', 'b'] }, 'in_vehicle', 1, 0);
    expect(result.actors).toEqual([]);
    expect(result.controls.map((u) => u.patch.stateOverrides?.[0].patch)).toEqual([
      { 'transform.x': 101, 'transform.y': 100 },
      { 'transform.x': -79, 'transform.y': -80 },
    ]);

    const actorResult = computeNudgeUpdates(doc, { kind: 'actor', ids: ['e1'] }, '', 0, -8);
    expect(actorResult.actors).toEqual([{ id: 'e1', patch: { x: 90, y: 62 } }]);
  });
});
