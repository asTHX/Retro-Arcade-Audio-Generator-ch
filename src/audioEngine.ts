import * as Tone from 'tone';

export interface PadConfig {
  id: number;
  name: string;
  type: string;
  volume?: number; // 0.0 to 1.0
  synthParams: { oscillatorType: string };
  sequence: (string | null)[];
}

export interface KitConfig {
  id?: string;
  title?: string;
  key: string;
  tempo: number;
  vibe?: string;
  prompt?: string;
  source?: 'ai' | 'local';
  createdAt?: number;
  pads: PadConfig[];
}

export interface StepSyncEvent {
  step: number; // -1 when stopped, 0..15 while running
  triggeredPadIds: number[];
}

type StepListener = (event: StepSyncEvent) => void;

type PadSynth = Tone.PolySynth | Tone.Synth | Tone.MembraneSynth | Tone.NoiseSynth;

function parseChordNotes(raw: string): string[] {
  const parts = raw
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  return parts.length > 0 ? parts : ['C4'];
}

function isSnareAccent(note: string): boolean {
  const match = note.match(/(\d+)$/);
  if (!match) return true;
  // Lower pitches (e.g. G2) -> punchy snare decay; higher pitches (e.g. D3/C4) -> crisp hi-hat tick
  return parseInt(match[1], 10) <= 2;
}

function encodeStereoWav(leftChunks: Float32Array[], rightChunks: Float32Array[], sampleRate: number): Blob {
  let totalLength = 0;
  for (let i = 0; i < leftChunks.length; i++) {
    totalLength += leftChunks[i].length;
  }

  const numChannels = 2;
  const bytesPerSample = 2; // 16-bit PCM
  const dataSize = totalLength * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // Standard RIFF WAVE header
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true); // BitsPerSample
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let c = 0; c < leftChunks.length; c++) {
    const left = leftChunks[c];
    const right = rightChunks[c];
    for (let i = 0; i < left.length; i++) {
      const lSample = Math.max(-1, Math.min(1, left[i]));
      const rSample = Math.max(-1, Math.min(1, right[i]));
      view.setInt16(offset, lSample < 0 ? lSample * 0x8000 : lSample * 0x7fff, true);
      offset += 2;
      view.setInt16(offset, rSample < 0 ? rSample * 0x8000 : rSample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

class AudioEngine {
  private synths: Map<number, PadSynth> = new Map();
  private padExtras: Map<number, Tone.ToneAudioNode[]> = new Map();
  private padGains: Map<number, Tone.Gain> = new Map();
  private sequences: Map<number, Tone.Sequence> = new Map();
  private stepClock: Tone.Sequence | null = null;
  private activePadIds: Set<number> = new Set();
  private stepListeners: Set<StepListener> = new Set();
  private isInitialized = false;
  private currentKit: KitConfig | null = null;

  // Master FX Chain
  private filter!: Tone.Filter;
  private bitcrusher!: Tone.BitCrusher;
  private delay!: Tone.FeedbackDelay;
  private reverb!: Tone.Freeverb;
  private limiter!: Tone.Limiter;
  private masterVolume!: Tone.Volume;

  // Universal PCM WAV Recording (AudioWorklet primary + Tone.Recorder fallback)
  private isCapturingPcm = false;
  private pcmLeftChunks: Float32Array[] = [];
  private pcmRightChunks: Float32Array[] = [];
  private workletNode: AudioWorkletNode | null = null;
  private silentSink: GainNode | null = null;
  private fallbackRecorder: Tone.Recorder | null = null;
  private sampleRate = 44100;
  private lastRecordingExt = 'wav';
  private pendingFlushResolve: (() => void) | null = null;

  async init() {
    if (this.isInitialized) return;
    await Tone.start();

    // Master Bus with Limiter to eliminate multi-pad digital clipping & WAV distortion
    this.filter = new Tone.Filter(20000, 'lowpass');
    this.bitcrusher = new Tone.BitCrusher(4);
    this.bitcrusher.wet.value = 0;

    this.delay = new Tone.FeedbackDelay('8n', 0.45);
    this.delay.wet.value = 0;

    this.reverb = new Tone.Freeverb();
    this.reverb.wet.value = 0;

    this.limiter = new Tone.Limiter(-1);
    this.masterVolume = new Tone.Volume(-1).toDestination();

    // Routing: Pads -> Filter -> BitCrusher -> Delay -> Reverb -> Limiter -> MasterVolume
    this.filter.connect(this.bitcrusher);
    this.bitcrusher.connect(this.delay);
    this.delay.connect(this.reverb);
    this.reverb.connect(this.limiter);
    this.limiter.connect(this.masterVolume);

    // Setup Universal Stereo PCM Capture via AudioWorkletNode (compatible with Tone v15 standardized-audio-context)
    const toneCtx = Tone.getContext();
    const rawCtx = toneCtx.rawContext as any;
    this.sampleRate = rawCtx?.sampleRate || 44100;

    let workletReady = false;
    try {
      if (rawCtx?.audioWorklet && typeof rawCtx.audioWorklet.addModule === 'function') {
        const processorCode = `
          class ByteBeatsPcmRecorder extends AudioWorkletProcessor {
            constructor() {
              super();
              this.recording = false;
              this.chunkSize = 4096;
              this.leftBuf = new Float32Array(this.chunkSize);
              this.rightBuf = new Float32Array(this.chunkSize);
              this.offset = 0;
              this.port.onmessage = (e) => {
                const msg = e.data || {};
                if (msg.command === 'start') {
                  this.offset = 0;
                  this.recording = true;
                } else if (msg.command === 'stop') {
                  if (this.recording && this.offset > 0) {
                    const l = this.leftBuf.slice(0, this.offset);
                    const r = this.rightBuf.slice(0, this.offset);
                    this.port.postMessage({ type: 'chunk', left: l, right: r }, [l.buffer, r.buffer]);
                  }
                  this.offset = 0;
                  this.recording = false;
                  this.port.postMessage({ type: 'stopped' });
                }
              };
            }
            process(inputs) {
              if (!this.recording) return true;
              const input = inputs[0];
              if (!input || input.length === 0) return true;
              const leftIn = input[0];
              if (!leftIn || leftIn.length === 0) return true;
              const rightIn = input.length > 1 && input[1] ? input[1] : leftIn;
              for (let i = 0; i < leftIn.length; i++) {
                this.leftBuf[this.offset] = leftIn[i];
                this.rightBuf[this.offset] = rightIn[i];
                this.offset++;
                if (this.offset >= this.chunkSize) {
                  const l = this.leftBuf;
                  const r = this.rightBuf;
                  this.port.postMessage({ type: 'chunk', left: l, right: r }, [l.buffer, r.buffer]);
                  this.leftBuf = new Float32Array(this.chunkSize);
                  this.rightBuf = new Float32Array(this.chunkSize);
                  this.offset = 0;
                }
              }
              return true;
            }
          }
          try {
            registerProcessor('byte-beats-pcm-recorder', ByteBeatsPcmRecorder);
          } catch (_) {}
        `;
        const workletUrl = URL.createObjectURL(
          new Blob([processorCode], { type: 'application/javascript' })
        );
        try {
          await rawCtx.audioWorklet.addModule(workletUrl);
        } finally {
          URL.revokeObjectURL(workletUrl);
        }

        const worklet = toneCtx.createAudioWorkletNode('byte-beats-pcm-recorder', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        }) as unknown as AudioWorkletNode;

        const silentGain = toneCtx.createGain() as unknown as GainNode;
        silentGain.gain.value = 0;

        worklet.port.onmessage = (event: MessageEvent) => {
          const data = event.data;
          if (!data) return;
          if (data.type === 'chunk' && data.left && data.right) {
            this.pcmLeftChunks.push(data.left);
            this.pcmRightChunks.push(data.right);
          } else if (data.type === 'stopped') {
            if (this.pendingFlushResolve) {
              const resolve = this.pendingFlushResolve;
              this.pendingFlushResolve = null;
              resolve();
            }
          }
        };

        Tone.connect(this.masterVolume, worklet as any);
        (worklet as any).connect(silentGain);
        (silentGain as any).connect(rawCtx.destination);

        this.workletNode = worklet;
        this.silentSink = silentGain;
        workletReady = true;
      }
    } catch (err) {
      console.warn('AudioWorklet PCM capture unavailable, falling back to Tone.Recorder:', err);
    }

    if (!workletReady) {
      try {
        this.fallbackRecorder = new Tone.Recorder();
        this.masterVolume.connect(this.fallbackRecorder);
      } catch (err) {
        console.warn('Fallback Tone.Recorder unavailable:', err);
      }
    }

    this.isInitialized = true;
  }

  async resume() {
    if (Tone.context.state !== 'running') {
      await Tone.start();
    }
  }

  subscribeStep(listener: StepListener): () => void {
    this.stepListeners.add(listener);
    return () => {
      this.stepListeners.delete(listener);
    };
  }

  private emitStep(event: StepSyncEvent) {
    this.stepListeners.forEach(listener => listener(event));
  }

  private disposePadNodes(padId: number) {
    this.sequences.get(padId)?.dispose();
    this.sequences.delete(padId);
    this.synths.get(padId)?.dispose();
    this.synths.delete(padId);
    const extras = this.padExtras.get(padId);
    if (extras) {
      extras.forEach(node => node.dispose());
      this.padExtras.delete(padId);
    }
    this.padGains.get(padId)?.dispose();
    this.padGains.delete(padId);
  }

  private createPadAudioNodes(pad: PadConfig) {
    const initialGain = typeof pad.volume === 'number' ? Math.max(0, Math.min(1, pad.volume)) : 0.85;
    const gainNode = new Tone.Gain(initialGain).connect(this.filter);
    this.padGains.set(pad.id, gainNode);

    let synth: PadSynth;
    const extras: Tone.ToneAudioNode[] = [];

    if (pad.type === 'drum') {
      if (pad.id % 2 === 1) {
        // Classic 8-bit NES/GameBoy noise channel snare & crisp hi-hat percussion
        const hpFilter = new Tone.Filter(1600, 'highpass').connect(gainNode);
        extras.push(hpFilter);
        synth = new Tone.NoiseSynth({
          noise: { type: 'white' },
          envelope: { attack: 0.002, decay: 0.12, sustain: 0, release: 0.03 },
          volume: -6,
        }).connect(hpFilter);
      } else {
        // Punchy chiptune kick / sub-drum
        synth = new Tone.MembraneSynth({
          pitchDecay: 0.04,
          octaves: 5,
          envelope: { attack: 0.002, decay: 0.22, sustain: 0.01, release: 0.2 },
          volume: -2,
        }).connect(gainNode);
      }
    } else if (pad.type === 'chord') {
      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: (pad.synthParams?.oscillatorType || 'square') as any },
        envelope: { attack: 0.015, decay: 0.14, sustain: 0.25, release: 0.28 },
        volume: -7,
      }).connect(gainNode);
    } else if (pad.type === 'bass') {
      synth = new Tone.Synth({
        oscillator: { type: (pad.synthParams?.oscillatorType || 'triangle') as any },
        envelope: { attack: 0.01, decay: 0.12, sustain: 0.35, release: 0.18 },
        volume: -4,
      }).connect(gainNode);
    } else {
      synth = new Tone.Synth({
        oscillator: { type: (pad.synthParams?.oscillatorType || 'square') as any },
        envelope: { attack: 0.02, decay: 0.1, sustain: 0.28, release: 0.45 },
        volume: -5,
      }).connect(gainNode);
    }

    this.synths.set(pad.id, synth);
    if (extras.length > 0) {
      this.padExtras.set(pad.id, extras);
    }

    const normalizedSeq = Array.from({ length: 16 }, (_, i) => pad.sequence[i] ?? null);
    const seq = new Tone.Sequence(
      (time, note) => {
        if (!this.activePadIds.has(pad.id)) return;
        if (note && note !== 'null') {
          this.triggerSynthNote(pad, note, time);
        }
      },
      normalizedSeq,
      '16n'
    );

    this.sequences.set(pad.id, seq);
    seq.start(0);
  }

  private startStepClock() {
    if (this.stepClock) {
      this.stepClock.dispose();
      this.stepClock = null;
    }

    const steps = Array.from({ length: 16 }, (_, i) => i);
    this.stepClock = new Tone.Sequence(
      (time, stepIndex) => {
        const triggered: number[] = [];
        if (this.currentKit) {
          for (const pad of this.currentKit.pads) {
            if (!this.activePadIds.has(pad.id)) continue;
            const note = pad.sequence[stepIndex];
            if (note && note !== 'null') {
              triggered.push(pad.id);
            }
          }
        }
        Tone.Draw.schedule(() => {
          this.emitStep({ step: stepIndex, triggeredPadIds: triggered });
        }, time);
      },
      steps,
      '16n'
    );
    this.stepClock.start(0);
  }

  loadKit(kit: KitConfig) {
    if (!this.isInitialized) return;
    this.currentKit = kit;

    Tone.Transport.stop();
    Tone.Transport.position = '0:0:0';

    this.activePadIds.clear();
    this.emitStep({ step: -1, triggeredPadIds: [] });

    for (const id of Array.from(this.synths.keys())) {
      this.disposePadNodes(id);
    }

    Tone.Transport.bpm.value = Math.max(70, Math.min(180, kit.tempo || 120));

    kit.pads.forEach((pad) => {
      this.createPadAudioNodes(pad);
    });

    this.startStepClock();
  }

  replacePad(newPad: PadConfig) {
    if (!this.isInitialized || !this.currentKit) return;

    this.currentKit = {
      ...this.currentKit,
      pads: this.currentKit.pads.map(p => (p.id === newPad.id ? newPad : p)),
    };

    this.disposePadNodes(newPad.id);
    this.createPadAudioNodes(newPad);
  }

  setPadVolume(id: number, volume: number) {
    const clamped = Math.max(0, Math.min(1, volume));
    const gainNode = this.padGains.get(id);
    if (gainNode) {
      gainNode.gain.rampTo(clamped, 0.04);
    }
    if (this.currentKit) {
      this.currentKit = {
        ...this.currentKit,
        pads: this.currentKit.pads.map(p => (p.id === id ? { ...p, volume: clamped } : p)),
      };
    }
  }

  setTempo(bpm: number) {
    const clamped = Math.max(70, Math.min(180, Math.round(bpm)));
    if (this.isInitialized) {
      Tone.Transport.bpm.rampTo(clamped, 0.08);
    }
    if (this.currentKit) {
      this.currentKit = { ...this.currentKit, tempo: clamped };
    }
  }

  private getActivePadCount(): number {
    return this.activePadIds.size;
  }

  private triggerSynthNote(pad: PadConfig, note: string, time: number) {
    const synth = this.synths.get(pad.id);
    if (!synth) return;
    try {
      if (pad.type === 'drum') {
        if (synth instanceof Tone.NoiseSynth) {
          const snare = isSnareAccent(note);
          synth.envelope.decay = snare ? 0.13 : 0.04;
          synth.triggerAttackRelease(snare ? '16n' : '32n', time);
        } else {
          const first = parseChordNotes(note)[0];
          (synth as Tone.MembraneSynth).triggerAttackRelease(first, '16n', time);
        }
      } else if (pad.type === 'chord') {
        const chordNotes = parseChordNotes(note);
        (synth as Tone.PolySynth).triggerAttackRelease(chordNotes, '8n', time);
      } else {
        const first = parseChordNotes(note)[0];
        (synth as Tone.Synth).triggerAttackRelease(first, '16n', time);
      }
    } catch {
      // Skip invalid note gracefully
    }
  }

  playPad(id: number) {
    if (this.activePadIds.has(id)) return;

    const pad = this.currentKit?.pads.find(p => p.id === id);
    const firstNote = pad?.sequence.find(n => n && n !== 'null') || (pad?.type === 'drum' ? 'C1' : 'C4');

    if (this.getActivePadCount() === 0) {
      Tone.Transport.stop();
      Tone.Transport.position = '0:0:0';
      Tone.Transport.start();
      this.activePadIds.add(id);

      if (pad && firstNote && (pad.sequence[0] === null || pad.sequence[0] === 'null')) {
        this.triggerSynthNote(pad, firstNote, Tone.now());
      }
    } else {
      this.activePadIds.add(id);
      if (pad && firstNote) {
        try {
          const parts = Tone.Transport.position.toString().split(':');
          const beat = parseInt(parts[1] || '0', 10);
          const sixteenth = parseInt(parts[2] || '0', 10);
          const currentStep = (beat * 4 + sixteenth) % 16;
          if (pad.sequence[currentStep] === null || pad.sequence[currentStep] === 'null') {
            this.triggerSynthNote(pad, firstNote, Tone.now());
          }
        } catch {
          this.triggerSynthNote(pad, firstNote, Tone.now());
        }
      }
    }
  }

  stopPad(id: number) {
    this.activePadIds.delete(id);
    if (this.getActivePadCount() === 0) {
      Tone.Transport.stop();
      Tone.Transport.position = '0:0:0';
      this.emitStep({ step: -1, triggeredPadIds: [] });
    }
  }

  stopAllPads() {
    this.activePadIds.clear();
    Tone.Transport.stop();
    Tone.Transport.position = '0:0:0';
    this.emitStep({ step: -1, triggeredPadIds: [] });
  }

  getRecordingExtension(): string {
    return this.lastRecordingExt;
  }

  togglePad(id: number): boolean {
    const seq = this.sequences.get(id);
    if (!seq) return false;
    if (this.activePadIds.has(id)) {
      this.stopPad(id);
      return false;
    } else {
      this.playPad(id);
      return true;
    }
  }

  setFilter(x: number, y: number) {
    if (!this.filter) return;
    const minFreq = 200;
    const maxFreq = 20000;
    const freq = minFreq * Math.pow(maxFreq / minFreq, x);
    this.filter.frequency.rampTo(freq, 0.08);
    // Keep resonance musical & safe (0..14) so limiter stays clean
    this.filter.Q.rampTo(y * 14, 0.08);
  }

  setDelay(x: number, y: number) {
    if (!this.delay) return;
    const intensity = Math.max(x, y);
    const wet = intensity <= 0.03 ? 0 : Math.min(0.55, intensity * 0.55);
    this.delay.wet.rampTo(wet, 0.08);
    this.delay.delayTime.rampTo(0.06 + x * 0.65, 0.08);
    this.delay.feedback.rampTo(Math.min(0.78, y * 0.78), 0.08);
  }

  setBitcrush(value: number) {
    if (!this.bitcrusher) return;
    this.bitcrusher.wet.rampTo(value, 0.08);
    this.bitcrusher.bits.value = Math.max(1, Math.floor(8 - value * 7));
  }

  setReverb(value: number) {
    if (!this.reverb) return;
    this.reverb.wet.rampTo(value * 0.8, 0.08);
    this.reverb.roomSize.rampTo(Math.min(0.88, value * 0.88), 0.08);
  }

  resetEffects() {
    this.setFilter(1.0, 0.0);
    this.setDelay(0.0, 0.0);
    this.setBitcrush(0.0);
    this.setReverb(0.0);
  }

  startRecording() {
    this.lastRecordingExt = 'wav';
    if (this.workletNode) {
      this.pcmLeftChunks = [];
      this.pcmRightChunks = [];
      this.isCapturingPcm = true;
      this.workletNode.port.postMessage({ command: 'start' });
      return;
    }
    if (this.fallbackRecorder) {
      void this.fallbackRecorder.start();
    }
  }

  async stopRecording(): Promise<Blob> {
    if (this.workletNode && this.isCapturingPcm) {
      this.isCapturingPcm = false;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          this.pendingFlushResolve = null;
          resolve();
        }, 250);
        this.pendingFlushResolve = () => {
          clearTimeout(timer);
          resolve();
        };
        this.workletNode?.port.postMessage({ command: 'stop' });
      });

      if (this.pcmLeftChunks.length === 0) {
        return new Blob([], { type: 'audio/wav' });
      }
      const blob = encodeStereoWav(this.pcmLeftChunks, this.pcmRightChunks, this.sampleRate);
      this.pcmLeftChunks = [];
      this.pcmRightChunks = [];
      this.lastRecordingExt = 'wav';
      return blob;
    }

    if (this.fallbackRecorder) {
      try {
        const rawBlob = await this.fallbackRecorder.stop();
        // Convert MediaRecorder output to universal 16-bit PCM WAV when decodable
        try {
          const arrayBuf = await rawBlob.arrayBuffer();
          const rawCtx = Tone.getContext().rawContext as any;
          if (rawCtx && typeof rawCtx.decodeAudioData === 'function') {
            const decoded: AudioBuffer = await rawCtx.decodeAudioData(arrayBuf.slice(0));
            const left = decoded.getChannelData(0);
            const right = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : left;
            this.lastRecordingExt = 'wav';
            return encodeStereoWav([left], [right], decoded.sampleRate || this.sampleRate);
          }
        } catch {
          // Keep original encoded blob if decodeAudioData is unavailable
        }
        const mime = rawBlob.type || 'audio/webm';
        if (mime.includes('mp4') || mime.includes('m4a')) {
          this.lastRecordingExt = 'm4a';
        } else if (mime.includes('ogg')) {
          this.lastRecordingExt = 'ogg';
        } else {
          this.lastRecordingExt = 'webm';
        }
        return rawBlob;
      } catch (err) {
        console.warn('Fallback recorder stop failed:', err);
      }
    }

    return new Blob([], { type: 'audio/wav' });
  }
}

export const audioEngine = new AudioEngine();
