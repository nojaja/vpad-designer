import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ControlNode } from '../schema/types.ts';
import { CommitInput } from './CommitInput.tsx';
import { type CommitResult, parseNumberCommit, parseTextCommit } from './commitValue.ts';
import {
  buildControlValuesPatch,
  getStateOverrideValue,
  getValueByPath,
  setStateOverrideValues,
} from './stateOverrideEditing.ts';

export const INPUT_CLS =
  'w-full rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none';

const OVERRIDDEN_CLS =
  'w-full rounded border border-amber-500/80 bg-amber-950/40 px-2 py-1 text-xs text-amber-100 placeholder:text-slate-500 focus:border-amber-300 focus:outline-none';

const INHERIT_VALUE = '__inherit__';

/**
 * 1. 処理名: プロパティ値バインダー型
 * 2. 処理概要: 編集対象（基本設定または指定ステートの上書き）に応じた値の取得・確定処理を提供する
 * 3. 実装理由: 各入力欄が基本設定編集と Overrides 編集を意識せず同じ記述で動作するようにするため
 */
export interface PropertyBinder {
  /** 上書き編集中のステートID（空文字は基本設定） */
  stateId: string;
  /** 基本設定の値 */
  base: (path: string) => unknown;
  /** 上書き値（基本設定編集時は基本設定の値） */
  current: (path: string) => unknown;
  /** 上書き値が設定されているか（基本設定編集時は常に false） */
  isOverridden: (path: string) => boolean;
  /** 値を確定する（undefined は削除／上書き解除） */
  commitMany: (values: Record<string, unknown>) => void;
}

/**
 * 1. 処理名: プロパティ値バインダー生成
 * 2. 処理概要: 対象コントロールと編集ステートから PropertyBinder を生成する
 * 3. 実装理由: 基本設定は通常の値として、ステート選択時は stateOverrides の patch として保存するため
 *
 * @param control 対象コントロール
 * @param stateId 上書き編集ステートID（空文字は基本設定）
 * @param updateControl ストア更新関数
 * @returns PropertyBinder
 */
export function createPropertyBinder(
  control: ControlNode,
  stateId: string,
  updateControl: (id: string, patch: Partial<ControlNode>) => void,
): PropertyBinder {
  const base = (path: string) => getValueByPath(control, path);
  if (!stateId) {
    return {
      stateId,
      base,
      current: base,
      isOverridden: () => false,
      commitMany: (values) => updateControl(control.id, buildControlValuesPatch(control, values)),
    };
  }
  return {
    stateId,
    base,
    current: (path) => getStateOverrideValue(control, stateId, path),
    isOverridden: (path) => getStateOverrideValue(control, stateId, path) !== undefined,
    commitMany: (values) =>
      updateControl(control.id, { stateOverrides: setStateOverrideValues(control, stateId, values) }),
  };
}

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
export function Field(props: FieldProps) {
  return (
    <div className="block">
      <div className="mb-1 block text-[11px] text-slate-400">{props.label}</div>
      {props.children}
    </div>
  );
}

/**
 * 1. 処理名: 表示用文字列化
 * 2. 処理概要: プレースホルダや選択肢ラベル用に値を文字列化する
 * 3. 実装理由: undefined を空文字として扱うため
 *
 * @param value 値
 * @returns 文字列
 */
function toText(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}

/**
 * 1. 処理名: 確定結果反映ヘルパー
 * 2. 処理概要: 入力確定結果に応じて値の設定・削除をバインダーへ反映する（ignore は何もしない）
 * 3. 実装理由: 数値・テキスト入力欄の確定処理を共通化するため
 *
 * @param binder プロパティバインダー
 * @param path ドットパス
 * @param result 確定結果
 * @returns なし
 */
function applyCommitResult<T>(binder: PropertyBinder, path: string, result: CommitResult<T>): void {
  if (result.kind === 'set') binder.commitMany({ [path]: result.value });
  else if (result.kind === 'clear') binder.commitMany({ [path]: undefined });
}

/**
 * 1. 処理名: バインド数値入力プロパティ型
 * 2. 処理概要: バインダー・パス・既定値・正規化・空欄許可などを受け取る
 * 3. 実装理由: BoundNumberInput の引数を型で明示するため
 */
interface BoundNumberInputProps {
  binder: PropertyBinder;
  path: string;
  fallback?: number;
  allowEmpty?: boolean;
  normalize?: (value: number) => number;
  placeholder?: string;
  step?: number | string;
  min?: number;
  max?: number;
}

/**
 * 1. 処理名: バインド数値入力
 * 2. 処理概要: 基本設定時は値を、上書き編集時は上書き値を表示し、基本設定値をプレースホルダに示す数値入力欄
 * 3. 実装理由: フォーカスアウト／Enter 確定と Overrides 編集を数値プロパティ全体で統一するため
 *
 * @param props BoundNumberInputProps
 * @returns JSX要素
 */
export function BoundNumberInput(props: BoundNumberInputProps) {
  const { binder, path, fallback, allowEmpty, normalize, placeholder, step, min, max } = props;
  const overrideMode = Boolean(binder.stateId);
  const baseValue = binder.base(path) ?? fallback;
  const shown = overrideMode ? binder.current(path) : (binder.base(path) ?? (allowEmpty ? undefined : fallback));
  return (
    <CommitInput
      type="number"
      step={step}
      min={min}
      max={max}
      className={binder.isOverridden(path) ? OVERRIDDEN_CLS : INPUT_CLS}
      value={toText(shown)}
      placeholder={overrideMode ? toText(baseValue) : placeholder}
      onCommit={(raw) =>
        applyCommitResult(binder, path, parseNumberCommit(raw, { overrideMode, allowEmpty, normalize }))
      }
    />
  );
}

/**
 * 1. 処理名: バインドテキスト入力プロパティ型
 * 2. 処理概要: バインダーとパスを受け取る
 * 3. 実装理由: BoundTextInput の引数を型で明示するため
 */
interface BoundTextInputProps {
  binder: PropertyBinder;
  path: string;
}

/**
 * 1. 処理名: バインドテキスト入力
 * 2. 処理概要: 基本設定時は値を、上書き編集時は上書き値を表示し、基本設定値をプレースホルダに示すテキスト入力欄
 * 3. 実装理由: ラベル・注釈などの文字列プロパティを確定時のみ反映し Overrides 編集にも対応させるため
 *
 * @param props BoundTextInputProps
 * @returns JSX要素
 */
export function BoundTextInput(props: BoundTextInputProps) {
  const { binder, path } = props;
  const overrideMode = Boolean(binder.stateId);
  return (
    <CommitInput
      className={binder.isOverridden(path) ? OVERRIDDEN_CLS : INPUT_CLS}
      value={toText(binder.current(path))}
      placeholder={overrideMode ? toText(binder.base(path)) : undefined}
      onCommit={(raw) => applyCommitResult(binder, path, parseTextCommit(raw, overrideMode))}
    />
  );
}

/**
 * 1. 処理名: バインド選択肢型
 * 2. 処理概要: select の値とラベルを保持する
 * 3. 実装理由: BoundSelect の選択肢を型で明示するため
 */
export interface BoundOption {
  value: string;
  label: string;
}

/**
 * 1. 処理名: バインド選択入力プロパティ型
 * 2. 処理概要: バインダー・パス・既定値・選択肢・空値の扱いを受け取る
 * 3. 実装理由: BoundSelect の引数を型で明示するため
 */
interface BoundSelectProps {
  binder: PropertyBinder;
  path: string;
  fallback: string;
  options: BoundOption[];
  /** '' を選択したとき値を削除（undefined）として保存する */
  emptyAsUndefined?: boolean;
}

/**
 * 1. 処理名: バインド選択入力
 * 2. 処理概要: 上書き編集時は先頭に「基本設定を使用」を追加し、未選択時は基本設定へ委ねる select
 * 3. 実装理由: 列挙型プロパティでも基本設定値を明示しつつステート別上書きを編集できるようにするため
 *
 * @param props BoundSelectProps
 * @returns JSX要素
 */
export function BoundSelect(props: BoundSelectProps) {
  const { binder, path, fallback, options, emptyAsUndefined } = props;
  const { t } = useTranslation();
  const overrideMode = Boolean(binder.stateId);
  const baseValue = toText(binder.base(path)) || fallback;
  const baseLabel = options.find((o) => o.value === baseValue)?.label ?? baseValue;
  const value = overrideMode ? toText(binder.current(path)) || INHERIT_VALUE : baseValue;
  return (
    <select
      className={binder.isOverridden(path) ? OVERRIDDEN_CLS : INPUT_CLS}
      value={value}
      onChange={(e) => {
        const next = e.target.value;
        if (next === INHERIT_VALUE) binder.commitMany({ [path]: undefined });
        else binder.commitMany({ [path]: emptyAsUndefined && next === '' ? undefined : next });
      }}
    >
      {overrideMode && <option value={INHERIT_VALUE}>{t('boundFields.useBaseWithLabel', { baseLabel })}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/**
 * 1. 処理名: バインド真偽値入力プロパティ型
 * 2. 処理概要: バインダー・パス・ラベルを受け取る
 * 3. 実装理由: BoundCheckbox の引数を型で明示するため
 */
interface BoundCheckboxProps {
  binder: PropertyBinder;
  path: string;
  label: string;
}

/**
 * 1. 処理名: バインド真偽値入力
 * 2. 処理概要: 基本設定時はチェックボックス、上書き編集時は「基本設定を使用 / ON / OFF」の select を表示する
 * 3. 実装理由: 真偽値プロパティでも未入力（基本設定に従う）状態を表現できるようにするため
 *
 * @param props BoundCheckboxProps
 * @returns JSX要素
 */
export function BoundCheckbox(props: BoundCheckboxProps) {
  const { binder, path, label } = props;
  const { t } = useTranslation();
  if (!binder.stateId) {
    return (
      <label className="flex items-center gap-1.5 text-xs text-slate-300">
        <input
          type="checkbox"
          checked={Boolean(binder.base(path))}
          onChange={(e) => binder.commitMany({ [path]: e.target.checked })}
        />
        {label}
      </label>
    );
  }
  const current = binder.current(path);
  const value = current === undefined ? INHERIT_VALUE : String(Boolean(current));
  return (
    <Field label={label}>
      <select
        className={binder.isOverridden(path) ? OVERRIDDEN_CLS : INPUT_CLS}
        value={value}
        onChange={(e) =>
          binder.commitMany({ [path]: e.target.value === INHERIT_VALUE ? undefined : e.target.value === 'true' })
        }
      >
        <option value={INHERIT_VALUE}>
          {t('boundFields.useBaseWithBool', { state: binder.base(path) ? t('common.on') : t('common.off') })}
        </option>
        <option value="true">{t('common.on')}</option>
        <option value="false">{t('common.off')}</option>
      </select>
    </Field>
  );
}

/**
 * 1. 処理名: バインド色入力プロパティ型
 * 2. 処理概要: バインダー・パス・既定色を受け取る
 * 3. 実装理由: BoundColorInput の引数を型で明示するため
 */
interface BoundColorInputProps {
  binder: PropertyBinder;
  path: string;
  fallback: string;
}

/**
 * 1. 処理名: バインド色入力
 * 2. 処理概要: 色を選択し、上書き編集中で上書き済みの場合は基本設定へ戻すボタンを表示する
 * 3. 実装理由: アクセント色もステート別に上書き・解除できるようにするため
 *
 * @param props BoundColorInputProps
 * @returns JSX要素
 */
export function BoundColorInput(props: BoundColorInputProps) {
  const { binder, path, fallback } = props;
  const { t } = useTranslation();
  const overridden = binder.isOverridden(path);
  const shown = toText(binder.current(path)) || toText(binder.base(path)) || fallback;
  return (
    <div className="flex items-center gap-1">
      <input
        type="color"
        className={`h-7 w-full rounded border bg-slate-800 ${overridden ? 'border-amber-500' : 'border-slate-700'}`}
        value={shown}
        onChange={(e) => binder.commitMany({ [path]: e.target.value })}
      />
      {overridden && (
        <button
          type="button"
          title={t('boundFields.resetColorTitle')}
          onClick={() => binder.commitMany({ [path]: undefined })}
          className="shrink-0 rounded border border-slate-700 bg-slate-800 px-1.5 py-1 text-[10px] text-slate-300 hover:text-white"
        >
          {t('boundFields.clearOverride')}
        </button>
      )}
    </div>
  );
}
