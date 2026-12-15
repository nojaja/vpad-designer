import jsQR from 'jsqr';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { extractRoomIdFromQrText } from './clientConnection.ts';

/**
 * 1. 処理名: QrScannerPanel プロパティ型
 * 2. 処理概要: QRスキャン成功時のルームID通知とキャンセル操作を受け取る
 * 3. 実装理由: 接続選択画面からカメラ起動・QR読み取りフローを分離するため
 */
export interface QrScannerPanelProps {
  onDetected: (roomId: string) => void;
  onCancel: () => void;
}

/**
 * 1. 処理名: カメラストリーム停止ヘルパー
 * 2. 処理概要: 取得済み MediaStream の全トラックを停止しカメラを解放する
 * 3. 実装理由: スキャン完了時・キャンセル時・アンマウント時のカメラ占有を防ぐため
 *
 * @param stream MediaStream（未取得時は null）
 * @returns なし
 */
function stopMediaStream(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    track.stop();
  }
}

/**
 * 1. 処理名: ビデオフレームQR解析ヘルパー
 * 2. 処理概要: video 要素の現在フレームを canvas へ転写し jsQR でルームIDを抽出する
 * 3. 実装理由: スキャンループ内の認知的複雑度を抑え描画と解析を単一責務にするため
 *
 * @param video HTMLVideoElement
 * @param canvas 作業用 HTMLCanvasElement
 * @returns 検出したルームID（未検出・不正時は null）
 */
export function scanVideoFrameForRoomId(video: HTMLVideoElement, canvas: HTMLCanvasElement): string | null {
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return null;
  }
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: 'dontInvert',
  });
  return decoded ? extractRoomIdFromQrText(decoded.data) : null;
}

/**
 * 1. 処理名: カメラエラー翻訳キー型
 * 2. 処理概要: QRスキャナーのカメラ起動失敗理由に対応する翻訳キーを定義する
 * 3. 実装理由: 表示時の言語設定に応じて動的にエラー文言を切り替えるため
 */
type CameraErrorKey = 'qrScanner.cameraHttpsError' | 'qrScanner.cameraPermissionError' | 'qrScanner.cameraStartError';

/**
 * 1. 処理名: カメラ起動エラーメッセージキー変換ヘルパー
 * 2. 処理概要: getUserMedia の失敗理由に応じた翻訳キーを返す
 * 3. 実装理由: HTTPS 未対応やカメラ権限拒否時にユーザーが原因と代替手段を把握できるようにするため
 *
 * @param err 例外オブジェクト
 * @returns エラー翻訳キー
 */
function resolveCameraErrorKey(err: unknown): CameraErrorKey {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'qrScanner.cameraHttpsError';
  }
  if (err instanceof DOMException && err.name === 'NotAllowedError') {
    return 'qrScanner.cameraPermissionError';
  }
  return 'qrScanner.cameraStartError';
}

/**
 * 1. 処理名: スマホカメラQRスキャナーパネル
 * 2. 処理概要: 背面カメラを起動してPC共有QRコードを読み取り、ルームIDを返す
 * 3. 実装理由: 「新規接続」ボタンからアプリ内で完結して別ルームへ接続するため
 *
 * @param props QrScannerPanelProps
 * @returns JSX要素
 */
export function QrScannerPanel(props: QrScannerPanelProps) {
  const { onDetected, onCancel } = props;
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const [cameraErrorKey, setCameraErrorKey] = useState<CameraErrorKey | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [manualInvalid, setManualInvalid] = useState(false);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;
    let rafId = 0;

    const tick = () => {
      if (!active) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas) {
        const found = scanVideoFrameForRoomId(video, canvas);
        if (found) {
          stopMediaStream(stream);
          onDetectedRef.current(found);
          return;
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraErrorKey(resolveCameraErrorKey(null));
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stopMediaStream(stream);
          return;
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
          rafId = window.requestAnimationFrame(tick);
        }
      } catch (err) {
        if (active) {
          setCameraErrorKey(resolveCameraErrorKey(err));
        }
      }
    };

    void startCamera();

    return () => {
      active = false;
      window.cancelAnimationFrame(rafId);
      stopMediaStream(stream);
    };
  }, []);

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    const roomId = extractRoomIdFromQrText(manualInput);
    if (!roomId) {
      setManualInvalid(true);
      return;
    }
    setManualInvalid(false);
    onDetected(roomId);
  };

  return (
    <div className="mx-4 w-full max-w-sm rounded-xl border border-slate-800 bg-slate-900 p-4 text-xs text-slate-200 shadow-2xl">
      <div className="mb-3 flex items-center justify-between">
        <span className="font-semibold text-slate-100">{t('qrScanner.title')}</span>
        <button
          type="button"
          onClick={onCancel}
          className="rounded border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
        >
          {t('common.back')}
        </button>
      </div>

      {cameraErrorKey ? (
        <div className="rounded-lg border border-amber-700/60 bg-amber-950/40 p-3 text-amber-200">
          {t(cameraErrorKey)}
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-lg border border-slate-700 bg-black">
          <video ref={videoRef} playsInline muted className="aspect-square w-full object-cover" />
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-44 w-44 rounded-lg border-2 border-emerald-400/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
          </div>
          <canvas ref={canvasRef} className="hidden" />
        </div>
      )}

      <form onSubmit={handleManualSubmit} className="mt-3 space-y-2 border-t border-slate-800 pt-3">
        <label className="block text-[11px] text-slate-400">
          {t('qrScanner.manualInputLabel')}
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder={t('qrScanner.manualInputPlaceholder')}
            className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 outline-none focus:border-sky-500"
          />
        </label>
        {manualInvalid && <p className="text-[11px] text-red-400">{t('qrScanner.manualInputInvalid')}</p>}
        <button
          type="submit"
          className="w-full rounded bg-slate-800 py-1.5 font-medium text-slate-200 hover:bg-slate-700"
        >
          {t('qrScanner.connectButton')}
        </button>
      </form>
    </div>
  );
}
