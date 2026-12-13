import type { VPadProject } from '../schema/types.ts';
import { validateProject } from '../schema/validator.ts';

/**
 * 1. 処理名: ファイル保存結果型
 * 2. 処理概要: saveProjectToFile の成否・ファイル名・エラー内容を返す
 * 3. 実装理由: 上書き保存完了トーストやエラー通知をUI側で一貫して扱うため
 */
export interface FileSaveResult {
  ok: boolean;
  fileName?: string;
  error?: string;
}

/**
 * 1. 処理名: ファイル読込結果型
 * 2. 処理概要: openProjectFromFile の成否・検証済みプロジェクト・エラー内容を返す
 * 3. 実装理由: スキーマバリデーション失敗時でも編集中の状態を壊さずエラー表示するため
 */
export interface FileOpenResult {
  ok: boolean;
  project?: VPadProject;
  fileName?: string;
  error?: string;
}

/**
 * 1. 処理名: File System Access API 拡張ウィンドウ型
 * 2. 処理概要: showSaveFilePicker / showOpenFilePicker のオプショナル定義を保持する
 * 3. 実装理由: TypeScript 標準 DOM 型に含まれない環境でも安全に機能判定するため
 */
interface PickerWindow {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>;
  showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]>;
}

let currentFileHandle: FileSystemFileHandle | null = null;

/**
 * 1. 処理名: ファイルハンドル初期化
 * 2. 処理概要: 保持中の FileSystemFileHandle をクリアする
 * 3. 実装理由: サンプル新規読込時やテスト間で保存先ハンドルをリセットするため
 *
 * @returns なし
 */
export function resetFileHandle(): void {
  currentFileHandle = null;
}

/**
 * 1. 処理名: プロジェクトJSON保存
 * 2. 処理概要: File System Access API でローカル保存・上書き保存し、非対応環境では Blob ダウンロードへフォールバックする
 * 3. 実装理由: ネイティブアプリ同様の Ctrl+S 上書き保存体験と全ブラウザ互換性を両立するため
 *
 * @param project 保存対象の VPadProject
 * @param forceSaveAs true の場合は常に別名保存ダイアログを開く
 * @returns 保存結果
 */
export async function saveProjectToFile(project: VPadProject, forceSaveAs = false): Promise<FileSaveResult> {
  const jsonText = JSON.stringify(project, null, 2);
  const suggestedName = `${project.meta.id || 'vpad-project'}.vpad.json`;
  const pickerWin = (typeof window !== 'undefined' ? window : {}) as unknown as PickerWindow;

  if (pickerWin.showSaveFilePicker) {
    return saveViaFileSystemApi(pickerWin.showSaveFilePicker, jsonText, suggestedName, forceSaveAs);
  }
  return saveViaBlobDownload(jsonText, suggestedName);
}

/**
 * 1. 処理名: File System Access API 経由保存
 * 2. 処理概要: 既存ハンドルへの書き込み、または showSaveFilePicker による新規保存を実行する
 * 3. 実装理由: saveProjectToFile の認知的複雑度を低く保つため
 *
 * @param showPicker showSaveFilePicker 関数
 * @param jsonText 出力JSON文字列
 * @param suggestedName 初期ファイル名
 * @param forceSaveAs 別名保存フラグ
 * @returns 保存結果
 */
async function saveViaFileSystemApi(
  showPicker: (options: unknown) => Promise<FileSystemFileHandle>,
  jsonText: string,
  suggestedName: string,
  forceSaveAs: boolean,
): Promise<FileSaveResult> {
  try {
    if (!currentFileHandle || forceSaveAs) {
      currentFileHandle = await showPicker({
        suggestedName,
        types: [{ description: 'VPad Designer Project', accept: { 'application/json': ['.vpad.json', '.json'] } }],
      });
    }
    const writable = await currentFileHandle.createWritable();
    await writable.write(jsonText);
    await writable.close();
    return { ok: true, fileName: currentFileHandle.name };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Save cancelled' };
  }
}

/**
 * 1. 処理名: テキストファイルダウンロードフォールバック
 * 2. 処理概要: File System Access API 非対応ブラウザ向けに a[download] でテキストファイルを保存させる
 * 3. 実装理由: JSON保存とMarkdown設計書出力の双方で全ブラウザ互換フォールバックを共通利用するため
 *
 * @param content 出力文字列
 * @param fileName ダウンロードファイル名
 * @param mimeType MIMEタイプ
 * @returns 保存結果
 */
function saveViaBlobDownload(content: string, fileName: string, mimeType = 'application/json'): FileSaveResult {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
  return { ok: true, fileName };
}

/**
 * 1. 処理名: 開発エージェント向け設計書エクスポート
 * 2. 処理概要: 生成済み Markdown 設計書を .vpad-spec.md としてローカル保存する（JSON用ハンドルは変更しない）
 * 3. 実装理由: .vpad.json の上書き保存状態を壊さずに別ファイルとして設計書を出力するため
 *
 * @param project 対象プロジェクト
 * @param markdownText 出力する Markdown 文字列
 * @returns 保存結果
 */
export async function exportDesignSpecToFile(project: VPadProject, markdownText: string): Promise<FileSaveResult> {
  const suggestedName = `${project.meta.id || 'vpad-project'}.vpad-spec.md`;
  const pickerWin = (typeof window !== 'undefined' ? window : {}) as unknown as PickerWindow;

  if (!pickerWin.showSaveFilePicker) {
    return saveViaBlobDownload(markdownText, suggestedName, 'text/markdown');
  }

  try {
    const handle = await pickerWin.showSaveFilePicker({
      suggestedName,
      types: [{ description: 'Markdown Design Specification', accept: { 'text/markdown': ['.md'] } }],
    });
    const writable = await handle.createWritable();
    await writable.write(markdownText);
    await writable.close();
    return { ok: true, fileName: handle.name };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Export cancelled' };
  }
}

/**
 * 1. 処理名: JSONテキスト解析・検証ヘルパー
 * 2. 処理概要: 読み込んだ文字列を JSON パースして VPadProject スキーマ検証を行う
 * 3. 実装理由: API経由と input[type=file] 経由の検証ロジックを一本化するため
 *
 * @param rawText JSON文字列
 * @param fileName ファイル名
 * @returns 読込結果
 */
function parseAndValidateProjectText(rawText: string, fileName: string): FileOpenResult {
  try {
    const parsed = JSON.parse(rawText) as unknown;
    const validation = validateProject(parsed);
    if (!validation.ok) {
      return { ok: false, error: validation.errors.join('; ') };
    }
    return { ok: true, project: validation.project, fileName };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON' };
  }
}

/**
 * 1. 処理名: プロジェクトJSON読み込み
 * 2. 処理概要: File System Access API または input[type=file] から .vpad.json を読み込み検証する
 * 3. 実装理由: ローカルプロジェクトの安全な読み込みと上書き保存用ハンドル保持のため
 *
 * @returns 読込結果
 */
export async function openProjectFromFile(): Promise<FileOpenResult> {
  const pickerWin = (typeof window !== 'undefined' ? window : {}) as unknown as PickerWindow;
  if (pickerWin.showOpenFilePicker) {
    return openViaFileSystemApi(pickerWin.showOpenFilePicker);
  }
  return openViaFileInputFallback();
}

/**
 * 1. 処理名: File System Access API 経由読み込み
 * 2. 処理概要: showOpenFilePicker で選択されたファイルを読み込み、検証成功時にハンドルを保持する
 * 3. 実装理由: openProjectFromFile の認知的複雑度を10以下に保つため
 *
 * @param showPicker showOpenFilePicker 関数
 * @returns 読込結果
 */
async function openViaFileSystemApi(
  showPicker: (options: unknown) => Promise<FileSystemFileHandle[]>,
): Promise<FileOpenResult> {
  try {
    const handles = await showPicker({
      types: [{ description: 'VPad Designer Project', accept: { 'application/json': ['.vpad.json', '.json'] } }],
      multiple: false,
    });
    const handle = handles[0];
    if (!handle) return { ok: false, error: 'No file selected' };
    const file = await handle.getFile();
    const result = parseAndValidateProjectText(await file.text(), file.name);
    if (result.ok) currentFileHandle = handle;
    return result;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Open cancelled' };
  }
}

/**
 * 1. 処理名: input要素ファイル読込フォールバック
 * 2. 処理概要: File System Access API 非対応ブラウザでファイル選択ダイアログを開いて読み込む
 * 3. 実装理由: 全環境でファイル読み込みを動作させるため
 *
 * @returns 読込結果 Promise
 */
function openViaFileInputFallback(): Promise<FileOpenResult> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.vpad.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve({ ok: false, error: 'No file selected' });
        return;
      }
      resolve(parseAndValidateProjectText(await file.text(), file.name));
    };
    input.click();
  });
}
