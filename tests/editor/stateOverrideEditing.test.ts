import { describe, expect, test } from 'vitest';
import {
  buildControlValuePatch,
  buildStateOverrideWhen,
  buildTransformEditPatch,
  getEffectiveControlForState,
  getOverrideEditableStates,
  getStateOverrideValue,
  getValueByPath,
  resolveOverrideTargetStateId,
  setStateOverrideValues,
} from '../../src/editor/stateOverrideEditing.ts';
import { createDefaultControl } from '../../src/schema/presets.ts';
import type { UILayer } from '../../src/schema/types.ts';

const IN_VEHICLE_WHEN = "state.currentState == 'in_vehicle'";
const LABEL_PATH = 'appearance.label';
const X_PATH = 'transform.x';
const MULTI_LAYER: UILayer = { id: 'layer_multi', name: 'multi', visibleInStates: ['on_foot', 'in_vehicle'] };
const SINGLE_LAYER: UILayer = { id: 'layer_single', name: 'single', visibleInStates: ['on_foot'] };

/**
 * 1. 処理名: テスト用ボタン生成ヘルパー
 * 2. 処理概要: 指定レイヤーに所属する ui_button を生成する
 * 3. 実装理由: 各テストで同一の初期データを簡潔に用意するため
 *
 * @param layerId 所属レイヤーID
 * @returns ControlNode
 */
function makeButton(layerId = MULTI_LAYER.id) {
  return createDefaultControl('ui_button', -96, -96, 'btn', 'right', layerId);
}

describe('stateOverrideEditing', () => {
  test('ステート条件式は state.currentState 比較の正準形で生成される', () => {
    expect(buildStateOverrideWhen('in_vehicle')).toBe(IN_VEHICLE_WHEN);
  });

  test('表示ステートが2つ以上のレイヤーのみ Overrides 対象ステートを返す', () => {
    expect(getOverrideEditableStates(MULTI_LAYER)).toEqual(['on_foot', 'in_vehicle']);
    expect(getOverrideEditableStates(SINGLE_LAYER)).toEqual([]);
    expect(getOverrideEditableStates(undefined)).toEqual([]);
  });

  test('編集ステートがレイヤーの表示ステートに含まれない場合は基本設定扱いとなる', () => {
    const ctrl = makeButton();
    const layers = [MULTI_LAYER, SINGLE_LAYER];
    expect(resolveOverrideTargetStateId(ctrl, layers, 'in_vehicle')).toBe('in_vehicle');
    expect(resolveOverrideTargetStateId(ctrl, layers, 'build_mode')).toBe('');
    expect(resolveOverrideTargetStateId(ctrl, layers, '')).toBe('');
    expect(resolveOverrideTargetStateId(makeButton(SINGLE_LAYER.id), layers, 'on_foot')).toBe('');
  });

  test('上書き値の設定でルールが生成され、値の削除で空ルールも除去される', () => {
    const ctrl = makeButton();
    const added = setStateOverrideValues(ctrl, 'in_vehicle', { [X_PATH]: -40, [LABEL_PATH]: 'GAS' });
    expect(added).toEqual([{ when: IN_VEHICLE_WHEN, patch: { [X_PATH]: -40, [LABEL_PATH]: 'GAS' } }]);

    const withOverride = { ...ctrl, stateOverrides: added };
    expect(getStateOverrideValue(withOverride, 'in_vehicle', X_PATH)).toBe(-40);
    expect(getStateOverrideValue(withOverride, 'on_foot', X_PATH)).toBeUndefined();

    const partial = setStateOverrideValues(withOverride, 'in_vehicle', { [X_PATH]: undefined });
    expect(partial).toEqual([{ when: IN_VEHICLE_WHEN, patch: { [LABEL_PATH]: 'GAS' } }]);

    const cleared = setStateOverrideValues({ ...ctrl, stateOverrides: partial }, 'in_vehicle', {
      [LABEL_PATH]: undefined,
    });
    expect(cleared).toBeUndefined();
  });

  test('他の条件ルールは上書き値編集で保持される', () => {
    const ctrl = {
      ...makeButton(),
      stateOverrides: [{ when: "near('chest', 80)", patch: { [LABEL_PATH]: 'OPEN' } }],
    };
    const next = setStateOverrideValues(ctrl, 'on_foot', { 'transform.y': -120 });
    expect(next).toHaveLength(2);
    expect(next?.[0]).toEqual({ when: "near('chest', 80)", patch: { [LABEL_PATH]: 'OPEN' } });
  });

  test('ドットパスの取得と基本設定パッチ生成が元データを破壊しない', () => {
    const ctrl = makeButton();
    expect(getValueByPath(ctrl, 'transform.x')).toBe(-96);
    expect(getValueByPath(ctrl, 'behavior.fullRatio')).toBeUndefined();

    const patch = buildControlValuePatch(ctrl, 'behavior.fullRatio', 0.6);
    expect(patch).toEqual({ behavior: { ...(ctrl.behavior ?? {}), fullRatio: 0.6 } });
    expect(ctrl.behavior?.fullRatio).toBeUndefined();

    const removed = buildControlValuePatch(
      { ...ctrl, transform: { ...ctrl.transform, w: 80 } },
      'transform.w',
      undefined,
    );
    expect(removed.transform && 'w' in removed.transform).toBe(false);
  });

  test('有効コントロールは指定ステートの上書きを適用した複製を返す', () => {
    const ctrl = makeButton();
    const withOverride = {
      ...ctrl,
      stateOverrides: setStateOverrideValues(ctrl, 'in_vehicle', { 'transform.x': -40 }),
    };
    expect(getEffectiveControlForState(withOverride, 'in_vehicle').transform.x).toBe(-40);
    expect(getEffectiveControlForState(withOverride, '').transform.x).toBe(-96);
    expect(withOverride.transform.x).toBe(-96);
  });

  test('座標編集パッチは編集ステートに応じて基本設定または上書きルールへ書き込む', () => {
    const ctrl = makeButton();
    expect(buildTransformEditPatch(ctrl, '', { x: 10, y: 20 })).toEqual({
      transform: { ...ctrl.transform, x: 10, y: 20 },
    });
    expect(buildTransformEditPatch(ctrl, 'in_vehicle', { x: 10, y: 20 })).toEqual({
      stateOverrides: [{ when: IN_VEHICLE_WHEN, patch: { 'transform.x': 10, 'transform.y': 20 } }],
    });
  });
});
