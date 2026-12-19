import { BLADE_H_MM, GRIND_DEFS, POTATO_H_MM, getProfileWidthsAtHeight } from '../constants/grinds.js';
import { WetFilm } from './WetFilm.js';
import { SliceDamage } from './SliceDamage.js';
import { sample } from './SurfaceProfile.js';

export const STRIP_NODES = 29;
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

// Dimensionless game calibration, with lengths in mm. The cubic term
// controls elastic compliance only. Resistance to tearing is independent.
export function compliance(h) {
  return 1 / (1 + (Math.max(h, 0) / 1.32) ** 3);
}

export function support(h) {
  return Math.max(0, h) / (Math.max(0, h) + 1.9);
}

export function tearCapacity(h) {
  return 0.14 + 0.78 * Math.max(0, h) ** 0.84;
}

// A planar strip rooted at the deepest cut. Each span has a damped
// rotational spring. Integrating the angles preserves material length and
// avoids stretching the sheet to make it look flexible.
export class AttachedStrip {
  constructor() {
    this.count = STRIP_NODES;
    this.damage = new SliceDamage();
    this.film = new WetFilm(this.count);
    this.moisture = 1;
    this.risk = new Float64Array(this.count);
    for (const key of ['x','y','vx','vy','thick','curvature','rate','oldCurve','oldRate','oldX','oldY']) {
      this[key] = new Float64Array(this.count);
    }
    this.reset();
  }

  reset() {
    this.length = this.bendMm = this.peakBendMm = this.reaction = 0;
    this.wetContact = this.contact = this.strain = this.motion = 0;
    this.weakMm = 0;
    this.damage.reset();
    this.film.reset();
    this.risk.fill(0);
    this.curvature.fill(0);
    this.rate.fill(0);
  }

  solve(dt, path, tipX, tipY, verticalSpeed, grindId, wallX = 0) {
    const root = path.at(-1);
    const length = POTATO_H_MM - root.y;
    if (length <= 1e-6) { this.reset(); return; }
    const N = this.count - 1, ds = length / N;
    const oldLength = this.length;
    this.film.begin();
    this.oldX.set(this.x);
    this.oldY.set(this.y);
    this.oldCurve.set(this.curvature);
    this.oldRate.set(this.rate);
    const cfg = GRIND_DEFS[grindId].physics;
    const speed = clamp(-verticalSpeed / 45);
    const coverage = clamp((POTATO_H_MM - tipY) / length);
    const drive = coverage * (0.76 + 0.45 * speed) * (0.65 + 0.55 * cfg.curlScale);
    const spanLoad = Math.min(1, (length / 28) ** 2);
    let angle = 0, stress = 0, weightedLoad = 0, weight = 0, motion = 0;
    let touching = 0, bearing = 0, weakest = root.x;
    this.x[0] = (root.base ?? wallX) + root.x * 0.5;
    this.y[0] = root.y;
    this.thick[0] = root.x;
    this.vx[0] = this.vy[0] = 0;

    for (let i = 1; i <= N; i++) {
      const h = sample(path, root.y + i * ds);
      this.thick[i] = h;
      const local = (this.thick[i - 1] + h) * 0.5;
      const damage = this.damage.atDepth(length - (i - 0.5) * ds);
      const flex = compliance(local * (1 - 0.45 * damage));
      const u = (i - 0.5) / N;
      // Transport stored curvature with the material as new rows appear
      // at the root. Do not transport a weak spot along with the pointer.
      const oldIndex = oldLength > 0 ? N - (N - i) * length / oldLength : -1;
      const j = Math.max(0, Math.min(N - 1, Math.floor(oldIndex)));
      const f = oldIndex - j;
      const k = oldIndex < 0 ? 0 : this.oldCurve[j] * (1 - f) + this.oldCurve[j + 1] * f;
      const v = oldIndex < 0 ? 0 : this.oldRate[j] * (1 - f) + this.oldRate[j + 1] * f;

      // The remaining lever arm determines the bending moment of a
      // distributed separating load. A small gravity term sustains sag.
      const lever = (1 - u) ** 2;
      const sealed = oldIndex < 0 ? 0 : this.film.prior[j] * (1-f) + this.film.prior[j+1] * f;
      const restraint = 0.95 * clamp(sealed * 1.8) * clamp((0.45 - u) / 0.22);
      const load = (drive * (1 - restraint) + 0.11 * Math.sin(angle)) * (1 + 0.36 * damage);
      const target = Math.min(0.115, 0.103 * spanLoad * lever * flex * load);
      const omega = 27 + 46 * (1 - flex);
      const damping = 0.68 + 0.26 * (1 - flex);
      const rate = (v + dt * omega ** 2 * (target - k)) /
        (1 + 2 * damping * omega * dt + (omega * dt) ** 2);
      this.rate[i] = rate;
      this.curvature[i] = k + dt * rate;
      angle = clamp(angle + this.curvature[i] * ds, 0, 1.46);
      motion = Math.max(motion, Math.abs(rate));
      // Integrate the constrained tangent. The contact correction acts on
      // the hinge angle, never by lengthening an individual segment.
      const x0 = this.x[i - 1], y0 = this.y[i - 1];
      const above = y0 + ds * Math.cos(angle) - tipY;
      const inContactZone = coverage > 0 && above >= 0 && above <= BLADE_H_MM;
      let edge = Infinity;
      if (inContactZone) {
        edge = tipX - Math.max(0, getProfileWidthsAtHeight(above, grindId).leftW) - h * 0.5;
        const required = Math.asin(clamp((x0 - edge) / ds, 0, 0.995));
        angle = Math.max(angle, required);
      }
      const x = x0 - ds * Math.sin(angle), y = y0 + ds * Math.cos(angle);
      const contact = clamp(1 - (edge - x) / 1.25);
      touching += contact;

      bearing += contact * support(h);
      // Sample the same material point on the previous grid so adding
      // length at the root cannot impart a spurious release velocity.
      const prevX = this.oldX[j] * (1 - f) + this.oldX[j + 1] * f;
      const prevY = this.oldY[j] * (1 - f) + this.oldY[j + 1] * f;
      this.vx[i] = oldIndex < 0 ? 0 : clamp((x - prevX) / dt, -90, 90);
      this.vy[i] = oldIndex < 0 ? 0 : clamp((y - prevY) / dt, -90, 90);
      this.film.wet(i, dt, oldIndex, Math.max(0, edge - x), above, h,
        this.vy[i] - verticalSpeed, this.moisture, cfg);
      this.x[i] = x;
      this.y[i] = y;
      const risk = (0.11 * lever * drive * spanLoad + 3.0 * Math.abs(this.curvature[i]) * local)
        / tearCapacity(local);
      this.risk[i] = risk;
      if (risk > stress) { stress = risk; weakest = local; }
      weightedLoad += lever * support(local);
      weight += lever;
    }
    this.length = length;
    this.motion = motion;
    this.weakMm = weakest;
    this.strain = Math.min(1.5, stress);
    this.contact = touching / N;
    this.film.measure(length);
    this.wetContact = this.film.coverage;
    this.reaction = 0.65 * weightedLoad / weight + 0.35 * bearing / N;
    // Sagitta relative to the current chord separates bending from rigid tilt.
    const dx = this.x[N] - this.x[0], dy = this.y[N] - this.y[0];
    const chord = Math.max(Math.hypot(dx, dy), 1e-6);
    let sag = 0;
    for (let i = 1; i < N; i++) {
      const cross = (this.x[i] - this.x[0]) * dy - (this.y[i] - this.y[0]) * dx;
      sag = Math.max(sag, Math.abs(cross) / chord);
    }
    this.bendMm = sag;
    this.peakBendMm = Math.max(this.peakBendMm, sag);
  }
}
