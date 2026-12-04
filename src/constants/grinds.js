export const POTATO_H_MM = 46;
export const POTATO_W_MM = 56;
export const POTATO_DEPTH_MM = 44;
export const BLADE_H_MM = 38;
export const SPINE_W_MM = 3.7;
export const BLADE_LEN_MM = 56;

export const GRIND_ORDER = [
  'flat',
  'hollow',
  'convex',
  'widebevel',
  'sgrind',
  'singlebevel'
];

export const GRIND_DEFS = {
  flat: {
    id: 'flat',
    symbol: '▽',
    name: '全平磨 Full Flat',
    shortName: '全平磨',
    version: 'V1',
    unlocked: true,
    traitTag: '高吸附粘刀 · 零跑偏',
    description:
      '两侧直线楔形收拢至刃口。切入极轻快无劈裂，但中后段淀粉液膜大面积贴合吸附，最考验控速、稳手与抗粘刀技巧。',
    physics: {
      suctionScale: 1.0,
      maxSpeedMmS: 48,
      maxPullUpMm: 1.8,
      clingMaxMm: 2.2,
      clingDuration: 0.65,
      filmMaxRatio: 0.92,
      curlScale: 0.55,
      bendToleranceScale: 1.0,
      wedgePushLeftPerMmY: 0,
      steerLeftPerMmY: 0
    }
  },
  hollow: {
    id: 'hollow',
    symbol: ')(',
    name: '凹磨 Hollow',
    shortName: '凹磨',
    version: 'V2',
    unlocked: true,
    traitTag: '刃后极薄 · 深切防卡肩',
    description:
      '圆砂轮内凹研磨使刃后下段极其纤薄，切入初期几乎无阻；但切入超过 62% 深度后厚实上肩进入食材，需放缓下压防止卡肩崩断。',
    physics: {
      suctionScale: 0.62,
      maxSpeedMmS: 56,
      shoulderDepthRatio: 0.62,
      shoulderMinSpeedMmS: 36,
      maxPullUpMm: 2.6,
      clingMaxMm: 1.3,
      clingDuration: 0.35,
      filmMaxRatio: 0.58,
      curlScale: 0.72,
      bendToleranceScale: 0.96,
      wedgePushLeftPerMmY: 0,
      steerLeftPerMmY: 0
    }
  },
  convex: {
    id: 'convex',
    symbol: '◡',
    name: '蛤刃凸磨 Convex',
    shortName: '蛤刃凸磨',
    version: 'V2',
    unlocked: true,
    traitTag: '弧面破真空 · 微侧推',
    description:
      '两侧呈饱满蛤蜊壳弧度隆起，下切时自然产生侧向推力撬离薄片并引入空气，大幅削弱粘刀；饱满右侧弧腹会带来轻微向左挤压微推。',
    physics: {
      suctionScale: 0.30,
      maxSpeedMmS: 72,
      maxPullUpMm: 5.5,
      clingMaxMm: 0,
      clingDuration: 0,
      filmMaxRatio: 0.25,
      curlScale: 1.55,
      bendToleranceScale: 1.04,
      wedgePushLeftPerMmY: 0.0045,
      steerLeftPerMmY: 0
    }
  },
  widebevel: {
    id: 'widebevel',
    symbol: '◿',
    name: '镐线宽切付 Wide-Bevel',
    shortName: '镐线宽切付',
    version: 'V3',
    unlocked: true,
    traitTag: '过镐线弹离 · 严控横晃',
    description:
      '刀腹中段存在清晰的镐线（Shinogi）折角。过镐线前与平磨相近，越过镐线瞬间如跳台般将薄片弹离；但刚性折角在切缝内更怕手抖横晃。',
    physics: {
      suctionScale: 0.78,
      postShinogiDepthRatio: 0.32,
      postShinogiSuctionScale: 0.22,
      maxSpeedMmS: 62,
      maxPullUpMm: 4.2,
      clingMaxMm: 0,
      clingDuration: 0,
      filmMaxRatio: 0.38,
      curlScale: 1.35,
      bendToleranceScale: 0.82,
      wedgePushLeftPerMmY: 0,
      steerLeftPerMmY: 0
    }
  },
  sgrind: {
    id: 'sgrind',
    symbol: '§',
    name: 'S型研磨 S-Grind',
    shortName: 'S型研磨',
    version: 'V4',
    unlocked: true,
    traitTag: '气槽悬空防粘 · 高速顺畅',
    description:
      '刃口微凸保证强度，刀腹中段内置深凹空气槽使切片悬空脱离，实现接近零吸附的防粘天花板手感；底段刀脊进入时需保持手稳收尾。',
    physics: {
      suctionScale: 0.16,
      maxSpeedMmS: 78,
      maxPullUpMm: 6.5,
      clingMaxMm: 0,
      clingDuration: 0,
      filmMaxRatio: 0.18,
      curlScale: 1.45,
      bendToleranceScale: 1.0,
      bottomBendStartRatio: 0.80,
      bottomBendToleranceScale: 0.78,
      wedgePushLeftPerMmY: 0,
      steerLeftPerMmY: 0
    }
  },
  singlebevel: {
    id: 'singlebevel',
    symbol: '◺',
    name: '单面片刃 Single-Bevel',
    shortName: '单面片刃',
    version: 'V4',
    unlocked: true,
    traitTag: '里漉防粘 · 需修正单面跑偏',
    description:
      '传统日式薄刃单面开刃，左侧自带微凹里漉（Urasuki）气室实现极低吸附；但右侧切付斜面受力会使刀锋自然向左吃刀跑偏，下切时需微微向右带刀修正。',
    physics: {
      suctionScale: 0.20,
      maxSpeedMmS: 68,
      maxPullUpMm: 5.0,
      clingMaxMm: 0,
      clingDuration: 0,
      filmMaxRatio: 0.14,
      curlScale: 0.85,
      bendToleranceScale: 1.12,
      wedgePushLeftPerMmY: 0,
      steerLeftPerMmY: 0.0082
    }
  }
};

export function getProfileWidthsAtHeight(yFromTipMm, grindId = 'flat') {
  const t = Math.max(0, Math.min(1, yFromTipMm / BLADE_H_MM));

  if (grindId === 'hollow') {
    let w;
    if (t <= 0.62) {
      const u = t / 0.62;
      w = (0.12 * u + 0.18 * Math.pow(u, 2.8)) * 1.95;
    } else {
      const v = (t - 0.62) / 0.38;
      w = (0.30 + 0.70 * Math.pow(v, 1.35)) * 1.95;
    }
    return { leftW: w, rightW: w };
  }

  if (grindId === 'convex') {
    const w = Math.pow(t, 0.62) * 2.10;
    return { leftW: w, rightW: w };
  }

  if (grindId === 'widebevel') {
    const shinogiT = 0.40;
    const w =
      t <= shinogiT
        ? (t / shinogiT) * 1.85
        : 1.85 + ((t - shinogiT) / (1 - shinogiT)) * 0.16;
    return { leftW: w, rightW: w };
  }

  if (grindId === 'sgrind') {
    let w;
    if (t <= 0.20) {
      w = Math.pow(t / 0.20, 0.72) * 0.98;
    } else if (t <= 0.82) {
      const u = (t - 0.20) / 0.62;
      w = 0.98 + 0.92 * u - 0.82 * Math.sin(u * Math.PI);
    } else {
      const u = (t - 0.82) / 0.18;
      w = 1.90 + u * 0.12;
    }
    return { leftW: w, rightW: w };
  }

  if (grindId === 'singlebevel') {
    const shinogiT = 0.48;
    const rightW =
      t <= shinogiT
        ? (t / shinogiT) * 3.25
        : 3.25 + ((t - shinogiT) / (1 - shinogiT)) * 0.35;

    let leftW;
    if (t <= 0.10) {
      leftW = t * 0.45;
    } else if (t < 0.88) {
      leftW = 0.045 - 0.52 * Math.sin(((t - 0.10) / 0.78) * Math.PI);
    } else {
      leftW = 0.045 + ((t - 0.88) / 0.12) * 0.04;
    }
    return { leftW, rightW };
  }

  // Default: Full Flat Grind (symmetric linear V-wedge, spine 3.70mm)
  const w = t * 1.85;
  return { leftW: w, rightW: w };
}

export function getHalfWidthAtHeight(yFromTipMm, grindId = 'flat') {
  return getProfileWidthsAtHeight(yFromTipMm, grindId).leftW;
}

export function getSliceTier(mm) {
  if (mm <= 0.35) return { label: '蝉翼神技 (≤0.35mm)', tone: 'gold' };
  if (mm <= 0.55) return { label: '蝉翼透光 (<0.55mm)', tone: 'success' };
  if (mm <= 1.05) return { label: '精细薄片 (0.55-1.05mm)', tone: 'accent' };
  if (mm <= 2.20) return { label: '家常薄片 (1.05-2.20mm)', tone: 'neutral' };
  return { label: '厚切薯片 (>2.20mm)', tone: 'neutral' };
}
