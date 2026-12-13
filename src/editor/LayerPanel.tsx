import type { DragEvent } from 'react';
import type { ActorType, ControlLayer, ControlNode, ControlType } from '../schema/types.ts';
import { useEditorStore } from './store/editorStore.ts';

const CONTROL_LAYERS: Array<{ id: ControlLayer; label: string; anchorHint: string }> = [
  { id: 'left', label: '左側レイヤー', anchorHint: '左下起点' },
  { id: 'center', label: '中央レイヤー', anchorHint: '中央下起点' },
  { id: 'right', label: '右側レイヤー', anchorHint: '右下起点' },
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
 * 1. 処理名: 左側レイヤー・アセットパネル
 * 2. 処理概要: 「ダミーアクター」「コントローラUI」のD&D追加パレットと配置済み階層ツリーを表示・操作する
 * 3. 実装理由: docs/specs/editor-ui.md のレイヤーパネル要件を満たすため
 *
 * @returns JSX要素
 */
export function LayerPanel() {
  const isRunning = useEditorStore((s) => s.isRunning);
  const actors = useEditorStore((s) => s.draftDocument.actors);
  const controls = useEditorStore((s) => s.draftDocument.controls);
  const selection = useEditorStore((s) => s.selection);
  const selectItem = useEditorStore((s) => s.selectItem);
  const updateActor = useEditorStore((s) => s.updateActor);
  const updateControl = useEditorStore((s) => s.updateControl);
  const deleteActors = useEditorStore((s) => s.deleteActors);
  const deleteControls = useEditorStore((s) => s.deleteControls);
  const reorderControl = useEditorStore((s) => s.reorderControl);
  const changeControlLayer = useEditorStore((s) => s.changeControlLayer);

  const isSelected = (kind: 'actor' | 'control', id: string) => selection.kind === kind && selection.ids.includes(id);

  return (
    <aside className="flex w-68 shrink-0 flex-col overflow-y-auto border-r border-slate-800 bg-slate-900/95 p-3 text-xs">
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
          {actors.map((actor) => (
            <div
              key={actor.id}
              className={`flex items-center justify-between rounded px-2 py-1 ${isSelected('actor', actor.id) ? 'bg-blue-600/30 text-white ring-1 ring-blue-500' : 'text-slate-300 hover:bg-slate-800'}`}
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
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          配置済みコントローラUI ({controls.length})
        </h2>
        <div className="space-y-2.5">
          {CONTROL_LAYERS.map((layerDef) => {
            const items = controls.filter((c) => (c.layer ?? 'left') === layerDef.id);
            return (
              <div key={layerDef.id} className="rounded border border-slate-800 bg-slate-950/50 p-1.5">
                <div className="mb-1 flex items-center justify-between px-1 text-[10px] font-semibold text-slate-400">
                  <span>{layerDef.label}</span>
                  <span className="text-[9px] text-slate-500">
                    {layerDef.anchorHint} ({items.length})
                  </span>
                </div>
                <div className="space-y-1">
                  {items.map((ctrl: ControlNode) => (
                    <div
                      key={ctrl.id}
                      className={`flex items-center justify-between rounded px-1.5 py-1 ${isSelected('control', ctrl.id) ? 'bg-blue-600/30 text-white ring-1 ring-blue-500' : 'text-slate-300 hover:bg-slate-800'}`}
                    >
                      <button
                        type="button"
                        onClick={(e) => !isRunning && selectItem('control', ctrl.id, e.shiftKey)}
                        className="flex-1 truncate text-left"
                      >
                        {ctrl.name}
                      </button>
                      <div className="flex items-center gap-0.5">
                        {(['left', 'center', 'right'] as const).map((targetLayer) => (
                          <button
                            key={targetLayer}
                            type="button"
                            disabled={isRunning || (ctrl.layer ?? 'left') === targetLayer}
                            onClick={(e) => {
                              e.stopPropagation();
                              changeControlLayer(ctrl.id, targetLayer);
                            }}
                            className={`rounded px-1 text-[9px] ${(ctrl.layer ?? 'left') === targetLayer ? 'bg-sky-600/40 text-sky-200' : 'text-slate-500 hover:text-white'}`}
                            title={`${targetLayer}レイヤーへ移動`}
                          >
                            {targetLayer[0].toUpperCase()}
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
                          title="表示切替"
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
                  ))}
                  {items.length === 0 && <div className="px-1 py-0.5 text-[10px] text-slate-600">部品なし</div>}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </aside>
  );
}
