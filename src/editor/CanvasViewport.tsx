import { type DragEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { saveProjectToFile } from '../io/fileAccess.ts';
import { InputRouter } from '../runtime/InputRouter.ts';
import { startRuntimeLoop } from '../runtime/runLoop.ts';
import { VPadRuntime } from '../runtime/VPadRuntime.ts';
import { type EditOverlayData, WireframeRenderer } from '../runtime/WireframeRenderer.ts';
import { getUsableBounds, toAbsolutePosition, toLayerRelativePosition } from '../schema/layout.ts';
import { DEVICE_PRESETS } from '../schema/presets.ts';
import type { ActorType, ControlNode, ControlType, RectBounds, UILayer, VPadProject } from '../schema/types.ts';
import {
  computeFittedCanvasSize,
  computeSmartSnap,
  getControlBox,
  hitTestEditorElements,
  resolveOrientedCanvasSize,
  snapValue,
} from './canvasGeometry.ts';
import {
  buildClipboardPayload,
  parseClipboardPayload,
  readClipboardStorage,
  serializeClipboardPayload,
  writeClipboardStorage,
} from './clipboard.ts';
import { cloneProject, type EditorSelection, type EditorStoreState, useEditorStore } from './store/editorStore.ts';

/**
 * 1. 処理名: 論理座標型
 * 2. 処理概要: キャンバス上の論理座標 (x, y) を表す
 * 3. 実装理由: 関数パラメータの型を明示し JSDoc 検証を簡潔にするため
 */
interface LogicalPoint {
  x: number;
  y: number;
}

/**
 * 1. 処理名: スマートガイド座標型
 * 2. 処理概要: 水平・垂直のスマートガイド線の位置を保持する
 * 3. 実装理由: ガイド描画ヘルパーの引数型を統一するため
 */
interface GuideCoords {
  x: number | null;
  y: number | null;
}

/**
 * 1. 処理名: 編集ドラッグセッション型
 * 2. 処理概要: キャンバス上での部品移動またはリサイズ開始時の初期座標とサイズを保持する
 * 3. 実装理由: ドラッグ中の相対移動量計算と Undo 履歴境界を明確にするため
 */
interface EditDragSession {
  mode: 'move' | 'resize';
  kind: 'control' | 'actor';
  id: string;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origR: number;
  origW: number;
  origH: number;
  origDoc: VPadProject;
  dirty: boolean;
}

/**
 * 1. 処理名: クライアント座標→論理キャンバス座標変換
 * 2. 処理概要: Canvas 要素の BoundingClientRect と論理解像度比率から論理座標を算出する
 * 3. 実装理由: ズームやリサイズされた Device Frame 上でも正確な位置に配置・ヒット判定するため
 *
 * @param canvas HTMLCanvasElement
 * @param clientX ブラウザX座標
 * @param clientY ブラウザY座標
 * @param logicalW 論理キャンバス幅
 * @param logicalH 論理キャンバス高さ
 * @returns 論理座標 (x, y)
 */
function toLogicalCoords(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  logicalW: number,
  logicalH: number,
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const scaleX = logicalW / Math.max(1, rect.width);
  const scaleY = logicalH / Math.max(1, rect.height);
  return { x: (clientX - rect.left) * scaleX, y: (clientY - rect.top) * scaleY };
}

/**
 * 1. 処理名: ドラッグセッション生成ヘルパー
 * 2. 処理概要: 対象要素（Control または Actor）の初期状態から EditDragSession を構築する
 * 3. 実装理由: 移動・リサイズ・アクター移動間の重複生成コードを排除するため
 *
 * @param mode ドラッグ種別
 * @param kind 要素種別
 * @param id 要素ID
 * @param pt 開始論理座標
 * @param doc 現在のプロジェクト
 * @returns 構築された EditDragSession（見つからない場合は null）
 */
function createDragSession(
  mode: 'move' | 'resize',
  kind: 'control' | 'actor',
  id: string,
  pt: LogicalPoint,
  doc: VPadProject,
): EditDragSession | null {
  if (kind === 'actor') {
    const actor = doc.actors.find((a) => a.id === id);
    if (!actor) return null;
    return {
      mode,
      kind,
      id,
      startClientX: pt.x,
      startClientY: pt.y,
      origX: actor.x,
      origY: actor.y,
      origR: 20,
      origW: 20,
      origH: 20,
      origDoc: cloneProject(doc),
      dirty: false,
    };
  }
  const ctrl = doc.controls.find((c) => c.id === id);
  if (!ctrl) return null;
  const usable = getUsableBounds(doc.canvas.width, doc.canvas.height, doc.canvas.orientation, doc.canvas.notchPolicy);
  const abs = toAbsolutePosition(
    ctrl.transform.x,
    ctrl.transform.y,
    ctrl.layer,
    doc.canvas.width,
    doc.canvas.height,
    usable,
  );
  return {
    mode,
    kind,
    id,
    startClientX: pt.x,
    startClientY: pt.y,
    origX: abs.x,
    origY: abs.y,
    origR: ctrl.transform.r ?? 34,
    origW: ctrl.transform.w ?? 120,
    origH: ctrl.transform.h ?? 34,
    origDoc: cloneProject(doc),
    dirty: false,
  };
}

/**
 * 1. 処理名: 編集モード表示コントロール抽出ヘルパー
 * 2. 処理概要: 部品自身の visible と所属レイヤーの editorVisible が有効なコントロールのみを抽出する
 * 3. 実装理由: エディタ上で非表示にしたレイヤーの部品がヒットテストやスナップに干渉しないようにするため
 *
 * @param controls コントロール配列
 * @param layers レイヤー配列
 * @returns エディタ上で表示中のコントロール配列
 */
function getEditorVisibleControls(controls: ControlNode[], layers: UILayer[] | undefined): ControlNode[] {
  const hiddenLayerIds = new Set((layers ?? []).filter((l) => l.editorVisible === false).map((l) => l.id));
  return controls.filter((c) => c.visible !== false && !(c.layerId && hiddenLayerIds.has(c.layerId)));
}

/**
 * 1. 処理名: 編集オーバーレイデータ生成
 * 2. 処理概要: 選択中コントロールのバウンディングボックスとスマートガイド座標をまとめる
 * 3. 実装理由: Three.js の WireframeRenderer へ渡す編集ガイドを構築するため
 *
 * @param doc プロジェクト定義
 * @param selection 選択状態
 * @param guides スマートガイド座標
 * @returns EditOverlayData
 */
function buildEditOverlayData(doc: VPadProject, selection: EditorSelection, guides: GuideCoords): EditOverlayData {
  const boxes: EditOverlayData['boxes'] = [];
  if (selection.kind === 'control') {
    const usable = getUsableBounds(doc.canvas.width, doc.canvas.height, doc.canvas.orientation, doc.canvas.notchPolicy);
    const visibleIds = new Set(getEditorVisibleControls(doc.controls, doc.layers).map((c) => c.id));
    for (const id of selection.ids) {
      if (!visibleIds.has(id)) continue;
      const ctrl = doc.controls.find((c) => c.id === id);
      if (!ctrl) continue;
      const box = getControlBox(ctrl, doc.canvas.width, doc.canvas.height, usable);
      boxes.push({ x: box.x, y: box.y, w: box.w, h: box.h, rotationDeg: box.rotationDeg });
    }
  }
  return { boxes, guideX: guides.x, guideY: guides.y };
}

/**
 * 1. 処理名: 編集モード矢印キー移動処理
 * 2. 処理概要: 矢印キーによる選択コントロールの 1px / 8px 微調整移動を実行する
 * 3. 実装理由: キーボードショートカットハンドラの複雑度を10以下に抑えるため
 *
 * @param e KeyboardEvent
 * @param store ストア状態
 * @returns なし
 */
function handleArrowNudge(e: KeyboardEvent, store: EditorStoreState): void {
  const step = e.shiftKey ? 8 : 1;
  const deltas: Record<string, [number, number]> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  };
  const delta = deltas[e.key];
  const sel = store.selection;
  if (!delta || sel.kind !== 'control' || !sel.ids[0]) return;
  e.preventDefault();
  const ctrl = store.draftDocument.controls.find((c) => c.id === sel.ids[0]);
  if (ctrl) {
    store.updateControl(ctrl.id, {
      transform: { ...ctrl.transform, x: ctrl.transform.x + delta[0], y: ctrl.transform.y + delta[1] },
    });
  }
}

/**
 * 1. 処理名: 修飾キー付きショートカット処理
 * 2. 処理概要: Ctrl/Cmd + S / Z / D のショートカットを処理する
 * 3. 実装理由: handleEditorKeyDown の認知的複雑度を10以下に抑えるため
 *
 * @param e KeyboardEvent
 * @param store ストア状態
 * @returns 処理済みなら true
 */
function handleModifierShortcut(e: KeyboardEvent, store: EditorStoreState): boolean {
  if (!e.ctrlKey && !e.metaKey) return false;
  const key = e.key.toLowerCase();
  if (key === 's') {
    e.preventDefault();
    void saveProjectToFile(store.draftDocument, e.shiftKey).then((res) => {
      store.setToast(res.ok ? `保存完了: ${res.fileName ?? 'project.vpad.json'}` : `保存中断: ${res.error ?? ''}`);
    });
    return true;
  }
  if (key === 'z') {
    e.preventDefault();
    if (e.shiftKey) store.redo();
    else store.undo();
    return true;
  }
  if (key === 'y') {
    e.preventDefault();
    store.redo();
    return true;
  }
  if (key === 'd') {
    e.preventDefault();
    store.duplicateSelection();
    return true;
  }
  return false;
}

/**
 * 1. 処理名: 編集可能要素判定ヘルパー
 * 2. 処理概要: イベント対象がテキスト入力欄（INPUT/TEXTAREA/SELECT/contentEditable）であるか判定する
 * 3. 実装理由: プロパティ入力欄での文字編集や通常のコピー・貼り付けを妨げないため
 *
 * @param target イベントターゲット
 * @returns 入力要素であれば true
 */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/**
 * 1. 処理名: 編集モードコピー処理
 * 2. 処理概要: 選択中の配置済みアイテムをシステムクリップボードおよび localStorage へ書き込む
 * 3. 実装理由: 同一タブおよび別タブで開いている同ツールへの Ctrl+C / Ctrl+V 貼り付けを実現するため
 *
 * @param e ClipboardEvent
 * @param store ストア状態
 * @returns なし
 */
function handleEditorCopy(e: ClipboardEvent, store: EditorStoreState): void {
  if (isEditableTarget(e.target)) return;
  if ((window.getSelection()?.toString() ?? '').length > 0) return;
  const payload = buildClipboardPayload(store.draftDocument, store.selection);
  if (!payload) return;
  const serialized = serializeClipboardPayload(payload);
  e.clipboardData?.setData('text/plain', serialized);
  e.preventDefault();
  writeClipboardStorage(serialized);
  store.setToast(`コピーしました (${payload.items.length}件)`);
}

/**
 * 1. 処理名: 編集モード貼り付け処理
 * 2. 処理概要: クリップボードまたは localStorage からアイテムデータを解析して現在のキャンバスへ貼り付ける
 * 3. 実装理由: Ctrl+V で同一タブおよび別タブから配置済みアイテムを復元できるようにするため
 *
 * @param e ClipboardEvent
 * @param store ストア状態
 * @returns なし
 */
function handleEditorPaste(e: ClipboardEvent, store: EditorStoreState): void {
  if (isEditableTarget(e.target)) return;
  const rawText = e.clipboardData?.getData('text/plain') ?? '';
  const sourceText = rawText.trim().length > 0 ? rawText : (readClipboardStorage() ?? '');
  const payload = parseClipboardPayload(sourceText);
  if (!payload) return;
  e.preventDefault();
  store.pasteClipboardPayload(payload);
}

/**
 * 1. 処理名: 編集モードショートカット処理
 * 2. 処理概要: Ctrl+S / Ctrl+Z / Ctrl+Shift+Z / Ctrl+D / Delete / 矢印キーを処理する
 * 3. 実装理由: useEffect 内のキーボードリスナーを簡潔に保つため
 *
 * @param e KeyboardEvent
 * @param store ストア状態
 * @returns なし
 */
function handleEditorKeyDown(e: KeyboardEvent, store: EditorStoreState): void {
  if (isEditableTarget(e.target)) return;
  if (handleModifierShortcut(e, store)) return;

  const sel = store.selection;
  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (sel.kind === 'control') store.deleteControls(sel.ids);
    else if (sel.kind === 'actor') store.deleteActors(sel.ids);
    return;
  }
  handleArrowNudge(e, store);
}

/**
 * 1. 処理名: リサイズハンドルヒット判定
 * 2. 処理概要: 単一選択中のコントロールの右下リサイズハンドル付近をクリックしたか判定する
 * 3. 実装理由: pointerDown ハンドラの認知的複雑度を10以下に抑えるため
 *
 * @param pt 論理座標
 * @param selection 選択状態
 * @param controls コントロール配列
 * @param canvasW 論理キャンバス幅
 * @param canvasH 論理キャンバス高さ
 * @param usableArea 配置可能エリア矩形
 * @returns ヒットしたコントロールID（なければ null）
 */
function hitTestResizeHandle(
  pt: LogicalPoint,
  selection: EditorSelection,
  controls: ControlNode[],
  canvasW: number,
  canvasH: number,
  usableArea?: RectBounds,
): string | null {
  if (selection.kind !== 'control' || selection.ids.length !== 1) return null;
  const ctrl = controls.find((c) => c.id === selection.ids[0]);
  if (!ctrl) return null;
  const box = getControlBox(ctrl, canvasW, canvasH, usableArea);
  return Math.hypot(pt.x - (box.x + box.w), pt.y - (box.y + box.h)) <= 10 ? ctrl.id : null;
}

/**
 * 1. 処理名: コントロールリサイズ適用
 * 2. 処理概要: ドラッグ差分を円形半径 r または矩形幅高 w/h に変換してストアへ反映する
 * 3. 実装理由: pointerMove ハンドラの分岐を減らし可読性を高めるため
 *
 * @param ctrl 対象コントロール
 * @param drag ドラッグセッション
 * @param dx X移動量
 * @param dy Y移動量
 * @param updateControl 更新コールバック
 * @returns なし
 */
function applyControlResize(
  ctrl: ControlNode,
  drag: EditDragSession,
  dx: number,
  dy: number,
  updateControl: EditorStoreState['updateControl'],
): void {
  const isBox = Boolean(
    ctrl.transform.w ||
      ctrl.transform.h ||
      ctrl.type === 'ui_slider' ||
      ctrl.type === 'ui_gesture_zone' ||
      ctrl.type === 'ui_inventory_slots',
  );
  if (isBox) {
    updateControl(
      ctrl.id,
      {
        transform: {
          ...ctrl.transform,
          w: Math.max(24, Math.round(drag.origW + dx * 2)),
          h: Math.max(24, Math.round(drag.origH + dy * 2)),
        },
      },
      false,
    );
    return;
  }
  updateControl(
    ctrl.id,
    { transform: { ...ctrl.transform, r: Math.max(16, Math.round(drag.origR + Math.max(dx, dy))) } },
    false,
  );
}

/**
 * 1. 処理名: Chrome風デバイスツールバープロパティ型
 * 2. 処理概要: 端末プリセット・サイズ・向き・ズーム・実行状態を受け取る
 * 3. 実装理由: CanvasViewport の複雑度を抑えツールバーUIを分離するため
 */
interface DeviceToolbarProps {
  width: number;
  height: number;
  orientation: 'portrait' | 'landscape';
  allowOrientationSwitch: boolean;
  leftHanded: boolean;
  zoom: number;
  isRunning: boolean;
  onSelectPreset: (w: number, h: number, orientation: 'portrait' | 'landscape') => void;
  onChangeSize: (w: number, h: number) => void;
  onToggleOrientation: () => void;
  onToggleLeftHanded: () => void;
  onChangeZoom: (zoom: number) => void;
}

/**
 * 1. 処理名: Chrome DevTools 風デバイスツールバー
 * 2. 処理概要: キャンバス最上部に端末プリセット選択・幅高さ入力・縦横切替・ズームを表示する
 * 3. 実装理由: 設計確認用の端末サイズをブラウザのデバイスツールバーと同等の操作感で切り替えるため
 *
 * @param props DeviceToolbarProps
 * @returns JSX要素
 */
function DeviceToolbar(props: DeviceToolbarProps) {
  const {
    width,
    height,
    orientation,
    allowOrientationSwitch,
    leftHanded,
    zoom,
    isRunning,
    onSelectPreset,
    onChangeSize,
    onToggleOrientation,
    onToggleLeftHanded,
    onChangeZoom,
  } = props;
  const matchedPreset =
    DEVICE_PRESETS.find((p) => {
      const resolved = resolveOrientedCanvasSize(p.width, p.height, p.orientation, allowOrientationSwitch, orientation);
      return resolved.width === width && resolved.height === height;
    })?.id ?? 'custom';

  return (
    <div className="flex w-full shrink-0 items-center justify-center gap-2 border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-200">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Preview Device:</span>
      <select
        disabled={isRunning}
        value={matchedPreset}
        onChange={(e) => {
          const preset = DEVICE_PRESETS.find((p) => p.id === e.target.value);
          if (preset) onSelectPreset(preset.width, preset.height, preset.orientation);
        }}
        className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-100 disabled:opacity-50"
      >
        {matchedPreset === 'custom' && <option value="custom">Responsive (Custom)</option>}
        {DEVICE_PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>

      <div className="flex items-center gap-1">
        <input
          type="number"
          disabled={isRunning}
          value={width}
          min={240}
          max={1920}
          onChange={(e) => onChangeSize(Math.max(240, Number(e.target.value) || width), height)}
          className="w-14 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-center font-mono text-xs text-slate-100 disabled:opacity-50"
          title="確認用 幅 (px)"
        />
        <span className="text-slate-500">×</span>
        <input
          type="number"
          disabled={isRunning}
          value={height}
          min={240}
          max={1920}
          onChange={(e) => onChangeSize(width, Math.max(240, Number(e.target.value) || height))}
          className="w-14 rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-center font-mono text-xs text-slate-100 disabled:opacity-50"
          title="確認用 高さ (px)"
        />
      </div>

      <button
        type="button"
        disabled={isRunning || !allowOrientationSwitch}
        onClick={onToggleOrientation}
        className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-sky-300 hover:bg-slate-700 disabled:opacity-50"
        title={allowOrientationSwitch ? '縦横切り替え (Rotate)' : '縦横切り替え禁止のため向き固定'}
      >
        {allowOrientationSwitch
          ? `↻ ${orientation === 'portrait' ? '縦' : '横'}`
          : orientation === 'portrait'
            ? '縦固定'
            : '横固定'}
      </button>

      <button
        type="button"
        disabled={isRunning}
        onClick={onToggleLeftHanded}
        className={`rounded border px-2 py-0.5 text-xs transition-colors disabled:opacity-50 ${
          leftHanded
            ? 'border-amber-500/70 bg-amber-500/20 text-amber-200'
            : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
        }`}
        title="左利き反転プレビュー切替 (initialState.leftHanded)"
      >
        ⇄ 左利き: {leftHanded ? 'ON' : 'OFF'}
      </button>

      <select
        value={zoom}
        onChange={(e) => onChangeZoom(Number(e.target.value))}
        className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-xs text-slate-300"
        title="表示倍率"
      >
        <option value={0.75}>75%</option>
        <option value={1}>100%</option>
        <option value={1.25}>125%</option>
      </select>
    </div>
  );
}

/**
 * 1. 処理名: 中央 Device Frame キャンバスコンポーネント
 * 2. 処理概要: 編集モード（D&D配置・移動・リサイズ・ショートカット）と実行モード（60fpsシミュレーター）を切り替えて描画する
 * 3. 実装理由: PC編集プレビューとPC実行検証を同一の WireframeRenderer でシームレスに提供するため
 *
 * @returns JSX要素
 */
export function CanvasViewport() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<EditDragSession | null>(null);
  const routerRef = useRef<InputRouter | null>(null);
  const rendererRef = useRef(new WireframeRenderer());
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const [lastLog, setLastLog] = useState<string>('Ready');
  const [zoom, setZoom] = useState<number>(1);
  const [containerBounds, setContainerBounds] = useState<{ maxW: number; maxH: number }>({
    maxW: 1200,
    maxH: 600,
  });

  const store = useEditorStore();
  const { draftDocument, lastRunSnapshot, isRunning, displayOptions, selection, snapToGrid, activePreviewStateId } =
    store;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateBounds = () => {
      const maxW = Math.max(180, el.clientWidth - 72);
      const maxH = Math.max(180, Math.min(el.clientHeight - 88, window.innerHeight * 0.72));
      setContainerBounds({ maxW, maxH });
    };
    updateBounds();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateBounds);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    return () => renderer.dispose();
  }, []);

  useEffect(() => {
    if (!isRunning || !lastRunSnapshot) {
      routerRef.current = null;
      return;
    }
    const loop = startRuntimeLoop(
      new VPadRuntime(lastRunSnapshot),
      () => canvasRef.current,
      () => useEditorStore.getState().displayOptions,
      (log) => setLastLog(log),
    );
    routerRef.current = loop.router;

    const onKeyDown = (e: KeyboardEvent) => loop.router.setKeyState(e.code, true);
    const onKeyUp = (e: KeyboardEvent) => loop.router.setKeyState(e.code, false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      loop.stop();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isRunning, lastRunSnapshot]);

  useEffect(() => {
    if (isRunning) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const previewRuntime = new VPadRuntime(draftDocument, {
      editMode: true,
      previewStateId: activePreviewStateId || draftDocument.stateMachine?.initialStateId,
    });
    const editOverlay = buildEditOverlayData(draftDocument, selection, guides);
    rendererRef.current.renderToCanvas(canvas, previewRuntime, new InputRouter(previewRuntime).getVisualState(), {
      ...displayOptions,
      editOverlay,
    });
  }, [isRunning, draftDocument, displayOptions, selection, guides, activePreviewStateId]);

  useEffect(() => {
    if (isRunning) return;
    const onKeyDown = (e: KeyboardEvent) => handleEditorKeyDown(e, useEditorStore.getState());
    const onCopy = (e: ClipboardEvent) => handleEditorCopy(e, useEditorStore.getState());
    const onPaste = (e: ClipboardEvent) => handleEditorPaste(e, useEditorStore.getState());
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('copy', onCopy);
      window.removeEventListener('paste', onPaste);
    };
  }, [isRunning]);

  const handleDrop = (e: DragEvent<HTMLCanvasElement>) => {
    if (isRunning || !canvasRef.current) return;
    e.preventDefault();
    const raw = e.dataTransfer.getData('application/vpad-item');
    if (!raw) return;
    const payload = JSON.parse(raw) as { kind: 'actor' | 'control'; type: string };
    const pt = toLogicalCoords(
      canvasRef.current,
      e.clientX,
      e.clientY,
      draftDocument.canvas.width,
      draftDocument.canvas.height,
    );
    const x = snapValue(pt.x, snapToGrid);
    const y = snapValue(pt.y, snapToGrid);
    if (payload.kind === 'actor') store.addActor(payload.type as ActorType, x, y);
    else store.addControl(payload.type as ControlType, x, y);
  };

  const resolvePointerContext = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const w = isRunning && lastRunSnapshot ? lastRunSnapshot.canvas.width : draftDocument.canvas.width;
    const h = isRunning && lastRunSnapshot ? lastRunSnapshot.canvas.height : draftDocument.canvas.height;
    return { canvas, pt: toLogicalCoords(canvas, e.clientX, e.clientY, w, h) };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const ctxPt = resolvePointerContext(e);
    if (!ctxPt) return;
    if (isRunning && routerRef.current) {
      ctxPt.canvas.setPointerCapture(e.pointerId);
      routerRef.current.pointerDown(e.pointerId, ctxPt.pt.x, ctxPt.pt.y, performance.now());
      return;
    }

    const { width: cw, height: ch } = draftDocument.canvas;
    const usable = getUsableBounds(cw, ch, draftDocument.canvas.orientation, draftDocument.canvas.notchPolicy);
    const visibleControls = getEditorVisibleControls(draftDocument.controls, draftDocument.layers);
    const resizeId = hitTestResizeHandle(ctxPt.pt, selection, visibleControls, cw, ch, usable);
    if (resizeId) {
      ctxPt.canvas.setPointerCapture(e.pointerId);
      dragRef.current = createDragSession('resize', 'control', resizeId, ctxPt.pt, draftDocument);
      return;
    }

    const hit = hitTestEditorElements(ctxPt.pt.x, ctxPt.pt.y, visibleControls, draftDocument.actors, cw, ch, usable);
    if (!hit) {
      store.selectCanvas();
      return;
    }
    store.selectItem(hit.kind, hit.id, e.shiftKey);
    ctxPt.canvas.setPointerCapture(e.pointerId);
    dragRef.current = createDragSession('move', hit.kind, hit.id, ctxPt.pt, draftDocument);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const ctxPt = resolvePointerContext(e);
    if (!ctxPt) return;
    if (isRunning && routerRef.current) {
      routerRef.current.pointerMove(e.pointerId, ctxPt.pt.x, ctxPt.pt.y, performance.now());
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    const dx = ctxPt.pt.x - drag.startClientX;
    const dy = ctxPt.pt.y - drag.startClientY;
    if (dx !== 0 || dy !== 0) {
      drag.dirty = true;
    }

    if (drag.kind === 'actor') {
      store.updateActor(
        drag.id,
        { x: snapValue(drag.origX + dx, snapToGrid), y: snapValue(drag.origY + dy, snapToGrid) },
        false,
      );
      return;
    }
    const ctrl = draftDocument.controls.find((c) => c.id === drag.id);
    if (!ctrl) return;
    if (drag.mode === 'move') {
      const { width: cw, height: ch, orientation, notchPolicy } = draftDocument.canvas;
      const usable = getUsableBounds(cw, ch, orientation, notchPolicy);
      const visibleControls = getEditorVisibleControls(draftDocument.controls, draftDocument.layers);
      const smart = computeSmartSnap(
        drag.id,
        snapValue(drag.origX + dx, snapToGrid),
        snapValue(drag.origY + dy, snapToGrid),
        visibleControls,
        cw,
        ch,
        usable,
      );
      setGuides({ x: smart.guideX, y: smart.guideY });
      const rel = toLayerRelativePosition(smart.x, smart.y, ctrl.layer, cw, ch, usable);
      store.updateControl(drag.id, { transform: { ...ctrl.transform, x: rel.x, y: rel.y } }, false);
    } else {
      applyControlResize(ctrl, drag, dx, dy, store.updateControl);
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const ctxPt = resolvePointerContext(e);
    if (!ctxPt) return;
    if (isRunning && routerRef.current) {
      routerRef.current.pointerUp(e.pointerId, ctxPt.pt.x, ctxPt.pt.y, performance.now());
      return;
    }
    if (dragRef.current?.dirty) {
      store.commitHistorySnapshot(dragRef.current.origDoc);
    }
    dragRef.current = null;
    setGuides({ x: null, y: null });
  };

  const allowOrientationSwitch = draftDocument.canvas.allowOrientationSwitch !== false;
  const activeCanvasW = isRunning && lastRunSnapshot ? lastRunSnapshot.canvas.width : draftDocument.canvas.width;
  const activeCanvasH = isRunning && lastRunSnapshot ? lastRunSnapshot.canvas.height : draftDocument.canvas.height;
  const fittedSize = computeFittedCanvasSize(activeCanvasW, activeCanvasH, containerBounds.maxW, containerBounds.maxH);

  return (
    <main className="relative flex flex-1 flex-col overflow-hidden bg-slate-950">
      <DeviceToolbar
        width={draftDocument.canvas.width}
        height={draftDocument.canvas.height}
        orientation={draftDocument.canvas.orientation}
        allowOrientationSwitch={allowOrientationSwitch}
        leftHanded={Boolean(draftDocument.initialState.leftHanded)}
        zoom={zoom}
        isRunning={isRunning}
        onSelectPreset={(width, height, orientation) =>
          store.updateCanvas(
            resolveOrientedCanvasSize(
              width,
              height,
              orientation,
              allowOrientationSwitch,
              draftDocument.canvas.orientation,
            ),
          )
        }
        onChangeSize={(width, height) =>
          store.updateCanvas(
            resolveOrientedCanvasSize(
              width,
              height,
              width >= height ? 'landscape' : 'portrait',
              allowOrientationSwitch,
              draftDocument.canvas.orientation,
            ),
          )
        }
        onToggleOrientation={() =>
          store.updateCanvas({
            orientation: draftDocument.canvas.orientation === 'portrait' ? 'landscape' : 'portrait',
            width: draftDocument.canvas.height,
            height: draftDocument.canvas.width,
          })
        }
        onToggleLeftHanded={() => store.updateInitialState({ leftHanded: !draftDocument.initialState.leftHanded })}
        onChangeZoom={setZoom}
      />

      <div ref={containerRef} className="flex flex-1 flex-col items-center justify-center overflow-auto p-6">
        <div className="mb-2 flex items-center gap-3 text-xs text-slate-400">
          <span>{draftDocument.meta.name}</span>
          <span>•</span>
          <span>
            設計確認用フレーム: {draftDocument.canvas.width}×{draftDocument.canvas.height}
          </span>
          {isRunning && (
            <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
              WASD + Pointer Live: {lastLog}
            </span>
          )}
        </div>

        <div
          className="rounded-3xl border-4 border-slate-700 bg-slate-900 p-3 shadow-2xl transition-transform"
          style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
        >
          <canvas
            ref={canvasRef}
            width={activeCanvasW}
            height={activeCanvasH}
            onDragOver={(e) => !isRunning && e.preventDefault()}
            onDrop={handleDrop}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="block cursor-crosshair touch-none rounded-xl bg-white"
            style={{
              width: `${fittedSize.width}px`,
              height: `${fittedSize.height}px`,
            }}
          />
        </div>
      </div>
    </main>
  );
}
