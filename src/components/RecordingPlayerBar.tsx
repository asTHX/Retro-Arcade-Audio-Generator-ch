import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, Share2, X } from 'lucide-react';

export const RecordingPlayerBar: React.FC<{
  blobUrl: string;
  formatExt?: string;
  isExporting: boolean;
  onExport: () => void;
  onClose: () => void;
}> = ({ blobUrl, formatExt = 'wav', isExporting, onExport, onClose }) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [blobUrl]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };

  const seekByClientX = (clientX: number) => {
    const el = audioRef.current;
    const track = trackRef.current;
    if (!el || !track || !Number.isFinite(duration) || duration <= 0) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nextTime = ratio * duration;
    el.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const formatSec = (s: number) => {
    if (!Number.isFinite(s) || s < 0) return '0:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${String(sec).padStart(2, '0')}`;
  };

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const label = formatExt.toUpperCase();

  return (
    <div className="mt-2 px-2.5 py-2 bg-[#eeeee7] border border-black/25 flex items-center gap-2 min-w-0">
      <audio
        ref={audioRef}
        src={blobUrl}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        className="hidden"
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? '暂停试听' : '试听录音'}
        className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full bg-black text-white hover:bg-gray-800 active:scale-95 transition-transform cursor-pointer"
      >
        {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" className="ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div
          ref={trackRef}
          role="slider"
          aria-label="录音试听进度"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          onPointerDown={(e) => seekByClientX(e.clientX)}
          className="w-full py-1.5 -my-1.5 cursor-pointer touch-none"
        >
          <div className="w-full h-1.5 bg-black/15 rounded-full overflow-hidden">
            <div className="h-full bg-black transition-[width] duration-75" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="flex items-center justify-between text-[11px] font-mono-ibm text-black/65 tabular-nums leading-none">
          <span>{label} 录音</span>
          <span>
            {formatSec(currentTime)} / {formatSec(duration)}
          </span>
        </div>
      </div>

      <button
        type="button"
        onClick={onExport}
        disabled={isExporting}
        className="inline-flex items-center gap-1 px-3 h-9 rounded-full bg-black text-white text-xs font-bold tracking-wider whitespace-nowrap hover:bg-gray-800 active:scale-95 disabled:opacity-50 cursor-pointer shrink-0"
      >
        <Share2 size={13} />
        <span>{isExporting ? '导出中...' : `导出 ${label}`}</span>
      </button>

      <button
        type="button"
        onClick={onClose}
        aria-label="关闭录音条"
        className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-black/10 text-black/60 hover:text-black cursor-pointer shrink-0"
      >
        <X size={15} />
      </button>
    </div>
  );
};
