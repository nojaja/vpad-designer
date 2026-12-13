import { describe, expect, test } from 'vitest';
import {
  computeInventoryBarWidth,
  computeInventorySlotLayout,
  getLayerAnchor,
  inferLayerFromX,
  toAbsolutePosition,
  toLayerRelativePosition,
} from '../../src/schema/layout.ts';

describe('schema/layout レイヤー起点座標計算', () => {
  const W = 760;
  const H = 440;

  test.each([
    ['left', 0, H],
    ['center', W / 2, H],
    ['right', W, H],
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
});
