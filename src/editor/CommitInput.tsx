import { type InputHTMLAttributes, type KeyboardEvent, useEffect, useRef, useState } from 'react';

/**
 * 1. 処理名: 確定型入力欄プロパティ型
 * 2. 処理概要: 外部値と確定コールバック、およびその他の input 属性を受け取る
 * 3. 実装理由: 入力途中の値をストアへ反映せず、確定時のみ反映する入力欄を共通化するため
 */
export interface CommitInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'onKeyDown'> {
  value: string | number | undefined;
  onCommit: (raw: string) => void;
}

/**
 * 1. 処理名: 確定型入力欄コンポーネント
 * 2. 処理概要: 入力中はローカルに値を保持し、フォーカスアウトまたは Enter で onCommit を呼ぶ（Esc で取り消し）
 * 3. 実装理由: プロパティパネルの値をキー入力ごとではなく確定時にのみ反映し、途中値での再描画や履歴汚染を防ぐため
 *
 * @param props CommitInputProps
 * @returns JSX要素
 */
export function CommitInput(props: CommitInputProps) {
  const { value, onCommit, ...rest } = props;
  const external = value === undefined ? '' : String(value);
  const [draft, setDraft] = useState(external);
  const [syncVersion, setSyncVersion] = useState(0);
  const draftRef = useRef(external);
  const externalRef = useRef(external);
  const editingRef = useRef(false);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  externalRef.current = external;

  // biome-ignore lint/correctness/useExhaustiveDependencies: syncVersion は確定後に外部値へ再同期させるためのトリガー
  useEffect(() => {
    if (editingRef.current) return;
    draftRef.current = external;
    setDraft(external);
  }, [external, syncVersion]);

  useEffect(
    () => () => {
      if (editingRef.current && draftRef.current !== externalRef.current) {
        onCommitRef.current(draftRef.current);
      }
    },
    [],
  );

  const commit = () => {
    const wasEditing = editingRef.current;
    editingRef.current = false;
    if (wasEditing && draftRef.current !== externalRef.current) onCommitRef.current(draftRef.current);
    setSyncVersion((v) => v + 1);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
      return;
    }
    if (e.key === 'Escape') {
      editingRef.current = false;
      draftRef.current = externalRef.current;
      setDraft(externalRef.current);
      e.currentTarget.blur();
    }
  };

  return (
    <input
      {...rest}
      value={draft}
      onChange={(e) => {
        editingRef.current = true;
        draftRef.current = e.target.value;
        setDraft(e.target.value);
      }}
      onBlur={commit}
      onKeyDown={handleKeyDown}
    />
  );
}
