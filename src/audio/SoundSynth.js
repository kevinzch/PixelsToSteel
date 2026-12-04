export class SoundSynth {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.lastHissAt = 0;
  }

  ensureContext() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (this.enabled) this.ensureContext();
  }

  playSliceHiss(speedMmS) {
    const ac = this.ensureContext();
    if (!ac || speedMmS < 6) return;
    const t = ac.currentTime;
    if (t - this.lastHissAt < 0.055) return;
    this.lastHissAt = t;

    const len = Math.floor(ac.sampleRate * 0.055);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.42;
    }

    const src = ac.createBufferSource();
    src.buffer = buf;

    const hp = ac.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2200 + Math.min(2400, speedMmS * 38), t);
    hp.Q.value = 0.9;

    const gain = ac.createGain();
    const vol = Math.min(0.085, 0.015 + speedMmS * 0.0012);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.055);

    src.connect(hp).connect(gain).connect(ac.destination);
    src.start(t);
  }

  playBoardTap() {
    const ac = this.ensureContext();
    if (!ac) return;
    const t = ac.currentTime;

    const osc = ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175, t);
    osc.frequency.exponentialRampToValueAtTime(64, t + 0.085);

    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(520, t);

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);

    osc.connect(lp).connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + 0.10);
  }

  playSnap() {
    const ac = this.ensureContext();
    if (!ac) return;
    const t = ac.currentTime;

    const len = Math.floor(ac.sampleRate * 0.09);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
    }

    const src = ac.createBufferSource();
    src.buffer = buf;

    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1700, t);
    bp.Q.value = 1.4;

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.30, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);

    src.connect(bp).connect(gain).connect(ac.destination);
    src.start(t);
  }
}
