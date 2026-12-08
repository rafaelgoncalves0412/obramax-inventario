import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';

interface CameraModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (blob: Blob) => void;
  onFallbackToFile: () => void;
}

const MAX_CAPTURE_DIMENSION = 800;
const JPEG_QUALITY = 0.65;

export function CameraModal({
  open,
  onClose,
  onCapture,
  onFallbackToFile,
}: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setCameraError(null);
    setReady(false);

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Câmera integrada indisponível neste navegador.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setReady(true);
      } catch {
        if (!cancelled) {
          setCameraError(
            'Não foi possível acessar a câmera integrada. Verifique a permissão ou use a câmera/galeria do aparelho.',
          );
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [open]);

  if (!open) return null;

  function handleTakeShot() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const scale = Math.min(
      1,
      MAX_CAPTURE_DIMENSION / Math.max(video.videoWidth, video.videoHeight),
    );
    const width = Math.max(1, Math.round(video.videoWidth * scale));
    const height = Math.max(1, Math.round(video.videoHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, width, height);
    canvas.toBlob(
      (blob) => {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }
        if (blob) {
          onCapture(blob);
        }
      },
      'image/jpeg',
      JPEG_QUALITY,
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Câmera do aplicativo"
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
    >
      <div className="flex items-center justify-between px-4 py-3 bg-black/80">
        <span className="text-sm font-bold">Foto do Palete / Volume</span>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-semibold text-white"
        >
          <X className="h-4 w-4" />
          Fechar
        </button>
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black">
        {cameraError ? (
          <div className="max-w-sm space-y-4 px-6 text-center">
            <p className="text-sm text-red-300">{cameraError}</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onFallbackToFile();
              }}
              className="min-h-[46px] w-full rounded-xl bg-[#F37021] px-4 py-2.5 text-sm font-bold text-white"
            >
              Usar câmera / galeria do aparelho
            </button>
          </div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full object-contain"
          />
        )}
      </div>

      {!cameraError && (
        <div className="flex items-center justify-center gap-4 bg-black/85 px-4 py-5">
          <button
            type="button"
            disabled={!ready}
            onClick={handleTakeShot}
            className="inline-flex min-h-[56px] items-center gap-2 rounded-full bg-[#F37021] px-8 py-3 text-base font-extrabold text-white shadow-lg active:scale-95 disabled:opacity-50"
          >
            <Camera className="h-5 w-5" />
            Capturar Foto
          </button>
        </div>
      )}
    </div>
  );
}
