'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CameraIcon, ArrowLeftIcon, BoltIcon } from './icons';
import type { Roi } from '@/lib/imagePreprocess';
import { ANALYSIS_HEIGHT, findFrameIssue, glareRatio, measureDetail, motionBetween, toGray, type FrameIssue, type GrayFrame } from '@/lib/frameQuality';
import { computeFrameRect, frameRectToRoi, type Rect } from '@/lib/cardFrame';

export interface IneCaptureResult {
  /** Frame completo, sin recortar: es la copia que se archiva como respaldo. */
  blob: Blob;
  /** Recorte del marco guía, normalizado al frame de video. Lo consume el OCR. */
  roi: Roi;
  /** Parte del frame que se vio en pantalla; el resto lo recorta `object-fit: cover`. */
  view: Roi;
  /** El marco es vertical y el texto del INE horizontal: hay que deshacer el giro. */
  rotateDeg: -90;
}

interface IneCameraProps {
  side: 'front' | 'back';
  stepLabel: string;
  /** Dispara sola cuando el encuadre sirve. Al repetir una foto conviene dejarla en manual. */
  isAutomatic: boolean;
  onCapture: (result: IneCaptureResult) => void;
  onCancel: () => void;
  /** Salida de emergencia si la cámara del navegador no cooperó. */
  onPickFile?: (file: File) => void;
}

// `torch` y `focusMode` son extensiones de la spec de media capture que todavía no
// están en lib.dom.d.ts. Se declaran aquí en vez de castear a `any` para que el
// compilador siga cuidando el resto del objeto de constraints.
interface ExtendedConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
  focusMode?: string;
}

const ANALYSIS_INTERVAL_MS = 250;
/** Cuadros buenos seguidos antes de disparar: evita la foto movida al acomodar la credencial. */
const STEADY_FRAMES = 4;
const OVERVIEW_WIDTH = 120;

const ISSUE_HINTS: Record<FrameIssue, string> = {
  dark: 'Falta luz. Acércate a una ventana o usa la linterna.',
  glare: 'Hay un reflejo. Inclina un poco la credencial.',
  moving: 'Mantén firme el teléfono.',
  blurry: 'Aún no se ve nítida. Llena el marco y espera a que enfoque.',
};

type ExtendedConstraints = MediaTrackConstraints & { advanced?: ExtendedConstraintSet[] };

interface ExtendedCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
}

export function IneCamera({ side, stepLabel, isAutomatic, onCapture, onCancel, onPickFile }: IneCameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isStreaming, setIsStreaming] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [error, setError] = useState('');
  const [frame, setFrame] = useState<Rect | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [issue, setIssue] = useState<FrameIssue | null | undefined>(undefined);

  // Bloqueo de orientación mientras la cámara está abierta. El manifest ya declara
  // `orientation: portrait`, pero eso sólo aplica a la PWA instalada; este lock cubre
  // además el caso de pestaña normal en los navegadores que lo permiten. Falla en
  // silencio donde no está soportado (Safari, o fuera de pantalla completa).
  useEffect(() => {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    orientation?.lock?.('portrait').catch(() => {});
    return () => {
      try {
        screen.orientation?.unlock?.();
      } catch {
        /* no soportado */
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const startCamera = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            // La CURP mide ~2 mm: cada píxel de más sobre la credencial cuenta. Alto y ancho
            // van en vertical y en la misma proporción (9:16); si el navegador entrega el
            // cuadro acostado, `object-fit: cover` recorta los lados y se pierde el 40%.
            width: { ideal: 2160 },
            height: { ideal: 3840 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const [track] = stream.getVideoTracks();
        // El enfoque continuo y la linterna no están en todos los navegadores;
        // se intentan y si no existen, se sigue sin ellos.
        try {
          await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] } as ExtendedConstraints);
        } catch {
          /* no soportado */
        }
        const capabilities = track.getCapabilities?.() as ExtendedCapabilities | undefined;
        setTorchAvailable(Boolean(capabilities?.torch));

        setIsStreaming(true);
      } catch {
        setError('No se pudo abrir la cámara. Revisa el permiso o usa una foto de tu galería.');
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  // El marco se recalcula ante cualquier cambio de tamaño (rotación, barra del navegador).
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const update = () => {
      const { width, height } = element.getBoundingClientRect();
      if (width > 0 && height > 0) setFrame(computeFrameRect(width, height));
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const toggleTorch = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torchOn }] } as ExtendedConstraints);
      setTorchOn((previous) => !previous);
    } catch {
      setTorchAvailable(false);
    }
  }, [torchOn]);

  const handleCapture = useCallback(async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!video || !canvas || !container || !frame || isCapturing) return;

    setIsCapturing(true);
    try {
      const videoW = video.videoWidth;
      const videoH = video.videoHeight;
      if (!videoW || !videoH) return;

      canvas.width = videoW;
      canvas.height = videoH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, videoW, videoH);

      const { width: containerW, height: containerH } = container.getBoundingClientRect();
      const roi = frameRectToRoi(frame, containerW, containerH, videoW, videoH);

      const view = frameRectToRoi({ left: 0, top: 0, width: containerW, height: containerH }, containerW, containerH, videoW, videoH);

      const blob = await new Promise<Blob | null>((resolve) =>
        // Calidad alta: cada artefacto de compresión sobre un carácter de 2 mm es
        // un carácter que el OCR ya no va a acertar.
        canvas.toBlob((result) => resolve(result), 'image/jpeg', 0.95),
      );
      if (blob) onCapture({ blob, roi, view, rotateDeg: -90 });
    } finally {
      setIsCapturing(false);
    }
  }, [frame, isCapturing, onCapture]);

  useEffect(() => {
    if (!isStreaming || !frame) return;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    let previous: GrayFrame | null = null;
    let steadyFrames = 0;

    const grab = (sx: number, sy: number, sw: number, sh: number, width: number, height: number) => {
      canvas.width = width;
      canvas.height = height;
      context!.drawImage(videoRef.current!, sx, sy, sw, sh, 0, 0, width, height);
      return toGray(context!.getImageData(0, 0, width, height).data, width, height);
    };

    const analyze = () => {
      const video = videoRef.current;
      const container = containerRef.current;
      if (!context || !container || !video?.videoWidth || document.hidden) return;
      const { videoWidth, videoHeight } = video;
      const { width, height } = container.getBoundingClientRect();
      const roi = frameRectToRoi(frame, width, height, videoWidth, videoHeight);
      const [x, y, w, h] = [roi.x * videoWidth, roi.y * videoHeight, roi.w * videoWidth, roi.h * videoHeight];

      const overview = grab(x, y, w, h, OVERVIEW_WIDTH, Math.round((OVERVIEW_WIDTH * h) / w));
      const detail = measureDetail(grab(x, y, w, h, Math.round((ANALYSIS_HEIGHT * w) / h), ANALYSIS_HEIGHT));
      const found = findFrameIssue(detail, glareRatio(overview), motionBetween(overview, previous));
      previous = overview;
      setIssue(found);

      steadyFrames = found ? 0 : steadyFrames + 1;
      if (isAutomatic && steadyFrames >= STEADY_FRAMES) {
        steadyFrames = 0;
        handleCapture();
      }
    };

    const timer = setInterval(analyze, ANALYSIS_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [isStreaming, frame, isAutomatic, handleCapture]);

  const hint = issue
    ? ISSUE_HINTS[issue]
    : issue === null
      ? isAutomatic
        ? 'Listo, no te muevas…'
        : 'Se ve bien. Toma la foto.'
      : 'Gira la credencial y llena el marco. Busca luz pareja y evita reflejos.';

  const title = side === 'front' ? 'Frente del INE' : 'Reverso del INE';

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      <header className="flex flex-shrink-0 items-center justify-between px-2 py-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button
          onClick={onCancel}
          className="flex items-center gap-1 rounded-xl px-3 py-2 text-sm text-white/90 active:bg-white/10"
        >
          <ArrowLeftIcon className="h-5 w-5" />
          Atrás
        </button>
        <div className="text-center">
          <p className="text-sm font-semibold text-white">{title}</p>
          <p className="text-[11px] text-white/50">{stepLabel}</p>
        </div>
        {torchAvailable ? (
          <button
            onClick={toggleTorch}
            aria-pressed={torchOn}
            aria-label="Linterna"
            className={`rounded-xl p-2.5 active:bg-white/10 ${torchOn ? 'text-amber-300' : 'text-white/70'}`}
          >
            <BoltIcon className="h-5 w-5" />
          </button>
        ) : (
          <span className="w-11" />
        )}
      </header>

      <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 h-full w-full object-cover"
        />

        {isStreaming && frame && (
          <div className="pointer-events-none absolute inset-0">
            {/* El box-shadow gigante oscurece todo lo que queda fuera del marco
                sin tener que calcular cuatro rectángulos de máscara. */}
            <div
              className="absolute rounded-3xl"
              style={{
                left: frame.left,
                top: frame.top,
                width: frame.width,
                height: frame.height,
                boxShadow: '0 0 0 9999px rgba(0,0,0,0.6)',
              }}
            />
            <div
              className={`absolute rounded-3xl border-2 transition-colors ${issue === null ? 'border-accent' : 'border-white/30'}`}
              style={{ left: frame.left, top: frame.top, width: frame.width, height: frame.height }}
            >
              <span className="absolute -left-px -top-px h-9 w-9 rounded-tl-3xl border-l-4 border-t-4 border-primary" />
              <span className="absolute -right-px -top-px h-9 w-9 rounded-tr-3xl border-r-4 border-t-4 border-primary" />
              <span className="absolute -bottom-px -left-px h-9 w-9 rounded-bl-3xl border-b-4 border-l-4 border-primary" />
              <span className="absolute -bottom-px -right-px h-9 w-9 rounded-br-3xl border-b-4 border-r-4 border-primary" />

              {/* Pista de orientación: el texto de la credencial va de pie dentro
                  del marco, así que se rotula girado igual que hay que girarla. */}
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="rotate-90 text-[11px] font-medium tracking-[0.3em] text-white/25">
                  {side === 'front' ? 'FRENTE' : 'REVERSO'}
                </span>
              </span>
            </div>
          </div>
        )}

        {!isStreaming && !error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
            <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/20 border-t-white/80" />
            <p className="text-sm text-white/60">Abriendo cámara...</p>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/15">
              <CameraIcon className="h-7 w-7 text-red-400" />
            </div>
            <p className="text-sm text-red-300">{error}</p>
          </div>
        )}

        <canvas ref={canvasRef} className="hidden" />
      </div>

      <footer className="flex-shrink-0 px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
        <p role="status" className="mb-4 min-h-10 text-center text-[15px] leading-5 text-white/80">
          {hint}
        </p>

        <div className="flex items-center justify-between">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="w-20 text-left text-xs text-white/50 active:text-white/80"
          >
            Galería
          </button>

          <button
            onClick={handleCapture}
            disabled={!isStreaming || isCapturing}
            aria-label="Capturar"
            className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-white/15 ring-4 ring-white/30 transition active:scale-95 disabled:opacity-40"
          >
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white">
              <CameraIcon className="h-6 w-6 text-black" />
            </span>
          </button>

          <button onClick={onCancel} className="w-20 text-right text-xs text-white/50 active:text-white/80">
            Cancelar
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            // Sin marco de referencia no hay ROI: se procesa la imagen completa.
            if (file && onPickFile) onPickFile(file);
          }}
        />
      </footer>
    </div>
  );
}
