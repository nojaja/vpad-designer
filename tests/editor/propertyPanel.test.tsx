import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, test } from 'vitest';
import '../../src/i18n/index.ts';
import { ActorInspector, ControlInspector } from '../../src/editor/PropertyPanel.tsx';
import { useEditorStore } from '../../src/editor/store/editorStore.ts';
import { createDefaultLayers, createEmptyProject } from '../../src/schema/presets.ts';

describe('PropertyPanel', () => {
  beforeEach(() => {
    useEditorStore.getState().loadProject(createEmptyProject());
  });

  test('コントローラ部品インスペクタはID表示と名称入力欄を描画し、名称変更とUndoが動作する', () => {
    const store = useEditorStore.getState();
    const ctrl = store.draftDocument.controls[0];
    const actors = store.draftDocument.actors;
    const layers = store.draftDocument.layers ?? createDefaultLayers();
    expect(ctrl).toBeDefined();

    const html = renderToStaticMarkup(<ControlInspector control={ctrl} actors={actors} layers={layers} />);
    expect(html).toContain(`value="${ctrl.id}"`);
    expect(html).toContain(`value="${ctrl.name}"`);
    expect(html).toContain('readOnly=""');

    store.updateControl(ctrl.id, { name: 'ダッシュボタン' });
    const updatedCtrl = useEditorStore.getState().draftDocument.controls[0];
    expect(updatedCtrl.name).toBe('ダッシュボタン');

    const updatedHtml = renderToStaticMarkup(
      <ControlInspector control={updatedCtrl} actors={actors} layers={layers} />,
    );
    expect(updatedHtml).toContain('value="ダッシュボタン"');

    store.undo();
    expect(useEditorStore.getState().draftDocument.controls[0].name).toBe(ctrl.name);
  });

  test('ダミーアクターインスペクタはID表示と名称入力欄を描画し、名称変更が動作する', () => {
    const store = useEditorStore.getState();
    const actor = store.draftDocument.actors[0];
    expect(actor).toBeDefined();

    const html = renderToStaticMarkup(<ActorInspector actor={actor} />);
    expect(html).toContain(`value="${actor.id}"`);
    expect(html).toContain(`value="${actor.name}"`);
    expect(html).toContain('readOnly=""');

    store.updateActor(actor.id, { name: 'メインプレイヤー' });
    const updatedActor = useEditorStore.getState().draftDocument.actors[0];
    expect(updatedActor.name).toBe('メインプレイヤー');

    const updatedHtml = renderToStaticMarkup(<ActorInspector actor={updatedActor} />);
    expect(updatedHtml).toContain('value="メインプレイヤー"');
  });
});
