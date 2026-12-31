import type { WeaponId } from './types';

/**
 * Procedural Web Audio Synthesizer — Zero external files / zero 404s.
 * Split dual-bus architecture:
 * - dryBus: 100% dry & crisp for KovaaK's hitmarkers, parkour checkpoint chimes, and fanfares
 * - tapeBus: Optional VHS lo-fi bandpass EQ filter for world/movement audio (zero hiss)
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private dryBus: GainNode | null = null;
  private tapeBus: GainNode | null = null;
  private tapeFilter: BiquadFilterNode | null = null;

  private volume = 0.7;
  private muted = false;
  private vhsTapeEnabled = true;
  private vhsTapeIntensity = 0.78;
  private noiseBuffer: AudioBuffer | null = null;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;

      // Master brickwall safety limiter prevents harsh clipping or ear-fatiguing peaks across all SFX + music
      this.masterLimiter = this.ctx.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -4;
      this.masterLimiter.knee.value = 3;
      this.masterLimiter.ratio.value = 20;
      this.masterLimiter.attack.value = 0.001;
      this.masterLimiter.release.value = 0.08;

      this.masterGain.connect(this.masterLimiter);
      this.masterLimiter.connect(this.ctx.destination);

      // Dry bus (UI chimes, hitmarkers, split pings — always completely clean!)
      this.dryBus = this.ctx.createGain();
      this.dryBus.gain.value = 1.0;
      this.dryBus.connect(this.masterGain);

      // Tape bus (world/movement audio -> subtle lo-fi bandpass when VHS audio character is active)
      this.tapeBus = this.ctx.createGain();
      this.tapeFilter = this.ctx.createBiquadFilter();
      this.tapeFilter.type = 'bandpass';
      this.tapeFilter.frequency.value = 1900;
      this.tapeFilter.Q.value = 0.55;

      this.tapeBus.connect(this.tapeFilter);
      this.tapeFilter.connect(this.masterGain);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      this.applyTapeBusRouting();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  /** Expose shared AudioContext + masterGain so the Breakcore music engine shares global volume & mute. */
  public getAudioNodes(): { ctx: AudioContext; masterGain: GainNode; noiseBuffer: AudioBuffer } | null {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return null;
    return { ctx: this.ctx, masterGain: this.masterGain, noiseBuffer: this.noiseBuffer };
  }

  public setVolume(vol: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.01);
    }
    this.applyTapeBusRouting();
  }

  public setVhsTapeCharacter(enabled: boolean, intensity: number): void {
    this.vhsTapeEnabled = enabled;
    this.vhsTapeIntensity = Math.max(0, Math.min(1, intensity));
    this.applyTapeBusRouting();
  }

  private applyTapeBusRouting(): void {
    if (!this.ctx || !this.tapeBus || !this.tapeFilter || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const active = this.vhsTapeEnabled && this.vhsTapeIntensity > 0.01;

    // Switch filter seamlessly between wide allpass (clean) and warm VHS bandpass (lo-fi)
    this.tapeFilter.type = active ? 'bandpass' : 'allpass';
    if (active) {
      // Higher intensity narrows highs slightly for authentic 90s camcorder mic character
      const centerFreq = 2600 - this.vhsTapeIntensity * 950;
      const q = 0.35 + this.vhsTapeIntensity * 0.48;
      this.tapeFilter.frequency.setTargetAtTime(centerFreq, now, 0.03);
      this.tapeFilter.Q.setTargetAtTime(q, now, 0.03);
    }
  }

  private get worldOut(): GainNode | null {
    return this.tapeBus ?? this.masterGain;
  }

  private get dryOut(): GainNode | null {
    return this.dryBus ?? this.masterGain;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 1.2);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private ready(): boolean {
    if (this.muted || !this.ctx || !this.masterGain) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running';
  }

  /** Crisp KovaaK's hitmarker click/ping (ALWAYS DRY) */
  public playHitmarker(isHeadshot: boolean, isKill: boolean, combo: number): void {
    if (!this.ready() || !this.ctx || !this.dryOut) return;
    const now = this.ctx.currentTime;
    const streakPitch = 1 + Math.min(combo, 18) * 0.032;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isHeadshot ? 'triangle' : 'sine';
    const baseFreq = isHeadshot ? 1480 : 1080;
    osc.frequency.setValueAtTime(baseFreq * streakPitch, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.45 * streakPitch, now + 0.045);

    gain.gain.setValueAtTime(isHeadshot ? 0.34 : 0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isHeadshot ? 0.095 : 0.055));

    osc.connect(gain);
    gain.connect(this.dryOut);
    osc.start(now);
    osc.stop(now + 0.11);

    if (isHeadshot || isKill) {
      const ding = this.ctx.createOscillator();
      const ding2 = this.ctx.createOscillator();
      const dingGain = this.ctx.createGain();

      ding.type = 'sine';
      ding2.type = 'triangle';
      const f = (isHeadshot ? 2150 : 1650) * Math.min(1.45, streakPitch);
      ding.frequency.setValueAtTime(f, now);
      ding2.frequency.setValueAtTime(f * 1.503, now);

      dingGain.gain.setValueAtTime(isHeadshot ? 0.28 : 0.2, now);
      dingGain.gain.exponentialRampToValueAtTime(0.001, now + (isKill ? 0.22 : 0.15));

      ding.connect(dingGain);
      ding2.connect(dingGain);
      dingGain.connect(this.dryOut);
      ding.start(now);
      ding2.start(now);
      ding.stop(now + 0.24);
      ding2.stop(now + 0.24);
    }
  }

  /** Parkour Start Gate threshold chime (ALWAYS DRY & CRISP) */
  public playStartGate(): void {
    if (!this.ready() || !this.ctx || !this.dryOut) return;
    const now = this.ctx.currentTime;
    const freqs = [587.33, 880];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.dryOut) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.055;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      gain.connect(this.dryOut);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  /** Parkour Checkpoint Split Chime (ALWAYS DRY — bright ascending if ahead of PB, neutral crisp if first/behind) */
  public playCheckpointChime(aheadOfPb: boolean | null): void {
    if (!this.ready() || !this.ctx || !this.dryOut) return;
    const now = this.ctx.currentTime;
    const notes = aheadOfPb === true ? [784, 1174.66] : aheadOfPb === false ? [659.25, 587.33] : [698.46, 1046.5];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.dryOut) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.06;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(gain);
      gain.connect(this.dryOut);
      osc.start(t);
      osc.stop(t + 0.2);
    });
  }

  /** Parkour Finish Gate fanfare (ALWAYS DRY) */
  public playParkourFinish(isNewRecord: boolean): void {
    if (!this.ready() || !this.ctx || !this.dryOut) return;
    const now = this.ctx.currentTime;
    const notes = isNewRecord ? [587.33, 739.99, 880, 1174.66, 1479.98] : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      if (!this.ctx || !this.dryOut) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.075;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this.dryOut);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  /** Out-of-bounds void reset cue */
  public playOutOfBounds(): void {
    if (!this.ready() || !this.ctx || !this.dryOut) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.18);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.dryOut);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  /** Distinct weapon firing acoustics (routed through world/tape bus) */
  public playWeaponFire(weapon: WeaponId): void {
    if (!this.ready() || !this.ctx || !this.worldOut) return;
    const now = this.ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;

    if (weapon === 'revolver') {
      const body = this.ctx.createOscillator();
      const bodyGain = this.ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(240 * jitter, now);
      body.frequency.exponentialRampToValueAtTime(52, now + 0.09);
      bodyGain.gain.setValueAtTime(0.32, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      body.connect(bodyGain);
      bodyGain.connect(this.worldOut);
      body.start(now);
      body.stop(now + 0.11);

      this.playNoiseBurst(0.065, 2200 * jitter, 0.24, this.worldOut);
    } else if (weapon === 'railgun') {
      const sub = this.ctx.createOscillator();
      const subGain = this.ctx.createGain();
      sub.type = 'sawtooth';
      sub.frequency.setValueAtTime(160 * jitter, now);
      sub.frequency.exponentialRampToValueAtTime(34, now + 0.24);
      subGain.gain.setValueAtTime(0.34, now);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      sub.connect(subGain);
      subGain.connect(this.worldOut);
      sub.start(now);
      sub.stop(now + 0.28);

      const crack = this.ctx.createOscillator();
      const crackGain = this.ctx.createGain();
      crack.type = 'square';
      crack.frequency.setValueAtTime(1800 * jitter, now);
      crack.frequency.exponentialRampToValueAtTime(380, now + 0.12);
      crackGain.gain.setValueAtTime(0.16, now);
      crackGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      crack.connect(crackGain);
      crackGain.connect(this.worldOut);
      crack.start(now);
      crack.stop(now + 0.15);

      this.playNoiseBurst(0.16, 3600, 0.26, this.worldOut);
    } else {
      const chirp = this.ctx.createOscillator();
      const chirpGain = this.ctx.createGain();
      chirp.type = 'sawtooth';
      chirp.frequency.setValueAtTime(640 * jitter, now);
      chirp.frequency.exponentialRampToValueAtTime(190, now + 0.045);
      chirpGain.gain.setValueAtTime(0.14, now);
      chirpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      chirp.connect(chirpGain);
      chirpGain.connect(this.worldOut);
      chirp.start(now);
      chirp.stop(now + 0.055);
    }
  }

  /** Subtle digital synth blip when new targets spawn (ALWAYS DRY) */
  public playTargetSpawn(): void {
    if (!this.ready() || !this.ctx || !this.dryOut) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.055);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(this.dryOut);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** Dash / air-boost whoosh (world/tape bus) */
  public playDash(): void {
    if (!this.ready() || !this.ctx || !this.worldOut) return;
    const now = this.ctx.currentTime;
    this.playNoiseBurst(0.16, 1400, 0.22, this.worldOut);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.12);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain);
    gain.connect(this.worldOut);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  /** Concrete slide scrape initiation (world/tape bus) */
  public playSlide(): void {
    if (!this.ready() || !this.worldOut) return;
    this.playNoiseBurst(0.18, 950, 0.16, this.worldOut);
  }

  /** Jump or wall-jump kick (world/tape bus) */
  public playJump(isWallJump: boolean): void {
    if (!this.ready() || !this.ctx || !this.worldOut) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isWallJump ? 260 : 165, now);
    osc.frequency.exponentialRampToValueAtTime(isWallJump ? 540 : 310, now + 0.09);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.worldOut);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /** Kinetic Speed Pole slingshot or Launch Pad surge (world/tape bus) */
  public playSlingshot(): void {
    if (!this.ready() || !this.ctx || !this.worldOut) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.18);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(this.worldOut);
    osc.start(now);
    osc.stop(now + 0.24);
    this.playNoiseBurst(0.18, 2200, 0.18, this.worldOut);
  }

  /** Landing concrete thud scaled by impact speed (world/tape bus) */
  public playLand(impactSpeed: number): void {
    if (!this.ready() || !this.ctx || !this.worldOut) return;
    const now = this.ctx.currentTime;
    const weight = Math.min(1, Math.max(0.2, impactSpeed / 16));
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    gain.gain.setValueAtTime(0.2 * weight, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.worldOut);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /** Bot attack telegraph warning chirp (world/tape bus) */
  public playTelegraph(): void {
    if (!this.ready() || !this.ctx || !this.worldOut) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.18);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.worldOut);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  /** Player took damage in Duel Trial */
  public playPlayerHurt(): void {
    if (!this.ready() || !this.ctx || !this.worldOut) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.18);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.worldOut);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  /** End-of-scenario fanfare / finish tone (ALWAYS DRY) */
  public playScenarioFinish(victory: boolean): void {
    if (!this.ready() || !this.ctx || !this.dryOut) return;
    const now = this.ctx.currentTime;
    const notes = victory ? [523.25, 659.25, 783.99, 1046.5] : [330, 277.18, 220];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.dryOut) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.085;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      gain.connect(this.dryOut);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  private playNoiseBurst(duration: number, filterFreq: number, peakGain: number, dest: GainNode): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.value = 1.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  public dispose(): void {
    this.ctx?.close().catch(() => {});
  }
}
