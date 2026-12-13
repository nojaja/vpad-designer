import type { ReactNode } from 'react';
import { DEVICE_PRESETS } from '../schema/presets.ts';
import type {
  ActionTrigger,
  ActionType,
  ActorNode,
  ActorType,
  ControlLayer,
  ControlNode,
  ControlType,
} from '../schema/types.ts';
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
  ui_gesture_zone: '全面ジェスチャー領域',
  ui_cancel_zone: 'キャンセル領域',
  ui_menu_button: 'オプションメニューボタン',
};

const ACTION_TYPES: ActionType[] = [
  'move',
  'move_or_steer',
  'steer_button',
  'gas_button',
  'reverse_button',
  'analog_throttle',
  'brake',
  'handbrake',
  'dash_roll',
  'jump',
  'toggle_vehicle',
  'fire_auto',
  'fire_manual',
  'fire_spread',
  'fire_aoe',
  'melee_combo',
  'charge_shot',
  'ult_burst',
  'rotate_vision',
  'reload',
  'heal',
  'toggle_stealth',
  'scan_vision',
  'turbo_dual',
  'cycle_weapon',
  'horn',
  'swap_character',
  'interact_or_attack',
  'interact_nearest',
  'gather_or_attack',
  'toggle_auto',
  'toggle_build_mode',
  'select_building',
  'place_building',
  'toggle_pause',
  'open_options_menu',
  'toggle_state',
  'set_state',
  'cycle_state',
];

const ACTION_TRIGGERS: ActionTrigger[] = ['onPress', 'onHold', 'onRelease', 'onTap'];

const INPUT_CLS =
  'w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-100 focus:border-blue-500 focus:outline-none';

/**
 * 1. 処理名: Field プロパティ型
 * 2. 処理概要: フォームラベル文字列と子要素を定義する
 * 3. 実装理由: JSDocパラメータ検証を簡潔に保つため
 */
interface FieldProps {
  label: string;
  children: ReactNode;
}

/**
 * 1. 処理名: ラベル付きフィールドラッパー
 * 2. 処理概要: ラベル文字列と入力コントロールを縦積みで配置する
 * 3. 実装理由: フォーム記述を簡潔にしつつ Biome a11y 警告を回避するため
 *
 * @param props ラベル文字列と子要素
 * @returns JSX要素
 */
function Field(props: FieldProps) {
  return (
    <div className="block">
      <div className="mb-1 block text-[11px] text-slate-400">{props.label}</div>
      {props.children}
    </div>
  );
}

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

  const toggleOrientation = () => {
    const nextOrientation = canvas.orientation === 'portrait' ? 'landscape' : 'portrait';
    updateCanvas({ orientation: nextOrientation, width: canvas.height, height: canvas.width });
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-2 text-xs font-semibold text-slate-200">Canvas / Device Frame</h3>
        <button
          type="button"
          onClick={toggleOrientation}
          className="mb-2 w-full rounded border border-slate-700 bg-slate-800 py-1.5 text-xs font-medium text-sky-300 hover:bg-slate-700"
        >
          向き切替: {canvas.orientation === 'portrait' ? '縦持ち (Portrait)' : '横持ち (Landscape)'}
        </button>

        <label className="mb-2 flex items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={canvas.allowOrientationSwitch !== false}
            onChange={(e) => updateCanvas({ allowOrientationSwitch: e.target.checked })}
          />
          <span>クライアント側での縦横切り替えを許可</span>
        </label>

        <Field label="端末プリセット">
          <select
            className={INPUT_CLS}
            value=""
            onChange={(e) => {
              const preset = DEVICE_PRESETS.find((p) => p.id === e.target.value);
              if (preset) updateCanvas({ orientation: preset.orientation, width: preset.width, height: preset.height });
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
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Width (px)">
          <input
            type="number"
            className={INPUT_CLS}
            value={canvas.width}
            onChange={(e) => updateCanvas({ width: Math.max(200, Number(e.target.value) || 390) })}
          />
        </Field>
        <Field label="Height (px)">
          <input
            type="number"
            className={INPUT_CLS}
            value={canvas.height}
            onChange={(e) => updateCanvas({ height: Math.max(200, Number(e.target.value) || 440) })}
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
 * 1. 処理名: ダミーアクターインスペクタ
 * 2. 処理概要: 選択中の ActorNode の座標・角度・速度・HP・オート攻撃モード等を編集する
 * 3. 実装理由: フィールド上のターゲットやプレイヤーの検証条件を直接変更できるようにするため
 *
 * @param props 選択中アクターを含むプロパティ
 * @returns JSX要素
 */
function ActorInspector(props: ActorInspectorProps) {
  const { actor } = props;
  const updateActor = useEditorStore((s) => s.updateActor);

  return (
    <div className="space-y-3">
      <div className="rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-semibold text-sky-300">
        種類: {ACTOR_TYPE_LABELS[actor.type]} ({actor.type})
      </div>
      <h3 className="text-xs font-semibold text-slate-200">Actor: {actor.name}</h3>
      <Field label="名前">
        <input
          className={INPUT_CLS}
          value={actor.name}
          onChange={(e) => updateActor(actor.id, { name: e.target.value })}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="X">
          <input
            type="number"
            className={INPUT_CLS}
            value={actor.x}
            onChange={(e) => updateActor(actor.id, { x: Number(e.target.value) })}
          />
        </Field>
        <Field label="Y">
          <input
            type="number"
            className={INPUT_CLS}
            value={actor.y}
            onChange={(e) => updateActor(actor.id, { y: Number(e.target.value) })}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Speed">
          <input
            type="number"
            className={INPUT_CLS}
            value={actor.props.speed ?? 180}
            onChange={(e) => updateActor(actor.id, { props: { ...actor.props, speed: Number(e.target.value) } })}
          />
        </Field>
        <Field label="Max HP">
          <input
            type="number"
            className={INPUT_CLS}
            value={actor.props.maxHp ?? 100}
            onChange={(e) => updateActor(actor.id, { props: { ...actor.props, maxHp: Number(e.target.value) } })}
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
}

/**
 * 1. 処理名: コントローラUI部品インスペクタ
 * 2. 処理概要: Transform / Appearance / Behavior / Actions / visibleWhen / stateOverrides を直接編集する
 * 3. 実装理由: 全12種サンプルの改造や独自コントローラー設計をノーコードで行うため
 *
 * @param props 選択中コントロールとアクター一覧を含むプロパティ
 * @returns JSX要素
 */
function ControlInspector(props: ControlInspectorProps) {
  const { control, actors } = props;
  const updateControl = useEditorStore((s) => s.updateControl);
  const changeControlLayer = useEditorStore((s) => s.changeControlLayer);
  const t = control.transform;
  const app = control.appearance;
  const beh = control.behavior ?? {};

  const patchTransform = (patch: Partial<ControlNode['transform']>) =>
    updateControl(control.id, { transform: { ...t, ...patch } });
  const patchAppearance = (patch: Partial<ControlNode['appearance']>) =>
    updateControl(control.id, { appearance: { ...app, ...patch } });
  const patchBehavior = (patch: NonNullable<ControlNode['behavior']>) =>
    updateControl(control.id, { behavior: { ...beh, ...patch } });

  return (
    <div className="space-y-4">
      <div className="rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-semibold text-sky-300">
        種類: {CONTROL_TYPE_LABELS[control.type]} ({control.type})
      </div>
      <h3 className="text-xs font-semibold text-slate-200">Control: {control.name}</h3>

      <section className="space-y-2 border-b border-slate-800 pb-3">
        <div className="text-[10px] font-semibold uppercase text-slate-500">Layer &amp; Transform</div>
        <Field label="所属レイヤー（配置起点）">
          <select
            className={INPUT_CLS}
            value={control.layer ?? 'left'}
            onChange={(e) => changeControlLayer(control.id, e.target.value as ControlLayer)}
          >
            <option value="left">左側レイヤー (左下起点)</option>
            <option value="center">中央レイヤー (中央下起点)</option>
            <option value="right">右側レイヤー (右下起点)</option>
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="X (起点相対)">
            <input
              type="number"
              className={INPUT_CLS}
              value={t.x}
              onChange={(e) => patchTransform({ x: Number(e.target.value) })}
            />
          </Field>
          <Field label="Y (起点相対)">
            <input
              type="number"
              className={INPUT_CLS}
              value={t.y}
              onChange={(e) => patchTransform({ y: Number(e.target.value) })}
            />
          </Field>
          <Field label="R (半径)">
            <input
              type="number"
              className={INPUT_CLS}
              value={t.r ?? 34}
              onChange={(e) => patchTransform({ r: Number(e.target.value) })}
            />
          </Field>
          <Field label="W / H">
            <div className="flex gap-1">
              <input
                type="number"
                className={INPUT_CLS}
                value={t.w ?? ''}
                placeholder="W"
                onChange={(e) => patchTransform({ w: Number(e.target.value) || undefined })}
              />
              <input
                type="number"
                className={INPUT_CLS}
                value={t.h ?? ''}
                placeholder="H"
                onChange={(e) => patchTransform({ h: Number(e.target.value) || undefined })}
              />
            </div>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={Boolean(t.mirrorOnLeftHanded)}
            onChange={(e) => patchTransform({ mirrorOnLeftHanded: e.target.checked })}
          />
          Mirror on Left-Handed (左利き反転)
        </label>
      </section>

      <section className="space-y-2 border-b border-slate-800 pb-3">
        <div className="text-[10px] font-semibold uppercase text-slate-500">Appearance</div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Shape">
            <select
              className={INPUT_CLS}
              value={app.shape ?? 'circle'}
              onChange={(e) => patchAppearance({ shape: e.target.value as ControlNode['appearance']['shape'] })}
            >
              <option value="circle">circle</option>
              <option value="rect">rect</option>
              <option value="pill">pill</option>
            </select>
          </Field>
          <Field label="Color">
            <input
              type="color"
              className="h-7 w-full rounded border border-slate-700 bg-slate-800"
              value={app.color ?? '#2563eb'}
              onChange={(e) => patchAppearance({ color: e.target.value })}
            />
          </Field>
          <Field label="Label">
            <input
              className={INPUT_CLS}
              value={app.label}
              onChange={(e) => patchAppearance({ label: e.target.value })}
            />
          </Field>
          <Field label="SubLabel">
            <input
              className={INPUT_CLS}
              value={app.subLabel ?? ''}
              onChange={(e) => patchAppearance({ subLabel: e.target.value })}
            />
          </Field>
        </div>
        <Field label="Annotation (設計注釈)">
          <input
            className={INPUT_CLS}
            value={app.annotation ?? ''}
            onChange={(e) => patchAppearance({ annotation: e.target.value })}
          />
        </Field>
      </section>

      <section className="space-y-2 border-b border-slate-800 pb-3">
        <div className="text-[10px] font-semibold uppercase text-slate-500">Behavior &amp; Binding</div>
        <Field label="Target Actor">
          <select
            className={INPUT_CLS}
            value={control.targetActorId ?? ''}
            onChange={(e) => updateControl(control.id, { targetActorId: e.target.value || undefined })}
          >
            <option value="">(未指定 / デフォルトPlayer)</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.id})
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={Boolean(beh.floating)}
              onChange={(e) => patchBehavior({ floating: e.target.checked })}
            />
            Floating
          </label>
          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={Boolean(beh.holdable)}
              onChange={(e) => patchBehavior({ holdable: e.target.checked })}
            />
            Holdable
          </label>
        </div>
        {control.type === 'ui_slider' && (
          <Field label="Full Ratio (例: 0.75)">
            <input
              type="number"
              step="0.05"
              className={INPUT_CLS}
              value={beh.fullRatio ?? 0.75}
              onChange={(e) => patchBehavior({ fullRatio: Number(e.target.value) })}
            />
          </Field>
        )}
      </section>

      <section className="space-y-2 border-b border-slate-800 pb-3">
        <div className="text-[10px] font-semibold uppercase text-slate-500">Actions</div>
        {ACTION_TRIGGERS.map((trigger) => (
          <Field key={trigger} label={trigger}>
            <select
              className={INPUT_CLS}
              value={control.actions[trigger]?.type ?? ''}
              onChange={(e) => {
                const nextActions = { ...control.actions };
                if (e.target.value) {
                  nextActions[trigger] = { type: e.target.value as ActionType };
                } else {
                  delete nextActions[trigger];
                }
                updateControl(control.id, { actions: nextActions });
              }}
            >
              <option value="">(なし)</option>
              {ACTION_TYPES.map((at) => (
                <option key={at} value={at}>
                  {at}
                </option>
              ))}
            </select>
          </Field>
        ))}
      </section>

      <section className="space-y-2">
        <div className="text-[10px] font-semibold uppercase text-slate-500">Visibility &amp; Overrides</div>
        <Field label="Visible When (条件式)">
          <input
            className={`${INPUT_CLS} font-mono`}
            placeholder="例: !state.inVehicle"
            value={control.visibleWhen ?? ''}
            onChange={(e) => updateControl(control.id, { visibleWhen: e.target.value || undefined })}
          />
        </Field>
        <Field label="State Overrides (JSON)">
          <textarea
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

  const selectedActor = selection.kind === 'actor' ? actors.find((a) => a.id === selection.ids[0]) : undefined;
  const selectedControl = selection.kind === 'control' ? controls.find((c) => c.id === selection.ids[0]) : undefined;

  return (
    <aside className="w-76 shrink-0 overflow-y-auto border-l border-slate-800 bg-slate-900/95 p-3 text-xs">
      {isRunning ? (
        <div className="rounded border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200">
          実行モード中です。「■ 停止」を押すと編集プロパティへ復帰します。
        </div>
      ) : selectedControl ? (
        <ControlInspector key={selectedControl.id} control={selectedControl} actors={actors} />
      ) : selectedActor ? (
        <ActorInspector key={selectedActor.id} actor={selectedActor} />
      ) : (
        <CanvasInspector />
      )}
    </aside>
  );
}
