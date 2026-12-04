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

    this.tipXMm = 1.25;
    this.tipYMm = POTATO_H_MM + 4.8;
    this.prevTipXMm = this.tipXMm;
    this.prevTipYMm = this.tipYMm;

    this.targetTipXMm = this.tipXMm;
    this.targetTipYMm = this.tipYMm;

    this.cutPath = []; // { y, x } in local mm relative to wallX
    this.notchPath = null;
    this.minYReachedMm = POTATO_H_MM;

    // Velocity smoothing over ~30ms window for clean physical derivatives while preserving raw position tremor
    this.vDownMmS = 0;
    this.vLatMmS = 0;
    this.stress = 0;
    this.suction = 0;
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

  setGrind(grindId) {
    if (!GRIND_DEFS[grindId]) return;
    this.grindId = grindId;
    this.resetForNextCut(false);
  }

  setTargetTip(xMm, yMm) {
    const maxRight = POTATO_W_MM - 10;
    this.targetTipXMm = Math.max(this.wallX - 14, Math.min(maxRight, xMm));
    this.targetTipYMm = Math.max(0, Math.min(POTATO_H_MM + 14, yMm));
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
    this.targetTipXMm = this.tipXMm;
    this.targetTipYMm = this.tipYMm;
    this.cutPath = [];
    this.notchPath = null;
    this.minYReachedMm = POTATO_H_MM;
    this.vDownMmS = 0;
    this.vLatMmS = 0;
    this.stress = 0;
    this.suction = 0;
    this.progress = 0;
    this.bendDeviationMm = 0;
    this.lastOutcome = null;
  }

  step(dt, callbacks = {}) {
    if (this.phase === 'success' || this.phase === 'snapped') return;

    const cfg = this.grindDef.physics;

    this.prevTipXMm = this.tipXMm;
    this.prevTipYMm = this.tipYMm;

    // Apply direct target position (un-rail-locked so real hand tremor registers faithfully)
    this.tipXMm = this.targetTipXMm;
    this.tipYMm = this.targetTipYMm;

    const dY = Math.max(0, this.prevTipYMm - this.tipYMm);

    // Asymmetric bevel steering / convex cheek push while descending inside potato
    if (this.phase === 'cutting' && dY > 0) {
      const steer = -(cfg.steerLeftPerMmY + cfg.wedgePushLeftPerMmY) * dY;
      if (steer !== 0) {
        this.tipXMm += steer;
        this.targetTipXMm += steer;
      }
    }

    const instVDown = Math.max(0, (this.prevTipYMm - this.tipYMm) / Math.max(dt, 1e-4));
    const instVLat = Math.abs(this.tipXMm - this.prevTipXMm) / Math.max(dt, 1e-4);

    // 30 ms window exponential smoothing purely for derivative speed stability
    const vAlpha = 1 - Math.exp(-dt / 0.03);
    this.vDownMmS += (instVDown - this.vDownMmS) * vAlpha;
    this.vLatMmS += (instVLat - this.vLatMmS) * vAlpha;

    const localX = this.tipXMm - this.wallX;
    const prevLocalX = this.prevTipXMm - this.wallX;

    // Solid side-wall collision when blade is in empty left air below potato top
    if (this.phase === 'aiming') {
      if (this.tipYMm < POTATO_H_MM - 1.5 && prevLocalX <= 0.04 && localX > 0.02) {
        this.tipXMm = this.wallX;
        this.targetTipXMm = this.wallX;
      } else if (this.tipYMm < POTATO_H_MM && this.prevTipYMm >= POTATO_H_MM && localX > 0.04) {
        this.phase = 'cutting';
        this.cutPath = [
          { y: POTATO_H_MM, x: localX },
          { y: this.tipYMm, x: localX }
        ];
        this.minYReachedMm = this.tipYMm;
        this.stress = 0;
      }
      return;
    }

    // phase === 'cutting'
    if (this.tipYMm >= POTATO_H_MM && this.progress < 0.08) {
      this.phase = 'aiming';
      this.cutPath = [];
      this.progress = 0;
      this.stress = 0;
      this.bendDeviationMm = 0;
      return;
    }

    this.progress = Math.max(0, Math.min(1, (POTATO_H_MM - this.tipYMm) / POTATO_H_MM));
    this.minYReachedMm = Math.min(this.minYReachedMm, this.tipYMm);

    if (this.vDownMmS > 6 && callbacks.onSliceMove) {
      callbacks.onSliceMove(this.vDownMmS);
    }

    // Failure Mode 1: Drifted/steered LEFT past x <= 0.035 -> sliced out into air!
    if (localX <= 0.035) {
      if (this.grindId === 'singlebevel') {
        this._triggerFail(
          '片刃跑偏削穿！',
          `单面刃受右侧切付斜面分力自然向左吃刀偏移（完成度 ${Math.round(this.progress * 100)}%），下切时需微微向右带刀修正。`,
          callbacks
        );
      } else {
        this._triggerFail(
          '中途削穿切面！',
          `手部向左抖出了土豆左边缘（完成度 ${Math.round(this.progress * 100)}%），薄片提前断开。`,
          callbacks
        );
      }
      return;
    }

    // Record monotonic kerf path
    const lastPt = this.cutPath[this.cutPath.length - 1];
    if (this.tipYMm < lastPt.y - 0.14) {
      this.cutPath.push({ y: this.tipYMm, x: localX });
    }

    const stats = computePathStats(this.cutPath);
    const avgX = Math.max(0.12, stats.mean);
    const curX = Math.max(0.12, localX);

    // Failure Mode 4: Pulling blade back upward mid-cut tears wet adhered slice
    const pullUpMm = this.tipYMm - this.minYReachedMm;
    if (pullUpMm > cfg.maxPullUpMm && this.progress > 0.18 && avgX < 2.2) {
      this._triggerFail(
        '回提粘连撕断！',
        `淀粉水膜将 ${avgX.toFixed(2)} mm 薄片吸附在${this.grindDef.shortName}左刀面上，中途向上回提（${pullUpMm.toFixed(1)} mm）直接扯断了薄片。`,
        callbacks
      );
      return;
    }

    // Measure lateral deviation against kerf slot 2.5..13mm above razor tip
    let refSum = 0;
    let refCount = 0;
    for (let i = 0; i < this.cutPath.length; i++) {
      const p = this.cutPath[i];
      if (p.y >= this.tipYMm + 2.5 && p.y <= this.tipYMm + 13) {
        refSum += p.x;
        refCount++;
      }
    }
    const refX = refCount > 0 ? refSum / refCount : this.cutPath[0].x;
    this.bendDeviationMm = Math.abs(localX - refX);

    this.fragility = Math.pow(1.10 / curX, 1.30);

    // Per-grind suction curve (Wide-Bevel drops steeply past Shinogi ridge at 32% depth)
    const baseSuctionCurve = 0.25 + 1.35 * Math.pow(this.progress, 1.35);
    let activeSuctionScale = cfg.suctionScale;
    if (this.grindId === 'widebevel' && this.progress >= cfg.postShinogiDepthRatio) {
      activeSuctionScale = cfg.postShinogiSuctionScale;
    }
    this.suction = baseSuctionCurve * activeSuctionScale;

    let stressRate = 0;
    let dominantTag = '中途被切断！';
    let dominantReason = '';
    let maxRate = 0;

    const addStress = (rate, tag, msg) => {
      if (rate > 0) {
        stressRate += rate;
        if (rate > maxRate) {
          maxRate = rate;
          dominantTag = tag;
          dominantReason = msg;
        }
      }
    };

    // Failure Mode 2: Rigid wedge levering inside kerf (tighter for Wide-Bevel & S-Grind bottom rim)
    let tolScale = cfg.bendToleranceScale;
    if (this.grindId === 'sgrind' && this.progress > cfg.bottomBendStartRatio) {
      tolScale = cfg.bottomBendToleranceScale;
    }
    const allowableBend = (0.22 + 0.15 * Math.min(3.5, avgX)) * tolScale;
    if (this.progress > 0.08 && this.bendDeviationMm > allowableBend) {
      const excess = this.bendDeviationMm - allowableBend;
      addStress(
        excess * (2.2 + 1.5 / Math.max(avgX, 0.25)) * 4.2,
        '手抖别断薄片！',
        `刀截面在切缝内左右晃动（相对上段偏移 ${this.bendDeviationMm.toFixed(2)} mm），${this.grindDef.shortName}刚性刀身将 ${avgX.toFixed(2)} mm 薄片别断。`
      );
    }

    if (this.progress > 0.10 && this.vLatMmS > 26 && avgX < 1.6) {
      addStress(
        (this.vLatMmS - 26) * 0.085 * this.fragility,
        '手抖横拉别断！',
        `切入中突然横向猛抖（${Math.round(this.vLatMmS)} mm/s），薄片根部瞬间受剪切力断裂。`
      );
    }

    // Failure Mode 3: Speed / Liquid-film drag & Hollow Grind shoulder wedging
    let safeMaxSpeed = cfg.maxSpeedMmS;
    if (this.grindId === 'hollow' && this.progress > cfg.shoulderDepthRatio) {
      const shoulderT = Math.min(1, (this.progress - cfg.shoulderDepthRatio) / 0.26);
      safeMaxSpeed = cfg.maxSpeedMmS - shoulderT * (cfg.maxSpeedMmS - cfg.shoulderMinSpeedMmS);
      if (this.vDownMmS > safeMaxSpeed) {
        const overSpd = this.vDownMmS - safeMaxSpeed;
        addStress(
          overSpd * (0.45 + 0.9 * shoulderT) * this.fragility * 0.022,
          '凹磨卡肩崩断！',
          `切入超过 62% 深度后凹磨上肩骤然变厚，下压过急（${Math.round(this.vDownMmS)} mm/s）挤压断片，深切阶段需放缓下刀。`
        );
      }
    } else if (this.vDownMmS > safeMaxSpeed) {
      const overSpd = this.vDownMmS - safeMaxSpeed;
      addStress(
        overSpd * Math.max(0.22, this.suction) * this.fragility * 0.017,
        '下切过猛拽断！',
        `下切速度过快（${Math.round(this.vDownMmS)} mm/s）：${this.grindDef.shortName}液膜拖拽与楔入挤压，将 ${avgX.toFixed(2)} mm 薄片撕断。`
      );
    }

    if (stressRate < 0.05) {
      this.stress = Math.max(0, this.stress - 0.28 * dt);
    } else {
      this.stress = Math.min(1.05, this.stress + stressRate * dt);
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
    this.targetTipYMm = 0;
    this.progress = 1;
    this.vDownMmS = 0;
    this.vLatMmS = 0;

    const stats = computePathStats(this.cutPath);
    const effectiveMm = (stats.max - stats.min > 0.85)
      ? (0.45 * stats.mean + 0.55 * stats.max)
      : stats.mean;

    const achievedMm = Math.max(0.08, effectiveMm);
    const prevWallX = this.wallX;
    const completedPath = this.cutPath.slice();
    const cfg = this.grindDef.physics;

    this.wallX = Math.min(26, this.wallX + achievedMm);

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
    this.vDownMmS = 0;
    this.vLatMmS = 0;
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
