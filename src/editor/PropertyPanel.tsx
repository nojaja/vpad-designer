import { computeInventoryBarWidth } from '../schema/layout.ts';
import { createDefaultLayers, DEFAULT_LAYER_ID, DEVICE_PRESETS } from '../schema/presets.ts';
import type {
  ActionBinding,
  ActionTrigger,
  ActionType,
  ActorNode,
  ActorType,
  ControlLayer,
  ControlNode,
  ControlType,
  InventorySlotLayoutMode,
  UILayer,
} from '../schema/types.ts';
import {
  BoundCheckbox,
  BoundColorInput,
  BoundNumberInput,
  type BoundOption,
  BoundSelect,
  BoundTextInput,
  createPropertyBinder,
  Field,
  INPUT_CLS,
  type PropertyBinder,
} from './BoundFields.tsx';
import { CommitInput } from './CommitInput.tsx';
import { computeSafeAreaFitTransform, resolveOrientedCanvasSize } from './canvasGeometry.ts';
import { parseNumberCommit } from './commitValue.ts';
import { getOverrideEditableStates, resolveOverrideTargetStateId } from './stateOverrideEditing.ts';
import { useEditorStore } from './store/editorStore.ts';

const ACTOR_TYPE_LABELS: Record<ActorType, string> = {
  actor_player: 'プレイヤー',
  actor_enemy: '敵Mob',
  actor_chest: '宝箱',
  actor_resource: '採取資源',
  actor_vehicle: '駐車車両',
  actor_building: 'ダミー建築物',
};

const CONTROL_TYPE_LABELS: Record<ControlType, string> = {
  ui_move_stick: '移動スティック',
  ui_aim_stick: 'エイム／スキルスティック',
  ui_button: 'アクションボタン',
  ui_slider: 'アナログスライダー',
  ui_shift_slider: '上スライド切替スライダー',
  ui_gesture_zone: '全面ジェスチャー領域',
  ui_cancel_zone: 'キャンセル領域',
  ui_menu_button: 'オプションメニューボタン',
  ui_inventory_slots: 'インベントリスロット',
  ui_hud: 'HUD',
};

const ACTION_TYPE_LABELS: Record<ActionType, string> = {
  move: '移動',
  move_or_steer: '移動 / 車両操舵',
  steer_button: '車両ステアボタン',
  gas_button: 'アクセルボタン',
  reverse_button: 'バックボタン',
  analog_throttle: 'アナログスロットル',
  brake: 'ブレーキ / 後退',
  handbrake: 'ハンドブレーキ',
  dash_roll: '回避 / ダッシュ',
  jump: 'ジャンプ',
  toggle_vehicle: '車両乗降切替',
  fire_auto: 'オート照準射撃',
  fire_manual: '手動方向射撃',
  fire_spread: '拡散弾射撃',
  fire_aoe: '範囲指定攻撃 (AoE)',
  melee_combo: '近接コンボ',
  charge_shot: 'チャージショット',
  ult_burst: '必殺技 (全方位)',
  rotate_vision: '視界コーン回転',
  reload: 'リロード',
  heal: 'HP回復',
  toggle_stealth: 'ステルス切替',
  scan_vision: '視界拡大スキャン',
  turbo_dual: 'ターボ (移動加速 / 停止連射)',
  cycle_weapon: '武器切替',
  select_inventory_slot: 'スロット選択',
  horn: 'クラクション',
  swap_character: 'キャラ交代',
  interact_or_attack: '調べる / 攻撃',
  interact_nearest: '最寄り対象を調べる',
  gather_or_attack: '採取 / 攻撃',
  toggle_auto: 'AUTOモード切替',
  toggle_build_mode: '建築モード切替',
  select_building: '建築物選択',
  place_building: '建築物設置',
  toggle_pause: '一時停止切替',
  open_options_menu: 'オプションメニュー展開',
  toggle_state: '状態フラグ反転',
  set_state: '状態フラグ設定',
  cycle_state: '状態フラグ循環切替',
  transition_state: 'ステートマシン状態遷移',
};

const ACTION_TYPES: ActionType[] = Object.keys(ACTION_TYPE_LABELS) as ActionType[];

const ACTION_TRIGGERS: Array<{ key: ActionTrigger; label: string }> = [
  { key: 'onPress', label: 'onPress (押下)' },
  { key: 'onHold', label: 'onHold (長押し継続)' },
  { key: 'onRelease', label: 'onRelease (離上)' },
  { key: 'onTap', label: 'onTap (タップ)' },
];

const SHIFT_SLIDER_TRIGGERS: Array<{ key: ActionTrigger; label: string }> = [
  { key: 'onHold', label: 'onHold (A: タッチ中継続)' },
  { key: 'onSlideHold', label: 'onSlideHold (B: 上スライド中継続)' },
  { key: 'onPress', label: 'onPress (押下)' },
  { key: 'onRelease', label: 'onRelease (離上)' },
];

/**
 * 1. 処理名: 部品種別別アクショントリガー一覧取得
 * 2. 処理概要: 上スライド切替スライダーは A/B 2段の継続トリガーを、その他の部品は標準トリガーを返す
 * 3. 実装理由: onSlideHold を持つ部品でのみ B 側アクションをプロパティパネルから結線できるようにするため
 *
 * @param type コントロール種別
 * @returns 表示するトリガー定義一覧
 */
function getActionTriggers(type: ControlType): Array<{ key: ActionTrigger; label: string }> {
  return type === 'ui_shift_slider' ? SHIFT_SLIDER_TRIGGERS : ACTION_TRIGGERS;
}

const INHERIT_ACTION = '__inherit__';

/**
 * 1. 処理名: キャンバス設定インスペクタ
 * 2. 処理概要: キャンバスの向き・論理解像度・プリセット・初期状態フラグを編集する
 * 3. 実装理由: PropertyPanel の責務分割と認知的複雑度抑制のため
 *
 * @returns JSX要素
 */
function CanvasInspector() {
  const canvas = useEditorStore((s) => s.draftDocument.canvas);
  const initialState = useEditorStore((s) => s.draftDocument.initialState);
  const updateCanvas = useEditorStore((s) => s.updateCanvas);
  const updateInitialState = useEditorStore((s) => s.updateInitialState);
  const allowSwitch = canvas.allowOrientationSwitch !== false;

  const toggleOrientation = () => {
    const nextOrientation = canvas.orientation === 'portrait' ? 'landscape' : 'portrait';
    updateCanvas({ orientation: nextOrientation, width: canvas.height, height: canvas.width });
  };

  const selectFixedOrientation = (target: 'portrait' | 'landscape') => {
    const resolved = resolveOrientedCanvasSize(canvas.width, canvas.height, target, false, target);
    updateCanvas(resolved);
  };

  const handleToggleAllowSwitch = (checked: boolean) => {
    if (checked) {
      updateCanvas({ allowOrientationSwitch: true });
      return;
    }
    const resolved = resolveOrientedCanvasSize(
      canvas.width,
      canvas.height,
      canvas.orientation,
      false,
      canvas.orientation,
    );
    updateCanvas({ allowOrientationSwitch: false, ...resolved });
  };

  const applyCanvasDimensions = (nextW: number, nextH: number) => {
    const resolved = resolveOrientedCanvasSize(nextW, nextH, canvas.orientation, allowSwitch, canvas.orientation);
    updateCanvas(resolved);
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-2 text-xs font-semibold text-slate-200">Canvas / Device Frame</h3>

        <label className="mb-2 flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" checked={allowSwitch} onChange={(e) => handleToggleAllowSwitch(e.target.checked)} />
          <span>クライアント側での縦横切り替えを許可</span>
        </label>

        {allowSwitch ? (
          <button
            type="button"
            onClick={toggleOrientation}
            className="mb-2 w-full rounded border border-slate-700 bg-slate-800 py-1.5 text-xs font-medium text-sky-300 hover:bg-slate-700"
          >
            向き切替: {canvas.orientation === 'portrait' ? '縦持ち (Portrait)' : '横持ち (Landscape)'}
          </button>
        ) : (
          <div className="mb-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => selectFixedOrientation('portrait')}
              className={`rounded border py-1.5 text-xs font-medium transition-colors ${
                canvas.orientation === 'portrait'
                  ? 'border-sky-500 bg-sky-600/30 text-sky-200'
                  : 'border-slate-700 bg-slate-800 text-slate-400 hover:bg-slate-700'
              }`}
            >
              縦のみ
            </button>
            <button
              type="button"
              onClick={() => selectFixedOrientation('landscape')}
              className={`rounded border py-1.5 text-xs font-medium transition-colors ${
                canvas.orientation === 'landscape'
                  ? 'border-sky-500 bg-sky-600/30 text-sky-200'
                  : 'border-slate-700 bg-slate-800 text-slate-400 hover:bg-slate-700'
              }`}
            >
              横のみ
            </button>
          </div>
        )}

        <Field label="端末プリセット">
          <select
            className={INPUT_CLS}
            value=""
            onChange={(e) => {
              const preset = DEVICE_PRESETS.find((p) => p.id === e.target.value);
              if (preset) {
                const resolved = resolveOrientedCanvasSize(
                  preset.width,
                  preset.height,
                  preset.orientation,
                  allowSwitch,
                  canvas.orientation,
                );
                updateCanvas(resolved);
              }
            }}
          >
            <option value="" disabled>
              プリセットから選択...
            </option>
            {DEVICE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>

        <Field label="ノッチ領域の扱い">
          <select
            className={INPUT_CLS}
            value={canvas.notchPolicy ?? 'include'}
            onChange={(e) => updateCanvas({ notchPolicy: e.target.value as 'exclude' | 'include' })}
          >
            <option value="include">ノッチを含めた範囲で構成（従来基準・警告なし）</option>
            <option value="exclude">ノッチを除いた範囲で構成（ノッチ除外起点）</option>
          </select>
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Width (px)">
          <CommitInput
            type="number"
            className={INPUT_CLS}
            value={canvas.width}
            onCommit={(raw) => applyCanvasDimensions(Math.max(200, Number(raw) || 390), canvas.height)}
          />
        </Field>
        <Field label="Height (px)">
          <CommitInput
            type="number"
            className={INPUT_CLS}
            value={canvas.height}
            onCommit={(raw) => applyCanvasDimensions(canvas.width, Math.max(200, Number(raw) || 440))}
          />
        </Field>
      </div>

      <Field label="Initial State (JSON)">
        <textarea
          rows={5}
          className={`${INPUT_CLS} font-mono text-[11px]`}
          defaultValue={JSON.stringify(initialState, null, 2)}
          onBlur={(e) => {
            try {
              const parsed = JSON.parse(e.target.value) as Record<string, boolean | number | string>;
              updateInitialState(parsed);
            } catch {
              // ignore invalid JSON until valid
            }
          }}
        />
      </Field>
    </div>
  );
}

/**
 * 1. 処理名: アクターインスペクタプロパティ型
 * 2. 処理概要: 選択中の ActorNode を保持する
 * 3. 実装理由: JSDocパラメータ検証を型名で完結させるため
 */
interface ActorInspectorProps {
  actor: ActorNode;
}

/**
 * 1. 処理名: ステート別アクター設定コンポーネント
 * 2. 処理概要: ステートマシンの各ステートに対するアクターの表示有無と操作対象化を編集する
 * 3. 実装理由: ステートごとにダミーアクターの出現・操作対象（車両乗車等）を切り替えられるようにするため
 *
 * @param props 選択中アクターを含むプロパティ
 * @returns JSX要素（ステートマシン未定義時は null）
 */
function ActorStateSettings(props: ActorInspectorProps) {
  const { actor } = props;
  const stateMachine = useEditorStore((s) => s.draftDocument.stateMachine);
  const updateActor = useEditorStore((s) => s.updateActor);
  if (!stateMachine || stateMachine.states.length === 0) return null;

  const toggleId = (list: string[] | undefined, stateId: string): string[] | undefined => {
    const cur = list ?? [];
    const next = cur.includes(stateId) ? cur.filter((id) => id !== stateId) : [...cur, stateId];
    return next.length > 0 ? next : undefined;
  };

  return (
    <div className="space-y-1.5 border-t border-slate-800 pt-2">
      <div className="text-[10px] font-semibold uppercase text-slate-400">ステート別設定 (表示 / 操作対象)</div>
      {stateMachine.states.map((st) => {
        const visible = !actor.visibleInStates?.length || actor.visibleInStates.includes(st.id);
        const controllable = Boolean(actor.controllableInStates?.includes(st.id));
        return (
          <div key={st.id} className="flex items-center justify-between rounded bg-slate-900/70 px-2 py-1 text-[11px]">
            <span className="truncate text-slate-200">{st.name}</span>
            <div className="flex items-center gap-2 text-[10px]">
              <label className="flex items-center gap-1 text-slate-300">
                <input
                  type="checkbox"
                  checked={visible}
                  onChange={() => {
                    const base = actor.visibleInStates ?? stateMachine.states.map((s) => s.id);
                    updateActor(actor.id, { visibleInStates: toggleId(base, st.id) });
                  }}
                />
                表示
              </label>
              <label className="flex items-center gap-1 text-sky-300">
                <input
                  type="checkbox"
                  checked={controllable}
                  onChange={() =>
                    updateActor(actor.id, { controllableInStates: toggleId(actor.controllableInStates, st.id) })
                  }
                />
                操作対象
              </label>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * 1. 処理名: ダミーアクターインスペクタ
 * 2. 処理概要: 選択中の ActorNode の座標・角度・速度・HP・オート攻撃モード等を編集する
 * 3. 実装理由: フィールド上のターゲットやプレイヤーの検証条件を直接変更できるようにするため
 *
 * @param props 選択中アクターを含むプロパティ
 * @returns JSX要素
 */
function ActorInspector(props: ActorInspectorProps) {
  const commitActorNumber = (raw: string, apply: (n: number) => void) => {
    const result = parseNumberCommit(raw, { overrideMode: false });
    if (result.kind === 'set') apply(result.value);
  };
  const { actor } = props;
  const updateActor = useEditorStore((s) => s.updateActor);

  return (
    <div className="space-y-3">
      <div className="rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-semibold text-sky-300">
        種類: {ACTOR_TYPE_LABELS[actor.type]} ({actor.type})
      </div>
      <h3 className="text-xs font-semibold text-slate-200">Actor: {actor.name}</h3>
      <Field label="名前">
        <CommitInput
          className={INPUT_CLS}
          value={actor.name}
          onCommit={(raw) => updateActor(actor.id, { name: raw })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="X">
          <CommitInput
            type="number"
            className={INPUT_CLS}
            value={actor.x}
            onCommit={(raw) => commitActorNumber(raw, (n) => updateActor(actor.id, { x: n }))}
          />
        </Field>
        <Field label="Y">
          <CommitInput
            type="number"
            className={INPUT_CLS}
            value={actor.y}
            onCommit={(raw) => commitActorNumber(raw, (n) => updateActor(actor.id, { y: n }))}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Speed">
          <CommitInput
            type="number"
            className={INPUT_CLS}
            value={actor.props.speed ?? 180}
            onCommit={(raw) =>
              commitActorNumber(raw, (n) => updateActor(actor.id, { props: { ...actor.props, speed: n } }))
            }
          />
        </Field>
        <Field label="Max HP">
          <CommitInput
            type="number"
            className={INPUT_CLS}
            value={actor.props.maxHp ?? 100}
            onCommit={(raw) =>
              commitActorNumber(raw, (n) => updateActor(actor.id, { props: { ...actor.props, maxHp: n } }))
            }
          />
        </Field>
      </div>
      {actor.type === 'actor_player' && (
        <Field label="Auto Attack Mode">
          <select
            className={INPUT_CLS}
            value={actor.props.autoAttackMode ?? 'none'}
            onChange={(e) =>
              updateActor(actor.id, {
                props: { ...actor.props, autoAttackMode: e.target.value as ActorNode['props']['autoAttackMode'] },
              })
            }
          >
            <option value="none">none</option>
            <option value="on_stop">on_stop (停止オート)</option>
            <option value="in_vision_cone">in_vision_cone (視界コーン)</option>
          </select>
        </Field>
      )}
      <ActorStateSettings actor={actor} />
    </div>
  );
}

const ANCHOR_GRID_ITEMS: ReadonlyArray<{ value: ControlLayer; icon: string; label: string }> = [
  { value: 'top-left', icon: '↖', label: '左上起点' },
  { value: 'top-center', icon: '↑', label: '中央上起点' },
  { value: 'top-right', icon: '↗', label: '右上起点' },
  { value: 'middle-left', icon: '←', label: '左中央起点' },
  { value: 'middle-center', icon: '•', label: '中心起点' },
  { value: 'middle-right', icon: '→', label: '右中央起点' },
  { value: 'left', icon: '↙', label: '左下起点' },
  { value: 'center', icon: '↓', label: '中央下起点' },
  { value: 'right', icon: '↘', label: '右下起点' },
];

/**
 * 1. 処理名: 配置起点アンカー3×3選択パネルプロパティ型
 * 2. 処理概要: 現在の配置起点と変更コールバックを受け取る
 * 3. 実装理由: ControlInspector の複雑度を抑えつつ 3×3 パネルを独立させるため
 */
interface AnchorGridPickerProps {
  value: ControlLayer;
  onChange: (nextLayer: ControlLayer) => void;
}

/**
 * 1. 処理名: 配置起点アンカー3×3選択パネル
 * 2. 処理概要: 上中下×左中央右の9起点を 3×3 グリッドのボタンパネルとして表示・切替する
 * 3. 実装理由: 配置起点の画面上での位置関係を直感的に選択できるようにするため
 *
 * @param props AnchorGridPickerProps
 * @returns JSX要素
 */
function AnchorGridPicker(props: AnchorGridPickerProps) {
  const { value, onChange } = props;
  return (
    <div className="grid grid-cols-3 gap-1">
      {ANCHOR_GRID_ITEMS.map((item) => {
        const active = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={active}
            title={`${item.label} (${item.value})`}
            onClick={() => onChange(item.value)}
            className={`flex items-center justify-center gap-1 rounded border px-1.5 py-1 text-[10px] transition-colors ${
              active
                ? 'border-sky-400 bg-sky-600/35 font-semibold text-sky-100'
                : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:border-slate-500 hover:text-white'
            }`}
          >
            <span>{item.icon}</span>
            <span className="truncate">{item.label.replace('起点', '')}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * 1. 処理名: インベントリスロット詳細設定プロパティ型
 * 2. 処理概要: インベントリスロットの設定UIに必要なコントロールと更新関数を受け取る
 * 3. 実装理由: ControlInspector の認知的複雑度を10以下に保つため
 */
interface InventoryBehaviorEditorProps {
  control: ControlNode;
  onPatchBehavior: (patch: Partial<NonNullable<ControlNode['behavior']>>) => void;
  onUpdateControl: (id: string, patch: Partial<ControlNode>) => void;
}

/**
 * 1. 処理名: インベントリスロット詳細設定コンポーネント
 * 2. 処理概要: スロット数・配置形状（水平/斜め/扇形）・角度/半径パラメータを編集する
 * 3. 実装理由: インベントリの水平・斜め・扇形配置をプロパティパネルから直感的に変更するため
 *
 * @param props InventoryBehaviorEditorProps
 * @returns JSX要素
 */
function InventoryBehaviorEditor(props: InventoryBehaviorEditorProps) {
  const { control, onPatchBehavior, onUpdateControl } = props;
  const beh = control.behavior ?? {};
  const slotLayout: InventorySlotLayoutMode = beh.slotLayout ?? 'horizontal';

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Field label="表示スロット数">
          <CommitInput
            type="number"
            min={1}
            max={12}
            className={INPUT_CLS}
            value={beh.visibleSlots ?? 4}
            onCommit={(raw) => {
              const maxSlots = Math.max(1, Math.round(beh.maxSlots ?? 6));
              const nextVisible = Math.max(1, Math.min(maxSlots, Math.round(Number(raw) || 1)));
              const nextW = computeInventoryBarWidth(nextVisible, control.transform.h ?? 52);
              onUpdateControl(control.id, {
                behavior: { ...beh, visibleSlots: nextVisible },
                transform: { ...control.transform, w: nextW },
              });
            }}
          />
        </Field>
        <Field label="最大スロット数">
          <CommitInput
            type="number"
            min={1}
            max={12}
            className={INPUT_CLS}
            value={beh.maxSlots ?? 6}
            onCommit={(raw) => {
              const nextMax = Math.max(1, Math.min(12, Math.round(Number(raw) || 1)));
              const nextVisible = Math.max(1, Math.min(nextMax, Math.round(beh.visibleSlots ?? 4)));
              const nextW = computeInventoryBarWidth(nextVisible, control.transform.h ?? 52);
              onUpdateControl(control.id, {
                behavior: { ...beh, maxSlots: nextMax, visibleSlots: nextVisible },
                transform: { ...control.transform, w: nextW },
              });
            }}
          />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field label="全体幅 (W px)">
          <CommitInput
            type="number"
            min={32}
            max={760}
            className={INPUT_CLS}
            value={control.transform.w ?? computeInventoryBarWidth(beh.visibleSlots ?? 4, control.transform.h ?? 52)}
            onCommit={(raw) => {
              const nextW = Math.max(32, Math.round(Number(raw) || 32));
              onUpdateControl(control.id, {
                transform: { ...control.transform, w: nextW },
              });
            }}
          />
        </Field>
        <Field label="全体高さ / スロット基準 (H px)">
          <CommitInput
            type="number"
            min={32}
            max={140}
            className={INPUT_CLS}
            value={control.transform.h ?? 52}
            onCommit={(raw) => {
              const nextH = Math.max(32, Math.min(140, Math.round(Number(raw) || 52)));
              const nextW = computeInventoryBarWidth(beh.visibleSlots ?? 4, nextH);
              onUpdateControl(control.id, {
                transform: { ...control.transform, h: nextH, w: nextW },
              });
            }}
          />
        </Field>
      </div>
      <button
        type="button"
        onClick={() => {
          const nextW = computeInventoryBarWidth(beh.visibleSlots ?? 4, control.transform.h ?? 52);
          onUpdateControl(control.id, {
            transform: { ...control.transform, w: nextW },
          });
        }}
        className="w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] text-slate-300 hover:border-sky-500 hover:text-white"
      >
        幅を表示スロット数に自動調整
      </button>

      <Field label="配置形状 (slotLayout)">
        <select
          className={INPUT_CLS}
          value={slotLayout}
          onChange={(e) => onPatchBehavior({ slotLayout: e.target.value as InventorySlotLayoutMode })}
        >
          <option value="horizontal">水平バー (horizontal)</option>
          <option value="diagonal">斜め配置 (diagonal)</option>
          <option value="fan">扇形配置 (fan)</option>
        </select>
      </Field>

      {slotLayout === 'diagonal' && (
        <Field label="斜め角度 (度)">
          <CommitInput
            type="number"
            step="5"
            className={INPUT_CLS}
            value={beh.slotAngle ?? -30}
            onCommit={(raw) => onPatchBehavior({ slotAngle: Number(raw) || 0 })}
          />
        </Field>
      )}

      {slotLayout === 'fan' && (
        <div className="grid grid-cols-3 gap-1.5">
          <Field label="半径 (px)">
            <CommitInput
              type="number"
              min={24}
              max={300}
              className={INPUT_CLS}
              value={beh.fanRadius ?? 92}
              onCommit={(raw) => onPatchBehavior({ fanRadius: Math.max(24, Number(raw) || 92) })}
            />
          </Field>
          <Field label="開始角 (度)">
            <CommitInput
              type="number"
              step="5"
              className={INPUT_CLS}
              value={beh.fanStartAngle ?? -150}
              onCommit={(raw) => onPatchBehavior({ fanStartAngle: Number(raw) || 0 })}
            />
          </Field>
          <Field label="展開角 (度)">
            <CommitInput
              type="number"
              step="5"
              className={INPUT_CLS}
              value={beh.fanSweepAngle ?? 90}
              onCommit={(raw) => onPatchBehavior({ fanSweepAngle: Number(raw) || 0 })}
            />
          </Field>
        </div>
      )}
    </div>
  );
}

/**
 * 1. 処理名: コントロールインスペクタプロパティ型
 * 2. 処理概要: 選択中の ControlNode と紐づけ先アクター一覧を保持する
 * 3. 実装理由: JSDocパラメータ検証を型名で完結させるため
 */
interface ControlInspectorProps {
  control: ControlNode;
  actors: ActorNode[];
  layers: UILayer[];
}

/**
 * 1. 処理名: ControlActionFields プロパティ型
 * 2. 処理概要: アクション編集セクションに必要なコントロールとバインダーを定義する
 * 3. 実装理由: JSDocおよび複雑度要件を満たしつつアクションUIを分離するため
 */
interface ControlActionFieldsProps {
  control: ControlNode;
  binder: PropertyBinder;
}

/**
 * 1. 処理名: アクショントリガー選択値解決
 * 2. 処理概要: 上書き編集時は上書き値（未設定は継承、null は「なし」）、基本設定時は基本値から select の値を求める
 * 3. 実装理由: ControlActionFields の認知的複雑度を抑えるため
 *
 * @param binder プロパティバインダー
 * @param path アクションのドットパス
 * @returns select の値
 */
function resolveActionSelectValue(binder: PropertyBinder, path: string): string {
  const raw = binder.stateId ? binder.current(path) : binder.base(path);
  if (binder.stateId && raw === undefined) return INHERIT_ACTION;
  return (raw as ActionBinding | null | undefined)?.type ?? '';
}

/**
 * 1. 処理名: コントロールアクション設定セクション
 * 2. 処理概要: トリガーごとのアクション種別および transition_state の遷移先ステートを編集する（Overrides 編集対応）
 * 3. 実装理由: ステートマシン遷移を含むアクション結線をプロパティパネルからステート別にも設定可能にするため
 *
 * @param props ControlActionFieldsProps
 * @returns JSX要素
 */
function ControlActionFields(props: ControlActionFieldsProps) {
  const { control, binder } = props;
  const stateMachine = useEditorStore((s) => s.draftDocument.stateMachine);
  const overrideMode = Boolean(binder.stateId);

  return (
    <section className="space-y-2 border-b border-slate-800 pb-3">
      <div className="text-[10px] font-semibold uppercase text-slate-500">Actions</div>
      {getActionTriggers(control.type).map(({ key: trigger, label }) => {
        const path = `actions.${trigger}`;
        const baseBinding = binder.base(path) as ActionBinding | undefined;
        const current = binder.current(path) as ActionBinding | null | undefined;
        const effective = overrideMode && current !== undefined ? current : baseBinding;
        const targetStateId =
          typeof effective?.params?.targetStateId === 'string' ? effective.params.targetStateId : '';
        return (
          <Field key={trigger} label={label}>
            <select
              className={INPUT_CLS}
              value={resolveActionSelectValue(binder, path)}
              onChange={(e) => {
                const next = e.target.value;
                if (next === INHERIT_ACTION) binder.commitMany({ [path]: undefined });
                else if (next) binder.commitMany({ [path]: { type: next as ActionType } });
                else binder.commitMany({ [path]: overrideMode ? null : undefined });
              }}
            >
              {overrideMode && (
                <option value={INHERIT_ACTION}>
                  基本設定を使用（{baseBinding ? ACTION_TYPE_LABELS[baseBinding.type] : 'なし'}）
                </option>
              )}
              <option value="">(なし)</option>
              {ACTION_TYPES.map((at) => (
                <option key={at} value={at}>
                  {ACTION_TYPE_LABELS[at]}
                </option>
              ))}
            </select>
            {effective?.type === 'transition_state' && stateMachine && stateMachine.states.length > 0 && (
              <select
                className={`${INPUT_CLS} mt-1`}
                value={targetStateId}
                onChange={(e) =>
                  binder.commitMany({
                    [path]: { type: 'transition_state' as ActionType, params: { targetStateId: e.target.value } },
                  })
                }
              >
                <option value="">遷移先ステートを選択...</option>
                {stateMachine.states.map((st) => (
                  <option key={st.id} value={st.id}>
                    → {st.name} ({st.id})
                  </option>
                ))}
              </select>
            )}
          </Field>
        );
      })}
    </section>
  );
}

/**
 * 1. 処理名: z-index・前後移動フィールドプロパティ型
 * 2. 処理概要: zIndex のバインダーと最前面・最背面移動のコールバックを定義する
 * 3. 実装理由: ControlInspector の認知的複雑度を低く保つため
 */
interface ZIndexFieldProps {
  binder: PropertyBinder;
  onBringToFront: () => void;
  onSendToBack: () => void;
}

/**
 * 1. 処理名: z-index・前後移動フィールドコンポーネント
 * 2. 処理概要: z-index の直接数値入力と（基本設定時のみ）「最前面へ」「最背面へ」ボタンを描画する
 * 3. 実装理由: すべての部品で重なり順を数値とワンクリック操作の両方から調整できるようにするため
 *
 * @param props ZIndexFieldProps
 * @returns JSX要素
 */
function ZIndexField(props: ZIndexFieldProps) {
  const { binder, onBringToFront, onSendToBack } = props;
  return (
    <Field label="z-index（重なり順）">
      <div className="flex items-center gap-1">
        <BoundNumberInput binder={binder} path="zIndex" fallback={0} normalize={Math.round} />
        {!binder.stateId && (
          <>
            <button
              type="button"
              onClick={onBringToFront}
              className="shrink-0 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] text-slate-200 hover:border-sky-500 hover:text-white"
              title="他のすべての部品より手前へ移動"
            >
              最前面へ
            </button>
            <button
              type="button"
              onClick={onSendToBack}
              className="shrink-0 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] text-slate-200 hover:border-sky-500 hover:text-white"
              title="他のすべての部品より奥へ移動"
            >
              最背面へ
            </button>
          </>
        )}
      </div>
    </Field>
  );
}

/**
 * 1. 処理名: Overrides ステート選択プロパティ型
 * 2. 処理概要: 上書き編集可能なステートID一覧・現在値・変更コールバックを受け取る
 * 3. 実装理由: OverrideStatePicker の引数を型で明示するため
 */
interface OverrideStatePickerProps {
  stateIds: string[];
  value: string;
  onChange: (stateId: string) => void;
}

/**
 * 1. 処理名: Overrides ステート選択プルダウン
 * 2. 処理概要: 「基本設定」または所属レイヤーの表示ステートから編集対象を選択する
 * 3. 実装理由: 複数ステートで表示される部品のステート別上書きプロパティを編集できるようにするため
 *
 * @param props OverrideStatePickerProps
 * @returns JSX要素
 */
function OverrideStatePicker(props: OverrideStatePickerProps) {
  const { stateIds, value, onChange } = props;
  const states = useEditorStore((s) => s.draftDocument.stateMachine?.states ?? []);
  const nameOf = (id: string) => states.find((st) => st.id === id)?.name ?? id;
  return (
    <Field label="Overrides">
      <select
        className={value ? `${INPUT_CLS} border-amber-500/80 text-amber-100` : INPUT_CLS}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">基本設定</option>
        {stateIds.map((id) => (
          <option key={id} value={id}>
            {nameOf(id)} ({id})
          </option>
        ))}
      </select>
      {value && (
        <div className="mt-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
          ステート「{nameOf(value)}
          」用の上書き値を編集中です。空欄（基本設定を使用）の項目は基本設定の値が適用されます。
        </div>
      )}
    </Field>
  );
}

/**
 * 1. 処理名: 基本設定専用注記
 * 2. 処理概要: Overrides 編集中に上書き対象外の項目であることを示す注記を表示する
 * 3. 実装理由: ステート別に上書きできない項目をユーザーへ明示するため
 *
 * @returns JSX要素
 */
function BaseOnlyNote() {
  return <div className="text-[10px] text-slate-500">この項目は「基本設定」でのみ編集できます。</div>;
}

/**
 * 1. 処理名: Layer & Transform セクションプロパティ型
 * 2. 処理概要: 対象コントロール・バインダー・レイヤー一覧・Overrides 対象ステートを受け取る
 * 3. 実装理由: ControlInspector の認知的複雑度を抑えるため
 */
interface LayerTransformSectionProps {
  control: ControlNode;
  binder: PropertyBinder;
  layers: UILayer[];
  overrideStateIds: string[];
}

/**
 * 1. 処理名: Layer & Transform セクション
 * 2. 処理概要: 所属レイヤー・Overrides 選択・配置起点・z-index・座標・サイズ・左利き反転を編集する
 * 3. 実装理由: 部品の配置関連プロパティを基本設定／ステート上書きの両方で編集するため
 *
 * @param props LayerTransformSectionProps
 * @returns JSX要素
 */
function LayerTransformSection(props: LayerTransformSectionProps) {
  const { control, binder, layers, overrideStateIds } = props;
  const updateControl = useEditorStore((s) => s.updateControl);
  const changeControlLayer = useEditorStore((s) => s.changeControlLayer);
  const changeControlLayerId = useEditorStore((s) => s.changeControlLayerId);
  const bringControlToFront = useEditorStore((s) => s.bringControlToFront);
  const sendControlToBack = useEditorStore((s) => s.sendControlToBack);
  const setOverrideEditStateId = useEditorStore((s) => s.setOverrideEditStateId);
  const canvas = useEditorStore((s) => s.draftDocument.canvas);
  const overrideMode = Boolean(binder.stateId);
  const currentLayerId = control.layerId ?? layers[0]?.id ?? DEFAULT_LAYER_ID;

  const fitToScreen = () => {
    const fit = computeSafeAreaFitTransform(canvas, control.layer);
    const values: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fit)) values[`transform.${key}`] = value;
    binder.commitMany(values);
    if (!overrideMode) sendControlToBack(control.id);
  };

  return (
    <section className="space-y-2 border-b border-slate-800 pb-3">
      <div className="text-[10px] font-semibold uppercase text-slate-500">Layer &amp; Transform</div>
      <Field label="所属レイヤー（表示条件グループ）">
        <select
          className={INPUT_CLS}
          value={currentLayerId}
          onChange={(e) => changeControlLayerId(control.id, e.target.value)}
        >
          {layers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
              {l.visibleInStates?.length ? ` [${l.visibleInStates.join(', ')}]` : ''}
            </option>
          ))}
        </select>
      </Field>
      {overrideStateIds.length > 0 && (
        <OverrideStatePicker stateIds={overrideStateIds} value={binder.stateId} onChange={setOverrideEditStateId} />
      )}
      <Field label="配置起点アンカー">
        {overrideMode ? (
          <BaseOnlyNote />
        ) : (
          <AnchorGridPicker
            value={control.layer ?? 'left'}
            onChange={(nextLayer) => changeControlLayer(control.id, nextLayer)}
          />
        )}
      </Field>
      <ZIndexField
        binder={binder}
        onBringToFront={() => bringControlToFront(control.id)}
        onSendToBack={() => sendControlToBack(control.id)}
      />
      <div className="grid grid-cols-2 gap-2">
        <Field label="X (起点相対)">
          <BoundNumberInput binder={binder} path="transform.x" fallback={0} />
        </Field>
        <Field label="Y (起点相対)">
          <BoundNumberInput binder={binder} path="transform.y" fallback={0} />
        </Field>
        <Field label="R (半径)">
          <BoundNumberInput binder={binder} path="transform.r" fallback={34} />
        </Field>
        <Field label="W / H">
          <div className="flex gap-1">
            <BoundNumberInput binder={binder} path="transform.w" allowEmpty placeholder="W" />
            <BoundNumberInput binder={binder} path="transform.h" allowEmpty placeholder="H" />
          </div>
          {control.type === 'ui_gesture_zone' && (
            <button
              type="button"
              onClick={fitToScreen}
              className="mt-1 w-full rounded border border-sky-700/60 bg-sky-900/30 px-2 py-1 text-[10px] text-sky-200 hover:border-sky-500 hover:bg-sky-800/40"
            >
              画面にフィット (SafeArea)
            </button>
          )}
        </Field>
      </div>
      <BoundCheckbox binder={binder} path="transform.mirrorOnLeftHanded" label="Mirror on Left-Handed (左利き反転)" />
      {!overrideMode && (
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={Boolean(control.ignoreHudClearance)}
            onChange={(e) => updateControl(control.id, { ignoreHudClearance: e.target.checked })}
          />
          HUD非干渉チェックを除外 (ignoreHudClearance)
        </label>
      )}
    </section>
  );
}

const SHAPE_OPTIONS: BoundOption[] = [
  { value: 'circle', label: 'circle' },
  { value: 'rect', label: 'rect' },
  { value: 'pill', label: 'pill' },
];

const MOVE_MODE_OPTIONS: BoundOption[] = [
  { value: '', label: '自動 (標準)' },
  { value: 'follow_direction', label: '方向追随 (移動＋向き追随)' },
  { value: 'move_only', label: '移動のみ (向きはエイムスティック等)' },
  { value: 'direction_only', label: '方向のみ (向きのみ・移動はスライダー等)' },
];

const HUD_KIND_OPTIONS: BoundOption[] = [
  { value: 'status_bar', label: 'ステータスバー (HP / ULT)' },
  { value: 'minimap', label: 'ミニマップ / レーダー' },
  { value: 'ammo_counter', label: '武器・残弾表示' },
  { value: 'timer', label: 'タイマー / スコア' },
  { value: 'custom', label: 'カスタムHUD枠' },
];

/**
 * 1. 処理名: Appearance セクションプロパティ型
 * 2. 処理概要: 対象コントロールとバインダーを受け取る
 * 3. 実装理由: ControlInspector の認知的複雑度を抑えるため
 */
interface ControlSectionProps {
  control: ControlNode;
  binder: PropertyBinder;
}

/**
 * 1. 処理名: Appearance セクション
 * 2. 処理概要: 形状・色・ラベル・サブラベル・設計注釈を編集する
 * 3. 実装理由: 外観プロパティを基本設定／ステート上書きの両方で編集するため
 *
 * @param props ControlSectionProps
 * @returns JSX要素
 */
function AppearanceSection(props: ControlSectionProps) {
  const { control, binder } = props;
  const isShift = control.type === 'ui_shift_slider';
  return (
    <section className="space-y-2 border-b border-slate-800 pb-3">
      <div className="text-[10px] font-semibold uppercase text-slate-500">Appearance</div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Shape">
          <BoundSelect binder={binder} path="appearance.shape" fallback="circle" options={SHAPE_OPTIONS} />
        </Field>
        <Field label="Color">
          <BoundColorInput binder={binder} path="appearance.color" fallback="#2563eb" />
        </Field>
        <Field label={isShift ? 'Label (A: 下段・タッチ時)' : 'Label'}>
          <BoundTextInput binder={binder} path="appearance.label" />
        </Field>
        <Field label={isShift ? 'SubLabel (B: 上段・上スライド時)' : 'SubLabel'}>
          <BoundTextInput binder={binder} path="appearance.subLabel" />
        </Field>
      </div>
      <Field label="Annotation (設計注釈)">
        <BoundTextInput binder={binder} path="appearance.annotation" />
      </Field>
    </section>
  );
}

/**
 * 1. 処理名: Behavior & Binding セクション
 * 2. 処理概要: 操作対象アクター・Floating/Holdable・部品種別ごとの挙動パラメータを編集する
 * 3. 実装理由: 挙動プロパティを基本設定／ステート上書きの両方で編集するため
 *
 * @param props ControlSectionProps と アクター一覧
 * @returns JSX要素
 */
function BehaviorSection(props: ControlSectionProps & { actors: ActorNode[] }) {
  const { control, binder, actors } = props;
  const updateControl = useEditorStore((s) => s.updateControl);
  const patchBehavior = (patch: NonNullable<ControlNode['behavior']>) =>
    updateControl(control.id, { behavior: { ...(control.behavior ?? {}), ...patch } });
  const actorOptions: BoundOption[] = [
    { value: '', label: '(未指定 / デフォルトPlayer)' },
    ...actors.map((a) => ({ value: a.id, label: `${a.name} (${a.id})` })),
  ];

  return (
    <section className="space-y-2 border-b border-slate-800 pb-3">
      <div className="text-[10px] font-semibold uppercase text-slate-500">Behavior &amp; Binding</div>
      <Field label="Target Actor">
        <BoundSelect binder={binder} path="targetActorId" fallback="" options={actorOptions} emptyAsUndefined />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <BoundCheckbox binder={binder} path="behavior.floating" label="Floating" />
        <BoundCheckbox binder={binder} path="behavior.holdable" label="Holdable" />
      </div>
      {control.type === 'ui_move_stick' && (
        <Field label="移動方式 (Move Mode)">
          <BoundSelect
            binder={binder}
            path="behavior.moveMode"
            fallback=""
            options={MOVE_MODE_OPTIONS}
            emptyAsUndefined
          />
        </Field>
      )}
      {control.type === 'ui_slider' && (
        <Field label="Full Ratio (例: 0.75)">
          <BoundNumberInput binder={binder} path="behavior.fullRatio" fallback={0.75} step="0.05" />
        </Field>
      )}
      {control.type === 'ui_shift_slider' && (
        <Field label="切替閾値 Switch Ratio (0〜1, 既定 0.5)">
          <BoundNumberInput binder={binder} path="behavior.switchRatio" fallback={0.5} step="0.05" min={0.05} max={1} />
        </Field>
      )}
      {control.type === 'ui_inventory_slots' &&
        (binder.stateId ? (
          <BaseOnlyNote />
        ) : (
          <InventoryBehaviorEditor control={control} onPatchBehavior={patchBehavior} onUpdateControl={updateControl} />
        ))}
      {control.type === 'ui_hud' && (
        <Field label="HUD表示種別 (hudKind)">
          <BoundSelect binder={binder} path="behavior.hudKind" fallback="status_bar" options={HUD_KIND_OPTIONS} />
        </Field>
      )}
    </section>
  );
}

/**
 * 1. 処理名: コントロールインスペクタ
 * 2. 処理概要: 選択中の ControlNode の配置アンカー・所属レイヤー・座標・外観・挙動・アクション・オーバーライドを編集する
 * 3. 実装理由: 部品の全プロパティを右ペインから型安全に編集し、複数ステート共有部品はステート別上書きも編集できるようにするため
 *
 * @param props ControlInspectorProps
 * @returns JSX要素
 */
function ControlInspector(props: ControlInspectorProps) {
  const { control, actors, layers } = props;
  const updateControl = useEditorStore((s) => s.updateControl);
  const overrideEditStateId = useEditorStore((s) => s.overrideEditStateId);
  const currentLayerId = control.layerId ?? layers[0]?.id ?? DEFAULT_LAYER_ID;
  const currentLayer = layers.find((l) => l.id === currentLayerId);
  const overrideStateIds = getOverrideEditableStates(currentLayer);
  const stateId = resolveOverrideTargetStateId(control, layers, overrideEditStateId);
  const binder = createPropertyBinder(control, stateId, updateControl);

  return (
    <div className="space-y-4">
      <div className="rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-semibold text-sky-300">
        種類: {CONTROL_TYPE_LABELS[control.type]} ({control.type})
      </div>
      <h3 className="text-xs font-semibold text-slate-200">Control: {control.name}</h3>

      <LayerTransformSection control={control} binder={binder} layers={layers} overrideStateIds={overrideStateIds} />
      <AppearanceSection control={control} binder={binder} />
      <BehaviorSection control={control} binder={binder} actors={actors} />
      <ControlActionFields control={control} binder={binder} />

      <section className="space-y-2">
        <div className="text-[10px] font-semibold uppercase text-slate-500">Visibility &amp; Overrides</div>
        <div className="rounded border border-slate-800 bg-slate-950/60 px-2 py-1.5 text-[11px] text-slate-400">
          表示条件（ステートマシン参照）は左側のレイヤー一覧でレイヤー単位に設定します。
          {currentLayer?.visibleInStates?.length ? (
            <div className="mt-1 font-mono text-[10px] text-sky-300">
              表示ステート: {currentLayer.visibleInStates.join(', ')}
            </div>
          ) : null}
        </div>
        <Field label="State Overrides (JSON)">
          <textarea
            key={JSON.stringify(control.stateOverrides ?? [])}
            rows={4}
            className={`${INPUT_CLS} font-mono text-[11px]`}
            defaultValue={JSON.stringify(control.stateOverrides ?? [], null, 2)}
            onBlur={(e) => {
              try {
                const parsed = JSON.parse(e.target.value) as ControlNode['stateOverrides'];
                updateControl(control.id, { stateOverrides: parsed });
              } catch {
                // ignore invalid JSON
              }
            }}
          />
        </Field>
      </section>
    </div>
  );
}

/**
 * 1. 処理名: 右側プロパティパネル
 * 2. 処理概要: 選択対象（Canvas / Actor / Control）に応じてインスペクタを切り替えて表示する
 * 3. 実装理由: docs/specs/editor-ui.md のプロパティ直接編集仕様を実現するため
 *
 * @returns JSX要素
 */
export function PropertyPanel() {
  const isRunning = useEditorStore((s) => s.isRunning);
  const selection = useEditorStore((s) => s.selection);
  const actors = useEditorStore((s) => s.draftDocument.actors);
  const controls = useEditorStore((s) => s.draftDocument.controls);
  const rawLayers = useEditorStore((s) => s.draftDocument.layers);
  const layers = rawLayers && rawLayers.length > 0 ? rawLayers : createDefaultLayers();

  const selectedActor = selection.kind === 'actor' ? actors.find((a) => a.id === selection.ids[0]) : undefined;
  const selectedControl = selection.kind === 'control' ? controls.find((c) => c.id === selection.ids[0]) : undefined;

  return (
    <aside className="w-76 shrink-0 overflow-y-auto border-l border-slate-800 bg-slate-900/95 p-3 pb-[50vh] text-xs">
      {isRunning ? (
        <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200">
          実行モード中です。「■ 停止」を押すと編集プロパティへ復帰します。
        </div>
      ) : selectedControl ? (
        <ControlInspector key={selectedControl.id} control={selectedControl} actors={actors} layers={layers} />
      ) : selectedActor ? (
        <ActorInspector key={selectedActor.id} actor={selectedActor} />
      ) : (
        <CanvasInspector />
      )}
    </aside>
  );
}
