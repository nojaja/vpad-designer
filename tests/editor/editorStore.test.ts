import { beforeEach, describe, expect, test } from 'vitest';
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
});
