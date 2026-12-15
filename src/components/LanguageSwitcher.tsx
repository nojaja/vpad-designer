import { useTranslation } from 'react-i18next';
import { SUPPORTED_LOCALES, type SupportedLocale } from '../i18n/index.ts';
import { useLocaleStore } from '../stores/localeStore.ts';

/**
 * 1. 処理名: LanguageSwitcher プロパティ型
 * 2. 処理概要: 言語切替セレクタのスタイル拡張クラスを定義する
 * 3. 実装理由: PCツールバーとスマホ実機ステータスチップの双方でレイアウトに馴染む見た目を指定するため
 */
export interface LanguageSwitcherProps {
  className?: string;
}

/**
 * 1. 処理名: 言語切替セレクタコンポーネント
 * 2. 処理概要: ユーザーが任意のタイミングで表示言語（英語 / 日本語）を切り替えられるセレクトボックスを描画する
 * 3. 実装理由: UI → Zustand アクション → i18n.changeLanguage の単方向フローで言語切替を提供するため
 *
 * @param props LanguageSwitcherProps
 * @returns JSX要素
 */
export function LanguageSwitcher(props: LanguageSwitcherProps) {
  const { className } = props;
  const { t } = useTranslation();
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);

  return (
    <select
      aria-label={t('common.language')}
      value={locale}
      onChange={(e) => setLocale(e.target.value as SupportedLocale)}
      className={
        className ??
        'shrink-0 whitespace-nowrap rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs text-slate-200 hover:border-slate-500 focus:border-sky-500 focus:outline-none'
      }
    >
      {SUPPORTED_LOCALES.map((code) => (
        <option key={code} value={code}>
          {code === 'en' ? t('common.english') : t('common.japanese')}
        </option>
      ))}
    </select>
  );
}
