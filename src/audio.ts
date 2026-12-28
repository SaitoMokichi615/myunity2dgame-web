// Synthesized sound effects and BGM via Web Audio. The original game's mp3
// assets are intentionally not used; everything here is generated live.

type ToneOpts = {
  freq: number;
  endFreq?: number;
  dur: number;
  type?: OscillatorType;
  gain?: number;
  delay?: number;
};

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private lastShootAt = 0;
  muted = false;
  volume = 0.7;

  /** Must be called from a user gesture at least once. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.applyGain();
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyGain();
  }

  setVolume(volume: number) {
    this.volume = volume;
    this.applyGain();
  }

  private applyGain() {
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  private tone({ freq, endFreq, dur, type = "square", gain = 0.12, delay = 0 }: ToneOpts) {
    if (!this.ctx || !this.master || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, gain = 0.15, delay = 0) {
    if (!this.ctx || !this.master || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
  }

  shoot() {
    const now = performance.now();
    if (now - this.lastShootAt < 70) return; // avoid machine-gun clipping
    this.lastShootAt = now;
    this.tone({ freq: 880, endFreq: 440, dur: 0.07, type: "square", gain: 0.045 });
  }

  bossHit() {
    this.tone({ freq: 220, endFreq: 110, dur: 0.06, type: "triangle", gain: 0.09 });
  }

  deflect() {
    this.tone({ freq: 1400, endFreq: 900, dur: 0.05, type: "sine", gain: 0.05 });
  }

  bossShoot() {
    this.noise(0.12, 0.08);
    this.tone({ freq: 320, endFreq: 140, dur: 0.12, type: "sawtooth", gain: 0.05 });
  }

  homingLaunch() {
    this.tone({ freq: 500, endFreq: 1500, dur: 0.28, type: "sine", gain: 0.09 });
  }

  laserCharge() {
    // rising whine over the 0.9s charge
    this.tone({ freq: 300, endFreq: 1500, dur: 0.9, type: "sine", gain: 0.07 });
    this.tone({ freq: 150, endFreq: 750, dur: 0.9, type: "triangle", gain: 0.05 });
  }

  laserFire() {
    this.noise(0.5, 0.16);
    this.tone({ freq: 950, endFreq: 110, dur: 0.65, type: "sawtooth", gain: 0.12 });
    this.tone({ freq: 1500, endFreq: 280, dur: 0.5, type: "square", gain: 0.05 });
  }

  armorWarn() {
    this.tone({ freq: 980, dur: 0.09, type: "square", gain: 0.06 });
    this.tone({ freq: 980, dur: 0.09, type: "square", gain: 0.06, delay: 0.14 });
  }

  armorClank() {
    this.noise(0.16, 0.14);
    this.tone({ freq: 180, endFreq: 70, dur: 0.22, type: "triangle", gain: 0.13 });
    this.tone({ freq: 1250, endFreq: 800, dur: 0.08, type: "sine", gain: 0.05 });
  }

  playerHit() {
    this.noise(0.22, 0.22);
    this.tone({ freq: 300, endFreq: 60, dur: 0.25, type: "sawtooth", gain: 0.14 });
  }

  heal() {
    this.tone({ freq: 660, dur: 0.1, type: "sine", gain: 0.1 });
    this.tone({ freq: 990, dur: 0.14, type: "sine", gain: 0.1, delay: 0.08 });
  }

  itemUse() {
    [523, 659, 784, 1047].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.12, type: "triangle", gain: 0.11, delay: i * 0.07 }),
    );
  }

  tamaHit() {
    this.tone({ freq: 700, endFreq: 380, dur: 0.07, type: "triangle", gain: 0.1 });
    this.noise(0.05, 0.05);
  }

  tamaBreak() {
    this.noise(0.28, 0.18);
    this.tone({ freq: 520, endFreq: 90, dur: 0.3, type: "triangle", gain: 0.14 });
    this.tone({ freq: 1320, endFreq: 880, dur: 0.12, type: "sine", gain: 0.07, delay: 0.03 });
  }

  explosion() {
    this.noise(0.7, 0.3);
    this.tone({ freq: 160, endFreq: 35, dur: 0.7, type: "sawtooth", gain: 0.18 });
  }

  win() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.18, type: "triangle", gain: 0.13, delay: i * 0.13 }),
    );
  }

  lose() {
    [392, 370, 349, 311].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.3, type: "triangle", gain: 0.13, delay: i * 0.22 }),
    );
  }

  startBgm(finalBattle: boolean) {
    this.unlock();
    this.stopBgm();
    this.bgmStep = 0;
    // Driving minor-key loop: bass line + sparse arpeggio.
    const bass = finalBattle
      ? [110, 110, 130.8, 110, 98, 98, 146.8, 123.5]
      : [110, 110, 164.8, 110, 130.8, 130.8, 98, 123.5];
    const arp = [440, 523.3, 659.3, 523.3, 587.3, 440, 392, 493.9];
    const stepMs = finalBattle ? 170 : 200;
    this.bgmTimer = window.setInterval(() => {
      if (this.muted) return;
      const i = this.bgmStep % bass.length;
      const b = bass[i] ?? 110;
      this.tone({ freq: b, dur: 0.16, type: "triangle", gain: 0.1 });
      if (this.bgmStep % 2 === 0) {
        this.tone({ freq: arp[i] ?? 440, dur: 0.12, type: "square", gain: 0.028 });
      }
      this.bgmStep++;
    }, stepMs);
  }

  stopBgm() {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }
}

export const sound = new SoundEngine();
