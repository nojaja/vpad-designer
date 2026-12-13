import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { generateDesignSpecMarkdown } from '../../src/io/specExporter.ts';
import { createEmptyProject } from '../../src/schema/presets.ts';
import type { VPadProject } from '../../src/schema/types.ts';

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
    expect(md).toContain('## 7. 付録（.vpad.json）');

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
      expect(md).toContain('## 7. 付録（.vpad.json）');
    }
  });
});
