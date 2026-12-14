import { describe, expect, test } from 'vitest';
import {
  computeFittedCanvasSize,
  computeSmartSnap,
  getControlBox,
  hitTestEditorElements,
  resolveOrientedCanvasSize,
  snapValue,
} from '../../src/editor/canvasGeometry.ts';
import { toAbsolutePosition } from '../../src/schema/layout.ts';
import { createEmptyProject } from '../../src/schema/presets.ts';

describe('canvasGeometry', () => {
  test('コントロールのバウンディングボックスとヒット判定がレイヤー起点で動作する', () => {
    const project = createEmptyProject();
    const { width, height } = project.canvas;
    const firstCtrl = project.controls[0];
    const secondCtrl = project.controls[1];
    const absFirst = toAbsolutePosition(firstCtrl.transform.x, firstCtrl.transform.y, firstCtrl.layer, width, height);
    const absSecond = toAbsolutePosition(
      secondCtrl.transform.x,
      secondCtrl.transform.y,
      secondCtrl.layer,
      width,
      height,
    );

    const box = getControlBox(firstCtrl, width, height);
    expect(box.w).toBeGreaterThan(0);
    expect(box.x + box.w / 2).toBeCloseTo(absFirst.x, 1);

    const hitFirst = hitTestEditorElements(absFirst.x, absFirst.y, project.controls, project.actors, width, height);
    expect(hitFirst).toEqual({ kind: 'control', id: firstCtrl.id });

    const hitSecond = hitTestEditorElements(absSecond.x, absSecond.y, project.controls, project.actors, width, height);
    expect(hitSecond).toEqual({ kind: 'control', id: secondCtrl.id });

    const miss = hitTestEditorElements(10, 10, project.controls, project.actors, width, height);
    expect(miss).toBeNull();
  });

  test('グリッドスナップとスマートガイド吸着が絶対座標で計算される', () => {
    expect(snapValue(125, true)).toBe(120);
    expect(snapValue(125, false)).toBe(125);

    const project = createEmptyProject();
    const { width, height } = project.canvas;
    const target = project.controls[0];
    const other = project.controls[1];
    const absOther = toAbsolutePosition(other.transform.x, other.transform.y, other.layer, width, height);
    const snapped = computeSmartSnap(target.id, absOther.x + 3, 200, project.controls, width, height);
    expect(snapped.x).toBe(absOther.x);
    expect(snapped.guideX).toBe(absOther.x);
  });

  test.each([
    { canvasW: 760, canvasH: 440, maxW: 900, maxH: 600 },
    { canvasW: 390, canvasH: 844, maxW: 900, maxH: 600 },
    { canvasW: 1024, canvasH: 768, maxW: 800, maxH: 500 },
    { canvasW: 844, canvasH: 390, maxW: 600, maxH: 600 },
  ])('Preview Device変更時も表示枠内で縦横比を維持する ($canvasW x $canvasH)', ({ canvasW, canvasH, maxW, maxH }) => {
    const fitted = computeFittedCanvasSize(canvasW, canvasH, maxW, maxH);
    expect(fitted.width).toBeLessThanOrEqual(maxW);
    expect(fitted.height).toBeLessThanOrEqual(maxH);
    expect(fitted.width).toBeLessThanOrEqual(canvasW);
    expect(fitted.height).toBeLessThanOrEqual(canvasH);
    expect(fitted.width / fitted.height).toBeCloseTo(canvasW / canvasH, 4);
  });

  test.each([
    {
      label: '許可時はプリセットの向きをそのまま採用する',
      width: 390,
      height: 680,
      presetOrientation: 'portrait' as const,
      allowSwitch: true,
      fixedOrientation: 'landscape' as const,
      expected: { width: 390, height: 680, orientation: 'portrait' },
    },
    {
      label: '横のみ固定時にスマホ縦(390x680)を選ぶと横転(680x390)になる',
      width: 390,
      height: 680,
      presetOrientation: 'portrait' as const,
      allowSwitch: false,
      fixedOrientation: 'landscape' as const,
      expected: { width: 680, height: 390, orientation: 'landscape' },
    },
    {
      label: '縦のみ固定時にスマホ横(760x440)を選ぶと縦転(440x760)になる',
      width: 760,
      height: 440,
      presetOrientation: 'landscape' as const,
      allowSwitch: false,
      fixedOrientation: 'portrait' as const,
      expected: { width: 440, height: 760, orientation: 'portrait' },
    },
  ])(
    'resolveOrientedCanvasSize: $label',
    ({ width, height, presetOrientation, allowSwitch, fixedOrientation, expected }) => {
      expect(resolveOrientedCanvasSize(width, height, presetOrientation, allowSwitch, fixedOrientation)).toEqual(
        expected,
      );
    },
  );
});
