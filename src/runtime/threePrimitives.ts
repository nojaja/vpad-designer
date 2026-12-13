import * as THREE from 'three';

/**
 * 1. 処理名: 2D座標配列型
 * 2. 処理概要: 折れ線・多角形描画用の [x, y] タプル配列を表す
 * 3. 実装理由: Three.js の BufferGeometry 生成を簡潔に統一するため
 */
export type PolyPoint = readonly [number, number];

/**
 * 1. 処理名: テキスト描画オプション型
 * 2. 処理概要: CanvasTexture で生成するテキストのフォント・色・配置を指定する
 * 3. 実装理由: ラベル・サブラベル・HUD・注釈のテキストスタイルを統一管理するため
 */
export interface TextDrawOptions {
  font: string;
  color: string;
  align?: 'left' | 'center' | 'right';
  opacity?: number;
  userData?: Record<string, unknown>;
}

/**
 * 1. 処理名: キャッシュ済みテキストテクスチャ型
 * 2. 処理概要: 生成した CanvasTexture と論理ピクセルサイズを保持する
 * 3. 実装理由: 60fps ループでの CanvasTexture 再生成を回避しメモリリークを防ぐため
 */
export interface CachedTextEntry {
  texture: THREE.CanvasTexture;
  width: number;
  height: number;
}

/**
 * 1. 処理名: テキストテクスチャキャッシュ管理クラス
 * 2. 処理概要: 文字列・フォント・色ごとの CanvasTexture をキャッシュし上限超過時に古いものを解放する
 * 3. 実装理由: Three.js 描画の高速化と WebGL テクスチャリーク防止を両立するため
 */
export class TextTextureCache {
  private readonly cache = new Map<string, CachedTextEntry>();
  private readonly maxEntries = 280;

  /**
   * 1. 処理名: テキストテクスチャ取得または生成
   * 2. 処理概要: キャッシュに一致するテクスチャがあれば再利用し、なければ新規生成する
   * 3. 実装理由: 同一ラベルの毎フレーム描画負荷を最小化するため
   *
   * @param text 描画文字列
   * @param font CSSフォント指定
   * @param color 文字色
   * @returns キャッシュエントリ（DOM非対応環境では null）
   */
  public getOrCreate(text: string, font: string, color: string): CachedTextEntry | null {
    if (typeof document === 'undefined') return null;
    const key = `${font}|${color}|${text}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const dpr = 2;
    ctx.font = font;
    const metrics = ctx.measureText(text);
    const w = Math.max(8, Math.ceil(metrics.width) + 8);
    const h = Math.max(14, Math.ceil(parseFontSize(font) * 1.45));
    canvas.width = w * dpr;
    canvas.height = h * dpr;

    ctx.scale(dpr, dpr);
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2);

    const texture = new THREE.CanvasTexture(canvas);
    texture.flipY = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;

    if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.get(oldestKey)?.texture.dispose();
        this.cache.delete(oldestKey);
      }
    }

    const entry = { texture, width: w, height: h };
    this.cache.set(key, entry);
    return entry;
  }

  /**
   * 1. 処理名: テクスチャキャッシュ全破棄
   * 2. 処理概要: 保持している全 CanvasTexture を WebGL から解放する
   * 3. 実装理由: レンダラー破棄時の GPU メモリリークを防ぐため
   *
   * @returns なし
   */
  public dispose(): void {
    for (const entry of this.cache.values()) {
      entry.texture.dispose();
    }
    this.cache.clear();
  }
}

/**
 * 1. 処理名: フォントサイズ抽出ヘルパー
 * 2. 処理概要: CSS フォント文字列から px サイズ数値を抽出する
 * 3. 実装理由: テキスト用キャンバスの高さをフォントサイズに合わせて自動決定するため
 *
 * @param font CSSフォント文字列
 * @returns フォントサイズ（px）
 */
function parseFontSize(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  return match ? Number(match[1]) : 11;
}

/**
 * 1. 処理名: 角丸矩形 Shape 生成ヘルパー
 * 2. 処理概要: 指定座標・サイズ・角丸半径から THREE.Shape を構築する
 * 3. 実装理由: ボタン・スライダー・パネルの角丸塗りと線画で形状定義を共有するため
 *
 * @param x 左上X
 * @param y 左上Y
 * @param w 幅
 * @param h 高さ
 * @param r 角丸半径
 * @returns THREE.Shape
 */
function createRoundRectShape(x: number, y: number, w: number, h: number, r: number): THREE.Shape {
  // 図鑑リファレンスの Canvas2D arcTo と同じく、角は真円弧で構成する（二次曲線だとピル端が角張る）
  const rad = Math.min(r, w / 2, h / 2);
  const half = Math.PI / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + rad, y);
  shape.lineTo(x + w - rad, y);
  shape.absarc(x + w - rad, y + rad, rad, -half, 0, false);
  shape.lineTo(x + w, y + h - rad);
  shape.absarc(x + w - rad, y + h - rad, rad, 0, half, false);
  shape.lineTo(x + rad, y + h);
  shape.absarc(x + rad, y + h - rad, rad, half, Math.PI, false);
  shape.lineTo(x, y + rad);
  shape.absarc(x + rad, y + rad, rad, Math.PI, Math.PI + half, false);
  return shape;
}

/**
 * 1. 処理名: 共通塗りつぶしメッシュ生成・追加
 * 2. 処理概要: 指定ジオメトリと色で MeshBasicMaterial メッシュを生成し親へ追加する
 * 3. 実装理由: 矩形・角丸矩形・円・扇形のメッシュ生成ロジックの重複を排除するため
 *
 * @param parent 追加先 Object3D
 * @param geom BufferGeometry
 * @param px 配置X座標
 * @param py 配置Y座標
 * @param z Z座標
 * @param color 塗り色
 * @param opacity 不透明度
 * @param userData 任意メタデータ
 * @returns 生成された Mesh
 */
function addFillMesh(
  parent: THREE.Object3D,
  geom: THREE.BufferGeometry,
  px: number,
  py: number,
  z: number,
  color: string,
  opacity: number,
  userData?: Record<string, unknown>,
): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(px, py, z);
  if (userData) Object.assign(mesh.userData, userData);
  parent.add(mesh);
  return mesh;
}

/**
 * 1. 処理名: 矩形塗りつぶし追加
 * 2. 処理概要: 指定位置に塗りつぶし矩形メッシュを追加する
 * 3. 実装理由: 背景・HUD・HPバー等の基本矩形描画を簡潔化するため
 *
 * @param parent 追加先 Object3D
 * @param x 左上X
 * @param y 左上Y
 * @param w 幅
 * @param h 高さ
 * @param z Z座標
 * @param color 塗り色
 * @param opacity 不透明度
 * @param userData 任意メタデータ
 * @returns 生成された Mesh
 */
export function addRectFill(
  parent: THREE.Object3D,
  x: number,
  y: number,
  w: number,
  h: number,
  z: number,
  color: string,
  opacity = 1,
  userData?: Record<string, unknown>,
): THREE.Mesh {
  const geom = new THREE.PlaneGeometry(Math.max(0.5, w), Math.max(0.5, h));
  return addFillMesh(parent, geom, x + w / 2, y + h / 2, z, color, opacity, userData);
}

/**
 * 1. 処理名: 角丸矩形塗りつぶし追加
 * 2. 処理概要: 角丸矩形の塗りつぶしメッシュを生成しシーンへ追加する
 * 3. 実装理由: ボタン・ピル・スライダー・車両のワイヤーフレーム塗りを描画するため
 *
 * @param parent 追加先 Object3D
 * @param x 左上X
 * @param y 左上Y
 * @param w 幅
 * @param h 高さ
 * @param r 角丸半径
 * @param z Z座標
 * @param color 塗り色
 * @param opacity 不透明度
 * @param userData 任意メタデータ
 * @returns 生成された Mesh
 */
export function addRoundRectFill(
  parent: THREE.Object3D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  z: number,
  color: string,
  opacity = 1,
  userData?: Record<string, unknown>,
): THREE.Mesh {
  const geom = new THREE.ShapeGeometry(createRoundRectShape(x, y, w, h, r), 10);
  return addFillMesh(parent, geom, 0, 0, z, color, opacity, userData);
}

/**
 * 1. 処理名: 区間クリップ済み角丸矩形塗りつぶし追加
 * 2. 処理概要: 角丸矩形のうち指定X区間 [clipLeft, clipRight] に入る領域のみを切り出して塗りつぶす
 * 3. 実装理由: アナログスライダーのFULLゾーンや進捗バーをカプセル外枠に沿って綺麗にクリップ描画するため
 *
 * @param parent 追加先 Object3D
 * @param x 角丸矩形の左上X
 * @param y 角丸矩形の左上Y
 * @param w 角丸矩形の幅
 * @param h 角丸矩形の高さ
 * @param r 角丸半径
 * @param clipLeft クリップ左端X
 * @param clipRight クリップ右端X
 * @param z Z座標
 * @param color 塗り色
 * @param opacity 不透明度
 * @param userData 任意メタデータ
 * @returns 生成された Mesh（区間が空の場合は null）
 */
export function addClippedRoundRectFill(
  parent: THREE.Object3D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  clipLeft: number,
  clipRight: number,
  z: number,
  color: string,
  opacity = 1,
  userData?: Record<string, unknown>,
): THREE.Mesh | null {
  const x0 = Math.max(x, clipLeft);
  const x1 = Math.min(x + w, clipRight);
  if (x1 - x0 <= 0.5) return null;

  const rad = Math.min(r, w / 2, h / 2);
  const cxL = x + rad;
  const cxR = x + w - rad;
  const steps = 16;
  const topPts: [number, number][] = [];
  const bottomPts: [number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const px = x0 + ((x1 - x0) * i) / steps;
    const dx = px < cxL ? cxL - px : px > cxR ? px - cxR : 0;
    const dy = Math.sqrt(Math.max(0, rad * rad - dx * dx));
    const inset = rad - dy;
    topPts.push([px, y + inset]);
    bottomPts.push([px, y + h - inset]);
  }

  const shape = new THREE.Shape();
  shape.moveTo(topPts[0][0], topPts[0][1]);
  for (let i = 1; i < topPts.length; i++) {
    shape.lineTo(topPts[i][0], topPts[i][1]);
  }
  for (let i = bottomPts.length - 1; i >= 0; i--) {
    shape.lineTo(bottomPts[i][0], bottomPts[i][1]);
  }
  shape.closePath();

  const geom = new THREE.ShapeGeometry(shape);
  return addFillMesh(parent, geom, 0, 0, z, color, opacity, userData);
}

/**
 * 1. 処理名: 折れ線描画追加
 * 2. 処理概要: 頂点配列から実線または破線の Three.js Line を構築し追加する
 * 3. 実装理由: グリッド・ガイド線・射線・矩形枠・円弧を統一的に描画するため
 *
 * @param parent 追加先 Object3D
 * @param points 頂点座標配列
 * @param z Z座標
 * @param color 線色
 * @param opacity 不透明度
 * @param dashed 破線フラグ
 * @param closed 終点と始点を閉じるか
 * @param userData 任意メタデータ
 * @returns 生成された Line
 */
export function addPolyline(
  parent: THREE.Object3D,
  points: PolyPoint[],
  z: number,
  color: string,
  opacity = 1,
  dashed = false,
  closed = false,
  userData?: Record<string, unknown>,
): THREE.Line {
  const pts = points.map(([px, py]) => new THREE.Vector3(px, py, z));
  if (closed && pts.length > 0) {
    pts.push(pts[0].clone());
  }
  const geom = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color, transparent: opacity < 1, opacity, dashSize: 5, gapSize: 4 })
    : new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
  const line = new THREE.Line(geom, mat);
  if (dashed) {
    line.computeLineDistances();
  }
  if (userData) Object.assign(line.userData, userData);
  parent.add(line);
  return line;
}

/**
 * 1. 処理名: 太線セグメント頂点追加ヘルパー
 * 2. 処理概要: 線分 a→b を線幅 width の矩形（2三角形）として頂点配列へ追記する
 * 3. 実装理由: WebGL の Line は線幅1px固定のため、Canvas2D の lineWidth 相当を塗りメッシュで再現するため
 *
 * @param out 頂点座標の出力配列（x, y, z の並び）
 * @param a 始点
 * @param b 終点
 * @param hw 線幅の半分
 * @returns なし
 */
function pushThickSegment(out: number[], a: PolyPoint, b: PolyPoint, hw: number): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const nx = (-dy / len) * hw;
  const ny = (dx / len) * hw;
  const a0 = [a[0] + nx, a[1] + ny];
  const a1 = [a[0] - nx, a[1] - ny];
  const b0 = [b[0] + nx, b[1] + ny];
  const b1 = [b[0] - nx, b[1] - ny];
  out.push(a0[0], a0[1], 0, a1[0], a1[1], 0, b0[0], b0[1], 0);
  out.push(b0[0], b0[1], 0, a1[0], a1[1], 0, b1[0], b1[1], 0);
}

/**
 * 1. 処理名: 太線ラウンド結合頂点追加ヘルパー
 * 2. 処理概要: 折れ線の結合点に半径 hw の円盤（扇形三角形群）を頂点配列へ追記する
 * 3. 実装理由: 太線セグメント同士の継ぎ目に生じる隙間を埋めるため
 *
 * @param out 頂点座標の出力配列
 * @param p 結合点
 * @param hw 線幅の半分
 * @returns なし
 */
function pushRoundJoin(out: number[], p: PolyPoint, hw: number): void {
  const steps = 8;
  for (let i = 0; i < steps; i += 1) {
    const a0 = (Math.PI * 2 * i) / steps;
    const a1 = (Math.PI * 2 * (i + 1)) / steps;
    out.push(p[0], p[1], 0);
    out.push(p[0] + Math.cos(a0) * hw, p[1] + Math.sin(a0) * hw, 0);
    out.push(p[0] + Math.cos(a1) * hw, p[1] + Math.sin(a1) * hw, 0);
  }
}

/**
 * 1. 処理名: 太線折れ線追加
 * 2. 処理概要: 頂点配列から指定線幅の折れ線を塗りメッシュとして構築し追加する
 * 3. 実装理由: 図鑑リファレンスの lineWidth（1.3〜2.2px 等）を WebGL 上で忠実に再現するため
 *
 * @param parent 追加先 Object3D
 * @param points 頂点座標配列
 * @param z Z座標
 * @param color 線色
 * @param width 線幅（論理px）
 * @param opacity 不透明度（重なり部分の濃淡を避けるため 1 を推奨）
 * @param closed 終点と始点を閉じるか
 * @param userData 任意メタデータ（strokeWidth を自動付与）
 * @returns 生成された Mesh
 */
export function addThickPolyline(
  parent: THREE.Object3D,
  points: PolyPoint[],
  z: number,
  color: string,
  width: number,
  opacity = 1,
  closed = false,
  userData?: Record<string, unknown>,
): THREE.Mesh {
  const hw = width / 2;
  const pts = closed && points.length > 0 ? [...points, points[0]] : points;
  const verts: number[] = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    pushThickSegment(verts, pts[i], pts[i + 1], hw);
  }
  const joints = closed ? points : points.slice(1, -1);
  for (const p of joints) {
    pushRoundJoin(verts, p, hw);
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  return addFillMesh(parent, geom, 0, 0, z, color, opacity, { ...userData, strokeWidth: width });
}

/**
 * 1. 処理名: 太線角丸矩形枠追加
 * 2. 処理概要: 角丸矩形の輪郭を指定線幅の塗りメッシュとして追加する
 * 3. 実装理由: スライダー等のカプセル外枠をリファレンスの lineWidth どおりに描画するため
 *
 * @param parent 追加先 Object3D
 * @param x 左上X
 * @param y 左上Y
 * @param w 幅
 * @param h 高さ
 * @param r 角丸半径
 * @param z Z座標
 * @param color 線色
 * @param width 線幅（論理px）
 * @param userData 任意メタデータ
 * @returns 生成された Mesh
 */
export function addThickRoundRectLine(
  parent: THREE.Object3D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  z: number,
  color: string,
  width: number,
  userData?: Record<string, unknown>,
): THREE.Mesh {
  const shape = createRoundRectShape(x, y, w, h, r);
  const pts = shape.getSpacedPoints(96).map((p) => [p.x, p.y] as const);
  return addThickPolyline(parent, pts, z, color, width, 1, true, userData);
}

/**
 * 1. 処理名: テキストボックス幅推定
 * 2. 処理概要: 等幅フォント近似（1文字 0.6em）で文字幅を見積もり、左右余白 8px を加えた幅を返す
 * 3. 実装理由: DOM 非対応環境（ヘッドレステスト等）でも注釈タグ寸法（measureText 幅 + 8px）を決定するため
 *
 * @param text 対象文字列
 * @param font CSSフォント指定
 * @returns ボックス幅（論理px）
 */
export function estimateTextBoxWidth(text: string, font: string): number {
  return text.length * parseFontSize(font) * 0.6 + 8;
}

/**
 * 1. 処理名: 角丸矩形枠線追加
 * 2. 処理概要: 角丸矩形の輪郭線（実線/破線）を追加する
 * 3. 実装理由: ボタン・スライダー・メニュー枠のワイヤーフレーム輪郭を描画するため
 *
 * @param parent 追加先 Object3D
 * @param x 左上X
 * @param y 左上Y
 * @param w 幅
 * @param h 高さ
 * @param r 角丸半径
 * @param z Z座標
 * @param color 線色
 * @param opacity 不透明度
 * @param dashed 破線フラグ
 * @param userData 任意メタデータ
 * @returns 生成された Line
 */
export function addRoundRectLine(
  parent: THREE.Object3D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  z: number,
  color: string,
  opacity = 1,
  dashed = false,
  userData?: Record<string, unknown>,
): THREE.Line {
  const shape = createRoundRectShape(x, y, w, h, r);
  const spaced = shape.getSpacedPoints(36).map((p) => [p.x, p.y] as const);
  return addPolyline(parent, spaced, z, color, opacity, dashed, true, userData);
}

/**
 * 1. 処理名: 円塗りつぶし追加
 * 2. 処理概要: 指定中心と半径の塗りつぶし円メッシュを追加する
 * 3. 実装理由: スティック・ボタン・自機・弾丸・着弾円を描画するため
 *
 * @param parent 追加先 Object3D
 * @param cx 中心X
 * @param cy 中心Y
 * @param r 半径
 * @param z Z座標
 * @param color 塗り色
 * @param opacity 不透明度
 * @param userData 任意メタデータ
 * @returns 生成された Mesh
 */
export function addCircleFill(
  parent: THREE.Object3D,
  cx: number,
  cy: number,
  r: number,
  z: number,
  color: string,
  opacity = 1,
  userData?: Record<string, unknown>,
): THREE.Mesh {
  const geom = new THREE.CircleGeometry(Math.max(0.5, r), 36);
  return addFillMesh(parent, geom, cx, cy, z, color, opacity, userData);
}

/**
 * 1. 処理名: 円周線追加
 * 2. 処理概要: 指定中心と半径の円周線（実線または破線）を追加する
 * 3. 実装理由: スティック外周・プライマリ内周・デッドゾーン・波紋・サムゾーンを描画するため
 *
 * @param parent 追加先 Object3D
 * @param cx 中心X
 * @param cy 中心Y
 * @param r 半径
 * @param z Z座標
 * @param color 線色
 * @param opacity 不透明度
 * @param dashed 破線フラグ
 * @param userData 任意メタデータ
 * @returns 生成された Line
 */
export function addCircleLine(
  parent: THREE.Object3D,
  cx: number,
  cy: number,
  r: number,
  z: number,
  color: string,
  opacity = 1,
  dashed = false,
  userData?: Record<string, unknown>,
): THREE.Line {
  const segments = 48;
  const pts: PolyPoint[] = [];
  for (let i = 0; i < segments; i += 1) {
    const a = (Math.PI * 2 * i) / segments;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return addPolyline(parent, pts, z, color, opacity, dashed, true, userData);
}

/**
 * 1. 処理名: 扇形（視界コーン）塗りつぶし追加
 * 2. 処理概要: 指定角度範囲の扇形メッシュを追加する
 * 3. 実装理由: パターン#06の視界コーンを Three.js で描画するため
 *
 * @param parent 追加先 Object3D
 * @param cx 中心X
 * @param cy 中心Y
 * @param r 半径
 * @param startAngle 開始角度（ラジアン）
 * @param endAngle 終了角度（ラジアン）
 * @param z Z座標
 * @param color 塗り色
 * @param opacity 不透明度
 * @param userData 任意メタデータ
 * @returns 生成された Mesh
 */
export function addSectorFill(
  parent: THREE.Object3D,
  cx: number,
  cy: number,
  r: number,
  startAngle: number,
  endAngle: number,
  z: number,
  color: string,
  opacity = 1,
  userData?: Record<string, unknown>,
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(cx, cy);
  shape.absarc(cx, cy, r, startAngle, endAngle, false);
  shape.lineTo(cx, cy);
  const geom = new THREE.ShapeGeometry(shape, 24);
  return addFillMesh(parent, geom, 0, 0, z, color, opacity, userData);
}

/**
 * 1. 処理名: テキストメッシュ追加
 * 2. 処理概要: CanvasTexture キャッシュからテキストプレーンを生成しシーンへ追加する
 * 3. 実装理由: 日本語ラベル・アイコン・数値表示を WebGL キャンバス上に鮮明に描画するため
 *
 * @param parent 追加先 Object3D
 * @param text 表示文字列
 * @param x 基準X座標
 * @param y 基準Y座標
 * @param z Z座標
 * @param opts テキストスタイル設定
 * @param cache テクスチャキャッシュ
 * @returns 生成された Object3D
 */
export function addTextMesh(
  parent: THREE.Object3D,
  text: string,
  x: number,
  y: number,
  z: number,
  opts: TextDrawOptions,
  cache: TextTextureCache,
): THREE.Object3D {
  const entry = cache.getOrCreate(text, opts.font, opts.color);
  if (!entry) {
    const dummy = new THREE.Object3D();
    dummy.position.set(x, y, z);
    dummy.userData = { textLabel: text, ...opts.userData };
    parent.add(dummy);
    return dummy;
  }

  const geom = new THREE.PlaneGeometry(entry.width, entry.height);
  const mat = new THREE.MeshBasicMaterial({
    map: entry.texture,
    transparent: true,
    opacity: opts.opacity ?? 1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geom, mat);
  const align = opts.align ?? 'center';
  const offsetX = align === 'left' ? entry.width / 2 : align === 'right' ? -entry.width / 2 : 0;
  mesh.position.set(x + offsetX, y, z);
  mesh.userData = { textLabel: text, ...opts.userData };
  parent.add(mesh);
  return mesh;
}

/**
 * 1. 処理名: シーンリソース解放
 * 2. 処理概要: シーン内の全メッシュ・ラインのジオメトリとマテリアルを破棄する
 * 3. 実装理由: 毎フレーム再構築される一時ジオメトリによる GPU メモリリークを防ぐため
 *
 * @param scene 対象 Three.js Scene
 * @returns なし
 */
export function disposeSceneResources(scene: THREE.Scene): void {
  scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) m.dispose();
      } else {
        obj.material.dispose();
      }
    }
  });
}
