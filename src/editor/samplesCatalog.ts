/**
 * 1. 処理名: サンプル翻訳キー型
 * 2. 処理概要: 図鑑互換12種サンプルの翻訳辞書キーを列挙する
 * 3. 実装理由: 動的文字列結合を使わず TypeScript の型チェックを有効にするため
 */
export type SampleLabelKey =
  | 'samples.01-onehand-floating.vpad.json'
  | 'samples.02-fullscreen-gesture.vpad.json'
  | 'samples.03-skill-stick.vpad.json'
  | 'samples.04-moba-arc.vpad.json'
  | 'samples.05-twinstick-tactical.vpad.json'
  | 'samples.06-vision-autofire.vpad.json'
  | 'samples.07-context-dual.vpad.json'
  | 'samples.08-high-density-4btn.vpad.json'
  | 'samples.09-turbo-squad.vpad.json'
  | 'samples.10-survival-build-layer.vpad.json'
  | 'samples.11-vehicle-context-switch.vpad.json'
  | 'samples.12-gamepad-throttle.vpad.json';

/**
 * 1. 処理名: サンプル一覧エントリ型
 * 2. 処理概要: ツールバーの「サンプルから開く」メニューに表示する12種サンプルのメタ情報を定義する
 * 3. 実装理由: ファイル名と翻訳キーを型安全に一覧管理するため
 */
export interface SampleCatalogItem {
  file: string;
  labelKey: SampleLabelKey;
}

/**
 * 1. 処理名: 図鑑互換12種サンプルカタログ
 * 2. 処理概要: public/samples/ に同梱された全12パターンのファイル名と翻訳キーを定義する
 * 3. 実装理由: 商用ゲーム名を排除した汎用名称で「開く」メニューから即時ロードできるようにするため
 */
export const SAMPLE_CATALOG: readonly SampleCatalogItem[] = [
  { file: '01-onehand-floating.vpad.json', labelKey: 'samples.01-onehand-floating.vpad.json' },
  { file: '02-fullscreen-gesture.vpad.json', labelKey: 'samples.02-fullscreen-gesture.vpad.json' },
  { file: '03-skill-stick.vpad.json', labelKey: 'samples.03-skill-stick.vpad.json' },
  { file: '04-moba-arc.vpad.json', labelKey: 'samples.04-moba-arc.vpad.json' },
  { file: '05-twinstick-tactical.vpad.json', labelKey: 'samples.05-twinstick-tactical.vpad.json' },
  { file: '06-vision-autofire.vpad.json', labelKey: 'samples.06-vision-autofire.vpad.json' },
  { file: '07-context-dual.vpad.json', labelKey: 'samples.07-context-dual.vpad.json' },
  { file: '08-high-density-4btn.vpad.json', labelKey: 'samples.08-high-density-4btn.vpad.json' },
  { file: '09-turbo-squad.vpad.json', labelKey: 'samples.09-turbo-squad.vpad.json' },
  { file: '10-survival-build-layer.vpad.json', labelKey: 'samples.10-survival-build-layer.vpad.json' },
  { file: '11-vehicle-context-switch.vpad.json', labelKey: 'samples.11-vehicle-context-switch.vpad.json' },
  { file: '12-gamepad-throttle.vpad.json', labelKey: 'samples.12-gamepad-throttle.vpad.json' },
];
