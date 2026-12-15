import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { i18n } from '../../src/i18n/index.ts';
import { generateDesignSpecMarkdown } from '../../src/io/specExporter.ts';
import { createEmptyProject } from '../../src/schema/presets.ts';
import type { VPadProject } from '../../src/schema/types.ts';

const CH1_HEADING = '## 1. 概要・キャンバス・座標規約';
const CH3_HEADING = '## 3. UI部品インベントリ';
const CH4_HEADING = '## 4. ランタイム評価パイプラインと操作規約';
const CH5_HEADING = '## 5. ゲーム側インターフェース要件（I/F契約）';
const CH6_HEADING = '## 6. 受け入れテスト観点';
const STATE_IN_VEHICLE = 'state.inVehicle';
const APPENDIX_JSON_HEADING_WITH_ACTORS = '## 8. 付録B（.vpad.json）';
const APPENDIX_JSON_HEADING_NO_ACTORS = '## 7. 付録（.vpad.json）';
const APPENDIX_ACTORS_HEADING = '## 7. 付録A: 設計ツール用プレビュー／シミュレータ設定（参考）';

/**
 * 1. 処理名: テスト用複雑プロジェクト生成ヘルパー
 * 2. 処理概要: 3レイヤー配置・条件式・状態上書き・スライダー・ジェスチャー・近接条件を含む検証用プロジェクトを返す
 * 3. 実装理由: specExporter の全セクション抽出ロジックを網羅的にテストするため
 *
 * @returns テスト用 VPadProject
 */
function createRichTestProject(): VPadProject {
  const base = createEmptyProject();
  return {
    ...base,
    meta: {
      id: 'rich-spec-test',
      name: 'リッチテスト設計',
      description: '座標変換・状態遷移・近接変容・スライダーを含む検証用データ',
      author: 'QA Team',
      tags: ['action', 'vehicle'],
    },
    canvas: {
      orientation: 'landscape',
      allowOrientationSwitch: false,
      width: 760,
      height: 440,
      safeArea: { top: 8, right: 24, bottom: 16, left: 24 },
      hudClearanceZones: [{ x: 180, y: 8, w: 400, h: 48 }],
    },
    initialState: {
      inVehicle: false,
      leftHanded: false,
    },
    actors: [
      {
        id: 'player_1',
        type: 'actor_player',
        name: '自機',
        x: 380,
        y: 220,
        angle: 0,
        props: { speed: 200, maxHp: 100, autoAttackMode: 'in_vision_cone' },
      },
      {
        id: 'chest_1',
        type: 'actor_chest',
        name: '宝箱',
        x: 450,
        y: 220,
        props: {},
      },
    ],
    controls: [
      {
        id: 'stick_move',
        type: 'ui_move_stick',
        name: '移動スティック',
        layer: 'left',
        targetActorId: 'player_1',
        zIndex: 10,
        transform: { x: 110, y: -110, r: 54, knobR: 22, mirrorOnLeftHanded: true },
        appearance: { shape: 'circle', label: 'MOVE', annotation: '左手親指用の基準スティック' },
        behavior: { floating: true, deadzone: 0.14 },
        actions: { onMove: { type: 'move_or_steer' } },
      },
      {
        id: 'btn_action',
        type: 'ui_button',
        name: 'メインボタン',
        layer: 'right',
        targetActorId: 'player_1',
        zIndex: 20,
        visibleWhen: '!state.inVehicle',
        transform: { x: -90, y: -100, r: 36, mirrorOnLeftHanded: true },
        appearance: { shape: 'circle', label: '攻撃', primary: true },
        behavior: { holdable: true },
        actions: { onPress: { type: 'interact_or_attack' } },
        stateOverrides: [
          {
            when: "near('actor_chest', 72)",
            patch: { 'appearance.label': '開く', 'appearance.color': '#d97706' },
          },
        ],
      },
      {
        id: 'slider_gas',
        type: 'ui_slider',
        name: 'アクセル',
        layer: 'center',
        zIndex: 15,
        visibleWhen: STATE_IN_VEHICLE,
        transform: { x: 0, y: -60, w: 180, h: 48, mirrorOnLeftHanded: false },
        appearance: { shape: 'pill', label: 'GAS' },
        behavior: { axis: 'x', fullRatio: 0.75, showPedalGlyph: true },
        actions: { onValueChange: { type: 'analog_throttle' } },
      },
    ],
  };
}

describe('specExporter', () => {
  beforeEach(() => {
    void i18n.changeLanguage('ja');
  });
  test('概要付近に設計ツール由来の読み替え注意書き（アクション名・デザイン規約優先）を出力する', () => {
    const md = generateDesignSpecMarkdown(createRichTestProject());
    const ch1 = md.split(CH1_HEADING)[1]?.split('### 座標系とアンカー配置規約')[0] ?? '';

    expect(ch1).toContain('> **注意:**');
    expect(ch1).toContain('仮想コントローラー（バーチャルパッド）UI設計用のツール');
    expect(ch1).toContain('アクション名');
    expect(ch1).toContain('既存の動作・命名に合わせて');
    expect(ch1).toContain('ボタンのデザインや色合い');
    expect(ch1).toContain('組み込み側の規約');
  });

  test('開発エージェント向け設計書の全7セクションと座標変換・動的仕様を正確に出力する', () => {
    const project = createRichTestProject();
    const md = generateDesignSpecMarkdown(project);

    // 全セクションの存在確認
    expect(md).toContain(CH1_HEADING);
    expect(md).toContain('## 2. 状態モデル・遷移');
    expect(md).toContain(CH3_HEADING);
    expect(md).toContain(CH4_HEADING);
    expect(md).toContain(CH5_HEADING);
    expect(md).toContain(CH6_HEADING);
    expect(md).toContain(APPENDIX_ACTORS_HEADING);
    expect(md).toContain(APPENDIX_JSON_HEADING_WITH_ACTORS);

    // キャンバスと3レイヤー絶対座標の算出確認 (W=760, H=440)
    expect(md).toContain('760 x 440');
    expect(md).toContain('`allowOrientationSwitch`: `false`');
    // left (0, 440) + (110, -110) = (110, 330)
    expect(md).toContain('(110, 330)');
    // right (760, 440) + (-90, -100) = (670, 340)
    expect(md).toContain('(670, 340)');
    // center (380, 440) + (0, -60) = (380, 380)
    expect(md).toContain('(380, 380)');

    // 状態変数・近接センサー・注釈・閾値・テスト観点の確認
    expect(md).toContain('`state.inVehicle`');
    expect(md).toContain('`state.leftHanded`');
    expect(md).toContain('左手親指用の基準スティック');
    expect(md).toContain('`fullRatio`: `0.75`');
    expect(md).toContain('| `interact_or_attack` | 押下時1回 (`onPress`) |');
    expect(md).toContain("near('actor_chest', 72)");
    expect(md).toContain('`actor_chest`');
    expect(md).toContain('72px');

    // 付録JSONが元プロジェクトと一致すること
    const jsonMatch = md.match(/```json\r?\n([\s\S]*?)\r?\n```/);
    expect(jsonMatch).not.toBeNull();
    const parsed = JSON.parse(jsonMatch?.[1] ?? '{}') as VPadProject;
    expect(parsed.meta.id).toBe(project.meta.id);
    expect(parsed.controls).toHaveLength(3);
  });

  test('12-gamepad-throttle.vpad.json で表示レイヤー・アンカー用語分離・top-right起点・状態変数/トリガー網羅を満たす', () => {
    const samplePath = path.resolve(process.cwd(), 'public/samples/12-gamepad-throttle.vpad.json');
    const project = JSON.parse(fs.readFileSync(samplePath, 'utf-8')) as VPadProject;
    const md = generateDesignSpecMarkdown(project);

    // 1. 第3章冒頭に表示レイヤー一覧テーブルが出力され、4レイヤーのステートマシン参照が含まれること
    expect(md).toContain('### 表示レイヤー一覧');
    expect(md).toContain('| `layer_default` | 基本レイヤー | states: [`on_foot`, `in_vehicle`] |');
    expect(md).toContain('| `layer_aim_sub` | サブスティックUI | states: [`on_foot`, `in_vehicle`] |');
    expect(md).toContain('| `layer_onfoot` | 徒歩UI | states: [`on_foot`] |');
    expect(md).toContain('| `layer_vehicle` | 車両UI | states: [`in_vehicle`] |');
    expect(md).toContain('### UIレイアウト ワイヤーフレーム図 (SVG)');
    expect(md).toContain('#### 徒歩 (`on_foot`) (初期)');
    expect(md).toContain('#### 車両乗車 (`in_vehicle`)');
    expect(md).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(md).toContain('### ステートマシン定義（UI表示状態）');
    expect(md).toContain('予約変数 `state.currentState`');
    expect(md).toContain('ステートマシン状態同期');
    expect(md).toContain('`holdable-action-mismatch` | `gp_jump`');

    // 2. 第3章の全12部品に配置アンカーと表示レイヤーが出力されていること
    const bodyBeforeAppendix = md.split(APPENDIX_ACTORS_HEADING)[0] ?? '';
    const layerLineMatches = bodyBeforeAppendix.match(/^- \*\*表示レイヤー:\*\*/gm) ?? [];
    expect(layerLineMatches).toHaveLength(12);
    expect(bodyBeforeAppendix).not.toContain('editorVisible');
    expect(md).toContain('- **配置アンカー:** `left` (起点 `(0, 440)`)');
    expect(md).toContain(
      '- **表示レイヤー:** `layer_aim_sub` (サブスティックUI / 表示: states: [`on_foot`, `in_vehicle`])',
    );
    expect(md).toContain('- **表示レイヤー:** `layer_onfoot` (徒歩UI / 表示: states: [`on_foot`])');
    expect(md).toContain('- **表示レイヤー:** `layer_vehicle` (車両UI / 表示: states: [`in_vehicle`])');

    // 3. 用語分離（「3レイヤー配置規約」「所属レイヤー起点」などの二重定義が残っていないこと）
    expect(md).not.toContain('3レイヤー配置規約');
    expect(md).not.toContain('所属レイヤー起点');
    expect(md).toContain('### 座標系とアンカー配置規約');
    expect(md).toContain('所属アンカー起点');

    // 4. 第1章のアンカー起点規約に top-right: (760, 0) 等が含まれていること
    expect(md).toContain('`top-right`: `(760, 0)`');
    expect(md).toContain('`top-left`: `(0, 0)`');
    expect(md).toContain('`top-center`: `(380, 0)`');

    // 5. 第2章の参照変数一覧に state.leftHanded, state.paused, near('vehicle', 105) が含まれること
    expect(md).toContain('- `state.leftHanded`');
    expect(md).toContain('- `state.paused`');
    expect(md).toContain("- `near('vehicle', 105)`");

    // 6. 第2章の状態変更トリガー一覧に gp_menu の menuItems 6項目すべてが出力されていること
    expect(md).toContain('`menuItem: resume_game`');
    expect(md).toContain('`menuItem: sub_stick`');
    expect(md).toContain('`menuItem: float_stick`');
    expect(md).toContain('`menuItem: left_hand`');
    expect(md).toContain('`menuItem: device_var`');
    expect(md).toContain('`menuItem: drive_preview`');

    // 7. 第1章の基準点定義・ミラー反転式（一本化）・スケーリング規約・safeArea・縦横切替規約・第2章値域が出力されていること
    expect(md).toContain('すべて中心基準');
    expect(md).toContain('左上基準');
    expect(md).toContain('左右アンカー入替');
    expect(md).toContain("x' = -x");
    expect(md).toContain("x' = -(x + w)");
    expect(md).not.toContain('absX = realW - absX');
    expect(md).toContain('extraSafe = Math.max(0, osSafeArea - designSafeArea * scale)');
    expect(md).toContain('短辺基準スケール');
    expect(md).toContain('safeArea');
    expect(md).toContain('縦専用レイアウト');
    expect(md).toContain('値域: `"tablet"` / `"phone"`');
    expect(md).not.toContain('値域: `"tablet"` | `"phone"`');

    // 8. 第4章の使用中ウィジェット標準挙動リファレンス（ui_move_stick, ui_aim_stick, ui_button, ui_slider, ui_menu_button）が出力され、未使用種別は含まれないこと
    expect(md).toContain('### 使用中ウィジェット標準挙動リファレンス');
    expect(md).toContain('`ui_move_stick`');
    expect(md).toContain('`ui_aim_stick`');
    expect(md).toContain('`ui_button`');
    expect(md).toContain('`ui_slider`');
    expect(md).toContain('`ui_menu_button`');
    expect(bodyBeforeAppendix).not.toContain('#### `ui_gesture_zone`');
    expect(bodyBeforeAppendix).not.toContain('#### `ui_cancel_zone`');

    // 9. 第4章の同一zIndexタイブレーク規則・touchArea優先度低下・状態遷移時キャンセル・stateOverrides非破壊評価が出力されていること
    expect(md).toContain('配列の後ろ');
    expect(md).toContain('touchArea');
    expect(md).toContain('状態遷移時のアクティブ入力キャンセル規約');
    expect(md).toContain('非破壊');
    expect(md).toContain('near(');

    // 10. 第5章のアクション一覧がテーブル形式になり、発火タイミング・ペイロード型・値域・near距離単位が出力され、actors一覧は含まれないこと
    const ch5AndCh6 = md.split('## 5. ゲーム側インターフェース要件（I/F契約）')[1]?.split(CH6_HEADING)[0] ?? '';
    expect(ch5AndCh6).not.toContain('### 配置アクター一覧');
    expect(ch5AndCh6).not.toContain('patrolSpeed');
    expect(md).toContain(APPENDIX_ACTORS_HEADING);
    expect(md).toContain('本番ゲーム側の必須実装要件ではありません');
    expect(md).toContain('| コマンド名 | 発火タイミング | 引数ペイロード（型・値域・座標系） | 備考 |');
    expect(md).toContain('`move_or_steer`');
    expect(md).toContain('`rotate_vision`');
    expect(md).toContain('`fire_manual`');
    expect(md).toContain('論理px');

    // 11. 第4章から未使用の ui_gesture_zone および cancelMode / ui_cancel_zone が除外されていること
    const ch4 = md.split(CH4_HEADING)[1]?.split('## 5. ')[0] ?? '';
    expect(ch4).not.toContain('ui_gesture_zone');
    expect(ch4).not.toContain('cancelMode');
    expect(ch4).not.toContain('ui_cancel_zone');
    expect(ch4).not.toContain('キャンセル判定規約');

    // 12. 第6章の stateOverrides 動的観点・レイヤー切替・メニュー項目・縦横切替・異常系キャンセルが出力されていること
    const ch6 = md.split(CH6_HEADING)[1]?.split(APPENDIX_ACTORS_HEADING)[0] ?? '';
    expect(ch6).toContain(
      "`gp_brake`: 条件 `state.layoutVariant == 'phone'` 成立時に配置座標が指定通り上書きされること。",
    );
    expect(ch6).not.toContain(
      '`gp_brake`: `stateOverrides` の条件成立時に見た目・ラベル・アクションが指定通り上書きされること。',
    );
    expect(ch6).toContain(
      "`gp_horn`: 条件 `state.layoutVariant == 'phone'` 成立時に配置座標が指定通り上書きされること。",
    );
    expect(ch6).toContain('レイヤー `layer_aim_sub`');
    expect(ch6).toContain('レイヤー `layer_onfoot`');
    expect(ch6).toContain('レイヤー `layer_vehicle`');
    expect(ch6).toContain('`gp_menu` メニュー項目 `sub_stick`');
    expect(ch6).toContain('画面向き切替');
    expect(ch6).toContain('異常系（操作中非表示）');

    // 13. 第4章・第5章のエッジケース仕様およびSSOT同期契約が出力されていること
    expect(ch4).toContain('0 rad');
    expect(ch4).toContain('連続リマップ');
    expect(ch4).toContain('リーシュ追従は行わない');
    expect(ch4).toContain('behavior.holdable');
    expect(ch4).toContain('領域外へスライドしても');
    expect(ch4).toContain('フレームレート非依存性');
    expect(ch5AndCh6).toContain('follow_direction');
    expect(ch5AndCh6).toContain('近接センサー判定結果');
    expect(ch5AndCh6).toContain('ゲーム側確定状態（SSOT）のUI反映');
    expect(ch5AndCh6).toContain('`on_foot`, `in_vehicle`');
    expect(ch5AndCh6).toContain('toggleStates: [A, B]');
    expect(ch5AndCh6).not.toContain('操作対象アクターを切り替える');

    // 14. 第2章に操作対象ダミーアクター列がなく付録Aへ分離され、第4章単位規約・DSL優先順位・第6章全ステートレイヤー文言が正しいこと
    const ch2 = md.split('## 2. 状態モデル・遷移')[1]?.split('## 3. ')[0] ?? '';
    const ch3 = md.split(CH3_HEADING)[1]?.split(CH4_HEADING)[0] ?? '';
    expect(ch2).not.toContain('操作対象ダミーアクター');
    expect(ch2).not.toContain('`player_1`');
    expect(ch3).toContain('id="on_foot-gp_enter"');
    expect(ch3).toContain('id="in_vehicle-gp_enter"');
    expect(ch3).toContain('※初期非表示の条件付き部品（`gp_sub_aim`）は図から除外しています。');
    expect(ch4).toContain('ヒット判定拡張量・スワイプ／ドラッグ閾値の単位規約');
    expect(ch4).toContain('基準論理解像度上の論理px');
    expect(ch4).not.toContain('ジェスチャー閾値（`18px`, `34px`）');
    expect(ch4).not.toContain('キャンセル領域拡張（`r + 12px`）');
    expect(ch4).toContain('3. `state.leftHanded === true`');
    expect(ch4).toContain('4. 短辺基準スケール');
    expect(ch4).toContain('大きさ `mag` を含むベクトル');
    expect(ch4).toContain('mag = Math.min(1.0, dist / (r * scale))');
    expect(ch4).toContain('中心距離 `<= r * scale`（拡張なし）');
    expect(ch4).not.toContain('tapAutoAim');
    expect(ch4).not.toContain('releaseFire');
    expect(ch4).toContain('`!` > 比較 > `&&` > `||`');
    expect(ch4).toContain('所属レイヤーの `visibleInStates`（設定時）に `state.currentState` が含まれ');
    expect(ch5AndCh6).toContain('ゲーム側インタラクション距離定数へマッピング');
    expect(ch5AndCh6).toContain('| `fire_manual` | 閾値超過中毎フレーム (`onOuterHold`) / 押下時1回 (`onPress`) |');
    expect(ch6).toContain(
      'レイヤー `layer_default` (基本レイヤー): 全ステート（`on_foot`, `in_vehicle`）を通じて表示および入力可能状態を維持すること。',
    );
    expect(ch6).toContain(
      'レイヤー `layer_aim_sub` (サブスティックUI): 全ステート（`on_foot`, `in_vehicle`）を通じてレイヤー有効状態を維持すること（各部品の表示可否は部品固有の `visibleWhen` に従う）。',
    );
    expect(ch6).toContain('ステート遷移（`state.currentState` の変化）により所属レイヤーが非表示になった際');
    const appendixA = md.split(APPENDIX_ACTORS_HEADING)[1]?.split(APPENDIX_JSON_HEADING_WITH_ACTORS)[0] ?? '';
    expect(appendixA).toContain('表示ステート');
    expect(appendixA).toContain('操作対象ステート');
  });

  test('ui_inventory_slots を含むプロジェクトではインベントリ標準挙動とゲーム→UIデータ供給要件が出力される', () => {
    const base = createRichTestProject();
    const project: VPadProject = {
      ...base,
      controls: [
        ...base.controls,
        {
          id: 'inv_bar',
          type: 'ui_inventory_slots',
          name: 'インベントリバー',
          layer: 'center',
          transform: { x: 0, y: -32, w: 200, h: 52 },
          appearance: { shape: 'rect', label: 'INV' },
          behavior: { visibleSlots: 4, maxSlots: 6, slotLayout: 'horizontal' },
          actions: { onTap: { type: 'select_inventory_slot' } },
        },
      ],
    };
    const md = generateDesignSpecMarkdown(project);

    expect(md).toContain('`ui_inventory_slots`');
    expect(md).toContain('`select_inventory_slot`');
    expect(md).toContain('0始まり');
    expect(md).toContain('### ゲーム → UI 方向のデータ供給契約');
    expect(md).toContain('スロット配列');
    expect(md).toContain('選択中スロットインデックス');
    expect(md).toContain('maxScrollX');
    expect(md).toContain('padding = 4');
  });

  test('Error・Warningが0件のクリーンなプロジェクトでも第0章の静的バリデーションサマリーを常時出力する', () => {
    const base = createEmptyProject();
    const cleanProject: VPadProject = {
      ...base,
      initialState: {},
      controls: [
        {
          id: 'btn_clean',
          type: 'ui_button',
          name: 'クリーンボタン',
          layer: 'right',
          transform: { x: -100, y: -100, r: 28 },
          appearance: { shape: 'circle', label: 'ACT' },
          actions: { onPress: { type: 'jump' } },
        },
      ],
    };

    const md = generateDesignSpecMarkdown(cleanProject, { includeLintReport: false });
    expect(md).toContain('## 0. 静的バリデーション結果サマリー');
    expect(md).toContain('`PASS`（Error: 0件 / Warning: 0件 / Info: 0件）');
  });

  test('全12種サンプルプロジェクトに対して設計書をエラーなく生成できる', () => {
    const samplesDir = path.resolve(process.cwd(), 'public/samples');
    const files = fs
      .readdirSync(samplesDir)
      .filter((name) => name.endsWith('.vpad.json'))
      .sort();

    expect(files.length).toBeGreaterThanOrEqual(12);
    for (const file of files) {
      const raw = fs.readFileSync(path.join(samplesDir, file), 'utf-8');
      const project = JSON.parse(raw) as VPadProject;
      const md = generateDesignSpecMarkdown(project);
      expect(md).toContain(`# VPad UI 設計書: ${project.meta.name}`);
      expect(md).toContain('付録');
      expect(md).toContain('```json');
    }
  });

  test('ignoreHudClearance: true の部品を第6章受け入れ観点の例外に反映し、includeLintReport でサマリーを付記する', () => {
    const project = createRichTestProject();
    project.controls[1].ignoreHudClearance = true;

    const md = generateDesignSpecMarkdown(project, { includeLintReport: true });
    expect(md).toContain('## 0. 静的バリデーション結果サマリー');
    expect(md).toContain('`btn_action` を除く全部品が `hudClearanceZones` と重ならないこと。');
  });

  test('actors空・mirrorOnLeftHanded無しでは付録Aと左利き反転ステップを省略し、ジェスチャー・キャンセル使用時は第4章へ出力する', () => {
    const base = createEmptyProject();
    const project: VPadProject = {
      ...base,
      actors: [],
      controls: [
        {
          id: 'gesture_1',
          type: 'ui_gesture_zone',
          name: '全面ジェスチャー',
          layer: 'center',
          transform: { x: 0, y: 0, w: 300, h: 200, mirrorOnLeftHanded: false },
          appearance: { shape: 'rect', label: 'GESTURE' },
          actions: { onTap: { type: 'fire_auto' } },
        },
        {
          id: 'aim_1',
          type: 'ui_aim_stick',
          name: '照準',
          layer: 'right',
          transform: { x: -100, y: -100, r: 44, mirrorOnLeftHanded: false },
          appearance: { shape: 'circle', label: 'AIM' },
          behavior: { cancelMode: 'zone' },
          actions: { onAimRelease: { type: 'fire_manual' } },
          stateOverrides: [
            {
              when: 'state.powered',
              patch: { 'actions.onAimRelease': { type: 'ult_burst' }, 'behavior.outerFireThreshold': 0.5 },
            },
          ],
        },
        {
          id: 'cancel_1',
          type: 'ui_cancel_zone',
          name: 'キャンセル',
          layer: 'top-right',
          transform: { x: -60, y: 60, r: 30, mirrorOnLeftHanded: false },
          appearance: { shape: 'circle', label: 'CANCEL' },
          actions: {},
        },
      ],
    };

    const md = generateDesignSpecMarkdown(project);
    expect(md).not.toContain(APPENDIX_ACTORS_HEADING);
    expect(md).toContain(APPENDIX_JSON_HEADING_NO_ACTORS);

    const ch4 = md.split(CH4_HEADING)[1]?.split('## 5. ')[0] ?? '';
    expect(ch4).not.toContain('mirrorOnLeftHanded === true` なら左右ミラー反転');
    expect(ch4).toContain('全面ジェスチャー領域（`ui_gesture_zone`）');
    expect(ch4).toContain('キャンセル判定規約');
    expect(ch4).toContain('`cancelMode: "zone"`');

    expect(md).toContain(
      '`aim_1`: 条件 `state.powered` 成立時に操作挙動・閾値・発火アクションが指定通り上書きされること。',
    );
  });

  test('第6章で到達不能な stateOverrides / layer を通常チェックから除外し、第5章に external 状態の同期要件を出力する', () => {
    const project = createRichTestProject();
    project.initialState.customSetting = false;
    project.stateMeta = {
      inVehicle: { owner: 'game' },
      customSetting: { owner: 'external' },
    };
    project.stateMachine = {
      initialStateId: 'on_foot',
      states: [
        { id: 'on_foot', name: '徒歩' },
        { id: 'in_vehicle', name: '乗車' },
      ],
    };
    project.layers = [
      { id: 'layer_onfoot', name: '徒歩', visibleInStates: ['on_foot'] },
      { id: 'layer_impossible', name: '不可レイヤー', visibleInStates: ['never_state'] },
    ];
    project.controls[1].layerId = 'layer_onfoot';
    project.controls[1].stateOverrides = [
      { when: "state.currentState == 'in_vehicle'", patch: { 'appearance.label': 'DEAD' } },
      { when: 'state.customSetting', patch: { 'appearance.label': 'EXT' } },
    ];

    const md = generateDesignSpecMarkdown(project, { includeLintReport: true });
    const ch5 = md.split('## 5. ')[1]?.split(CH6_HEADING)[0] ?? '';
    const ch6 = md.split(CH6_HEADING)[1]?.split(APPENDIX_ACTORS_HEADING)[0] ?? '';

    expect(ch5).toContain('外部設定状態の同期インターフェース');
    expect(ch5).toContain('`state.customSetting`');
    expect(ch6).toContain('### ⚠️ 到達不能のためテスト不可（データ要修正）');
    expect(ch6).toContain("`btn_action`: 条件 `state.currentState == 'in_vehicle'`");
    expect(ch6).not.toContain("- [ ] `btn_action`: 条件 `state.currentState == 'in_vehicle'` 成立時に");
    expect(ch6).toContain('`btn_action`: 条件 `state.customSetting` 成立時に');
    expect(ch6).not.toContain('- [ ] レイヤー `layer_impossible`');
  });

  test('細部規約統一: ui_inventory_slots の slotAngle 省略・ポインタキャプチャ・hitSlop*scale・未使用文言と左利き文言の動的最適化', () => {
    const project = createRichTestProject();
    // スライダーを除外し、全部品 mirrorOnLeftHanded: true にし、水平インベントリスロット（slotAngle付き）と hitSlop付きボタンを追加
    project.controls = project.controls
      .filter((c) => c.type !== 'ui_slider')
      .map((c) => ({ ...c, transform: { ...c.transform, mirrorOnLeftHanded: true } }));

    project.controls[1].behavior = { holdable: true, hitSlop: 10 };
    project.controls.push({
      id: 'inv_bar',
      type: 'ui_inventory_slots',
      name: 'アイテムバー',
      layer: 'center',
      transform: { x: 0, y: -40, w: 220, h: 48, mirrorOnLeftHanded: true },
      appearance: { shape: 'rect', label: 'INV' },
      behavior: { slotLayout: 'horizontal', slotAngle: -30, visibleSlots: 4, maxSlots: 6, mirrorSlotOrder: false },
      actions: { onTap: { type: 'select_inventory_slot' } },
    });

    const md = generateDesignSpecMarkdown(project);
    const ch3 = md.split(CH3_HEADING)[1]?.split(CH4_HEADING)[0] ?? '';
    const ch4 = md.split(CH4_HEADING)[1]?.split('## 5. ')[0] ?? '';
    const ch6 = md.split(CH6_HEADING)[1]?.split(APPENDIX_ACTORS_HEADING)[0] ?? '';

    // 1. 第3章: 水平配置時は slotAngle を省略し、hitSlop は明示設定されていれば出力する
    expect(ch3).not.toContain('`slotAngle`: `-30`');
    expect(ch3).toContain('`hitSlop`: `10`');

    // 2. 第4章: ui_inventory_slots の slotAngle 適用条件と mirrorSlotOrder 規約
    expect(ch4).toContain('`slotAngle` は `slotLayout` が `"diagonal"` または `"fan"` の場合のみ適用');
    expect(ch4).toContain('`behavior.mirrorSlotOrder`');

    // 3. 第4章: ui_move_stick の領域外ドラッグ時のポインタキャプチャと mag=1.0 クランプ
    expect(ch4).toContain('ポインタを追従（キャプチャ）');
    expect(ch4).toContain('`mag = 1.0`');

    // 4. 第4章: ui_button の * scale 表記統一
    expect(ch4).toContain('(r + hitSlop) * scale');
    expect(ch4).toContain('(w + hitSlop * 2) * scale × (h + hitSlop * 2) * scale');

    // 5. 未使用の onValueChange / スライダー文言が除外され、全件 mirrorOnLeftHanded=true 向けの文言になること
    expect(ch4).not.toContain('onValueChange');
    expect(ch4).not.toContain('スライダー');
    expect(ch6).not.toContain('スライダー');
    expect(ch6).toContain('全部品（`mirrorOnLeftHanded=true`）が左右反転規約通りに反転配置されること');
    expect(ch6).not.toContain('`false` の部品は元の位置を維持すること');
  });

  test('notchPolicy:exclude の座標系・数式統一、孤立 stateMeta 除外、targetActorId の付録A分離を満たす', () => {
    const project = createRichTestProject();
    project.canvas.notchPolicy = 'exclude';
    project.initialState = { inVehicle: false, leftHanded: false };
    project.stateMeta = {
      inVehicle: { owner: 'game' },
      leftHanded: { owner: 'external' },
      floatingStick: { owner: 'external' },
      layoutVariant: { owner: 'external' },
    };

    const md = generateDesignSpecMarkdown(project);
    const ch1 = md.split(CH1_HEADING)[1]?.split('## 2. ')[0] ?? '';
    const ch3 = md.split(CH3_HEADING)[1]?.split(CH4_HEADING)[0] ?? '';
    const ch4 = md.split(CH4_HEADING)[1]?.split('## 5. ')[0] ?? '';
    const ch5 = md.split('## 5. ')[1]?.split(CH6_HEADING)[0] ?? '';
    const ch6 = md.split(CH6_HEADING)[1]?.split(APPENDIX_ACTORS_HEADING)[0] ?? '';
    const appendixA = md.split(APPENDIX_ACTORS_HEADING)[1]?.split(APPENDIX_JSON_HEADING_WITH_ACTORS)[0] ?? '';

    // 1. 第1章: usableRect 基準 (0,0)-(760,440) で 42px シフトが混入しないこと
    expect(ch1).toContain('`top-left`: `(0, 0)`');
    expect(ch1).toContain('`left`: `(0, 440)`');
    expect(ch1).toContain('`center`: `(380, 440)`');
    expect(ch1).not.toContain('`(42, 0)`');
    expect(ch1).toContain('usableW = realW - osNotch.left - osNotch.right');
    expect(ch1).toContain('usableLeft = osNotch.left + extraSafe.left');

    // 2. 第4章・第6章: osNotch 除外数式およびノッチ非侵入チェック
    expect(ch4).toContain('usableW / W');
    expect(ch6).toContain('ノッチ／ディスプレイカットアウト領域へ部品本体および `touchArea` が侵入しないこと');

    // 3. 第4章手順6・第5章: 孤立 stateMeta キー (floatingStick, layoutVariant) が出力されないこと
    expect(ch4).not.toContain('state.layoutVariant');
    expect(ch4).not.toContain('state.floatingStick');
    expect(ch5).toContain('`state.leftHanded`');
    expect(ch5).not.toContain('`state.floatingStick`');
    expect(ch5).not.toContain('`state.layoutVariant`');

    // 4. 第3章から targetActorId が除外され、付録Aへ分離出力されること
    expect(ch3).not.toContain('対象アクターID');
    expect(appendixA).toContain('`stick_move`');
    expect(appendixA).toContain('`player_1`');
  });

  test.each([
    {
      locale: 'en' as const,
      expectedTitle: '# VPad UI Design Specification:',
      expectedCh1: '## 1. Overview, Canvas & Coordinate Conventions',
      expectedCh5: '## 5. Game-Side Interface Requirements (I/F Contract)',
      expectedCh6: '## 6. Acceptance Test Criteria',
    },
    {
      locale: 'ja' as const,
      expectedTitle: '# VPad UI 設計書:',
      expectedCh1: CH1_HEADING,
      expectedCh5: CH5_HEADING,
      expectedCh6: CH6_HEADING,
    },
  ])(
    'locale=$locale で設計書全体の見出し・規約・辞書を出力する',
    ({ locale, expectedTitle, expectedCh1, expectedCh5, expectedCh6 }) => {
      const md = generateDesignSpecMarkdown(createRichTestProject(), { locale });
      expect(md).toContain(expectedTitle);
      expect(md).toContain(expectedCh1);
      expect(md).toContain(expectedCh5);
      expect(md).toContain(expectedCh6);
    },
  );
});
