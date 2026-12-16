import type * as THREE from 'three';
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

  test('縦持ちサムゾーンが右下ベゼル起点(0.98W, 0.91H)で構築される', () => {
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
    expect(thumbObj?.userData.originX).toBeCloseTo(390 * 0.98, 1);
    expect(thumbObj?.userData.originY).toBeCloseTo(680 * 0.91, 1);
    expect(thumbObj?.userData.comfortR).toBeCloseTo(390 * 0.68, 1);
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
    expect(scene.children.some((c) => c.userData.kind === 'slider_pedal_box')).toBe(true);
    expect(scene.children.some((c) => c.userData.kind === 'slider_divider')).toBe(true);
    expect(scene.children.some((c) => c.userData.kind === 'slider_full_zone')).toBe(true);
    expect(scene.children.some((c) => c.userData.kind === 'slider_fill_bar')).toBe(true);
    renderer.dispose();
  });

  test('アナログスライダーの線幅がリファレンス GAS SLIDER と一致する（外枠1.6/操作中2.2・区切り1.4・ペダル1.3）', () => {
    const project = createEmptyProject();
    project.controls.push(createDefaultControl('ui_slider', -126, -34, 'gp_gas', 'right'));
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();
    const opts = { showGrid: false, showThumbZone: false, showAnnotations: false, showHud: false };

    const idle = renderer.buildScene(runtime, router.getVisualState(), opts).scene;
    const idleOutline = idle.children.find((c) => c.userData.kind === 'slider_outline') as THREE.Mesh;
    expect(idleOutline.userData.strokeWidth).toBe(1.6);
    expect((idleOutline.material as THREE.MeshBasicMaterial).color.getHexString()).toBe('334155');
    expect(idle.children.find((c) => c.userData.kind === 'slider_divider')?.userData.strokeWidth).toBe(1.4);
    expect(idle.children.find((c) => c.userData.kind === 'slider_pedal_box')?.userData.strokeWidth).toBe(1.3);
    for (const slit of idle.children.filter((c) => c.userData.kind === 'slider_pedal_slit')) {
      expect(slit.userData.strokeWidth).toBe(1.3);
    }

    router.pointerDown(1, 760 - 126, 440 - 34, 100);
    const active = renderer.buildScene(runtime, router.getVisualState(), opts).scene;
    const activeOutline = active.children.find((c) => c.userData.kind === 'slider_outline') as THREE.Mesh;
    expect(activeOutline.userData.strokeWidth).toBe(2.2);
    expect((activeOutline.material as THREE.MeshBasicMaterial).color.getHexString()).toBe('16a34a');
    renderer.dispose();
  });

  test('スライダーの設計注釈タグはリファレンス同様に文字幅+8px・高さ14px・上端から11px上に配置される', () => {
    const project = createEmptyProject();
    const slider = createDefaultControl('ui_slider', -126, -34, 'gp_gas', 'right');
    slider.appearance = { ...slider.appearance, annotation: 'ANALOG GAS (RIGHT 1/4 = FULL)' };
    project.controls.push(slider);
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();

    const { scene } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: true,
      showHud: false,
    });

    const tag = scene.children.find((c) => c.userData.kind === 'annotation_tag');
    expect(tag).toBeDefined();
    // ノード環境では等幅近似: 29文字 × 8.5px × 0.6 + 8
    expect(tag?.userData.width).toBeCloseTo(29 * 8.5 * 0.6 + 8, 3);
    expect(tag?.userData.height).toBe(14);
    expect(tag?.userData.centerX).toBeCloseTo(760 - 126, 3);
    expect(tag?.userData.centerY).toBeCloseTo(440 - 34 - 17 - 11, 3);
    renderer.dispose();
  });

  test('ui_inventory_slots が表示スロット数・最大スロット数に応じて描画されスクロールインジケータを持つ', () => {
    const project = createEmptyProject();
    const inv = createDefaultControl('ui_inventory_slots', 0, -40, 'inv1', 'center');
    inv.behavior = { visibleSlots: 3, maxSlots: 6 };
    inv.transform = { ...inv.transform, w: 148, h: 52 };
    project.controls.push(inv);

    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();

    const { scene } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
    });

    const slots = scene.children.filter((c) => c.userData.kind === 'inventory_slot');
    expect(slots.length).toBe(3);
    expect(scene.children.some((c) => c.userData.kind === 'inventory_bar')).toBe(true);
    expect(scene.children.some((c) => c.userData.kind === 'inventory_scroll_thumb')).toBe(true);
    renderer.dispose();
  });

  test('showSafeArea が有効なとき縦持ちは上端中央、横持ちは左端中央にノッチ領域を描画する', () => {
    const renderer = new WireframeRenderer();

    // Portrait (390x680)
    const portraitProject = createEmptyProject();
    portraitProject.canvas.orientation = 'portrait';
    portraitProject.canvas.width = 390;
    portraitProject.canvas.height = 680;
    const rtP = new VPadRuntime(portraitProject);
    const routerP = new InputRouter(rtP);
    const { scene: sceneP } = renderer.buildScene(rtP, routerP.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
      showSafeArea: true,
    });
    const notchP = sceneP.children.find((c) => c.userData.kind === 'notch_overlay');
    expect(notchP).toBeDefined();
    expect(notchP?.userData.orientation).toBe('portrait');
    expect(notchP?.userData.centerX).toBeCloseTo(195, 1);
    expect(notchP?.userData.centerY).toBeLessThan(50);

    // Landscape (760x440)
    const landscapeProject = createEmptyProject();
    const rtL = new VPadRuntime(landscapeProject);
    const routerL = new InputRouter(rtL);
    const { scene: sceneL } = renderer.buildScene(rtL, routerL.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
      showSafeArea: true,
    });
    const notchL = sceneL.children.find((c) => c.userData.kind === 'notch_overlay');
    expect(notchL).toBeDefined();
    expect(notchL?.userData.orientation).toBe('landscape');
    expect(notchL?.userData.centerX).toBeLessThan(50);
    expect(notchL?.userData.centerY).toBeCloseTo(220, 1);

    // showSafeArea: false のときは描画されない
    const { scene: sceneOff } = renderer.buildScene(rtL, routerL.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
      showSafeArea: false,
    });
    expect(sceneOff.children.some((c) => c.userData.kind === 'notch_overlay')).toBe(false);
    renderer.dispose();
  });

  test('実機セーフエリア設定時は仮想ノッチを描画しない', () => {
    const runtime = new VPadRuntime(createEmptyProject());
    runtime.setDeviceSafeArea({ top: 0, right: 34, bottom: 0, left: 47 });
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();
    const { scene } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
      showSafeArea: true,
    });
    expect(scene.children.some((c) => c.userData.kind === 'notch_overlay')).toBe(false);
    renderer.dispose();
  });

  test('ui_hud 部品が描画され、showHud=false のときは非表示になる', () => {
    const project = createEmptyProject();
    const hud = createDefaultControl('ui_hud', 100, 30, 'hud_status', 'top-left');
    project.controls.push(hud);

    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();

    const { scene: sceneOn } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: true,
    });
    expect(sceneOn.children.some((c) => c.userData.kind === 'hud_widget')).toBe(true);

    const { scene: sceneOff } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
    });
    expect(sceneOff.children.some((c) => c.userData.kind === 'hud_widget')).toBe(false);
    renderer.dispose();
  });

  test('ui_inventory_slots の斜め(diagonal)と扇形(fan)レイアウトが描画される', () => {
    const project = createEmptyProject();
    const fanInv = createDefaultControl('ui_inventory_slots', -120, -100, 'inv_fan', 'right');
    fanInv.behavior = {
      visibleSlots: 4,
      maxSlots: 4,
      slotLayout: 'fan',
      fanRadius: 90,
      fanStartAngle: -160,
      fanSweepAngle: 90,
    };
    project.controls.push(fanInv);

    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();

    const { scene } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
    });
    const slots = scene.children.filter((c) => c.userData.kind === 'inventory_slot');
    expect(slots).toHaveLength(4);
    expect(scene.children.some((c) => c.userData.kind === 'inventory_bar')).toBe(false);
    renderer.dispose();
  });

  test('ui_inventory_slots の diagonal 配置はプラスY座標の回転 Group として描画される', () => {
    const project = createEmptyProject();
    const diagInv = createDefaultControl('ui_inventory_slots', -120, -100, 'inv_diag', 'right');
    diagInv.behavior = { visibleSlots: 3, maxSlots: 6, slotLayout: 'diagonal', slotAngle: -30 };
    diagInv.transform = { ...diagInv.transform, w: 148, h: 52 };
    project.controls.push(diagInv);

    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();
    const { scene } = renderer.buildScene(runtime, router.getVisualState(), {
      showGrid: false,
      showThumbZone: false,
      showAnnotations: false,
      showHud: false,
    });

    const rotatedGroup = scene.children.find((c) => c.type === 'Group' && c.rotation.z !== 0);
    expect(rotatedGroup).toBeDefined();
    expect(rotatedGroup?.position.x).toBeCloseTo(640, 1);
    expect(rotatedGroup?.position.y).toBeCloseTo(340, 1);
    expect(rotatedGroup?.rotation.z).toBeCloseTo((-30 * Math.PI) / 180, 4);
    renderer.dispose();
  });
  test('上スライド切替スライダーが未操作・タッチ時(A)・上スライド時(B)でバー位置と強調色を切り替える', () => {
    const project = createEmptyProject();
    project.controls.push(createDefaultControl('ui_shift_slider', 0, -100, 'shift1', 'center'));
    const runtime = new VPadRuntime(project);
    const router = new InputRouter(runtime);
    const renderer = new WireframeRenderer();
    const opts = { showGrid: false, showThumbZone: false, showAnnotations: false, showHud: false };
    const findBar = (scene: THREE.Scene) => scene.children.find((c) => c.userData.kind === 'shift_slider_bar');

    const idle = renderer.buildScene(runtime, router.getVisualState(), opts).scene;
    expect(idle.children.filter((c) => c.userData.kind === 'shift_slider_label')).toHaveLength(2);
    expect(idle.children.some((c) => c.userData.kind === 'shift_slider_outline')).toBe(true);
    expect(findBar(idle)?.userData.stage).toBe('A');
    expect(idle.children.some((c) => c.userData.kind === 'shift_slider_bar_fill')).toBe(false);
    const idleBarY = findBar(idle)?.userData.centerY as number;

    // 中心 (380, 340)：既定の攻撃ボタン（右下）と重ならない位置
    router.pointerDown(1, 380, 360, 0);
    const touched = renderer.buildScene(runtime, router.getVisualState(), opts).scene;
    const fillA = touched.children.find((c) => c.userData.kind === 'shift_slider_bar_fill') as THREE.Mesh;
    expect(fillA.userData.stage).toBe('A');
    expect((fillA.material as THREE.MeshBasicMaterial).color.getHexString()).toBe('16a34a');

    router.pointerMove(1, 380, 300, 40);
    const slid = renderer.buildScene(runtime, router.getVisualState(), opts).scene;
    const fillB = slid.children.find((c) => c.userData.kind === 'shift_slider_bar_fill') as THREE.Mesh;
    expect(fillB.userData.stage).toBe('B');
    expect((fillB.material as THREE.MeshBasicMaterial).color.getHexString()).toBe('d97706');
    expect(findBar(slid)?.userData.centerY as number).toBeLessThan(idleBarY);
    renderer.dispose();
  });
});

describe('WireframeRenderer 編集オーバーレイ', () => {
  test('範囲選択矩形（marquee）指定時に選択範囲の枠と塗りがシーンへ追加される', () => {
    const runtime = new VPadRuntime(createEmptyProject(), { editMode: true });
    const renderer = new WireframeRenderer();
    const visual = new InputRouter(runtime).getVisualState();
    const baseOptions = { showGrid: false, showThumbZone: false, showAnnotations: false, showHud: false };

    const without = renderer.buildScene(runtime, visual, {
      ...baseOptions,
      editOverlay: { boxes: [], guideX: null, guideY: null },
    });
    expect(without.scene.children.some((c) => c.userData.kind === 'marquee')).toBe(false);

    const withMarquee = renderer.buildScene(runtime, visual, {
      ...baseOptions,
      editOverlay: { boxes: [], guideX: null, guideY: null, marquee: { x: 10, y: 20, w: 100, h: 60 } },
    });
    expect(withMarquee.scene.children.filter((c) => c.userData.kind === 'marquee').length).toBe(2);
    renderer.dispose();
  });
});
