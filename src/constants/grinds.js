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
    traitTag: '高湿润吸附 · 深切拖曳明显 · 零跑偏',
    description:
      '两侧直线楔形收拢至刃口。切入平顺，但深入土豆后大面积平坦刀腹会与湿润淀粉形成强毛细吸附，手感越切越沉，最考验控速与脱粘技巧。',
    physics: {
      wedgeDrag: 1.0,
      suctionScale: 1.0,
      adhesionStrength: 1.0,
      maxSpeedMmS: 58,
      maxPullUpMm: 2.8,
      clingMaxMm: 2.4,
      clingDuration: 0.60,
      filmMaxRatio: 0.92,
      curlScale: 0.50,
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
    traitTag: '前段极轻快 · 过 62% 遇肩变沉',
    description:
      '圆砂轮内凹研磨使刃后下段极其纤薄，切入前 62% 轻快顺滑；但深切时厚实上肩进入致密土豆会产生明显卡肩阻力，需沉稳放缓下压。',
    physics: {
      wedgeDrag: 0.58,
      shoulderWedgeBoost: 1.85,
      suctionScale: 0.58,
      adhesionStrength: 0.58,
      maxSpeedMmS: 66,
      shoulderDepthRatio: 0.62,
      shoulderMinSpeedMmS: 40,
      maxPullUpMm: 3.6,
      clingMaxMm: 1.4,
      clingDuration: 0.40,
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
    traitTag: '弧面推离破真空 · 扎实稳重',
    description:
      '两侧呈饱满蛤蜊壳弧度隆起，下切手感扎实绵密，弧腹将柔韧土豆片自然向外顶开并引入空气，大幅削弱湿润粘刀。',
    physics: {
      wedgeDrag: 1.12,
      suctionScale: 0.26,
      adhesionStrength: 0.20,
      maxSpeedMmS: 80,
      maxPullUpMm: 6.0,
      clingMaxMm: 0,
      clingDuration: 0,
      filmMaxRatio: 0.24,
      curlScale: 1.48,
      bendToleranceScale: 1.08,
      wedgePushLeftPerMmY: 0.0042,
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
    traitTag: '过镐线骤轻弹离 · 忌硬掰横晃',
    description:
      '刀腹中段存在清晰的镐线（Shinogi）折角。过镐线前与平磨相近，越过镐线瞬间如跳台般让薄片脱附，阻力随之骤降。',
    physics: {
      wedgeDrag: 0.96,
      suctionScale: 0.72,
      adhesionStrength: 0.68,
      postShinogiDepthRatio: 0.36,
      postShinogiSuctionScale: 0.18,
      maxSpeedMmS: 70,
      maxPullUpMm: 4.8,
      clingMaxMm: 0,
      clingDuration: 0,
      filmMaxRatio: 0.38,
      curlScale: 1.32,
      bendToleranceScale: 0.86,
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
    traitTag: '气槽悬空零粘连 · 丝滑低阻',
    description:
      '刃口微凸兼顾强度，刀腹中段深凹空气槽使薄片悬空脱离，湿润拖拽降至最低，实现接近零吸附的丝滑下切体验。',
    physics: {
      wedgeDrag: 0.68,
      suctionScale: 0.14,
      adhesionStrength: 0.12,
      maxSpeedMmS: 86,
      maxPullUpMm: 7.0,
      clingMaxMm: 0,
      clingDuration: 0,
      filmMaxRatio: 0.18,
      curlScale: 1.42,
      bendToleranceScale: 1.04,
      bottomBendStartRatio: 0.80,
      bottomBendToleranceScale: 0.84,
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
    traitTag: '里漉气室防粘 · 需微向右修偏',
    description:
      '传统日式薄刃单面开刃，左侧微凹里漉（Urasuki）气室显著降低粘刀；右侧切付斜面会产生持续向左推力，下切时需微微向右带刀修正。',
    physics: {
      wedgeDrag: 0.84,
      suctionScale: 0.18,
      adhesionStrength: 0.16,
      maxSpeedMmS: 74,
      maxPullUpMm: 5.5,
      clingMaxMm: 0,
      clingDuration: 0,
      filmMaxRatio: 0.14,
      curlScale: 0.85,
      bendToleranceScale: 1.15,
      wedgePushLeftPerMmY: 0,
      steerLeftPerMmY: 0.0085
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
