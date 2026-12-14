import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { generateDesignSpecMarkdown } from '../../src/io/specExporter.ts';
import { createEmptyProject } from '../../src/schema/presets.ts';
import type { VPadProject } from '../../src/schema/types.ts';

const APPENDIX_HEADING = '## 7. 付録（.vpad.json）';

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
        visibleWhen: 'state.inVehicle',
        transform: { x: 0, y: -60, w: 180, h: 48, mirrorOnLeftHanded: false },
        appearance: { shape: 'pill', label: 'GAS' },
        behavior: { axis: 'x', fullRatio: 0.75, showPedalGlyph: true },
        actions: { onValueChange: { type: 'analog_throttle' } },
      },
    ],
  };
}

describe('specExporter', () => {
  test('開発エージェント向け設計書の全7セクションと座標変換・動的仕様を正確に出力する', () => {
    const project = createRichTestProject();
    const md = generateDesignSpecMarkdown(project);

    // 7セクションの存在確認
    expect(md).toContain('## 1. 概要・キャンバス・座標規約');
    expect(md).toContain('## 2. 状態モデル・遷移');
    expect(md).toContain('## 3. UI部品インベントリ');
    expect(md).toContain('## 4. ランタイム評価パイプラインと操作規約');
    expect(md).toContain('## 5. 対象アクター・ゲーム側インターフェース要件');
    expect(md).toContain('## 6. 受け入れテスト観点');
    expect(md).toContain(APPENDIX_HEADING);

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

    // 1. 第3章冒頭に表示レイヤー一覧テーブルが出力され、4レイヤーと visibleWhen が含まれること
    expect(md).toContain('### 表示レイヤー一覧');
    expect(md).toContain('| `layer_default` | 基本レイヤー | 常時表示 |');
    expect(md).toContain('| `layer_aim_sub` | サブスティックUI | `state.showAimStick` |');
    expect(md).toContain('| `layer_onfoot` | 徒歩UI | `!state.inVehicle` |');
    expect(md).toContain('| `layer_vehicle` | 車両UI | `state.inVehicle` |');

    // 2. 第3章の全12部品に配置アンカーと表示レイヤーが出力されていること
    const bodyBeforeAppendix = md.split(APPENDIX_HEADING)[0] ?? '';
    const layerLineMatches = bodyBeforeAppendix.match(/^- \*\*表示レイヤー:\*\*/gm) ?? [];
    expect(layerLineMatches).toHaveLength(12);
    expect(bodyBeforeAppendix).not.toContain('editorVisible');
    expect(md).toContain('- **配置アンカー:** `left` (起点 `(0, 440)`)');
    expect(md).toContain('- **表示レイヤー:** `layer_aim_sub` (サブスティックUI / 条件: `state.showAimStick`)');
    expect(md).toContain('- **表示レイヤー:** `layer_onfoot` (徒歩UI / 条件: `!state.inVehicle`)');
    expect(md).toContain('- **表示レイヤー:** `layer_vehicle` (車両UI / 条件: `state.inVehicle`)');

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

    // 7. 第1章の基準点定義・ミラー反転式・スケーリング規約・safeArea・縦横切替規約が出力されていること
    expect(md).toContain('すべて中心基準');
    expect(md).toContain('左上基準');
    expect(md).toContain('absX = W - absX');
    expect(md).toContain('absX = W - (absX + w)');
    expect(md).toContain('短辺基準スケール');
    expect(md).toContain('safeArea');
    expect(md).toContain('縦専用レイアウト');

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

    // 10. 第5章のアクション一覧がテーブル形式になり、発火タイミング・ペイロード型・値域・near距離単位が出力されていること
    expect(md).toContain('| コマンド名 | 発火タイミング | 引数ペイロード（型・値域・座標系） | 備考 |');
    expect(md).toContain('`move_or_steer`');
    expect(md).toContain('`rotate_vision`');
    expect(md).toContain('`fire_manual`');
    expect(md).toContain('論理px');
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
      expect(md).toContain(APPENDIX_HEADING);
    }
  });

  test('ignoreHudClearance: true の部品を第6章受け入れ観点の例外に反映し、includeLintReport でサマリーを付記する', () => {
    const project = createRichTestProject();
    project.controls[1].ignoreHudClearance = true;

    const md = generateDesignSpecMarkdown(project, { includeLintReport: true });
    expect(md).toContain('## 0. 静的バリデーション結果サマリー');
    expect(md).toContain('`btn_action` を除く全部品が `hudClearanceZones` と重ならないこと。');
  });
});
