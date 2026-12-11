import { describe, expect, test } from 'vitest';
import { type ExpressionContext, evaluateExpression } from '../../src/runtime/ExpressionEval.ts';

const baseContext: ExpressionContext = {
  state: {
    inVehicle: false,
    buildMode: true,
    layoutVariant: 'phone',
    count: 3,
  },
  player: {
    hp: 80,
    maxHp: 100,
    ammo: 6,
    maxAmmo: 12,
    ultCharge: 100,
    inVehicle: false,
    stealth: false,
    autoMode: true,
    buildMode: true,
    weaponIdx: 0,
    x: 100,
    y: 100,
  },
  nearChecker: (actorType: string, distancePx: number) => {
    if (actorType === 'chest' || actorType === 'actor_chest') {
      return distancePx >= 70;
    }
    if (actorType === 'vehicle' || actorType === 'actor_vehicle') {
      return distancePx >= 90;
    }
    return false;
  },
};

describe('evaluateExpression', () => {
  test.each([
    ['true', true],
    ['false', false],
    ['state.buildMode', true],
    ['!state.inVehicle', true],
    ['!state.buildMode', false],
    ['state.layoutVariant == "phone"', true],
    ["state.layoutVariant != 'tablet'", true],
    ['player.ultCharge >= 100', true],
    ['player.hp < 50', false],
    ['player.ammo <= 6 && player.hp > 50', true],
    ['state.inVehicle || state.buildMode', true],
    ['!(state.inVehicle || !state.buildMode)', true],
    ["near('chest', 76)", true],
    ["near('chest', 50)", false],
    ["near('vehicle', 95) && !state.inVehicle", true],
  ])('条件式 "%s" を %s と評価する', (expr, expected) => {
    expect(evaluateExpression(expr, baseContext)).toBe(expected);
  });

  test('空文字または空白のみの式は true として扱う', () => {
    expect(evaluateExpression('', baseContext)).toBe(true);
    expect(evaluateExpression('   ', baseContext)).toBe(true);
  });

  test.each([
    ['未知の関数呼び出し', 'alert(1)'],
    ['括弧の閉じ忘れ', '(state.buildMode'],
    ['不正な演算子終端', 'state.buildMode &&'],
  ])('不正な式 (%s: %s) に対して例外を投げる', (_label, expr) => {
    expect(() => evaluateExpression(expr, baseContext)).toThrow();
  });
});
