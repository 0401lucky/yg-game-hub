/* 纯 WebAudio 合成音效（兼容 Node 单测与浏览器双端，无外部音频依赖） */

type WaveType = 'sine' | 'square' | 'sawtooth' | 'triangle';

interface ToneOptions {
  freq?: number;
  dur?: number;
  type?: WaveType;
  vol?: number;
  slideTo?: number | null;
  delay?: number;
}

interface NoiseOptions {
  dur?: number;
  vol?: number;
  delay?: number;
  hp?: number;
}

interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): void;
  exponentialRampToValueAtTime(value: number, endTime: number): void;
}
interface AudioNodeLike { connect(dest: AudioNodeLike): void }
interface GainNodeLike extends AudioNodeLike { readonly gain: AudioParamLike }
interface OscillatorLike extends AudioNodeLike {
  type: WaveType;
  readonly frequency: AudioParamLike;
  start(when?: number): void;
  stop(when?: number): void;
}
interface BufferSourceLike extends AudioNodeLike {
  buffer: unknown;
  start(when?: number): void;
}
interface FilterLike extends AudioNodeLike {
  type: string;
  readonly frequency: AudioParamLike;
}
interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: AudioNodeLike;
  resume(): Promise<void>;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorLike;
  createBuffer(channels: number, length: number, sampleRate: number): { getChannelData(ch: number): Float32Array };
  createBufferSource(): BufferSourceLike;
  createBiquadFilter(): FilterLike;
}

type AudioContextCtor = new () => AudioContextLike;

class SoundEngine {
  private ctx: AudioContextLike | null = null;
  private master: GainNodeLike | null = null;
  private enabled = true;

  private ensureContext(): void {
    if (this.ctx) return;
    const g = globalThis as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
    const AC = g.AudioContext || g.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.28;
    this.master.connect(this.ctx.destination);
  }

  unlock(): void {
    this.ensureContext();
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setEnabled(v: boolean): void { this.enabled = Boolean(v); }
  isEnabled(): boolean { return this.enabled; }

  private tone({ freq = 440, dur = 0.12, type = 'sine', vol = 0.5, slideTo = null, delay = 0 }: ToneOptions): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  private noise({ dur = 0.16, vol = 0.35, delay = 0, hp = 300 }: NoiseOptions): void {
    if (!this.enabled || !this.ctx || !this.master) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = hp;
    const gain = this.ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t0);
  }

  plant(): void      { this.tone({ freq: 320, slideTo: 620, dur: 0.10, type: 'triangle', vol: 0.35 }); }
  sunCollect(): void { this.tone({ freq: 780, slideTo: 1180, dur: 0.10, type: 'sine', vol: 0.38 }); this.tone({ freq: 1180, dur: 0.08, type: 'sine', vol: 0.22, delay: 0.06 }); }
  shoot(): void      { this.tone({ freq: 900, slideTo: 500, dur: 0.06, type: 'square', vol: 0.14 }); }
  snowShoot(): void  { this.tone({ freq: 1400, slideTo: 800, dur: 0.09, type: 'sine', vol: 0.16 }); }
  hit(): void        { this.noise({ dur: 0.07, vol: 0.2, hp: 900 }); }
  zombieHit(): void  { this.tone({ freq: 180, slideTo: 90, dur: 0.10, type: 'sawtooth', vol: 0.2 }); }
  zombieDie(): void  { this.tone({ freq: 200, slideTo: 60, dur: 0.34, type: 'sawtooth', vol: 0.26 }); this.noise({ dur: 0.22, vol: 0.16, hp: 200 }); }
  explode(): void    { this.noise({ dur: 0.5, vol: 0.5, hp: 80 }); this.tone({ freq: 120, slideTo: 40, dur: 0.45, type: 'sawtooth', vol: 0.35 }); }
  chomp(): void      { this.tone({ freq: 260, slideTo: 110, dur: 0.18, type: 'square', vol: 0.28 }); }
  shovel(): void     { this.tone({ freq: 520, slideTo: 200, dur: 0.14, type: 'triangle', vol: 0.3 }); }
  error(): void      { this.tone({ freq: 180, dur: 0.14, type: 'square', vol: 0.24 }); }
  waveWarn(): void   { this.tone({ freq: 240, dur: 0.28, type: 'sawtooth', vol: 0.3 }); this.tone({ freq: 200, dur: 0.3, type: 'sawtooth', vol: 0.3, delay: 0.3 }); }
  win(): void        { [523, 659, 784, 1046].forEach((f, i) => this.tone({ freq: f, dur: 0.3, type: 'triangle', vol: 0.32, delay: i * 0.13 })); }
  lose(): void       { [400, 340, 280, 200].forEach((f, i) => this.tone({ freq: f, dur: 0.38, type: 'sawtooth', vol: 0.3, delay: i * 0.16 })); }
  click(): void      { this.tone({ freq: 640, dur: 0.05, type: 'square', vol: 0.16 }); }
}

export const Sound = new SoundEngine();
