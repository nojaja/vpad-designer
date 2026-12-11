/**
 * 1. 処理名: サンプル一覧エントリ型
 * 2. 処理概要: ツールバーの「サンプルから開く」メニューに表示する12種サンプルのメタ情報を定義する
 * 3. 実装理由: ファイル名と表示名を型安全に一覧管理するため
 */
export interface SampleCatalogItem {
  file: string;
  label: string;
}

/**
 * 1. 処理名: 図鑑互換12種サンプルカタログ
 * 2. 処理概要: public/samples/ に同梱された全12パターンのファイル名と汎用パターン名称を定義する
 * 3. 実装理由: 商用ゲーム名を排除した汎用名称で「開く」メニューから即時ロードできるようにするため
 */
export const SAMPLE_CATALOG: readonly SampleCatalogItem[] = [
  { file: '01-onehand-floating.vpad.json', label: '01. ワンハンド・フローティング型' },
  { file: '02-fullscreen-gesture.vpad.json', label: '02. 全面ジェスチャー＋下部スキルバー型' },
  { file: '03-skill-stick.vpad.json', label: '03. ツインスティック＋スキル・スティック型' },
  { file: '04-moba-arc.vpad.json', label: '04. 扇状（アーク）配列型' },
  { file: '05-twinstick-tactical.vpad.json', label: '05. ツインスティック＋戦術ボタン型' },
  { file: '06-vision-autofire.vpad.json', label: '06. 視界方向エイム＋自動射撃型' },
  { file: '07-context-dual.vpad.json', label: '07. オート照準＋コンテキスト兼用型' },
  { file: '08-high-density-4btn.vpad.json', label: '08. 高密度4ボタン＋条件出現型' },
  { file: '09-turbo-squad.vpad.json', label: '09. 二役ターボ＋単一呪文型' },
  { file: '10-survival-build-layer.vpad.json', label: '10. サバイバル採集＋建築レイヤー型' },
  { file: '11-vehicle-context-switch.vpad.json', label: '11. 乗降コンテキスト一括切替型' },
  { file: '12-gamepad-throttle.vpad.json', label: '12. ゲームパッド配色＋アナログスロットル型' },
];
