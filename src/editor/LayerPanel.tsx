import type { DragEvent } from 'react';
import { createDefaultLayers, createDefaultStateMachine, DEFAULT_LAYER_ID } from '../schema/presets.ts';
import type { ActorType, ControlLayer, ControlNode, ControlType, UILayer, VPadStateMachine } from '../schema/types.ts';
import { useEditorStore } from './store/editorStore.ts';

const ANCHOR_OPTIONS: Array<{ value: ControlLayer; shortLabel: string; label: string }> = [
  { value: 'top-left', shortLabel: '↖', label: '左上 (top-left)' },
  { value: 'top-center', shortLabel: '↑', label: '中央上 (top-center)' },
  { value: 'top-right', shortLabel: '↗', label: '右上 (top-right)' },
  { value: 'left', shortLabel: '↙', label: '左下 (left)' },
  { value: 'center', shortLabel: '↓', label: '中央下 (center)' },
  { value: 'right', shortLabel: '↘', label: '右下 (right)' },
];

const ACTOR_PALETTE: Array<{ type: ActorType; label: string }> = [
  { type: 'actor_player', label: 'プレイヤー' },
  { type: 'actor_enemy', label: '敵Mob' },
  { type: 'actor_chest', label: '宝箱' },
  { type: 'actor_resource', label: '採取資源' },
  { type: 'actor_vehicle', label: '駐車車両' },
  { type: 'actor_building', label: '建築物' },
];

const CONTROL_PALETTE: Array<{ type: ControlType; label: string }> = [
  { type: 'ui_move_stick', label: '移動スティック' },
  { type: 'ui_aim_stick', label: 'エイムスティック' },
  { type: 'ui_button', label: 'アクションボタン' },
  { type: 'ui_slider', label: 'アナログスライダー' },
  { type: 'ui_gesture_zone', label: '全面ジェスチャー' },
  { type: 'ui_cancel_zone', label: 'キャンセル領域' },
  { type: 'ui_menu_button', label: 'オプションメニュー' },
  { type: 'ui_inventory_slots', label: 'インベントリスロット' },
  { type: 'ui_hud', label: 'HUD' },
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
 * 2. 処理概要: コントロール選択・配置起点切替・所属レイヤー変更・前後順・表示/ロック/削除を提供する
 * 3. 実装理由: レイヤーカードから行単位の操作責務を分離し見通しを保つため
 *
 * @param props ControlRowProps
 * @returns JSX要素
 */
function ControlRow(props: ControlRowProps) {
  const { ctrl, selected, isRunning, layers } = props;
  const selectItem = useEditorStore((s) => s.selectItem);
  const updateControl = useEditorStore((s) => s.updateControl);
  const deleteControls = useEditorStore((s) => s.deleteControls);
  const reorderControl = useEditorStore((s) => s.reorderControl);
  const changeControlLayer = useEditorStore((s) => s.changeControlLayer);
  const changeControlLayerId = useEditorStore((s) => s.changeControlLayerId);

  return (
    <div
      className={`flex flex-col gap-1 rounded px-1.5 py-1 ${selected ? 'bg-blue-600/30 text-white ring-1 ring-blue-500' : 'text-slate-300 hover:bg-slate-800'}`}
    >
      <div className="flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={(e) => !isRunning && selectItem('control', ctrl.id, e.shiftKey)}
          className="flex-1 truncate text-left"
        >
          {ctrl.name}
        </button>
        <div className="flex items-center gap-0.5">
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
              title={`配置起点: ${anchor.label}`}
            >
              {anchor.shortLabel}
            </button>
          ))}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              reorderControl(ctrl.id, 'up');
            }}
            className="px-1 text-[10px] text-slate-400 hover:text-white"
            title="前面へ"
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
            title="背面へ"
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
            title="部品表示切替"
          >
            {ctrl.visible === false ? '非' : '目'}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              updateControl(ctrl.id, { locked: !ctrl.locked });
            }}
            className="px-1 text-[10px] text-slate-400 hover:text-white"
            title="ロック切替"
          >
            {ctrl.locked ? '鍵' : '開'}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              deleteControls([ctrl.id]);
            }}
            className="px-1 text-[10px] text-slate-400 hover:text-red-400"
            title="削除"
          >
            ×
          </button>
        </div>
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
    </div>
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
 * 2. 処理概要: レイヤー名・エディタ表示切替・ステートマシン参照・Visible When・所属コントロール一覧を表示・編集する
 * 3. 実装理由: レイヤー単位の表示条件定義とステートマシン参照をリスト上で直感的に操作できるようにするため
 *
 * @param props LayerCardProps
 * @returns JSX要素
 */
function LayerCard(props: LayerCardProps) {
  const { layer, allLayers, items, stateMachine, isActive, isRunning, selectedControlIds, hasControlSelection } = props;
  const selectLayer = useEditorStore((s) => s.selectLayer);
  const updateLayer = useEditorStore((s) => s.updateLayer);
  const deleteLayer = useEditorStore((s) => s.deleteLayer);
  const isEditorVisible = layer.editorVisible !== false;

  return (
    <div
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
          title="エディタ上での表示有無を切替"
        >
          {isEditorVisible ? '表示' : '非表示'}
        </button>
        <input
          type="text"
          disabled={isRunning}
          value={layer.name}
          onFocus={() => selectLayer(layer.id)}
          onChange={(e) => updateLayer(layer.id, { name: e.target.value })}
          className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-[11px] font-semibold text-slate-200 hover:border-slate-700 focus:border-sky-500 focus:bg-slate-900 focus:outline-none"
          title="クリックしてアクティブ化 / レイヤー名編集"
        />
        <span className="text-[9px] text-slate-500">({items.length})</span>
        {allLayers.length > 1 && (
          <button
            type="button"
            disabled={isRunning}
            onClick={() => deleteLayer(layer.id)}
            className="px-1 text-[10px] text-slate-500 hover:text-red-400"
            title="レイヤー削除"
          >
            ×
          </button>
        )}
      </div>

      {stateMachine && stateMachine.states.length > 0 && (
        <div className="mb-1.5 flex flex-wrap items-center gap-1 px-0.5">
          <span className="text-[9px] font-semibold text-slate-500">表示ステート:</span>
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
                title="クリックで表示ステートに含める/外す（全て未選択時は全ステート表示）"
              >
                {st.name}
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-1">
        {items.map((ctrl) => (
          <ControlRow
            key={ctrl.id}
            ctrl={ctrl}
            selected={hasControlSelection && selectedControlIds.includes(ctrl.id)}
            isRunning={isRunning}
            layers={allLayers}
          />
        ))}
        {items.length === 0 && <div className="px-1 py-0.5 text-[10px] text-slate-600">部品なし</div>}
      </div>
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
  const isRunning = useEditorStore((s) => s.isRunning);
  const stateMachine = useEditorStore((s) => s.draftDocument.stateMachine);
  const activePreviewStateId = useEditorStore((s) => s.activePreviewStateId);
  const setPreviewStateId = useEditorStore((s) => s.setPreviewStateId);
  const updateStateMachine = useEditorStore((s) => s.updateStateMachine);
  const addStateMachineState = useEditorStore((s) => s.addStateMachineState);
  const removeStateMachineState = useEditorStore((s) => s.removeStateMachineState);

  if (!stateMachine) {
    return (
      <section className="mb-4 rounded border border-slate-800 bg-slate-950/60 p-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">ステートマシン</h2>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => updateStateMachine(createDefaultStateMachine())}
            className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300 hover:border-sky-500 disabled:opacity-50"
          >
            + 定義を作成
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="mb-4 rounded border border-slate-800 bg-slate-950/60 p-2">
      <div className="mb-1.5 flex items-center justify-between">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          ステートマシン ({stateMachine.states.length})
        </h2>
        <button
          type="button"
          disabled={isRunning}
          onClick={() => addStateMachineState()}
          className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300 hover:border-sky-500 disabled:opacity-50"
        >
          + 状態追加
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
                title="エディタ上でこの状態をプレビュー表示"
              >
                {isPreview ? '表示中' : '表示'}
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
                title="初期ステートに設定"
              >
                {isInit ? '初期' : 'Init'}
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => removeStateMachineState(st.id)}
                className="px-1 text-[10px] text-slate-500 hover:text-red-400"
                title="ステート削除"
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
 * 1. 処理名: 左側レイヤー・アセットパネル
 * 2. 処理概要: 「ダミーアクター」「コントローラUI」のD&D追加パレットとレイヤー一覧・配置済み階層を表示・操作する
 * 3. 実装理由: docs/specs/editor-ui.md のレイヤーパネル要件とレイヤー単位の表示条件・エディタ表示切替を満たすため
 *
 * @returns JSX要素
 */
export function LayerPanel() {
  const isRunning = useEditorStore((s) => s.isRunning);
  const actors = useEditorStore((s) => s.draftDocument.actors);
  const controls = useEditorStore((s) => s.draftDocument.controls);
  const rawLayers = useEditorStore((s) => s.draftDocument.layers);
  const stateMachine = useEditorStore((s) => s.draftDocument.stateMachine);
  const activeLayerId = useEditorStore((s) => s.activeLayerId);
  const selection = useEditorStore((s) => s.selection);
  const selectItem = useEditorStore((s) => s.selectItem);
  const updateActor = useEditorStore((s) => s.updateActor);
  const deleteActors = useEditorStore((s) => s.deleteActors);
  const addLayer = useEditorStore((s) => s.addLayer);

  const layers = rawLayers && rawLayers.length > 0 ? rawLayers : createDefaultLayers();
  const fallbackLayerId = layers[0]?.id ?? DEFAULT_LAYER_ID;

  return (
    <aside className="flex w-72 shrink-0 flex-col overflow-y-auto border-r border-slate-800 bg-slate-900/95 p-3 text-xs">
      <section className="mb-4">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          ダミーアクター（D&amp;D追加）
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
              + {item.label}
            </button>
          ))}
        </div>
      </section>

      <section className="mb-4">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          コントローラUI（D&amp;D追加）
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
              + {item.label}
            </button>
          ))}
        </div>
      </section>

      <section className="mb-4">
        <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          配置済みアクター ({actors.length})
        </h2>
        <div className="space-y-1">
          {actors.map((actor) => {
            const selected = selection.kind === 'actor' && selection.ids.includes(actor.id);
            return (
              <div
                key={actor.id}
                className={`flex items-center justify-between rounded px-2 py-1 ${selected ? 'bg-blue-600/30 text-white ring-1 ring-blue-500' : 'text-slate-300 hover:bg-slate-800'}`}
              >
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
                    title="表示切替"
                  >
                    {actor.visible === false ? '非' : '目'}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteActors([actor.id]);
                    }}
                    className="px-1 text-[10px] text-slate-400 hover:text-red-400"
                    title="削除"
                  >
                    ×
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <StateMachineSection />

      <section>
        <div className="mb-1.5 flex items-center justify-between">
          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            レイヤー一覧 ({layers.length})
          </h2>
          <button
            type="button"
            disabled={isRunning}
            onClick={() => addLayer()}
            className="rounded border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300 hover:border-sky-500 disabled:opacity-50"
          >
            + レイヤー追加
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
        </div>
      </section>
    </aside>
  );
}
