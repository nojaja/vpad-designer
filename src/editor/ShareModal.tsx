import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ConnectedPeerInfo } from '../sync/protocol.ts';
import { buildClientShareUrl } from '../sync/protocol.ts';

/**
 * 1. 処理名: ShareModal プロパティ型
 * 2. 処理概要: 共有モーダルに必要なルーム情報・接続ピア一覧・操作コールバックを定義する
 * 3. 実装理由: App 側のホストセッション管理とモーダルUIを疎結合に接続するため
 */
export interface ShareModalProps {
  open: boolean;
  roomId: string;
  runRevision: number;
  peers: ConnectedPeerInfo[];
  onClose: () => void;
  onForceResend: () => void;
  onRegenerateRoom: () => void;
  onCopySuccess: () => void;
}

/**
 * 1. 処理名: 時刻フォーマットヘルパー
 * 2. 処理概要: UNIXミリ秒を HH:MM:SS 形式のローカル時刻文字列に変換する
 * 3. 実装理由: 接続クライアント一覧の最終同期時刻を簡潔に表示するため
 *
 * @param timestampMs UNIXミリ秒
 * @param locale 表示ロケール
 * @returns フォーマット済み時刻文字列
 */
function formatSyncTime(timestampMs: number | null, locale: string): string {
  if (!timestampMs) return '--:--:--';
  return new Date(timestampMs).toLocaleTimeString(locale === 'ja' ? 'ja-JP' : 'en-US', { hour12: false });
}

/**
 * 1. 処理名: WebRTC + QR 共有モーダルコンポーネント
 * 2. 処理概要: スマホ実機接続用 QR コード・URL コピー・別タブプレビュー・接続クライアント一覧を表示する
 * 3. 実装理由: docs/specs/live-mobile-sync.md の共有モーダル仕様を実装するため
 *
 * @param props ShareModalProps
 * @returns JSX要素（閉じている場合は null）
 */
export function ShareModal(props: ShareModalProps) {
  const { open, roomId, runRevision, peers, onClose, onForceResend, onRegenerateRoom, onCopySuccess } = props;
  const { t, i18n } = useTranslation();
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const shareUrl = typeof window !== 'undefined' ? buildClientShareUrl(window.location.href, roomId) : '';

  useEffect(() => {
    if (!open || !shareUrl) return;
    let active = true;
    void QRCode.toDataURL(shareUrl, {
      width: 240,
      margin: 3,
      color: { dark: '#0f172a', light: '#ffffff' },
    }).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [open, shareUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl);
      onCopySuccess();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold">{t('shareModal.title')}</h2>
            <p className="text-xs text-slate-400">
              {t('shareModal.roomLabel')}: <span className="font-mono text-sky-300">{roomId}</span> /{' '}
              {t('shareModal.snapshotLabel')}: v{runRevision}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          <div className="shrink-0 rounded-lg bg-white p-2 shadow">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt={t('shareModal.qrAlt')} className="h-56 w-56" />
            ) : (
              <div className="flex h-56 w-56 items-center justify-center text-xs text-slate-500">
                {t('shareModal.qrGenerating')}
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-2.5 text-xs">
            <p className="text-slate-300">{t('shareModal.description')}</p>
            <div className="flex gap-2">
              <input
                readOnly
                value={shareUrl}
                className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-[11px] text-slate-300"
              />
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="shrink-0 whitespace-nowrap rounded bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500"
              >
                {t('common.copy')}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="whitespace-nowrap rounded border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-sky-300 hover:bg-slate-700"
              >
                {t('shareModal.previewInNewTab')}
              </a>
              <button
                type="button"
                onClick={onForceResend}
                className="whitespace-nowrap rounded border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-emerald-300 hover:bg-slate-700"
              >
                {t('shareModal.forceResend')}
              </button>
              <button
                type="button"
                onClick={onRegenerateRoom}
                className="whitespace-nowrap rounded border border-slate-700 bg-slate-800 px-3 py-1.5 font-medium text-amber-300 hover:bg-slate-700"
              >
                {t('shareModal.regenerateRoom')}
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 border-t border-slate-800 pt-3">
          <div className="mb-2 text-xs font-semibold text-slate-300">
            {t('shareModal.connectedClients', { count: peers.length })}
          </div>
          {peers.length === 0 ? (
            <div className="rounded border border-dashed border-slate-800 py-3 text-center text-xs text-slate-500">
              {t('shareModal.waitingConnection')}
            </div>
          ) : (
            <div className="max-h-32 space-y-1.5 overflow-y-auto">
              {peers.map((peer) => (
                <div
                  key={peer.peerId}
                  className="flex items-center justify-between rounded bg-slate-950 px-3 py-1.5 text-xs"
                >
                  <span className="truncate font-medium text-slate-200">{peer.deviceLabel}</span>
                  <div className="flex items-center gap-3 text-[11px]">
                    <span className={peer.appliedRev !== null ? 'text-emerald-400' : 'text-amber-400'}>
                      {peer.appliedRev !== null
                        ? t('shareModal.syncedRev', { rev: peer.appliedRev })
                        : t('shareModal.syncing')}
                    </span>
                    <span className="font-mono text-slate-500">{formatSyncTime(peer.lastSyncAt, i18n.language)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
