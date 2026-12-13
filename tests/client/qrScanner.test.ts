import { describe, expect, test, vi } from 'vitest';

vi.mock('jsqr', () => ({
  default: vi.fn((data: Uint8ClampedArray) => {
    if (data[0] === 1) {
      return { data: 'https://example.com/?mode=client&room=qrRoom77' };
    }
    if (data[0] === 2) {
      return { data: 'https://example.com/?mode=editor&room=ignored' };
    }
    return null;
  }),
}));

import { scanVideoFrameForRoomId } from '../../src/client/QrScannerPanel.tsx';

/**
 * 1. 処理名: モック Canvas 生成ヘルパー
 * 2. 処理概要: drawImage と getImageData を備えた軽量 canvas モックを返す
 * 3. 実装理由: Node 環境で DOM Canvas なしに QR フレーム解析ロジックを検証するため
 *
 * @param firstByte 先頭ピクセルバイト値（jsQR モックの分岐制御用）
 * @returns HTMLCanvasElement 互換モック
 */
function createMockCanvas(firstByte: number): HTMLCanvasElement {
  const ctx = {
    drawImage: vi.fn(),
    getImageData: vi.fn(() => ({
      data: new Uint8ClampedArray([firstByte, 0, 0, 255]),
      width: 1,
      height: 1,
    })),
  };
  return {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement;
}

describe('scanVideoFrameForRoomId', () => {
  test.each([
    { readyState: 1, videoWidth: 640, videoHeight: 480, firstByte: 1, expected: null },
    { readyState: 2, videoWidth: 0, videoHeight: 480, firstByte: 1, expected: null },
    { readyState: 2, videoWidth: 640, videoHeight: 480, firstByte: 0, expected: null },
    { readyState: 2, videoWidth: 640, videoHeight: 480, firstByte: 2, expected: null },
    { readyState: 2, videoWidth: 640, videoHeight: 480, firstByte: 1, expected: 'qrRoom77' },
  ])(
    'readyState=$readyState, size=$videoWidthx$videoHeight, byte=$firstByte -> $expected',
    ({ readyState, videoWidth, videoHeight, firstByte, expected }) => {
      const video = { readyState, videoWidth, videoHeight } as HTMLVideoElement;
      const canvas = createMockCanvas(firstByte);
      expect(scanVideoFrameForRoomId(video, canvas)).toBe(expected);
    },
  );
});
