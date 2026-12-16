import { describe, expect, test } from 'vitest';
import {
  computeInventoryBarWidth,
  computeInventorySlotLayout,
  computeInventorySlotPositions,
  computeThumbZoneSpecs,
  getLayerAnchor,
  getUsableBounds,
  inferLayerFromPoint,
  inferLayerFromX,
  mirrorXInUsableArea,
  toAbsolutePosition,
  toLayerRelativePosition,
} from '../../src/schema/layout.ts';

describe('schema/layout レイヤー起点座標計算', () => {
  const W = 760;
  const H = 440;
  const TOP_LEFT_LAYER = 'top-left' as const;
  const TOP_CENTER_LAYER = 'top-center' as const;
  const TOP_RIGHT_LAYER = 'top-right' as const;
  const MIDDLE_LEFT_LAYER = 'middle-left' as const;
  const MIDDLE_CENTER_LAYER = 'middle-center' as const;
  const MIDDLE_RIGHT_LAYER = 'middle-right' as const;

  test.each([
    ['left', 0, H],
    ['center', W / 2, H],
    ['right', W, H],
    [MIDDLE_LEFT_LAYER, 0, H / 2],
    [MIDDLE_CENTER_LAYER, W / 2, H / 2],
    [MIDDLE_RIGHT_LAYER, W, H / 2],
    [TOP_LEFT_LAYER, 0, 0],
    [TOP_CENTER_LAYER, W / 2, 0],
    [TOP_RIGHT_LAYER, W, 0],
  ] as const)('レイヤー %s の起点は (%i, %i) である', (layer, expectedX, expectedY) => {
    expect(getLayerAnchor(layer, W, H)).toEqual({ x: expectedX, y: expectedY });
  });

  test('各レイヤーの相対座標とキャンバス絶対座標を相互変換できる', () => {
    // left: 左下 (0, 440) から (+112, -100) -> (112, 340)
    expect(toAbsolutePosition(112, -100, 'left', W, H)).toEqual({ x: 112, y: 340 });
    expect(toLayerRelativePosition(112, 340, 'left', W, H)).toEqual({ x: 112, y: -100 });

    // right: 右下 (760, 440) から (-106, -126) -> (654, 314)
    expect(toAbsolutePosition(-106, -126, 'right', W, H)).toEqual({ x: 654, y: 314 });
    expect(toLayerRelativePosition(654, 314, 'right', W, H)).toEqual({ x: -106, y: -126 });

    // center: 中央下 (380, 440) から (0, -30) -> (380, 410)
    expect(toAbsolutePosition(0, -30, 'center', W, H)).toEqual({ x: 380, y: 410 });
    expect(toLayerRelativePosition(380, 410, 'center', W, H)).toEqual({ x: 0, y: -30 });

    // top-left: 左上 (0, 0) から (+40, +50) -> (40, 50)
    expect(toAbsolutePosition(40, 50, TOP_LEFT_LAYER, W, H)).toEqual({ x: 40, y: 50 });
    expect(toLayerRelativePosition(40, 50, TOP_LEFT_LAYER, W, H)).toEqual({ x: 40, y: 50 });

    // top-center: 中央上 (380, 0) から (0, +48) -> (380, 48)
    expect(toAbsolutePosition(0, 48, TOP_CENTER_LAYER, W, H)).toEqual({ x: 380, y: 48 });
    expect(toLayerRelativePosition(380, 48, TOP_CENTER_LAYER, W, H)).toEqual({ x: 0, y: 48 });

    // top-right: 右上 (760, 0) から (-60, +40) -> (700, 40)
    expect(toAbsolutePosition(-60, 40, TOP_RIGHT_LAYER, W, H)).toEqual({ x: 700, y: 40 });
    expect(toLayerRelativePosition(700, 40, TOP_RIGHT_LAYER, W, H)).toEqual({ x: -60, y: 40 });
  });

  test('端末サイズ変化時に起点基準で各部品が追従配置される', () => {
    // スマホ横 (844x390) の場合、right起点 (-100, -100) は (744, 290)
    expect(toAbsolutePosition(-100, -100, 'right', 844, 390)).toEqual({ x: 744, y: 290 });
    // タブレット横 (960x720) の場合、right起点 (-100, -100) は (860, 620)
    expect(toAbsolutePosition(-100, -100, 'right', 960, 720)).toEqual({ x: 860, y: 620 });
  });

  test('ドロップX座標から適切なレイヤーを推定できる', () => {
    expect(inferLayerFromX(100, W)).toBe('left');
    expect(inferLayerFromX(380, W)).toBe('center');
    expect(inferLayerFromX(650, W)).toBe('right');
  });

  test('ドロップXY座標から9起点の適切なレイヤーを推定できる', () => {
    expect(inferLayerFromPoint(100, 350, W, H)).toBe('left');
    expect(inferLayerFromPoint(380, 350, W, H)).toBe('center');
    expect(inferLayerFromPoint(650, 350, W, H)).toBe('right');
    expect(inferLayerFromPoint(100, 220, W, H)).toBe(MIDDLE_LEFT_LAYER);
    expect(inferLayerFromPoint(380, 220, W, H)).toBe(MIDDLE_CENTER_LAYER);
    expect(inferLayerFromPoint(650, 220, W, H)).toBe(MIDDLE_RIGHT_LAYER);
    expect(inferLayerFromPoint(100, 80, W, H)).toBe(TOP_LEFT_LAYER);
    expect(inferLayerFromPoint(380, 80, W, H)).toBe(TOP_CENTER_LAYER);
    expect(inferLayerFromPoint(650, 80, W, H)).toBe(TOP_RIGHT_LAYER);
  });

  test('サムゾーンが縦持ち（片手1基点）と横持ち（両手2基点）で端末サイズに応じて適切に算出される', () => {
    const portrait = computeThumbZoneSpecs(390, 680, true);
    expect(portrait).toHaveLength(1);
    expect(portrait[0].originX).toBeCloseTo(390 * 0.98, 2);
    expect(portrait[0].originY).toBeCloseTo(680 * 0.91, 2);
    expect(portrait[0].comfortR).toBeCloseTo(390 * 0.68, 2);
    expect(portrait[0].stretchR).toBeGreaterThan(portrait[0].comfortR);

    const landscape = computeThumbZoneSpecs(760, 440, false);
    expect(landscape).toHaveLength(2);
    expect(landscape[0].originX).toBeLessThan(landscape[1].originX);
    expect(landscape[0].originY).toBeCloseTo(440 * 0.86, 2);
    expect(landscape[0].comfortR).toBeCloseTo(440 * 0.48, 2);

    // タブレットなど大画面では物理親指長上限でクランプされる
    const tablet = computeThumbZoneSpecs(1024, 768, false);
    expect(tablet[0].comfortR).toBe(230);
    expect(tablet[0].stretchR).toBe(320);
  });

  test('インベントリスロットの表示数と最大スロット数からバー幅とスクロール上限を算出できる', () => {
    const w3 = computeInventoryBarWidth(3, 52);
    expect(w3).toBe(148);
    const layout = computeInventorySlotLayout(3, 6, w3, 52);
    expect(layout.visibleSlots).toBe(3);
    expect(layout.maxSlots).toBe(6);
    expect(layout.slotSize).toBe(44);
    expect(layout.maxScrollX).toBeGreaterThan(0);

    const noScroll = computeInventorySlotLayout(5, 5, computeInventoryBarWidth(5, 52), 52);
    expect(noScroll.maxScrollX).toBe(0);
  });

  test('インベントリスロットの斜め(diagonal)と扇形(fan)配置座標を算出できる', () => {
    const diag = computeInventorySlotPositions(
      {
        visibleSlots: 3,
        maxSlots: 3,
        slotLayout: 'diagonal',
        slotAngle: -45,
      },
      300,
      200,
      0,
    );
    expect(diag.slots).toHaveLength(3);
    expect(diag.angleDeg).toBe(-45);
    expect(diag.bounds.w).toBeGreaterThan(diag.layout.barHeight);
    expect(diag.bounds.h).toBeGreaterThan(diag.layout.barHeight);
    expect(diag.slots[0].centerX).toBeLessThan(diag.slots[1].centerX);
    expect(diag.slots[0].centerY).toBeGreaterThan(diag.slots[1].centerY);
    expect(diag.slots[2].centerX).toBeGreaterThan(diag.slots[1].centerX);
    expect(diag.slots[2].centerY).toBeLessThan(diag.slots[1].centerY);

    const fan = computeInventorySlotPositions(
      {
        visibleSlots: 3,
        maxSlots: 3,
        slotLayout: 'fan',
        fanRadius: 100,
        fanStartAngle: -180,
        fanSweepAngle: 180,
      },
      400,
      300,
      0,
    );
    expect(fan.slots).toHaveLength(3);
    expect(fan.slots[0].centerX).toBeCloseTo(300, 1);
    expect(fan.slots[0].centerY).toBeCloseTo(300, 1);
    expect(fan.slots[1].centerX).toBeCloseTo(400, 1);
    expect(fan.slots[1].centerY).toBeCloseTo(200, 1);
    expect(fan.slots[2].centerX).toBeCloseTo(500, 1);
    expect(fan.slots[2].centerY).toBeCloseTo(300, 1);
  });

  test('notchPolicy: exclude 時はノッチを除いた領域を起点とし、左利き反転もノッチ除外領域内で対称移動する', () => {
    const usable = getUsableBounds(760, 440, 'landscape', 'exclude');
    expect(usable.x).toBe(42);
    expect(usable.w).toBe(718);

    const leftAnchor = getLayerAnchor('left', 760, 440, usable);
    expect(leftAnchor).toEqual({ x: 42, y: 440 });

    const rightBtnAbs = toAbsolutePosition(-40, -100, 'right', 760, 440, usable);
    expect(rightBtnAbs).toEqual({ x: 720, y: 340 });

    const mirroredX = mirrorXInUsableArea(rightBtnAbs.x, usable);
    expect(mirroredX).toBe(82);
  });

  test.each([
    {
      label: 'exclude は実機セーフエリア4辺を除外する',
      policy: 'exclude' as const,
      insets: { top: 0, right: 34, bottom: 0, left: 47 },
      expected: { x: 47, y: 0, w: 844 - 47 - 34, h: 390 },
    },
    {
      label: 'exclude は上下インセットも除外する',
      policy: 'exclude' as const,
      insets: { top: 10, right: 47, bottom: 21, left: 47 },
      expected: { x: 47, y: 10, w: 844 - 94, h: 390 - 31 },
    },
    {
      label: 'include は実機セーフエリア指定時も全面',
      policy: 'include' as const,
      insets: { top: 0, right: 34, bottom: 0, left: 47 },
      expected: { x: 0, y: 0, w: 844, h: 390 },
    },
    {
      label: 'インセットが画面より大きくても幅・高さは負にならない',
      policy: 'exclude' as const,
      insets: { top: 300, right: 500, bottom: 300, left: 500 },
      expected: { x: 500, y: 300, w: 0, h: 0 },
    },
  ])('getUsableBounds 実機セーフエリア指定: $label', ({ policy, insets, expected }) => {
    expect(getUsableBounds(844, 390, 'landscape', policy, insets)).toEqual(expected);
  });
});
