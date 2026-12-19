import { POTATO_H_MM as H } from '../constants/grinds.js';
import { sample } from './SurfaceProfile.js';

// Fixed material coordinates, measured from the crown. Growing the visible
// strip, pausing and re-entering the slot never move a damaged cross-section.
const PITCH = 0.5;
const CELLS = Math.ceil(H / PITCH);
const INITIATION = 0.32;
const clamp = x => Math.max(0, Math.min(1, x));

export class SliceDamage {
  constructor() {
    this.damage = new Float64Array(CELLS);
    this.front = new Float64Array(CELLS);
    this.previous = new Float64Array(CELLS);
    this.reset();
  }

  reset() {
    this.damage.fill(0);
    this.front.fill(0);
    this.peak = this.crack = this.depth = this.width = 0;
    this.side = -1;
  }

  atDepth(depth) {
    const i = Math.max(0, Math.min(CELLS - 1, Math.round(depth / PITCH) - 1));
    return this.damage[i];
  }

  // Energy above the local yield limit grows a flaw. After initiation its
  // front travels across the section at finite speed. Neighbouring sections
  // see additional load as intact material around that front narrows.
  advance(dt, path, strip, bendRate, speedRate, direction) {
    if (bendRate + speedRate < 0.05 || dt <= 0) return false;
    const length = H - path.at(-1).y;
    const end = Math.min(CELLS, Math.floor((length - 0.6) / PITCH));
    if (end < 1) return false;
    const N = strip.count - 1;
    this.breakIndex = -1;
    this.previous.set(this.front);
    const meanH = Math.max(0.15, strip.weakMm || path.at(-1).x);
    for (let i = 0; i < end; i++) {
      const depth = (i + 1) * PITCH;
      const arm = length - depth;
      const h = Math.max(0.04, sample(path, H - depth));
      const k = Math.max(1, Math.min(N, Math.round(N * (1 - depth / length))));
      const flex = strip.risk[k] / Math.max(0.05, strip.strain);
      const relative = Math.min(2.6, (meanH / Math.max(0.15,h)) ** 0.8);
      const shear = Math.exp(-((arm - 2.4) ** 2) / 58);
      const local = bendRate * shear * (0.78 + 0.30 * flex)
        + speedRate * Math.exp(-arm / 12) * (0.9 + 0.25 * strip.film.bond[k]);
      const neighbour = Math.max(this.previous[i-1] || 0, this.previous[i+1] || 0);
      const drive = local * relative * (1 + 0.38 * this.previous[i] + 0.20 * neighbour);
      if (drive < 0.01) continue;

      const d = this.damage[i] = clamp(this.damage[i] + dt * drive);
      if (d > INITIATION) {
        const target = (d - INITIATION) / (1 - INITIATION);
        const speed = Math.min(9, (1.3 + 2.8 * drive) / Math.sqrt(h));
        this.front[i] = Math.min(target, this.front[i] + dt * speed);
      }
      const newPeak = d > this.peak;
      this.peak = Math.max(this.peak, d);
      if ((this.crack === 0 && newPeak) || this.front[i] > this.crack) {
        if (this.crack === 0 && this.front[i] > 0) this.side = direction >= 0 ? -1 : 1;
        this.crack = this.front[i];
        this.depth = depth;
        this.width = h;
      }
      // Finish updating neighbouring cells before selecting the break.
      // If several cross in one tick, keep the furthest advanced front.
      if (this.front[i] >= 1 && (this.breakIndex < 0 ||
          this.previous[i] > this.previous[this.breakIndex])) this.breakIndex = i;
    }
    if (this.breakIndex < 0) return false;
    this.depth = (this.breakIndex + 1) * PITCH;
    this.width = sample(path, H - this.depth);
    return true;
  }
}
