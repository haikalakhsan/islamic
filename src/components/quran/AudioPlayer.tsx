import { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Square, Volume2, WifiOff } from 'lucide-react';
import { resolveAudioPlaybackSrc } from '../../services/audioCache';

interface AudioPlayerProps {
  audioUrlPath: string;
  label?: string;
  compact?: boolean;
  className?: string;
}

type PlaybackState = 'idle' | 'loading' | 'playing' | 'error';

export function AudioPlayer({
  audioUrlPath,
  label = 'Putar',
  compact = true,
  className = '',
}: AudioPlayerProps) {
  const [state, setState] = useState<PlaybackState>('idle');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const cleanup = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup, audioUrlPath]);

  const handleToggle = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();

    if (state === 'playing' || state === 'loading') {
      cleanup();
      setState('idle');
      return;
    }

    cleanup();
    setState('loading');

    try {
      const { src, isObjectUrl } = await resolveAudioPlaybackSrc(audioUrlPath);
      if (isObjectUrl) {
        objectUrlRef.current = src;
      }

      const audio = new Audio(src);
      audioRef.current = audio;

      audio.addEventListener('ended', () => {
        cleanup();
        setState('idle');
      });
      audio.addEventListener('error', () => {
        cleanup();
        setState('error');
      });

      await audio.play();
      setState('playing');
    } catch {
      cleanup();
      setState('error');
    }
  };

  return (
    <button
      type="button"
      onClick={(e) => void handleToggle(e)}
      aria-label={state === 'playing' ? 'Hentikan audio ayat' : `Putar audio ayat`}
      title={
        state === 'error'
          ? 'Audio gagal dimuat (cek internet atau unduh cache surat)'
          : 'Murottal Mishary Rashid Alafasy (EveryAyah)'
      }
      className={`inline-flex items-center gap-1 rounded-lg transition ${
        compact ? 'p-1 hover:bg-black/5' : 'border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100'
      } ${state === 'error' ? 'text-red-600' : ''} ${className}`}
    >
      {state === 'loading' && <Loader2 className="h-4 w-4 animate-spin" />}
      {state === 'playing' && <Square className="h-4 w-4 fill-current text-emerald-700" />}
      {state === 'idle' && <Volume2 className="h-4 w-4" />}
      {state === 'error' && <WifiOff className="h-4 w-4" />}
      {!compact && (
        <span>
          {state === 'loading'
            ? 'Memuat...'
            : state === 'playing'
            ? 'Berhenti'
            : state === 'error'
            ? 'Offline'
            : label}
        </span>
      )}
    </button>
  );
}