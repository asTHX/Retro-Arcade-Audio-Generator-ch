import { KitConfig, PadConfig } from './audioEngine';

type PadType = 'drum' | 'bass' | 'lead' | 'chord';

interface ScaleDef {
  key: string;
  root: number; // MIDI note offset from C (0..11)
  intervals: number[]; // semitones
  isMinor: boolean;
}

const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

const SCALES: ScaleDef[] = [
  { key: 'C Major', root: 0, intervals: [0, 2, 4, 5, 7, 9, 11], isMinor: false },
  { key: 'C Minor', root: 0, intervals: [0, 2, 3, 5, 7, 8, 10], isMinor: true },
  { key: 'D Major', root: 2, intervals: [0, 2, 4, 5, 7, 9, 11], isMinor: false },
  { key: 'D Minor', root: 2, intervals: [0, 2, 3, 5, 7, 8, 10], isMinor: true },
  { key: 'E Minor', root: 4, intervals: [0, 2, 3, 5, 7, 8, 10], isMinor: true },
  { key: 'F Major', root: 5, intervals: [0, 2, 4, 5, 7, 9, 11], isMinor: false },
  { key: 'F# Minor', root: 6, intervals: [0, 2, 3, 5, 7, 8, 10], isMinor: true },
  { key: 'G Major', root: 7, intervals: [0, 2, 4, 5, 7, 9, 11], isMinor: false },
  { key: 'G Minor', root: 7, intervals: [0, 2, 3, 5, 7, 8, 10], isMinor: true },
  { key: 'A Major', root: 9, intervals: [0, 2, 4, 5, 7, 9, 11], isMinor: false },
  { key: 'A Minor', root: 9, intervals: [0, 2, 3, 5, 7, 8, 10], isMinor: true },
  { key: 'Bb Major', root: 10, intervals: [0, 2, 4, 5, 7, 9, 11], isMinor: false },
  { key: 'B Minor', root: 11, intervals: [0, 2, 3, 5, 7, 8, 10], isMinor: true },
];

interface VibeProfile {
  vibe: string;
  zhLabel: string;
  tempoRange: [number, number];
  preferMinor: boolean;
  density: number; // 0.35 - 0.9
  oscillators: Record<PadType, string[]>;
  prefixes: string[];
}

const VIBE_PROFILES: Record<string, VibeProfile> = {
  'Boss Battle': {
    vibe: 'Boss Battle',
    zhLabel: '首领决战',
    tempoRange: [142, 166],
    preferMinor: true,
    density: 0.82,
    oscillators: {
      drum: ['triangle'],
      bass: ['sawtooth', 'square'],
      lead: ['square', 'sawtooth'],
      chord: ['sawtooth', 'square'],
    },
    prefixes: ['烈焰', '狂暴', '铁甲', '终局', '雷霆', '赤红', '魔能', '轰鸣'],
  },
  'Spooky Dungeon': {
    vibe: 'Spooky Dungeon',
    zhLabel: '幽暗地牢',
    tempoRange: [94, 116],
    preferMinor: true,
    density: 0.52,
    oscillators: {
      drum: ['triangle'],
      bass: ['triangle', 'sawtooth'],
      lead: ['square', 'triangle'],
      chord: ['triangle', 'square'],
    },
    prefixes: ['幽影', '古堡', '迷雾', '暗窖', '烛火', '石壁', '回声', '冥夜'],
  },
  'Upbeat Platformer': {
    vibe: 'Upbeat Platformer',
    zhLabel: '轻快闯关',
    tempoRange: [126, 146],
    preferMinor: false,
    density: 0.72,
    oscillators: {
      drum: ['triangle'],
      bass: ['triangle', 'square'],
      lead: ['square', 'triangle'],
      chord: ['square', 'triangle'],
    },
    prefixes: ['跳跃', '金币', '晴空', '云端', '像素', '冲刺', '彩虹', '街机'],
  },
  'Chill Village': {
    vibe: 'Chill Village',
    zhLabel: '悠闲村庄',
    tempoRange: [84, 106],
    preferMinor: false,
    density: 0.45,
    oscillators: {
      drum: ['triangle'],
      bass: ['triangle'],
      lead: ['triangle', 'square'],
      chord: ['triangle'],
    },
    prefixes: ['微风', '田野', '木屋', '午后', '炊烟', '溪水', '暖阳', '清风'],
  },
  'Cyberpunk City': {
    vibe: 'Cyberpunk City',
    zhLabel: '赛博都市',
    tempoRange: [116, 136],
    preferMinor: true,
    density: 0.76,
    oscillators: {
      drum: ['triangle'],
      bass: ['sawtooth', 'square'],
      lead: ['sawtooth', 'square'],
      chord: ['sawtooth', 'square'],
    },
    prefixes: ['霓虹', '赛博', '脉冲', '雨夜', '义体', '数据', '全息', '电路'],
  },
  'Underwater Level': {
    vibe: 'Underwater Level',
    zhLabel: '海底关卡',
    tempoRange: [88, 108],
    preferMinor: false,
    density: 0.48,
    oscillators: {
      drum: ['triangle'],
      bass: ['triangle'],
      lead: ['triangle', 'square'],
      chord: ['triangle'],
    },
    prefixes: ['深海', '气泡', '珊瑚', '潮汐', '幽蓝', '水母', '波光', '潜艇'],
  },
  'Space Shooter': {
    vibe: 'Space Shooter',
    zhLabel: '星际射击',
    tempoRange: [134, 158],
    preferMinor: true,
    density: 0.8,
    oscillators: {
      drum: ['triangle'],
      bass: ['square', 'sawtooth'],
      lead: ['square', 'sawtooth'],
      chord: ['square', 'sawtooth'],
    },
    prefixes: ['星际', '激光', '跃迁', '轨道', '超新', '舰桥', '光子', '银河'],
  },
};

const TYPE_SUFFIXES: Record<PadType, string[]> = {
  drum: ['重鼓', '军鼓', '拍点', '底鼓', '节拍', '碎鼓'],
  bass: ['贝斯', '低音', '脉动', '潜流', '重低', '律动'],
  lead: ['主音', '旋律', '方波', '独奏', '星音', '芯片'],
  chord: ['和弦', '琶音', '铺底', '织体', '合声', '晶柱'],
};

const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const randInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;

function midiToNote(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const noteName = NOTE_NAMES[((midi % 12) + 12) % 12];
  return `${noteName}${octave}`;
}

function scaleDegreeToNote(scale: ScaleDef, degree: number, baseOctave: number): string {
  const len = scale.intervals.length;
  const octaveShift = Math.floor(degree / len);
  const idx = ((degree % len) + len) % len;
  const midi = (baseOctave + 1 + octaveShift) * 12 + scale.root + scale.intervals[idx];
  return midiToNote(midi);
}

function inferProfileFromPrompt(vibeInput: string, customPrompt: string): VibeProfile {
  if (vibeInput && vibeInput !== 'Random' && vibeInput !== 'Vibe' && VIBE_PROFILES[vibeInput]) {
    return VIBE_PROFILES[vibeInput];
  }
  const p = (customPrompt || '').toLowerCase();
  if (p) {
    if (/boss|首领|决战|热血|战斗|燃|魂斗罗|终局|狂暴|机械/.test(p)) return VIBE_PROFILES['Boss Battle'];
    if (/地牢|幽暗|鬼|诡异|城堡|墓|悬疑|神秘|暗黑/.test(p)) return VIBE_PROFILES['Spooky Dungeon'];
    if (/赛博|霓虹|夜|雨夜|电子|科技|未来|都市|synth/.test(p)) return VIBE_PROFILES['Cyberpunk City'];
    if (/海|水|潜|浪|鱼|气泡|深蓝/.test(p)) return VIBE_PROFILES['Underwater Level'];
    if (/星|宇宙|太空|射击|激光|飞船|银河|科幻/.test(p)) return VIBE_PROFILES['Space Shooter'];
    if (/村|治愈|悠闲|咖啡|午后|田|森林|雪|安静|慢|chill|lo-?fi/.test(p)) return VIBE_PROFILES['Chill Village'];
    if (/跳|闯关|冒险|欢快|晴|彩虹|开心|马里奥|金币/.test(p)) return VIBE_PROFILES['Upbeat Platformer'];
  }
  const keys = Object.keys(VIBE_PROFILES);
  return VIBE_PROFILES[pick(keys)];
}

function resolveScale(musicKey: string, profile: VibeProfile): ScaleDef {
  if (musicKey && musicKey !== 'Random' && musicKey !== 'Keys') {
    const found = SCALES.find(s => s.key.toLowerCase() === musicKey.trim().toLowerCase());
    if (found) return found;
  }
  const matching = SCALES.filter(s => s.isMinor === profile.preferMinor);
  return pick(matching.length ? matching : SCALES);
}

function generateDrumSequence(variant: number, density: number): (string | null)[] {
  const seq: (string | null)[] = Array(16).fill(null);
  if (variant === 0) {
    // Kick / sub-drum pattern
    const kickTemplates = [
      [0, 4, 8, 12],
      [0, 3, 6, 8, 12, 14],
      [0, 6, 8, 10, 14],
      [0, 2, 8, 10, 12],
      [0, 4, 7, 8, 12, 15],
    ];
    const template = pick(kickTemplates);
    template.forEach(step => {
      seq[step] = step % 4 === 0 ? 'C1' : 'D1';
    });
    if (density > 0.7 && Math.random() > 0.4) {
      seq[15] = 'C1';
    }
  } else {
    // Snare / arcade percussion pattern
    const snareTemplates = [
      [4, 12],
      [4, 10, 12, 15],
      [2, 4, 6, 10, 12, 14],
      [4, 7, 12, 14],
      [2, 4, 8, 12, 14, 15],
    ];
    const template = pick(snareTemplates);
    template.forEach(step => {
      seq[step] = step === 4 || step === 12 ? 'G2' : 'D3';
    });
  }
  return seq;
}

function generateBassSequence(scale: ScaleDef, variant: number, density: number): (string | null)[] {
  const seq: (string | null)[] = Array(16).fill(null);
  const progressions = [
    [0, 0, 5, 4],
    [0, 3, 4, 4],
    [0, 5, 3, 4],
    [0, 2, 5, 4],
  ];
  const prog = pick(progressions);

  for (let step = 0; step < 16; step++) {
    const barChord = prog[Math.floor(step / 4)];
    if (variant === 0) {
      // Driving octave / pulse bass
      const playStep =
        step % 2 === 0
          ? Math.random() < Math.max(0.65, density)
          : density > 0.72 && Math.random() < 0.45;
      if (playStep) {
        const oct = step % 4 === 2 ? 3 : 2;
        seq[step] = scaleDegreeToNote(scale, barChord, oct);
      }
    } else {
      // Syncopated melodic bass
      const syncSteps = [0, 3, 6, 8, 11, 14];
      if (syncSteps.includes(step) || (density > 0.7 && step % 4 === 2 && Math.random() < 0.5)) {
        const offset = step % 4 === 3 ? 4 : step % 4 === 2 ? 2 : 0;
        seq[step] = scaleDegreeToNote(scale, barChord + offset, 2);
      }
    }
  }

  if (seq.every(n => n === null)) {
    seq[0] = scaleDegreeToNote(scale, 0, 2);
    seq[8] = scaleDegreeToNote(scale, 4, 2);
  }
  return seq;
}

function generateLeadSequence(scale: ScaleDef, variant: number, density: number): (string | null)[] {
  const seq: (string | null)[] = Array(16).fill(null);
  const motifDegrees = [0, 2, 4, 5, 7, 4, 2, 1];
  let cursor = pick([0, 2, 4, 7]);

  for (let step = 0; step < 16; step++) {
    if (variant === 0) {
      // Catchy arcade lead melody (call-and-response feel)
      const isPhraseGap = step === 7 || step === 15;
      const prob = step % 2 === 0 ? density * 0.92 : density * 0.52;
      if (!isPhraseGap && Math.random() < prob) {
        const jump = pick([-2, -1, 0, 1, 2, 3]);
        cursor = Math.max(-1, Math.min(9, cursor + jump));
        seq[step] = scaleDegreeToNote(scale, cursor, 4);
      }
    } else {
      // Rapid chiptune arpeggio / sparkle counter-lead
      const arpPattern = [0, 2, 4, 7, 4, 2, 4, 7];
      const shouldHit = density > 0.65 ? step % 2 === 0 || Math.random() < 0.45 : step % 2 === 0;
      if (shouldHit) {
        const deg = arpPattern[step % arpPattern.length] + (step >= 8 ? pick([0, 2, 3]) : 0);
        seq[step] = scaleDegreeToNote(scale, deg, 5);
      }
    }
  }

  if (seq.every(n => n === null)) {
    seq[0] = scaleDegreeToNote(scale, motifDegrees[0], 4);
    seq[4] = scaleDegreeToNote(scale, motifDegrees[2], 4);
    seq[8] = scaleDegreeToNote(scale, motifDegrees[4], 4);
  }
  return seq;
}

function generateChordSequence(scale: ScaleDef, variant: number, density: number): (string | null)[] {
  const seq: (string | null)[] = Array(16).fill(null);
  const roots = pick([
    [0, 5, 3, 4],
    [0, 3, 4, 0],
    [0, 4, 5, 3],
  ]);

  const buildTriad = (rootDegree: number, baseOctave: number) => {
    const n1 = scaleDegreeToNote(scale, rootDegree, baseOctave);
    const n2 = scaleDegreeToNote(scale, rootDegree + 2, baseOctave);
    const n3 = scaleDegreeToNote(scale, rootDegree + 4, baseOctave);
    return `${n1} ${n2} ${n3}`;
  };

  if (variant === 0) {
    // Rhythmic polyphonic chord stabs on strong beats
    const stabSteps = density > 0.65 ? [0, 3, 6, 8, 12, 14] : [0, 4, 8, 12];
    stabSteps.forEach(step => {
      const root = roots[Math.floor(step / 4)];
      seq[step] = buildTriad(root, 3);
    });
  } else {
    // Shimmering broken chords + occasional high triad sparkle
    for (let step = 0; step < 16; step += 2) {
      if (Math.random() < Math.max(0.55, density * 0.85)) {
        const root = roots[Math.floor(step / 4)];
        if (step % 4 === 0) {
          seq[step] = buildTriad(root, 4);
        } else {
          const arpOffset = [0, 2, 4, 2][(step / 2) % 4];
          seq[step] = scaleDegreeToNote(scale, root + arpOffset, 4);
        }
      }
    }
  }
  return seq;
}

function createUniquePadName(profile: VibeProfile, type: PadType, usedNames: Set<string>): string {
  const suffixes = TYPE_SUFFIXES[type];
  for (let tries = 0; tries < 24; tries++) {
    const candidate = `${pick(profile.prefixes)} ${pick(suffixes)}`;
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
  }
  return `像素 ${pick(suffixes)}`;
}

function buildSinglePad(
  id: number,
  type: PadType,
  variant: number,
  scale: ScaleDef,
  profile: VibeProfile,
  usedNames: Set<string>,
  volume = 0.85
): PadConfig {
  const osc = pick(profile.oscillators[type]);
  let sequence: (string | null)[];
  if (type === 'drum') {
    sequence = generateDrumSequence(variant, profile.density);
  } else if (type === 'bass') {
    sequence = generateBassSequence(scale, variant, profile.density);
  } else if (type === 'lead') {
    sequence = generateLeadSequence(scale, variant, profile.density);
  } else {
    sequence = generateChordSequence(scale, variant, profile.density);
  }

  return {
    id,
    name: createUniquePadName(profile, type, usedNames),
    type,
    volume,
    synthParams: { oscillatorType: osc },
    sequence,
  };
}

export function generateLocalKit(options: {
  vibe: string;
  musicKey: string;
  prompt?: string;
}): KitConfig {
  const customPrompt = (options.prompt || '').trim();
  const profile = inferProfileFromPrompt(options.vibe, customPrompt);
  const scale = resolveScale(options.musicKey, profile);

  let tempo = randInt(profile.tempoRange[0], profile.tempoRange[1]);
  if (/极速|狂飙|快|疾走|激燃/.test(customPrompt)) {
    tempo = Math.min(176, tempo + 14);
  } else if (/慢|舒缓|平静|催眠|慵懒|梦/.test(customPrompt)) {
    tempo = Math.max(76, tempo - 14);
  }

  const usedNames = new Set<string>();
  const layout: Array<{ type: PadType; variant: number }> = [
    { type: 'drum', variant: 0 },
    { type: 'drum', variant: 1 },
    { type: 'bass', variant: 0 },
    { type: 'bass', variant: 1 },
    { type: 'lead', variant: 0 },
    { type: 'lead', variant: 1 },
    { type: 'chord', variant: 0 },
    { type: 'chord', variant: 1 },
  ];

  const pads = layout.map((slot, idx) =>
    buildSinglePad(idx, slot.type, slot.variant, scale, profile, usedNames, 0.85)
  );

  const title = customPrompt
    ? customPrompt.slice(0, 16)
    : `${profile.zhLabel}套件`;

  return {
    id: `kit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title,
    key: scale.key,
    tempo,
    vibe: profile.vibe,
    prompt: customPrompt || undefined,
    source: 'local',
    createdAt: Date.now(),
    pads,
  };
}

export function regenerateLocalPad(kit: KitConfig, padId: number): PadConfig {
  const target = kit.pads.find(p => p.id === padId);
  const type = (['drum', 'bass', 'lead', 'chord'].includes(target?.type || '')
    ? target!.type
    : 'lead') as PadType;

  const profile = inferProfileFromPrompt(kit.vibe || 'Random', kit.prompt || '');
  const scale = resolveScale(kit.key, profile);
  const usedNames = new Set(kit.pads.map(p => p.name));
  const variant = Math.random() < 0.5 ? 0 : 1;

  return buildSinglePad(
    padId,
    type,
    variant,
    scale,
    profile,
    usedNames,
    target?.volume ?? 0.85
  );
}
