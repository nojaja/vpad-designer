import { create } from 'zustand';
import {
  getUsableBounds,
  inferLayerFromPoint,
  toAbsolutePosition,
  toLayerRelativePosition,
} from '../../schema/layout.ts';
import {
  createDefaultActor,
  createDefaultControl,
  createDefaultLayers,
  createEmptyProject,
  DEFAULT_LAYER_ID,
  HUD_LAYER_ID,
} from '../../schema/presets.ts';
import type {
  ActorNode,
  ActorType,
  ControlLayer,
  ControlNode,
  ControlType,
  UILayer,
  VPadCanvasConfig,
  VPadProject,
  VPadStateMachine,
} from '../../schema/types.ts';
import type { VPadClipboardPayload } from '../clipboard.ts';

/**
 * 1. 処理名: 表示オプション型
 * 2. 処理概要: ツールバーのグリッド・サムゾーン・設計注釈・HUD表示トグル状態を保持する
 * 3. 実装理由: 編集・実行・共有同期の3箇所で同一の表示設定を共有するため
 */
export interface EditorDisplayOptions {
  showGrid: boolean;
  showThumbZone: boolean;
  showAnnotations: boolean;
  showHud: boolean;
  showSafeArea: boolean;
}

/**
 * 1. 処理名: 選択対象型
 * 2. 処理概要: キャンバスフレーム・アクター群・コントローラUI群の現在の選択状態を表現する
 * 3. 実装理由: プロパティパネルの動的切替と複数選択D&Dを一貫管理するため
 */
export type EditorSelection =
  | { kind: 'canvas' }
  | { kind: 'actor'; ids: string[] }
  | { kind: 'control'; ids: string[] };

/**
 * 1. 処理名: トースト通知キー型
 * 2. 処理概要: エディタ内で表示するトースト通知の翻訳キーを列挙する
 * 3. 実装理由: ストアに翻訳済み文字列を持たせず、型安全なキーのみを保持するため
 */
export type ToastMessageKey =
  | 'toast.pasted'
  | 'toast.copied'
  | 'toast.saved'
  | 'toast.saveCancelled'
  | 'toast.specExported'
  | 'toast.specExportCancelled'
  | 'toast.loaded'
  | 'toast.loadError'
  | 'toast.sampleLoaded'
  | 'toast.sampleValidationError'
  | 'toast.sampleFetchError'
  | 'toast.resendCompleted'
  | 'toast.payloadSizeExceeded'
  | 'toast.roomRegenerated'
  | 'toast.clientUrlCopied';

/**
 * 1. 処理名: トースト通知ペイロード型
 * 2. 処理概要: トースト翻訳キーと補間パラメータのペアを保持する
 * 3. 実装理由: 表示直前にコンポーネント側で t(key, params) により文字列解決するため
 */
export interface ToastPayload {
  key: ToastMessageKey;
  params?: Record<string, string | number>;
}

/**
 * 1. 処理名: エディタストア状態型
 * 2. 処理概要: draftDocument と lastRunSnapshot の分離、履歴、選択状態、操作アクションを定義する
 * 3. 実装理由: ADR-0002 の実行スナップショット分離と Undo/Redo を単一ストアで保証するため
 */
export interface EditorStoreState {
  draftDocument: VPadProject;
  lastRunSnapshot: VPadProject | null;
  runRevision: number;
  isRunning: boolean;
  activeTool: 'select';
  snapToGrid: boolean;
  displayOptions: EditorDisplayOptions;
  selection: EditorSelection;
  activeLayerId: string;
  activePreviewStateId: string;
  /** プロパティパネルで編集中の Overrides ステートID（空文字は基本設定） */
  overrideEditStateId: string;
  past: VPadProject[];
  future: VPadProject[];
  toastMessage: ToastPayload | null;
  loadProject: (project: VPadProject) => void;
  selectLayer: (layerId: string) => void;
  setPreviewStateId: (stateId: string) => void;
  setOverrideEditStateId: (stateId: string) => void;
  updateStateMachine: (stateMachine: VPadStateMachine | undefined) => void;
  addStateMachineState: (name?: string) => void;
  removeStateMachineState: (stateId: string) => void;
  addLayer: (name?: string) => void;
  updateLayer: (layerId: string, patch: Partial<UILayer>) => void;
  deleteLayer: (layerId: string) => void;
  changeControlLayerId: (id: string, layerId: string) => void;
  updateCanvas: (patch: Partial<VPadCanvasConfig>) => void;
  updateInitialState: (nextState: Record<string, boolean | number | string>) => void;
  addActor: (type: ActorType, x: number, y: number) => void;
  updateActor: (id: string, patch: Partial<ActorNode>, recordHistory?: boolean) => void;
  updateActors: (updates: Array<{ id: string; patch: Partial<ActorNode> }>, recordHistory?: boolean) => void;
  deleteActors: (ids: string[]) => void;
  addControl: (type: ControlType, absX: number, absY: number, layer?: ControlLayer) => void;
  changeControlLayer: (id: string, newLayer: ControlLayer) => void;
  updateControl: (id: string, patch: Partial<ControlNode>, recordHistory?: boolean) => void;
  updateControls: (updates: Array<{ id: string; patch: Partial<ControlNode> }>, recordHistory?: boolean) => void;
  commitHistorySnapshot: (beforeDoc: VPadProject) => void;
  deleteControls: (ids: string[]) => void;
  reorderControl: (id: string, direction: 'up' | 'down') => void;
  moveControlOrder: (draggedId: string, targetId: string) => void;
  moveControlToLayer: (controlId: string, targetLayerId: string) => void;
  bringControlToFront: (id: string) => void;
  sendControlToBack: (id: string) => void;
  moveActorOrder: (draggedId: string, targetId: string) => void;
  toggleAllActorsVisible: () => void;
  duplicateSelection: () => void;
  pasteClipboardPayload: (payload: VPadClipboardPayload) => void;
  selectCanvas: () => void;
  selectItem: (kind: 'actor' | 'control', id: string, additive?: boolean) => void;
  selectItems: (kind: 'actor' | 'control', ids: string[], additive?: boolean) => void;
  undo: () => void;
  redo: () => void;
  toggleDisplayOption: (key: keyof EditorDisplayOptions) => void;
  setSnapToGrid: (enabled: boolean) => void;
  startRun: () => void;
  stopRun: () => void;
  setToast: (message: ToastPayload | null) => void;
}

const MAX_HISTORY = 50;

/**
 * 1. 処理名: プロジェクトディープクローン
 * 2. 処理概要: VPadProject を完全に独立した新しいオブジェクトへ複製する
 * 3. 実装理由: Undo履歴および lastRunSnapshot との参照共有による破壊を防ぐため
 *
 * @param project 複製元プロジェクト
 * @returns 複製済み VPadProject
 */
export function cloneProject(project: VPadProject): VPadProject {
  return JSON.parse(JSON.stringify(project)) as VPadProject;
}

/**
 * 1. 処理名: 選択状態整合性チェックヘルパー
 * 2. 処理概要: Undo/Redo 後のドキュメントに存在しない選択IDを除外し、空なら canvas 選択へ戻す
 * 3. 実装理由: 履歴復元後に存在しない要素を参照し続ける不整合を防ぐため
 *
 * @param selection 現在の選択状態
 * @param doc 復元後のプロジェクト
 * @returns 整合済みの選択状態
 */
function sanitizeSelection(selection: EditorSelection, doc: VPadProject): EditorSelection {
  if (selection.kind === 'canvas') return selection;
  const validSet = new Set((selection.kind === 'actor' ? doc.actors : doc.controls).map((item) => item.id));
  const ids = selection.ids.filter((id) => validSet.has(id));
  return ids.length > 0 ? { kind: selection.kind, ids } : { kind: 'canvas' };
}

/**
 * 1. 処理名: 履歴スタック付きドキュメント更新ヘルパー
 * 2. 処理概要: 現在の draftDocument を past に積み、新しいドキュメントを反映する
 * 3. 実装理由: すべての編集操作で Undo/Redo 履歴記録を一貫化するため
 *
 * @param state 現在のストア状態
 * @param nextDoc 更新後プロジェクト
 * @param recordHistory 履歴へ積むかどうか
 * @returns 更新差分状態
 */
function commitDraft(state: EditorStoreState, nextDoc: VPadProject, recordHistory = true): Partial<EditorStoreState> {
  if (!recordHistory) {
    return { draftDocument: nextDoc };
  }
  const nextPast = [...state.past, cloneProject(state.draftDocument)].slice(-MAX_HISTORY);
  return { draftDocument: nextDoc, past: nextPast, future: [] };
}

/**
 * 1. 処理名: 一括パッチ適用ヘルパー
 * 2. 処理概要: ID と部分パッチの組の配列を要素配列へ浅くマージする
 * 3. 実装理由: 複数コントロール／アクターの一括移動を1回の履歴で反映するため
 *
 * @param items 対象要素配列
 * @param updates ID と部分パッチの組の配列
 * @returns 更新後の要素配列
 */
function applyBatchPatches<T extends { id: string }>(
  items: T[],
  updates: Array<{ id: string; patch: Partial<T> }>,
): T[] {
  const patchMap = new Map(updates.map((u) => [u.id, u.patch]));
  return items.map((item) => {
    const patch = patchMap.get(item.id);
    return patch ? { ...item, ...patch } : item;
  });
}

/**
 * 1. 処理名: コントロール配列順序入替ヘルパー
 * 2. 処理概要: 指定コントロールを配列内で1つ前または後ろへ移動し zIndex を再採番する
 * 3. 実装理由: レイヤーパネルの描画順序並べ替えを簡潔に実装するため
 *
 * @param controls コントロール配列
 * @param id 対象ID
 * @param direction 移動方向
 * @returns 更新後コントロール配列
 */
function reorderControlsList(controls: ControlNode[], id: string, direction: 'up' | 'down'): ControlNode[] {
  const idx = controls.findIndex((c) => c.id === id);
  if (idx < 0) return controls;
  const targetIdx = direction === 'up' ? idx + 1 : idx - 1;
  if (targetIdx < 0 || targetIdx >= controls.length) return controls;
  const copy = [...controls];
  const [moved] = copy.splice(idx, 1);
  copy.splice(targetIdx, 0, moved);
  return copy.map((ctrl, i) => ({ ...ctrl, zIndex: i }));
}

/**
 * 1. 処理名: 配列要素ドラッグ並び替えヘルパー
 * 2. 処理概要: 指定IDの要素をターゲットIDの位置へ移動した新しい配列を返す
 * 3. 実装理由: コントロールとアクターのドラッグ並び替えロジックを共通化し重複を排除するため
 *
 * @param items 対象配列
 * @param draggedId 移動元ID
 * @param targetId 移動先ID
 * @returns 移動後の配列（変更不要時は null）
 */
function moveItemById<T extends { id: string }>(items: T[], draggedId: string, targetId: string): T[] | null {
  if (draggedId === targetId) return null;
  const fromIdx = items.findIndex((item) => item.id === draggedId);
  const toIdx = items.findIndex((item) => item.id === targetId);
  if (fromIdx < 0 || toIdx < 0) return null;
  const copy = [...items];
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);
  return copy;
}

/**
 * 1. 処理名: コントロール最前面/最背面移動ヘルパー
 * 2. 処理概要: 指定コントロールの zIndex を他要素の最大+1または最小-1へ更新し配列端へ移動する
 * 3. 実装理由: 全面ジェスチャー等の重なり順をワンクリックで最前面・最背面へ切り替えられるようにするため
 *
 * @param controls コントロール配列
 * @param id 対象コントロールID
 * @param edge 移動先（front: 最前面 / back: 最背面）
 * @returns 更新後のコントロール配列
 */
function moveControlToEdge(controls: ControlNode[], id: string, edge: 'front' | 'back'): ControlNode[] {
  const idx = controls.findIndex((c) => c.id === id);
  if (idx < 0) return controls;
  const others = controls.filter((c) => c.id !== id);
  const zValues = others.map((c) => c.zIndex ?? 0);
  const nextZ =
    edge === 'front'
      ? zValues.length > 0
        ? Math.max(...zValues) + 1
        : 1
      : zValues.length > 0
        ? Math.min(...zValues) - 1
        : -1;
  const updated: ControlNode = { ...controls[idx], zIndex: nextZ };
  return edge === 'front' ? [...others, updated] : [updated, ...others];
}

/**
 * 1. 処理名: 一意ID生成ヘルパー
 * 2. 処理概要: 既存ID集合と衝突しない新しいアイテムIDを生成して集合へ登録する
 * 3. 実装理由: 同一タブ・別タブからの複数回貼り付けでIDが重複するのを防ぐため
 *
 * @param prefix ID接頭辞（部品種別など）
 * @param existingIds 既存IDの集合
 * @returns 一意な新規ID
 */
function createUniqueItemId(prefix: string, existingIds: Set<string>): string {
  const stamp = Date.now().toString(36);
  let seq = 0;
  let candidate = `${prefix}_${stamp}_${seq}`;
  while (existingIds.has(candidate)) {
    seq += 1;
    candidate = `${prefix}_${stamp}_${seq}`;
  }
  existingIds.add(candidate);
  return candidate;
}

/**
 * 1. 処理名: コントローラUI複製追加ヘルパー
 * 2. 処理概要: コントロール配列を複製・オフセット・レイヤーID補完してプロジェクト末尾へ追加する
 * 3. 実装理由: 複製(Ctrl+D)と貼り付け(Ctrl+V)で同一の追加ロジックを共有するため
 *
 * @param next 更新対象プロジェクト
 * @param sources 複製元コントロール配列
 * @param fallbackLayerId レイヤーID欠損時のフォールバック先
 * @returns 追加された新ID配列
 */
function appendClonedControls(next: VPadProject, sources: ControlNode[], fallbackLayerId: string): string[] {
  const existingIds = new Set(next.controls.map((c) => c.id));
  const validLayerIds = new Set((next.layers ?? createDefaultLayers()).map((l) => l.id));
  const resolvedFallback = validLayerIds.has(fallbackLayerId)
    ? fallbackLayerId
    : (next.layers?.[0]?.id ?? DEFAULT_LAYER_ID);
  const newIds: string[] = [];
  for (const orig of sources) {
    const copy = JSON.parse(JSON.stringify(orig)) as ControlNode;
    copy.id = createUniqueItemId(orig.type, existingIds);
    copy.name = `${orig.name} Copy`;
    copy.transform.x += 20;
    copy.transform.y += 20;
    if (!copy.layerId || !validLayerIds.has(copy.layerId)) {
      copy.layerId = resolvedFallback;
    }
    next.controls.push(copy);
    newIds.push(copy.id);
  }
  return newIds;
}

/**
 * 1. 処理名: アクター複製追加ヘルパー
 * 2. 処理概要: アクター配列を複製・オフセットしてプロジェクト末尾へ追加する
 * 3. 実装理由: 複製と貼り付けの両方でアクターの一貫した新規採番を行うため
 *
 * @param next 更新対象プロジェクト
 * @param sources 複製元アクター配列
 * @returns 追加された新ID配列
 */
function appendClonedActors(next: VPadProject, sources: ActorNode[]): string[] {
  const existingIds = new Set(next.actors.map((a) => a.id));
  const newIds: string[] = [];
  for (const orig of sources) {
    const copy = JSON.parse(JSON.stringify(orig)) as ActorNode;
    copy.id = createUniqueItemId(orig.type, existingIds);
    copy.name = `${orig.name} Copy`;
    copy.x += 20;
    copy.y += 20;
    next.actors.push(copy);
    newIds.push(copy.id);
  }
  return newIds;
}

/**
 * 1. 処理名: レイヤー定義正規化ヘルパー
 * 2. 処理概要: 読み込んだプロジェクトに layers 配列と各コントロールの layerId を補完する
 * 3. 実装理由: レイヤー未定義の既存プロジェクトでもレイヤー一覧編集を一貫して行えるようにするため
 *
 * @param project 正規化対象プロジェクト
 * @returns 正規化済み VPadProject
 */
function normalizeProjectLayers(project: VPadProject): VPadProject {
  const cloned = cloneProject(project);
  const layers =
    cloned.layers && cloned.layers.length > 0
      ? cloned.layers.map((l) => ({ ...l, editorVisible: l.editorVisible ?? true }))
      : createDefaultLayers();
  const fallbackId = layers[0]?.id ?? DEFAULT_LAYER_ID;
  const layerIdSet = new Set(layers.map((l) => l.id));
  cloned.layers = layers;
  cloned.controls = cloned.controls.map((c) => ({
    ...c,
    layerId: c.layerId && layerIdSet.has(c.layerId) ? c.layerId : fallbackId,
  }));
  return cloned;
}

/**
 * 1. 処理名: エディタ Zustand ストア
 * 2. 処理概要: 4ペインエディタUIの全編集状態・履歴・実行モード切替を管理する
 * 3. 実装理由: ツールバー・レイヤー・キャンバス・プロパティ間の即時同期を実現するため
 */
export const useEditorStore = create<EditorStoreState>((set, get) => ({
  draftDocument: createEmptyProject(),
  lastRunSnapshot: null,
  runRevision: 0,
  isRunning: false,
  activeTool: 'select',
  snapToGrid: true,
  displayOptions: { showGrid: true, showThumbZone: true, showAnnotations: true, showHud: true, showSafeArea: true },
  selection: { kind: 'canvas' },
  activeLayerId: DEFAULT_LAYER_ID,
  activePreviewStateId: '',
  overrideEditStateId: '',
  past: [],
  future: [],
  toastMessage: null,

  loadProject: (project) => {
    const normalized = normalizeProjectLayers(project);
    set({
      draftDocument: normalized,
      isRunning: false,
      selection: { kind: 'canvas' },
      activeLayerId: normalized.layers?.[0]?.id ?? DEFAULT_LAYER_ID,
      activePreviewStateId: normalized.stateMachine?.initialStateId ?? '',
      overrideEditStateId: '',
      past: [],
      future: [],
    });
  },

  selectLayer: (layerId) => set({ activeLayerId: layerId }),

  setPreviewStateId: (stateId) => set({ activePreviewStateId: stateId }),

  setOverrideEditStateId: (stateId) =>
    set((state) => ({
      overrideEditStateId: stateId,
      activePreviewStateId: stateId || state.activePreviewStateId,
    })),

  updateStateMachine: (stateMachine) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      next.stateMachine = stateMachine;
      const nextPreviewId = stateMachine?.initialStateId ?? '';
      return { ...commitDraft(state, next, true), activePreviewStateId: nextPreviewId };
    }),

  addStateMachineState: (name) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      const current = next.stateMachine ?? { initialStateId: '', states: [] };
      const idx = current.states.length + 1;
      const id = `state_${Date.now().toString(36)}_${idx}`;
      const nextStates = [...current.states, { id, name: name?.trim() || `状態 ${idx}` }];
      next.stateMachine = {
        initialStateId: current.initialStateId || id,
        states: nextStates,
      };
      return {
        ...commitDraft(state, next, true),
        activePreviewStateId: state.activePreviewStateId || next.stateMachine.initialStateId,
      };
    }),

  removeStateMachineState: (stateId) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      if (!next.stateMachine) return {};
      const remaining = next.stateMachine.states.filter((s) => s.id !== stateId);
      if (remaining.length === 0) {
        next.stateMachine = undefined;
        return { ...commitDraft(state, next, true), activePreviewStateId: '', overrideEditStateId: '' };
      }
      const nextInitial =
        next.stateMachine.initialStateId === stateId ? remaining[0].id : next.stateMachine.initialStateId;
      next.stateMachine = { initialStateId: nextInitial, states: remaining };
      next.layers = next.layers?.map((l) => ({
        ...l,
        visibleInStates: l.visibleInStates?.filter((id) => id !== stateId),
      }));
      next.actors = next.actors.map((a) => ({
        ...a,
        visibleInStates: a.visibleInStates?.filter((id) => id !== stateId),
        controllableInStates: a.controllableInStates?.filter((id) => id !== stateId),
      }));
      return {
        ...commitDraft(state, next, true),
        activePreviewStateId: nextInitial,
        overrideEditStateId: state.overrideEditStateId === stateId ? '' : state.overrideEditStateId,
      };
    }),

  addLayer: (name) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      const layers = next.layers ?? createDefaultLayers();
      const id = `layer_${Date.now().toString(36)}`;
      const layerName = name?.trim() || `レイヤー ${layers.length + 1}`;
      next.layers = [...layers, { id, name: layerName, editorVisible: true }];
      return { ...commitDraft(state, next, true), activeLayerId: id };
    }),

  updateLayer: (layerId, patch) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      const layers = next.layers ?? createDefaultLayers();
      next.layers = layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l));
      return commitDraft(state, next, true);
    }),

  deleteLayer: (layerId) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      const layers = next.layers ?? createDefaultLayers();
      if (layers.length <= 1) return {};
      const remaining = layers.filter((l) => l.id !== layerId);
      const fallbackId = remaining[0]?.id ?? DEFAULT_LAYER_ID;
      next.layers = remaining;
      next.controls = next.controls.map((c) => (c.layerId === layerId ? { ...c, layerId: fallbackId } : c));
      const nextActive = state.activeLayerId === layerId ? fallbackId : state.activeLayerId;
      return { ...commitDraft(state, next, true), activeLayerId: nextActive };
    }),

  changeControlLayerId: (id, layerId) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      next.controls = next.controls.map((c) => (c.id === id ? { ...c, layerId } : c));
      return commitDraft(state, next, true);
    }),

  updateCanvas: (patch) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      next.canvas = { ...next.canvas, ...patch };
      return commitDraft(state, next, true);
    }),

  updateInitialState: (nextState) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      next.initialState = { ...nextState };
      if (next.stateMeta) {
        for (const key of Object.keys(next.stateMeta)) {
          if (!(key in next.initialState)) {
            delete next.stateMeta[key];
          }
        }
      }
      return commitDraft(state, next, true);
    }),

  addActor: (type, x, y) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      const id = `${type}_${Date.now().toString(36)}`;
      next.actors.push(createDefaultActor(type, Math.round(x), Math.round(y), id));
      return { ...commitDraft(state, next, true), selection: { kind: 'actor', ids: [id] } };
    }),

  updateActor: (id, patch, recordHistory = true) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      next.actors = next.actors.map((a) => (a.id === id ? { ...a, ...patch } : a));
      return commitDraft(state, next, recordHistory);
    }),

  updateActors: (updates, recordHistory = true) =>
    set((state) => {
      if (updates.length === 0) return {};
      const next = cloneProject(state.draftDocument);
      next.actors = applyBatchPatches(next.actors, updates);
      return commitDraft(state, next, recordHistory);
    }),

  deleteActors: (ids) =>
    set((state) => {
      const idSet = new Set(ids);
      const next = cloneProject(state.draftDocument);
      next.actors = next.actors.filter((a) => !idSet.has(a.id));
      return { ...commitDraft(state, next, true), selection: { kind: 'canvas' } };
    }),

  addControl: (type, absX, absY, targetLayer) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      const { width, height, orientation, notchPolicy } = next.canvas;
      const usable = getUsableBounds(width, height, orientation, notchPolicy);
      const layer = targetLayer ?? inferLayerFromPoint(absX, absY, width, height);
      const rel = toLayerRelativePosition(absX, absY, layer, width, height, usable);
      const id = `${type}_${Date.now().toString(36)}`;
      const layers = next.layers ?? createDefaultLayers();
      let targetLayerId = layers.some((l) => l.id === state.activeLayerId)
        ? state.activeLayerId
        : (layers[0]?.id ?? DEFAULT_LAYER_ID);

      if (type === 'ui_hud') {
        const existingHud = layers.find((l) => l.id === HUD_LAYER_ID || l.name.trim().toUpperCase() === 'HUD');
        if (existingHud) {
          targetLayerId = existingHud.id;
          next.layers = layers;
        } else {
          const hudLayer: UILayer = { id: HUD_LAYER_ID, name: 'HUD', editorVisible: true };
          next.layers = [...layers, hudLayer];
          targetLayerId = HUD_LAYER_ID;
        }
      }

      next.controls.push(createDefaultControl(type, Math.round(rel.x), Math.round(rel.y), id, layer, targetLayerId));
      return { ...commitDraft(state, next, true), selection: { kind: 'control', ids: [id] } };
    }),

  changeControlLayer: (id, newLayer) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      const { width, height, orientation, notchPolicy } = next.canvas;
      const usable = getUsableBounds(width, height, orientation, notchPolicy);
      next.controls = next.controls.map((c) => {
        if (c.id !== id) return c;
        const abs = toAbsolutePosition(c.transform.x, c.transform.y, c.layer, width, height, usable);
        const rel = toLayerRelativePosition(abs.x, abs.y, newLayer, width, height, usable);
        return {
          ...c,
          layer: newLayer,
          transform: { ...c.transform, x: Math.round(rel.x), y: Math.round(rel.y) },
        };
      });
      return commitDraft(state, next, true);
    }),

  updateControl: (id, patch, recordHistory = true) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      next.controls = next.controls.map((c) => (c.id === id ? { ...c, ...patch } : c));
      return commitDraft(state, next, recordHistory);
    }),

  updateControls: (updates, recordHistory = true) =>
    set((state) => {
      if (updates.length === 0) return {};
      const next = cloneProject(state.draftDocument);
      next.controls = applyBatchPatches(next.controls, updates);
      return commitDraft(state, next, recordHistory);
    }),

  commitHistorySnapshot: (beforeDoc) =>
    set((state) => ({
      past: [...state.past, cloneProject(beforeDoc)].slice(-MAX_HISTORY),
      future: [],
    })),

  deleteControls: (ids) =>
    set((state) => {
      const idSet = new Set(ids);
      const next = cloneProject(state.draftDocument);
      next.controls = next.controls.filter((c) => !idSet.has(c.id));
      return { ...commitDraft(state, next, true), selection: { kind: 'canvas' } };
    }),

  reorderControl: (id, direction) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      next.controls = reorderControlsList(next.controls, id, direction);
      return commitDraft(state, next, true);
    }),

  moveControlOrder: (draggedId, targetId) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      const targetCtrl = next.controls.find((c) => c.id === targetId);
      const reordered = moveItemById(next.controls, draggedId, targetId);
      if (!reordered || !targetCtrl) return {};
      next.controls = reordered.map((ctrl, i) =>
        ctrl.id === draggedId
          ? { ...ctrl, layerId: targetCtrl.layerId ?? ctrl.layerId, zIndex: i }
          : { ...ctrl, zIndex: i },
      );
      return commitDraft(state, next, true);
    }),

  moveControlToLayer: (controlId, targetLayerId) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      const target = next.controls.find((c) => c.id === controlId);
      if (!target || target.layerId === targetLayerId) return {};
      next.controls = next.controls.map((c) => (c.id === controlId ? { ...c, layerId: targetLayerId } : c));
      return commitDraft(state, next, true);
    }),

  bringControlToFront: (id) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      next.controls = moveControlToEdge(next.controls, id, 'front');
      return commitDraft(state, next, true);
    }),

  sendControlToBack: (id) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      next.controls = moveControlToEdge(next.controls, id, 'back');
      return commitDraft(state, next, true);
    }),

  moveActorOrder: (draggedId, targetId) =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      const reordered = moveItemById(next.actors, draggedId, targetId);
      if (!reordered) return {};
      next.actors = reordered;
      return commitDraft(state, next, true);
    }),

  toggleAllActorsVisible: () =>
    set((state) => {
      const next = cloneProject(state.draftDocument);
      if (next.actors.length === 0) return {};
      const anyVisible = next.actors.some((a) => a.visible !== false);
      next.actors = next.actors.map((a) => ({ ...a, visible: !anyVisible }));
      return commitDraft(state, next, true);
    }),

  duplicateSelection: () =>
    set((state) => {
      if (state.selection.kind === 'canvas' || state.selection.ids.length === 0) return {};
      const next = cloneProject(state.draftDocument);
      const idSet = new Set(state.selection.ids);
      if (state.selection.kind === 'control') {
        const sources = next.controls.filter((c) => idSet.has(c.id));
        const newIds = appendClonedControls(next, sources, state.activeLayerId);
        if (newIds.length === 0) return {};
        return { ...commitDraft(state, next, true), selection: { kind: 'control', ids: newIds } };
      }
      const sources = next.actors.filter((a) => idSet.has(a.id));
      const newIds = appendClonedActors(next, sources);
      if (newIds.length === 0) return {};
      return { ...commitDraft(state, next, true), selection: { kind: 'actor', ids: newIds } };
    }),

  pasteClipboardPayload: (payload) =>
    set((state) => {
      if (payload.items.length === 0) return {};
      const next = cloneProject(state.draftDocument);
      if (payload.kind === 'control') {
        const newIds = appendClonedControls(next, payload.items, state.activeLayerId);
        return {
          ...commitDraft(state, next, true),
          selection: { kind: 'control', ids: newIds },
          toastMessage: { key: 'toast.pasted', params: { count: newIds.length } },
        };
      }
      const newIds = appendClonedActors(next, payload.items);
      return {
        ...commitDraft(state, next, true),
        selection: { kind: 'actor', ids: newIds },
        toastMessage: { key: 'toast.pasted', params: { count: newIds.length } },
      };
    }),

  selectCanvas: () => set({ selection: { kind: 'canvas' } }),

  selectItem: (kind, id, additive = false) =>
    set((state) => {
      if (!additive || state.selection.kind !== kind) {
        return { selection: { kind, ids: [id] } };
      }
      const exists = state.selection.ids.includes(id);
      const ids = exists ? state.selection.ids.filter((item) => item !== id) : [...state.selection.ids, id];
      return { selection: ids.length > 0 ? { kind, ids } : { kind: 'canvas' } };
    }),

  selectItems: (kind, ids, additive = false) =>
    set((state) => {
      const base = additive && state.selection.kind === kind ? state.selection.ids : [];
      const merged = [...base, ...ids.filter((id) => !base.includes(id))];
      return { selection: merged.length > 0 ? { kind, ids: merged } : { kind: 'canvas' } };
    }),

  undo: () =>
    set((state) => {
      if (state.past.length === 0) return {};
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const nextFuture = [cloneProject(state.draftDocument), ...state.future].slice(0, MAX_HISTORY);
      return {
        draftDocument: previous,
        past: nextPast,
        future: nextFuture,
        selection: sanitizeSelection(state.selection, previous),
      };
    }),

  redo: () =>
    set((state) => {
      if (state.future.length === 0) return {};
      const next = state.future[0];
      const nextFuture = state.future.slice(1);
      const nextPast = [...state.past, cloneProject(state.draftDocument)].slice(-MAX_HISTORY);
      return {
        draftDocument: next,
        past: nextPast,
        future: nextFuture,
        selection: sanitizeSelection(state.selection, next),
      };
    }),

  toggleDisplayOption: (key) =>
    set((state) => ({
      displayOptions: { ...state.displayOptions, [key]: !state.displayOptions[key] },
    })),

  setSnapToGrid: (enabled) => set({ snapToGrid: enabled }),

  startRun: () => {
    const doc = get().draftDocument;
    set((state) => ({
      lastRunSnapshot: cloneProject(doc),
      runRevision: state.runRevision + 1,
      isRunning: true,
    }));
  },

  stopRun: () => set({ isRunning: false }),

  setToast: (message) => set({ toastMessage: message }),
}));
