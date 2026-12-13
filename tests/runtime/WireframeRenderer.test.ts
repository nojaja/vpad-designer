import { describe, expect, test, vi } from 'vitest';
import { InputRouter } from '../../src/runtime/InputRouter.ts';
import { VPadRuntime } from '../../src/runtime/VPadRuntime.ts';
import { WireframeRenderer } from '../../src/runtime/WireframeRenderer.ts';
import { createDefaultActor, createDefaultControl, createEmptyProject } from '../../src/schema/presets.ts';

/**
 * 1. 処理名: モック CanvasRenderingContext2D 生成ヘルパー
 * 2. 処理概要: Node 環境で WireframeRenderer をテストするためのスパイ付きモックを返す
 * 3. 実装理由: DOM 依存なしで描画パス呼び出しを単体検証するため
 *
 * @returns モック CanvasRenderingContext2D
 */
function createMockCanvasContext(): CanvasRenderingContext2D {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    clip: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    setLineDash: vi.fn(),
    measureText: vi.fn(() => ({ width: 48 })),
    translate: vi.fn(),
    rotate: vi.fn(),
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '12px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;
}

describe('WireframeRenderer', () => {
  test('標準プロジェクトと全オーバーレイ有効状態で例外なく描画できる', () => {
    const project = createEmptyProject();
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();
    const ctx = createMockCanvasContext();

    renderer.render(ctx, runtime, router.getVisualState(), {
      showGrid: true,
      showThumbZone: true,
      showAnnotations: true,
      showHud: true,
    });

    expect(ctx.fillRect).toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalled();
  });

  test('オーバーレイ全OFFでもコントロールとアクターを描画する', () => {
    const project = createEmptyProject();
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();
    const ctx = createMockCanvasContext();

    renderer.render(ctx, runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
    });

    expect(ctx.clearRect).toHaveBeenCalled();
    expect(ctx.arc).toHaveBeenCalled();
  });

  test('全種類のアクターとUI部品（スライダー・キャンセル・視界コーン・注釈）を描画できる', () => {
    const project = createEmptyProject();
    project.actors.push(
      createDefaultActor('actor_chest', 100, 100, 'c1'),
      createDefaultActor('actor_vehicle', 160, 120, 'v1'),
      createDefaultActor('actor_resource', 220, 120, 'r1'),
    );
    project.controls.push(
      createDefaultControl('ui_aim_stick', 600, 280, 'aim1'),
      createDefaultControl('ui_slider', 550, 390, 'sl1'),
      createDefaultControl('ui_cancel_zone', 700, 90, 'cz1'),
    );
    const runtime = new VPadRuntime(project);
    runtime.player.autoAttackMode = 'in_vision_cone';
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();
    const ctx = createMockCanvasContext();

    renderer.render(ctx, runtime, router.getVisualState(), {
      showGrid: true,
      showThumbZone: true,
      showAnnotations: true,
      showHud: true,
    });
    expect(ctx.strokeRect).toHaveBeenCalled();
  });

  test('縦持ちサムゾーンが右下起点(0.86W, 0.94H)で描画される', () => {
    const project = createEmptyProject();
    project.canvas = { ...project.canvas, orientation: 'portrait', width: 390, height: 680 };
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();
    const ctx = createMockCanvasContext();

    renderer.render(ctx, runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: true,
      showAnnotations: false,
      showHud: false,
    });

    expect(ctx.arc).toHaveBeenCalledWith(390 * 0.86, 680 * 0.94, 210, 0, Math.PI * 2);
    expect(ctx.arc).toHaveBeenCalledWith(390 * 0.86, 680 * 0.94, 320, 0, Math.PI * 2);
  });

  test('全面ジェスチャー領域・FLOATING TOUCH AREA・スライダー文字が描画される', () => {
    const project = createEmptyProject();
    const moveCtrl = project.controls.find((c) => c.type === 'ui_move_stick');
    if (moveCtrl) {
      moveCtrl.behavior = { floating: true, touchArea: { x: 0, y: 56, w: 340, h: 384 } };
    }
    project.controls.push(
      createDefaultControl('ui_gesture_zone', 195, 330, 'gz1'),
      createDefaultControl('ui_slider', 634, 406, 'sl1'),
    );
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();
    const ctx = createMockCanvasContext();

    renderer.render(ctx, runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: true,
      showHud: false,
    });

    const texts = (ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.map((call) => call[0]);
    expect(texts).toContain('FULL-SCREEN GESTURE ZONE');
    expect(texts).toContain('FLOATING TOUCH AREA');
    expect(texts).toContain('GAS SLIDER →');
  });
});
