/**
 * 1. 処理名: デバイスプリセット翻訳キー型
 * 2. 処理概要: DEVICE_PRESETS の各プリセットIDに対応する翻訳キーを定義する
 * 3. 実装理由: 動的キー組み立てを使わず型安全にプリセット名を翻訳するため
 */
export type PresetLabelKey =
  | 'presets.portrait-standard'
  | 'presets.landscape-standard'
  | 'presets.landscape-wide'
  | 'presets.tablet-landscape';

/**
 * 1. 処理名: デバイスプリセット翻訳キーマップ
 * 2. 処理概要: プリセットIDから翻訳辞書キーへのマッピングを提供する
 * 3. 実装理由: CanvasViewport と PropertyPanel の双方で重複なく同じ翻訳キーを参照するため
 */
export const PRESET_LABEL_KEYS: Record<string, PresetLabelKey> = {
  'portrait-standard': 'presets.portrait-standard',
  'landscape-standard': 'presets.landscape-standard',
  'landscape-wide': 'presets.landscape-wide',
  'tablet-landscape': 'presets.tablet-landscape',
};
