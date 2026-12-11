import { beforeEach, describe, expect, test, vi } from 'vitest';
import { openProjectFromFile, resetFileHandle, saveProjectToFile } from '../../src/io/fileAccess.ts';
import { createEmptyProject } from '../../src/schema/presets.ts';

describe('fileAccess', () => {
  beforeEach(() => {
    resetFileHandle();
    vi.restoreAllMocks();
  });

  test('File System Access API 対応環境で保存と上書き保存ができる', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const createWritable = vi.fn().mockResolvedValue({ write, close });
    const mockHandle = { name: 'custom.vpad.json', createWritable };
    const showSaveFilePicker = vi.fn().mockResolvedValue(mockHandle);

    vi.stubGlobal('window', { showSaveFilePicker });

    const project = createEmptyProject();
    const first = await saveProjectToFile(project, false);
    expect(first.ok).toBe(true);
    expect(first.fileName).toBe('custom.vpad.json');
    expect(showSaveFilePicker).toHaveBeenCalledTimes(1);

    // 2回目はピッカーを出さずに上書き保存
    const second = await saveProjectToFile(project, false);
    expect(second.ok).toBe(true);
    expect(showSaveFilePicker).toHaveBeenCalledTimes(1);
    expect(createWritable).toHaveBeenCalledTimes(2);
  });

  test('File System Access API で不正な JSON を読み込んだ場合はバリデーションエラーを返す', async () => {
    const getFile = vi.fn().mockResolvedValue({
      name: 'broken.vpad.json',
      text: vi.fn().mockResolvedValue('{"invalid": true}'),
    });
    const showOpenFilePicker = vi.fn().mockResolvedValue([{ getFile }]);
    vi.stubGlobal('window', { showOpenFilePicker });

    const res = await openProjectFromFile();
    expect(res.ok).toBe(false);
    expect(res.error).toBeDefined();
  });

  test('File System Access API で有効なプロジェクトを読み込める', async () => {
    const project = createEmptyProject();
    const getFile = vi.fn().mockResolvedValue({
      name: 'valid.vpad.json',
      text: vi.fn().mockResolvedValue(JSON.stringify(project)),
    });
    const showOpenFilePicker = vi.fn().mockResolvedValue([{ getFile }]);
    vi.stubGlobal('window', { showOpenFilePicker });

    const res = await openProjectFromFile();
    expect(res.ok).toBe(true);
    expect(res.project?.meta.id).toBe(project.meta.id);
  });
});
