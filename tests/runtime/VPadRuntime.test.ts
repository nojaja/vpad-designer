import { describe, expect, test } from 'vitest';
import { VPadRuntime } from '../../src/runtime/VPadRuntime.ts';
import type { VPadProject } from '../../src/schema/types.ts';

/**
 * 1. 処理名: テスト用プロジェクト生成ヘルパー
 * 2. 処理概要: VPadRuntime 検証用のアクター・条件式・車両構成を返す
 * 3. 実装理由: ランタイム各機能の独立したユニットテストを簡潔に記述するため
 *
 * @returns VPadProject オブジェクト
 */
function buildTestProject(): VPadProject {
  return {
    schemaVersion: '1.0.0',
    meta: { id: 'runtime-test', name: 'Runtime Test' },
    canvas: {
      orientation: 'landscape',
      width: 760,
      height: 440,
      safeArea: { top: 10, right: 14, bottom: 10, left: 14 },
      hudClearanceZones: [{ x: 0, y: 0, w: 760, h: 52 }],
    },
    initialState: {
      inVehicle: false,
      buildMode: false,
      leftHanded: false,
    },
    actors: [
      {
        id: 'player_1',
        type: 'actor_player',
        name: 'Player',
        x: 200,
        y: 220,
        angle: 0,
        props: {
          speed: 180,
          maxHp: 100,
          maxAmmo: 10,
          initialUlt: 50,
          autoAttackMode: 'on_stop',
          autoAttackRange: 250,
          autoAttackCooldown: 0.3,
        },
      },
      {
        id: 'enemy_1',
        type: 'actor_enemy',
        name: 'Enemy',
        x: 320,
        y: 220,
        props: { maxHp: 60, patrolSpeed: 0, respawn: false },
      },
      {
        id: 'chest_1',
        type: 'actor_chest',
        name: 'Chest',
        x: 230,
        y: 220,
        props: {},
      },
      {
        id: 'car_1',
        type: 'actor_vehicle',
        name: 'Car',
        x: 210,
        y: 220,
        angle: 0,
        props: { maxSpeed: 300, steerRate: 2.5 },
      },
    ],
    controls: [
      {
        id: 'ctrl_move',
        type: 'ui_move_stick',
        name: 'Move',
        transform: { x: 110, y: 330, r: 56, knobR: 22, mirrorOnLeftHanded: true },
        appearance: { shape: 'circle', label: 'MOVE' },
        behavior: { floating: true, touchArea: { x: 0, y: 56, w: 340, h: 384 } },
        actions: { onMove: { type: 'move' } },
      },
      {
        id: 'ctrl_main',
        type: 'ui_button',
        name: 'Main',
        transform: { x: 660, y: 340, r: 42, mirrorOnLeftHanded: true },
        appearance: { shape: 'circle', label: '攻撃', subLabel: '{ammo}/{maxAmmo}', primary: true },
        visibleWhen: '!state.inVehicle',
        actions: { onPress: { type: 'interact_or_attack' } },
        stateOverrides: [
          {
            when: "near('chest', 76)",
            patch: {
              'appearance.label': '調べる',
              'appearance.contextMode': true,
            },
          },
        ],
      },
      {
        id: 'ctrl_drive_gas',
        type: 'ui_button',
        name: 'Gas',
        transform: { x: 670, y: 350, r: 42, mirrorOnLeftHanded: true },
        appearance: { shape: 'circle', label: '加速', primary: true },
        visibleWhen: 'state.inVehicle',
        actions: { onHold: { type: 'gas_button' } },
      },
      {
        id: 'ctrl_menu',
        type: 'ui_menu_button',
        name: 'Menu',
        transform: { x: 726, y: 30, r: 17, mirrorOnLeftHanded: false },
        appearance: { shape: 'circle', label: '•••' },
        actions: { onPress: { type: 'open_options_menu' } },
      },
    ],
  };
}

describe('VPadRuntime', () => {
  test('初期状態を構築し、subLabel テンプレートと stateOverrides を解決する', () => {
    const runtime = new VPadRuntime(buildTestProject());
    const resolved = runtime.resolveControls();
    const main = resolved.find((c) => c.id === 'ctrl_main');
    const gas = resolved.find((c) => c.id === 'ctrl_drive_gas');

    expect(main).toBeDefined();
    expect(main?.appearance.label).toBe('調べる');
    expect(main?.appearance.contextMode).toBe(true);
    expect(main?.appearance.subLabel).toBe('10/10');
    expect(gas).toBeUndefined();
  });

  test('左利き反転時に mirrorOnLeftHanded=true のみ X 座標と touchArea を反転する', () => {
    const runtime = new VPadRuntime(buildTestProject());
    runtime.dispatchAction({ type: 'toggle_state', params: { key: 'leftHanded' } });
    const resolved = runtime.resolveControls();
    const move = resolved.find((c) => c.id === 'ctrl_move');
    const menu = resolved.find((c) => c.id === 'ctrl_menu');

    expect(move?.transform.x).toBe(760 - 110);
    expect(move?.behavior?.touchArea?.x).toBe(760 - 340);
    expect(menu?.transform.x).toBe(726);
  });

  test('移動アクションでプレイヤー座標が変化し、停止時オート射撃で弾が発射される', () => {
    const runtime = new VPadRuntime(buildTestProject());
    const startX = runtime.player.x;
    runtime.dispatchAction({ type: 'move' }, { dx: 1, dy: 0 });
    runtime.step(0.5);
    expect(runtime.player.x).toBeGreaterThan(startX);

    runtime.dispatchAction({ type: 'move' }, { dx: 0, dy: 0 });
    runtime.step(0.35);
    expect(runtime.projectiles.length).toBeGreaterThan(0);
  });

  test('toggle_vehicle で乗車し、visibleWhen が車両UIへ切り替わる', () => {
    const runtime = new VPadRuntime(buildTestProject());
    runtime.dispatchAction({ type: 'toggle_vehicle' });
    expect(runtime.player.inVehicle).toBe(true);
    expect(runtime.state.inVehicle).toBe(true);

    const resolved = runtime.resolveControls();
    expect(resolved.find((c) => c.id === 'ctrl_main')).toBeUndefined();
    expect(resolved.find((c) => c.id === 'ctrl_drive_gas')).toBeDefined();
  });

  test('interact_or_attack で宝箱を開封すると near("chest") が false になり攻撃ボタンへ戻る', () => {
    const runtime = new VPadRuntime(buildTestProject());
    runtime.dispatchAction({ type: 'interact_or_attack' });
    const resolved = runtime.resolveControls();
    const main = resolved.find((c) => c.id === 'ctrl_main');
    expect(main?.appearance.label).toBe('攻撃');
    expect(main?.appearance.contextMode).toBeFalsy();
  });

  test('各種組み込みアクション（範囲・拡散・近接・必殺・建築・状態巡回）が動作する', () => {
    const rt = new VPadRuntime(buildTestProject());
    rt.dispatchAction({ type: 'fire_aoe' }, { dx: 1, dy: 0 });
    rt.dispatchAction({ type: 'fire_spread', params: { count: 3 } }, { dx: 1, dy: 0 });
    rt.dispatchAction({ type: 'melee_combo' });
    rt.dispatchAction({ type: 'ult_burst' });
    rt.dispatchAction({ type: 'dash_roll' });
    rt.dispatchAction({ type: 'heal' });
    rt.dispatchAction({ type: 'toggle_stealth' });
    rt.dispatchAction({ type: 'toggle_auto' });
    rt.dispatchAction({ type: 'select_building', params: { kind: 'turret' } });
    rt.dispatchAction({ type: 'place_building' });
    rt.dispatchAction({ type: 'cycle_state', params: { key: 'layoutVariant', values: ['tablet', 'phone'] } });
    rt.dispatchAction({ type: 'set_state', params: { key: 'paused', value: false } });
    rt.step(0.1);
    rt.dispatchAction({ type: 'reload' });

    expect(rt.player.ultCharge).toBe(0);
    expect(rt.player.ammo).toBe(rt.player.maxAmmo);
    expect(rt.player.stealth).toBe(true);
    expect(rt.state.layoutVariant).toBe('tablet');
    expect(rt.actors.some((a) => a.type === 'actor_building')).toBe(true);
  });

  test('車両操作・ステアリング・ブレーキ・ポーズ系アクションが動作する', () => {
    const rt = new VPadRuntime(buildTestProject());
    rt.dispatchAction({ type: 'toggle_vehicle' });
    rt.dispatchAction({ type: 'move_or_steer' }, { dx: 0.5, dy: 0 });
    rt.dispatchAction({ type: 'steer_button', params: { dir: 1 } });
    rt.dispatchAction({ type: 'gas_button' });
    rt.step(0.1);
    expect(rt.player.vehicleSpeed).toBeGreaterThan(0);

    rt.dispatchAction({ type: 'handbrake' });
    rt.dispatchAction({ type: 'brake' });
    rt.dispatchAction({ type: 'reverse_button' });
    rt.dispatchAction({ type: 'horn' });
    rt.dispatchAction({ type: 'jump' });
    rt.dispatchAction({ type: 'swap_character' });
    rt.dispatchAction({ type: 'open_options_menu' });
    rt.dispatchAction({ type: 'toggle_pause' });
    expect(rt.player.paused).toBe(true);
  });

  test('乗車中にブレーキ(brake)を押し続けると車両が減速し、停止後にバックする', () => {
    const rt = new VPadRuntime(buildTestProject());
    rt.dispatchAction({ type: 'toggle_vehicle' });
    const startX = rt.player.x;
    rt.player.vehicleSpeed = 60;

    // ブレーキを連続適用して減速→バックさせる
    for (let i = 0; i < 20; i += 1) {
      rt.brakeInput = true;
      rt.step(0.05);
    }

    expect(rt.player.vehicleSpeed).toBeLessThan(0);
    expect(rt.player.x).toBeLessThan(startX + 10);
  });
});
