import { type DragEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { saveProjectToFile } from '../io/fileAccess.ts';
import { InputRouter } from '../runtime/InputRouter.ts';
import { startRuntimeLoop } from '../runtime/runLoop.ts';
import { VPadRuntime } from '../runtime/VPadRuntime.ts';
import { type EditOverlayData, WireframeRenderer } from '../runtime/WireframeRenderer.ts';
import { getUsableBounds } from '../schema/layout.ts';
import { DEVICE_PRESETS } from '../schema/presets.ts';
import type { ActorType, ControlNode, ControlType, RectBounds, VPadProject } from '../schema/types.ts';
import {
  computeActorMoveUpdates,
  computeControlMoveUpdates,
  computeControlResizeUpdate,
  computeNudgeUpdates,
  createDragSession,
  type EditDragSession,
} from './canvasDrag.ts';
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
import {
  collectItemsInRect,
  getEditorSelectableActors,
  normalizeRect,
  resolveEditorControls,
} from './editorVisibility.ts';
import { PRESET_LABEL_KEYS } from './presetLabels.ts';
import { type EditorSelection, type EditorStoreState, useEditorStore } from './store/editorStore.ts';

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
 * 1. 処理名: プレビューステート解決ヘルパー
 * 2. 処理概要: 選択中のプレビューステート（未設定時はステートマシン初期ステート）を返す
 * 3. 実装理由: 描画・ヒット判定・範囲選択で同一のステートを使い、表示中の部品のみを選択対象とするため
 *
 * @param doc プロジェクト定義
 * @param activePreviewStateId ストアのプレビューステートID
 * @returns 解決済みステートID（ステートマシン未定義なら空文字）
 */
function resolvePreviewStateId(doc: VPadProject, activePreviewStateId: string): string {
  return activePreviewStateId || doc.stateMachine?.initialStateId || '';
}

/**
 * 1. 処理名: 編集オーバーレイデータ生成
 * 2. 処理概要: 選択中コントロール・アクターのバウンディングボックス、スマートガイド、範囲選択矩形をまとめる
 * 3. 実装理由: Three.js の WireframeRenderer へ渡す編集ガイドを構築するため
 *
 * @param doc プロジェクト定義
 * @param selection 選択状態
 * @param guides スマートガイド座標
 * @param previewStateId プレビュー中ステートID
 * @param marquee 範囲選択矩形（なければ null）
 * @returns EditOverlayData
 */
function buildEditOverlayData(
  doc: VPadProject,
  selection: EditorSelection,
  guides: GuideCoords,
  previewStateId: string,
  marquee: RectBounds | null,
): EditOverlayData {
  return { boxes: buildSelectionBoxes(doc, selection, previewStateId), guideX: guides.x, guideY: guides.y, marquee };
}

/**
 * 1. 処理名: 選択枠一覧生成ヘルパー
 * 2. 処理概要: 表示中かつ選択中のコントロールまたはアクターの選択枠を算出する
 * 3. 実装理由: buildEditOverlayData の認知的複雑度を10以下に抑えるため
 *
 * @param doc プロジェクト定義
 * @param selection 選択状態
 * @param previewStateId プレビュー中ステートID
 * @returns 選択枠配列
 */
function buildSelectionBoxes(
  doc: VPadProject,
  selection: EditorSelection,
  previewStateId: string,
): EditOverlayData['boxes'] {
  if (selection.kind === 'actor') {
    return getEditorSelectableActors(doc, previewStateId)
      .filter((actor) => selection.ids.includes(actor.id))
      .map((actor) => ({ x: actor.x - 20, y: actor.y - 20, w: 40, h: 40 }));
  }
  if (selection.kind !== 'control') return [];
  const usable = getUsableBounds(doc.canvas.width, doc.canvas.height, doc.canvas.orientation, doc.canvas.notchPolicy);
  return resolveEditorControls(doc, previewStateId)
    .filter((ctrl) => selection.ids.includes(ctrl.id))
    .map((ctrl) => {
      const box = getControlBox(ctrl, doc.canvas.width, doc.canvas.height, usable);
      return { x: box.x, y: box.y, w: box.w, h: box.h, rotationDeg: box.rotationDeg };
    });
}

/**
 * 1. 処理名: 編集モード矢印キー移動処理
 * 2. 処理概要: 矢印キーによる選択中コントロール・アクター全件の 1px / 8px 微調整移動を実行する
 * 3. 実装理由: 複数選択の一括移動と Overrides 編集中の上書き保存をキーボードからも行うため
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
  if (!delta || store.selection.kind === 'canvas') return;
  e.preventDefault();
  const updates = computeNudgeUpdates(
    store.draftDocument,
    store.selection,
    store.overrideEditStateId,
    delta[0],
    delta[1],
  );
  if (updates.controls.length > 0) store.updateControls(updates.controls);
  if (updates.actors.length > 0) store.updateActors(updates.actors);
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
      store.setToast(
        res.ok
          ? { key: 'toast.saved', params: { fileName: res.fileName ?? 'project.vpad.json' } }
          : { key: 'toast.saveCancelled', params: { error: res.error ?? '' } },
      );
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
  store.setToast({ key: 'toast.copied', params: { count: payload.items.length } });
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
  const { t } = useTranslation();
  const matchedPreset =
    DEVICE_PRESETS.find((p) => {
      const resolved = resolveOrientedCanvasSize(p.width, p.height, p.orientation, allowOrientationSwitch, orientation);
      return resolved.width === width && resolved.height === height;
    })?.id ?? 'custom';

  return (
    <div className="flex w-full shrink-0 items-center justify-center gap-2 border-b border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-200">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        {t('canvas.previewDevice')}
      </span>
      <select
        disabled={isRunning}
        value={matchedPreset}
        onChange={(e) => {
          const preset = DEVICE_PRESETS.find((p) => p.id === e.target.value);
          if (preset) onSelectPreset(preset.width, preset.height, preset.orientation);
        }}
        className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-100 disabled:opacity-50"
      >
        {matchedPreset === 'custom' && <option value="custom">{t('canvas.customPreset')}</option>}
        {DEVICE_PRESETS.map((p) => {
          const key = PRESET_LABEL_KEYS[p.id];
          return (
            <option key={p.id} value={p.id}>
              {key ? t(key) : p.label}
            </option>
          );
        })}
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
          title={t('canvas.widthTitle')}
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
          title={t('canvas.heightTitle')}
        />
      </div>

      <button
        type="button"
        disabled={isRunning || !allowOrientationSwitch}
        onClick={onToggleOrientation}
        className="whitespace-nowrap rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-sky-300 hover:bg-slate-700 disabled:opacity-50"
        title={allowOrientationSwitch ? t('canvas.rotateTitle') : t('canvas.orientationFixedTitle')}
      >
        {allowOrientationSwitch
          ? `↻ ${orientation === 'portrait' ? t('canvas.portraitShort') : t('canvas.landscapeShort')}`
          : orientation === 'portrait'
            ? t('canvas.portraitFixed')
            : t('canvas.landscapeFixed')}
      </button>

      <button
        type="button"
        disabled={isRunning}
        onClick={onToggleLeftHanded}
        className={`whitespace-nowrap rounded border px-2 py-0.5 text-xs transition-colors disabled:opacity-50 ${
          leftHanded
            ? 'border-amber-500/70 bg-amber-500/20 text-amber-200'
            : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
        }`}
        title={t('canvas.leftHandedTitle')}
      >
        ⇄ {t('canvas.leftHanded')}: {leftHanded ? t('common.on') : t('common.off')}
      </button>

      <select
        value={zoom}
        onChange={(e) => onChangeZoom(Number(e.target.value))}
        className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-xs text-slate-300"
        title={t('canvas.zoomTitle')}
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
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<EditDragSession | null>(null);
  const marqueeStartRef = useRef<{ x: number; y: number; additive: boolean } | null>(null);
  const [marquee, setMarquee] = useState<RectBounds | null>(null);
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
  const previewStateId = resolvePreviewStateId(draftDocument, activePreviewStateId);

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

    const previewRuntime = new VPadRuntime(draftDocument, { editMode: true, previewStateId });
    const editOverlay = buildEditOverlayData(draftDocument, selection, guides, previewStateId, marquee);
    rendererRef.current.renderToCanvas(canvas, previewRuntime, new InputRouter(previewRuntime).getVisualState(), {
      ...displayOptions,
      editOverlay,
    });
  }, [isRunning, draftDocument, displayOptions, selection, guides, previewStateId, marquee]);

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
    const visibleControls = resolveEditorControls(draftDocument, previewStateId);
    const visibleActors = getEditorSelectableActors(draftDocument, previewStateId);
    const resizeId = hitTestResizeHandle(ctxPt.pt, selection, visibleControls, cw, ch, usable);
    if (resizeId) {
      ctxPt.canvas.setPointerCapture(e.pointerId);
      dragRef.current = createDragSession('resize', 'control', resizeId, ctxPt.pt, buildDragContext([resizeId]));
      return;
    }

    const hit = hitTestEditorElements(ctxPt.pt.x, ctxPt.pt.y, visibleControls, visibleActors, cw, ch, usable);
    ctxPt.canvas.setPointerCapture(e.pointerId);
    if (!hit) {
      if (!e.shiftKey) store.selectCanvas();
      marqueeStartRef.current = { x: ctxPt.pt.x, y: ctxPt.pt.y, additive: e.shiftKey };
      return;
    }
    const ids = applyHitSelection(hit, e.shiftKey);
    if (ids) dragRef.current = createDragSession('move', hit.kind, hit.id, ctxPt.pt, buildDragContext(ids));
  };

  /**
   * 1. 処理名: クリック選択適用
   * 2. 処理概要: Shift なしは未選択要素のみ単独選択し（選択済みなら複数選択を維持）、Shift ありは選択をトグルする
   * 3. 実装理由: 複数選択中の要素をドラッグしたとき選択を崩さず一括移動するため
   *
   * @param hit ヒットした要素
   * @param hit.kind 要素種別
   * @param hit.id 要素ID
   * @param additive Shift 押下中か
   * @returns ドラッグ対象ID一覧（選択解除した場合は null）
   */
  const applyHitSelection = (hit: { kind: 'control' | 'actor'; id: string }, additive: boolean): string[] | null => {
    const alreadySelected = selection.kind === hit.kind && selection.ids.includes(hit.id);
    if (additive) {
      store.selectItem(hit.kind, hit.id, true);
      if (alreadySelected) return null;
    } else if (!alreadySelected) {
      store.selectItem(hit.kind, hit.id, false);
    }
    const nextSelection = useEditorStore.getState().selection;
    return nextSelection.kind === hit.kind ? nextSelection.ids : [hit.id];
  };

  /**
   * 1. 処理名: ドラッグ開始コンテキスト生成
   * 2. 処理概要: 現在のプロジェクト・対象ID群・Overrides 編集ステートをまとめる
   * 3. 実装理由: ドラッグ移動/リサイズの書き込み先を Overrides 編集状態と一致させるため
   *
   * @param ids 対象ID一覧
   * @returns ドラッグ開始コンテキスト
   */
  const buildDragContext = (ids: string[]) => ({
    doc: draftDocument,
    ids,
    overrideStateId: useEditorStore.getState().overrideEditStateId,
  });

  /**
   * 1. 処理名: コントロールドラッグ移動適用
   * 2. 処理概要: 主対象をグリッド・スマートガイドへ吸着させ、同じ移動量を選択中の全コントロールへ適用する
   * 3. 実装理由: 範囲選択・複数選択した部品をまとめて移動するため
   *
   * @param drag ドラッグセッション
   * @param dx X移動量
   * @param dy Y移動量
   * @returns なし
   */
  const applyControlMove = (drag: EditDragSession, dx: number, dy: number) => {
    const { width: cw, height: ch, orientation, notchPolicy } = draftDocument.canvas;
    const usable = getUsableBounds(cw, ch, orientation, notchPolicy);
    const movingIds = new Set(drag.items.map((i) => i.id));
    const snapTargets = resolveEditorControls(draftDocument, previewStateId).filter(
      (c) => c.id === drag.id || !movingIds.has(c.id),
    );
    const smart = computeSmartSnap(
      drag.id,
      snapValue(drag.origX + dx, snapToGrid),
      snapValue(drag.origY + dy, snapToGrid),
      snapTargets,
      cw,
      ch,
      usable,
    );
    setGuides({ x: smart.guideX, y: smart.guideY });
    store.updateControls(
      computeControlMoveUpdates(drag, draftDocument, smart.x - drag.origX, smart.y - drag.origY),
      false,
    );
  };

  /**
   * 1. 処理名: 範囲選択矩形更新
   * 2. 処理概要: 範囲選択ドラッグ中であれば現在位置までの矩形を更新する
   * 3. 実装理由: pointerMove ハンドラの認知的複雑度を抑えるため
   *
   * @param pt 現在の論理座標
   * @returns 範囲選択中であれば true
   */
  const updateMarquee = (pt: LogicalPoint): boolean => {
    const start = marqueeStartRef.current;
    if (!start) return false;
    setMarquee(normalizeRect(start, pt));
    return true;
  };

  /**
   * 1. 処理名: 範囲選択確定
   * 2. 処理概要: 範囲選択矩形と交差する表示中の部品（なければアクター）を選択状態にする
   * 3. 実装理由: 表示中の要素のみを対象にした矩形選択を実現するため
   *
   * @param pt 終了時の論理座標
   * @returns なし
   */
  const finishMarquee = (pt: LogicalPoint) => {
    const start = marqueeStartRef.current;
    marqueeStartRef.current = null;
    setMarquee(null);
    if (!start) return;
    const rect = normalizeRect(start, pt);
    if (rect.w < 3 && rect.h < 3) return;
    const { width: cw, height: ch, orientation, notchPolicy } = draftDocument.canvas;
    const result = collectItemsInRect(
      rect,
      resolveEditorControls(draftDocument, previewStateId),
      getEditorSelectableActors(draftDocument, previewStateId),
      cw,
      ch,
      getUsableBounds(cw, ch, orientation, notchPolicy),
    );
    if (result) store.selectItems(result.kind, result.ids, start.additive);
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    const ctxPt = resolvePointerContext(e);
    if (!ctxPt) return;
    if (isRunning && routerRef.current) {
      routerRef.current.pointerMove(e.pointerId, ctxPt.pt.x, ctxPt.pt.y, performance.now());
      return;
    }
    if (updateMarquee(ctxPt.pt)) return;
    const drag = dragRef.current;
    if (!drag) return;
    const dx = ctxPt.pt.x - drag.startClientX;
    const dy = ctxPt.pt.y - drag.startClientY;
    if (dx !== 0 || dy !== 0) {
      drag.dirty = true;
    }

    if (drag.kind === 'actor') {
      const snappedDx = snapValue(drag.origX + dx, snapToGrid) - drag.origX;
      const snappedDy = snapValue(drag.origY + dy, snapToGrid) - drag.origY;
      store.updateActors(computeActorMoveUpdates(drag, snappedDx, snappedDy), false);
      return;
    }
    if (drag.mode === 'move') {
      applyControlMove(drag, dx, dy);
      return;
    }
    const update = computeControlResizeUpdate(drag, draftDocument, dx, dy);
    if (update) store.updateControl(update.id, update.patch, false);
  };

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const ctxPt = resolvePointerContext(e);
    if (!ctxPt) return;
    if (isRunning && routerRef.current) {
      routerRef.current.pointerUp(e.pointerId, ctxPt.pt.x, ctxPt.pt.y, performance.now());
      return;
    }
    finishMarquee(ctxPt.pt);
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
            {t('canvas.designFrame', { width: draftDocument.canvas.width, height: draftDocument.canvas.height })}
          </span>
          {isRunning && (
            <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-300">
              {t('canvas.liveLog', { log: lastLog })}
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
