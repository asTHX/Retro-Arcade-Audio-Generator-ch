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

class AudioEngine {
  private synths: Map<number, Tone.PolySynth | Tone.Synth | Tone.MembraneSynth> = new Map();
  private padGains: Map<number, Tone.Gain> = new Map();
  private sequences: Map<number, Tone.Sequence> = new Map();
  private stepClock: Tone.Sequence | null = null;
  private activePadIds: Set<number> = new Set();
  private stepListeners: Set<StepListener> = new Set();
  private isInitialized = false;
  private currentKit: KitConfig | null = null;

  // Effects
  private filter!: Tone.Filter;
  private bitcrusher!: Tone.BitCrusher;
  private delay!: Tone.FeedbackDelay;
  private reverb!: Tone.Freeverb;
  private masterVolume!: Tone.Volume;

  // Recording
  private recorder: MediaRecorder | null = null;
  private audioChunks: Blob[] = [];
  private mediaStreamDestination: MediaStreamAudioDestinationNode | null = null;
  private recordingMimeType = 'audio/webm';

  async init() {
    if (this.isInitialized) return;
    await Tone.start();

    // Master Bus
    this.filter = new Tone.Filter(20000, 'lowpass');
    this.bitcrusher = new Tone.BitCrusher(4);
    this.bitcrusher.wet.value = 0; // default off

    this.delay = new Tone.FeedbackDelay('8n', 0.5);
    this.delay.wet.value = 0;

    this.reverb = new Tone.Freeverb();
    this.reverb.wet.value = 0;

    this.masterVolume = new Tone.Volume(0).toDestination();

    // Routing
    this.filter.connect(this.bitcrusher);
    this.bitcrusher.connect(this.delay);
    this.delay.connect(this.reverb);
    this.reverb.connect(this.masterVolume);

    // Setup Recording (graceful fallback for mobile browsers like iOS Safari)
    try {
      const context = Tone.context.rawContext as AudioContext;
      if (typeof MediaRecorder !== 'undefined' && typeof context.createMediaStreamDestination === 'function') {
        this.mediaStreamDestination = context.createMediaStreamDestination();
        this.masterVolume.connect(this.mediaStreamDestination);

        const candidateTypes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
        const supported = candidateTypes.find(t => MediaRecorder.isTypeSupported?.(t));
        this.recordingMimeType = supported || 'audio/webm';

        this.recorder = supported
          ? new MediaRecorder(this.mediaStreamDestination.stream, { mimeType: supported })
          : new MediaRecorder(this.mediaStreamDestination.stream);

        this.recorder.ondataavailable = (e) => {
          if (e.data.size > 0) this.audioChunks.push(e.data);
        };
      }
    } catch (err) {
      console.warn('Recording unavailable on this device:', err);
      this.recorder = null;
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

  private createPadAudioNodes(pad: PadConfig) {
    const initialGain = typeof pad.volume === 'number' ? Math.max(0, Math.min(1, pad.volume)) : 0.85;
    const gainNode = new Tone.Gain(initialGain).connect(this.filter);
    this.padGains.set(pad.id, gainNode);

    let synth: Tone.PolySynth | Tone.Synth | Tone.MembraneSynth;
    if (pad.type === 'drum') {
      synth = new Tone.MembraneSynth().connect(gainNode);
    } else if (pad.type === 'chord') {
      synth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: (pad.synthParams?.oscillatorType || 'square') as any },
      }).connect(gainNode);
    } else {
      synth = new Tone.Synth({
        oscillator: { type: (pad.synthParams?.oscillatorType || 'square') as any },
        envelope: { attack: 0.04, decay: 0.1, sustain: 0.3, release: 0.8 },
      }).connect(gainNode);
    }
    this.synths.set(pad.id, synth);

    const normalizedSeq = Array.from({ length: 16 }, (_, i) => pad.sequence[i] ?? null);
    const seq = new Tone.Sequence(
      (time, note) => {
        if (!this.activePadIds.has(pad.id)) return;
        if (note && note !== 'null') {
          try {
            if (pad.type === 'drum') {
              (synth as Tone.MembraneSynth).triggerAttackRelease(note, '16n', time);
            } else if (pad.type === 'chord') {
              (synth as Tone.PolySynth).triggerAttackRelease([note], '16n', time);
            } else {
              (synth as Tone.Synth).triggerAttackRelease(note, '16n', time);
            }
          } catch {
            // Skip invalid note string gracefully
          }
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

    // Clear existing
    Tone.Transport.stop();
    Tone.Transport.position = '0:0:0';

    this.activePadIds.clear();
    this.emitStep({ step: -1, triggeredPadIds: [] });

    this.synths.forEach(s => s.dispose());
    this.synths.clear();
    this.padGains.forEach(g => g.dispose());
    this.padGains.clear();
    this.sequences.forEach(s => s.dispose());
    this.sequences.clear();

    Tone.Transport.bpm.value = Math.max(70, Math.min(180, kit.tempo || 120));

    kit.pads.forEach((pad) => {
      this.createPadAudioNodes(pad);
    });

    this.startStepClock();
  }

  replacePad(newPad: PadConfig) {
    if (!this.isInitialized || !this.currentKit) return;

    // Update kit reference in place
    this.currentKit = {
      ...this.currentKit,
      pads: this.currentKit.pads.map(p => (p.id === newPad.id ? newPad : p)),
    };

    // Dispose old nodes for this pad only without interrupting Transport or other pads
    this.sequences.get(newPad.id)?.dispose();
    this.sequences.delete(newPad.id);
    this.synths.get(newPad.id)?.dispose();
    this.synths.delete(newPad.id);
    this.padGains.get(newPad.id)?.dispose();
    this.padGains.delete(newPad.id);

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
        (synth as Tone.MembraneSynth).triggerAttackRelease(note, '16n', time);
      } else if (pad.type === 'chord') {
        (synth as Tone.PolySynth).triggerAttackRelease([note], '16n', time);
      } else {
        (synth as Tone.Synth).triggerAttackRelease(note, '16n', time);
      }
    } catch (e) {
      console.warn('Failed to trigger note', e);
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
    return this.recordingMimeType.includes('mp4') ? 'mp4' : 'webm';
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
    this.filter.frequency.rampTo(freq, 0.1);
    this.filter.Q.rampTo(y * 20, 0.1);
  }

  setDelay(x: number, y: number) {
    if (!this.delay) return;
    this.delay.wet.rampTo(x > 0.05 || y > 0.05 ? 1 : 0, 0.1);
    this.delay.delayTime.rampTo(x * 1.0, 0.1);
    this.delay.feedback.rampTo(y * 0.9, 0.1);
  }

  setBitcrush(value: number) {
    if (!this.bitcrusher) return;
    this.bitcrusher.wet.rampTo(value, 0.1);
    this.bitcrusher.bits.value = Math.max(1, Math.floor(8 - value * 7));
  }

  setReverb(value: number) {
    if (!this.reverb) return;
    this.reverb.wet.rampTo(value, 0.1);
    this.reverb.roomSize.rampTo(value * 0.9, 0.1);
  }

  startRecording() {
    if (this.recorder && this.recorder.state === 'inactive') {
      this.audioChunks = [];
      this.recorder.start();
    }
  }

  stopRecording(): Promise<Blob> {
    return new Promise((resolve) => {
      if (!this.recorder || this.recorder.state === 'inactive') {
        resolve(new Blob());
        return;
      }
      this.recorder.onstop = () => {
        const blob = new Blob(this.audioChunks, { type: this.recordingMimeType });
        resolve(blob);
      };
      this.recorder.stop();
    });
  }
}

export const audioEngine = new AudioEngine();
