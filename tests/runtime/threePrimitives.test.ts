import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import {
  addRoundRectFill,
  addThickPolyline,
  addThickRoundRectLine,
  estimateTextBoxWidth,
} from '../../src/runtime/threePrimitives.ts';

/**
 * 1. 処理名: メッシュ頂点列取得ヘルパー
 * 2. 処理概要: Mesh の position 属性から [x, y] の配列を取り出す
 * 3. 実装理由: 生成ジオメトリの形状検証を簡潔に記述するため
 *
 * @param mesh 対象メッシュ
 * @returns 頂点座標配列
 */
function readVertices(mesh: THREE.Mesh): Array<[number, number]> {
  const attr = mesh.geometry.getAttribute('position');
  const out: Array<[number, number]> = [];
  for (let i = 0; i < attr.count; i += 1) {
    out.push([attr.getX(i), attr.getY(i)]);
  }
  return out;
}

describe('threePrimitives', () => {
  test('角丸矩形のピル端はリファレンス(arcTo)と同じ真円弧で構成される', () => {
    const scene = new THREE.Scene();
    const left = 100;
    const top = 200;
    const w = 186;
    const h = 34;
    const rad = 17;
    const mesh = addRoundRectFill(scene, left, top, w, h, rad, 0, '#ffffff');

    // 左端キャップ領域の頂点はすべて左側円弧中心から半径 rad 上（または内側の直線部）に乗る
    const capVerts = readVertices(mesh).filter(([vx]) => vx < left + rad - 0.5);
    expect(capVerts.length).toBeGreaterThan(4);
    for (const [vx, vy] of capVerts) {
      expect(Math.hypot(vx - (left + rad), vy - (top + rad))).toBeCloseTo(rad, 3);
    }
  });

  test('太線折れ線は指定線幅を持つ塗りメッシュとして構築される', () => {
    const scene = new THREE.Scene();
    const mesh = addThickPolyline(
      scene,
      [
        [0, 0],
        [100, 0],
      ],
      1,
      '#334155',
      1.6,
      1,
      false,
      { kind: 'test_line' },
    );

    expect(mesh).toBeInstanceOf(THREE.Mesh);
    expect(mesh.userData.kind).toBe('test_line');
    expect(mesh.userData.strokeWidth).toBe(1.6);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox as THREE.Box3;
    expect(box.max.y - box.min.y).toBeCloseTo(1.6, 3);
    expect(box.min.x).toBeCloseTo(0, 3);
    expect(box.max.x).toBeCloseTo(100, 3);
  });

  test('太線角丸矩形枠は外形の外側へ線幅の半分だけ広がる', () => {
    const scene = new THREE.Scene();
    const mesh = addThickRoundRectLine(scene, 10, 20, 186, 34, 17, 1, '#334155', 2.2, { kind: 'outline' });

    expect(mesh.userData.strokeWidth).toBe(2.2);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox as THREE.Box3;
    expect(box.min.x).toBeCloseTo(10 - 1.1, 1);
    expect(box.max.x).toBeCloseTo(196 + 1.1, 1);
    expect(box.min.y).toBeCloseTo(20 - 1.1, 1);
    expect(box.max.y).toBeCloseTo(54 + 1.1, 1);
  });

  test('DOM非対応環境ではテキストボックス幅を等幅フォント近似(0.6em/字)+8pxで推定する', () => {
    expect(estimateTextBoxWidth('ABCD', '700 8.5px ui-monospace, monospace')).toBeCloseTo(4 * 8.5 * 0.6 + 8, 5);
  });
});
