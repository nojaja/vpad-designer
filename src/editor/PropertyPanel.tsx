import { useTranslation } from 'react-i18next';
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
import { parseNodeNameCommit, parseNumberCommit } from './commitValue.ts';
import { PRESET_LABEL_KEYS } from './presetLabels.ts';
import { getOverrideEditableStates, resolveOverrideTargetStateId } from './stateOverrideEditing.ts';
import { useEditorStore } from './store/editorStore.ts';

const ACTOR_TYPE_LABEL_KEYS: Record<
  ActorType,
  | 'layerPanel.actors.actor_player'
  | 'layerPanel.actors.actor_enemy'
  | 'layerPanel.actors.actor_chest'
  | 'layerPanel.actors.actor_resource'
  | 'layerPanel.actors.actor_vehicle'
  | 'layerPanel.actors.actor_building'
> = {
  actor_player: 'layerPanel.actors.actor_player',
  actor_enemy: 'layerPanel.actors.actor_enemy',
  actor_chest: 'layerPanel.actors.actor_chest',
  actor_resource: 'layerPanel.actors.actor_resource',
  actor_vehicle: 'layerPanel.actors.actor_vehicle',
  actor_building: 'layerPanel.actors.actor_building',
};

const CONTROL_TYPE_LABEL_KEYS: Record<
  ControlType,
  | 'layerPanel.controls.ui_move_stick'
  | 'layerPanel.controls.ui_aim_stick'
  | 'layerPanel.controls.ui_button'
  | 'layerPanel.controls.ui_slider'
  | 'layerPanel.controls.ui_shift_slider'
  | 'layerPanel.controls.ui_gesture_zone'
  | 'layerPanel.controls.ui_cancel_zone'
  | 'layerPanel.controls.ui_menu_button'
  | 'layerPanel.controls.ui_inventory_slots'
  | 'layerPanel.controls.ui_hud'
> = {
  ui_move_stick: 'layerPanel.controls.ui_move_stick',
  ui_aim_stick: 'layerPanel.controls.ui_aim_stick',
  ui_button: 'layerPanel.controls.ui_button',
  ui_slider: 'layerPanel.controls.ui_slider',
  ui_shift_slider: 'layerPanel.controls.ui_shift_slider',
  ui_gesture_zone: 'layerPanel.controls.ui_gesture_zone',
  ui_cancel_zone: 'layerPanel.controls.ui_cancel_zone',
  ui_menu_button: 'layerPanel.controls.ui_menu_button',
  ui_inventory_slots: 'layerPanel.controls.ui_inventory_slots',
  ui_hud: 'layerPanel.controls.ui_hud',
};

/**
 * 1. 処理名: アクション種別翻訳キー型
 * 2. 処理概要: propertyPanel.control.actionTypes 配下の翻訳キーを列挙する
 * 3. 実装理由: 動的文字列結合を使わず全アクション種別を型安全に翻訳するため
 */
type ActionTypeLabelKey = `propertyPanel.control.actionTypes.${ActionType}`;

const ACTION_TYPE_LABEL_KEYS: Record<ActionType, ActionTypeLabelKey> = {
  move: 'propertyPanel.control.actionTypes.move',
  move_or_steer: 'propertyPanel.control.actionTypes.move_or_steer',
  steer_button: 'propertyPanel.control.actionTypes.steer_button',
  gas_button: 'propertyPanel.control.actionTypes.gas_button',
  reverse_button: 'propertyPanel.control.actionTypes.reverse_button',
  analog_throttle: 'propertyPanel.control.actionTypes.analog_throttle',
  brake: 'propertyPanel.control.actionTypes.brake',
  handbrake: 'propertyPanel.control.actionTypes.handbrake',
  dash_roll: 'propertyPanel.control.actionTypes.dash_roll',
  jump: 'propertyPanel.control.actionTypes.jump',
  toggle_vehicle: 'propertyPanel.control.actionTypes.toggle_vehicle',
  fire_auto: 'propertyPanel.control.actionTypes.fire_auto',
  fire_manual: 'propertyPanel.control.actionTypes.fire_manual',
  fire_spread: 'propertyPanel.control.actionTypes.fire_spread',
  fire_aoe: 'propertyPanel.control.actionTypes.fire_aoe',
  melee_combo: 'propertyPanel.control.actionTypes.melee_combo',
  charge_shot: 'propertyPanel.control.actionTypes.charge_shot',
  ult_burst: 'propertyPanel.control.actionTypes.ult_burst',
  rotate_vision: 'propertyPanel.control.actionTypes.rotate_vision',
  reload: 'propertyPanel.control.actionTypes.reload',
  heal: 'propertyPanel.control.actionTypes.heal',
  toggle_stealth: 'propertyPanel.control.actionTypes.toggle_stealth',
  scan_vision: 'propertyPanel.control.actionTypes.scan_vision',
  turbo_dual: 'propertyPanel.control.actionTypes.turbo_dual',
  cycle_weapon: 'propertyPanel.control.actionTypes.cycle_weapon',
  select_inventory_slot: 'propertyPanel.control.actionTypes.select_inventory_slot',
  horn: 'propertyPanel.control.actionTypes.horn',
  swap_character: 'propertyPanel.control.actionTypes.swap_character',
  interact_or_attack: 'propertyPanel.control.actionTypes.interact_or_attack',
  interact_nearest: 'propertyPanel.control.actionTypes.interact_nearest',
  gather_or_attack: 'propertyPanel.control.actionTypes.gather_or_attack',
  toggle_auto: 'propertyPanel.control.actionTypes.toggle_auto',
  toggle_build_mode: 'propertyPanel.control.actionTypes.toggle_build_mode',
  select_building: 'propertyPanel.control.actionTypes.select_building',
  place_building: 'propertyPanel.control.actionTypes.place_building',
  toggle_pause: 'propertyPanel.control.actionTypes.toggle_pause',
  open_options_menu: 'propertyPanel.control.actionTypes.open_options_menu',
  toggle_state: 'propertyPanel.control.actionTypes.toggle_state',
  set_state: 'propertyPanel.control.actionTypes.set_state',
  cycle_state: 'propertyPanel.control.actionTypes.cycle_state',
  transition_state: 'propertyPanel.control.actionTypes.transition_state',
};

const ACTION_TYPES: ActionType[] = Object.keys(ACTION_TYPE_LABEL_KEYS) as ActionType[];

/**
 * 1. 処理名: トリガー翻訳キー型
 * 2. 処理概要: アクション発火トリガーの翻訳キーを定義する
 * 3. 実装理由: 通常部品と上スライド切替スライダーで異なるトリガー説明を型安全に表示するため
 */
type TriggerLabelKey =
  | 'propertyPanel.control.triggers.onPress'
  | 'propertyPanel.control.triggers.onHold'
  | 'propertyPanel.control.triggers.onRelease'
  | 'propertyPanel.control.triggers.onTap'
  | 'propertyPanel.control.triggers.onHoldShift'
  | 'propertyPanel.control.triggers.onSlideHold';

const ACTION_TRIGGERS: Array<{ key: ActionTrigger; labelKey: TriggerLabelKey }> = [
  { key: 'onPress', labelKey: 'propertyPanel.control.triggers.onPress' },
  { key: 'onHold', labelKey: 'propertyPanel.control.triggers.onHold' },
  { key: 'onRelease', labelKey: 'propertyPanel.control.triggers.onRelease' },
  { key: 'onTap', labelKey: 'propertyPanel.control.triggers.onTap' },
];

const SHIFT_SLIDER_TRIGGERS: Array<{ key: ActionTrigger; labelKey: TriggerLabelKey }> = [
  { key: 'onHold', labelKey: 'propertyPanel.control.triggers.onHoldShift' },
  { key: 'onSlideHold', labelKey: 'propertyPanel.control.triggers.onSlideHold' },
  { key: 'onPress', labelKey: 'propertyPanel.control.triggers.onPress' },
  { key: 'onRelease', labelKey: 'propertyPanel.control.triggers.onRelease' },
];

/**
 * 1. 処理名: 部品種別別アクショントリガー一覧取得
 * 2. 処理概要: 上スライド切替スライダーは A/B 2段の継続トリガーを、その他の部品は標準トリガーを返す
 * 3. 実装理由: onSlideHold を持つ部品でのみ B 側アクションをプロパティパネルから結線できるようにするため
 *
 * @param type コントロール種別
 * @returns 表示するトリガー定義一覧
 */
function getActionTriggers(type: ControlType): Array<{ key: ActionTrigger; labelKey: TriggerLabelKey }> {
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
  const { t } = useTranslation();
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
          <span>{t('propertyPanel.canvas.allowOrientationSwitch')}</span>
        </label>

        {allowSwitch ? (
          <button
            type="button"
            onClick={toggleOrientation}
            className="mb-2 w-full rounded border border-slate-700 bg-slate-800 py-1.5 text-xs font-medium text-sky-300 hover:bg-slate-700"
          >
            {t('propertyPanel.canvas.orientationSwitch', {
              orientation:
                canvas.orientation === 'portrait'
                  ? t('propertyPanel.canvas.orientationPortrait')
                  : t('propertyPanel.canvas.orientationLandscape'),
            })}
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
              {t('propertyPanel.canvas.portraitOnly')}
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
              {t('propertyPanel.canvas.landscapeOnly')}
            </button>
          </div>
        )}

        <Field label={t('propertyPanel.canvas.devicePreset')}>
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
              {t('propertyPanel.canvas.selectFromPreset')}
            </option>
            {DEVICE_PRESETS.map((p) => {
              const key = PRESET_LABEL_KEYS[p.id];
              return (
                <option key={p.id} value={p.id}>
                  {key ? t(key) : p.label}
                </option>
              );
            })}
          </select>
        </Field>

        <Field label={t('propertyPanel.canvas.notchPolicy')}>
          <select
            className={INPUT_CLS}
            value={canvas.notchPolicy ?? 'include'}
            onChange={(e) => updateCanvas({ notchPolicy: e.target.value as 'exclude' | 'include' })}
          >
            <option value="include">{t('propertyPanel.canvas.notchInclude')}</option>
            <option value="exclude">{t('propertyPanel.canvas.notchExclude')}</option>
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
  const { t } = useTranslation();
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
      <div className="text-[10px] font-semibold uppercase text-slate-400">
        {t('propertyPanel.stateMachine.sectionTitle')}
      </div>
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
                {t('propertyPanel.stateMachine.visible')}
              </label>
              <label className="flex items-center gap-1 text-sky-300">
                <input
                  type="checkbox"
                  checked={controllable}
                  onChange={() =>
                    updateActor(actor.id, { controllableInStates: toggleId(actor.controllableInStates, st.id) })
                  }
                />
                {t('propertyPanel.stateMachine.target')}
              </label>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * 1. 処理名: ノード識別情報ヘッダプロパティ型
 * 2. 処理概要: アクター・コントロール共通の種別ラベル・見出し・ID・名称編集に必要なプロパティを定義する
 * 3. 実装理由: ActorInspector と ControlInspector のID表示・名称編集ロジックを共通化するため
 */
interface NodeIdentityHeaderProps {
  kindLabel: string;
  titlePrefix: string;
  idLabel: string;
  nameLabel: string;
  id: string;
  name: string;
  onRename: (nextName: string) => void;
}

/**
 * 1. 処理名: ノード識別情報ヘッダ
 * 2. 処理概要: 配置部品の種類表示・ID確認欄・名称編集欄を描画する
 * 3. 実装理由: 右パネルから配置済みアクター・コントロール双方のID確認と名称変更を行えるようにするため
 *
 * @param props NodeIdentityHeaderProps
 * @returns JSX要素
 */
function NodeIdentityHeader(props: NodeIdentityHeaderProps) {
  const { kindLabel, titlePrefix, idLabel, nameLabel, id, name, onRename } = props;
  return (
    <>
      <div className="rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-semibold text-sky-300">
        {kindLabel}
      </div>
      <h3 className="text-xs font-semibold text-slate-200">
        {titlePrefix}: {name}
      </h3>
      <Field label={idLabel}>
        <input
          type="text"
          readOnly
          value={id}
          className={`${INPUT_CLS} cursor-text bg-slate-900/80 font-mono text-[11px] text-slate-300 select-all`}
        />
      </Field>
      <Field label={nameLabel}>
        <CommitInput
          className={INPUT_CLS}
          value={name}
          onCommit={(raw) => {
            const result = parseNodeNameCommit(raw);
            if (result.kind === 'set') onRename(result.value);
          }}
        />
      </Field>
    </>
  );
}

/**
 * 1. 処理名: ダミーアクターインスペクタ
 * 2. 処理概要: 選択中の ActorNode のID確認・名称・座標・角度・速度・HP・オート攻撃モード等を編集する
 * 3. 実装理由: フィールド上のターゲットやプレイヤーの検証条件を直接変更できるようにするため
 *
 * @param props 選択中アクターを含むプロパティ
 * @returns JSX要素
 */
export function ActorInspector(props: ActorInspectorProps) {
  const { t } = useTranslation();
  const commitActorNumber = (raw: string, apply: (n: number) => void) => {
    const result = parseNumberCommit(raw, { overrideMode: false });
    if (result.kind === 'set') apply(result.value);
  };
  const { actor } = props;
  const updateActor = useEditorStore((s) => s.updateActor);

  return (
    <div className="space-y-3">
      <NodeIdentityHeader
        kindLabel={t('propertyPanel.actor.kindLabel', {
          label: t(ACTOR_TYPE_LABEL_KEYS[actor.type]),
          type: actor.type,
        })}
        titlePrefix="Actor"
        idLabel={t('propertyPanel.actor.id')}
        nameLabel={t('propertyPanel.actor.name')}
        id={actor.id}
        name={actor.name}
        onRename={(nextName) => updateActor(actor.id, { name: nextName })}
      />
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
            <option value="on_stop">{t('propertyPanel.actor.autoAttackOnStop')}</option>
            <option value="in_vision_cone">{t('propertyPanel.actor.autoAttackInVision')}</option>
          </select>
        </Field>
      )}
      <ActorStateSettings actor={actor} />
    </div>
  );
}

const ANCHOR_GRID_ITEMS: ReadonlyArray<{
  value: ControlLayer;
  icon: string;
  titleKey:
    | 'layerPanel.anchors.top-left'
    | 'layerPanel.anchors.top-center'
    | 'layerPanel.anchors.top-right'
    | 'layerPanel.anchors.middle-left'
    | 'layerPanel.anchors.middle-center'
    | 'layerPanel.anchors.middle-right'
    | 'layerPanel.anchors.left'
    | 'layerPanel.anchors.center'
    | 'layerPanel.anchors.right';
  shortKey:
    | 'propertyPanel.control.anchorShort.top-left'
    | 'propertyPanel.control.anchorShort.top-center'
    | 'propertyPanel.control.anchorShort.top-right'
    | 'propertyPanel.control.anchorShort.middle-left'
    | 'propertyPanel.control.anchorShort.middle-center'
    | 'propertyPanel.control.anchorShort.middle-right'
    | 'propertyPanel.control.anchorShort.left'
    | 'propertyPanel.control.anchorShort.center'
    | 'propertyPanel.control.anchorShort.right';
}> = [
  {
    value: 'top-left',
    icon: '↖',
    titleKey: 'layerPanel.anchors.top-left',
    shortKey: 'propertyPanel.control.anchorShort.top-left',
  },
  {
    value: 'top-center',
    icon: '↑',
    titleKey: 'layerPanel.anchors.top-center',
    shortKey: 'propertyPanel.control.anchorShort.top-center',
  },
  {
    value: 'top-right',
    icon: '↗',
    titleKey: 'layerPanel.anchors.top-right',
    shortKey: 'propertyPanel.control.anchorShort.top-right',
  },
  {
    value: 'middle-left',
    icon: '←',
    titleKey: 'layerPanel.anchors.middle-left',
    shortKey: 'propertyPanel.control.anchorShort.middle-left',
  },
  {
    value: 'middle-center',
    icon: '•',
    titleKey: 'layerPanel.anchors.middle-center',
    shortKey: 'propertyPanel.control.anchorShort.middle-center',
  },
  {
    value: 'middle-right',
    icon: '→',
    titleKey: 'layerPanel.anchors.middle-right',
    shortKey: 'propertyPanel.control.anchorShort.middle-right',
  },
  { value: 'left', icon: '↙', titleKey: 'layerPanel.anchors.left', shortKey: 'propertyPanel.control.anchorShort.left' },
  {
    value: 'center',
    icon: '↓',
    titleKey: 'layerPanel.anchors.center',
    shortKey: 'propertyPanel.control.anchorShort.center',
  },
  {
    value: 'right',
    icon: '↘',
    titleKey: 'layerPanel.anchors.right',
    shortKey: 'propertyPanel.control.anchorShort.right',
  },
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
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-3 gap-1">
      {ANCHOR_GRID_ITEMS.map((item) => {
        const active = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={active}
            title={t(item.titleKey)}
            onClick={() => onChange(item.value)}
            className={`flex items-center justify-center gap-1 rounded border px-1.5 py-1 text-[10px] transition-colors ${
              active
                ? 'border-sky-400 bg-sky-600/35 font-semibold text-sky-100'
                : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:border-slate-500 hover:text-white'
            }`}
          >
            <span>{item.icon}</span>
            <span className="truncate">{t(item.shortKey)}</span>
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
  const { t } = useTranslation();
  const beh = control.behavior ?? {};
  const slotLayout: InventorySlotLayoutMode = beh.slotLayout ?? 'horizontal';

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('propertyPanel.control.inventory.visibleSlots')}>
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
        <Field label={t('propertyPanel.control.inventory.maxSlots')}>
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
        <Field label={t('propertyPanel.control.inventory.totalWidth')}>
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
        <Field label={t('propertyPanel.control.inventory.totalHeight')}>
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
        {t('propertyPanel.control.inventory.autoFitWidth')}
      </button>

      <Field label={t('propertyPanel.control.inventory.slotLayout')}>
        <select
          className={INPUT_CLS}
          value={slotLayout}
          onChange={(e) => onPatchBehavior({ slotLayout: e.target.value as InventorySlotLayoutMode })}
        >
          <option value="horizontal">{t('propertyPanel.control.inventory.layoutHorizontal')}</option>
          <option value="diagonal">{t('propertyPanel.control.inventory.layoutDiagonal')}</option>
          <option value="fan">{t('propertyPanel.control.inventory.layoutFan')}</option>
        </select>
      </Field>

      {slotLayout === 'diagonal' && (
        <Field label={t('propertyPanel.control.inventory.diagonalAngle')}>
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
          <Field label={t('propertyPanel.control.inventory.fanRadius')}>
            <CommitInput
              type="number"
              min={24}
              max={300}
              className={INPUT_CLS}
              value={beh.fanRadius ?? 92}
              onCommit={(raw) => onPatchBehavior({ fanRadius: Math.max(24, Number(raw) || 92) })}
            />
          </Field>
          <Field label={t('propertyPanel.control.inventory.fanStartAngle')}>
            <CommitInput
              type="number"
              step="5"
              className={INPUT_CLS}
              value={beh.fanStartAngle ?? -150}
              onCommit={(raw) => onPatchBehavior({ fanStartAngle: Number(raw) || 0 })}
            />
          </Field>
          <Field label={t('propertyPanel.control.inventory.fanSweepAngle')}>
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
  const { t } = useTranslation();
  const stateMachine = useEditorStore((s) => s.draftDocument.stateMachine);
  const overrideMode = Boolean(binder.stateId);

  return (
    <section className="space-y-2 border-b border-slate-800 pb-3">
      <div className="text-[10px] font-semibold uppercase text-slate-500">{t('propertyPanel.control.actions')}</div>
      {getActionTriggers(control.type).map(({ key: trigger, labelKey }) => {
        const path = `actions.${trigger}`;
        const baseBinding = binder.base(path) as ActionBinding | undefined;
        const current = binder.current(path) as ActionBinding | null | undefined;
        const effective = overrideMode && current !== undefined ? current : baseBinding;
        const targetStateId =
          typeof effective?.params?.targetStateId === 'string' ? effective.params.targetStateId : '';
        return (
          <Field key={trigger} label={t(labelKey)}>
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
                  {t('propertyPanel.control.useBaseAction', {
                    actionLabel: baseBinding
                      ? t(ACTION_TYPE_LABEL_KEYS[baseBinding.type])
                      : t('propertyPanel.control.noneOption'),
                  })}
                </option>
              )}
              <option value="">{t('propertyPanel.control.noneOption')}</option>
              {ACTION_TYPES.map((at) => (
                <option key={at} value={at}>
                  {t(ACTION_TYPE_LABEL_KEYS[at])}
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
                <option value="">{t('propertyPanel.control.selectTargetState')}</option>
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
  const { t } = useTranslation();
  return (
    <Field label={t('propertyPanel.control.zIndex')}>
      <div className="flex items-center gap-1">
        <BoundNumberInput binder={binder} path="zIndex" fallback={0} normalize={Math.round} />
        {!binder.stateId && (
          <>
            <button
              type="button"
              onClick={onBringToFront}
              className="shrink-0 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] text-slate-200 hover:border-sky-500 hover:text-white"
              title={t('propertyPanel.control.bringToFrontTitle')}
            >
              {t('propertyPanel.control.bringToFront')}
            </button>
            <button
              type="button"
              onClick={onSendToBack}
              className="shrink-0 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] text-slate-200 hover:border-sky-500 hover:text-white"
              title={t('propertyPanel.control.sendToBackTitle')}
            >
              {t('propertyPanel.control.sendToBack')}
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
  const { t } = useTranslation();
  const states = useEditorStore((s) => s.draftDocument.stateMachine?.states ?? []);
  const nameOf = (id: string) => states.find((st) => st.id === id)?.name ?? id;
  return (
    <Field label="Overrides">
      <select
        className={value ? `${INPUT_CLS} border-amber-500/80 text-amber-100` : INPUT_CLS}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t('propertyPanel.control.baseSettings')}</option>
        {stateIds.map((id) => (
          <option key={id} value={id}>
            {nameOf(id)} ({id})
          </option>
        ))}
      </select>
      {value && (
        <div className="mt-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200">
          {t('propertyPanel.control.overrideBanner', { stateName: nameOf(value) })}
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
  const { t } = useTranslation();
  return <div className="text-[10px] text-slate-500">{t('propertyPanel.control.baseOnlyNotice')}</div>;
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
  const { t } = useTranslation();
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
      <Field label={t('propertyPanel.control.layerGroup')}>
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
      <Field label={t('propertyPanel.control.anchorOrigin')}>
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
        <Field label={t('propertyPanel.control.xRelative')}>
          <BoundNumberInput binder={binder} path="transform.x" fallback={0} />
        </Field>
        <Field label={t('propertyPanel.control.yRelative')}>
          <BoundNumberInput binder={binder} path="transform.y" fallback={0} />
        </Field>
        <Field label={t('propertyPanel.control.radius')}>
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
              {t('propertyPanel.control.fitSafeArea')}
            </button>
          )}
        </Field>
      </div>
      <BoundCheckbox
        binder={binder}
        path="transform.mirrorOnLeftHanded"
        label={t('propertyPanel.control.mirrorOnLeftHanded')}
      />
      {!overrideMode && (
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={Boolean(control.ignoreHudClearance)}
            onChange={(e) => updateControl(control.id, { ignoreHudClearance: e.target.checked })}
          />
          {t('propertyPanel.control.ignoreHudClearance')}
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
  const { t } = useTranslation();
  const isShift = control.type === 'ui_shift_slider';
  return (
    <section className="space-y-2 border-b border-slate-800 pb-3">
      <div className="text-[10px] font-semibold uppercase text-slate-500">{t('propertyPanel.control.appearance')}</div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Shape">
          <BoundSelect binder={binder} path="appearance.shape" fallback="circle" options={SHAPE_OPTIONS} />
        </Field>
        <Field label="Color">
          <BoundColorInput binder={binder} path="appearance.color" fallback="#2563eb" />
        </Field>
        <Field label={isShift ? t('propertyPanel.control.labelShift') : t('propertyPanel.control.label')}>
          <BoundTextInput binder={binder} path="appearance.label" />
        </Field>
        <Field label={isShift ? t('propertyPanel.control.subLabelShift') : t('propertyPanel.control.subLabel')}>
          <BoundTextInput binder={binder} path="appearance.subLabel" />
        </Field>
      </div>
      <Field label={t('propertyPanel.control.annotation')}>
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
  const { t } = useTranslation();
  const updateControl = useEditorStore((s) => s.updateControl);
  const patchBehavior = (patch: NonNullable<ControlNode['behavior']>) =>
    updateControl(control.id, { behavior: { ...(control.behavior ?? {}), ...patch } });
  const actorOptions: BoundOption[] = [
    { value: '', label: t('propertyPanel.control.targetActorDefault') },
    ...actors.map((a) => ({ value: a.id, label: `${a.name} (${a.id})` })),
  ];
  const moveModeOptions: BoundOption[] = [
    { value: '', label: t('propertyPanel.control.moveModes.auto') },
    { value: 'follow_direction', label: t('propertyPanel.control.moveModes.follow_direction') },
    { value: 'move_only', label: t('propertyPanel.control.moveModes.move_only') },
    { value: 'direction_only', label: t('propertyPanel.control.moveModes.direction_only') },
  ];
  const hudKindOptions: BoundOption[] = [
    { value: 'status_bar', label: t('propertyPanel.control.hudKinds.status_bar') },
    { value: 'minimap', label: t('propertyPanel.control.hudKinds.minimap') },
    { value: 'ammo_counter', label: t('propertyPanel.control.hudKinds.ammo_counter') },
    { value: 'timer', label: t('propertyPanel.control.hudKinds.timer') },
    { value: 'custom', label: t('propertyPanel.control.hudKinds.custom') },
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
        <Field label={t('propertyPanel.control.moveMode')}>
          <BoundSelect
            binder={binder}
            path="behavior.moveMode"
            fallback=""
            options={moveModeOptions}
            emptyAsUndefined
          />
        </Field>
      )}
      {control.type === 'ui_slider' && (
        <Field label={t('propertyPanel.control.fullRatio')}>
          <BoundNumberInput binder={binder} path="behavior.fullRatio" fallback={0.75} step="0.05" />
        </Field>
      )}
      {control.type === 'ui_shift_slider' && (
        <Field label={t('propertyPanel.control.switchRatio')}>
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
        <Field label={t('propertyPanel.control.hudKind')}>
          <BoundSelect binder={binder} path="behavior.hudKind" fallback="status_bar" options={hudKindOptions} />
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
export function ControlInspector(props: ControlInspectorProps) {
  const { control, actors, layers } = props;
  const { t } = useTranslation();
  const updateControl = useEditorStore((s) => s.updateControl);
  const overrideEditStateId = useEditorStore((s) => s.overrideEditStateId);
  const currentLayerId = control.layerId ?? layers[0]?.id ?? DEFAULT_LAYER_ID;
  const currentLayer = layers.find((l) => l.id === currentLayerId);
  const overrideStateIds = getOverrideEditableStates(currentLayer);
  const stateId = resolveOverrideTargetStateId(control, layers, overrideEditStateId);
  const binder = createPropertyBinder(control, stateId, updateControl);

  return (
    <div className="space-y-4">
      <NodeIdentityHeader
        kindLabel={t('propertyPanel.control.kindLabel', {
          label: t(CONTROL_TYPE_LABEL_KEYS[control.type]),
          type: control.type,
        })}
        titlePrefix="Control"
        idLabel={t('propertyPanel.control.id')}
        nameLabel={t('propertyPanel.control.name')}
        id={control.id}
        name={control.name}
        onRename={(nextName) => updateControl(control.id, { name: nextName })}
      />

      <LayerTransformSection control={control} binder={binder} layers={layers} overrideStateIds={overrideStateIds} />
      <AppearanceSection control={control} binder={binder} />
      <BehaviorSection control={control} binder={binder} actors={actors} />
      <ControlActionFields control={control} binder={binder} />

      <section className="space-y-2">
        <div className="text-[10px] font-semibold uppercase text-slate-500">Visibility &amp; Overrides</div>
        <div className="rounded border border-slate-800 bg-slate-950/60 px-2 py-1.5 text-[11px] text-slate-400">
          {t('propertyPanel.control.layerVisibilityHint')}
          {currentLayer?.visibleInStates?.length ? (
            <div className="mt-1 font-mono text-[10px] text-sky-300">
              {t('propertyPanel.control.visibleStatesPrefix', { states: currentLayer.visibleInStates.join(', ') })}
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
  const { t } = useTranslation();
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
          {t('propertyPanel.runningNotice')}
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
