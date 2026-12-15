import type { ParseKeys } from 'i18next';
import type { i18n } from '../i18n/index.ts';
import type { ActionType, ControlType } from '../schema/types.ts';

/**
 * 1. 処理名: ウィジェット標準挙動仕様型
 * 2. 処理概要: コントロール種別ごとの表示名と標準挙動ルール配列を保持する
 * 3. 実装理由: 第4章へ使用中ウィジェット種別の標準挙動リファレンスをデータ駆動で出力するため
 */
export interface WidgetBehaviorSpec {
  title: string;
  rules: readonly string[];
}

/**
 * 1. 処理名: アクションI/O仕様型
 * 2. 処理概要: アクションコマンドの発火タイミング・ペイロード型/値域・備考を保持する
 * 3. 実装理由: 第5章でゲーム側実装者が迷わずI/Fを実装できるテーブルを生成するため
 */
export interface ActionIOSpec {
  timing: string;
  payload: string;
  notes: string;
}

/**
 * 1. 処理名: 翻訳関数型
 * 2. 処理概要: i18next の型付き t 関数シグネチャを表現する
 * 3. 実装理由: specExporter から渡される固定ロケール翻訳関数と型を一致させるため
 */
export type SpecTranslator = typeof i18n.t;

/**
 * 1. 処理名: ウィジェットルールキー定義型
 * 2. 処理概要: ウィジェット種別ごとのタイトル翻訳キーとルール翻訳キー配列を保持する
 * 3. 実装理由: 動的文字列結合に頼らず TypeScript の辞書キー型検証を通すため
 */
interface WidgetKeySpec {
  titleKey: `spec.widgets.${ControlType}.title`;
  ruleKeys: ReadonlyArray<ParseKeys<'translation'>>;
}

const WIDGET_KEY_MAP: Record<ControlType, WidgetKeySpec> = {
  ui_move_stick: {
    titleKey: 'spec.widgets.ui_move_stick.title',
    ruleKeys: [
      'spec.widgets.ui_move_stick.rules.0',
      'spec.widgets.ui_move_stick.rules.1',
      'spec.widgets.ui_move_stick.rules.2',
      'spec.widgets.ui_move_stick.rules.3',
      'spec.widgets.ui_move_stick.rules.4',
      'spec.widgets.ui_move_stick.rules.5',
    ],
  },
  ui_aim_stick: {
    titleKey: 'spec.widgets.ui_aim_stick.title',
    ruleKeys: [
      'spec.widgets.ui_aim_stick.rules.0',
      'spec.widgets.ui_aim_stick.rules.1',
      'spec.widgets.ui_aim_stick.rules.2',
      'spec.widgets.ui_aim_stick.rules.3',
      'spec.widgets.ui_aim_stick.rules.4',
    ],
  },
  ui_button: {
    titleKey: 'spec.widgets.ui_button.title',
    ruleKeys: [
      'spec.widgets.ui_button.rules.0',
      'spec.widgets.ui_button.rules.1',
      'spec.widgets.ui_button.rules.2',
      'spec.widgets.ui_button.rules.3',
      'spec.widgets.ui_button.rules.4',
      'spec.widgets.ui_button.rules.5',
    ],
  },
  ui_slider: {
    titleKey: 'spec.widgets.ui_slider.title',
    ruleKeys: ['spec.widgets.ui_slider.rules.0', 'spec.widgets.ui_slider.rules.1', 'spec.widgets.ui_slider.rules.2'],
  },
  ui_shift_slider: {
    titleKey: 'spec.widgets.ui_shift_slider.title',
    ruleKeys: [
      'spec.widgets.ui_shift_slider.rules.0',
      'spec.widgets.ui_shift_slider.rules.1',
      'spec.widgets.ui_shift_slider.rules.2',
      'spec.widgets.ui_shift_slider.rules.3',
      'spec.widgets.ui_shift_slider.rules.4',
    ],
  },
  ui_gesture_zone: {
    titleKey: 'spec.widgets.ui_gesture_zone.title',
    ruleKeys: ['spec.widgets.ui_gesture_zone.rules.0'],
  },
  ui_cancel_zone: {
    titleKey: 'spec.widgets.ui_cancel_zone.title',
    ruleKeys: ['spec.widgets.ui_cancel_zone.rules.0'],
  },
  ui_menu_button: {
    titleKey: 'spec.widgets.ui_menu_button.title',
    ruleKeys: [
      'spec.widgets.ui_menu_button.rules.0',
      'spec.widgets.ui_menu_button.rules.1',
      'spec.widgets.ui_menu_button.rules.2',
    ],
  },
  ui_inventory_slots: {
    titleKey: 'spec.widgets.ui_inventory_slots.title',
    ruleKeys: [
      'spec.widgets.ui_inventory_slots.rules.0',
      'spec.widgets.ui_inventory_slots.rules.1',
      'spec.widgets.ui_inventory_slots.rules.2',
      'spec.widgets.ui_inventory_slots.rules.3',
      'spec.widgets.ui_inventory_slots.rules.4',
      'spec.widgets.ui_inventory_slots.rules.5',
    ],
  },
  ui_hud: {
    titleKey: 'spec.widgets.ui_hud.title',
    ruleKeys: ['spec.widgets.ui_hud.rules.0'],
  },
};

/**
 * 1. 処理名: ウィジェット標準挙動仕様取得
 * 2. 処理概要: 指定されたコントロール種別の標準挙動仕様を現在の翻訳関数で解決して返す
 * 3. 実装理由: 設計書の第4章ウィジェット仕様を英語・日本語の両方で出力可能にするため
 *
 * @param type コントロール種別
 * @param t 翻訳関数
 * @returns 翻訳済み WidgetBehaviorSpec
 */
export function getWidgetBehaviorSpec(type: ControlType, t: SpecTranslator): WidgetBehaviorSpec {
  const entry = WIDGET_KEY_MAP[type];
  return {
    title: t(entry.titleKey),
    rules: entry.ruleKeys.map((key) => t(key)),
  };
}

/**
 * 1. 処理名: アクションI/O仕様取得
 * 2. 処理概要: 指定されたアクション種別の発火タイミング・ペイロード・備考を現在の翻訳関数で解決して返す
 * 3. 実装理由: 設計書の第5章アクションI/F表を英語・日本語の両方で出力可能にするため
 *
 * @param actionType アクション種別
 * @param t 翻訳関数
 * @returns 翻訳済み ActionIOSpec
 */
export function getActionIOSpec(actionType: ActionType, t: SpecTranslator): ActionIOSpec {
  const timingKey = `spec.actions.${actionType}.timing` as `spec.actions.${ActionType}.timing`;
  const payloadKey = `spec.actions.${actionType}.payload` as `spec.actions.${ActionType}.payload`;
  const notesKey = `spec.actions.${actionType}.notes` as `spec.actions.${ActionType}.notes`;
  return {
    timing: t(timingKey),
    payload: t(payloadKey),
    notes: t(notesKey),
  };
}
