import * as THREE from 'three';
import {
  POTATO_H_MM,
  BLADE_H_MM,
  GRIND_DEFS,
  getProfileWidthsAtHeight
} from '../constants/grinds.js';

const RIBBON_ROWS = 28;
const NODE_COUNT = RIBBON_ROWS + 1;
const SLICE_FRONT_Z = 17.8;
const SLICE_BACK_Z = -32.2;
const GRAVITY_MM_S2 = 2200;

function samplePathXAt(path, yMm) {
  if (!path || path.length === 0) return 0.5;
  const topPt = path[0];
  const botPt = path[path.length - 1];
  if (yMm >= topPt.y) return topPt.x;
  if (yMm <= botPt.y) return botPt.x;
  for (let i = 0; i < path.length - 1; i++) {
    const p0 = path[i];
    const p1 = path[i + 1];
    if (p0.y >= yMm && p1.y <= yMm) {
      const span = p0.y - p1.y;
      if (span < 1e-4) return p1.x;
      const u = (p0.y - yMm) / span;
      return p0.x + (p1.x - p0.x) * u;
    }
  }
  return botPt.x;
}

function getLocalBladeAdhesion(hAboveTipMm, grindId) {
  const t = Math.max(0, Math.min(1, hAboveTipMm / BLADE_H_MM));
  if (grindId === 'flat') return t <= 0.94 ? 1.0 : 0.25;
  if (grindId === 'hollow') return t <= 0.62 ? 0.62 : 0.14;
  if (grindId === 'convex') return 0.18;
  if (grindId === 'widebevel') return t <= 0.40 ? 0.72 : 0.05;
  if (grindId === 'sgrind') return t <= 0.20 ? 0.30 : t <= 0.82 ? 0.0 : 0.12;
  if (grindId === 'singlebevel') return t <= 0.10 ? 0.30 : t <= 0.88 ? 0.04 : 0.12;
  return 0.5;
}

function buildRibbonGeometry(rows, zFront = SLICE_FRONT_Z, zBack = SLICE_BACK_Z) {
  const geom = new THREE.BufferGeometry();
  const vertsPerSlice = 4;
  const totalVerts = (rows + 1) * vertsPerSlice;
  const pos = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const idx = [];

  for (let iy = 0; iy <= rows; iy++) {
    const v = iy / rows;
    const base = iy * vertsPerSlice;
    pos[base * 3 + 2] = zFront;
    pos[(base + 1) * 3 + 2] = zFront;
    pos[(base + 2) * 3 + 2] = zBack;
    pos[(base + 3) * 3 + 2] = zBack;

    uv[base * 2 + 0] = 0.0;
    uv[base * 2 + 1] = v;
    uv[(base + 1) * 2 + 0] = 0.15;
    uv[(base + 1) * 2 + 1] = v;
    uv[(base + 2) * 2 + 0] = 0.85;
    uv[(base + 2) * 2 + 1] = v;
    uv[(base + 3) * 2 + 0] = 1.0;
    uv[(base + 3) * 2 + 1] = v;
  }

  for (let iy = 0; iy < rows; iy++) {
    const r0 = iy * vertsPerSlice;
    const r1 = (iy + 1) * vertsPerSlice;
    idx.push(r0 + 0, r0 + 1, r1 + 1, r0 + 0, r1 + 1, r1 + 0);
    idx.push(r0 + 1, r0 + 2, r1 + 2, r0 + 1, r1 + 2, r1 + 1);
    idx.push(r0 + 2, r0 + 3, r1 + 3, r0 + 2, r1 + 3, r1 + 2);
    idx.push(r0 + 3, r0 + 0, r1 + 0, r0 + 3, r1 + 0, r1 + 3);
  }
  idx.push(0, 3, 2, 0, 2, 1);
  const top = rows * vertsPerSlice;
  idx.push(top + 0, top + 1, top + 2, top + 0, top + 2, top + 3);

  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geom.setIndex(idx);
  return geom;
}

export class XpbdSliceChain {
  constructor(count = NODE_COUNT) {
    this.count = count;
    this.x = new Float32Array(count);
    this.y = new Float32Array(count);
    this.px = new Float32Array(count);
    this.py = new Float32Array(count);
    this.vx = new Float32Array(count);
    this.vy = new Float32Array(count);
    this.thick = new Float32Array(count);
    this.hitFloor = new Uint8Array(count);
    this.cutLen = 0;
    this.initialized = false;
  }

  clone() {
    const c = new XpbdSliceChain(this.count);
    c.x.set(this.x);
    c.y.set(this.y);
    c.px.set(this.px);
    c.py.set(this.py);
    c.vx.set(this.vx);
    c.vy.set(this.vy);
    c.thick.set(this.thick);
    c.cutLen = this.cutLen;
    c.initialized = this.initialized;
    return c;
  }

  reset() {
    this.cutLen = 0;
    this.initialized = false;
    this.vx.fill(0);
    this.vy.fill(0);
    this.hitFloor.fill(0);
  }

  applyTipOverImpulse(omegaRadS, slideLeftMmS = 5) {
    const N = this.count - 1;
    const baseY = this.y[0];
    for (let i = 0; i <= N; i++) {
      const armY = Math.max(0, this.y[i] - baseY);
      this.vx[i] = Math.min(this.vx[i], -slideLeftMmS - omegaRadS * armY);
    }
  }

  syncActiveCutLength(wallX, path, tipYMm) {
    const newLen = Math.max(0.6, POTATO_H_MM - tipYMm);
    const N = this.count - 1;

    if (!this.initialized || newLen < this.cutLen - 2.0) {
      for (let i = 0; i <= N; i++) {
        const y = tipYMm + (i / N) * newLen;
        const t = Math.max(0.14, samplePathXAt(path, y));
        this.thick[i] = t;
        this.x[i] = wallX + t * 0.5;
        this.y[i] = y;
        this.px[i] = this.x[i];
        this.py[i] = this.y[i];
        this.vx[i] = 0;
        this.vy[i] = 0;
      }
      this.cutLen = newLen;
      this.initialized = true;
      return;
    }

    if (newLen > this.cutLen + 1e-4) {
      const oldX = this.x.slice();
      const oldY = this.y.slice();
      const oldVx = this.vx.slice();
      const oldVy = this.vy.slice();
      const oldLen = Math.max(0.6, this.cutLen);

      for (let i = 0; i <= N; i++) {
        const uNew = i / N;
        const yMat = tipYMm + uNew * newLen;
        const t = Math.max(0.14, samplePathXAt(path, yMat));
        this.thick[i] = t;

        const distFromTop = (1 - uNew) * newLen;
        if (distFromTop <= oldLen) {
          const uOld = 1 - distFromTop / oldLen;
          const idxF = Math.max(0, Math.min(N, uOld * N));
          const i0 = Math.floor(idxF);
          const i1 = Math.min(N, i0 + 1);
          const f = idxF - i0;
          this.x[i] = oldX[i0] + (oldX[i1] - oldX[i0]) * f;
          this.y[i] = oldY[i0] + (oldY[i1] - oldY[i0]) * f;
          this.vx[i] = oldVx[i0] + (oldVx[i1] - oldVx[i0]) * f;
          this.vy[i] = oldVy[i0] + (oldVy[i1] - oldVy[i0]) * f;
        } else {
          this.x[i] = wallX + t * 0.5;
          this.y[i] = yMat;
          this.vx[i] = 0;
          this.vy[i] = 0;
        }
        this.px[i] = this.x[i];
        this.py[i] = this.y[i];
      }
      this.cutLen = newLen;
    }
  }

  solveStep(dt, opts) {
    const {
      anchoredRoot,
      rootX,
      rootY,
      wallX,
      wallTopY = POTATO_H_MM,
      bladeTipX,
      bladeTipY,
      grindId,
      adhesionScale,
      floorBaseY
    } = opts;

    const count = this.count;
    const N = count - 1;
    const segLen = Math.max(0.14, this.cutLen / N);
    // Frame-rate-independent 120Hz substeps so low-FPS WebGL and 120Hz desktop behave identically
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const subSteps = Math.max(2, Math.min(8, Math.ceil(clampedDt / (1 / 120))));
    const subDt = clampedDt / subSteps;
    const iters = 10;

    let thickSum = 0;
    for (let i = 0; i < count; i++) thickSum += this.thick[i];
    const avgThick = thickSum / count;

    // Firm raw-potato bending rigidity scales strongly with slice thickness (EI ~ h^3)
    const hNorm = Math.max(0, Math.min(1, (avgThick - 0.22) / 1.55));
    const kShape = anchoredRoot
      ? 0.06 + 0.74 * Math.pow(hNorm, 1.40)
      : 0.10 + 0.80 * Math.pow(hNorm, 1.30);
    const kLocalBend = 0.24 + 0.28 * hNorm;

    // Rigid-mode-preserving overdamped internal dissipation kills 100% of jelly/rubber wobble
    const rigLinDamp = Math.exp(-1.5 * subDt);
    const rigAngDamp = Math.exp(-2.2 * subDt);
    const intDefDamp = Math.exp(-90.0 * subDt);
    const cutAngDamp = Math.exp(-34.0 * subDt);
    const floorSlideDamp = Math.exp(-12.0 * subDt);

    for (let s = 0; s < subSteps; s++) {
      this.hitFloor.fill(0);

      const rodDx = this.x[N] - this.x[0];
      const rodDy = this.y[N] - this.y[0];
      const rodLen = Math.hypot(rodDx, rodDy) || 1;
      const tiltLeft = -rodDx / rodLen;

      // 1. Predict positions under gravity (natural rigid tip-over, zero artificial wind/whip)
      for (let i = 0; i <= N; i++) {
        this.px[i] = this.x[i];
        this.py[i] = this.y[i];
        if (anchoredRoot && i === 0) continue;

        let effGrav = GRAVITY_MM_S2;
        if (anchoredRoot) {
          // Raw potato cellular turgor holds the cut wafer firmly upright; only paper-thin slices drape slightly
          const turgor = Math.min(0.995, 0.86 + 0.135 * hNorm);
          effGrav = GRAVITY_MM_S2 * (1 - turgor);
        } else if (adhesionScale > 0.35) {
          effGrav = GRAVITY_MM_S2 * 0.025;
        }
        this.vy[i] -= effGrav * subDt;

        // Subtle instability bias only when nearly dead-vertical so a free slice never balances on edge
        if (!anchoredRoot && adhesionScale < 0.20 && tiltLeft < 0.26) {
          const hAboveFloor = this.y[i] - (floorBaseY + this.thick[i] * 0.5 + 0.5);
          if (hAboveFloor > 1.0) {
            const armFrac = i / N;
            const bias = 1 - tiltLeft / 0.26;
            this.vx[i] -= (40 + 135 * armFrac) * bias * subDt;
          }
        }

        this.x[i] += this.vx[i] * subDt;
        this.y[i] += this.vy[i] * subDt;
      }

      // 2. Constraint Solver Loop (Exact 2D Procrustes Rigid-Rod Shape Matching + Contacts)
      for (let it = 0; it < iters; it++) {
        if (anchoredRoot) {
          this.x[0] = rootX;
          this.y[0] = rootY;
        }

        // A. Global 2D Procrustes Rigid-Rod Shape Matching (firm potato slab integrity, zero squish)
        if (anchoredRoot) {
          let A = 0;
          let B = 0;
          for (let i = 1; i <= N; i++) {
            const r = i * segLen;
            A += r * (this.x[i] - rootX);
            B += r * (this.y[i] - rootY);
          }
          const invLen = 1 / (Math.hypot(A, B) || 1);
          let ux = A * invLen;
          let uy = B * invLen;
          if (uy < 0.25) {
            uy = 0.25;
            const l2 = Math.hypot(ux, uy) || 1;
            ux /= l2;
            uy /= l2;
          }
          // Light upright turgor at kerf hinge so non-adhered firm slice rests cleanly against bevel without drifting
          if (it === 0) {
            const restore = 0.012 * (0.4 + 0.6 * hNorm);
            ux *= 1 - restore;
            const l3 = Math.hypot(ux, uy) || 1;
            ux /= l3;
            uy /= l3;
          }
          for (let i = 1; i <= N; i++) {
            const r = i * segLen;
            const gx = rootX + r * ux;
            const gy = rootY + r * uy;
            this.x[i] += (gx - this.x[i]) * kShape;
            this.y[i] += (gy - this.y[i]) * kShape;
          }
        } else {
          let cx = 0;
          let cy = 0;
          for (let i = 0; i <= N; i++) {
            cx += this.x[i];
            cy += this.y[i];
          }
          cx /= count;
          cy /= count;
          let A = 0;
          let B = 0;
          const halfL = 0.5 * this.cutLen;
          for (let i = 0; i <= N; i++) {
            const r = i * segLen - halfL;
            A += r * (this.x[i] - cx);
            B += r * (this.y[i] - cy);
          }
          const invLen = 1 / (Math.hypot(A, B) || 1);
          const ux = A * invLen;
          const uy = B * invLen;
          for (let i = 0; i <= N; i++) {
            const r = i * segLen - halfL;
            const gx = cx + r * ux;
            const gy = cy + r * uy;
            this.x[i] += (gx - this.x[i]) * kShape;
            this.y[i] += (gy - this.y[i]) * kShape;
          }
        }

        // B. Local C1 smoothness so thin translucent wafers curve gracefully without contact kinks
        for (let sp = 2; sp >= 1; sp--) {
          const w = sp === 2 ? kLocalBend * 0.55 : kLocalBend;
          for (let i = sp; i <= N - sp; i++) {
            const corrX = (0.5 * (this.x[i - sp] + this.x[i + sp]) - this.x[i]) * w;
            const corrY = (0.5 * (this.y[i - sp] + this.y[i + sp]) - this.y[i]) * w;
            if (!(anchoredRoot && i === 0)) {
              this.x[i] += corrX * 0.5;
              this.y[i] += corrY * 0.5;
            }
            if (!(anchoredRoot && i - sp === 0)) {
              this.x[i - sp] -= corrX * 0.25;
              this.y[i - sp] -= corrY * 0.25;
            }
            if (!(anchoredRoot && i + sp === 0)) {
              this.x[i + sp] -= corrX * 0.25;
              this.y[i + sp] -= corrY * 0.25;
            }
          }
        }

        // C. Inextensible arc-length preservation (exact slice length, zero rubbery stretch)
        for (let i = 0; i < N; i++) {
          const dx = this.x[i + 1] - this.x[i];
          const dy = this.y[i + 1] - this.y[i];
          const dist = Math.hypot(dx, dy) || 1e-5;
          const err = (dist - segLen) / dist;
          const pin0 = anchoredRoot && i === 0;
          const w0 = pin0 ? 0.0 : 0.5;
          const w1 = pin0 ? 1.0 : 0.5;
          this.x[i] += dx * err * w0;
          this.y[i] += dy * err * w0;
          this.x[i + 1] -= dx * err * w1;
          this.y[i + 1] -= dy * err * w1;
        }

        // D. Exact 6-Grind Blade Cross-Section Collision, Capillary Adhesion & Board Contact
        for (let i = anchoredRoot ? 1 : 0; i <= N; i++) {
          const halfT = this.thick[i] * 0.5;
          const hAbove = this.y[i] - bladeTipY;

          if (hAbove >= -0.2 && hAbove <= BLADE_H_MM + 0.5) {
            const prof = getProfileWidthsAtHeight(Math.max(0, hAbove), grindId);
            const xBladeLeft = bladeTipX - Math.max(0.0, prof.leftW);
            const margin = anchoredRoot ? 0.03 * Math.min(1, Math.max(0, hAbove) / 2.5) : 0.04;
            const maxAllowedX = xBladeLeft - halfT - margin;
            const gap = maxAllowedX - this.x[i];

            if (gap < 0) {
              this.x[i] = maxAllowedX;
            } else if (adhesionScale > 0.02 && gap < 1.25 && this.thick[i] < 2.6) {
              const localAdh = getLocalBladeAdhesion(hAbove, grindId) * adhesionScale;
              if (localAdh > 0.04) {
                const thinBoost = Math.min(1.6, 1.1 / Math.max(0.35, this.thick[i]));
                const pull = Math.min(0.45, localAdh * thinBoost * 0.20);
                this.x[i] += gap * pull;
                if (!anchoredRoot) {
                  // Capillary wet grip holds full-flat slices statically against gravity while clinging
                  this.y[i] = this.py[i] + (this.y[i] - this.py[i]) * (1 - Math.min(0.92, localAdh * 0.85));
                }
              }
            }
          }

          if (!anchoredRoot && this.y[i] < wallTopY) {
            const wallLimit = wallX - halfT - 0.05;
            if (this.x[i] > wallLimit) {
              // Non-explosive penetration clamp: stops wall overlap without kicking the slice sideways
              const dxWall = wallLimit - this.x[i];
              this.x[i] = wallLimit;
              this.px[i] += dxWall * 0.80;
            }
          }

          // Zero-bounce inelastic Hinoki cutting board contact
          const nodeFloor = floorBaseY + halfT + 0.06;
          if (this.y[i] < nodeFloor) {
            this.y[i] = nodeFloor;
            this.hitFloor[i] = 1;
          }
        }
      }

      // 3. Derive velocities + Rigid-Mode-Preserving Overdamped Internal Dissipation
      for (let i = 0; i <= N; i++) {
        if (anchoredRoot && i === 0) {
          this.vx[i] = 0;
          this.vy[i] = 0;
        } else {
          this.vx[i] = (this.x[i] - this.px[i]) / Math.max(subDt, 1e-4);
          this.vy[i] = (this.y[i] - this.py[i]) / Math.max(subDt, 1e-4);
        }
      }

      if (anchoredRoot) {
        // Quasi-static pivot tracking about kerf root: zero diving-board oscillation
        let I = 0;
        let L = 0;
        for (let i = 1; i <= N; i++) {
          const rx = this.x[i] - rootX;
          const ry = this.y[i] - rootY;
          I += rx * rx + ry * ry;
          L += rx * this.vy[i] - ry * this.vx[i];
        }
        const omega = I > 1e-4 ? (L / I) * cutAngDamp : 0;
        for (let i = 1; i <= N; i++) {
          const rx = this.x[i] - rootX;
          const ry = this.y[i] - rootY;
          const vRigX = -omega * ry;
          const vRigY = omega * rx;
          this.vx[i] = vRigX + (this.vx[i] - vRigX) * intDefDamp;
          this.vy[i] = vRigY + (this.vy[i] - vRigY) * intDefDamp;
        }
      } else {
        // Preserve crisp rigid fall & tip-over rotation while overdamping internal elastic vibration
        let cx = 0;
        let cy = 0;
        let vcmX = 0;
        let vcmY = 0;
        for (let i = 0; i <= N; i++) {
          cx += this.x[i];
          cy += this.y[i];
          vcmX += this.vx[i];
          vcmY += this.vy[i];
        }
        cx /= count;
        cy /= count;
        vcmX /= count;
        vcmY /= count;

        let I = 0;
        let L = 0;
        for (let i = 0; i <= N; i++) {
          const rx = this.x[i] - cx;
          const ry = this.y[i] - cy;
          I += rx * rx + ry * ry;
          L += rx * (this.vy[i] - vcmY) - ry * (this.vx[i] - vcmX);
        }
        const omega = I > 1e-4 ? (L / I) * rigAngDamp : 0;
        vcmX *= rigLinDamp;
        vcmY *= rigLinDamp;

        for (let i = 0; i <= N; i++) {
          const rx = this.x[i] - cx;
          const ry = this.y[i] - cy;
          const vRigX = vcmX - omega * ry;
          const vRigY = vcmY + omega * rx;
          this.vx[i] = vRigX + (this.vx[i] - vRigX) * intDefDamp;
          this.vy[i] = vRigY + (this.vy[i] - vRigY) * intDefDamp;

          if (this.hitFloor[i]) {
            if (this.vy[i] < 0) this.vy[i] = 0;
            this.vy[i] *= 0.04;
            this.vx[i] *= floorSlideDamp;
          }
          const spd = Math.hypot(this.vx[i], this.vy[i]);
          if (spd > 240) {
            const sc = 240 / spd;
            this.vx[i] *= sc;
            this.vy[i] *= sc;
          }
        }
      }
    }
  }

  writeToGeometry(geom) {
    const pos = geom.attributes.position;
    const N = this.count - 1;

    // Light endpoint-preserving smoothing preserves crisp slab straightness while removing any sub-mm contact kink
    const sx = new Float32Array(this.count);
    const sy = new Float32Array(this.count);
    sx[0] = this.x[0];
    sy[0] = this.y[0];
    sx[N] = this.x[N];
    sy[N] = this.y[N];
    for (let i = 1; i < N; i++) {
      sx[i] = 0.20 * this.x[i - 1] + 0.60 * this.x[i] + 0.20 * this.x[i + 1];
      sy[i] = 0.20 * this.y[i - 1] + 0.60 * this.y[i] + 0.20 * this.y[i + 1];
    }

    for (let i = 0; i <= N; i++) {
      const iPrev = Math.max(0, i - 1);
      const iNext = Math.min(N, i + 1);
      let tx = sx[iNext] - sx[iPrev];
      let ty = sy[iNext] - sy[iPrev];
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;

      const nx = ty;
      const ny = -tx;
      const halfT = this.thick[i] * 0.5;

      const xL = sx[i] - nx * halfT;
      const yL = Math.max(0.03, sy[i] - ny * halfT);
      const xR = sx[i] + nx * halfT;
      const yR = Math.max(0.03, sy[i] + ny * halfT);

      const base = i * 4;
      pos.setXYZ(base + 0, xL, yL, SLICE_FRONT_Z);
      pos.setXYZ(base + 1, xR, yR, SLICE_FRONT_Z);
      pos.setXYZ(base + 2, xR, yR, SLICE_BACK_Z);
      pos.setXYZ(base + 3, xL, yL, SLICE_BACK_Z);
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();
  }

  getMaxSpeed() {
    let m = 0;
    for (let i = 0; i < this.count; i++) {
      const s = Math.hypot(this.vx[i], this.vy[i]);
      if (s > m) m = s;
    }
    return m;
  }

  isRestingOnFloor(floorBaseY) {
    let maxHeight = 0;
    for (let i = 0; i < this.count; i++) {
      const h = this.y[i] - (floorBaseY + this.thick[i] * 0.5 + 0.06);
      if (h > maxHeight) maxHeight = h;
    }
    return maxHeight < 1.2;
  }
}

export class SliceRibbonManager {
  constructor(parentGroup, fleshMaps = null) {
    this.parentGroup = parentGroup;
    this.fleshMap = fleshMaps?.map || null;
    this.fleshNormalMap = fleshMaps?.normalMap || null;

    this.activeChain = new XpbdSliceChain(NODE_COUNT);
    this.activeMaterial = this._createSliceMaterial(1.0);
    this.activeGeom = buildRibbonGeometry(RIBBON_ROWS);
    this.activeMesh = new THREE.Mesh(this.activeGeom, this.activeMaterial);
    this.activeMesh.castShadow = true;
    this.activeMesh.receiveShadow = true;
    this.activeMesh.visible = false;
    this.parentGroup.add(this.activeMesh);

    this.fallingState = null;
    this.restingSlices = [];
  }

  _createSliceMaterial(thicknessMm) {
    const isUltraThin = thicknessMm <= 0.55;
    const isThin = thicknessMm <= 1.2;
    return new THREE.MeshPhysicalMaterial({
      map: this.fleshMap,
      normalMap: this.fleshNormalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      color: isUltraThin ? 0xfff8dc : 0xf9ebba,
      emissive: isUltraThin ? 0xfbe59c : isThin ? 0xf3d778 : 0x000000,
      emissiveIntensity: isUltraThin ? 0.18 : isThin ? 0.08 : 0.0,
      roughness: 0.22,
      metalness: 0.0,
      clearcoat: 0.45,
      clearcoatRoughness: 0.14,
      sheen: 0.22,
      sheenColor: new THREE.Color(0xfff4c8),
      transparent: isUltraThin || isThin,
      opacity: isUltraThin ? 0.80 : isThin ? 0.92 : 1.0
    });
  }

  resetActive() {
    this.activeMesh.visible = false;
    this.activeChain.reset();
  }

  updateActiveCut(dt, wallX, cutPath, tipXMm, tipYMm, bladeVelY, avgThicknessMm, grindId = 'flat') {
    if (!cutPath || cutPath.length < 2) {
      this.activeMesh.visible = false;
      this.activeChain.reset();
      return;
    }
    this.activeMesh.visible = true;

    const ultraThin = avgThicknessMm <= 0.55;
    const thin = avgThicknessMm <= 1.2;
    this.activeMaterial.emissive.setHex(ultraThin ? 0xfbe59c : thin ? 0xf3d778 : 0x000000);
    this.activeMaterial.emissiveIntensity = ultraThin ? 0.18 : thin ? 0.08 : 0.0;
    this.activeMaterial.transparent = ultraThin || thin;
    this.activeMaterial.opacity = ultraThin ? 0.80 : thin ? 0.92 : 1.0;

    this.activeChain.syncActiveCutLength(wallX, cutPath, tipYMm);
    const rootThick = Math.max(0.14, samplePathXAt(cutPath, tipYMm));
    const rootX = wallX + rootThick * 0.5;

    this.activeChain.solveStep(dt, {
      anchoredRoot: true,
      rootX,
      rootY: tipYMm,
      wallX,
      bladeTipX: tipXMm,
      bladeTipY: tipYMm,
      bladeVelY,
      grindId,
      adhesionScale: 1.0,
      floorBaseY: 0
    });

    this.activeChain.writeToGeometry(this.activeGeom);
  }

  spawnCompletedSlice(wallX, path, thicknessMm, grindId = 'flat') {
    this.activeMesh.visible = false;

    const chain = this.activeChain.initialized
      ? this.activeChain.clone()
      : (() => {
          const c = new XpbdSliceChain(NODE_COUNT);
          c.syncActiveCutLength(wallX, path, 0);
          return c;
        })();

    this.activeChain.reset();

    const geom = buildRibbonGeometry(RIBBON_ROWS);
    chain.writeToGeometry(geom);
    const mat = this._createSliceMaterial(thicknessMm);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.parentGroup.add(mesh);

    const cfg = (GRIND_DEFS[grindId] || GRIND_DEFS.flat).physics;
    const clingsToBlade = cfg.clingMaxMm > 0 && thicknessMm <= cfg.clingMaxMm;
    const clingDuration = clingsToBlade ? cfg.clingDuration : 0;
    const floorBaseY = Math.min(3, this.restingSlices.length) * 0.72;

    if (!clingsToBlade) {
      chain.applyTipOverImpulse(1.5, 4);
    }

    this.fallingState = {
      type: 'success',
      mesh,
      geom,
      chain,
      wallX: wallX + thicknessMm,
      wallTopY: POTATO_H_MM,
      grindId,
      thicknessMm,
      clingsToBlade,
      clingDuration,
      peelTriggered: false,
      floorBaseY,
      timer: 0
    };
  }

  spawnBrokenSlice(wallX, notchPath, grindId = 'flat') {
    this.activeMesh.visible = false;
    if (!notchPath || notchPath.length < 2) {
      this.activeChain.reset();
      return;
    }

    const failY = notchPath[notchPath.length - 1].y;
    const chain = this.activeChain.initialized
      ? this.activeChain.clone()
      : (() => {
          const c = new XpbdSliceChain(NODE_COUNT);
          c.syncActiveCutLength(wallX, notchPath, failY);
          return c;
        })();
    this.activeChain.reset();

    // Firm broken potato piece tips cleanly away and drops dead-flat with zero bounce
    chain.applyTipOverImpulse(1.4, 6);

    const avgThick = notchPath.reduce((s, p) => s + p.x, 0) / notchPath.length;
    const geom = buildRibbonGeometry(RIBBON_ROWS);
    chain.writeToGeometry(geom);
    const mat = this._createSliceMaterial(avgThick);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.parentGroup.add(mesh);

    this.fallingState = {
      type: 'snapped',
      mesh,
      geom,
      chain,
      wallX,
      wallTopY: Math.max(0, failY - 0.5),
      grindId,
      thicknessMm: avgThick,
      clingsToBlade: false,
      clingDuration: 0,
      peelTriggered: true,
      floorBaseY: Math.min(3, this.restingSlices.length) * 0.72,
      timer: 0
    };
  }

  update(dt, bladeTipXMm, bladeTipYMm) {
    if (!this.fallingState) return;
    const fs = this.fallingState;
    fs.timer += dt;

    let adhScale = 0.0;
    if (fs.type === 'success' && fs.clingsToBlade) {
      if (fs.timer < fs.clingDuration) {
        adhScale = 1.0;
      } else {
        // Capillary vacuum seal releases cleanly from top downward
        adhScale = 0.0;
        if (!fs.peelTriggered) {
          fs.peelTriggered = true;
          fs.chain.applyTipOverImpulse(1.8, 5);
        }
      }
    }

    fs.chain.solveStep(dt, {
      anchoredRoot: false,
      rootX: 0,
      rootY: 0,
      wallX: fs.wallX,
      wallTopY: fs.wallTopY,
      bladeTipX: bladeTipXMm,
      bladeTipY: bladeTipYMm,
      grindId: fs.grindId,
      adhesionScale: adhScale,
      floorBaseY: fs.floorBaseY
    });

    fs.chain.writeToGeometry(fs.geom);

    const canSettle = fs.timer > fs.clingDuration + 0.45;
    if (canSettle && fs.chain.isRestingOnFloor(fs.floorBaseY) && fs.chain.getMaxSpeed() < 3.5) {
      this._pushRestingSlice(fs.mesh);
      this.fallingState = null;
    } else if (fs.timer > fs.clingDuration + 3.2) {
      // Safety fallback: settle smoothly onto board surface before freezing
      for (let i = 0; i < fs.chain.count; i++) {
        fs.chain.y[i] = fs.floorBaseY + fs.chain.thick[i] * 0.5 + 0.06;
      }
      fs.chain.writeToGeometry(fs.geom);
      this._pushRestingSlice(fs.mesh);
      this.fallingState = null;
    }
  }

  _pushRestingSlice(mesh) {
    this.restingSlices.push(mesh);
    while (this.restingSlices.length > 4) {
      const oldest = this.restingSlices.shift();
      this.parentGroup.remove(oldest);
      oldest.geometry.dispose();
      oldest.material.dispose();
    }
  }

  clearAll() {
    this.activeMesh.visible = false;
    this.activeChain.reset();
    if (this.fallingState) {
      this.parentGroup.remove(this.fallingState.mesh);
      this.fallingState.mesh.geometry.dispose();
      this.fallingState.mesh.material.dispose();
      this.fallingState = null;
    }
    while (this.restingSlices.length > 0) {
      const m = this.restingSlices.pop();
      this.parentGroup.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
