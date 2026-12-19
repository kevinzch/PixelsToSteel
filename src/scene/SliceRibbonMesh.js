import * as THREE from 'three';
import {
  POTATO_H_MM,
  BLADE_H_MM,
  getProfileWidthsAtHeight
} from '../constants/grinds.js';

import { sample, worldX, measure } from '../physics/SurfaceProfile.js';

import { SliceDetail } from './SliceDetail.js';
import { WetFilm } from '../physics/WetFilm.js';
import { AttachedStrip, STRIP_NODES, compliance } from '../physics/PotatoMaterial.js';

const RIBBON_ROWS = STRIP_NODES - 1;
const NODE_COUNT = RIBBON_ROWS + 1;
const SLICE_FRONT_Z = 17.8;
const SLICE_BACK_Z = -32.2;
const GRAVITY_MM_S2 = 2200;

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
    this.smoothX = new Float32Array(count);
    this.smoothY = new Float32Array(count);
    this.hitFloor = new Uint8Array(count);
    this.flex = new Float32Array(count);
    this.lambdaX = new Float32Array(count);
    this.lambdaY = new Float32Array(count);
    this.cutLen = 0;
    this.initialized = false;
  }

  reset() {
    this.cutLen = 0;
    this.initialized = false;
    this.vx.fill(0);
    this.vy.fill(0);
    this.hitFloor.fill(0);
  }

  copyStrip(strip) {
    this.initialized = true;
    this.cutLen = strip.length;
    this.x.set(strip.x);
    this.y.set(strip.y);
    this.vx.set(strip.vx);
    this.vy.set(strip.vy);
    this.thick.set(strip.thick);
  }

  // Re-sample an interval in the deformed material without straightening it.
  copyRange(strip, start, end) {
    this.initialized = true;
    this.cutLen = end - start;
    const N = this.count - 1;
    for (let i = 0; i <= N; i++) {
      const index = (N * start + i * this.cutLen) / strip.length;
      const j = Math.min(N - 1, Math.floor(index));
      const f = index - j;
      for (const key of ['x','y','vx','vy','thick']) {
        this[key][i] = strip[key][j] * (1 - f) + strip[key][j+1] * f;
      }
    }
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
        const t = sample(path, y);
        this.thick[i] = t;
        this.x[i] = sample(path, y, 'base', wallX) + t * 0.5;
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
        const t = sample(path, yMat);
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
          this.x[i] = sample(path, yMat, 'base', wallX) + t * 0.5;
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
      wallX,
      wallTopY = POTATO_H_MM,
      wallProfile,
      bladeTipX,
      bladeTipY,
      contactEnabled = true,
      grindId,
      film,
      floorBaseY
    } = opts;

    const count = this.count;
    const N = count - 1;
    const segLen = this.cutLen / N;
    // The main loop passes a fixed 1/120 s tick. Split it for constraint stability.
    const clampedDt = Math.min(0.05, Math.max(0.001, dt));
    const subSteps = Math.max(2, Math.min(8, Math.ceil(clampedDt / (1 / 120))));
    const subDt = clampedDt / subSteps;
    const iters = 10;

    // Local flexibility stays attached to the material after separation.
    for (let i = 0; i <= N; i++) this.flex[i] = compliance(this.thick[i]);

    // Rigid-mode-preserving overdamped internal dissipation kills 100% of jelly/rubber wobble
    const rigLinDamp = Math.exp(-1.5 * subDt);
    const rigAngDamp = Math.exp(-2.2 * subDt);
    const intDefDamp = Math.exp(-90.0 * subDt);
    const floorSlideDamp = Math.exp(-12.0 * subDt);

    for (let s = 0; s < subSteps; s++) {
      // Clear existing overlap before predicting velocities (e.g. a stack).
      const lift = floorBaseY + 0.06 - this.y[0];
      if (lift > 0) for (let i = 0; i <= N; i++) this.y[i] += lift;
      this.hitFloor.fill(0);
      this.lambdaX.fill(0);
      this.lambdaY.fill(0);

      const rodDx = this.x[N] - this.x[0];
      const rodDy = this.y[N] - this.y[0];
      const rodLen = Math.hypot(rodDx, rodDy) || 1;
      const tiltLeft = -rodDx / rodLen;

      // 1. Predict positions under gravity (natural rigid tip-over, zero artificial wind/whip)
      for (let i = 0; i <= N; i++) {
        this.px[i] = this.x[i];
        this.py[i] = this.y[i];
        const hold = Math.min(1, (film?.bond[i] || 0) * 2);
        const effGrav = GRAVITY_MM_S2 * (1 - 0.97 * hold);
        this.vy[i] -= effGrav * subDt;

        // Subtle instability bias only when nearly dead-vertical so a free slice never balances on edge
        if (!hold && tiltLeft < 0.26) {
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

      // A weak shape fit stabilizes detached slices, especially thick blocks.
      for (let it = 0; it < iters; it++) {
        {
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
            const fit = 0.00035 + 0.45 * (1 - this.flex[i]) ** 6;
            this.x[i] += (gx - this.x[i]) * fit;
            this.y[i] += (gy - this.y[i]) * fit;
          }
        }

        // XPBD midpoint constraints. Each axis has its own multiplier,
        // accumulated across iterations and cleared once per substep.
        for (let i = 1; i < N; i++) {
          const alpha = (0.000002 + 0.00014 * this.flex[i] ** 2) / (subDt * subDt);
          const cx = this.x[i] - 0.5 * (this.x[i - 1] + this.x[i + 1]);
          const cy = this.y[i] - 0.5 * (this.y[i - 1] + this.y[i + 1]);
          const dx = -(cx + alpha * this.lambdaX[i]) / (1.5 + alpha);
          const dy = -(cy + alpha * this.lambdaY[i]) / (1.5 + alpha);
          this.lambdaX[i] += dx;
          this.lambdaY[i] += dy;
          this.x[i] += dx;
          this.y[i] += dy;
          this.x[i - 1] -= 0.5 * dx;
          this.y[i - 1] -= 0.5 * dy;
          this.x[i + 1] -= 0.5 * dx;
          this.y[i + 1] -= 0.5 * dy;
        }

        // C. Inextensible arc-length preservation (exact slice length, zero rubbery stretch)
        for (let i = 0; i < N; i++) {
          const dx = this.x[i + 1] - this.x[i];
          const dy = this.y[i + 1] - this.y[i];
          const dist = Math.hypot(dx, dy) || 1e-5;
          const err = (dist - segLen) / dist;
          const w0 = 0.5, w1 = 0.5;
          this.x[i] += dx * err * w0;
          this.y[i] += dy * err * w0;
          this.x[i + 1] -= dx * err * w1;
          this.y[i + 1] -= dy * err * w1;
        }

        // D. Exact 6-Grind Blade Cross-Section Collision, Capillary Adhesion & Board Contact
        for (let i = 0; i <= N; i++) {
          const halfT = this.thick[i] * 0.5;
          const hAbove = this.y[i] - bladeTipY;

          if (contactEnabled && hAbove >= -0.2 && hAbove <= BLADE_H_MM + 0.5) {
            const prof = getProfileWidthsAtHeight(Math.max(0, hAbove), grindId);
            const xBladeLeft = bladeTipX - Math.max(0.0, prof.leftW);
            const margin = 0.04;
            const maxAllowedX = xBladeLeft - halfT - margin;
            const gap = maxAllowedX - this.x[i];

            if (gap < 0) {
              this.x[i] = maxAllowedX;
            }
            // Remaining bridges constrain only their own row. Normal pull
            // closes a small gap and tangential drag limits sliding.
            const seal = film?.bond[i] || 0;
            if (seal > 0 && gap < 1.18) {
              this.x[i] += Math.max(0, gap) * (0.14 + 0.40 * seal);
              this.y[i] += (this.py[i] - this.y[i]) * Math.min(0.86, 1.2 * seal);
            }
          }

          if (this.y[i] < wallTopY) {
            const edgeX = wallProfile ? worldX(wallProfile, this.y[i], wallX) : wallX;
            const wallLimit = edgeX - halfT - 0.05;
            if (this.x[i] > wallLimit) {
              // Non-explosive penetration clamp: stops wall overlap without kicking the slice sideways
              const dxWall = wallLimit - this.x[i];
              this.x[i] = wallLimit;
              this.px[i] += dxWall * 0.80;
            }
          }

          // Zero-bounce inelastic Hinoki cutting board contact
          // Only the vertical projection of the local half-width rests on the board.
          const a = Math.max(0, i - 1), b = Math.min(N, i + 1);
          const dx = this.x[b] - this.x[a], dy = this.y[b] - this.y[a];
          const nodeFloor = floorBaseY + halfT * Math.abs(dx) / (Math.hypot(dx, dy) || 1) + 0.06;
          if (this.y[i] < nodeFloor) {
            this.y[i] = nodeFloor;
            this.hitFloor[i] = 1;
          }
        }
      }

      // 3. Derive velocities + Rigid-Mode-Preserving Overdamped Internal Dissipation
      for (let i = 0; i <= N; i++) {
        this.vx[i] = (this.x[i] - this.px[i]) / subDt;
        this.vy[i] = (this.y[i] - this.py[i]) / subDt;
      }

      {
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
    const sx = this.smoothX, sy = this.smoothY;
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
    // Detached meshes keep normal culling as they bend and fall.
    geom.computeBoundingSphere();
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
    // The rooted strip grows from a point and must remain in both camera passes.
    this.activeMesh.frustumCulled = false;
    this.activeDetail = new SliceDetail(this.activeMesh, NODE_COUNT);
    this.activeMesh.castShadow = true;
    this.activeMesh.receiveShadow = true;
    this.activeMesh.visible = false;
    this.parentGroup.add(this.activeMesh);

    this.fallingSlices = [];
    this.restingSlices = [];
  }

  get fallingState() {
    return this.fallingSlices.at(-1) ?? null;
  }

  // Once a new attempt starts, earlier slices fall independently. They must
  // never follow the new pointer or be lost when another slice detaches.
  releasePreviousCut() {
    const fs = this.fallingState;
    if (!fs || fs.released) return;
    fs.released = true;
    if (fs.film?.count) {
      fs.film.reset();
      fs.chain.applyTipOverImpulse(1.2, 3);
    }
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
    this.peelResult = null;
    this.currentStrip = null;
    this.activeMesh.visible = false;
    this.activeChain.reset();
    this.preview?.reset();
  }

  updateActiveCut(dt, wallX, cutPath, tipXMm, tipYMm, bladeVelY, avgThicknessMm, grindId = 'flat', strip = null) {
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

    if (!strip) {
      // Standalone previews (including the original replay harness).
      this.preview ??= new AttachedStrip();
      strip = this.preview;
      strip.solve(dt, cutPath, tipXMm, tipYMm, bladeVelY, grindId, wallX);
    }
    this.currentStrip = strip;
    this.activeChain.copyStrip(strip);
  }

  syncGeometry() {
    if (this.activeMesh.visible) {
      this.activeChain.writeToGeometry(this.activeGeom);
      this.activeDetail.update(this.activeGeom, this.activeChain.cutLen, this.currentStrip?.film, this.currentStrip?.damage);
    }
    for (const fs of this.fallingSlices) {
      fs.chain.writeToGeometry(fs.geom);
      fs.detail?.update(fs.geom, fs.chain.cutLen, fs.film, fs.flaw);
    }
  }

  _detachChain(wallX, path, endY) {
    this.releasePreviousCut();
    // The terminal event can arrive between renders. Transfer the chain only
    // after its final segment has been synchronized with the event profile.
    this.currentStrip = null;
    const chain = this.activeChain;
    chain.syncActiveCutLength(wallX, path, endY);
    this.activeChain = new XpbdSliceChain(NODE_COUNT);
    this.activeMesh.visible = false;
    return chain;
  }

  spawnCompletedSlice(wallX, path, thicknessMm, grindId = 'flat', strip = null) {
    if (strip) this.activeChain.copyStrip(strip);
    const chain = this._detachChain(wallX, path, 0);

    const geom = buildRibbonGeometry(RIBBON_ROWS);
    chain.writeToGeometry(geom);
    const mat = this._createSliceMaterial(thicknessMm);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.parentGroup.add(mesh);

    const flaw = strip?.damage.crack ? { depth:strip.damage.depth, side:strip.damage.side, crack:strip.damage.crack } : null;
    const film = strip?.film.detach(chain.cutLen) ?? new WetFilm(NODE_COUNT);
    const floorBaseY = Math.min(3, this.restingSlices.length) * 0.72;

    this.peelResult = { initial: film.length, remaining: film.length, seconds: 0 };
    if (!film.count) {
      chain.applyTipOverImpulse(1.5, 4);
    }

    this.fallingSlices.push({
      released: false,
      type: 'success',
      mesh,
      geom,
      chain,
      wallX,
      wallProfile: path,
      wallTopY: POTATO_H_MM,
      grindId,
      thicknessMm,
      film,
      detail: new SliceDetail(mesh, NODE_COUNT),
      flaw,
      peel: this.peelResult,
      peelSeconds: 0,
      floorBaseY,
      timer: 0
    });
  }

  spawnBrokenSlice(wallX, notchPath, grindId = 'flat', strip = null) {
    this.activeMesh.visible = false;
    if (!notchPath || notchPath.length < 2) {
      this.activeChain.reset();
      return;
    }

    const failY = notchPath.at(-1).y;
    const retained = strip ? strip.length - (POTATO_H_MM - failY) : 0;
    if (retained > 1e-5) this.activeChain.copyRange(strip, retained, strip.length);
    else if (strip) this.activeChain.copyStrip(strip);
    const chain = this._detachChain(wallX, notchPath, failY);
    if (retained > 1e-5) {
      this.activeChain.copyRange(strip, 0, retained);
      this.activeMesh.visible = true;
    }

    // Firm broken potato piece tips cleanly away and drops dead-flat with zero bounce
    chain.applyTipOverImpulse(1.4, 6);

    const avgThick = measure(notchPath).mean;
    const geom = buildRibbonGeometry(RIBBON_ROWS);
    chain.writeToGeometry(geom);
    const mat = this._createSliceMaterial(avgThick);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.parentGroup.add(mesh);

    this.fallingSlices.push({
      released: false,
      type: 'snapped',
      mesh,
      geom,
      chain,
      wallX,
      wallTopY: Math.max(0, failY - 0.5),
      grindId,
      thicknessMm: avgThick,
      film: null,
      peelSeconds: 0,
      floorBaseY: Math.min(3, this.restingSlices.length) * 0.72,
      timer: 0
    });
  }

  update(dt, bladeTipXMm, bladeTipYMm) {
    for (let i = this.fallingSlices.length - 1; i >= 0; i--) {
      const fs = this.fallingSlices[i];
      if (this._advanceSlice(fs, dt, bladeTipXMm, bladeTipYMm)) {
        fs.chain.writeToGeometry(fs.geom);
        this.fallingSlices.splice(i, 1);
        if (fs.detail) {
          fs.detail.update(fs.geom, fs.chain.cutLen, null, fs.flaw);
          if (!fs.flaw) fs.detail.dispose();
          else fs.mesh.userData.detail = fs.detail;
        }
        this._pushRestingSlice(fs.mesh);
      }
    }
  }

  _advanceSlice(fs, dt, bladeTipXMm, bladeTipYMm) {
    fs.timer += dt;

    if (fs.film?.count && !fs.released) {
      fs.peelSeconds += dt;
      const count = fs.film.count;
      fs.film.peel(dt, fs.chain, bladeTipXMm, bladeTipYMm, fs.grindId);
      fs.peel.remaining = fs.film.length;
      fs.peel.seconds = fs.peelSeconds;
      if (count > fs.film.count) this.onPeel?.(count - fs.film.count, fs.film.count === 0);
      if (!fs.film.count) fs.chain.applyTipOverImpulse(1.3, 3);
    }

    fs.chain.solveStep(dt, {
      wallX: fs.wallX,
      wallTopY: fs.wallTopY,
      wallProfile: fs.wallProfile,
      bladeTipX: bladeTipXMm,
      bladeTipY: bladeTipYMm,
      contactEnabled: !fs.released,
      grindId: fs.grindId,
      film: fs.film,
      floorBaseY: fs.floorBaseY
    });

    if (fs.film?.count) return false;
    const canSettle = fs.timer > fs.peelSeconds + 0.45;
    if (canSettle && fs.chain.isRestingOnFloor(fs.floorBaseY) && fs.chain.getMaxSpeed() < 3.5) {
      return true;
    } else if (fs.timer > fs.peelSeconds + 3.2) {
      // Safety fallback: settle smoothly onto board surface before freezing
      for (let i = 0; i < fs.chain.count; i++) {
        fs.chain.y[i] = fs.floorBaseY + fs.chain.thick[i] * 0.5 + 0.06;
      }
      return true;
    }
    return false;
  }

  _pushRestingSlice(mesh) {
    this.restingSlices.push(mesh);
    while (this.restingSlices.length > 4) {
      this._disposeSlice(this.restingSlices.shift());
    }
  }

  _disposeSlice(mesh) {
    mesh.userData.detail?.dispose();
    this.parentGroup.remove(mesh);
    mesh.geometry.dispose();
    mesh.material.dispose();
  }

  clearAll() {
    this.resetActive();
    for (const fs of this.fallingSlices) {
      fs.detail?.dispose();
      this._disposeSlice(fs.mesh);
    }
    this.fallingSlices.length = 0;
    for (const mesh of this.restingSlices) this._disposeSlice(mesh);
    this.restingSlices.length = 0;
  }
}
