import React, { useState, useEffect, useRef, useMemo } from 'react';
import { audioEngine, KitConfig, PadConfig } from './audioEngine';
import { generateLocalKit, regenerateLocalPad } from './localKitGenerator';
import {
  KitLibrary,
  loadLibrary,
  addKitToHistory,
  toggleFavoriteKit,
  syncUpdatedKit,
  renameStoredKit,
  removeStoredKit,
} from './kitStorage';
import { LibraryDrawer } from './components/LibraryDrawer';
import {
  Square,
  Download,
  ChevronDown,
  VolumeX,
  Volume2,
  Star,
  FolderHeart,
  SlidersHorizontal,
  RefreshCw,
  Minus,
  Plus,
  Sparkles,
  Cpu,
  Share2,
  X,
} from 'lucide-react';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

type EngineMode = 'ai' | 'local';

function detectDefaultEngineMode(): EngineMode {
  if (typeof window === 'undefined') return 'ai';
  const isStandaloneApk =
    !API_BASE_URL &&
    (/^(capacitor|file):/i.test(window.location.protocol) ||
      window.location.origin === 'https://localhost');
  if (isStandaloneApk || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return 'local';
  }
  return 'ai';
}

function triggerHaptic(pattern: number | number[] = 12) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore on unsupported devices
    }
  }
}

function noteToHeight(note: string | null): number {
  if (!note || note === 'null') return 0;
  const match = note.match(/([A-Ga-g])([#b]?)(-?\d+)/);
  if (!match) return 3;
  const letterMap: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  const base = letterMap[match[1].toLowerCase()] ?? 0;
  const acc = match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0;
  const octave = parseInt(match[3], 10);
  const midi = (octave + 1) * 12 + base + acc;
  // Normalize MIDI ~24..84 into 2..7 pixel height
  return Math.max(2, Math.min(7, Math.round(((midi - 24) / 60) * 5) + 2));
}

const PixelGrid = ({
  active,
  padId,
  sequence,
  currentStep,
  isTriggered,
  isLoading,
}: {
  active: boolean;
  padId: number;
  sequence?: (string | null)[];
  currentStep: number;
  isTriggered: boolean;
  isLoading?: boolean;
}) => {
  const [idleFrame, setIdleFrame] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  // Only run fallback animation timer for loading preview (no sequence)
  useEffect(() => {
    if (!isLoading && (!active || sequence)) return;
    if (reducedMotion) return;
    let req: number;
    let lastTime = performance.now();
    const animate = (time: number) => {
      if (time - lastTime > 100) {
        setIdleFrame(f => f + 1);
        lastTime = time;
      }
      req = requestAnimationFrame(animate);
    };
    req = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(req);
  }, [active, isLoading, sequence, reducedMotion]);

  const rows = 8;
  const cols = 20;

  // Precompute 16-step heights from the real note sequence (mapped to columns 2..17)
  const stepHeights = useMemo(() => {
    if (!sequence) return null;
    return Array.from({ length: 16 }, (_, i) => noteToHeight(sequence[i] ?? null));
  }, [sequence]);

  const getColor = (r: number, c: number) => {
    // Loading state animation (for global kit loading or single-pad regeneration)
    if (isLoading || (!sequence && active)) {
      const t = reducedMotion ? 0 : idleFrame;
      const dist = Math.abs(r - 4) + Math.abs(c - 10);
      const v = (dist - t + 20) % 8;
      if (v === 0) return 'bg-[#00d0e6]';
      if (v === 1 || v === 2) return 'bg-[#e649b8]';
      if (v === 3 || v === 4) return 'bg-[#f0a500]';
      return 'bg-[#2a3033]';
    }

    // Real 16-step sequence mapping onto columns 2..17 (edges 0..1 and 18..19 show subtle aura)
    if (stepHeights) {
      const stepIdx = c - 2;
      const isStepCol = stepIdx >= 0 && stepIdx < 16;

      if (!isStepCol) {
        // Side rhythm border indicators pulse cyan when this pad fires a note
        if (active && isTriggered && !reducedMotion && r >= 2 && r <= 5) {
          return 'bg-[#00d0e6]';
        }
        if (active && currentStep >= 0 && r === 7) {
          return 'bg-[#e649b8]';
        }
        return 'bg-[#2a3033]';
      }

      const noteHeight = stepHeights[stepIdx]; // 0 (rest) or 2..7
      const distFromBottom = rows - 1 - r; // 0 at bottom, 7 at top
      const isPlayhead = active && currentStep === stepIdx;
      const isRecentTrail = active && currentStep >= 0 && (currentStep - stepIdx + 16) % 16 === 1;

      if (!active) {
        // Sculpted static preview reflecting the pad's real rhythm & pitch contour
        if (noteHeight > 0 && distFromBottom < noteHeight) {
          if (distFromBottom >= noteHeight - 2) return 'bg-[#e649b8]';
          return 'bg-[#f0a500]';
        }
        // Subtle base terrain on rests for classic retro feel
        const baseH = (Math.sin(padId * 12.98 + Math.floor(c / 2) * 7.23) > 0.2 ? 2 : 1);
        if (distFromBottom < baseH) return 'bg-[#f0a500]/75';
        return 'bg-[#2a3033]';
      }

      // Active playback synced to real Tone.Draw 16-step clock
      if (isPlayhead) {
        if (noteHeight > 0) {
          const boostHeight = reducedMotion ? noteHeight : Math.min(8, noteHeight + 1);
          if (distFromBottom < boostHeight) return 'bg-[#00d0e6]';
        }
        // Subtle vertical playhead cursor on rest steps
        if (distFromBottom === 0 || distFromBottom === 7) return 'bg-[#00d0e6]';
        return 'bg-[#3b4448]';
      }

      if (noteHeight > 0 && distFromBottom < noteHeight) {
        if (isRecentTrail && !reducedMotion && distFromBottom === noteHeight - 1) {
          return 'bg-[#00d0e6]';
        }
        if (distFromBottom >= noteHeight - 2) return 'bg-[#e649b8]';
        return 'bg-[#f0a500]';
      }

      if (isTriggered && !reducedMotion && distFromBottom === 0) {
        return 'bg-[#f0a500]/60';
      }

      return 'bg-[#2a3033]';
    }

    return 'bg-[#2a3033]';
  };

  return (
    <div
      className="w-full grid gap-[1px] bg-[#1f2426] p-[1px]"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: rows * cols }).map((_, i) => {
        const r = Math.floor(i / cols);
        const c = i % cols;
        return <div key={i} className={`w-full aspect-square ${getColor(r, c)}`} />;
      })}
    </div>
  );
};

const KEYS = [
  { value: 'Random', label: '随机调式' },
  { value: 'C Major', label: 'C 大调' },
  { value: 'C Minor', label: 'C 小调' },
  { value: 'D Major', label: 'D 大调' },
  { value: 'D Minor', label: 'D 小调' },
  { value: 'E Minor', label: 'E 小调' },
  { value: 'F Major', label: 'F 大调' },
  { value: 'F# Minor', label: 'F# 小调' },
  { value: 'G Major', label: 'G 大调' },
  { value: 'G Minor', label: 'G 小调' },
  { value: 'A Major', label: 'A 大调' },
  { value: 'A Minor', label: 'A 小调' },
  { value: 'Bb Major', label: 'Bb 大调' },
  { value: 'B Minor', label: 'B 小调' },
];

const VIBES = [
  { value: 'Random', label: '随机风格' },
  { value: 'Boss Battle', label: '首领决战' },
  { value: 'Spooky Dungeon', label: '幽暗地牢' },
  { value: 'Upbeat Platformer', label: '轻快闯关' },
  { value: 'Chill Village', label: '悠闲村庄' },
  { value: 'Cyberpunk City', label: '赛博都市' },
  { value: 'Underwater Level', label: '海底关卡' },
  { value: 'Space Shooter', label: '星际射击' },
];

const PROMPT_SUGGESTIONS = [
  '雨夜霓虹像素街',
  '红白机最终Boss燃曲',
  '雪地像素小镇冒险',
  '星际跃迁舰桥警戒',
];

const PAD_TYPE_LABELS: Record<string, string> = {
  drum: '鼓组',
  bass: '贝斯',
  lead: '主音',
  chord: '和弦',
};

const PAD_KEY_HINTS = ['1', '2', '3', '4', '5', '6', '7', '8'];
const ALT_KEY_TO_INDEX: Record<string, number> = {
  q: 0,
  w: 1,
  e: 2,
  r: 3,
  a: 4,
  s: 5,
  d: 6,
  f: 7,
};

const formatKeyLabel = (rawKey: string) => {
  const matched = KEYS.find(k => k.value.toLowerCase() === rawKey.trim().toLowerCase());
  if (matched) return matched.label;
  return rawKey.replace(/\bMajor\b/gi, '大调').replace(/\bMinor\b/gi, '小调');
};

const formatVibeLabel = (rawVibe: string) => {
  const matched = VIBES.find(v => v.value === rawVibe);
  return matched ? matched.label : rawVibe;
};

const formatPadNameLines = (name: string): string[] => {
  const trimmed = name.trim();
  if (trimmed.includes(' ')) {
    return trimmed.split(/\s+/);
  }
  if (trimmed.length === 4) {
    return [trimmed.slice(0, 2), trimmed.slice(2)];
  }
  return [trimmed];
};

const XYPad = ({
  title1,
  title2,
  initialX = 0.5,
  initialY = 0.5,
  onChange,
}: {
  title1: string;
  title2: string;
  initialX?: number;
  initialY?: number;
  onChange: (x: number, y: number) => void;
}) => {
  const [x, setX] = useState(initialX);
  const [y, setY] = useState(initialY);
  const [isDragging, setIsDragging] = useState(false);
  const padRef = useRef<HTMLDivElement>(null);

  const updatePosition = (e: React.PointerEvent) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    let newX = (e.clientX - rect.left) / rect.width;
    let newY = 1.0 - (e.clientY - rect.top) / rect.height;
    newX = Math.max(0, Math.min(1, newX));
    newY = Math.max(0, Math.min(1, newY));
    setX(newX);
    setY(newY);
    onChange(newX, newY);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updatePosition(e);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    updatePosition(e);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div className="w-full h-full p-3 sm:p-4 bg-[#eeeee7] inline-flex flex-col justify-start items-start gap-3 sm:gap-4 select-none">
      <div
        ref={padRef}
        className="w-full aspect-square bg-gray-200 border-2 border-black relative cursor-crosshair touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <div className="absolute w-full h-[1px] bg-black/20" style={{ bottom: `${y * 100}%` }} />
        <div className="absolute h-full w-[1px] bg-black/20" style={{ left: `${x * 100}%` }} />
        <div
          className="absolute size-5 -ml-2.5 -mb-2.5 sm:size-4 sm:-ml-2 sm:-mb-2 bg-black rounded-full pointer-events-none"
          style={{ left: `${x * 100}%`, bottom: `${y * 100}%` }}
        />
      </div>
      <div className="self-stretch h-0 outline outline-1 outline-offset-[-0.50px] outline-black" />
      <div className="self-stretch inline-flex justify-between items-center gap-2">
        <div className="justify-start text-black text-[15px] sm:text-[17px] font-normal font-rose leading-[1.2] tracking-[0.08em]">
          {title1}
          <br />
          {title2}
        </div>
      </div>
    </div>
  );
};

const StudioFader = ({
  title1,
  title2,
  initialValue = 0,
  onChange,
}: {
  title1: string;
  title2: string;
  initialValue?: number;
  onChange: (v: number) => void;
}) => {
  const [value, setValue] = useState(initialValue);
  const [isDragging, setIsDragging] = useState(false);
  const faderRef = useRef<HTMLDivElement>(null);

  const updatePosition = (e: React.PointerEvent) => {
    if (!faderRef.current) return;
    const rect = faderRef.current.getBoundingClientRect();
    let newValue = 1.0 - (e.clientY - rect.top) / rect.height;
    newValue = Math.max(0, Math.min(1, newValue));
    setValue(newValue);
    onChange(newValue);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updatePosition(e);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    updatePosition(e);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <div className="w-full h-full p-3 sm:p-4 bg-[#eeeee7] inline-flex flex-col justify-start items-start gap-3 sm:gap-4 select-none">
      <div className="w-full aspect-square flex justify-center py-2">
        <div
          ref={faderRef}
          className="w-14 sm:w-12 h-full flex justify-center relative cursor-ns-resize touch-none"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          <div className="w-8 h-full bg-gray-200 border-2 border-black relative">
            <div className="absolute w-full h-full flex flex-col justify-between py-1">
              {[...Array(9)].map((_, i) => (
                <div key={i} className="w-full h-[1px] bg-black/10" />
              ))}
            </div>
            <div
              className="absolute left-1/2 -translate-x-1/2 w-12 h-7 sm:h-6 -mb-3.5 sm:-mb-3 bg-black rounded pointer-events-none"
              style={{ bottom: `${value * 100}%` }}
            >
              <div className="w-full h-[2px] bg-white/50 mt-3 sm:mt-2.5" />
            </div>
          </div>
        </div>
      </div>
      <div className="self-stretch h-0 outline outline-1 outline-offset-[-0.50px] outline-black" />
      <div className="self-stretch inline-flex justify-between items-center gap-2">
        <div className="justify-start text-black text-[15px] sm:text-[17px] font-normal font-rose leading-[1.2] tracking-[0.08em]">
          {title1}
          <br />
          {title2}
        </div>
        <div className="justify-start text-black text-3xl sm:text-5xl font-bold font-rose leading-none tabular-nums">
          {Math.floor(value * 99)
            .toString()
            .padStart(2, '0')}
        </div>
      </div>
    </div>
  );
};

export default function App() {
  const [kit, setKit] = useState<KitConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [kitError, setKitError] = useState<{ message: string; canFallbackLocal?: boolean } | null>(null);
  const [activePads, setActivePads] = useState<Set<number>>(new Set());
  const [regeneratingPads, setRegeneratingPads] = useState<Set<number>>(new Set());
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedBlobUrl, setRecordedBlobUrl] = useState<string | null>(null);
  const [audioInitialized, setAudioInitialized] = useState(false);

  // Real 16-step beat sync state from AudioEngine
  const [currentStep, setCurrentStep] = useState(-1);
  const [triggeredPads, setTriggeredPads] = useState<Set<number>>(new Set());

  // Creative controls
  const [engineMode, setEngineMode] = useState<EngineMode>(() => detectDefaultEngineMode());
  const [selectedKey, setSelectedKey] = useState('Keys');
  const [selectedVibe, setSelectedVibe] = useState('Vibe');
  const [customPrompt, setCustomPrompt] = useState('');
  const [bpm, setBpm] = useState(124);
  const [showStudioControls, setShowStudioControls] = useState(false);

  // Local Library (Favorites + History)
  const [library, setLibrary] = useState<KitLibrary>(() => loadLibrary());
  const [libraryOpen, setLibraryOpen] = useState(false);

  // Subscribe to real 16-step beat ticks
  useEffect(() => {
    return audioEngine.subscribeStep(({ step, triggeredPadIds }) => {
      setCurrentStep(step);
      setTriggeredPads(new Set(triggeredPadIds));
    });
  }, []);

  // Recording timer
  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (isRecording) {
      interval = setInterval(() => {
        setRecordSeconds(prev => prev + 1);
      }, 1000);
    } else {
      setRecordSeconds(0);
    }
    return () => clearInterval(interval);
  }, [isRecording]);

  const initAudio = async () => {
    if (!audioInitialized) {
      await audioEngine.init();
      setAudioInitialized(true);
    }
    await audioEngine.resume();
  };

  const applyKit = (nextKit: KitConfig, saveHistory = true) => {
    const normalized: KitConfig = {
      ...nextKit,
      id: nextKit.id || `kit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      tempo: Math.max(70, Math.min(180, Math.round(nextKit.tempo || 124))),
      createdAt: nextKit.createdAt || Date.now(),
      pads: nextKit.pads.map((p, i) => ({
        ...p,
        id: typeof p.id === 'number' ? p.id : i,
        volume: typeof p.volume === 'number' ? p.volume : 0.85,
      })),
    };

    setKit(normalized);
    setBpm(normalized.tempo);
    audioEngine.loadKit(normalized);
    setActivePads(new Set());
    setShowStudioControls(false);

    if (saveHistory) {
      setLibrary(prev => addKitToHistory(prev, normalized));
    }
  };

  const generateKit = async (overrideMode?: EngineMode) => {
    const mode = overrideMode || engineMode;
    try {
      setLoading(true);
      setKitError(null);
      await initAudio();

      if (mode === 'local') {
        const localData = generateLocalKit({
          vibe: selectedVibe,
          musicKey: selectedKey,
          prompt: customPrompt,
        });
        applyKit(localData, true);
        triggerHaptic([12, 30, 12]);
        return;
      }

      const res = await fetch(`${API_BASE_URL}/api/generate-kit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vibe: selectedVibe,
          musicKey: selectedKey,
          prompt: customPrompt.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error || 'AI 生成音色套件失败');
      }
      const data = (await res.json()) as KitConfig;
      applyKit({ ...data, source: 'ai' }, true);
      triggerHaptic([12, 30, 12]);
    } catch (err: any) {
      console.error('Failed to generate kit:', err);
      const isCapacitorWithoutApi =
        !API_BASE_URL &&
        typeof window !== 'undefined' &&
        (/^(capacitor|file):/i.test(window.location.protocol) ||
          window.location.origin === 'https://localhost');

      setKitError({
        message: isCapacitorWithoutApi
          ? '当前独立 APK 未连接后端 AI 服务，可立即切换为本地离线引擎生成。'
          : err?.message || 'AI 生成暂时不可用，请重试或改用本地离线引擎。',
        canFallbackLocal: mode === 'ai',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleLoadSavedKit = async (saved: KitConfig) => {
    await initAudio();
    if (saved.vibe) setSelectedVibe(saved.vibe);
    if (saved.prompt) setCustomPrompt(saved.prompt);
    applyKit(saved, false);
    triggerHaptic(15);
  };

  const togglePad = async (id: number) => {
    await initAudio();
    triggerHaptic(12);
    const isCurrentlyActive = activePads.has(id);
    if (isCurrentlyActive) {
      audioEngine.stopPad(id);
      setActivePads(prev => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    } else {
      audioEngine.playPad(id);
      setActivePads(prev => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
    }
  };

  const handleRegenerateSinglePad = async (pad: PadConfig, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!kit || regeneratingPads.has(pad.id)) return;

    await initAudio();
    triggerHaptic([10, 25, 10]);

    setRegeneratingPads(prev => new Set(prev).add(pad.id));
    setKitError(null);

    try {
      let newPad: PadConfig;
      if (engineMode === 'local') {
        newPad = regenerateLocalPad(kit, pad.id);
      } else {
        const res = await fetch(`${API_BASE_URL}/api/regenerate-pad`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            musicKey: kit.key,
            vibe: kit.vibe || selectedVibe,
            prompt: kit.prompt || customPrompt.trim() || undefined,
            padId: pad.id,
            padType: pad.type,
            existingNames: kit.pads.map(p => p.name),
          }),
        });
        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody?.error || '单垫重生成失败');
        }
        const data = (await res.json()) as PadConfig;
        newPad = { ...data, id: pad.id, volume: pad.volume ?? 0.85 };
      }

      audioEngine.replacePad(newPad);
      setKit(prev => {
        if (!prev) return prev;
        const updated: KitConfig = {
          ...prev,
          pads: prev.pads.map(p => (p.id === pad.id ? newPad : p)),
        };
        setLibrary(lib => syncUpdatedKit(lib, updated));
        return updated;
      });
    } catch (err: any) {
      console.error('Failed to regenerate single pad:', err);
      setKitError({
        message: err?.message || 'AI 单垫重生成失败，可切换到「本地离线」模式秒换音轨。',
        canFallbackLocal: false,
      });
    } finally {
      setRegeneratingPads(prev => {
        const next = new Set(prev);
        next.delete(pad.id);
        return next;
      });
    }
  };

  const handlePadVolumeChange = (padId: number, rawPercent: number) => {
    const vol = Math.max(0, Math.min(1, rawPercent / 100));
    audioEngine.setPadVolume(padId, vol);
    setKit(prev => {
      if (!prev) return prev;
      const updated: KitConfig = {
        ...prev,
        pads: prev.pads.map(p => (p.id === padId ? { ...p, volume: vol } : p)),
      };
      setLibrary(lib => syncUpdatedKit(lib, updated));
      return updated;
    });
  };

  const handleBpmChange = (nextBpm: number) => {
    const clamped = Math.max(70, Math.min(180, Math.round(nextBpm)));
    setBpm(clamped);
    audioEngine.setTempo(clamped);
    setKit(prev => {
      if (!prev) return prev;
      const updated: KitConfig = { ...prev, tempo: clamped };
      setLibrary(lib => syncUpdatedKit(lib, updated));
      return updated;
    });
  };

  const stopAllPads = () => {
    audioEngine.stopAllPads();
    setActivePads(new Set());
    triggerHaptic(15);
  };

  const clearRecording = () => {
    if (recordedBlobUrl) {
      URL.revokeObjectURL(recordedBlobUrl);
    }
    setRecordedBlob(null);
    setRecordedBlobUrl(null);
  };

  const toggleRecording = async () => {
    await initAudio();
    triggerHaptic(18);
    if (isRecording) {
      setIsRecording(false);
      const blob = await audioEngine.stopRecording();
      if (blob.size > 0) {
        if (recordedBlobUrl) URL.revokeObjectURL(recordedBlobUrl);
        const url = URL.createObjectURL(blob);
        setRecordedBlob(blob);
        setRecordedBlobUrl(url);
      }
    } else {
      clearRecording();
      setIsRecording(true);
      audioEngine.startRecording();
    }
  };

  const handleExportRecording = async () => {
    if (!recordedBlob || !recordedBlobUrl) return;
    const ext = audioEngine.getRecordingExtension();
    const filename = `字节节拍-街机即兴.${ext}`;
    const file = new File([recordedBlob], filename, { type: recordedBlob.type || `audio/${ext}` });

    // On mobile WebViews (Android APK / iOS), Web Share API works reliably where blob <a download> may not
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: '字节节拍录音',
            files: [file],
          });
          return;
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }

    const a = document.createElement('a');
    a.href = recordedBlobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleToggleFavorite = (targetKit: KitConfig) => {
    triggerHaptic([10, 20, 10]);
    setLibrary(prev => toggleFavoriteKit(prev, targetKit));
  };

  const handleRenameKit = (kitId: string, newTitle: string) => {
    setLibrary(prev => renameStoredKit(prev, kitId, newTitle));
    setKit(prev => (prev && prev.id === kitId ? { ...prev, title: newTitle } : prev));
  };

  const handleDeleteKit = (kitId: string, listType: 'favorites' | 'history') => {
    setLibrary(prev => removeStoredKit(prev, kitId, listType));
  };

  const isCurrentFavorite = Boolean(
    kit?.id && library.favorites.some(item => item.id === kit.id)
  );

  // Desktop keyboard shortcuts: 1-8 or QWER/ASDF toggle pads, Space stops all, R records
  const latestHandlersRef = useRef({
    kit,
    loading,
    libraryOpen,
    togglePad,
    stopAllPads,
    toggleRecording,
  });
  latestHandlersRef.current = {
    kit,
    loading,
    libraryOpen,
    togglePad,
    stopAllPads,
    toggleRecording,
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const { kit: currentKit, loading: isLoading, libraryOpen: isDrawerOpen } =
        latestHandlersRef.current;
      if (!currentKit || isLoading || isDrawerOpen) return;

      const key = e.key.toLowerCase();
      if (key >= '1' && key <= '8') {
        const idx = parseInt(key, 10) - 1;
        const pad = currentKit.pads[idx];
        if (pad) {
          e.preventDefault();
          latestHandlersRef.current.togglePad(pad.id);
        }
        return;
      }

      if (key in ALT_KEY_TO_INDEX) {
        const pad = currentKit.pads[ALT_KEY_TO_INDEX[key]];
        if (pad) {
          e.preventDefault();
          latestHandlersRef.current.togglePad(pad.id);
        }
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        latestHandlersRef.current.stopAllPads();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const totalLibraryCount = library.favorites.length + library.history.length;

  return (
    <div className="h-[100dvh] overflow-hidden bg-white text-black flex flex-col font-sans pt-[env(safe-area-inset-top)]">
      <div
        className={`max-w-4xl w-full mx-auto h-full overflow-y-auto overscroll-y-contain no-scrollbar px-4 sm:px-6 relative ${
          !kit && !loading ? 'flex flex-col justify-center' : ''
        }`}
      >
        {/* Header and Controls */}
        <div
          className={
            !kit && !loading
              ? 'py-6 mb-4 w-full'
              : 'pt-2.5 pb-2.5 mb-2.5 md:pt-10 md:pb-4 md:mb-4 sticky top-0 bg-white/95 backdrop-blur-sm z-20 border-b border-black/10 md:border-b-0'
          }
        >
          <div className="flex flex-col gap-3 sm:gap-4 items-center">
            {!loading && !kit && (
              <>
                <h1 className="text-[44px] sm:text-[56px] font-normal font-display tracking-[0.08em] leading-none text-center">
                  字节节拍
                </h1>
                <p className="text-gray-500 text-[14px] sm:text-[16px] font-mono-ibm font-medium leading-relaxed tracking-[0.08em] sm:tracking-[0.12em] text-center max-w-2xl">
                  支持离线本地芯片引擎与中文 AI 场景创作。轻点音色垫触发乐句，微调单轨音量与 BPM，尽享复古比特失真。
                </p>
              </>
            )}

            {/* Zero-state Landing Controls */}
            {!kit && !loading && (
              <div className="w-full flex flex-col items-center gap-3 sm:gap-3.5 mt-1">
                {/* Engine Mode Segmented Control */}
                <div className="inline-flex p-1 bg-[#eeeee7] rounded-full border border-black/15">
                  <button
                    type="button"
                    onClick={() => setEngineMode('ai')}
                    className={`flex items-center gap-1.5 px-4 h-9 rounded-full text-sm font-bold tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                      engineMode === 'ai'
                        ? 'bg-black text-white'
                        : 'text-gray-600 hover:text-black'
                    }`}
                  >
                    <Sparkles size={14} />
                    <span>AI 创作</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEngineMode('local')}
                    className={`flex items-center gap-1.5 px-4 h-9 rounded-full text-sm font-bold tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                      engineMode === 'local'
                        ? 'bg-black text-white'
                        : 'text-gray-600 hover:text-black'
                    }`}
                  >
                    <Cpu size={14} />
                    <span>本地离线</span>
                  </button>
                </div>

                {/* Key & Vibe Pickers */}
                <div className="w-full grid grid-cols-2 gap-2.5 md:flex md:flex-row md:gap-[6px]">
                  <div className="relative w-full">
                    <select
                      value={selectedKey}
                      onChange={(e) => setSelectedKey(e.target.value)}
                      disabled={loading}
                      aria-label="选择调式"
                      className="w-full pl-4 pr-9 sm:px-8 h-14 sm:h-16 rounded-[110px] border-[3px] sm:border-4 border-black bg-white appearance-none text-center text-black text-lg sm:text-2xl font-normal font-rose tracking-[0.08em] sm:tracking-[0.1em] leading-6 cursor-pointer outline-none"
                    >
                      <option value="Keys">调式</option>
                      {KEYS.map(k => (
                        <option key={k.value} value={k.value}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      size={18}
                      className="pointer-events-none absolute right-3.5 sm:right-6 top-1/2 -translate-y-1/2 text-black"
                    />
                  </div>

                  <div className="relative w-full">
                    <select
                      value={selectedVibe}
                      onChange={(e) => setSelectedVibe(e.target.value)}
                      disabled={loading}
                      aria-label="选择风格"
                      className="w-full pl-4 pr-9 sm:px-8 h-14 sm:h-16 rounded-[110px] border-[3px] sm:border-4 border-black bg-white appearance-none text-center text-black text-lg sm:text-2xl font-normal font-rose tracking-[0.08em] sm:tracking-[0.1em] leading-6 cursor-pointer outline-none"
                    >
                      <option value="Vibe">风格</option>
                      {VIBES.map(v => (
                        <option key={v.value} value={v.value}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      size={18}
                      className="pointer-events-none absolute right-3.5 sm:right-6 top-1/2 -translate-y-1/2 text-black"
                    />
                  </div>
                </div>

                {/* Custom Chinese Scene Prompt Input */}
                <div className="w-full space-y-2">
                  <input
                    type="text"
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') generateKit();
                    }}
                    placeholder="可选：输入中文场景描述，如「雨夜霓虹像素街」「红白机决战」"
                    maxLength={80}
                    aria-label="中文场景提示词"
                    className="w-full px-5 h-12 sm:h-13 rounded-full border-2 border-black/80 bg-[#f8f8f5] focus:bg-white text-sm sm:text-base text-black placeholder:text-gray-400 outline-none focus:border-black transition-colors"
                  />
                  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-gray-500">
                    <span>灵感参考：</span>
                    {PROMPT_SUGGESTIONS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setCustomPrompt(s)}
                        className="hover:text-black underline underline-offset-4 decoration-black/25 hover:decoration-black transition-colors cursor-pointer"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => generateKit()}
                  disabled={loading}
                  className="w-full h-14 sm:h-16 bg-black rounded-[110px] border-[3px] sm:border-4 border-black flex items-center justify-center text-white text-xl sm:text-2xl font-normal font-rose tracking-[0.12em] leading-6 disabled:opacity-50 transition-colors hover:bg-gray-800 active:scale-[0.99] cursor-pointer"
                >
                  {loading ? '正在合成...' : '生成音色垫'}
                </button>

                {totalLibraryCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setLibraryOpen(true)}
                    className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-600 hover:text-black transition-colors py-1 cursor-pointer"
                  >
                    <FolderHeart size={16} />
                    <span>
                      打开套件库（{library.favorites.length} 收藏 · {library.history.length} 历史）
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Studio Compact Sticky Action Bar (<=15% mobile height) */}
          {kit && (
            <div className="flex items-center justify-between md:justify-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => generateKit()}
                disabled={loading}
                className="flex-1 md:flex-none bg-black hover:bg-gray-800 active:scale-[0.98] text-white px-3.5 sm:px-5 h-11 rounded-full font-rose font-normal text-base sm:text-lg tracking-[0.06em] transition-all disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {loading ? '合成中...' : '重新生成'}
              </button>

              <button
                type="button"
                onClick={toggleRecording}
                className={`flex-1 md:flex-none flex items-center justify-center gap-1.5 px-3.5 sm:px-5 h-11 rounded-full font-rose font-normal text-base sm:text-lg tracking-[0.06em] transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer ${
                  isRecording
                    ? 'bg-red-100 text-red-600 hover:bg-red-200'
                    : 'bg-black text-white hover:bg-gray-800'
                }`}
              >
                {isRecording ? (
                  <Square size={14} fill="currentColor" />
                ) : (
                  <div className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0" />
                )}
                <span className="tabular-nums">{isRecording ? `${recordSeconds} 秒` : '录制'}</span>
              </button>

              {activePads.size > 0 && (
                <button
                  type="button"
                  onClick={stopAllPads}
                  title="全部停止（空格键）"
                  aria-label="全部停止"
                  className="flex items-center justify-center w-11 h-11 shrink-0 bg-[#eeeee7] text-black border-2 border-black rounded-full transition-all hover:bg-[#e5e5dd] active:scale-95 cursor-pointer"
                >
                  <VolumeX size={18} />
                </button>
              )}

              {recordedBlobUrl && !isRecording && (
                <button
                  type="button"
                  onClick={handleExportRecording}
                  title="保存或分享录音"
                  aria-label="保存或分享录音"
                  className="flex items-center justify-center w-11 h-11 shrink-0 bg-black text-white rounded-full transition-all hover:bg-gray-800 active:scale-95 cursor-pointer"
                >
                  <Download size={18} />
                </button>
              )}

              <button
                type="button"
                onClick={() => handleToggleFavorite(kit)}
                title={isCurrentFavorite ? '取消收藏' : '收藏当前套件'}
                aria-label={isCurrentFavorite ? '取消收藏' : '收藏当前套件'}
                className={`flex items-center justify-center w-11 h-11 shrink-0 rounded-full border-2 transition-all active:scale-95 cursor-pointer ${
                  isCurrentFavorite
                    ? 'bg-black border-black text-white'
                    : 'bg-white border-black/25 text-black hover:border-black'
                }`}
              >
                <Star size={17} className={isCurrentFavorite ? 'fill-white' : ''} />
              </button>

              <button
                type="button"
                onClick={() => setLibraryOpen(true)}
                title="套件收藏与历史"
                aria-label="打开套件库"
                className="flex items-center justify-center w-11 h-11 shrink-0 bg-white text-black border-2 border-black/25 hover:border-black rounded-full transition-all active:scale-95 cursor-pointer"
              >
                <FolderHeart size={17} />
              </button>

              <button
                type="button"
                onClick={() => setShowStudioControls(v => !v)}
                title="切换调式、风格与提示词"
                aria-label="创作设定"
                aria-expanded={showStudioControls}
                className={`flex items-center justify-center w-11 h-11 shrink-0 rounded-full border-2 transition-all active:scale-95 cursor-pointer ${
                  showStudioControls
                    ? 'bg-black border-black text-white'
                    : 'bg-white border-black/25 text-black hover:border-black'
                }`}
              >
                <SlidersHorizontal size={17} />
              </button>
            </div>
          )}

          {/* Expandable Studio Re-config Panel (switch key/vibe/prompt/engine without refreshing!) */}
          {kit && showStudioControls && (
            <div className="mt-3 p-3.5 bg-[#eeeee7] border-2 border-black space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex p-0.5 bg-white rounded-full border border-black/20">
                  <button
                    type="button"
                    onClick={() => setEngineMode('ai')}
                    className={`px-3 h-8 rounded-full text-xs font-bold tracking-wider transition-colors cursor-pointer ${
                      engineMode === 'ai' ? 'bg-black text-white' : 'text-gray-600'
                    }`}
                  >
                    AI 创作
                  </button>
                  <button
                    type="button"
                    onClick={() => setEngineMode('local')}
                    className={`px-3 h-8 rounded-full text-xs font-bold tracking-wider transition-colors cursor-pointer ${
                      engineMode === 'local' ? 'bg-black text-white' : 'text-gray-600'
                    }`}
                  >
                    本地离线
                  </button>
                </div>

                <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                  <div className="relative flex-1">
                    <select
                      value={selectedKey}
                      onChange={(e) => setSelectedKey(e.target.value)}
                      aria-label="切换调式"
                      className="w-full h-9 pl-3 pr-7 bg-white border border-black rounded-full text-xs font-bold appearance-none cursor-pointer outline-none"
                    >
                      <option value="Keys">调式：随机</option>
                      {KEYS.map(k => (
                        <option key={k.value} value={k.value}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      size={14}
                      className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
                    />
                  </div>

                  <div className="relative flex-1">
                    <select
                      value={selectedVibe}
                      onChange={(e) => setSelectedVibe(e.target.value)}
                      aria-label="切换风格"
                      className="w-full h-9 pl-3 pr-7 bg-white border border-black rounded-full text-xs font-bold appearance-none cursor-pointer outline-none"
                    >
                      <option value="Vibe">风格：随机</option>
                      {VIBES.map(v => (
                        <option key={v.value} value={v.value}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      size={14}
                      className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
                    />
                  </div>
                </div>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') generateKit();
                  }}
                  placeholder="输入中文场景描述（可选）..."
                  maxLength={80}
                  className="flex-1 min-w-0 h-10 px-3.5 bg-white border border-black rounded-full text-xs sm:text-sm outline-none"
                />
                <button
                  type="button"
                  onClick={() => generateKit()}
                  disabled={loading}
                  className="px-4 h-10 bg-black text-white rounded-full text-xs sm:text-sm font-bold tracking-wider whitespace-nowrap hover:bg-gray-800 disabled:opacity-50 cursor-pointer"
                >
                  应用并生成
                </button>
              </div>
            </div>
          )}

          {/* Inline Recording Playback & Export Strip (works cleanly inside Android APK WebView) */}
          {recordedBlobUrl && !isRecording && (
            <div className="mt-2.5 px-3 py-2 bg-[#eeeee7] border border-black/20 flex items-center gap-2">
              <audio
                controls
                src={recordedBlobUrl}
                className="h-8 flex-1 min-w-0"
              />
              <button
                type="button"
                onClick={handleExportRecording}
                className="inline-flex items-center gap-1 px-3 h-8 rounded-full bg-black text-white text-xs font-bold tracking-wider whitespace-nowrap hover:bg-gray-800 cursor-pointer shrink-0"
              >
                <Share2 size={13} />
                <span>导出</span>
              </button>
              <button
                type="button"
                onClick={clearRecording}
                aria-label="关闭录音条"
                className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-black/10 text-black/60 hover:text-black cursor-pointer shrink-0"
              >
                <X size={15} />
              </button>
            </div>
          )}

          {/* Error Alert with Transparent Offline Fallback Option */}
          {kitError && (
            <div
              role="alert"
              className="mt-3 w-full rounded-2xl border-2 border-red-600 bg-red-50 px-4 py-3 text-sm font-bold text-red-700 flex flex-wrap items-center justify-between gap-2"
            >
              <span className="flex-1 min-w-[200px]">{kitError.message}</span>
              <div className="flex items-center gap-3 shrink-0">
                {kitError.canFallbackLocal && (
                  <button
                    type="button"
                    onClick={() => {
                      setEngineMode('local');
                      generateKit('local');
                    }}
                    className="px-3 py-1.5 rounded-full bg-black text-white text-xs font-bold tracking-wider hover:bg-gray-800 cursor-pointer"
                  >
                    改用本地引擎生成
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setKitError(null)}
                  className="text-xs tracking-wider underline hover:no-underline cursor-pointer"
                >
                  关闭
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Main Content */}
        {loading ? (
          <div className="flex flex-col items-center justify-center min-h-[60dvh] py-12 space-y-6 px-2">
            <div className="w-[200px] h-[100px] flex flex-col">
              <PixelGrid active={true} padId={42} currentStep={-1} isTriggered={false} isLoading={true} />
            </div>
            <p className="text-gray-500 text-sm max-w-md text-center font-mono-ibm font-medium leading-relaxed tracking-[0.1em]">
              正在编排 8 轨芯片节拍，加载完成后轻点音色垫即可自由合奏、实时变速与录制下载。
            </p>
          </div>
        ) : (
          <>
            {/* Status & Real-Time BPM Strip */}
            {kit &&
              (() => {
                let statusValue = '待机中';
                let emoticon = '(-_- )';
                if (activePads.size > 0 && activePads.size <= 2) {
                  statusValue = '热身中';
                  emoticon = '(o_O )';
                } else if (activePads.size > 2 && activePads.size <= 5) {
                  statusValue = '渐入佳境';
                  emoticon = '(⌐■_■)';
                } else if (activePads.size > 5) {
                  statusValue = '全力狂飙';
                  emoticon = '( ✧Д✧)';
                }

                return (
                  <div className="mb-3 md:mb-5 flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs sm:text-sm font-bold text-gray-500 tracking-wider">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="text-black font-rose font-normal text-base sm:text-lg tracking-wide">
                          {kit.title || '复古芯片套件'}
                        </span>
                        <span aria-hidden="true" className="text-gray-300">
                          ·
                        </span>
                        <span className="whitespace-nowrap">
                          调式 <span className="text-black">{formatKeyLabel(kit.key)}</span>
                        </span>
                        {kit.vibe && kit.vibe !== 'Random' && kit.vibe !== 'Vibe' && (
                          <>
                            <span aria-hidden="true" className="text-gray-300">
                              ·
                            </span>
                            <span className="whitespace-nowrap">
                              风格 <span className="text-black">{formatVibeLabel(kit.vibe)}</span>
                            </span>
                          </>
                        )}
                        <span aria-hidden="true" className="text-gray-300">
                          ·
                        </span>
                        <span className="whitespace-nowrap">
                          {kit.source === 'local' ? '本地引擎' : 'AI 生成'}
                        </span>
                        <span aria-hidden="true" className="text-gray-300 hidden sm:inline">
                          ·
                        </span>
                        <span className="whitespace-nowrap hidden sm:inline">
                          状态 <span className="text-black">{statusValue}</span>{' '}
                          <span className="text-black ml-1">{emoticon}</span>
                        </span>
                      </div>

                      {/* Real-time BPM Control */}
                      <div className="flex items-center gap-1.5 ml-auto">
                        <button
                          type="button"
                          onClick={() => handleBpmChange(bpm - 2)}
                          aria-label="降低速度"
                          className="w-7 h-7 flex items-center justify-center rounded-full bg-[#eeeee7] hover:bg-[#e5e5dd] text-black cursor-pointer"
                        >
                          <Minus size={13} />
                        </button>
                        <input
                          type="range"
                          min={70}
                          max={180}
                          value={bpm}
                          onChange={(e) => handleBpmChange(Number(e.target.value))}
                          aria-label="实时调节 BPM 速度"
                          className="arcade-range w-16 sm:w-24"
                        />
                        <button
                          type="button"
                          onClick={() => handleBpmChange(bpm + 2)}
                          aria-label="提高速度"
                          className="w-7 h-7 flex items-center justify-center rounded-full bg-[#eeeee7] hover:bg-[#e5e5dd] text-black cursor-pointer"
                        >
                          <Plus size={13} />
                        </button>
                        <span className="font-mono-ibm text-black tabular-nums whitespace-nowrap min-w-[64px] text-right">
                          {bpm} BPM
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}

            {/* Pads Matrix: 2x4 thumb-friendly matrix on mobile, 2-col horizontal split cards on desktop */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 md:gap-5 pb-4 md:pb-6">
              {kit &&
                kit.pads.map((pad, idx) => {
                  const isActive = activePads.has(pad.id);
                  const isPadRegenerating = regeneratingPads.has(pad.id);
                  const isPadTriggered = triggeredPads.has(pad.id);
                  const lines = formatPadNameLines(pad.name);
                  const volPercent = Math.round((pad.volume ?? 0.85) * 100);

                  return (
                    <div
                      key={pad.id}
                      className={`flex flex-col transition-transform select-none overflow-hidden ${
                        isActive ? 'ring-2 ring-black md:ring-0' : ''
                      }`}
                    >
                      {/* Main Clickable Pad Area */}
                      <button
                        type="button"
                        onClick={() => togglePad(pad.id)}
                        aria-pressed={isActive}
                        className="flex flex-col-reverse md:flex-row w-full text-left cursor-pointer active:scale-[0.985] transition-transform"
                      >
                        {/* Label side */}
                        <div
                          className={`relative flex-none w-full md:w-[40%] flex flex-row md:flex-col items-center md:items-start justify-between md:justify-center py-2 md:py-3 transition-colors ${
                            isActive ? 'bg-[#e5e5dd]' : 'bg-[#eeeee7]'
                          }`}
                        >
                          {isActive && (
                            <div className="absolute left-0 top-0 bottom-0 w-2 md:w-3.5 bg-black" />
                          )}
                          {/* Subtle Desktop Keyboard Hint */}
                          <span
                            aria-hidden="true"
                            className="hidden md:block absolute top-2 right-2.5 font-mono-ibm text-[10px] text-black/35"
                          >
                            {PAD_KEY_HINTS[idx]}
                          </span>

                          <div
                            className={`w-full min-w-0 flex items-baseline justify-between gap-1.5 md:block ${
                              isActive
                                ? 'pl-3.5 pr-2.5 md:pl-[26px] md:pr-5'
                                : 'px-2.5 md:px-[26px]'
                            }`}
                          >
                            <h2 className="font-rose font-normal text-[16px] sm:text-[18px] md:text-[20px] leading-[1.15] tracking-[0.04em] md:tracking-[0.06em] text-black md:mb-1 truncate md:overflow-visible md:whitespace-normal">
                              <span className="md:hidden">{lines.join(' ')}</span>
                              <span className="hidden md:inline">
                                {lines.map((word, i) => (
                                  <React.Fragment key={i}>
                                    {word}
                                    {i < lines.length - 1 && <br />}
                                  </React.Fragment>
                                ))}
                              </span>
                            </h2>
                            <p className="font-sans text-gray-500 text-[12px] md:text-[13px] tracking-wider shrink-0">
                              {PAD_TYPE_LABELS[pad.type.toLowerCase()] || pad.type}
                            </p>
                          </div>
                        </div>

                        {/* Beat-Synced Pixel Grid */}
                        <div className="w-full md:w-[60%] flex flex-col">
                          <PixelGrid
                            active={isActive}
                            padId={pad.id}
                            sequence={pad.sequence}
                            currentStep={currentStep}
                            isTriggered={isPadTriggered}
                            isLoading={isPadRegenerating}
                          />
                        </div>
                      </button>

                      {/* Non-intrusive Per-Pad Micro Control Strip (Single-Pad Regenerate + Volume) */}
                      <div
                        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 border-t border-black/10 transition-colors ${
                          isActive ? 'bg-[#deded5]' : 'bg-[#e7e7df]'
                        }`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={(e) => handleRegenerateSinglePad(pad, e)}
                          disabled={isPadRegenerating}
                          title="仅重生成此音色垫"
                          aria-label={`重新生成${pad.name}`}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-black/70 hover:text-black disabled:opacity-40 cursor-pointer py-1 pr-1 shrink-0"
                        >
                          <RefreshCw
                            size={12}
                            className={isPadRegenerating ? 'animate-spin' : ''}
                          />
                          <span className="hidden sm:inline">换一轨</span>
                        </button>

                        <div className="flex items-center gap-1.5 flex-1 max-w-[130px] sm:max-w-[160px]">
                          <Volume2 size={12} className="text-black/50 shrink-0" />
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={volPercent}
                            onChange={(e) => handlePadVolumeChange(pad.id, Number(e.target.value))}
                            aria-label={`${pad.name} 音量`}
                            className="arcade-range w-full"
                          />
                          <span className="font-mono-ibm text-[10px] text-black/55 tabular-nums w-6 text-right shrink-0">
                            {volPercent}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>

            {/* FX Rack */}
            {kit && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-4 pb-4">
                  <XYPad
                    title1="滤波"
                    title2="扫频"
                    initialX={1.0}
                    initialY={0.0}
                    onChange={(x, y) => audioEngine.setFilter(x, y)}
                  />
                  <XYPad
                    title1="空间"
                    title2="延迟"
                    initialX={0.0}
                    initialY={0.0}
                    onChange={(x, y) => audioEngine.setDelay(x, y)}
                  />
                  <StudioFader
                    title1="比特"
                    title2="碎音"
                    initialValue={0.0}
                    onChange={(v) => audioEngine.setBitcrush(v)}
                  />
                  <StudioFader
                    title1="房间"
                    title2="混响"
                    initialValue={0.0}
                    onChange={(v) => audioEngine.setReverb(v)}
                  />
                </div>

                {/* Quiet Desktop Keyboard Shortcut Hint */}
                <p className="hidden md:block text-center font-mono-ibm text-xs text-gray-400 tracking-wider pb-12">
                  快捷键：1–8 或 QWER / ASDF 开关音色垫 · 空格键全部停止
                </p>
                <div className="md:hidden pb-[calc(1.75rem+env(safe-area-inset-bottom))]" />
              </>
            )}
          </>
        )}
      </div>

      {/* Favorites & History Drawer */}
      <LibraryDrawer
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        library={library}
        currentKitId={kit?.id}
        formatKeyLabel={formatKeyLabel}
        formatVibeLabel={formatVibeLabel}
        onLoadKit={handleLoadSavedKit}
        onToggleFavorite={handleToggleFavorite}
        onRenameKit={handleRenameKit}
        onDeleteKit={handleDeleteKit}
      />
    </div>
  );
}
