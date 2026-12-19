export class SoundSynth {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.graphReady = false;
    this.pinkBuffer = null;

    // Persistent continuous cutting channels
    this.shearFilter = null;
    this.shearGain = null;
    this.wetFilter = null;
    this.wetGain = null;
    this.humGain = null;
  }

  ensureContext() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.graphReady) {
      this._initContinuousGraph();
    }
    return this.ctx;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (!this.enabled && this.graphReady && this.ctx) {
      const t = this.ctx.currentTime;
      this.shearGain.gain.setTargetAtTime(0.0001, t, 0.02);
      this.wetGain.gain.setTargetAtTime(0.0001, t, 0.02);
      this.humGain.gain.setTargetAtTime(0.0001, t, 0.02);
    } else if (this.enabled) {
      this.ensureContext();
    }
  }

  _buildPinkBrownNoiseBuffer(ac, seconds = 2.0) {
    const len = Math.floor(ac.sampleRate * seconds);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const out = buf.getChannelData(0);

    // Paul Kellet pink noise + warm brownian drift for damp fibrous low-mid body
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    let brown = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;

      brown = (brown + 0.035 * white) / 1.035;
      out[i] = pink * 0.62 + brown * 1.35;
    }

    // Seamless crossfade at loop boundaries so looping never clicks
    const fade = Math.min(2048, Math.floor(len * 0.05));
    for (let i = 0; i < fade; i++) {
      const w = i / fade;
      out[i] = out[i] * w + out[len - fade + i] * (1 - w);
    }
    return buf;
  }

  _initContinuousGraph() {
    const ac = this.ctx;
    if (!ac || this.graphReady) return;

    this.pinkBuffer = this._buildPinkBrownNoiseBuffer(ac, 2.0);
    const src = ac.createBufferSource();
    src.buffer = this.pinkBuffer;
    src.loop = true;

    // Channel 1: Dense starchy raw-potato low-mid shear (240..620Hz, warm & resilient)
    this.shearFilter = ac.createBiquadFilter();
    this.shearFilter.type = 'bandpass';
    this.shearFilter.frequency.value = 340;
    this.shearFilter.Q.value = 0.85;

    const shearWarmthLP = ac.createBiquadFilter();
    shearWarmthLP.type = 'lowpass';
    shearWarmthLP.frequency.value = 1120;

    this.shearGain = ac.createGain();
    this.shearGain.gain.value = 0.0001;

    src.connect(this.shearFilter).connect(shearWarmthLP).connect(this.shearGain).connect(ac.destination);

    // Channel 2: Moist starch capillary drag undertone (880..1450Hz, soft wet glide)
    this.wetFilter = ac.createBiquadFilter();
    this.wetFilter.type = 'bandpass';
    this.wetFilter.frequency.value = 1050;
    this.wetFilter.Q.value = 1.5;

    const wetSoftLP = ac.createBiquadFilter();
    wetSoftLP.type = 'lowpass';
    wetSoftLP.frequency.value = 1850;

    this.wetGain = ac.createGain();
    this.wetGain.gain.value = 0.0001;

    src.connect(this.wetFilter).connect(wetSoftLP).connect(this.wetGain).connect(ac.destination);

    // Channel 3: Low-frequency dense wedge compression hum (<210Hz)
    const humLP = ac.createBiquadFilter();
    humLP.type = 'lowpass';
    humLP.frequency.value = 210;

    this.humGain = ac.createGain();
    this.humGain.gain.value = 0.0001;

    src.connect(humLP).connect(this.humGain).connect(ac.destination);

    src.start();
    this.graphReady = true;
  }

  /**
   * Smoothly modulate persistent acoustic channels from live viscoelastic cutting telemetry.
   * Zero discrete bursts, zero high-frequency crisp clicks.
   */
  updateCutting(speedMmS, suction = 0, resistance = 0, isCutting = false, thicknessMm = 1.25) {
    if (!this.enabled || !this.graphReady || !this.ctx) return;
    const t = this.ctx.currentTime;

    if (!isCutting || speedMmS < 1.2) {
      this.shearGain.gain.setTargetAtTime(0.0001, t, 0.032);
      this.wetGain.gain.setTargetAtTime(0.0001, t, 0.032);
      this.humGain.gain.setTargetAtTime(0.0001, t, 0.032);
      return;
    }

    const spdNorm = Math.min(1, speedMmS / 48);
    const spdCurve = Math.pow(spdNorm, 0.85);

    // Thicker material shifts the shear band down at the same speed.
    const weight = Math.max(0, thicknessMm) / (Math.max(0, thicknessMm) + 1.9);
    const shearFreq = (240 + spdNorm * 380) * (1.22 - 0.55 * weight);
    const shearVol = Math.min(0.24, 0.035 + spdCurve * 0.185);
    this.shearFilter.frequency.setTargetAtTime(shearFreq, t, 0.03);
    this.shearGain.gain.setTargetAtTime(shearVol, t, 0.025);

    // Soft moist starch friction rises with capillary suction
    const sucNorm = Math.min(1, suction / 1.35);
    const wetFreq = 880 + spdNorm * 520;
    const wetVol = Math.min(0.055, (0.006 + sucNorm * 0.044) * spdCurve);
    this.wetFilter.frequency.setTargetAtTime(wetFreq, t, 0.035);
    this.wetGain.gain.setTargetAtTime(wetVol, t, 0.03);

    // Dense firm sub-body weight proportional to cutting impedance
    const humVol = Math.min(0.18, (0.04 + Math.min(1, resistance) * 0.13) * spdCurve);
    this.humGain.gain.setTargetAtTime(humVol, t, 0.03);
  }

  playSkinBite() {
    const ac = this.ensureContext();
    if (!ac) return;
    const t = ac.currentTime;

    // Soft damped low-mid cortex bite (firm raw potato skin entry)
    const osc = ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(185, t);
    osc.frequency.exponentialRampToValueAtTime(88, t + 0.045);

    const g = ac.createGain();
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);

    osc.connect(g).connect(ac.destination);
    osc.start(t);
    osc.stop(t + 0.055);
  }

  playBoardTap() {
    const ac = this.ensureContext();
    if (!ac) return;
    const t = ac.currentTime;

    // Warm, muted solid Hinoki wood thock
    const osc = ac.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(56, t + 0.085);

    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.24, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);

    osc.connect(lp).connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + 0.10);
  }

  playPeel(rows, last) {
    const ac = this.ctx;
    if (!this.enabled || !this.pinkBuffer || !ac) return;
    const t = ac.currentTime;
    if (!last && t < (this.nextPeel || 0)) return;
    this.nextPeel = t + 0.055;
    const src = ac.createBufferSource();
    src.buffer = this.pinkBuffer;
    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(last ? 920 : 680, t);
    filter.frequency.exponentialRampToValueAtTime(310, t + 0.06);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(Math.min(0.095, 0.035 + rows*0.014), t + 0.007);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    src.connect(filter).connect(gain).connect(ac.destination);
    src.start(t, 0.4, 0.075);
  }

  playTear() {
    const ac = this.ensureContext();
    if (!ac || !this.pinkBuffer) return;
    const t = ac.currentTime;

    // Damp, fibrous low-mid wet tear (replaces harsh brittle cracker snap)
    const src = ac.createBufferSource();
    src.buffer = this.pinkBuffer;

    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(760, t);
    bp.frequency.exponentialRampToValueAtTime(290, t + 0.14);
    bp.Q.value = 1.15;

    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1050;

    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.01, t);
    gain.gain.linearRampToValueAtTime(0.26, t + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.155);

    src.connect(bp).connect(lp).connect(gain).connect(ac.destination);
    src.start(t, Math.random() * 1.2, 0.16);

    // Muted low release thud
    const thud = ac.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(150, t);
    thud.frequency.exponentialRampToValueAtTime(62, t + 0.075);

    const tg = ac.createGain();
    tg.gain.setValueAtTime(0.14, t);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    thud.connect(tg).connect(ac.destination);
    thud.start(t);
    thud.stop(t + 0.085);
  }

  playSnap() {
    this.playTear();
  }
}
