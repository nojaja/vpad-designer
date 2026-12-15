import { type DragEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { createDefaultLayers, createDefaultStateMachine, DEFAULT_LAYER_ID } from '../schema/presets.ts';
import type {
  ActorNode,
  ActorType,
  ControlLayer,
  ControlNode,
  ControlType,
  UILayer,
  VPadStateMachine,
} from '../schema/types.ts';
import { useEditorStore } from './store/editorStore.ts';

/**
 * 1. 処理名: 左パネルタブ種別型
 * 2. 処理概要: 左パネル上部の切り替えタブ（「部品追加」「ステート」「レイヤー」）を識別する
 * 3. 実装理由: タブ状態管理とタブ定義配列の型安全性を確保するため
 */
type LeftPanelTab = 'add' | 'state' | 'layers';

const REORDER_CONTROL_MIME = 'application/vpad-reorder-control';
const REORDER_ACTOR_MIME = 'application/vpad-reorder-actor';

const PANEL_TABS: Array<{
  id: LeftPanelTab;
  labelKey: 'layerPanel.tabs.add' | 'layerPanel.tabs.state' | 'layerPanel.tabs.layers';
}> = [
  { id: 'add', labelKey: 'layerPanel.tabs.add' },
  { id: 'state', labelKey: 'layerPanel.tabs.state' },
  { id: 'layers', labelKey: 'layerPanel.tabs.layers' },
];

const ANCHOR_OPTIONS: Array<{
  value: ControlLayer;
  shortLabel: string;
  labelKey:
    | 'layerPanel.anchors.top-left'
    | 'layerPanel.anchors.top-center'
    | 'layerPanel.anchors.top-right'
    | 'layerPanel.anchors.middle-left'
    | 'layerPanel.anchors.middle-center'
    | 'layerPanel.anchors.middle-right'
    | 'layerPanel.anchors.left'
    | 'layerPanel.anchors.center'
    | 'layerPanel.anchors.right';
}> = [
  { value: 'top-left', shortLabel: '↖', labelKey: 'layerPanel.anchors.top-left' },
  { value: 'top-center', shortLabel: '↑', labelKey: 'layerPanel.anchors.top-center' },
  { value: 'top-right', shortLabel: '↗', labelKey: 'layerPanel.anchors.top-right' },
  { value: 'middle-left', shortLabel: '←', labelKey: 'layerPanel.anchors.middle-left' },
  { value: 'middle-center', shortLabel: '•', labelKey: 'layerPanel.anchors.middle-center' },
  { value: 'middle-right', shortLabel: '→', labelKey: 'layerPanel.anchors.middle-right' },
  { value: 'left', shortLabel: '↙', labelKey: 'layerPanel.anchors.left' },
  { value: 'center', shortLabel: '↓', labelKey: 'layerPanel.anchors.center' },
  { value: 'right', shortLabel: '↘', labelKey: 'layerPanel.anchors.right' },
];

const ACTOR_PALETTE: Array<{
  type: ActorType;
  labelKey:
    | 'layerPanel.actors.actor_player'
    | 'layerPanel.actors.actor_enemy'
    | 'layerPanel.actors.actor_chest'
    | 'layerPanel.actors.actor_resource'
    | 'layerPanel.actors.actor_vehicle'
    | 'layerPanel.actors.actor_building';
}> = [
  { type: 'actor_player', labelKey: 'layerPanel.actors.actor_player' },
  { type: 'actor_enemy', labelKey: 'layerPanel.actors.actor_enemy' },
  { type: 'actor_chest', labelKey: 'layerPanel.actors.actor_chest' },
  { type: 'actor_resource', labelKey: 'layerPanel.actors.actor_resource' },
  { type: 'actor_vehicle', labelKey: 'layerPanel.actors.actor_vehicle' },
  { type: 'actor_building', labelKey: 'layerPanel.actors.actor_building' },
];

const CONTROL_PALETTE: Array<{
  type: ControlType;
  labelKey:
    | 'layerPanel.controls.ui_move_stick'
    | 'layerPanel.controls.ui_aim_stick'
    | 'layerPanel.controls.ui_button'
    | 'layerPanel.controls.ui_slider'
    | 'layerPanel.controls.ui_shift_slider'
    | 'layerPanel.controls.ui_gesture_zone'
    | 'layerPanel.controls.ui_cancel_zone'
    | 'layerPanel.controls.ui_menu_button'
    | 'layerPanel.controls.ui_inventory_slots';
}> = [
  { type: 'ui_move_stick', labelKey: 'layerPanel.controls.ui_move_stick' },
  { type: 'ui_aim_stick', labelKey: 'layerPanel.controls.ui_aim_stick' },
  { type: 'ui_button', labelKey: 'layerPanel.controls.ui_button' },
  { type: 'ui_slider', labelKey: 'layerPanel.controls.ui_slider' },
  { type: 'ui_shift_slider', labelKey: 'layerPanel.controls.ui_shift_slider' },
  { type: 'ui_gesture_zone', labelKey: 'layerPanel.controls.ui_gesture_zone' },
  { type: 'ui_cancel_zone', labelKey: 'layerPanel.controls.ui_cancel_zone' },
  { type: 'ui_menu_button', labelKey: 'layerPanel.controls.ui_menu_button' },
  { type: 'ui_inventory_slots', labelKey: 'layerPanel.controls.ui_inventory_slots' },
];

const GAME_HUD_PALETTE: Array<{ type: ControlType; labelKey: 'layerPanel.controls.ui_hud' }> = [
  { type: 'ui_hud', labelKey: 'layerPanel.controls.ui_hud' },
];

/**
 * 1. 処理名: D&Dペイロード設定ヘルパー
 * 2. 処理概要: レイヤーパネルからキャンバスへドラッグ開始した部品種別を DataTransfer に格納する
 * 3. 実装理由: キャンバスドロップ時に正しい部品またはアクターを生成するため
 *
 * @param e DragEvent
 * @param kind 種別区分
 * @param type 部品/アクター型名
 * @returns なし
 */
function handlePaletteDragStart(e: DragEvent<HTMLElement>, kind: 'actor' | 'control', type: string): void {
  e.dataTransfer.setData('application/vpad-item', JSON.stringify({ kind, type }));
  e.dataTransfer.effectAllowed = 'copy';
}

/**
 * 1. 処理名: ドラッグ並び替えハンドルプロパティ型
 * 2. 処理概要: レイヤー内の部品・アクター行に配置する共通ドラッグハンドルのプロパティを定義する
 * 3. 実装理由: コントロール行とアクター行でハンドルのクリック選択とD&D開始処理を共通化するため
 */
interface DragHandleProps {
  itemId: string;
  mimeType: string;
  isRunning: boolean;
  onSelect: (shiftKey: boolean) => void;
}

/**
 * 1. 処理名: レイヤーアイテム用ドラッグハンドル
 * 2. 処理概要: ドラッグ開始とクリック時のアイテム選択を両立するハンドル要素を描画する
 * 3. 実装理由: 並び替え操作とハンドルクリック選択の要件を満たしつつコード重複を防ぐため
 *
 * @param props DragHandleProps
 * @returns JSX要素
 */
function DragHandle(props: DragHandleProps) {
  const { itemId, mimeType, isRunning, onSelect } = props;
  const { t } = useTranslation();
  return (
    <button
      type="button"
      disabled={isRunning}
      draggable={!isRunning}
      aria-label={t('layerPanel.dragHandleAria')}
      title={t('layerPanel.dragHandleTitle')}
      onClick={(e) => {
        e.stopPropagation();
        if (!isRunning) onSelect(e.shiftKey);
      }}
      onDragStart={(e) => {
        if (isRunning) {
          e.preventDefault();
          return;
        }
        e.stopPropagation();
        e.dataTransfer.setData(mimeType, itemId);
        e.dataTransfer.effectAllowed = 'move';
      }}
      className={`select-none px-0.5 text-[11px] leading-none text-slate-500 hover:text-slate-200 ${
        isRunning ? 'cursor-not-allowed opacity-40' : 'cursor-grab active:cursor-grabbing'
      }`}
    >
      ⋮⋮
    </button>
  );
}

/**
 * 1. 処理名: 行ドラッグ並び替えイベント生成ヘルパー
 * 2. 処理概要: onDragOver / onDragLeave / onDrop ハンドラとハイライトクラス判定をまとめて生成する
 * 3. 実装理由: ControlRow と ActorRow 間のドラッグ受け入れ処理のコード重複を排除するため
 *
 * @param targetId ドロップ先アイテムID
 * @param mimeType 受け入れる DataTransfer MIME タイプ
 * @param isRunning 実行中フラグ
 * @param setIsDragOver ドラッグオーバー状態更新関数
 * @param onReorder 並び替えコールバック
 * @returns li 要素へ展開するドラッグイベント群
 */
function buildReorderDropHandlers(
  targetId: string,
  mimeType: string,
  isRunning: boolean,
  setIsDragOver: (active: boolean) => void,
  onReorder: (draggedId: string, targetId: string) => void,
) {
  return {
    onDragOver: (e: DragEvent<HTMLLIElement>) => {
      if (isRunning || !e.dataTransfer.types.includes(mimeType)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      setIsDragOver(true);
    },
    onDragLeave: () => setIsDragOver(false),
    onDrop: (e: DragEvent<HTMLLIElement>) => {
      setIsDragOver(false);
      if (isRunning) return;
      const draggedId = e.dataTransfer.getData(mimeType);
      if (!draggedId) return;
      e.preventDefault();
      e.stopPropagation();
      onReorder(draggedId, targetId);
    },
  };
}

/**
 * 1. 処理名: コントロール行プロパティ型
 * 2. 処理概要: レイヤー内の個別コントロール行を描画するためのプロパティを定義する
 * 3. 実装理由: LayerPanel の認知的複雑度を10以下に抑えるため
 */
interface ControlRowProps {
  ctrl: ControlNode;
  selected: boolean;
  isRunning: boolean;
  layers: UILayer[];
}

/**
 * 1. 処理名: レイヤー内コントロール行コンポーネント
 * 2. 処理概要: ドラッグハンドル・選択・配置起点切替・所属レイヤー変更・前後順・表示/ロック/削除を提供する
 * 3. 実装理由: レイヤーカードから行単位の操作責務を分離し見通しを保つため
 *
 * @param props ControlRowProps
 * @returns JSX要素
 */
function ControlRow(props: ControlRowProps) {
  const { ctrl, selected, isRunning, layers } = props;
  const { t } = useTranslation();
  const [isDragOver, setIsDragOver] = useState(false);
  const selectItem = useEditorStore((s) => s.selectItem);
  const updateControl = useEditorStore((s) => s.updateControl);
  const deleteControls = useEditorStore((s) => s.deleteControls);
  const reorderControl = useEditorStore((s) => s.reorderControl);
  const moveControlOrder = useEditorStore((s) => s.moveControlOrder);
  const changeControlLayer = useEditorStore((s) => s.changeControlLayer);
  const changeControlLayerId = useEditorStore((s) => s.changeControlLayerId);

  return (
    <li
      {...buildReorderDropHandlers(ctrl.id, REORDER_CONTROL_MIME, isRunning, setIsDragOver, moveControlOrder)}
      className={`flex flex-col gap-1 rounded px-1.5 py-1 ${
        isDragOver
          ? 'border-t-2 border-sky-400 bg-sky-950/40'
          : selected
            ? 'bg-blue-600/30 text-white ring-1 ring-blue-500'
            : 'text-slate-300 hover:bg-slate-800'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <DragHandle
          itemId={ctrl.id}
          mimeType={REORDER_CONTROL_MIME}
          isRunning={isRunning}
          onSelect={(shift) => selectItem('control', ctrl.id, shift)}
        />
        <button
          type="button"
          onClick={(e) => !isRunning && selectItem('control', ctrl.id, e.shiftKey)}
          className="flex-1 truncate text-left"
        >
          {ctrl.name}
        </button>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              reorderControl(ctrl.id, 'up');
            }}
            className="px-1 text-[10px] text-slate-400 hover:text-white"
            title={t('layerPanel.bringForward')}
          >
            ↑
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              reorderControl(ctrl.id, 'down');
            }}
            className="px-1 text-[10px] text-slate-400 hover:text-white"
            title={t('layerPanel.sendBackward')}
          >
            ↓
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              updateControl(ctrl.id, { visible: ctrl.visible === false });
            }}
            className="px-1 text-[10px] text-slate-400 hover:text-white"
            title={t('layerPanel.toggleControlVisibility')}
          >
            {ctrl.visible === false ? t('layerPanel.hiddenShort') : t('layerPanel.visibleShort')}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              updateControl(ctrl.id, { locked: !ctrl.locked });
            }}
            className="px-1 text-[10px] text-slate-400 hover:text-white"
            title={t('layerPanel.toggleLock')}
          >
            {ctrl.locked ? t('layerPanel.lockedShort') : t('layerPanel.unlockedShort')}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteControls([ctrl.id]);
            }}
            className="px-1 text-[10px] text-slate-400 hover:text-red-400"
            title={t('common.delete')}
          >
            ×
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-0.5 pl-4">
        {ANCHOR_OPTIONS.map((anchor) => (
          <button
            key={anchor.value}
            type="button"
            disabled={isRunning || (ctrl.layer ?? 'left') === anchor.value}
            onClick={(e) => {
              e.stopPropagation();
              changeControlLayer(ctrl.id, anchor.value);
            }}
            className={`rounded px-1 text-[9px] ${(ctrl.layer ?? 'left') === anchor.value ? 'bg-sky-600/40 text-sky-200' : 'text-slate-500 hover:text-white'}`}
            title={t(anchor.labelKey)}
          >
            {anchor.shortLabel}
          </button>
        ))}
      </div>
      {layers.length > 1 && (
        <div className="flex items-center justify-end gap-1">
          <span className="text-[9px] text-slate-500">レイヤー:</span>
          <select
            disabled={isRunning}
            value={ctrl.layerId ?? layers[0]?.id ?? DEFAULT_LAYER_ID}
            onChange={(e) => changeControlLayerId(ctrl.id, e.target.value)}
            className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[10px] text-slate-300"
          >
            {layers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
      )}
    </li>
  );
}

/**
 * 1. 処理名: レイヤーカードプロパティ型
 * 2. 処理概要: 1つの UILayer と所属コントロール群を描画するためのプロパティを定義する
 * 3. 実装理由: LayerPanel の認知的複雑度を10以下に抑えるため
 */
interface LayerCardProps {
  layer: UILayer;
  allLayers: UILayer[];
  items: ControlNode[];
  stateMachine?: VPadStateMachine;
  isActive: boolean;
  isRunning: boolean;
  selectedControlIds: string[];
  hasControlSelection: boolean;
}

/**
 * 1. 処理名: レイヤー表示ステート切替ヘルパー
 * 2. 処理概要: レイヤーの visibleInStates 配列に指定ステートIDを追加または削除する
 * 3. 実装理由: LayerCard の認知的複雑度を10以下に抑えるため
 *
 * @param current 現在の visibleInStates
 * @param stateId 対象ステートID
 * @returns 更新後の visibleInStates（空配列なら undefined）
 */
function toggleLayerStateId(current: string[] | undefined, stateId: string): string[] | undefined {
  const list = current ?? [];
  const next = list.includes(stateId) ? list.filter((id) => id !== stateId) : [...list, stateId];
  return next.length > 0 ? next : undefined;
}

/**
 * 1. 処理名: レイヤーカードコンポーネント
 * 2. 処理概要: レイヤー名・エディタ表示切替・ステートマシン参照・所属コントロール一覧を表示・編集する
 * 3. 実装理由: レイヤー単位の表示条件定義とドラッグ移動をリスト上で直感的に操作できるようにするため
 *
 * @param props LayerCardProps
 * @returns JSX要素
 */
function LayerCard(props: LayerCardProps) {
  const { layer, allLayers, items, stateMachine, isActive, isRunning, selectedControlIds, hasControlSelection } = props;
  const { t } = useTranslation();
  const selectLayer = useEditorStore((s) => s.selectLayer);
  const updateLayer = useEditorStore((s) => s.updateLayer);
  const deleteLayer = useEditorStore((s) => s.deleteLayer);
  const moveControlToLayer = useEditorStore((s) => s.moveControlToLayer);
  const isEditorVisible = layer.editorVisible !== false;

  return (
    <section
      aria-label={layer.name}
      onDragOver={(e) => {
        if (isRunning || !e.dataTransfer.types.includes(REORDER_CONTROL_MIME)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      }}
      onDrop={(e) => {
        if (isRunning) return;
        const draggedId = e.dataTransfer.getData(REORDER_CONTROL_MIME);
        if (!draggedId) return;
        e.preventDefault();
        moveControlToLayer(draggedId, layer.id);
      }}
      className={`rounded border p-1.5 ${isActive ? 'border-sky-500/70 bg-slate-900/90' : 'border-slate-800 bg-slate-950/50'}`}
    >
      <div className="mb-1.5 flex items-center gap-1">
        <button
          type="button"
          disabled={isRunning}
          onClick={() => updateLayer(layer.id, { editorVisible: !isEditorVisible })}
          className={`rounded border px-1.5 py-0.5 text-[10px] ${
            isEditorVisible
              ? 'border-emerald-600/60 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-700 bg-slate-800 text-slate-500'
          }`}
          title={t('layerPanel.toggleLayerEditorVisibility')}
        >
          {isEditorVisible ? t('common.show') : t('common.hide')}
        </button>
        <input
          type="text"
          disabled={isRunning}
          value={layer.name}
          onFocus={() => selectLayer(layer.id)}
          onChange={(e) => updateLayer(layer.id, { name: e.target.value })}
          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-slate-700 focus:border-sky-500 focus:bg-slate-900 focus:outline-none"
          title={t('layerPanel.editLayerNameTitle')}
        />
        <span className="text-[9px] text-slate-500">({items.length})</span>
        {allLayers.length > 1 && (
          <button
            type="button"
            disabled={isRunning}
            onClick={() => deleteLayer(layer.id)}
            className="px-1 text-[10px] text-slate-500 hover:text-red-400"
            title={t('layerPanel.deleteLayer')}
          >
            ×
          </button>
        )}
      </div>

      {stateMachine && stateMachine.states.length > 0 && (
        <div className="mb-1.5 flex flex-wrap items-center gap-1 px-0.5">
          <span className="text-[9px] font-semibold text-slate-500">{t('layerPanel.visibleStatesLabel')}</span>
          {stateMachine.states.map((st) => {
            const checked = Boolean(layer.visibleInStates?.includes(st.id));
            return (
              <button
                key={st.id}
                type="button"
                disabled={isRunning}
                onClick={() =>
                  updateLayer(layer.id, { visibleInStates: toggleLayerStateId(layer.visibleInStates, st.id) })
                }
                className={`rounded border px-1.5 py-0.5 text-[9px] ${
                  checked
                    ? 'border-sky-500/70 bg-sky-500/20 text-sky-200'
                    : 'border-slate-800 bg-slate-900 text-slate-500 hover:text-slate-300'
                }`}
                title={t('layerPanel.visibleStatesTitle')}
              >
                {st.name}
              </button>
            );
          })}
        </div>
      )}

      <ul className="space-y-1">
        {items.map((ctrl) => (
          <ControlRow
            key={ctrl.id}
            ctrl={ctrl}
            selected={hasControlSelection && selectedControlIds.includes(ctrl.id)}
            isRunning={isRunning}
            layers={allLayers}
          />
        ))}
        {items.length === 0 && (
          <li className="px-1 py-0.5 text-[10px] text-slate-600">{t('layerPanel.noControlsInLayer')}</li>
        )}
      </ul>
    </section>
  );
}

/**
 * 1. 処理名: ダミーアクター行プロパティ型
 * 2. 処理概要: ダミーアクターレイヤー内の個別アクター行に必要なプロパティを定義する
 * 3. 実装理由: DummyActorLayerCard の認知的複雑度を10以下に抑えるため
 */
interface ActorRowProps {
  actor: ActorNode;
  selected: boolean;
  isRunning: boolean;
}

/**
 * 1. 処理名: ダミーアクター行コンポーネント
 * 2. 処理概要: ドラッグハンドル・選択・表示切替・削除を備えたアクター行を描画する
 * 3. 実装理由: 配置済みアクターを他レイヤーの部品と同様にドラッグ並び替え・ハンドル選択可能にするため
 *
 * @param props ActorRowProps
 * @returns JSX要素
 */
function ActorRow(props: ActorRowProps) {
  const { actor, selected, isRunning } = props;
  const { t } = useTranslation();
  const [isDragOver, setIsDragOver] = useState(false);
  const selectItem = useEditorStore((s) => s.selectItem);
  const updateActor = useEditorStore((s) => s.updateActor);
  const deleteActors = useEditorStore((s) => s.deleteActors);
  const moveActorOrder = useEditorStore((s) => s.moveActorOrder);

  return (
    <li
      {...buildReorderDropHandlers(actor.id, REORDER_ACTOR_MIME, isRunning, setIsDragOver, moveActorOrder)}
      className={`flex items-center justify-between gap-1 rounded px-1.5 py-1 ${
        isDragOver
          ? 'border-t-2 border-sky-400 bg-sky-950/40'
          : selected
            ? 'bg-blue-600/30 text-white ring-1 ring-blue-500'
            : 'text-slate-300 hover:bg-slate-800'
      }`}
    >
      <DragHandle
        itemId={actor.id}
        mimeType={REORDER_ACTOR_MIME}
        isRunning={isRunning}
        onSelect={(shift) => selectItem('actor', actor.id, shift)}
      />
      <button
        type="button"
        onClick={(e) => !isRunning && selectItem('actor', actor.id, e.shiftKey)}
        className="flex-1 truncate text-left"
      >
        {actor.name}
      </button>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            updateActor(actor.id, { visible: actor.visible === false });
          }}
          className="px-1 text-[10px] text-slate-400 hover:text-white"
          title={t('layerPanel.toggleActorVisibility')}
        >
          {actor.visible === false ? t('layerPanel.hiddenShort') : t('layerPanel.visibleShort')}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            deleteActors([actor.id]);
          }}
          className="px-1 text-[10px] text-slate-400 hover:text-red-400"
          title={t('common.delete')}
        >
          ×
        </button>
      </div>
    </li>
  );
}

/**
 * 1. 処理名: ダミーアクターレイヤーカードコンポーネント
 * 2. 処理概要: 配置済みアクター群を「ダミーアクター」レイヤーとしてレイヤー一覧に統合表示する
 * 3. 実装理由: アクターとコントローラUIを同一のレイヤー一覧内で統一的に管理できるようにするため
 *
 * @returns JSX要素
 */
function DummyActorLayerCard() {
  const { t } = useTranslation();
  const isRunning = useEditorStore((s) => s.isRunning);
  const actors = useEditorStore((s) => s.draftDocument.actors);
  const selection = useEditorStore((s) => s.selection);
  const toggleAllActorsVisible = useEditorStore((s) => s.toggleAllActorsVisible);

  const anyVisible = actors.length === 0 || actors.some((a) => a.visible !== false);

  return (
    <div className="rounded border border-slate-800 bg-slate-950/50 p-1.5">
      <div className="mb-1.5 flex items-center gap-1">
        <button
          type="button"
          disabled={isRunning || actors.length === 0}
          onClick={toggleAllActorsVisible}
          className={`rounded border px-1.5 py-0.5 text-[10px] disabled:opacity-50 ${
            anyVisible
              ? 'border-emerald-600/60 bg-emerald-500/15 text-emerald-300'
              : 'border-slate-700 bg-slate-800 text-slate-500'
          }`}
          title={t('layerPanel.toggleAllActorsVisibility')}
        >
          {anyVisible ? t('common.show') : t('common.hide')}
        </button>
        <span className="min-w-0 flex-1 px-1 py-0.5 text-[11px] font-semibold text-slate-200">
          {t('layerPanel.dummyActors')}
        </span>
        <span className="text-[9px] text-slate-500">({actors.length})</span>
      </div>
      <ul className="space-y-1">
        {actors.map((actor) => (
          <ActorRow
            key={actor.id}
            actor={actor}
            selected={selection.kind === 'actor' && selection.ids.includes(actor.id)}
            isRunning={isRunning}
          />
        ))}
        {actors.length === 0 && <li className="px-1 py-0.5 text-[10px] text-slate-600">{t('layerPanel.noActors')}</li>}
      </ul>
    </div>
  );
}

/**
 * 1. 処理名: ステートマシンパネルセクション
 * 2. 処理概要: エディタ側でコントローラ表示・アクター制御に関わるステートマシンを定義・プレビュー切替する
 * 3. 実装理由: ゲーム状態に依存するUI切替をエディタ上で宣言的に定義・検証できるようにするため
 *
 * @returns JSX要素
 */
function StateMachineSection() {
  const { t } = useTranslation();
  const isRunning = useEditorStore((s) => s.isRunning);
  const stateMachine = useEditorStore((s) => s.draftDocument.stateMachine);
  const activePreviewStateId = useEditorStore((s) => s.activePreviewStateId);
  const setPreviewStateId = useEditorStore((s) => s.setPreviewStateId);
  const updateStateMachine = useEditorStore((s) => s.updateStateMachine);
  const addStateMachineState = useEditorStore((s) => s.addStateMachineState);
  const removeStateMachineState = useEditorStore((s) => s.removeStateMachineState);

  if (!stateMachine) {
    return (
      <section className="rounded border border-slate-800 bg-slate-950/60 p-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {t('layerPanel.stateMachine')}
          </h2>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => updateStateMachine(createDefaultStateMachine())}
            className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300 hover:border-sky-500 disabled:opacity-50"
          >
            {t('layerPanel.createStateMachine')}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded border border-slate-800 bg-slate-950/60 p-2">
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {t('layerPanel.stateMachineCount', { count: stateMachine.states.length })}
        </h2>
        <button
          type="button"
          disabled={isRunning}
          onClick={() => addStateMachineState()}
          className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300 hover:border-sky-500 disabled:opacity-50"
        >
          {t('layerPanel.addState')}
        </button>
      </div>
      <div className="space-y-1">
        {stateMachine.states.map((st) => {
          const isPreview = (activePreviewStateId || stateMachine.initialStateId) === st.id;
          const isInit = stateMachine.initialStateId === st.id;
          return (
            <div key={st.id} className="flex items-center gap-1 rounded bg-slate-900/90 px-1.5 py-1">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setPreviewStateId(st.id)}
                className={`rounded px-1.5 py-0.5 text-[9px] ${
                  isPreview ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
                title={t('layerPanel.previewStateTitle')}
              >
                {isPreview ? t('layerPanel.previewing') : t('layerPanel.preview')}
              </button>
              <input
                type="text"
                disabled={isRunning}
                value={st.name}
                onChange={(e) => {
                  const nextStates = stateMachine.states.map((item) =>
                    item.id === st.id ? { ...item, name: e.target.value } : item,
                  );
                  updateStateMachine({ ...stateMachine, states: nextStates });
                }}
                className="min-w-0 flex-1 bg-transparent text-[10px] text-slate-200 focus:outline-none"
              />
              <button
                type="button"
                disabled={isRunning || isInit}
                onClick={() => updateStateMachine({ ...stateMachine, initialStateId: st.id })}
                className={`rounded px-1 text-[9px] ${
                  isInit ? 'text-emerald-400' : 'text-slate-500 hover:text-slate-300'
                }`}
                title={t('layerPanel.setInitialStateTitle')}
              >
                {isInit ? t('layerPanel.initialShort') : 'Init'}
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => removeStateMachineState(st.id)}
                className="px-1 text-[10px] text-slate-500 hover:text-red-400"
                title={t('layerPanel.deleteStateTitle')}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/**
 * 1. 処理名: 部品追加タブプロパティ型
 * 2. 処理概要: 部品追加タブに渡す実行中フラグを定義する
 * 3. 実装理由: JSDocパラメータ検証と型安全性を満たすため
 */
interface AddPartsTabProps {
  isRunning: boolean;
}

/**
 * 1. 処理名: 部品追加パレットタブビュー
 * 2. 処理概要: ダミーアクター・コントローラUI・Game HUD のD&D追加パレットを表示する
 * 3. 実装理由: 左パネルの「部品追加」タブ内容を分離し LayerPanel 本体の見通しを保つため
 *
 * @param props AddPartsTabProps
 * @returns JSX要素
 */
function AddPartsTab(props: AddPartsTabProps) {
  const { isRunning } = props;
  const { t } = useTranslation();
  return (
    <div className="space-y-4">
      <section>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {t('layerPanel.dummyActorsPalette')}
        </h2>
        <div className="grid grid-cols-2 gap-1.5">
          {ACTOR_PALETTE.map((item) => (
            <button
              type="button"
              key={item.type}
              draggable={!isRunning}
              onDragStart={(e) => handlePaletteDragStart(e, 'actor', item.type)}
              className="cursor-grab rounded border border-slate-700 bg-slate-800/80 px-2 py-1.5 text-left text-slate-200 hover:border-sky-500 active:cursor-grabbing"
            >
              + {t(item.labelKey)}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {t('layerPanel.controlsPalette')}
        </h2>
        <div className="grid grid-cols-1 gap-1.5">
          {CONTROL_PALETTE.map((item) => (
            <button
              type="button"
              key={item.type}
              draggable={!isRunning}
              onDragStart={(e) => handlePaletteDragStart(e, 'control', item.type)}
              className="cursor-grab rounded border border-slate-700 bg-slate-800/80 px-2 py-1.5 text-left text-slate-200 hover:border-blue-500 active:cursor-grabbing"
            >
              + {t(item.labelKey)}
            </button>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {t('layerPanel.hudPalette')}
        </h2>
        <div className="grid grid-cols-1 gap-1.5">
          {GAME_HUD_PALETTE.map((item) => (
            <button
              type="button"
              key={item.type}
              draggable={!isRunning}
              onDragStart={(e) => handlePaletteDragStart(e, 'control', item.type)}
              className="cursor-grab rounded border border-slate-700 bg-slate-800/80 px-2 py-1.5 text-left text-slate-200 hover:border-emerald-500 active:cursor-grabbing"
            >
              + {t(item.labelKey)}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/**
 * 1. 処理名: レイヤー一覧タブビュー
 * 2. 処理概要: UIレイヤー群と「ダミーアクター」レイヤーを統合表示・管理する
 * 3. 実装理由: 左パネルの「レイヤー」タブ内容を分離し LayerPanel 本体の複雑度を抑えるため
 *
 * @returns JSX要素
 */
function LayersTab() {
  const { t } = useTranslation();
  const isRunning = useEditorStore((s) => s.isRunning);
  const controls = useEditorStore((s) => s.draftDocument.controls);
  const rawLayers = useEditorStore((s) => s.draftDocument.layers);
  const stateMachine = useEditorStore((s) => s.draftDocument.stateMachine);
  const activeLayerId = useEditorStore((s) => s.activeLayerId);
  const selection = useEditorStore((s) => s.selection);
  const addLayer = useEditorStore((s) => s.addLayer);

  const layers = rawLayers && rawLayers.length > 0 ? rawLayers : createDefaultLayers();
  const fallbackLayerId = layers[0]?.id ?? DEFAULT_LAYER_ID;

  return (
    <section>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          {t('layerPanel.layersHeading', { count: layers.length + 1 })}
        </h2>
        <button
          type="button"
          disabled={isRunning}
          onClick={() => addLayer()}
          className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300 hover:border-sky-500 disabled:opacity-50"
        >
          {t('layerPanel.addLayer')}
        </button>
      </div>
      <div className="space-y-2.5">
        {layers.map((layer) => {
          const items = controls.filter((c) => (c.layerId ?? fallbackLayerId) === layer.id);
          return (
            <LayerCard
              key={layer.id}
              layer={layer}
              allLayers={layers}
              items={items}
              stateMachine={stateMachine}
              isActive={activeLayerId === layer.id}
              isRunning={isRunning}
              selectedControlIds={selection.kind === 'control' ? selection.ids : []}
              hasControlSelection={selection.kind === 'control'}
            />
          );
        })}
        <DummyActorLayerCard />
      </div>
    </section>
  );
}

/**
 * 1. 処理名: 左側レイヤー・アセットパネル
 * 2. 処理概要: 上部タブ（「部品追加」「ステート」「レイヤー」）を切り替え、パレット・ステートマシン・レイヤー階層を操作する
 * 3. 実装理由: 機能別にタブ分割して一覧性と作業効率を向上させるため
 *
 * @returns JSX要素
 */
export function LayerPanel() {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<LeftPanelTab>('add');
  const isRunning = useEditorStore((s) => s.isRunning);

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-slate-800 bg-slate-900/95 text-xs">
      <div role="tablist" className="grid shrink-0 grid-cols-3 border-b border-slate-800 bg-slate-950/60">
        {PANEL_TABS.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 py-2 text-[11px] font-semibold transition-colors ${
                selected
                  ? 'border-sky-500 bg-slate-900 text-sky-300'
                  : 'border-transparent text-slate-400 hover:bg-slate-900/50 hover:text-slate-200'
              }`}
            >
              {t(tab.labelKey)}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-3 pb-[50vh]">
        {activeTab === 'add' && <AddPartsTab isRunning={isRunning} />}
        {activeTab === 'state' && <StateMachineSection />}
        {activeTab === 'layers' && <LayersTab />}
      </div>
    </aside>
  );
}
