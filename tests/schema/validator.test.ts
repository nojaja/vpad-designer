import { describe, expect, test } from 'vitest';
import { validateProject } from '../../src/schema/validator.ts';

const validBaseProject = {
  schemaVersion: '1.0.0',
  meta: {
    id: 'sample-test',
    name: 'Test Controller',
  },
  canvas: {
    orientation: 'landscape',
    width: 760,
    height: 440,
    safeArea: { top: 12, right: 16, bottom: 12, left: 16 },
    hudClearanceZones: [{ x: 0, y: 0, w: 760, h: 52 }],
  },
  initialState: {
    inVehicle: false,
  },
  actors: [
    {
      id: 'player_1',
      type: 'actor_player',
      name: 'Player',
      x: 380,
      y: 220,
      props: { speed: 180, maxHp: 100 },
    },
  ],
  controls: [
    {
      id: 'btn_fire',
      type: 'ui_button',
      name: 'Fire Button',
      targetActorId: 'player_1',
      transform: { x: 660, y: 340, r: 40 },
      appearance: { shape: 'circle', label: '攻撃', primary: true },
      actions: {
        onPress: { type: 'fire_auto' },
      },
    },
  ],
};

describe('validateProject', () => {
  test('有効な VPadProject を正常に検証し返す', () => {
    const result = validateProject(validBaseProject);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.project.meta.id).toBe('sample-test');
      expect(result.project.controls).toHaveLength(1);
      expect(result.project.controls[0]?.layer).toBe('left');
      expect(result.project.canvas.allowOrientationSwitch).toBe(true);
    }
  });

  test('ui_hud 部品を含むプロジェクトがバリデーションを通過し、デフォルトでHUDレイヤーを含む', () => {
    const withHud = {
      ...validBaseProject,
      controls: [
        ...validBaseProject.controls,
        {
          id: 'hud_1',
          type: 'ui_hud',
          name: 'HUD',
          layer: 'top-left',
          transform: { x: 20, y: 20, w: 160, h: 36 },
          appearance: { shape: 'rect', label: 'STATUS' },
          behavior: { hudKind: 'status_bar' },
          actions: {},
        },
      ],
    };
    const result = validateProject(withHud);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.project.layers?.some((l) => l.name === 'HUD')).toBe(true);
    }
  });

  test('不正な layer 値を拒否する', () => {
    const invalid = {
      ...validBaseProject,
      controls: [{ ...validBaseProject.controls[0], layer: 'top' }],
    };
    const result = validateProject(invalid);
    expect(result.ok).toBe(false);
  });

  test.each(['middle-left', 'middle-center', 'middle-right'] as const)(
    '中段配置起点アンカー %s を有効な layer として受理する',
    (layer) => {
      const candidate = {
        ...validBaseProject,
        controls: [{ ...validBaseProject.controls[0], layer }],
      };
      const result = validateProject(candidate);
      expect(result.ok).toBe(true);
    },
  );

  test.each([
    ['null入力', null],
    ['schemaVersion不正', { ...validBaseProject, schemaVersion: '2.0.0' }],
    ['meta.id欠落', { ...validBaseProject, meta: { name: 'No ID' } }],
    ['canvas.widthが0以下', { ...validBaseProject, canvas: { ...validBaseProject.canvas, width: 0 } }],
    ['initialStateが配列', { ...validBaseProject, initialState: [] }],
    ['actorsが非配列', { ...validBaseProject, actors: 'bad' }],
    ['controlsが非配列', { ...validBaseProject, controls: 'bad' }],
    [
      '不正なactorType',
      {
        ...validBaseProject,
        actors: [{ id: 'a1', type: 'actor_unknown', name: 'X', x: 0, y: 0, props: {} }],
      },
    ],
    [
      '不正なcontrolType',
      {
        ...validBaseProject,
        controls: [{ ...validBaseProject.controls[0], type: 'ui_invalid' }],
      },
    ],
    [
      'layersが非配列',
      {
        ...validBaseProject,
        layers: 'invalid',
      },
    ],
    [
      'layers要素のid欠落',
      {
        ...validBaseProject,
        layers: [{ id: '', name: 'Base' }],
      },
    ],
    [
      'stateMeta.ownerの不正値',
      {
        ...validBaseProject,
        stateMeta: { flag: { owner: 'invalid_owner' } },
      },
    ],
  ])('不正なプロジェクト (%s) をエラーとして拒否する', (_label, invalidInput) => {
    const result = validateProject(invalidInput);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  test.each(['top-left', 'top-center', 'top-right'] as const)(
    '上側配置起点アンカー (%s) を有効なレイヤーとして受理する',
    (layer) => {
      const candidate = {
        ...validBaseProject,
        controls: [{ ...validBaseProject.controls[0], layer }],
      };
      const result = validateProject(candidate);
      expect(result.ok).toBe(true);
    },
  );

  test.each(['vpad', 'game', 'external'] as const)('stateMeta.owner (%s) を有効な値として受理する', (owner) => {
    const candidate = {
      ...validBaseProject,
      stateMeta: { flag: { owner, description: 'test' } },
    };
    const result = validateProject(candidate);
    expect(result.ok).toBe(true);
  });
  test('ui_shift_slider を受理し、behavior.switchRatio の値域外（0以下・1超）を拒否する', () => {
    const shift = (switchRatio: unknown) => ({
      ...validBaseProject,
      controls: [
        {
          id: 'shift_1',
          type: 'ui_shift_slider',
          name: 'Brake/Reverse',
          transform: { x: 660, y: 340, w: 96, h: 84 },
          appearance: { shape: 'rect', label: 'ブレーキ', subLabel: '後進' },
          behavior: { switchRatio },
          actions: { onHold: { type: 'brake' }, onSlideHold: { type: 'reverse_button' } },
        },
      ],
    });
    expect(validateProject(shift(0.5)).ok).toBe(true);
    for (const bad of [0, 1.2, 'half']) {
      const result = validateProject(shift(bad));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((e) => e.includes('behavior.switchRatio'))).toBe(true);
      }
    }
  });
});
