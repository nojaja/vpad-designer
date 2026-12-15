import { evaluateExpression } from '../schema/expressionEval.ts';
import { computeInventorySlotPositions, resolveTouchArea, toAbsolutePosition } from '../schema/layout.ts';
import type { ControlNode, StatePrimitive, UILayer, VPadProject } from '../schema/types.ts';

const DEFAULT_INK = '#0f172a';
const DEFAULT_SUB = '#334155';

/**
 * 1. 処理名: XML特殊文字エスケープ
 * 2. 処理概要: SVG属性値やテキストノード内の特殊文字を安全にエスケープする
 * 3. 実装理由: ラベル内の記号（&, <, >, "）によるSVG構文破壊を防ぐため
 *
 * @param text エスケープ対象文字列
 * @returns エスケープ済み文字列
 */
function escapeXml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

/**
 * 1. 処理名: ドットパス上書きヘルパー
 * 2. 処理概要: stateOverrides.patch のドットパスを複製コントロールへ適用する
 * 3. 実装理由: SVG描画時に初期状態で有効なオーバーライドを反映するため
 *
 * @param target 対象オブジェクト
 * @param dotPath ドット区切りキー
 * @param value 設定値
 * @returns なし
 */
function applyPatchPath(target: Record<string, unknown>, dotPath: string, value: unknown): void {
  const parts = dotPath.split('.');
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const k = parts[i];
    if (typeof cur[k] !== 'object' || cur[k] === null) cur[k] = {};
    cur = cur[k] as Record<string, unknown>;
  }
  const last = parts[parts.length - 1];
  if (last) cur[last] = value;
}

/**
 * 1. 処理名: SVG表示対象判定ヘルパー
 * 2. 処理概要: コントロールとレイヤーのステートマシン・条件式を評価しSVG描画対象かを返す
 * 3. 実装理由: resolveControlForSvg の認知的複雑度を10以下に抑えるため
 *
 * @param rawCtrl 元コントロール
 * @param layer 所属レイヤー
 * @param stateEnv 初期状態マップ
 * @param activeStateId 評価対象ステートID
 * @returns 表示対象であれば true
 */
function isSvgControlVisible(
  rawCtrl: ControlNode,
  layer: UILayer | undefined,
  stateEnv: Record<string, StatePrimitive>,
  activeStateId: string | undefined,
): boolean {
  if (rawCtrl.visible === false || rawCtrl.type === 'ui_hud') return false;
  if (layer?.visibleInStates?.length && activeStateId && !layer.visibleInStates.includes(activeStateId)) {
    return false;
  }
  const evalCtx = { state: stateEnv, player: {}, nearChecker: () => false };
  if (rawCtrl.visibleWhen && !evaluateExpression(rawCtrl.visibleWhen, evalCtx)) return false;
  return true;
}

/**
 * 1. 処理名: 初期状態コントロール解決ヘルパー
 * 2. 処理概要: 指定ステートと初期状態に基づき表示されるコントロールを絶対座標解決して返す
 * 3. 実装理由: グリッド・HUD・アクター等を除いた純粋なUI配置をSVGへ正確に反映するため
 *
 * @param rawCtrl 元コントロール
 * @param layerMap レイヤーIDマップ
 * @param project プロジェクトデータ
 * @param activeStateId 評価対象ステートID
 * @returns 解決済みコントロール（非表示またはHUDの場合は null）
 */
function resolveControlForSvg(
  rawCtrl: ControlNode,
  layerMap: Map<string, UILayer>,
  project: VPadProject,
  activeStateId: string | undefined,
): ControlNode | null {
  const layer = rawCtrl.layerId ? layerMap.get(rawCtrl.layerId) : undefined;
  const stateEnv: Record<string, StatePrimitive> = {
    ...project.initialState,
    ...(activeStateId ? { currentState: activeStateId } : {}),
  };
  if (!isSvgControlVisible(rawCtrl, layer, stateEnv, activeStateId)) return null;

  const ctrl = JSON.parse(JSON.stringify(rawCtrl)) as ControlNode;
  const evalCtx = { state: stateEnv, player: {}, nearChecker: () => false };
  for (const ov of ctrl.stateOverrides ?? []) {
    if (!evaluateExpression(ov.when, evalCtx)) continue;
    for (const [path, val] of Object.entries(ov.patch)) {
      applyPatchPath(ctrl as unknown as Record<string, unknown>, path, val);
    }
  }
  const { width, height } = project.canvas;
  const abs = toAbsolutePosition(ctrl.transform.x, ctrl.transform.y, ctrl.layer, width, height);
  ctrl.transform.x = abs.x;
  ctrl.transform.y = abs.y;
  if (ctrl.behavior?.touchArea) {
    ctrl.behavior.touchArea = resolveTouchArea(ctrl.behavior.touchArea, ctrl.layer, width, height);
  }
  return ctrl;
}

/**
 * 1. 処理名: スティックSVG描画ヘルパー
 * 2. 処理概要: ui_move_stick / ui_aim_stick の touchArea・外周リング・十字ガイド・デッドゾーン・ノブ・ラベルを生成する
 * 3. 実装理由: 設計注釈を含まないクリーンなスティックワイヤーフレームをSVG化するため
 *
 * @param ctrl 解決済みコントロール
 * @returns SVG要素文字列
 */
function renderStickSvg(ctrl: ControlNode): string {
  const { x, y, r = 44, knobR = 18 } = ctrl.transform;
  const color = ctrl.appearance.color ?? DEFAULT_INK;
  const deadzone = ctrl.behavior?.deadzone ?? 0.14;
  const parts: string[] = [];

  if (ctrl.behavior?.floating && ctrl.behavior.touchArea) {
    const a = ctrl.behavior.touchArea;
    parts.push(
      `<rect x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}" fill="none" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4 3"/>`,
    );
  }
  parts.push(
    `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" fill-opacity="0.72" stroke="${escapeXml(color)}" stroke-width="2"/>`,
    `<line x1="${x - r + 6}" y1="${y}" x2="${x + r - 6}" y2="${y}" stroke="${escapeXml(color)}" stroke-opacity="0.3" stroke-width="1" stroke-dasharray="3 3"/>`,
    `<line x1="${x}" y1="${y - r + 6}" x2="${x}" y2="${y + r - 6}" stroke="${escapeXml(color)}" stroke-opacity="0.3" stroke-width="1" stroke-dasharray="3 3"/>`,
    `<circle cx="${x}" cy="${y}" r="${(r * deadzone).toFixed(1)}" fill="none" stroke="${escapeXml(color)}" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="2 2"/>`,
    `<circle cx="${x}" cy="${y}" r="${knobR}" fill="${escapeXml(color)}" fill-opacity="0.16" stroke="${escapeXml(color)}" stroke-width="1.8"/>`,
    `<text x="${x}" y="${y + 3}" text-anchor="middle" font-family="sans-serif" font-size="10" font-weight="700" fill="${escapeXml(color)}">${escapeXml(ctrl.appearance.label)}</text>`,
  );
  return parts.join('');
}

/**
 * 1. 処理名: ボタン・メニュー・キャンセルSVG描画ヘルパー
 * 2. 処理概要: 円形・矩形・ピル型ボタンの枠線とラベルテキストをSVG要素として生成する
 * 3. 実装理由: 形状ごとのボタン描画を一貫した線画スタイルで出力するため
 *
 * @param ctrl 解決済みコントロール
 * @returns SVG要素文字列
 */
function renderButtonSvg(ctrl: ControlNode): string {
  const { x, y, r = 30, w = 80, h = 34 } = ctrl.transform;
  const shape = ctrl.appearance.shape ?? 'circle';
  const color = ctrl.appearance.color ?? DEFAULT_INK;
  const parts: string[] = [];

  if (shape === 'circle') {
    parts.push(
      `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff" fill-opacity="0.82" stroke="${escapeXml(color)}" stroke-width="2"/>`,
    );
    if (ctrl.appearance.primary) {
      parts.push(
        `<circle cx="${x}" cy="${y}" r="${Math.max(4, r - 5)}" fill="none" stroke="${escapeXml(color)}" stroke-width="1.2" stroke-dasharray="4 3"/>`,
      );
    }
  } else {
    const rx = shape === 'pill' ? h / 2 : 8;
    parts.push(
      `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="${rx}" fill="#ffffff" fill-opacity="0.82" stroke="${escapeXml(color)}" stroke-width="2"/>`,
    );
  }

  const hasSub = Boolean(ctrl.appearance.subLabel);
  const labelY = hasSub ? y - 2 : y + 4;
  parts.push(
    `<text x="${x}" y="${labelY}" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="${escapeXml(color)}">${escapeXml(ctrl.appearance.label)}</text>`,
  );
  if (ctrl.appearance.subLabel) {
    parts.push(
      `<text x="${x}" y="${y + 10}" text-anchor="middle" font-family="monospace" font-size="8.5" font-weight="700" fill="${DEFAULT_SUB}">${escapeXml(ctrl.appearance.subLabel)}</text>`,
    );
  }
  return parts.join('');
}

/**
 * 1. 処理名: スライダーSVG描画ヘルパー
 * 2. 処理概要: カプセル型スライダー・fullRatio区切り線・ペダル記号・ラベルをSVG化する
 * 3. 実装理由: アナログスロットル等のスライダー構造を設計書上で視覚化するため
 *
 * @param ctrl 解決済みコントロール
 * @returns SVG要素文字列
 */
function renderSliderSvg(ctrl: ControlNode): string {
  const { x, y, w = 186, h = 34 } = ctrl.transform;
  const left = x - w / 2;
  const top = y - h / 2;
  const color = ctrl.appearance.color ?? DEFAULT_INK;
  const fullRatio = ctrl.behavior?.fullRatio ?? 0.75;
  const splitX = left + w * fullRatio;
  const parts = [
    `<rect x="${left}" y="${top}" width="${w}" height="${h}" rx="${h / 2}" fill="#ffffff" fill-opacity="0.85" stroke="${escapeXml(color)}" stroke-width="1.8"/>`,
    `<line x1="${splitX.toFixed(1)}" y1="${top + 2}" x2="${(splitX - 6).toFixed(1)}" y2="${top + h - 2}" stroke="#16a34a" stroke-width="1.4"/>`,
  ];
  if (ctrl.behavior?.showPedalGlyph) {
    const px = left + 14;
    parts.push(
      `<rect x="${px}" y="${y - 8}" width="10" height="16" rx="2" fill="none" stroke="${DEFAULT_SUB}" stroke-width="1.3"/>`,
    );
  }
  parts.push(
    `<text x="${x}" y="${y + 4}" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="${escapeXml(color)}">${escapeXml(ctrl.appearance.label)}</text>`,
  );
  return parts.join('');
}

/**
 * 1. 処理名: 上スライド切替スライダーSVG描画ヘルパー
 * 2. 処理概要: 角丸枠・上段 B（subLabel）/ 下段 A（label）ラベル・下段位置の切替バーをSVG化する
 * 3. 実装理由: タッチで A、上スライドで B へ切り替わる2段構造を設計書上で視覚化するため
 *
 * @param ctrl 解決済みコントロール
 * @returns SVG要素文字列
 */
function renderShiftSliderSvg(ctrl: ControlNode): string {
  const { x, y, w = 96, h = 84 } = ctrl.transform;
  const color = ctrl.appearance.color ?? DEFAULT_INK;
  const barW = w * 0.84;
  const barH = Math.min(h * 0.38, 30);
  const rowA = y + h / 4;
  const rowB = y - h / 4;
  const label = (text: string, rowY: number) =>
    `<text x="${x}" y="${rowY + 4}" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="${DEFAULT_SUB}">${escapeXml(text)}</text>`;
  return [
    `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="10" fill="#ffffff" fill-opacity="0.85" stroke="${escapeXml(color)}" stroke-width="1.8"/>`,
    `<rect x="${(x - barW / 2).toFixed(1)}" y="${(rowA - barH / 2).toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="${(barH / 2).toFixed(1)}" fill="none" stroke="${escapeXml(color)}" stroke-width="1.6"/>`,
    label(ctrl.appearance.subLabel?.trim() || 'B', rowB),
    label(ctrl.appearance.label?.trim() || 'A', rowA),
  ].join('');
}

/**
 * 1. 処理名: ジェスチャー領域SVG描画ヘルパー
 * 2. 処理概要: 全面ジェスチャー領域の破線矩形とラベルをSVG化する
 * 3. 実装理由: ジェスチャー操作範囲を設計書の図で明確に示すため
 *
 * @param ctrl 解決済みコントロール
 * @returns SVG要素文字列
 */
function renderGestureZoneSvg(ctrl: ControlNode): string {
  const { x, y, w = 300, h = 200 } = ctrl.transform;
  return [
    `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="10" fill="none" stroke="#64748b" stroke-width="1.4" stroke-dasharray="6 4"/>`,
    `<text x="${x}" y="${y + 4}" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="#475569">${escapeXml(ctrl.appearance.label)}</text>`,
  ].join('');
}

/**
 * 1. 処理名: インベントリスロットSVG描画ヘルパー
 * 2. 処理概要: 水平・斜め・扇形に並んだ各スロット矩形をコンテナ枠内クリッピングおよびスクロール表示付きでSVG化する
 * 3. 実装理由: maxSlots > visibleSlots 時にコンテナ幅や viewBox 外へはみ出さず配置形状を正確に示すため
 *
 * @param ctrl 解決済みコントロール
 * @param idPrefix ステート別IDプレフィックス
 * @returns SVG要素文字列
 */
function renderInventorySvg(ctrl: ControlNode, idPrefix: string): string {
  const { x, y, w, h } = ctrl.transform;
  const geom = computeInventorySlotPositions(ctrl.behavior, x, y, 0, w, h);
  const { layout } = geom;
  const isBar = geom.layoutMode === 'horizontal' || geom.layoutMode === 'diagonal';
  const barGeom = isBar
    ? computeInventorySlotPositions({ ...ctrl.behavior, slotLayout: 'horizontal' }, x, y, 0, w, h)
    : geom;
  const b = barGeom.bounds;

  const slotsSvg = barGeom.slots
    .map(
      (slot) =>
        `<rect x="${slot.left.toFixed(1)}" y="${slot.top.toFixed(1)}" width="${slot.size}" height="${slot.size}" rx="6" fill="#ffffff" fill-opacity="0.82" stroke="${DEFAULT_INK}" stroke-width="1.6"/>` +
        `<text x="${slot.centerX.toFixed(1)}" y="${(slot.centerY + 4).toFixed(1)}" text-anchor="middle" font-family="monospace" font-size="10" font-weight="700" fill="${DEFAULT_SUB}">${slot.index + 1}</text>`,
    )
    .join('');

  const parts: string[] = [];
  if (isBar) {
    const clipId = `clip-${idPrefix}${escapeXml(ctrl.id)}`;
    parts.push(
      `<defs><clipPath id="${clipId}"><rect x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.w.toFixed(1)}" height="${b.h.toFixed(1)}" rx="8"/></clipPath></defs>`,
      `<rect x="${b.x.toFixed(1)}" y="${b.y.toFixed(1)}" width="${b.w.toFixed(1)}" height="${b.h.toFixed(1)}" rx="8" fill="#f8fafc" fill-opacity="0.72" stroke="#94a3b8" stroke-width="1.2"/>`,
      `<g clip-path="url(#${clipId})">${slotsSvg}</g>`,
    );
  } else {
    parts.push(slotsSvg);
  }

  if (layout.visibleSlots < layout.maxSlots) {
    const indX = (b.x + b.w - 4).toFixed(1);
    const indY = (b.y + 11).toFixed(1);
    parts.push(
      `<text x="${indX}" y="${indY}" text-anchor="end" font-family="monospace" font-size="8.5" font-weight="700" fill="#64748b">${layout.visibleSlots}/${layout.maxSlots} ›</text>`,
    );
  }

  const content = parts.join('');
  return geom.layoutMode === 'diagonal' ? `<g transform="rotate(${geom.angleDeg} ${x} ${y})">${content}</g>` : content;
}

/**
 * 1. 処理名: 単一コントロールSVG描画ディスパッチ
 * 2. 処理概要: コントロール種別に応じたSVG描画関数を呼び出す
 * 3. 実装理由: generateControlsSvg の認知的複雑度を低く保つため
 *
 * @param ctrl 解決済みコントロール
 * @param idPrefix ステート別IDプレフィックス
 * @returns SVG要素文字列
 */
function renderControlSvg(ctrl: ControlNode, idPrefix: string): string {
  if (ctrl.type === 'ui_move_stick' || ctrl.type === 'ui_aim_stick') return renderStickSvg(ctrl);
  if (ctrl.type === 'ui_slider') return renderSliderSvg(ctrl);
  if (ctrl.type === 'ui_shift_slider') return renderShiftSliderSvg(ctrl);
  if (ctrl.type === 'ui_gesture_zone') return renderGestureZoneSvg(ctrl);
  if (ctrl.type === 'ui_inventory_slots') return renderInventorySvg(ctrl, idPrefix);
  return renderButtonSvg(ctrl);
}

/**
 * 1. 処理名: 単一コントロール初期非表示条件判定ヘルパー
 * 2. 処理概要: 指定ステートでレイヤー上は有効だが visibleWhen が偽となる条件付き部品かを判定する
 * 3. 実装理由: collectHiddenConditionalControlIds の認知的複雑度を10以下に抑えるため
 *
 * @param ctrl 対象コントロール
 * @param layerMap レイヤーIDマップ
 * @param activeStateId 評価対象ステートID
 * @param stateEnv 評価対象ステート環境マップ
 * @returns 初期非表示の条件付き部品であれば true
 */
function isHiddenConditionalControl(
  ctrl: ControlNode,
  layerMap: Map<string, UILayer>,
  activeStateId: string | undefined,
  stateEnv: Record<string, StatePrimitive>,
): boolean {
  if (ctrl.visible === false || ctrl.type === 'ui_hud' || !ctrl.visibleWhen) return false;
  const layer = ctrl.layerId ? layerMap.get(ctrl.layerId) : undefined;
  const hiddenByLayer = Boolean(
    layer?.visibleInStates?.length && activeStateId && !layer.visibleInStates.includes(activeStateId),
  );
  if (hiddenByLayer) return false;
  return !evaluateExpression(ctrl.visibleWhen, { state: stateEnv, player: {}, nearChecker: () => false });
}

/**
 * 1. 処理名: 初期非表示の条件付き部品ID抽出
 * 2. 処理概要: 指定ステートでレイヤー上は有効だが visibleWhen により初期非表示となる部品ID配列を返す
 * 3. 実装理由: 設計書のSVG直下へ初期非表示部品の除外注記を自動出力するため
 *
 * @param project 対象の VPadProject
 * @param targetStateId 評価対象ステートID（省略時は stateMachine.initialStateId）
 * @returns 初期非表示の条件付き部品ID配列
 */
export function collectHiddenConditionalControlIds(project: VPadProject, targetStateId?: string): string[] {
  const layerMap = new Map<string, UILayer>((project.layers ?? []).map((l) => [l.id, l]));
  const activeStateId = targetStateId ?? project.stateMachine?.initialStateId;
  const stateEnv: Record<string, StatePrimitive> = {
    ...project.initialState,
    ...(activeStateId ? { currentState: activeStateId } : {}),
  };
  return project.controls
    .filter((ctrl) => isHiddenConditionalControl(ctrl, layerMap, activeStateId, stateEnv))
    .map((ctrl) => ctrl.id);
}

/**
 * 1. 処理名: クリーンUIワイヤーフレームSVG生成
 * 2. 処理概要: グリッド・サムゾーン・設計注釈・HUD・ノッチ・ダミーアクターを除いたUI部品のみのSVG文字列を生成する
 * 3. 実装理由: 設計書マークダウンへ純粋なUI配置図を埋め込み、実装者がレイアウトを即座に把握できるようにするため
 *
 * @param project 出力対象の VPadProject
 * @param targetStateId 表示対象ステートID（省略時は stateMachine.initialStateId）
 * @returns SVG文字列
 */
export function generateControlsSvg(project: VPadProject, targetStateId?: string): string {
  const { width, height } = project.canvas;
  const layerMap = new Map<string, UILayer>((project.layers ?? []).map((l) => [l.id, l]));
  const activeStateId = targetStateId ?? project.stateMachine?.initialStateId;
  const idPrefix = activeStateId ? `${escapeXml(activeStateId)}-` : '';

  const resolved = project.controls
    .map((c) => resolveControlForSvg(c, layerMap, project, activeStateId))
    .filter((c): c is ControlNode => c !== null)
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

  const body = resolved
    .map((ctrl) => `  <g id="${idPrefix}${escapeXml(ctrl.id)}">${renderControlSvg(ctrl, idPrefix)}</g>`)
    .join('\n');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">`,
    `  <rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" stroke="#cbd5e1" stroke-width="1"/>`,
    body,
    '</svg>',
  ]
    .filter((line) => line.length > 0)
    .join('\n');
}
