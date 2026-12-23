import type { WeatherType } from './types';

/**
 * Pure procedural Web Audio ambient soundscape for BamShahr.
 * Zero external audio assets needed — generates soft wind, rain, distant thunder,
 * intermittent birdsong, fountain murmur, and warm indoor room tone.
 */
export class TownAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private indoorGain: GainNode | null = null;
  private birdTimer = 0;
  private enabled = false;
  private weather: WeatherType = 'sunny';
  private indoors = false;
  private isNight = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next) {
      this.ensureInit();
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      this.applyMix();
      this.scheduleBird();
    } else {
      window.clearTimeout(this.birdTimer);
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.18);
      }
    }
  }

  public updateState(weather: WeatherType, indoors: boolean, isNight: boolean): void {
    this.weather = weather;
    this.indoors = indoors;
    this.isNight = isNight;
    if (this.enabled) {
      this.applyMix();
    }
  }

  public playThunder(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const dur = 2.6;
    const buffer = this.ctx.createBuffer(1, Math.floor(this.ctx.sampleRate * dur), this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      const env = Math.exp(-i / (this.ctx.sampleRate * 0.9)) * Math.min(1, i / (this.ctx.sampleRate * 0.06));
      data[i] = last * env * 2.8;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = this.indoors ? 140 : 220;
    const gain = this.ctx.createGain();
    gain.gain.value = this.indoors ? 0.35 : 0.65;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
  }

  private ensureInit(): void {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Shared looping soft pink noise buffer (4s)
    const len = ctx.sampleRate * 4;
    const noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const out = noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i += 1) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      out[i] = (b0 + b1 + b2 + white * 0.015) * 0.4;
    }

    // Wind / outdoor air
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 0.7;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter).connect(windGain).connect(master);
    windSrc.start();
    this.windGain = windGain;

    // Rain patter
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = noiseBuf;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 950;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainSrc.connect(rainFilter).connect(rainGain).connect(master);
    rainSrc.start();
    this.rainGain = rainGain;

    // Warm indoor cafe/room murmur
    const roomSrc = ctx.createBufferSource();
    roomSrc.buffer = noiseBuf;
    roomSrc.loop = true;
    const roomFilter = ctx.createBiquadFilter();
    roomFilter.type = 'lowpass';
    roomFilter.frequency.value = 260;
    const indoorGain = ctx.createGain();
    indoorGain.gain.value = 0;
    roomSrc.connect(roomFilter).connect(indoorGain).connect(master);
    roomSrc.start();
    this.indoorGain = indoorGain;
  }

  private applyMix(): void {
    if (!this.ctx || !this.masterGain || !this.windGain || !this.rainGain || !this.indoorGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(0.42, now, 0.25);

    const rainy = this.weather === 'rainy' || this.weather === 'stormy';
    const windTarget = this.indoors ? 0.03 : rainy ? 0.22 : 0.14;
    const rainTarget = rainy ? (this.indoors ? 0.11 : this.weather === 'stormy' ? 0.42 : 0.28) : 0;
    const roomTarget = this.indoors ? 0.26 : 0;

    this.windGain.gain.setTargetAtTime(windTarget, now, 0.35);
    this.rainGain.gain.setTargetAtTime(rainTarget, now, 0.35);
    this.indoorGain.gain.setTargetAtTime(roomTarget, now, 0.35);
  }

  private scheduleBird(): void {
    window.clearTimeout(this.birdTimer);
    if (!this.enabled) return;
    const delay = 2600 + Math.random() * 4800;
    this.birdTimer = window.setTimeout(() => {
      if (this.enabled && !this.indoors && !this.isNight && (this.weather === 'sunny' || this.weather === 'cloudy')) {
        this.chirp();
      }
      this.scheduleBird();
    }, delay);
  }

  private chirp(): void {
    if (!this.ctx || !this.masterGain || this.ctx.state === 'suspended') return;
    const now = this.ctx.currentTime;
    const baseFreq = 2100 + Math.random() * 900;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.38, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.92, now + 0.14);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.035, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public dispose(): void {
    window.clearTimeout(this.birdTimer);
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
