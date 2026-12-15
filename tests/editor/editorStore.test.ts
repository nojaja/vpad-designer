import { beforeEach, describe, expect, test } from 'vitest';
import { buildClipboardPayload } from '../../src/editor/clipboard.ts';
import { useEditorStore } from '../../src/editor/store/editorStore.ts';
import { createEmptyProject } from '../../src/schema/presets.ts';

describe('editorStore', () => {
  beforeEach(() => {
    useEditorStore.getState().loadProject(createEmptyProject());
  });

  test('部品の追加・移動・Undo/Redoが正しく動作する', () => {
    const store = useEditorStore.getState();
    const initialCount = store.draftDocument.controls.length;

    store.addControl('ui_button', 500, 300);
    expect(useEditorStore.getState().draftDocument.controls).toHaveLength(initialCount + 1);
    const added = useEditorStore.getState().draftDocument.controls[initialCount];
    expect(added.layer).toBe('right');
    expect(added.transform.x).toBe(-260);

    const addedId = added.id;
    store.updateControl(addedId, { transform: { x: -240, y: -130, r: 36 } });
    expect(useEditorStore.getState().draftDocument.controls[initialCount].transform.x).toBe(-240);

    store.undo();
    expect(useEditorStore.getState().draftDocument.controls[initialCount].transform.x).toBe(-260);

    store.redo();
    expect(useEditorStore.getState().draftDocument.controls[initialCount].transform.x).toBe(-240);

    store.changeControlLayer(addedId, 'left');
    const moved = useEditorStore.getState().draftDocument.controls[initialCount];
    expect(moved.layer).toBe('left');
    expect(moved.transform.x).toBe(520);
  });

  test('実行と停止で lastRunSnapshot が分離され、draftDocument が保持される', () => {
    const store = useEditorStore.getState();
    store.startRun();
    const stateRunning = useEditorStore.getState();
    expect(stateRunning.isRunning).toBe(true);
    expect(stateRunning.runRevision).toBe(1);
    expect(stateRunning.lastRunSnapshot?.meta.id).toBe(stateRunning.draftDocument.meta.id);

    store.stopRun();
    expect(useEditorStore.getState().isRunning).toBe(false);
    expect(useEditorStore.getState().lastRunSnapshot?.meta.id).toBe(stateRunning.draftDocument.meta.id);
  });

  test('キャンバスの向き切替で幅と高さがスワップされる', () => {
    const store = useEditorStore.getState();
    const { width, height } = store.draftDocument.canvas;
    store.updateCanvas({ orientation: 'portrait', width: height, height: width });
    const updated = useEditorStore.getState().draftDocument.canvas;
    expect(updated.orientation).toBe('portrait');
    expect(updated.width).toBe(height);
    expect(updated.height).toBe(width);
  });

  test('アクター追加・複製・並び替え・削除・表示トグルが動作する', () => {
    const store = useEditorStore.getState();
    store.addActor('actor_chest', 300, 200);
    const addedActorId = useEditorStore.getState().draftDocument.actors.at(-1)?.id ?? '';
    expect(addedActorId).toContain('actor_chest');
    store.updateActor(addedActorId, { name: 'ChestUpdated' });
    expect(useEditorStore.getState().draftDocument.actors.at(-1)?.name).toBe('ChestUpdated');

    const ctrlId = useEditorStore.getState().draftDocument.controls[0].id;
    store.selectItem('control', ctrlId, false);
    store.duplicateSelection();
    expect(useEditorStore.getState().draftDocument.controls).toHaveLength(3);

    const lastCtrlId = useEditorStore.getState().draftDocument.controls[2].id;
    store.reorderControl(lastCtrlId, 'down');
    expect(useEditorStore.getState().draftDocument.controls[1].id).toBe(lastCtrlId);

    store.deleteControls([lastCtrlId]);
    expect(useEditorStore.getState().draftDocument.controls).toHaveLength(2);
    store.deleteActors([addedActorId]);
    expect(useEditorStore.getState().draftDocument.actors.some((a) => a.id === addedActorId)).toBe(false);

    store.toggleDisplayOption('showGrid');
    expect(useEditorStore.getState().displayOptions.showGrid).toBe(false);

    const initialSafeArea = useEditorStore.getState().displayOptions.showSafeArea;
    store.toggleDisplayOption('showSafeArea');
    expect(useEditorStore.getState().displayOptions.showSafeArea).toBe(!initialSafeArea);
  });

  test('ui_hud を追加すると自動的に HUD レイヤーに配置される', () => {
    const store = useEditorStore.getState();
    store.addControl('ui_hud', 90, 30);
    const state = useEditorStore.getState();
    const added = state.draftDocument.controls.at(-1);
    const hudLayer = state.draftDocument.layers?.find((l) => l.name === 'HUD');
    expect(added?.type).toBe('ui_hud');
    expect(hudLayer).toBeDefined();
    expect(added?.layerId).toBe(hudLayer?.id);
  });

  test('ドラッグ移動の履歴スナップショット確定とUndo後の選択整合性が保たれる', () => {
    const store = useEditorStore.getState();
    store.addControl('ui_button', 100, 100);
    const addedId = useEditorStore.getState().draftDocument.controls.at(-1)?.id ?? '';
    const beforeDrag = structuredClone(useEditorStore.getState().draftDocument);

    // ドラッグ中の連続更新は履歴に積まない
    store.updateControl(addedId, { transform: { x: 150, y: 150, r: 34 } }, false);
    store.updateControl(addedId, { transform: { x: 200, y: 220, r: 34 } }, false);
    store.commitHistorySnapshot(beforeDrag);

    expect(useEditorStore.getState().draftDocument.controls.at(-1)?.transform.x).toBe(200);
    store.undo();
    expect(useEditorStore.getState().draftDocument.controls.at(-1)?.transform.x).toBe(100);
    store.redo();
    expect(useEditorStore.getState().draftDocument.controls.at(-1)?.transform.x).toBe(200);

    // 追加操作自体を2回Undoして削除された状態に戻した際、selectionが存在しないIDを指さない
    store.undo();
    store.undo();
    expect(useEditorStore.getState().selection).toEqual({ kind: 'canvas' });
  });

  test('レイヤーの追加・条件編集・エディタ表示切替・削除が動作する', () => {
    const store = useEditorStore.getState();
    const initialLayers = store.draftDocument.layers ?? [];
    expect(initialLayers.length).toBeGreaterThanOrEqual(1);

    store.addLayer('車両レイヤー');
    const afterAdd = useEditorStore.getState().draftDocument.layers ?? [];
    expect(afterAdd).toHaveLength(initialLayers.length + 1);
    const newLayer = afterAdd[afterAdd.length - 1];
    expect(newLayer.name).toBe('車両レイヤー');

    store.updateLayer(newLayer.id, { visibleInStates: ['in_vehicle'], editorVisible: false });
    const updatedLayer = (useEditorStore.getState().draftDocument.layers ?? []).find((l) => l.id === newLayer.id);
    expect(updatedLayer?.visibleInStates).toEqual(['in_vehicle']);
    expect(updatedLayer?.editorVisible).toBe(false);

    store.selectLayer(newLayer.id);
    store.addControl('ui_button', 500, 300);
    const addedCtrl = useEditorStore.getState().draftDocument.controls.at(-1);
    expect(addedCtrl?.layerId).toBe(newLayer.id);

    store.deleteLayer(newLayer.id);
    expect((useEditorStore.getState().draftDocument.layers ?? []).some((l) => l.id === newLayer.id)).toBe(false);
    const movedCtrl = useEditorStore.getState().draftDocument.controls.find((c) => c.id === addedCtrl?.id);
    expect(movedCtrl?.layerId).toBe(initialLayers[0].id);
  });

  test('クリップボードペイロードからコントロールおよびアクターを貼り付け・Undoできる', () => {
    const store = useEditorStore.getState();
    const origCtrl = store.draftDocument.controls[0];
    const ctrlPayload = buildClipboardPayload(store.draftDocument, { kind: 'control', ids: [origCtrl.id] });
    expect(ctrlPayload).not.toBeNull();
    if (!ctrlPayload) throw new Error('ctrlPayload is null');
    if (ctrlPayload.kind === 'control') {
      ctrlPayload.items[0].layerId = 'non_existent_layer_from_other_tab';
    }

    const beforeCount = store.draftDocument.controls.length;
    store.pasteClipboardPayload(ctrlPayload);
    const afterState = useEditorStore.getState();
    expect(afterState.draftDocument.controls).toHaveLength(beforeCount + 1);
    const pastedCtrl = afterState.draftDocument.controls[beforeCount];
    expect(pastedCtrl.id).not.toBe(origCtrl.id);
    expect(pastedCtrl.layerId).toBe(afterState.activeLayerId);
    expect(afterState.selection).toEqual({ kind: 'control', ids: [pastedCtrl.id] });

    store.undo();
    expect(useEditorStore.getState().draftDocument.controls).toHaveLength(beforeCount);

    const origActor = useEditorStore.getState().draftDocument.actors[0];
    const actorPayload = buildClipboardPayload(useEditorStore.getState().draftDocument, {
      kind: 'actor',
      ids: [origActor.id],
    });
    expect(actorPayload).not.toBeNull();
    if (!actorPayload) throw new Error('actorPayload is null');

    const beforeActors = useEditorStore.getState().draftDocument.actors.length;
    store.pasteClipboardPayload(actorPayload);
    const afterActorState = useEditorStore.getState();
    expect(afterActorState.draftDocument.actors).toHaveLength(beforeActors + 1);
    const pastedActor = afterActorState.draftDocument.actors[beforeActors];
    expect(pastedActor.id).not.toBe(origActor.id);
    expect(pastedActor.x).toBe(origActor.x + 20);
    expect(afterActorState.selection).toEqual({ kind: 'actor', ids: [pastedActor.id] });
  });

  test('updateInitialState で変数を削除すると stateMeta の該当キーも連動削除される', () => {
    const store = useEditorStore.getState();
    store.loadProject({
      ...store.draftDocument,
      initialState: { leftHanded: false, obsoleteFlag: true },
      stateMeta: {
        leftHanded: { owner: 'external' },
        obsoleteFlag: { owner: 'external' },
      },
    });
    store.updateInitialState({ leftHanded: false });
    const updated = useEditorStore.getState().draftDocument;
    expect(updated.initialState).toEqual({ leftHanded: false });
    expect(updated.stateMeta).toEqual({ leftHanded: { owner: 'external' } });
  });

  test('最前面/最背面・ドラッグ並び替え・アクター一括表示切替が動作する', () => {
    const store = useEditorStore.getState();
    store.addControl('ui_gesture_zone', 380, 220);
    const controls = useEditorStore.getState().draftDocument.controls;
    const firstId = controls[0].id;
    const gestureId = controls[controls.length - 1].id;

    store.sendControlToBack(gestureId);
    let current = useEditorStore.getState().draftDocument.controls;
    expect(current[0].id).toBe(gestureId);
    expect((current[0].zIndex ?? 0) < (current[1].zIndex ?? 0)).toBe(true);

    store.bringControlToFront(firstId);
    current = useEditorStore.getState().draftDocument.controls;
    const last = current[current.length - 1];
    expect(last.id).toBe(firstId);
    expect((last.zIndex ?? 0) > (current[0].zIndex ?? 0)).toBe(true);

    store.moveControlOrder(last.id, gestureId);
    current = useEditorStore.getState().draftDocument.controls;
    expect(current[0].id).toBe(firstId);

    store.addActor('actor_enemy', 200, 200);
    const actorsBefore = useEditorStore.getState().draftDocument.actors;
    expect(actorsBefore.length).toBeGreaterThanOrEqual(2);
    const a0 = actorsBefore[0].id;
    const a1 = actorsBefore[1].id;
    store.moveActorOrder(a1, a0);
    expect(useEditorStore.getState().draftDocument.actors[0].id).toBe(a1);

    store.toggleAllActorsVisible();
    expect(useEditorStore.getState().draftDocument.actors.every((a) => a.visible === false)).toBe(true);
    store.toggleAllActorsVisible();
    expect(useEditorStore.getState().draftDocument.actors.every((a) => a.visible === true)).toBe(true);
  });

  test('範囲選択の一括選択と追加選択が動作する', () => {
    const store = useEditorStore.getState();
    const [c0, c1] = store.draftDocument.controls.map((c) => c.id);
    store.selectItems('control', [c0]);
    expect(useEditorStore.getState().selection).toEqual({ kind: 'control', ids: [c0] });
    store.selectItems('control', [c0, c1], true);
    expect(useEditorStore.getState().selection).toEqual({ kind: 'control', ids: [c0, c1] });
    store.selectItems('control', []);
    expect(useEditorStore.getState().selection).toEqual({ kind: 'canvas' });
  });

  test('複数コントロール・アクターの一括更新が1回の履歴として記録される', () => {
    const store = useEditorStore.getState();
    const controls = store.draftDocument.controls;
    const pastLen = store.past.length;
    store.updateControls(
      controls.map((c) => ({ id: c.id, patch: { transform: { ...c.transform, x: c.transform.x + 5 } } })),
    );
    let state = useEditorStore.getState();
    expect(state.past.length).toBe(pastLen + 1);
    expect(state.draftDocument.controls.map((c) => c.transform.x)).toEqual(controls.map((c) => c.transform.x + 5));

    const actors = state.draftDocument.actors;
    store.updateActors(actors.map((a) => ({ id: a.id, patch: { x: a.x + 3 } })));
    state = useEditorStore.getState();
    expect(state.past.length).toBe(pastLen + 2);
    expect(state.draftDocument.actors.map((a) => a.x)).toEqual(actors.map((a) => a.x + 3));
  });

  test('Overrides 編集ステートの選択でプレビューステートも連動し、読込・ステート削除でリセットされる', () => {
    const store = useEditorStore.getState();
    store.setOverrideEditStateId('in_vehicle');
    let state = useEditorStore.getState();
    expect(state.overrideEditStateId).toBe('in_vehicle');
    expect(state.activePreviewStateId).toBe('in_vehicle');

    store.setOverrideEditStateId('');
    state = useEditorStore.getState();
    expect(state.overrideEditStateId).toBe('');
    expect(state.activePreviewStateId).toBe('in_vehicle');

    store.setOverrideEditStateId('in_vehicle');
    store.removeStateMachineState('in_vehicle');
    expect(useEditorStore.getState().overrideEditStateId).toBe('');

    store.setOverrideEditStateId('on_foot');
    store.loadProject(createEmptyProject());
    expect(useEditorStore.getState().overrideEditStateId).toBe('');
  });
});
