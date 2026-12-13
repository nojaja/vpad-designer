import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { VPadRuntime } from '../../src/runtime/VPadRuntime.ts';
import { validateProject } from '../../src/schema/validator.ts';

const SAMPLE_FILES = [
  '01-onehand-floating.vpad.json',
  '02-fullscreen-gesture.vpad.json',
  '03-skill-stick.vpad.json',
  '04-moba-arc.vpad.json',
  '05-twinstick-tactical.vpad.json',
  '06-vision-autofire.vpad.json',
  '07-context-dual.vpad.json',
  '08-high-density-4btn.vpad.json',
  '09-turbo-squad.vpad.json',
  '10-survival-build-layer.vpad.json',
  '11-vehicle-context-switch.vpad.json',
  '12-gamepad-throttle.vpad.json',
];

describe('public/samples 全12種サンプル検証', () => {
  test.each(SAMPLE_FILES)('%s が存在し、スキーマ検証とランタイム初期化を通過する', (fileName) => {
    const filePath = path.resolve(process.cwd(), 'public', 'samples', fileName);
    expect(fs.existsSync(filePath)).toBe(true);

    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as unknown;
    const result = validateProject(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const runtime = new VPadRuntime(result.project);
    const resolved = runtime.resolveControls();
    expect(resolved.length).toBeGreaterThan(0);
    runtime.step(0.016);
  });

  test('パターン#10 建築モード切替で右側UIレイヤーが切り替わる', () => {
    const filePath = path.resolve(process.cwd(), 'public', 'samples', '10-survival-build-layer.vpad.json');
    const result = validateProject(JSON.parse(fs.readFileSync(filePath, 'utf-8')));
    if (!result.ok) throw new Error('Invalid sample 10');

    const rt = new VPadRuntime(result.project);
    expect(rt.resolveControls().some((c) => c.id === 'sv_action')).toBe(true);
    expect(rt.resolveControls().some((c) => c.id === 'sv_place')).toBe(false);

    rt.dispatchAction({ type: 'toggle_build_mode' });
    expect(rt.resolveControls().some((c) => c.id === 'sv_action')).toBe(false);
    expect(rt.resolveControls().some((c) => c.id === 'sv_place')).toBe(true);
  });

  test('パターン#12 乗車切替と左利き反転でブレーキ・スライダーが出現し反転する', () => {
    const filePath = path.resolve(process.cwd(), 'public', 'samples', '12-gamepad-throttle.vpad.json');
    const result = validateProject(JSON.parse(fs.readFileSync(filePath, 'utf-8')));
    if (!result.ok) throw new Error('Invalid sample 12');

    const rt = new VPadRuntime(result.project);
    expect(rt.resolveControls().some((c) => c.id === 'gp_gas')).toBe(false);

    rt.dispatchAction({ type: 'toggle_vehicle' });
    const vehControls = rt.resolveControls();
    const gasBefore = vehControls.find((c) => c.id === 'gp_gas');
    const moveVeh = vehControls.find((c) => c.id === 'gp_move');
    expect(gasBefore).toBeDefined();
    expect(moveVeh?.appearance.label).toBe('STEER');

    // 固定原点へ切替で STEER [FIX]
    rt.dispatchAction({ type: 'toggle_state', params: { key: 'floatingStick' } });
    expect(rt.resolveControls().find((c) => c.id === 'gp_move')?.appearance.label).toBe('STEER [FIX]');

    rt.dispatchAction({ type: 'toggle_state', params: { key: 'leftHanded' } });
    const gasAfter = rt.resolveControls().find((c) => c.id === 'gp_gas');
    expect(gasAfter?.transform.x).toBe(760 - (gasBefore?.transform.x ?? 0));
  });

  test.each([
    ['05-twinstick-tactical.vpad.json', 'ts_aim'],
    ['06-vision-autofire.vpad.json', 'vs_cone'],
  ])('%s では移動スティックで向きが変わらず、照準スティックで向きが変わる', (fileName) => {
    const filePath = path.resolve(process.cwd(), 'public', 'samples', fileName);
    const result = validateProject(JSON.parse(fs.readFileSync(filePath, 'utf-8')));
    if (!result.ok) throw new Error(`Invalid sample ${fileName}`);

    const rt = new VPadRuntime(result.project);
    rt.dispatchAction({ type: 'rotate_vision' }, { dx: 0, dy: -1 });
    const expectedAngle = rt.getDisplayAngle();
    expect(expectedAngle).toBeCloseTo(-Math.PI / 2, 2);

    rt.dispatchAction({ type: 'move' }, { dx: 1, dy: 0 });
    expect(rt.getDisplayAngle()).toBeCloseTo(expectedAngle, 2);
  });
});
