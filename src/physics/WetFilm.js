import { BLADE_H_MM, getProfileWidthsAtHeight } from '../constants/grinds.js';

const clamp = x => Math.max(0, Math.min(1, x));

export function wetGrip(h) {
  return 1 / (1 + (Math.max(h, 0) / 2.05) ** 2.4);
}

// A segment can wet only while close to the surface. Dwell favours a seal,
// slip disrupts it. A larger opening is required to break an existing seal.
export class WetFilm {
  constructor(count) {
    this.bond = new Float64Array(count);
    this.prior = new Float64Array(count);
    this.reset();
  }

  reset() {
    this.bond.fill(0);
    this.length = this.coverage = this.motion = this.count = 0;
    this.released = 0;
  }

  begin() {
    this.prior.set(this.bond);
    this.motion = 0;
  }

  wet(i, dt, oldIndex, gap, above, h, slip, moisture, cfg) {
    const n = this.bond.length - 1;
    const j = Math.min(n - 1, Math.max(0, Math.floor(oldIndex)));
    const f = oldIndex - j;
    const old = oldIndex < 0 ? 0 : this.prior[j] * (1 - f) + this.prior[j + 1] * f;
    const reach = old > 0.12 ? 1.12 : 0.50;
    const area = 1 - 0.88 * clamp((above / BLADE_H_MM - cfg.filmMaxRatio) * 9);
    const limit = moisture * cfg.adhesionStrength * wetGrip(h) * area;
    let value = 0;
    if (gap < reach && above >= 0 && above <= BLADE_H_MM && limit > 0) {
      const target = limit * (1 - 0.6 * clamp(gap / reach)) / (1 + Math.abs(slip) / 115);
      value = old + (target - old) * (1 - Math.exp(-dt * (target > old ? 35 : 19)));
    }
    this.motion = Math.max(this.motion, Math.abs(value - old));
    this.bond[i] = value;
    return value;
  }

  measure(length) {
    const ds = length / (this.bond.length - 1);
    let count = 0, sum = 0;
    for (let i = 1; i < this.bond.length; i++) {
      if (this.bond[i] > 0.12) count++;
      sum += this.bond[i];
    }
    this.count = count;
    this.length = count * ds;
    this.coverage = sum / (this.bond.length - 1);
  }

  // Transfer only existing bridges. Free pieces cannot acquire new bonds.
  detach(length) {
    const next = new WetFilm(this.bond.length);
    for (let i = 1; i < this.bond.length; i++) {
      if (this.bond[i] > 0.12) next.bond[i] = this.bond[i];
    }
    next.measure(length);
    return next;
  }

  peel(dt, chain, tipX, tipY, grindId) {
    if (!this.count) return;
    this.begin();
    const N = this.bond.length - 1;
    let free = 0;
    for (let i = N; i >= 1; i--) {
      const old = this.prior[i];
      const h = chain.thick[i];
      if (!old) { free += h * chain.cutLen / N; continue; }
      const above = chain.y[i] - tipY;
      const edge = tipX - Math.max(0, getProfileWidthsAtHeight(Math.max(0, above), grindId).leftW);
      const gap = Math.max(0, edge - chain.x[i] - h * 0.5 - 0.04);
      const slip = Math.min(2, Math.abs(chain.vy[i]) / 40);
      const opening = Math.min(2, Math.max(0, -chain.vx[i]) / 35);
      const exposed = i === N || !this.prior[i+1];
      // Drainage is slow under a continuous seal. The exposed front bears
      // the suspended weight and opening moment of its free neighbours.
      const drain = 0.22 + 0.24 * h + 0.7 * slip + 1.6 * opening + 3 * gap;
      const peel = exposed ? 5.0 + Math.min(15, free * 0.30) : 0;
      const next = above < -0.1 || above > BLADE_H_MM || gap > 1.18
        ? 0 : old - dt * (drain + peel);
      this.bond[i] = next > 0.12 ? next : 0;
      if (!this.bond[i]) this.released++;
      free = 0;
    }
    this.measure(chain.cutLen);
  }
}
