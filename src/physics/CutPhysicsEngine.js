import { GRIND_DEFS, POTATO_H_MM, POTATO_W_MM } from '../constants/grinds.js';

function computePathStats(path) {
  if (!path || path.length === 0) return { mean: 1, min: 1, max: 1, std: 0 };
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < path.length; i++) {
    const x = path[i].x;
    sum += x;
    if (x < min) min = x;
    if (x > max) max = x;
  }
  const mean = sum / path.length;
  let varSum = 0;
  for (let i = 0; i < path.length; i++) {
    const d = path[i].x - mean;
    varSum += d * d;
  }
  return {
    mean,
    min,
    max,
    std: Math.sqrt(varSum / path.length)
  };
}

export class CutPhysicsEngine {
  constructor() {
    this.grindId = 'flat';
    this.wallX = 0;
    this.phase = 'aiming'; // 'aiming' | 'cutting' | 'success' | 'snapped'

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

    this.cutPath = []; // { y, x } in local mm relative to wallX
    this.notchPath = null;
    this.minYReachedMm = POTATO_H_MM;
    this.skinBiteTriggered = false;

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

  get localXMm() {
    return this.tipXMm - this.wallX;
  }

  get submergedDepthMm() {
    if (this.phase !== 'cutting') return 0;
    return Math.max(0, POTATO_H_MM - this.tipYMm);
  }

  get avgCurrentThicknessMm() {
    if (this.cutPath.length === 0) return Math.max(0.1, this.localXMm);
    return computePathStats(this.cutPath).mean;
  }

  get handLagMm() {
    return Math.hypot(this.handXMm - this.tipXMm, this.handYMm - this.tipYMm);
  }

  setGrind(grindId) {
    if (!GRIND_DEFS[grindId]) return;
    this.grindId = grindId;
    this.resetForNextCut(false);
  }

  setTargetTip(xMm, yMm) {
    const maxRight = POTATO_W_MM - 34; // Stay safely within sliceable plateau [wallX..22..24]
    this.handXMm = Math.max(this.wallX - 14, Math.min(Math.max(this.wallX + 12, maxRight), xMm));
    // Allow slight follow-through below y = 0 so spring coupling cleanly finishes onto cutting board
    this.handYMm = Math.max(-14, Math.min(POTATO_H_MM + 14, yMm));
    this.targetTipXMm = this.handXMm;
    this.targetTipYMm = this.handYMm;
  }

  releaseHand() {
    // When user lets go mid-cut, dense potato flesh grips the blade cleanly in place
    if (this.phase === 'cutting' || this.phase === 'aiming') {
      this.handXMm = this.tipXMm;
      this.handYMm = Math.max(0, this.tipYMm);
      this.targetTipXMm = this.handXMm;
      this.targetTipYMm = this.handYMm;
    }
  }

  resetForNextCut(newPotato = false) {
    if (newPotato || this.wallX >= 22) {
      this.wallX = 0;
    }
    this.phase = 'aiming';
    this.tipXMm = this.wallX + 1.15;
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
    this.skinBiteTriggered = false;

    this.vDownMmS = 0;
    this.vLatMmS = 0;
    this.stress = 0;
    this.suction = 0;
    this.resistance = 0;
    this.progress = 0;
    this.bendDeviationMm = 0;
    this.lastOutcome = null;
  }

  step(dt, callbacks = {}) {
    if (this.phase === 'success' || this.phase === 'snapped') return;

    const cfg = this.grindDef.physics;
    this.prevTipXMm = this.tipXMm;
    this.prevTipYMm = this.tipYMm;

    // ---------------------------------------------------------
    // PHASE 1: AIMING IN FREE AIR (Crisp 1:1 responsive feel)
    // ---------------------------------------------------------
    if (this.phase === 'aiming') {
      const airAlpha = 1 - Math.exp(-dt / 0.016);
      const clampedHandY = Math.max(0, this.handYMm);
      const nextX = this.tipXMm + (this.handXMm - this.tipXMm) * airAlpha;
      const nextY = this.tipYMm + (clampedHandY - this.tipYMm) * airAlpha;

      this.velXMmS = (nextX - this.tipXMm) / Math.max(dt, 1e-4);
      this.velYMmS = (nextY - this.tipYMm) / Math.max(dt, 1e-4);
      this.tipXMm = nextX;
      this.tipYMm = nextY;

      const localX = this.tipXMm - this.wallX;
      const prevLocalX = this.prevTipXMm - this.wallX;

      this.vDownMmS = Math.max(0, -this.velYMmS);
      this.vLatMmS = Math.abs(this.velXMmS);
      this.resistance = 0;
      this.suction = 0;

      // Solid side-wall collision when blade is in empty left air below potato top
      if (this.tipYMm < POTATO_H_MM - 1.2 && prevLocalX <= 0.04 && localX > 0.02) {
        this.tipXMm = this.wallX;
        this.handXMm = Math.min(this.handXMm, this.wallX);
        this.velXMmS = 0;
      } else if (this.tipYMm < POTATO_H_MM && this.prevTipYMm >= POTATO_H_MM && localX > 0.04) {
        this.phase = 'cutting';
        this.cutPath = [
          { y: POTATO_H_MM, x: localX },
          { y: this.tipYMm, x: localX }
        ];
        this.minYReachedMm = this.tipYMm;
        this.stress = 0;
        if (!this.skinBiteTriggered) {
          this.skinBiteTriggered = true;
          if (callbacks.onSkinBite) callbacks.onSkinBite();
        }
      }
      return;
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
    this.suction = baseSuctionCurve * activeSuctionScale;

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
    const fYieldY = fCleave + fWedge;

    // Virtual hand spring force (N-equivalent)
    const K_HAND_Y = 390;
    const fDriveY = K_HAND_Y * (this.handYMm - this.tipYMm);

    // Viscoelastic starch damping (Full Flat feels distinctly heavier/stickier deep down)
    const cViscY = 14 + 34 * this.suction;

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

    // 2. Lateral Kerf Viscoelastic Cushioning + Single-Bevel/Convex Asymmetric Steering
    const K_HAND_X = 215;
    const cLat = 26 + 40 * Math.min(1, curProgress * 1.35);
    const instDownSpd = Math.max(0, -this.velYMmS);
    const fHandX = K_HAND_X * (this.handXMm - this.tipXMm);
    const fSteerX = -(cfg.steerLeftPerMmY + cfg.wedgePushLeftPerMmY) * instDownSpd * cLat * 1.15;

    this.velXMmS = (this.velXMmS + (fHandX + fSteerX) * dt) / (1 + cLat * dt);
    this.tipXMm += this.velXMmS * dt;

    // Smooth derivative telemetry (35ms filter)
    const vAlpha = 1 - Math.exp(-dt / 0.035);
    this.vDownMmS += (instDownSpd - this.vDownMmS) * vAlpha;
    this.vLatMmS += (Math.abs(this.velXMmS) - this.vLatMmS) * vAlpha;

    // Normalized tactile cutting resistance [0..1] for HUD & low-mid compression acoustics
    const rawRes =
      (fYieldY + cViscY * Math.min(60, this.vDownMmS) * 0.35 + Math.abs(this.handYMm - this.tipYMm) * 45) /
      1250;
    this.resistance = Math.max(0, Math.min(1, rawRes));

    // Pull completely back out above top surface during initial skin entry
    if (this.tipYMm >= POTATO_H_MM && this.progress < 0.08) {
      this.phase = 'aiming';
      this.cutPath = [];
      this.progress = 0;
      this.stress = 0;
      this.resistance = 0;
      this.bendDeviationMm = 0;
      this.skinBiteTriggered = false;
      return;
    }

    const localX = this.tipXMm - this.wallX;
    this.progress = Math.max(0, Math.min(1, (POTATO_H_MM - this.tipYMm) / POTATO_H_MM));
    this.minYReachedMm = Math.min(this.minYReachedMm, this.tipYMm);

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

    // Record monotonic kerf trajectory
    const lastPt = this.cutPath[this.cutPath.length - 1];
    if (this.tipYMm < lastPt.y - 0.14) {
      this.cutPath.push({ y: this.tipYMm, x: localX });
    }

    const stats = computePathStats(this.cutPath);
    const avgX = Math.max(0.12, stats.mean);
    const curX = Math.max(0.12, localX);

    // Failure Mode 4: Pulling blade noticeably upward mid-cut tears wet adhered thin slice
    const pullUpMm = this.tipYMm - this.minYReachedMm;
    if (pullUpMm > cfg.maxPullUpMm && this.progress > 0.20 && avgX < 2.2) {
      this._triggerFail(
        '回提粘连撕裂！',
        `湿润淀粉水膜将 ${avgX.toFixed(2)} mm 薄片吸附在${this.grindDef.shortName}左刀面上，中途向上回拉（${pullUpMm.toFixed(1)} mm）将薄片拉扯撕裂。`,
        callbacks
      );
      return;
    }

    // Measure lateral kerf bend relative to upper kerf slot
    let refSum = 0;
    let refCount = 0;
    for (let i = 0; i < this.cutPath.length; i++) {
      const p = this.cutPath[i];
      if (p.y >= this.tipYMm + 2.5 && p.y <= this.tipYMm + 14) {
        refSum += p.x;
        refCount++;
      }
    }
    const refX = refCount > 0 ? refSum / refCount : this.cutPath[0].x;
    this.bendDeviationMm = Math.abs(localX - refX);

    // Resilient raw-potato toughness factor (much less brittle than before)
    this.fragility = Math.pow(1.0 / curX, 1.12);

    let strainRate = 0;
    let dominantTag = '薄片柔韧撕裂！';
    let dominantReason = '';
    let maxRate = 0;

    const addStrain = (rate, tag, msg) => {
      if (rate > 0) {
        strainRate += rate;
        if (rate > maxRate) {
          maxRate = rate;
          dominantTag = tag;
          dominantReason = msg;
        }
      }
    };

    // Failure Mode 2: Sustained lateral prying / kerf bending beyond viscoelastic yield
    let tolScale = cfg.bendToleranceScale;
    if (this.grindId === 'sgrind' && this.progress > cfg.bottomBendStartRatio) {
      tolScale = cfg.bottomBendToleranceScale;
    }
    const allowableBend = (0.42 + 0.24 * Math.min(3.5, avgX)) * tolScale;
    if (this.progress > 0.10 && this.bendDeviationMm > allowableBend) {
      const excess = this.bendDeviationMm - allowableBend;
      addStrain(
        excess * (1.35 + 0.95 / Math.max(avgX, 0.28)) * 2.1,
        '横向掰扯撕裂！',
        `刀身在切缝内横向偏移过大（${this.bendDeviationMm.toFixed(2)} mm），超出了 ${avgX.toFixed(2)} mm 生土豆片的弯曲韧性极限。`
      );
    }

    // Sustained lateral torque from hand yanking sideways against kerf wall
    const lateralPullMm = Math.abs(this.handXMm - this.tipXMm);
    const allowablePull = (2.8 + 0.9 * Math.min(3.0, avgX)) * tolScale;
    if (this.progress > 0.12 && lateralPullMm > allowablePull && avgX < 1.9) {
      addStrain(
        (lateralPullMm - allowablePull) * 0.36 * this.fragility,
        '侧向硬掰撕裂！',
        `切入过程中手部持续横向用力掰动，薄片根部超过韧性极限发生撕裂。`
      );
    }

    // Failure Mode 3: Excessive speed drag / Hollow shoulder wedging on thin slices
    let safeMaxSpeed = cfg.maxSpeedMmS;
    if (this.grindId === 'hollow' && this.progress > cfg.shoulderDepthRatio) {
      const shoulderT = Math.min(1, (this.progress - cfg.shoulderDepthRatio) / 0.26);
      safeMaxSpeed = cfg.maxSpeedMmS - shoulderT * (cfg.maxSpeedMmS - cfg.shoulderMinSpeedMmS);
      if (this.vDownMmS > safeMaxSpeed && avgX < 2.4) {
        const overSpd = this.vDownMmS - safeMaxSpeed;
        addStrain(
          overSpd * (0.35 + 0.75 * shoulderT) * this.fragility * 0.015,
          '凹磨上肩挤压撕裂！',
          `切入超过 62% 深度后凹磨厚上肩阻力骤增，强行快压（${Math.round(this.vDownMmS)} mm/s）挤压撕裂了薄片，深切阶段需放缓稳压。`
        );
      }
    } else if (this.vDownMmS > safeMaxSpeed && avgX < 2.2) {
      const overSpd = this.vDownMmS - safeMaxSpeed;
      addStrain(
        overSpd * Math.max(0.20, this.suction) * this.fragility * 0.012,
        '液膜拖拽撕裂！',
        `下切过急（${Math.round(this.vDownMmS)} mm/s）：${this.grindDef.shortName}湿润淀粉粘滞拖拽将 ${avgX.toFixed(2)} mm 薄片拉扯撕裂。`
      );
    }

    // Viscoelastic relaxation when hand steadies
    if (strainRate < 0.05) {
      this.stress = Math.max(0, this.stress - 0.44 * dt);
    } else {
      this.stress = Math.min(1.05, this.stress + strainRate * dt);
    }

    if (this.stress >= 1.0) {
      this._triggerFail(dominantTag, dominantReason, callbacks);
      return;
    }

    if (this.tipYMm <= 0.18) {
      this._triggerSuccess(callbacks);
    }
  }

  _triggerSuccess(callbacks) {
    this.phase = 'success';
    this.tipYMm = 0;
    this.handYMm = 0;
    this.targetTipYMm = 0;
    this.velXMmS = 0;
    this.velYMmS = 0;
    this.progress = 1;
    this.vDownMmS = 0;
    this.vLatMmS = 0;
    this.resistance = 0;

    const stats = computePathStats(this.cutPath);
    const effectiveMm =
      stats.max - stats.min > 0.85 ? 0.45 * stats.mean + 0.55 * stats.max : stats.mean;

    const achievedMm = Math.max(0.08, effectiveMm);
    const prevWallX = this.wallX;
    const completedPath = this.cutPath.slice();
    const cfg = this.grindDef.physics;

    this.wallX = Math.min(22, this.wallX + achievedMm);

    this.lastOutcome = {
      type: 'success',
      grindId: this.grindId,
      prevWallX,
      achievedMm,
      uniformityMm: stats.std,
      clingsToBlade: cfg.clingMaxMm > 0 && achievedMm <= cfg.clingMaxMm,
      clingDuration: cfg.clingDuration,
      path: completedPath
    };

    if (callbacks.onSuccess) callbacks.onSuccess(this.lastOutcome);
  }

  _triggerFail(tag, reason, callbacks) {
    this.phase = 'snapped';
    this.velXMmS = 0;
    this.velYMmS = 0;
    this.vDownMmS = 0;
    this.vLatMmS = 0;
    this.resistance = 0;
    this.notchPath = this.cutPath.slice();
    const avgX = computePathStats(this.cutPath).mean;

    this.lastOutcome = {
      type: 'snapped',
      grindId: this.grindId,
      tag,
      reason,
      progress: this.progress,
      avgEntryMm: avgX,
      notchPath: this.notchPath
    };

    if (callbacks.onFail) callbacks.onFail(this.lastOutcome);
  }
}
