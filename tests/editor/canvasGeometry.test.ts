import { describe, expect, test } from 'vitest';
import { computeSmartSnap, getControlBox, hitTestEditorElements, snapValue } from '../../src/editor/canvasGeometry.ts';
import { createEmptyProject } from '../../src/schema/presets.ts';

describe('canvasGeometry', () => {
  test('コントロールのバウンディングボックスとヒット判定が動作する', () => {
    const project = createEmptyProject();
    const firstCtrl = project.controls[0];
    const box = getControlBox(firstCtrl);
    expect(box.w).toBeGreaterThan(0);

    const hit = hitTestEditorElements(firstCtrl.transform.x, firstCtrl.transform.y, project.controls, project.actors);
    expect(hit).toEqual({ kind: 'control', id: firstCtrl.id });

    const miss = hitTestEditorElements(10, 10, project.controls, project.actors);
    expect(miss).toBeNull();
  });

  test('グリッドスナップとスマートガイド吸着が計算される', () => {
    expect(snapValue(125, true)).toBe(120);
    expect(snapValue(125, false)).toBe(125);

    const project = createEmptyProject();
    const target = project.controls[0];
    const other = project.controls[1];
    const snapped = computeSmartSnap(target.id, other.transform.x + 3, 200, project.controls);
    expect(snapped.x).toBe(other.transform.x);
    expect(snapped.guideX).toBe(other.transform.x);
  });
});
