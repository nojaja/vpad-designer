import { describe, expect, test } from 'vitest';
import {
  computeClientViewport,
  mapDeviceInsetsToLogical,
  parseInsetPx,
  shouldSuggestHomeScreenInstall,
  toClientLogicalCoords,
} from '../../src/client/clientViewport.ts';
import { createEmptyProject } from '../../src/schema/presets.ts';
import type { VPadProject } from '../../src/schema/types.ts';

/**
 * 1. 処理名: 向き固定プロジェクト生成ヘルパー
 * 2. 処理概要: 指定向き・向き切替禁止のプロジェクトを返す
 * 3. 実装理由: 回転要否判定のテストケースを簡潔に記述するため
 *
 * @param orientation 画面の向き
 * @returns VPadProject
 */
function lockedProject(orientation: 'portrait' | 'landscape'): VPadProject {
  const p = createEmptyProject();
  p.canvas.orientation = orientation;
  p.canvas.allowOrientationSwitch = false;
  return p;
}

describe('computeClientViewport', () => {
  test.each([
    {
      label: '未受信は実測サイズそのまま',
      project: null,
      vw: 390,
      vh: 844,
      expected: { logicalW: 390, logicalH: 844, rotated: false },
    },
    {
      label: '横向き固定×縦持ちは90度回転',
      project: lockedProject('landscape'),
      vw: 390,
      vh: 844,
      expected: { logicalW: 844, logicalH: 390, rotated: true },
    },
    {
      label: '横向き固定×横持ちは回転なし',
      project: lockedProject('landscape'),
      vw: 844,
      vh: 390,
      expected: { logicalW: 844, logicalH: 390, rotated: false },
    },
    {
      label: '縦向き固定×横持ちは90度回転',
      project: lockedProject('portrait'),
      vw: 844,
      vh: 390,
      expected: { logicalW: 390, logicalH: 844, rotated: true },
    },
    {
      label: '最小240にクランプ',
      project: null,
      vw: 100,
      vh: 120,
      expected: { logicalW: 240, logicalH: 240, rotated: false },
    },
  ])('$label', ({ project, vw, vh, expected }) => {
    expect(computeClientViewport(project, vw, vh)).toEqual(expected);
  });
});

describe('mapDeviceInsetsToLogical', () => {
  const physical = { top: 47, right: 1, bottom: 34, left: 2 };

  test('回転なしは物理インセットをそのまま返す', () => {
    expect(mapDeviceInsetsToLogical(physical, false)).toEqual(physical);
  });

  test('時計回り90度回転時は left←top, top←right, right←bottom, bottom←left で変換する', () => {
    expect(mapDeviceInsetsToLogical(physical, true)).toEqual({ top: 1, right: 34, bottom: 2, left: 47 });
  });
});

describe('parseInsetPx', () => {
  test.each([
    { input: '47px', expected: 47 },
    { input: '33.5px', expected: 33.5 },
    { input: '0px', expected: 0 },
    { input: '', expected: 0 },
    { input: 'auto', expected: 0 },
    { input: '-3px', expected: 0 },
  ])('"$input" → $expected', ({ input, expected }) => {
    expect(parseInsetPx(input)).toBe(expected);
  });
});

describe('toClientLogicalCoords', () => {
  const rect = { left: 0, top: 0, right: 390, bottom: 844, width: 390, height: 844 };

  test('回転時は物理Y→論理X、物理(右端-X)→論理Yへ逆変換する', () => {
    expect(toClientLogicalCoords(rect, 390, 0, 844, 390, true)).toEqual({ x: 0, y: 0 });
    expect(toClientLogicalCoords(rect, 0, 844, 844, 390, true)).toEqual({ x: 844, y: 390 });
  });

  test('回転なしはそのまま線形変換する', () => {
    const r = { left: 10, top: 20, right: 400, bottom: 864, width: 390, height: 844 };
    expect(toClientLogicalCoords(r, 205, 442, 390, 844, false)).toEqual({ x: 195, y: 422 });
  });
});

describe('shouldSuggestHomeScreenInstall', () => {
  const IPHONE_UA =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const IPADOS_UA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  const ANDROID_UA =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36';

  test.each([
    { label: 'iPhone Safari タブ内', ua: IPHONE_UA, standalone: false, touch: 5, expected: true },
    { label: 'iPhone スタンドアロン起動', ua: IPHONE_UA, standalone: true, touch: 5, expected: false },
    { label: 'iPadOS（Mac表記＋タッチ）', ua: IPADOS_UA, standalone: false, touch: 5, expected: true },
    { label: 'Mac デスクトップ（タッチなし）', ua: IPADOS_UA, standalone: false, touch: 0, expected: false },
    { label: 'Android', ua: ANDROID_UA, standalone: false, touch: 5, expected: false },
  ])('$label → $expected', ({ ua, standalone, touch, expected }) => {
    expect(shouldSuggestHomeScreenInstall(ua, standalone, touch)).toBe(expected);
  });
});
