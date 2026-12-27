import React, { useState, useEffect, useRef } from 'react';
import { audioEngine, KitConfig } from './audioEngine';
import { Square, Download, ChevronDown, VolumeX } from 'lucide-react';

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

const PixelGrid = ({ active, padId }: { active: boolean; padId: number }) => {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (!active) return;
    let req: number;
    let lastTime = performance.now();
    const animate = (time: number) => {
      if (time - lastTime > 100) { // 10fps
        setFrame(f => f + 1);
        lastTime = time;
      }
      req = requestAnimationFrame(animate);
    };
    req = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(req);
  }, [active]);

  const rows = 8;
  const cols = 20;

  // color logic based on frame, padId, and row/col
  const getColor = (r: number, c: number) => {
    if (!active) {
      // Generate some pseudo-random height map based on padId
      const hash1 = Math.sin(padId * 12.9898 + c * 78.233) * 43758.5453;
      const hash2 = Math.sin(padId * 39.346 + c * 11.233) * 43758.5453;
      
      // We want blocky terrain, so we can group columns together (e.g., width of 2 or 3)
      const blockC = Math.floor(c / 2);
      const bHash1 = Math.sin(padId * 12.9898 + blockC * 78.233) * 43758.5453;
      const bHash2 = Math.sin(padId * 39.346 + blockC * 11.233) * 43758.5453;

      const h1 = Math.floor(2 + (bHash1 - Math.floor(bHash1)) * 3); // Magenta layer
      const h2 = Math.floor(4 + (bHash2 - Math.floor(bHash2)) * 3); // Orange layer

      if (r >= h2) return 'bg-[#f0a500]'; // orange
      if (r >= h1) return 'bg-[#e649b8]'; // magenta
      return 'bg-[#2a3033]'; // dark gray
    }
    
    // animate dynamically
    const styleType = padId % 4;
    const time = frame * (1 + (padId % 2));
    
    if (styleType === 0) {
      // falling cascading blocks
      const v = (r - time + c * 3 + padId * 7) % 8;
      if (v === 0) return 'bg-[#00d0e6]';
      if (v === 1) return 'bg-[#e649b8]';
      if (v > 5) return 'bg-[#f0a500]';
      return 'bg-[#2a3033]';
    } else if (styleType === 1) {
      // scrolling horizontal terrain
      const scrollC = c + time;
      const blockC = Math.floor(scrollC / 2);
      const bHash1 = Math.sin(padId * 12.9898 + blockC * 78.233) * 43758.5453;
      const wave = Math.floor(3 + (bHash1 - Math.floor(bHash1)) * 4);
      
      if (r >= wave + 2) return 'bg-[#f0a500]';
      if (r >= wave) return 'bg-[#e649b8]';
      if (r === wave - 1) return 'bg-[#00d0e6]';
      return 'bg-[#2a3033]';
    } else if (styleType === 2) {
      // radiating pulses
      const dist = Math.abs(r - 4) + Math.abs(c - 10);
      const v = (dist - time + 20) % 8;
      if (v === 0) return 'bg-[#00d0e6]';
      if (v === 1 || v === 2) return 'bg-[#e649b8]';
      if (v === 3 || v === 4) return 'bg-[#f0a500]';
      return 'bg-[#2a3033]';
    } else {
      // random noise bursts with structure
      const noise = (r * 13 + c * 17 + time * 23 + padId * 31) % 100;
      if (noise < 10) return 'bg-[#00d0e6]';
      if (noise < 30) return 'bg-[#e649b8]';
      if (noise < 60) return 'bg-[#f0a500]';
      return 'bg-[#2a3033]';
    }
  };

  return (
    <div className="w-full grid gap-[1px] bg-[#1f2426] p-[1px]" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {Array.from({ length: rows * cols }).map((_, i) => {
        const r = Math.floor(i / cols);
        const c = i % cols;
        return (
          <div key={i} className={`w-full aspect-square ${getColor(r, c)}`} />
        );
      })}
    </div>
  );
};

const KEYS = [
  { value: "Random", label: "随机调式" },
  { value: "C Major", label: "C 大调" },
  { value: "C Minor", label: "C 小调" },
  { value: "D Major", label: "D 大调" },
  { value: "D Minor", label: "D 小调" },
  { value: "E Minor", label: "E 小调" },
  { value: "F Major", label: "F 大调" },
  { value: "F# Minor", label: "F# 小调" },
  { value: "G Major", label: "G 大调" },
  { value: "G Minor", label: "G 小调" },
  { value: "A Major", label: "A 大调" },
  { value: "A Minor", label: "A 小调" },
  { value: "Bb Major", label: "Bb 大调" },
  { value: "B Minor", label: "B 小调" },
];

const VIBES = [
  { value: "Random", label: "随机风格" },
  { value: "Boss Battle", label: "首领决战" },
  { value: "Spooky Dungeon", label: "幽暗地牢" },
  { value: "Upbeat Platformer", label: "轻快闯关" },
  { value: "Chill Village", label: "悠闲村庄" },
  { value: "Cyberpunk City", label: "赛博都市" },
  { value: "Underwater Level", label: "海底关卡" },
  { value: "Space Shooter", label: "星际射击" },
];

const PAD_TYPE_LABELS: Record<string, string> = {
  drum: "鼓组",
  bass: "贝斯",
  lead: "主音",
  chord: "和弦",
};

const formatKeyLabel = (rawKey: string) => {
  const matched = KEYS.find(k => k.value.toLowerCase() === rawKey.trim().toLowerCase());
  if (matched) return matched.label;
  return rawKey
    .replace(/\bMajor\b/gi, "大调")
    .replace(/\bMinor\b/gi, "小调");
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

const XYPad = ({ title1, title2, initialX = 0.5, initialY = 0.5, onChange }: { title1: string, title2: string, initialX?: number, initialY?: number, onChange: (x: number, y: number) => void }) => {
  const [x, setX] = useState(initialX);
  const [y, setY] = useState(initialY);
  const [isDragging, setIsDragging] = useState(false);
  const padRef = useRef<HTMLDivElement>(null);

  const updatePosition = (e: React.PointerEvent) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    let newX = (e.clientX - rect.left) / rect.width;
    let newY = 1.0 - ((e.clientY - rect.top) / rect.height);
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
      <div className="self-stretch h-0 outline outline-1 outline-offset-[-0.50px] outline-black"></div>
      <div className="self-stretch inline-flex justify-between items-center gap-2">
        <div className="justify-start text-black text-[15px] sm:text-[17px] font-normal font-rose leading-[1.2] tracking-[0.08em]">
          {title1}<br/>{title2}
        </div>
      </div>
    </div>
  );
};

const StudioFader = ({ title1, title2, initialValue = 0, onChange }: { title1: string, title2: string, initialValue?: number, onChange: (v: number) => void }) => {
  const [value, setValue] = useState(initialValue);
  const [isDragging, setIsDragging] = useState(false);
  const faderRef = useRef<HTMLDivElement>(null);

  const updatePosition = (e: React.PointerEvent) => {
    if (!faderRef.current) return;
    const rect = faderRef.current.getBoundingClientRect();
    let newValue = 1.0 - ((e.clientY - rect.top) / rect.height);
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
      <div className="self-stretch h-0 outline outline-1 outline-offset-[-0.50px] outline-black"></div>
      <div className="self-stretch inline-flex justify-between items-center gap-2">
        <div className="justify-start text-black text-[15px] sm:text-[17px] font-normal font-rose leading-[1.2] tracking-[0.08em]">
          {title1}<br/>{title2}
        </div>
        <div className="justify-start text-black text-3xl sm:text-5xl font-bold font-rose leading-none tabular-nums">{Math.floor(value * 99).toString().padStart(2, '0')}</div>
      </div>
    </div>
  );
};

export default function App() {
  const [kit, setKit] = useState<KitConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [kitError, setKitError] = useState<string | null>(null);
  const [activePads, setActivePads] = useState<Set<number>>(new Set());
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recordedBlobUrl, setRecordedBlobUrl] = useState<string | null>(null);
  const [audioInitialized, setAudioInitialized] = useState(false);
  
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isRecording) {
      interval = setInterval(() => {
        setRecordSeconds(prev => prev + 1);
      }, 1000);
    } else {
      setRecordSeconds(0);
    }
    return () => clearInterval(interval);
  }, [isRecording]);
  
  const [selectedKey, setSelectedKey] = useState("Keys");
  const [selectedVibe, setSelectedVibe] = useState("Vibe");

  const initAudio = async () => {
    if (!audioInitialized) {
      await audioEngine.init();
      setAudioInitialized(true);
    }
    await audioEngine.resume();
  };

  const generateKit = async () => {
    try {
      setLoading(true);
      setKitError(null);
      await initAudio();
      
      const res = await fetch(`${API_BASE_URL}/api/generate-kit`, { 
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ vibe: selectedVibe, musicKey: selectedKey })
      });
      
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error || '生成音色套件失败');
      }
      const data = await res.json();
      
      setKit(data);
      audioEngine.loadKit(data);
      setActivePads(new Set());
    } catch (err) {
      console.error('Failed to generate kit:', err);
      const isCapacitorWithoutApi = !API_BASE_URL && typeof window !== 'undefined' && (/^(capacitor|file):/i.test(window.location.protocol) || window.location.origin === 'https://localhost');
      setKitError(
        isCapacitorWithoutApi
          ? '当前 APK 未配置后端 API 地址，请在 GitHub Actions 打包时填写 api_base_url。'
          : '生成音色套件时出错，请稍后重试。'
      );
    } finally {
      setLoading(false);
    }
  };

  const togglePad = async (id: number) => {
    await initAudio();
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

  const stopAllPads = () => {
    audioEngine.stopAllPads();
    setActivePads(new Set());
  };

  const toggleRecording = async () => {
    await initAudio();
    if (isRecording) {
      setIsRecording(false);
      const blob = await audioEngine.stopRecording();
      const url = URL.createObjectURL(blob);
      setRecordedBlobUrl(url);
    } else {
      setRecordedBlobUrl(null);
      setIsRecording(true);
      audioEngine.startRecording();
    }
  };

  return (
    <div className="h-[100dvh] overflow-hidden bg-white text-black flex flex-col font-sans pt-[env(safe-area-inset-top)]">
      <div className={`max-w-4xl w-full mx-auto h-full overflow-y-auto overscroll-y-contain no-scrollbar px-4 sm:px-6 relative ${(!kit && !loading) ? 'flex flex-col justify-center' : ''}`}>
        {/* Header and Controls */}
        <div className={(!kit && !loading) ? "py-6 mb-4 w-full" : "pt-3 pb-3 mb-3 md:pt-14 md:pb-5 md:mb-4 sticky top-0 bg-white/95 backdrop-blur-sm z-20 border-b border-black/10 md:border-b-0"}>
          <div className="flex flex-col gap-3 sm:gap-4 items-center">
            {!loading && (
              <>
                {!kit && <h1 className="text-[44px] sm:text-[56px] font-normal font-display tracking-[0.08em] leading-none text-center">字节节拍</h1>}
                <p className={`text-gray-500 text-[14px] sm:text-[16px] font-mono-ibm font-medium leading-relaxed tracking-[0.1em] sm:tracking-[0.12em] text-center ${kit ? 'hidden md:block' : ''}`}>
                  {kit ? '点击下方音色垫卡片，即可开始创作你的复古节拍' : '智能生成完美锁调锁速的芯片音乐套件。轻点音色垫触发乐句，微调滤波器，尽享比特失真。'}
                </p>
              </>
            )}

            {!kit && !loading && (
              <div className="w-full flex flex-col items-center gap-3 sm:gap-4 mt-2">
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
                      {KEYS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
                    </select>
                    <ChevronDown size={18} className="pointer-events-none absolute right-3.5 sm:right-6 top-1/2 -translate-y-1/2 text-black" />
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
                      {VIBES.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}
                    </select>
                    <ChevronDown size={18} className="pointer-events-none absolute right-3.5 sm:right-6 top-1/2 -translate-y-1/2 text-black" />
                  </div>
                </div>

                <button 
                  onClick={generateKit}
                  disabled={loading}
                  className="w-full h-14 sm:h-16 bg-black rounded-[110px] border-[3px] sm:border-4 border-black flex items-center justify-center text-white text-xl sm:text-2xl font-normal font-rose tracking-[0.12em] leading-6 disabled:opacity-50 transition-colors hover:bg-gray-800 active:scale-[0.99] cursor-pointer"
                >
                  {loading ? '正在合成...' : '生成音色垫'}
                </button>
              </div>
            )}
          </div>

          {kit && (
            <div className="flex items-center justify-center gap-2 md:mt-4">
              <button 
                onClick={generateKit}
                disabled={loading}
                className="flex-1 md:flex-none bg-black hover:bg-gray-800 active:scale-[0.98] text-white px-4 sm:px-6 h-11 sm:h-12 rounded-full font-rose font-normal text-base sm:text-lg tracking-[0.08em] transition-all disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {loading ? '正在合成...' : '重新生成'}
              </button>

              <button 
                onClick={toggleRecording}
                className={`flex-1 md:flex-none flex items-center justify-center gap-2 px-4 sm:px-6 h-11 sm:h-12 rounded-full font-rose font-normal text-base sm:text-lg tracking-[0.08em] transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer ${isRecording ? 'bg-red-100 text-red-600 hover:bg-red-200' : 'bg-black text-white hover:bg-gray-800'}`}
              >
                {isRecording ? <Square size={15} fill="currentColor" /> : <div className="w-3 h-3 rounded-full bg-red-500 shrink-0" />}
                <span className="tabular-nums">{isRecording ? `${recordSeconds} 秒` : '录制'}</span>
              </button>

              {activePads.size > 0 && (
                <button
                  type="button"
                  onClick={stopAllPads}
                  title="全部停止"
                  aria-label="全部停止"
                  className="flex items-center justify-center w-11 h-11 sm:w-12 sm:h-12 shrink-0 bg-[#eeeee7] text-black border-2 border-black rounded-full transition-all hover:bg-[#e5e5dd] active:scale-95 cursor-pointer"
                >
                  <VolumeX size={18} />
                </button>
              )}

              {recordedBlobUrl && !isRecording && (
                <a 
                  href={recordedBlobUrl} 
                  download={`字节节拍-街机即兴.${audioEngine.getRecordingExtension()}`}
                  title="下载录音"
                  aria-label="下载录音"
                  className="flex items-center justify-center w-11 h-11 sm:w-12 sm:h-12 shrink-0 bg-black text-white rounded-full font-bold transition-all hover:bg-gray-800 active:scale-95"
                >
                  <Download size={19} />
                </a>
              )}
            </div>
          )}
          {kitError && (
            <div
              role="alert"
              className="mt-4 w-full rounded-2xl border-2 border-red-600 bg-red-50 px-4 py-3 text-sm font-bold text-red-700 flex items-center justify-between gap-3"
            >
              <span>{kitError}</span>
              <button
                type="button"
                onClick={() => setKitError(null)}
                className="text-xs tracking-wider underline hover:no-underline cursor-pointer"
              >
                关闭
              </button>
            </div>
          )}
        </div>

        {/* Main Content */}
        {loading ? (
          <div className="flex flex-col items-center justify-center min-h-[60dvh] py-12 space-y-6 px-2">
            <div className="w-[200px] h-[100px] flex flex-col">
              <PixelGrid active={true} padId={42} />
            </div>
            <p className="text-gray-500 text-sm max-w-md text-center font-mono-ibm font-medium leading-relaxed tracking-[0.1em]">
              欢迎使用！音色垫加载完成后，点击开关即可组合出多变的复古节拍，并支持实时录制与下载。祝你玩得开心！
            </p>
          </div>
        ) : (
          <>
            {/* Status */}
            {kit && (() => {
              let statusValue = "待机中";
              let emoticon = "(-_- )";
              if (activePads.size > 0 && activePads.size <= 2) {
                statusValue = "热身中";
                emoticon = "(o_O )";
              } else if (activePads.size > 2 && activePads.size <= 5) {
                statusValue = "渐入佳境";
                emoticon = "(⌐■_■)";
              } else if (activePads.size > 5) {
                statusValue = "全力狂飙";
                emoticon = "( ✧Д✧)";
              }

              return (
                <div className="flex flex-wrap items-center justify-between md:justify-start gap-x-4 sm:gap-x-6 gap-y-1.5 mb-3 md:mb-6 text-xs sm:text-sm font-bold text-gray-400 tracking-wider sm:tracking-widest">
                  <span className="whitespace-nowrap">调式：<span className="text-black">{formatKeyLabel(kit.key)}</span></span>
                  <span className="whitespace-nowrap tabular-nums">速度：<span className="text-black">{kit.tempo} BPM</span></span>
                  {selectedVibe !== "Vibe" && <span className="whitespace-nowrap">风格：<span className="text-black">{formatVibeLabel(selectedVibe)}</span></span>}
                  <span className="whitespace-nowrap">状态：<span className="text-black">{statusValue}</span></span>
                  <span className="text-black text-base sm:text-lg whitespace-nowrap">{emoticon}</span>
                </div>
              );
            })()}

            {/* Pads List: 2x4 thumb-friendly matrix on mobile, 2-col horizontal split cards on desktop */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3 md:gap-6 pb-4 md:pb-6">
              {kit && kit.pads.map((pad) => {
                const isActive = activePads.has(pad.id);
                const lines = formatPadNameLines(pad.name);
                return (
                  <button
                    type="button"
                    key={pad.id}
                    onClick={() => togglePad(pad.id)}
                    aria-pressed={isActive}
                    className={`flex flex-col-reverse md:flex-row w-full text-left cursor-pointer transition-transform active:scale-[0.98] select-none overflow-hidden ${isActive ? 'ring-2 ring-black md:ring-0' : ''}`}
                  >
                    {/* Label side */}
                    <div className={`relative flex-none w-full md:w-[40%] flex flex-row md:flex-col items-center md:items-start justify-between md:justify-center py-2.5 md:py-0 transition-colors ${isActive ? 'bg-[#e5e5dd]' : 'bg-[#eeeee7]'}`}>
                      {isActive && <div className="absolute left-0 top-0 bottom-0 w-2 md:w-4 bg-black" />}
                      <div className={`w-full min-w-0 flex items-baseline justify-between gap-1.5 md:block ${isActive ? 'pl-4 pr-2.5 md:pl-[30px] md:pr-6' : 'px-2.5 md:px-[30px]'}`}>
                        <h2 className="font-rose font-normal text-[16px] sm:text-[19px] md:text-[21px] leading-[1.15] tracking-[0.04em] md:tracking-[0.06em] text-black md:mb-1 truncate md:overflow-visible md:whitespace-normal">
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

                    {/* Visual side (Pixel Grid) */}
                    <div className="w-full md:w-[60%] flex flex-col">
                      <PixelGrid active={isActive} padId={pad.id} />
                    </div>
                  </button>
                );
              })}
            </div>

            {kit && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-4 pb-[calc(2rem+env(safe-area-inset-bottom))] md:pb-16">
                <XYPad 
                  title1="滤波" title2="扫频" 
                  initialX={1.0} initialY={0.0} 
                  onChange={(x, y) => audioEngine.setFilter(x, y)} 
                />
                <XYPad 
                  title1="空间" title2="延迟" 
                  initialX={0.0} initialY={0.0} 
                  onChange={(x, y) => audioEngine.setDelay(x, y)} 
                />
                <StudioFader 
                  title1="比特" title2="碎音" 
                  initialValue={0.0} 
                  onChange={(v) => audioEngine.setBitcrush(v)} 
                />
                <StudioFader 
                  title1="房间" title2="混响" 
                  initialValue={0.0} 
                  onChange={(v) => audioEngine.setReverb(v)} 
                />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
