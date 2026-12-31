/**
 * Hybrid Real-Sample + Web Audio Firework Sound Engine.
 * Loads the user's real firework SFX clips (`assets/sfx/firework_1..3.mp3`)
 * and plays stereo-panned, pitch-varied launch whistles, crisp sky booms,
 * and full finale barrages—with automatic synthesized fallback while loading.
 * Also routes master output to a MediaStreamAudioDestinationNode so camera
 * recordings include crisp firework SFX.
 */

const SFX_FILES = [
  "./assets/sfx/firework_1.mp3",
  "./assets/sfx/firework_2.mp3",
  "./assets/sfx/firework_3.mp3",
];

// Curated slices from the 3 SFX clips
const LAUNCH_WHISTLE_SLICES = [
  { clip: 1, offset: 0.02, duration: 0.78, gain: 0.55 },
  { clip: 2, offset: 0.02, duration: 0.85, gain: 0.58 },
];

const BOOM_SLICES = [
  { clip: 0, offset: 0.0, duration: 1.15, gain: 0.88 },
  { clip: 0, offset: 0.82, duration: 1.25, gain: 0.86 },
  { clip: 0, offset: 2.85, duration: 2.15, gain: 0.92 },
  { clip: 1, offset: 2.25, duration: 1.75, gain: 0.84 },
  { clip: 2, offset: 0.98, duration: 1.65, gain: 0.9 },
  { clip: 2, offset: 3.1, duration: 2.2, gain: 0.92 },
];

const CRACKLE_SLICES = [
  { clip: 0, offset: 1.35, duration: 1.95, gain: 0.86 },
  { clip: 1, offset: 2.15, duration: 2.35, gain: 0.85 },
  { clip: 2, offset: 2.1, duration: 2.4, gain: 0.88 },
];

export class FireworkAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.recordDest = null;
    this.noiseBuffer = null;
    this.buffers = [null, null, null];
    this.loadingStarted = false;
    this.enabled = true;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.0;
      this.masterGain.connect(this.ctx.destination);

      if (typeof this.ctx.createMediaStreamDestination === "function") {
        this.recordDest = this.ctx.createMediaStreamDestination();
        this.masterGain.connect(this.recordDest);
      }

      this._createNoiseBuffer();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (!this.loadingStarted && this.ctx) {
      this.loadingStarted = true;
      this._loadSamples();
    }
  }

  getRecordStream() {
    this.unlock();
    return this.recordDest ? this.recordDest.stream : null;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
  }

  async _loadSamples() {
    await Promise.all(
      SFX_FILES.map(async (url, idx) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arrBuf = await res.arrayBuffer();
          this.buffers[idx] = await this.ctx.decodeAudioData(arrBuf);
        } catch (err) {
          console.warn(`[FireworkAudio] Could not load ${url}:`, err);
        }
      })
    );
  }

  _createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2.5;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  _outNode() {
    return this.masterGain || this.ctx.destination;
  }

  _playSlice(
    slice,
    {
      pan = 0,
      delay = 0,
      volume = 1.0,
      rateMin = 0.93,
      rateMax = 1.08,
      fadeIn = 0.015,
      fadeOut = 0.14,
    } = {}
  ) {
    const buffer = this.buffers[slice.clip];
    if (!buffer || !this.ctx) return false;

    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const rate = rateMin + Math.random() * (rateMax - rateMin);
    src.playbackRate.value = rate;

    const maxPlayable = Math.max(0.05, buffer.duration - slice.offset);
    const playDur = Math.min(slice.duration, maxPlayable);
    const actualDur = playDur / rate;

    const gainNode = this.ctx.createGain();
    const peakGain = Math.min(1.2, slice.gain * volume);

    gainNode.gain.setValueAtTime(0.0001, now);
    gainNode.gain.linearRampToValueAtTime(peakGain, now + Math.min(fadeIn, actualDur * 0.25));
    const holdEnd = Math.max(now + fadeIn, now + actualDur - fadeOut);
    gainNode.gain.setValueAtTime(peakGain, holdEnd);
    gainNode.gain.exponentialRampToValueAtTime(0.0008, now + actualDur);

    const panner = this._createPanner(pan);
    src.connect(gainNode);
    gainNode.connect(panner);
    panner.connect(this._outNode());

    src.start(now, slice.offset, playDur);
    return true;
  }

  playLaunch(pan = 0) {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});

    const readySlices = LAUNCH_WHISTLE_SLICES.filter((s) => this.buffers[s.clip]);
    if (readySlices.length > 0) {
      const chosen = readySlices[Math.floor(Math.random() * readySlices.length)];
      this._playSlice(chosen, {
        pan,
        volume: 0.72,
        rateMin: 0.94,
        rateMax: 1.12,
        fadeIn: 0.025,
        fadeOut: 0.16,
      });
      return;
    }

    this._playSynthLaunch(pan);
  }

  playExplosion(intensity = 1.0, pan = 0, withCrackle = false) {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});

    const pool = withCrackle ? CRACKLE_SLICES : BOOM_SLICES;
    const readySlices = pool.filter((s) => this.buffers[s.clip]);

    if (readySlices.length > 0) {
      const chosen = readySlices[Math.floor(Math.random() * readySlices.length)];
      const delay = 0.045 + Math.random() * 0.05;
      this._playSlice(chosen, {
        pan,
        delay,
        volume: 0.85 * intensity,
        rateMin: 0.91,
        rateMax: 1.08,
        fadeIn: 0.01,
        fadeOut: 0.22,
      });
      return;
    }

    this._playSynthExplosion(intensity, pan, withCrackle);
  }

  playFinale() {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});

    if (this.buffers[0]) {
      this._playSlice(
        { clip: 0, offset: 0, duration: 5.2, gain: 0.82 },
        { pan: -0.18, delay: 0.45, rateMin: 0.98, rateMax: 1.02, fadeIn: 0.02, fadeOut: 0.4 }
      );
    }
    if (this.buffers[1]) {
      this._playSlice(
        { clip: 1, offset: 0, duration: 5.2, gain: 0.65 },
        { pan: 0.22, delay: 0.05, rateMin: 0.97, rateMax: 1.03, fadeIn: 0.02, fadeOut: 0.4 }
      );
    }
  }

  _playSynthLaunch(pan) {
    if (!this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    oscGain.gain.setValueAtTime(0.16, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(oscGain);
    oscGain.connect(this._outNode());
    osc.start(now);
    osc.stop(now + 0.17);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.48);
    filter.Q.value = 3.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.05, now + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

    const panner = this._createPanner(pan);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(this._outNode());
    noise.start(now, Math.random() * 0.6, 0.58);
  }

  _playSynthExplosion(intensity, pan, withCrackle) {
    if (!this.noiseBuffer) return;
    const delay = 0.07 + Math.random() * 0.06;
    const t = this.ctx.currentTime + delay;
    const panner = this._createPanner(pan);
    panner.connect(this._outNode());

    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(95 + Math.random() * 25, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + 0.42);
    subGain.gain.setValueAtTime(0.3 * intensity, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
    sub.connect(subGain);
    subGain.connect(panner);
    sub.start(t);
    sub.stop(t + 0.5);

    const boomNoise = this.ctx.createBufferSource();
    boomNoise.buffer = this.noiseBuffer;
    const lowpass = this.ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.setValueAtTime(1600, t);
    lowpass.frequency.exponentialRampToValueAtTime(180, t + 1.35);

    const boomGain = this.ctx.createGain();
    boomGain.gain.setValueAtTime(0.001, t);
    boomGain.gain.linearRampToValueAtTime(0.36 * intensity, t + 0.015);
    boomGain.gain.exponentialRampToValueAtTime(0.001, t + 1.45);

    boomNoise.connect(lowpass);
    lowpass.connect(boomGain);
    boomGain.connect(panner);
    boomNoise.start(t, Math.random() * 0.4, 1.5);

    if (withCrackle) {
      const popCount = 12 + Math.floor(Math.random() * 8);
      for (let i = 0; i < popCount; i++) {
        const popTime = t + 0.22 + Math.random() * 0.78;
        const popSrc = this.ctx.createBufferSource();
        popSrc.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = "bandpass";
        hp.frequency.value = 2600 + Math.random() * 3400;
        hp.Q.value = 2.0;
        const popGain = this.ctx.createGain();
        popGain.gain.setValueAtTime((0.04 + Math.random() * 0.06) * intensity, popTime);
        popGain.gain.exponentialRampToValueAtTime(0.0008, popTime + 0.035);
        popSrc.connect(hp);
        hp.connect(popGain);
        popGain.connect(panner);
        popSrc.start(popTime, Math.random() * 1.2, 0.04);
      }
    }
  }

  _createPanner(pan) {
    if (typeof this.ctx.createStereoPanner === "function") {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      return p;
    }
    return this.ctx.createGain();
  }
}
