import { describe, expect, test } from 'vitest';
import {
  buildClipboardPayload,
  CLIPBOARD_STORAGE_KEY,
  parseClipboardPayload,
  readClipboardStorage,
  serializeClipboardPayload,
  writeClipboardStorage,
} from '../../src/editor/clipboard.ts';
import { createEmptyProject } from '../../src/schema/presets.ts';

describe('clipboard', () => {
  test('選択中のコントロールおよびアクターをペイロード化し復元できる', () => {
    const project = createEmptyProject();
    const ctrlId = project.controls[0].id;
    const actorId = project.actors[0].id;

    const ctrlPayload = buildClipboardPayload(project, { kind: 'control', ids: [ctrlId] });
    expect(ctrlPayload?.kind).toBe('control');
    expect(ctrlPayload?.items).toHaveLength(1);
    if (!ctrlPayload) throw new Error('ctrlPayload is null');

    const serializedCtrl = serializeClipboardPayload(ctrlPayload);
    const parsedCtrl = parseClipboardPayload(serializedCtrl);
    expect(parsedCtrl).toEqual(ctrlPayload);

    const actorPayload = buildClipboardPayload(project, { kind: 'actor', ids: [actorId] });
    expect(actorPayload?.kind).toBe('actor');
    expect(actorPayload?.items).toHaveLength(1);
    if (!actorPayload) throw new Error('actorPayload is null');

    const serializedActor = serializeClipboardPayload(actorPayload);
    const parsedActor = parseClipboardPayload(serializedActor);
    expect(parsedActor).toEqual(actorPayload);
  });

  test('キャンバス選択や空選択、不正な文字列はnullを返す', () => {
    const project = createEmptyProject();
    expect(buildClipboardPayload(project, { kind: 'canvas' })).toBeNull();
    expect(buildClipboardPayload(project, { kind: 'control', ids: [] })).toBeNull();
    expect(buildClipboardPayload(project, { kind: 'control', ids: ['not-found'] })).toBeNull();

    expect(parseClipboardPayload('')).toBeNull();
    expect(parseClipboardPayload('plain text')).toBeNull();
    expect(parseClipboardPayload(JSON.stringify({ vpadClipboard: 2, kind: 'control', items: [] }))).toBeNull();
    expect(parseClipboardPayload(JSON.stringify({ vpadClipboard: 1, kind: 'control', items: [] }))).toBeNull();
    expect(
      parseClipboardPayload(JSON.stringify({ vpadClipboard: 1, kind: 'control', items: [{ id: '' }] })),
    ).toBeNull();
    expect(parseClipboardPayload(JSON.stringify({ vpadClipboard: 1, kind: 'actor', items: [{ id: 'a' }] }))).toBeNull();
  });

  test('localStorage経由でシリアライズ済みデータを書き込み・読み取りできる', () => {
    const store = new Map<string, string>();
    const storageMock = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };

    const samplePayload = '{"vpadClipboard":1}';
    writeClipboardStorage(samplePayload, storageMock);
    expect(store.get(CLIPBOARD_STORAGE_KEY)).toBe(samplePayload);
    expect(readClipboardStorage(storageMock)).toBe(samplePayload);
  });
});
