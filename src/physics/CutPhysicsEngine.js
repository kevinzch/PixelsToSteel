import { GRIND_DEFS, POTATO_H_MM } from '../constants/grinds.js';

import { flatSurface, FRONT_LIMIT, REFILL_AT, measure, sample, sliceBetween, worldX } from './SurfaceProfile.js';

import { AttachedStrip, support, tearCapacity } from './PotatoMaterial.js';

const PREVIEW_RATIO = 0.08;

export class CutPhysicsEngine {
  constructor({ autoSquare = true } = {}) {
    this.autoSquare = autoSquare;
    this.handReleased = false;
    this.lastTrimMm = 0;
    this.grindId = 'flat';
    this.strip = new AttachedStrip();
    this.peakResistance = 0;
    this.wallX = 0;
    this.phase = 'aiming'; // aiming | cutting | paused | success | snapped

    // Physical blade tip position & velocity (mm, mm/s)
    this.tipXMm = 1.25;
    this.tipYMm = POTATO_H_MM + 4.8;
    this.prevTipXMm = this.tipXMm;
    this.prevTipYMm = this.tipYMm;
    this.velXMmS = 0;
    this.velYMmS = 0;

    // Virtual coupled hand cursor position (player drags this directly)
    this.handXMm = this.tipXMm;
    this.handYMm = this.tipYMm;
    // Keep targetTip* aliases for compatibility
    this.targetTipXMm = this.handXMm;
    this.targetTipYMm = this.handYMm;

    this.cutPath = []; // { y, base, x } with x measured from the local surface.
    this.notchPath = null;
    this.minYReachedMm = POTATO_H_MM;
    this.vDownMmS = 0;
    this.vLatMmS = 0;
    this.stress = 0;
    this.suction = 0;
    this.resistance = 0; // Normalized [0..1] tactile cutting impedance
    this.fragility = 1;
    this.progress = 0;
    this.bendDeviationMm = 0;

    this.lastOutcome = null;
  }

  get grindDef() {
    return GRIND_DEFS[this.grindId] || GRIND_DEFS.flat;
  }

  // Reading the legacy scalar returns the mean for the camera and HUD.
  // Assigning it explicitly initializes a flat face (e.g. replay fixtures).
  get wallX() { return this._meanX; }
  set wallX(x) { this._commit(flatSurface(x)); }

  surfaceAt(y) {
    return sample(this.surface, y);
  }

  get needsRefill() {
    return this.surface.some(p => p.x >= REFILL_AT);
  }

  get localXMm() {
    return this.tipXMm - this.surfaceAt(this.tipYMm);
  }

  get inGroove() {
    return this.phase === 'paused' ||
      (this.phase === 'cutting' && this.tipYMm > this.minYReachedMm);
  }

  _commit(surface) {
    this.surface = surface;
    this._meanX = measure(surface).mean;
  }

  // Flatten to the furthest cut, accounting for discarded material.
  squareFace() {
    const path = this.notchPath ?? this.cutPath;
    const edge = path.reduce((m, p) => Math.max(m, (p.base ?? this.wallX) + p.x), 0);
    this.wallX = Math.max(edge, measure(this.surface).max);
  }

  get submergedDepthMm() {
    if (this.phase !== 'cutting') return 0;
    return Math.max(0, POTATO_H_MM - this.tipYMm);
  }

  get avgCurrentThicknessMm() {
    if (this.cutPath.length === 0) return Math.max(0.1, this.localXMm);
    return measure(this.cutPath).mean;
  }

  get handLagMm() {
    return Math.hypot(this.handXMm - this.tipXMm, this.handYMm - this.tipYMm);
  }

  setGrind(grindId) {
    if (!GRIND_DEFS[grindId]) return;
    if (this.phase === 'paused' || this.phase === 'cutting') return;
    this.grindId = grindId;
    return this.resetForNextCut(false);
  }

  canAimThickness(mm) {
    return this.phase === 'aiming' && Number.isFinite(mm) && mm > 0.04 &&
      this.surfaceAt(POTATO_H_MM) + mm <= FRONT_LIMIT;
  }

  aimThickness(mm) {
    if (!this.canAimThickness(mm)) return false;
    this.tipXMm = this.prevTipXMm = this.surfaceAt(POTATO_H_MM) + mm;
    this.tipYMm = this.prevTipYMm = POTATO_H_MM + 4.8;
    this.velXMmS = this.velYMmS = this.vDownMmS = this.vLatMmS = 0;
    this.setTargetTip(this.tipXMm, this.tipYMm);
    return true;
  }

  setTargetTip(xMm, yMm) {
    this.handReleased = false;
    this.handXMm = Math.max(this.wallX - 14, Math.min(FRONT_LIMIT, xMm));
    // Allow slight follow-through below y = 0 so spring coupling cleanly finishes onto cutting board
    this.handYMm = Math.max(-14, Math.min(POTATO_H_MM + 14, yMm));
    this.targetTipXMm = this.handXMm;
    this.targetTipYMm = this.handYMm;
  }

  releaseHand() {
    this.handReleased = true;
    // When user lets go mid-cut, dense potato flesh grips the blade cleanly in place
    if (this.phase === 'cutting' || this.phase === 'aiming' || this.phase === 'paused') {
      this.handXMm = this.tipXMm;
      this.handYMm = Math.max(0, this.tipYMm);
      this.targetTipXMm = this.handXMm;
      this.targetTipYMm = this.handYMm;
    }
  }

  resetForNextCut(newPotato = false) {
    // Leave the completed profile intact during scoring and the result view.
    // Both Next and a grind change enter here before positioning the next tip.
    this.lastTrimMm = 0;
    if (!newPotato && !this.needsRefill) {
      const before = this.wallX;
      if (this.phase === 'snapped') this.squareFace();
      if (this.phase === 'success' && this.autoSquare) {
        this.wallX = measure(this.surface).max;
      }
      this.lastTrimMm = Math.max(0, this.wallX - before);
    }
    this.strip.reset();
    this.peakResistance = 0;
    const refill = newPotato || this.needsRefill;
    if (refill) this.wallX = 0;
    this.phase = 'aiming';
    this.tipXMm = this.surfaceAt(POTATO_H_MM) + 1.15;
    this.tipYMm = POTATO_H_MM + 4.8;
    this.prevTipXMm = this.tipXMm;
    this.prevTipYMm = this.tipYMm;
    this.velXMmS = 0;
    this.velYMmS = 0;
    this.handXMm = this.tipXMm;
    this.handYMm = this.tipYMm;
    this.targetTipXMm = this.handXMm;
    this.targetTipYMm = this.handYMm;

    this.cutPath = [];
    this.notchPath = null;
    this.minYReachedMm = POTATO_H_MM;
    this.vDownMmS = 0;
    this.vLatMmS = 0;
    this.stress = 0;
    this.suction = 0;
    this.resistance = 0;
    this.progress = 0;
    this.bendDeviationMm = 0;
    this.lastOutcome = null;
    return refill;
  }

  // Use the previous converged strip reaction in the motion solver. The
  // same tick's solved positions drive the mesh, telemetry and next tick.
  step(dt, callbacks = {}) {
    if (dt <= 0 || this.phase === 'success' || this.phase === 'snapped') return;
    this._advance(dt, callbacks);
    if (this.phase === 'cutting' || this.phase === 'paused') {
      this.strip.solve(dt, this.cutPath, this.tipXMm, this.tipYMm, this.velYMmS, this.grindId, this.wallX);
      if (this.strip.contact === 0) this.suction = 0;
      if (!this.inGroove) this.peakResistance = Math.max(this.peakResistance, this.resistance);
    }
  }

  _advance(dt, callbacks) {

    const cfg = this.grindDef.physics;
    this.prevTipXMm = this.tipXMm;
    this.prevTipYMm = this.tipYMm;

    // A paused attempt owns one slot. A downward drag re-enters it
    // without a second skin event, attempt or new sample of the old cut.
    if (this.phase === 'paused') {
      const oldY = this.tipYMm;
      this.tipYMm += (this.handYMm - oldY) * (1 - Math.exp(-dt / 0.016));
      this.velYMmS = (this.tipYMm - oldY) / dt;
      if (this.tipYMm <= POTATO_H_MM && this.handYMm < POTATO_H_MM) {
        this.phase = 'cutting';
        this.tipYMm = POTATO_H_MM;
        this.velYMmS = 0;
      }
      return;
    }

    if (this.phase === 'aiming') {
      const airTime = 0.016;
      const alpha = 1 - Math.exp(-dt / airTime);
      const goalY = Math.max(0, this.handYMm);
      const nextY = this.tipYMm + (goalY - this.tipYMm) * alpha;
      const dx = this.handXMm - this.tipXMm;
      const crossesTop = this.tipYMm >= POTATO_H_MM && nextY < POTATO_H_MM;
      // Both coordinates use the same exponential blend. Evaluate x at the
      // actual top crossing, not at the end of a possibly very long drag.
      const hitAlpha = crossesTop ? (this.tipYMm - POTATO_H_MM) / (this.tipYMm - goalY) : 0;
      const hitX = this.tipXMm + dx * hitAlpha;

      if (!crossesTop || hitX <= this.surfaceAt(POTATO_H_MM) + 0.04) {
        // Below the top, entry from outside is blocked along the entire side.
        const nextX = this.tipXMm + dx * alpha;
        this.tipXMm = nextY < POTATO_H_MM ? Math.min(nextX, this.surfaceAt(nextY)) : nextX;
        this.tipYMm = nextY;
        this.velXMmS = (this.tipXMm - this.prevTipXMm) / dt;
        this.velYMmS = (this.tipYMm - this.prevTipYMm) / dt;
        this.vDownMmS = Math.max(0, -this.velYMmS);
        this.vLatMmS = Math.abs(this.velXMmS);
        this.resistance = 0;
        this.suction = 0;
        return;
      }

      // Air smoothing is a cursor mapping, not incoming physical momentum.
      // Start material integration at contact with only the unused time.
      dt = Math.max(0, dt + airTime * Math.log1p(-hitAlpha));
      this.phase = 'cutting';
      this.tipXMm = hitX;
      this.prevTipYMm = this.tipYMm = POTATO_H_MM;
      this.velXMmS = this.velYMmS = this.vDownMmS = this.vLatMmS = 0;
      const base = this.surfaceAt(POTATO_H_MM);
      this.cutPath = [{ y: POTATO_H_MM, base, x: hitX - base }];
      this.minYReachedMm = POTATO_H_MM;
      this.stress = 0;
      callbacks.onSkinBite?.();
    }

    // ---------------------------------------------------------
    // PHASE 2: VIRTUAL COUPLING IMPEDANCE INSIDE RAW POTATO
    // ---------------------------------------------------------
    const depthMm = Math.max(0, POTATO_H_MM - this.tipYMm);
    const curProgress = Math.max(0, Math.min(1, depthMm / POTATO_H_MM));

    // Per-grind capillary starch suction curve (Wide-Bevel drops steeply past Shinogi ridge)
    const baseSuctionCurve = 0.24 + 1.32 * Math.pow(curProgress, 1.30);
    let activeSuctionScale = cfg.suctionScale;
    if (this.grindId === 'widebevel' && curProgress >= cfg.postShinogiDepthRatio) {
      activeSuctionScale = cfg.postShinogiSuctionScale;
    }
    const thickness = Math.max(0.04, this.localXMm);
    const body = support(thickness);
    const contact = this.strip.wetContact;
    this.suction = baseSuctionCurve * activeSuctionScale * contact;
    const reaction = this.strip.length > 0 ? this.strip.reaction : body;
    const backing = 0.62 * body + 0.38 * reaction;

    // 1. Vertical Viscoelastic Cutting Resistance
    // Initial skin cortex bite (0..3mm), smooth breakthrough near board (final 2mm)
    const skinBiteBoost = depthMm < 3.0 ? 82 * (1 - depthMm / 3.0) : 0;
    const endBreakthrough = Math.min(1, Math.max(0.15, this.tipYMm / 2.2));
    const fCleave = (42 + skinBiteBoost) * endBreakthrough;

    // Grind-specific wedge resistance (Hollow shoulder ramps sharply above 62%!)
    let wedgeMult = cfg.wedgeDrag * (0.45 + 0.55 * curProgress);
    if (this.grindId === 'hollow' && curProgress > cfg.shoulderDepthRatio) {
      const shT = Math.min(1, (curProgress - cfg.shoulderDepthRatio) / 0.25);
      wedgeMult += (cfg.shoulderWedgeBoost || 1.6) * shT;
    } else if (this.grindId === 'widebevel' && curProgress >= cfg.postShinogiDepthRatio) {
      wedgeMult *= 0.65; // Noticeable tactile release past Shinogi crease!
    }
    const fWedge = 105 * wedgeMult * endBreakthrough;
    // Support of the uncut root and work spent bending the connected strip
    // both oppose actual motion. The existing slit has no new failure cost.
    const fYieldY = this.inGroove ? 0 : (fCleave + fWedge) * (0.50 + 1.48 * backing)
      + 100 * backing * curProgress * endBreakthrough;

    // Virtual hand spring force (N-equivalent)
    const K_HAND_Y = 390;
    const fDriveY = K_HAND_Y * (this.handYMm - this.tipYMm);

    // Viscoelastic starch damping (Full Flat feels distinctly heavier/stickier deep down)
    const cViscY = 11 + 15 * this.suction + (this.inGroove ? 3 : 55 * backing);

    let fNetY = 0;
    let cEffY = cViscY;
    if (fDriveY < -fYieldY) {
      // Overcoming firm potato yield force downward
      fNetY = fDriveY + fYieldY;
    } else if (fDriveY > fYieldY * 0.72) {
      // Pulling back upward against starch capillary drag
      fNetY = fDriveY - fYieldY * 0.72;
      cEffY = cViscY * (1.0 + 0.75 * this.suction);
    } else {
      // Below yield threshold: dense potato flesh grips blade smoothly to rest
      fNetY = 0;
      cEffY = cViscY * 2.4;
    }

    // Unconditionally stable semi-implicit damped integration
    this.velYMmS = (this.velYMmS + fNetY * dt) / (1 + cEffY * dt);
    if (Math.abs(fNetY) < 1 && Math.abs(this.velYMmS) < 0.4) this.velYMmS = 0;
    this.tipYMm = Math.max(0, Math.min(POTATO_H_MM + 12, this.tipYMm + this.velYMmS * dt));

    if (this.tipYMm >= POTATO_H_MM && this.handYMm >= POTATO_H_MM) {
      const keep = this.progress >= PREVIEW_RATIO;
      this.phase = keep ? 'paused' : 'aiming';
      this.tipXMm = worldX(this.cutPath, POTATO_H_MM);
      this.velXMmS = this.velYMmS = this.vDownMmS = this.vLatMmS = 0;
      this.stress = this.resistance = this.bendDeviationMm = this.suction = 0;
      this.fragility = 1;
      if (!keep) {
        this.strip.reset();
        this.peakResistance = 0;
        this.cutPath = [];
        this.minYReachedMm = POTATO_H_MM;
        this.progress = 0;
      }
      callbacks.onWithdraw?.(keep);
      return;
    }

    // While travelling through a pre-existing cut, constrain the tip to
    // that path and never relocate the connected root or accrue new damage.
    if (this.tipYMm > this.minYReachedMm || this.prevTipYMm > this.minYReachedMm) {
      if (this.tipYMm <= this.minYReachedMm) {
        this.tipYMm = this.minYReachedMm;
        this.velYMmS = 0;
      }
      this.tipXMm = worldX(this.cutPath, this.tipYMm);
      this.velXMmS = this.vDownMmS = this.vLatMmS = this.bendDeviationMm = 0;
      this.stress = Math.max(0, this.stress - 0.44 * dt);
      this.resistance = Math.min(1, cViscY * Math.abs(this.velYMmS) / 3500);
      return;
    }

    // 2. Lateral Kerf Viscoelastic Cushioning + Single-Bevel/Convex Asymmetric Steering
    const K_HAND_X = 215;
    const cLat = 26 + 40 * Math.min(1, curProgress * 1.35);
    const instDownSpd = Math.max(0, -this.velYMmS);
    const fHandX = K_HAND_X * (this.handXMm - this.tipXMm);
    const fSteerX = -(cfg.steerLeftPerMmY + cfg.wedgePushLeftPerMmY) * instDownSpd * cLat * 1.15;

    this.velXMmS = (this.velXMmS + (fHandX + fSteerX) * dt) / (1 + cLat * dt);
    this.tipXMm = Math.min(FRONT_LIMIT, this.tipXMm + this.velXMmS * dt);

    // Smooth derivative telemetry (35ms filter)
    const vAlpha = 1 - Math.exp(-dt / 0.035);
    this.vDownMmS += (instDownSpd - this.vDownMmS) * vAlpha;
    this.vLatMmS += (Math.abs(this.velXMmS) - this.vLatMmS) * vAlpha;

    // Normalized tactile cutting resistance [0..1] for HUD & low-mid compression acoustics
    const rawRes =
      (fYieldY + cViscY * Math.min(60, this.vDownMmS) * 0.35 + Math.abs(this.handYMm - this.tipYMm) * 45) /
      1250;
    // Smoothly compress only high readings. Fast strokes should retain
    // differences in impedance even when the cursor runs far ahead.
    const excess = Math.max(0, rawRes - 0.6);
    this.resistance = Math.min(0.6, rawRes) + 0.4 * excess / (0.4 + excess);

    const localX = this.localXMm;
    this.minYReachedMm = Math.min(this.minYReachedMm, this.tipYMm);
    this.progress = (POTATO_H_MM - this.minYReachedMm) / POTATO_H_MM;

    // Failure Mode 1: Drifted/steered LEFT past x <= 0.035 -> exited left face into air
    if (localX <= 0.035) {
      if (this.grindId === 'singlebevel') {
        this._triggerFail(
          '片刃跑偏削穿！',
          `单面刃受右侧切付斜面侧向分力自然向左吃刀（完成度 ${Math.round(this.progress * 100)}%），下切时需微微向右带刀修正。`,
          callbacks
        );
      } else {
        this._triggerFail(
          '中途削穿左壁！',
          `刀锋向左偏移穿出了土豆左侧面（完成度 ${Math.round(this.progress * 100)}%），薄片提前断开。`,
          callbacks
        );
      }
      return;
    }

    // Only new material contributes samples. No duplicates from a stationary
    // pointer or from travelling back through an existing groove.
    const lastPt = this.cutPath.at(-1);
    if (this.tipYMm < lastPt.y - 1e-6) {
      this.cutPath.push({ y: this.tipYMm, base: this.surfaceAt(this.tipYMm), x: localX });
    }

    const curX = Math.max(0.12, localX);

    // Compare physical positions at uniform heights, independent of the
    // pointer sampling rate and of undulations in the previous surface.
    let refSum = 0;
    let refCount = 0;
    for (let y = this.tipYMm + 2.5; y <= Math.min(POTATO_H_MM, this.tipYMm + 14); y += 0.5) {
      refSum += worldX(this.cutPath, y);
      refCount++;
    }
    const refX = refCount ? refSum / refCount : worldX(this.cutPath, POTATO_H_MM);
    this.bendDeviationMm = Math.abs(this.tipXMm - refX);

    // Resilient raw-potato toughness factor (much less brittle than before)
    const weak = this.strip.weakMm || curX;
    const capacity = tearCapacity(0.55 * curX + 0.45 * weak);
    this.fragility = 1 / capacity;

    // Failure Mode 2: Sustained lateral prying / kerf bending beyond viscoelastic yield
    let tolScale = cfg.bendToleranceScale;
    if (this.grindId === 'sgrind' && this.progress > cfg.bottomBendStartRatio) {
      tolScale = cfg.bottomBendToleranceScale;
    }
    // Bending and lateral pull spend the same local strain budget. A
    // compliant slice can curve safely but carries less transverse load.
    const allowableBend = (0.29 + 0.42 * capacity) * tolScale;
    const lateralPullMm = Math.abs(this.handXMm - this.tipXMm);
    const allowablePull = (2.1 + 1.55 * capacity) * tolScale;
    const bending = this.bendDeviationMm / allowableBend;
    const pulling = lateralPullMm / allowablePull;
    const utilization = this.strip.strain + Math.hypot(bending, pulling * 0.85);
    const bendRate = this.progress > 0.10
      ? Math.max(0, utilization - 1) * 2.15 / Math.sqrt(capacity) : 0;

    // Fast drags contribute continuously, without thickness cutoffs.
    let speedLimit = cfg.maxSpeedMmS;
    if (this.grindId === 'hollow' && this.progress > cfg.shoulderDepthRatio) {
      const blend = Math.min(1, (this.progress - cfg.shoulderDepthRatio) / 0.26);
      speedLimit += blend * (cfg.shoulderMinSpeedMmS - speedLimit);
    }
    const overspeed = Math.max(0, this.vDownMmS - speedLimit);
    const drag = 0.24 + 0.64 * this.suction + 0.5 * this.strip.strain;
    const speedRate = overspeed * drag * this.fragility * 0.012;
    const loaded = !this.handReleased && (lateralPullMm > 0.04 || Math.abs(this.handYMm - this.tipYMm) > 0.1
      || this.vDownMmS > 1);
    const rate = loaded ? bendRate + speedRate : 0;
    // Recoverable stress drives the short-lived load response only.
    this.stress = rate < 0.05 ? Math.max(0, this.stress - 0.44 * dt)
      : Math.min(1, this.stress + rate * dt);
    const damage = this.strip.damage;
    if (loaded && damage.advance(dt, this.cutPath, this.strip, bendRate, speedRate, this.tipXMm - refX)) {
      const tag = bendRate >= speedRate ? '局部弯折撕裂' : '快速拖动导致撕裂';
      this._triggerFail(tag, '裂纹在距顶部 ' + damage.depth.toFixed(1) +
        ' mm 处贯穿，局部厚度 ' + damage.width.toFixed(2) + ' mm。', callbacks, damage.depth);
      return;
    }

    if (this.tipYMm <= 0.18) {
      this._triggerSuccess(callbacks);
    }
  }

  _triggerSuccess(callbacks) {
    this.peakResistance = Math.max(this.peakResistance, this.resistance);
    this.phase = 'success';
    this.tipYMm = 0;
    this.handYMm = 0;
    this.targetTipYMm = 0;
    this.velXMmS = 0;
    this.velYMmS = 0;
    this.progress = 1;
    this.vDownMmS = 0;
    this.vLatMmS = 0;
    this.suction = this.resistance = 0;

    const prevWallX = this.wallX;
    const previous = this.surface;
    const next = this.cutPath.map(({ y, x, base }) => ({ y, x: (base ?? this.surfaceAt(y)) + x }));
    if (next.at(-1).y > 0) next.push({ y: 0, x: next.at(-1).x });
    const completedPath = sliceBetween(previous, next);
    // A narrow ridge can lie completely between two captured samples.
    const crossing = completedPath.findIndex(p => p.x <= 0);
    if (crossing >= 0) {
      this.cutPath = completedPath.slice(0, crossing + 1);
      const last = this.cutPath.at(-1);
      last.x = 0;
      this.tipYMm = last.y;
      this.tipXMm = last.base;
      this.progress = (POTATO_H_MM - last.y) / POTATO_H_MM;
      this._triggerFail('切片中途断开', '切面与上一片留下的凹凸相交。', callbacks);
      return;
    }
    this.cutPath = completedPath;
    this.minYReachedMm = 0;
    const stats = measure(completedPath);
    const achievedMm = stats.mean;
    this._commit(next);
    this.strip.solve(1 / 120, completedPath, this.tipXMm, 0, 0, this.grindId, prevWallX);

    this.lastOutcome = {
      type: 'success',
      grindId: this.grindId,
      prevWallX,
      achievedMm,
      peakBendMm: this.strip.peakBendMm,
      peakResistance: this.peakResistance,
      uniformityMm: stats.std,
      minMm: stats.min,
      maxMm: stats.max,
      bondedMm: this.strip.film.length,
      damage: this.strip.damage.peak,
      crackMm: this.strip.damage.width * this.strip.damage.crack,
      path: completedPath
    };

    if (callbacks.onSuccess) callbacks.onSuccess(this.lastOutcome);
  }

  _triggerFail(tag, reason, callbacks, fractureDepth = null) {
    this.phase = 'snapped';
    this.velXMmS = 0;
    this.velYMmS = 0;
    this.vDownMmS = 0;
    this.vLatMmS = 0;
    this.suction = this.resistance = 0;
    this.notchPath = this.cutPath.slice();
    if (this.tipYMm < this.notchPath.at(-1).y) {
      this.notchPath.push({ y: this.tipYMm, base: this.surfaceAt(this.tipYMm), x: Math.max(0, this.localXMm) });
    }
    if (this.notchPath.length > 1) {
      this.strip.solve(1 / 120, this.notchPath, this.tipXMm, this.tipYMm, 0, this.grindId, this.wallX);
    }
    // Keep the entire cut as the notch for trimming. Only the material
    // between the crown and the failed section falls away.
    let fragment = this.notchPath;
    if (fractureDepth !== null) {
      const y = POTATO_H_MM - fractureDepth;
      fragment = this.notchPath.filter(p => p.y > y);
      fragment.push({ y, base: this.surfaceAt(y), x: sample(this.notchPath,y) });
    }
    const avgX = measure(fragment).mean;

    this.lastOutcome = {
      type: 'snapped',
      grindId: this.grindId,
      tag,
      reason,
      progress: this.progress,
      avgEntryMm: avgX,
      fractureDepth, fragment,
      notchPath: this.notchPath
    };

    if (callbacks.onFail) callbacks.onFail(this.lastOutcome);
  }
}
