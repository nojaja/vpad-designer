import { describe, expect, test } from 'vitest';
import { InputRouter } from '../../src/runtime/InputRouter.ts';
import { VPadRuntime } from '../../src/runtime/VPadRuntime.ts';
import { WireframeRenderer } from '../../src/runtime/WireframeRenderer.ts';
import { createDefaultActor, createDefaultControl, createEmptyProject } from '../../src/schema/presets.ts';

describe('WireframeRenderer (Three.js)', () => {
  test('標準プロジェクトと全オーバーレイ有効状態で Three.js シーンを構築できる', () => {
    const project = createEmptyProject();
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();

    const { scene, camera } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: true,
      showThumbZone: true,
      showAnnotations: true,
      showHud: true,
    });

    expect(scene.children.length).toBeGreaterThan(10);
    expect(camera.right).toBe(760);
    expect(camera.bottom).toBe(440);
    renderer.dispose();
  });

  test('オーバーレイ全OFFでもコントロールとアクターを描画する', () => {
    const project = createEmptyProject();
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();

    const { scene } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
    });

    expect(scene.children.some((c) => c.userData.kind === 'player')).toBe(true);
    expect(scene.children.some((c) => c.userData.kind === 'control')).toBe(true);
    expect(scene.children.some((c) => c.userData.kind === 'grid')).toBe(false);
    renderer.dispose();
  });

  test('エイムスティックドラッグ時に射線ガイドおよびAoE着弾円がシーンへ追加される', () => {
    const project = createEmptyProject();
    const aimCtrl = createDefaultControl('ui_aim_stick', -110, -110, 'aim1', 'right');
    aimCtrl.behavior = { ...aimCtrl.behavior, aoePreview: true };
    project.controls.push(aimCtrl);

    const runtime = new VPadRuntime(project);
    const renderer = new WireframeRenderer();
    const visual = new InputRouter(runtime).getVisualState();
    visual.activeAimSticks.set('aim1', {
      controlId: 'aim1',
      originX: 650,
      originY: 330,
      dx: 0.8,
      dy: 0,
      mag: 0.8,
      aoePreview: true,
      visionConeOnly: false,
      cancelled: false,
      color: '#dc2626',
    });

    const { scene } = renderer.buildScene(runtime, visual, {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
    });

    expect(scene.children.some((c) => c.userData.kind === 'aim_guide')).toBe(true);
    expect(scene.children.some((c) => c.userData.kind === 'aim_aoe')).toBe(true);
    renderer.dispose();
  });

  test('全種類のアクターとUI部品（スライダー・キャンセル・視界コーン・エフェクト）を構築できる', () => {
    const project = createEmptyProject();
    project.actors.push(
      createDefaultActor('actor_chest', 100, 100, 'c1'),
      createDefaultActor('actor_vehicle', 160, 120, 'v1'),
      createDefaultActor('actor_resource', 220, 120, 'r1'),
    );
    project.controls.push(
      createDefaultControl('ui_aim_stick', -160, -160, 'aim1', 'right'),
      createDefaultControl('ui_slider', -210, -50, 'sl1', 'right'),
      createDefaultControl('ui_cancel_zone', -60, -350, 'cz1', 'right'),
      createDefaultControl('ui_gesture_zone', 0, -220, 'gz1', 'center'),
    );
    const runtime = new VPadRuntime(project);
    runtime.player.autoAttackMode = 'in_vision_cone';
    runtime.performJump();
    runtime.performHorn();
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();

    const { scene } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: true,
      showThumbZone: true,
      showAnnotations: true,
      showHud: true,
    });

    expect(scene.children.some((c) => c.userData.kind === 'vision_cone')).toBe(true);
    expect(scene.children.some((c) => c.userData.kind === 'effect')).toBe(true);
    expect(scene.children.some((c) => c.userData.kind === 'floating_text')).toBe(true);
    renderer.dispose();
  });

  test('縦持ちサムゾーンが右下起点(0.86W, 0.94H)で構築される', () => {
    const project = createEmptyProject();
    project.canvas = { ...project.canvas, orientation: 'portrait', width: 390, height: 680 };
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();

    const { scene } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: true,
      showAnnotations: false,
      showHud: false,
    });

    const thumbObj = scene.children.find((c) => c.userData.kind === 'thumb_zone');
    expect(thumbObj).toBeDefined();
    expect(thumbObj?.userData.originX).toBeCloseTo(390 * 0.86, 1);
    expect(thumbObj?.userData.originY).toBeCloseTo(680 * 0.94, 1);
    renderer.dispose();
  });

  test('アナログスライダーがペダル横スリット3本・カプセルクリップ済みFULLゾーンと進捗バーを構築する', () => {
    const project = createEmptyProject();
    project.controls.push(createDefaultControl('ui_slider', -126, -34, 'gp_gas', 'right'));
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();

    // スライダー操作中（rawRatio=0.5）の視覚状態を渡す
    router.pointerDown(1, 760 - 126, 440 - 34, 100);
    const { scene } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
    });

    const pedalSlits = scene.children.filter((c) => c.userData.kind === 'slider_pedal_slit');
    expect(pedalSlits).toHaveLength(3);
    expect(scene.children.some((c) => c.userData.kind === 'slider_full_zone')).toBe(true);
    expect(scene.children.some((c) => c.userData.kind === 'slider_fill_bar')).toBe(true);
    renderer.dispose();
  });
});
