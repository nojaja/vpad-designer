import { describe, expect, test } from 'vitest';
import { InputRouter } from '../../src/runtime/InputRouter.ts';
import { VPadRuntime } from '../../src/runtime/VPadRuntime.ts';
import type { VPadProject } from '../../src/schema/types.ts';

/**
 * 1. 処理名: テスト用プロジェクト生成ヘルパー
 * 2. 処理概要: InputRouter 検証用のスティック・キャンセル・スライダー構成を返す
 * 3. 実装理由: 各テストケースで共通の初期条件を再現するため
 *
 * @returns VPadProject オブジェクト
 */
function buildInputProject(): VPadProject {
  return {
    schemaVersion: '1.0.0',
    meta: { id: 'input-test', name: 'Input Test' },
    canvas: {
      orientation: 'landscape',
      width: 760,
      height: 440,
      safeArea: { top: 10, right: 10, bottom: 10, left: 10 },
      hudClearanceZones: [],
    },
    initialState: {},
    actors: [
      { id: 'p1', type: 'actor_player', name: 'P1', x: 200, y: 220, props: { speed: 180, maxAmmo: 10 } },
      { id: 'e1', type: 'actor_enemy', name: 'E1', x: 320, y: 220, props: { maxHp: 60 } },
    ],
    controls: [
      {
        id: 'move_stick',
        type: 'ui_move_stick',
        name: 'Move',
        layer: 'left',
        transform: { x: 112, y: -104, r: 56, knobR: 22 },
        appearance: { shape: 'circle', label: 'MOVE' },
        behavior: { floating: true, touchArea: { x: 0, y: -384, w: 340, h: 384 } },
        actions: { onMove: { type: 'move' } },
      },
      {
        id: 'aim_stick',
        type: 'ui_aim_stick',
        name: 'Aim',
        layer: 'right',
        transform: { x: -120, y: -120, r: 46, knobR: 18 },
        appearance: { shape: 'circle', label: 'AIM' },
        behavior: { tapAutoAim: true, releaseFire: true, cancelMode: 'zone' },
        actions: { onTap: { type: 'fire_auto' }, onAimRelease: { type: 'fire_manual' } },
      },
      {
        id: 'cancel_zone',
        type: 'ui_cancel_zone',
        name: 'Cancel',
        layer: 'right',
        transform: { x: -60, y: -360, r: 34 },
        appearance: { shape: 'circle', label: '×' },
        actions: {},
      },
      {
        id: 'gas_slider',
        type: 'ui_slider',
        name: 'Gas',
        layer: 'right',
        transform: { x: -160, y: -40, w: 180, h: 34 },
        appearance: { shape: 'pill', label: 'GAS' },
        behavior: { axis: 'x', fullRatio: 0.75 },
        actions: { onValueChange: { type: 'analog_throttle' } },
      },
    ],
  };
}

describe('InputRouter', () => {
  test('フローティング移動スティックと右エイムスティックのマルチタッチを独立追跡する', () => {
    const rt = new VPadRuntime(buildInputProject());
    const router = new InputRouter(rt);

    router.pointerDown(1, 60, 260, 100);
    router.pointerDown(2, 640, 320, 100);
    router.pointerMove(1, 110, 260, 120);
    router.pointerMove(2, 680, 320, 120);

    expect(rt.player.moveX).toBeGreaterThan(0.5);
    expect(router.getVisualState().activeAimSticks.get('aim_stick')?.dx).toBeGreaterThan(0.5);

    router.pointerUp(2, 680, 320, 400);
    expect(rt.projectiles.length).toBe(1);
    expect(rt.player.moveX).toBeGreaterThan(0.5);
  });

  test('キャンセル領域ドロップで照準発射をキャンセルする', () => {
    const rt = new VPadRuntime(buildInputProject());
    const router = new InputRouter(rt);

    router.pointerDown(1, 640, 320, 100);
    router.pointerMove(1, 700, 80, 350);
    expect(router.getVisualState().cancelHovered).toBe(true);
    router.pointerUp(1, 700, 80, 380);
    expect(rt.projectiles.length).toBe(0);
  });

  test('アナログスロットルスライダーは right 1/4 (fullRatio=0.75) 以上で 1.0 を返す', () => {
    const rt = new VPadRuntime(buildInputProject());
    const router = new InputRouter(rt);

    // slider x=600, w=180 -> left=510, right=690, 0.75位置=510+135=645
    router.pointerDown(1, 650, 400, 100);
    expect(rt.throttleInput).toBe(1);

    // 中間 0.375位置 = 510 + 67.5 = 577.5 -> 0.5
    router.pointerMove(1, 577.5, 400, 120);
    expect(rt.throttleInput).toBeCloseTo(0.5, 1);
  });

  test('WASD キー入力で移動ベクトルが更新される', () => {
    const rt = new VPadRuntime(buildInputProject());
    const router = new InputRouter(rt);

    router.setKeyState('KeyD', true);
    router.setKeyState('KeyW', true);
    expect(rt.player.moveX).toBeGreaterThan(0.6);
    expect(rt.player.moveY).toBeLessThan(-0.6);

    router.setKeyState('KeyD', false);
    router.setKeyState('KeyW', false);
    expect(rt.player.moveX).toBe(0);
    expect(rt.player.moveY).toBe(0);
  });

  test('全面ジェスチャー領域のタップ・フリック・長押しチャージ・ドラッグが判定される', () => {
    const project = buildInputProject();
    project.controls = [
      {
        id: 'gest',
        type: 'ui_gesture_zone',
        name: 'Gesture',
        layer: 'center',
        transform: { x: 0, y: -220, w: 760, h: 440 },
        appearance: { shape: 'rect', label: 'GEST' },
        behavior: { tapMaxMs: 260, flickMinDist: 34, flickMaxMs: 230, holdChargeMs: 380 },
        actions: {
          onMove: { type: 'move' },
          onTap: { type: 'melee_combo' },
          onFlick: { type: 'dash_roll' },
          onLongHoldRelease: { type: 'ult_burst' },
        },
      },
    ];
    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);

    // Tap
    router.pointerDown(1, 200, 200, 0);
    router.pointerUp(1, 202, 202, 100);
    expect(rt.player.comboStep).toBe(1);

    // Flick
    router.pointerDown(2, 200, 200, 200);
    router.pointerUp(2, 260, 200, 300);
    expect(rt.inputLogs[0]).toBe('DASH_ROLL');

    // Long hold charge
    router.pointerDown(3, 200, 200, 400);
    router.tick(900);
    router.pointerUp(3, 200, 200, 950);
    expect(rt.inputLogs[0]).toBe('ULT_BURST');
  });

  test('スライダー離上時にスロットル値が0へリセットされ、オプションメニュー項目をタップできる', () => {
    const project = buildInputProject();
    project.initialState = { showAimStick: false };
    project.controls.push({
      id: 'gp_menu',
      type: 'ui_menu_button',
      name: 'Menu',
      layer: 'right',
      transform: { x: -34, y: -410, r: 17 },
      appearance: { shape: 'circle', label: '•••' },
      behavior: {
        menuItems: [
          {
            id: 'opt_aim',
            label: 'Aim Stick',
            action: { type: 'toggle_state', params: { key: 'showAimStick' } },
          },
        ],
      },
      actions: { onPress: { type: 'open_options_menu' } },
    });

    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);

    // スライダー押下→離上で0へ戻る
    router.pointerDown(1, 650, 400, 100);
    expect(router.getVisualState().sliderValues.get('gas_slider')).toBe(1);
    router.pointerUp(1, 650, 400, 150);
    expect(router.getVisualState().sliderValues.get('gas_slider')).toBe(0);

    // メニューボタン押下で展開 → 1番目の項目をタップして状態切替＋閉じる
    router.pointerDown(2, 726, 30, 200);
    router.pointerUp(2, 726, 30, 220);
    expect(rt.state.menuOpen).toBe(true);

    // パネル中心X = 760 - 146 = 614, 1番目Y = 88
    router.pointerDown(3, 614, 88, 250);
    router.pointerUp(3, 614, 88, 270);
    expect(rt.state.showAimStick).toBe(true);
    expect(rt.state.menuOpen).toBe(false);
  });

  test('乗車中にアナログスライダー加速と並行して移動スティック保持およびキーボードで方向転換できる', () => {
    const project = buildInputProject();
    project.initialState = { inVehicle: true };
    const moveCtrl = project.controls.find((c) => c.id === 'move_stick');
    if (moveCtrl) {
      moveCtrl.actions.onMove = { type: 'move_or_steer' };
    }
    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);
    const initialAngle = rt.player.angle;

    // 指1: スライダー右端付近を押下してフルスロットル維持
    router.pointerDown(1, 690, 400, 100);
    // 指2: 移動スティックを右方向へドラッグしてそのまま保持
    router.pointerDown(2, 110, 340, 110);
    router.pointerMove(2, 155, 340, 120);

    for (let i = 0; i < 10; i++) {
      router.tick(140 + i * 16);
      rt.step(0.016);
    }
    expect(rt.steerInput).toBeGreaterThan(0.5);
    expect(rt.player.angle).toBeGreaterThan(initialAngle + 0.1);

    // スティックを離し、代わりにキーボード KeyA で左旋回できることも確認
    router.pointerUp(2, 155, 340, 320);
    const angleBeforeKey = rt.player.angle;
    router.setKeyState('KeyA', true);
    for (let i = 0; i < 10; i++) {
      router.tick(340 + i * 16);
      rt.step(0.016);
    }
    expect(rt.steerInput).toBeLessThan(-0.5);
    expect(rt.player.angle).toBeLessThan(angleBeforeKey - 0.1);
  });

  test('ui_button の onPress / onHold / onRelease / onTap がすべて発火する', () => {
    const project = buildInputProject();
    project.controls = [
      {
        id: 'btn_all',
        type: 'ui_button',
        name: 'AllTriggers',
        layer: 'right',
        transform: { x: -100, y: -100, r: 40 },
        appearance: { shape: 'circle', label: 'ALL' },
        actions: {
          onPress: { type: 'jump' },
          onHold: { type: 'gas_button' },
          onRelease: { type: 'reload' },
          onTap: { type: 'horn' },
        },
      },
    ];
    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);

    router.pointerDown(1, 660, 340, 0);
    expect(rt.inputLogs).toContain('JUMP');
    router.tick(16);
    expect(rt.throttleInput).toBe(1);

    router.pointerUp(1, 660, 340, 80);
    expect(rt.inputLogs).toContain('RELOAD');
    expect(rt.inputLogs).toContain('HORN');
  });

  test('ui_inventory_slots のタップで該当スロットを選択し、横ドラッグでスクロールできる', () => {
    const project = buildInputProject();
    project.controls = [
      {
        id: 'inv_1',
        type: 'ui_inventory_slots',
        name: 'Inventory',
        layer: 'center',
        transform: { x: 0, y: -40, w: 148, h: 52 },
        appearance: { shape: 'rect', label: 'SLOTS', color: '#38bdf8' },
        behavior: { visibleSlots: 3, maxSlots: 6 },
        actions: { onTap: { type: 'select_inventory_slot' } },
      },
    ];
    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);

    // center (380, 400), w=148 -> left=306, pad=4, slotSize=44, gap=4
    // slot 0: 310..354, slot 1: 358..402, slot 2: 406..450
    router.pointerDown(1, 380, 400, 0);
    router.pointerUp(1, 380, 400, 50);
    expect(rt.player.weaponIdx).toBe(1);
    expect(rt.state.weaponIdx).toBe(1);

    // 12px を超える横ドラッグで左にスクロールし、タップ判定は無効になる
    router.pointerDown(2, 430, 400, 100);
    router.pointerMove(2, 330, 400, 140);
    router.pointerUp(2, 330, 400, 160);
    expect(router.getVisualState().inventoryScrollX.get('inv_1')).toBeGreaterThan(50);
    expect(rt.player.weaponIdx).toBe(1);

    // スクロール後の位置で右端付近をタップすると後ろのスロットが選択される
    router.pointerDown(3, 430, 400, 200);
    router.pointerUp(3, 430, 400, 220);
    expect(rt.player.weaponIdx).toBeGreaterThan(2);
  });

  test('ui_move_stick の moveMode=move_only は移動のみ行い、向きは ui_aim_stick で更新される', () => {
    const project = buildInputProject();
    project.controls[0].behavior = { ...project.controls[0].behavior, moveMode: 'move_only' };
    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);

    // 移動スティックを下方向へ倒しても、向き(0)は変わらない
    router.pointerDown(1, 112, 336, 0);
    router.pointerMove(1, 112, 386, 16);
    expect(rt.player.moveY).toBeGreaterThan(0.5);
    expect(rt.getDisplayAngle()).toBeCloseTo(0, 2);

    // エイムスティックを上方向へ倒すと、向きが上(-PI/2)に変わる
    router.pointerDown(2, 640, 320, 20);
    router.pointerMove(2, 640, 280, 36);
    expect(rt.getDisplayAngle()).toBeCloseTo(-Math.PI / 2, 2);
  });

  test('ui_move_stick の moveMode=direction_only は向きだけ変わり、ui_slider で前進移動する', () => {
    const project = buildInputProject();
    project.controls[0].behavior = { ...project.controls[0].behavior, moveMode: 'direction_only' };
    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);

    const startX = rt.player.x;
    const startY = rt.player.y;

    // 移動スティックを下方向へ倒しても moveX/moveY は 0 のまま、向きだけ下(PI/2)になる
    router.pointerDown(1, 112, 336, 0);
    router.pointerMove(1, 112, 386, 16);
    expect(rt.player.moveX).toBe(0);
    expect(rt.player.moveY).toBe(0);
    expect(rt.getDisplayAngle()).toBeCloseTo(Math.PI / 2, 2);

    rt.step(0.1);
    expect(rt.player.x).toBeCloseTo(startX, 3);
    expect(rt.player.y).toBeCloseTo(startY, 3);

    // アナログスライダーを操作すると向いている方向(下)へ前進移動する
    // gas_slider: right(-160, -40) w=180 -> center=(600, 400), left=510, right=690
    router.pointerDown(2, 660, 400, 20);
    router.tick(36);
    expect(rt.throttleInput).toBe(1);
    rt.step(0.1);
    expect(rt.player.y).toBeGreaterThan(startY + 5);
  });

  test('ui_move_stick の moveMode=follow_direction は移動方向にキャラクターの向きを追随させる', () => {
    const project = buildInputProject();
    project.controls[0].behavior = { ...project.controls[0].behavior, moveMode: 'follow_direction' };
    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);

    router.pointerDown(1, 112, 336, 0);
    router.pointerMove(1, 112, 386, 16);
    expect(rt.player.moveY).toBeGreaterThan(0.5);
    expect(rt.getDisplayAngle()).toBeCloseTo(Math.PI / 2, 2);
  });

  test('車両乗車時に moveMode=follow_direction の移動スティックで車両が方向追随して移動する', () => {
    const project = buildInputProject();
    project.initialState = { inVehicle: true };
    project.actors.push({
      id: 'car_1',
      type: 'actor_vehicle',
      name: 'Car',
      x: 200,
      y: 220,
      angle: 0,
      props: { maxSpeed: 280, steerRate: 2.5 },
    });
    project.controls[0].behavior = { ...project.controls[0].behavior, moveMode: 'follow_direction' };
    project.controls[0].actions.onMove = { type: 'move_or_steer' };

    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);
    const startY = rt.player.y;

    router.pointerDown(1, 112, 336, 0);
    router.pointerMove(1, 112, 386, 16);
    router.tick(16);
    rt.step(0.1);

    expect(rt.getDisplayAngle()).toBeCloseTo(Math.PI / 2, 2);
    expect(rt.player.y).toBeGreaterThan(startY + 5);
    const car = rt.actors.find((a) => a.type === 'actor_vehicle');
    expect(car?.y).toBeCloseTo(rt.player.y, 3);
    expect(car?.angle).toBeCloseTo(Math.PI / 2, 2);
  });

  test('ui_hud はタッチ入力を遮らず、扇形・斜めインベントリスロットは各スロット座標でタップ選択できる', () => {
    const project = buildInputProject();
    project.controls.push({
      id: 'hud_top',
      type: 'ui_hud',
      name: 'HUD',
      layer: 'top-left',
      zIndex: 99,
      transform: { x: 100, y: 100, w: 200, h: 80 },
      appearance: { shape: 'rect', label: 'HUD' },
      behavior: { hudKind: 'status_bar' },
      actions: {},
    });
    project.controls.push({
      id: 'inv_fan',
      type: 'ui_inventory_slots',
      name: 'FanSlots',
      layer: 'right',
      transform: { x: -120, y: -120, w: 196, h: 52 },
      appearance: { shape: 'rect', label: 'FAN' },
      behavior: {
        visibleSlots: 3,
        maxSlots: 3,
        slotLayout: 'fan',
        fanRadius: 80,
        fanStartAngle: -180,
        fanSweepAngle: 180,
      },
      actions: { onTap: { type: 'select_inventory_slot' } },
    });

    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);

    // HUD位置をタップしても入力ログが増えない
    const logBefore = rt.inputLogs.length;
    router.pointerDown(1, 100, 100, 10);
    router.pointerUp(1, 100, 100, 20);
    expect(rt.inputLogs.length).toBe(logBefore);

    // fan中心: (760 - 120, 440 - 120) = (640, 320)
    // index 0 (-180°): (560, 320), index 1 (-90°): (640, 240), index 2 (0°): (720, 320)
    router.pointerDown(2, 640, 240, 30);
    router.pointerUp(2, 640, 240, 45);
    expect(rt.player.weaponIdx).toBe(1);

    router.pointerDown(3, 720, 320, 60);
    router.pointerUp(3, 720, 320, 75);
    expect(rt.player.weaponIdx).toBe(2);
  });
  test('ui_shift_slider はタッチで onHold(A)、上スライドで onSlideHold(B) へ切替え、離上で停止する', () => {
    const project = buildInputProject();
    project.controls = [
      {
        id: 'shift_1',
        type: 'ui_shift_slider',
        name: 'BrakeReverse',
        layer: 'right',
        transform: { x: -100, y: -100, w: 96, h: 84 },
        appearance: { shape: 'rect', label: 'ブレーキ', subLabel: '後進' },
        behavior: { switchRatio: 0.5 },
        actions: { onHold: { type: 'brake' }, onSlideHold: { type: 'reverse_button' } },
      },
    ];
    const rt = new VPadRuntime(project);
    const router = new InputRouter(rt);

    // 中心 (660, 340)、h=84 → スライド量 travel = 42px、切替閾値 21px
    router.pointerDown(1, 660, 360, 0);
    expect(rt.brakeInput).toBe(true);
    router.tick(16);
    expect(rt.brakeInput).toBe(true);
    expect(rt.throttleInput).toBe(0);
    expect(router.getVisualState().shiftSliders.get('shift_1')).toEqual({ stage: 'A', progress: 0 });

    // 閾値未満の上スライドでは A のまま
    router.pointerMove(1, 660, 345, 32);
    router.tick(32);
    expect(rt.brakeInput).toBe(true);
    expect(router.getVisualState().shiftSliders.get('shift_1')?.stage).toBe('A');

    // 閾値以上の上スライドで B に切替
    router.pointerMove(1, 660, 330, 48);
    router.tick(48);
    expect(rt.brakeInput).toBe(false);
    expect(rt.throttleInput).toBeCloseTo(-0.6, 5);
    const visB = router.getVisualState().shiftSliders.get('shift_1');
    expect(visB?.stage).toBe('B');
    expect(visB?.progress).toBeCloseTo(30 / 42, 5);

    // 上端を超えてもスライド量は 1 にクランプ
    router.pointerMove(1, 660, 200, 56);
    expect(router.getVisualState().shiftSliders.get('shift_1')?.progress).toBe(1);

    // 下へ戻すと A に復帰
    router.pointerMove(1, 660, 358, 64);
    router.tick(64);
    expect(rt.brakeInput).toBe(true);
    expect(router.getVisualState().shiftSliders.get('shift_1')?.stage).toBe('A');

    // 離上で停止し、視覚状態からも除外
    router.pointerUp(1, 660, 358, 80);
    router.tick(96);
    expect(rt.brakeInput).toBe(false);
    expect(rt.throttleInput).toBe(0);
    expect(router.getVisualState().shiftSliders.has('shift_1')).toBe(false);
  });
});
