import * as THREE from 'three';

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function heightGridToNormalCanvas(heights, w, h, strength = 1.6) {
  const { canvas, ctx } = makeCanvas(w, h);
  const img = ctx.createImageData(w, h);
  const data = img.data;
  for (let y = 0; y < h; y++) {
    const ym = y > 0 ? y - 1 : y;
    const yp = y < h - 1 ? y + 1 : y;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : x;
      const xp = x < w - 1 ? x + 1 : x;
      const dX = (heights[y * w + xp] - heights[y * w + xm]) * strength;
      const dY = (heights[yp * w + x] - heights[ym * w + x]) * strength;
      let nx = -dX;
      let ny = dY; // canvas Y points down, tangent Y points up
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * w + x) * 4;
      data[idx + 0] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function createStudioEnvTexture() {
  const w = 1024;
  const h = 512;
  const { canvas, ctx } = makeCanvas(w, h);

  // Deep charcoal studio negative-fill background so bevel slopes retain dramatic contrast
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0.0, '#2a2e38');
  bg.addColorStop(0.32, '#181b22');
  bg.addColorStop(0.55, '#22262f');
  bg.addColorStop(0.66, '#5c3f24');
  bg.addColorStop(1.0, '#8d5b2c'); // Warm oiled amber timber lower bounce
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Overhead softbox strip
  const topStrip = ctx.createLinearGradient(0, 0, 0, 120);
  topStrip.addColorStop(0.0, '#ffffff');
  topStrip.addColorStop(0.65, 'rgba(255, 248, 236, 0.90)');
  topStrip.addColorStop(1.0, 'rgba(255, 248, 236, 0.0)');
  ctx.fillStyle = topStrip;
  ctx.fillRect(80, 0, 864, 120);

  const drawSoftbox = (x, y, sw, sh, innerColor, outerRgba) => {
    const cx = x + sw * 0.5;
    const cy = y + sh * 0.5;
    const rg = ctx.createRadialGradient(cx, cy, Math.min(sw, sh) * 0.12, cx, cy, Math.max(sw, sh) * 0.75);
    rg.addColorStop(0, innerColor);
    rg.addColorStop(0.58, outerRgba);
    rg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(x - 40, y - 40, sw + 80, sh + 80);

    ctx.fillStyle = innerColor;
    ctx.fillRect(x, y, sw, sh);
  };

  // Large front-facing studio softbox bank at +Z (u = 0.75, x = 768) spanning horizon y = 135..310
  drawSoftbox(690, 135, 165, 175, '#f4f7fb', 'rgba(226, 234, 244, 0.78)');
  // Sharp dark charcoal studio flag strip just left of center to carve dramatic silver-to-graphite gradient
  ctx.fillStyle = 'rgba(22, 26, 34, 0.65)';
  ctx.fillRect(645, 130, 32, 190);

  // Upper-right bevel softbox (+X side at u = 0.50, x = 512)
  drawSoftbox(465, 95, 125, 175, '#fffaf0', 'rgba(255, 243, 220, 0.68)');
  // Crisp cool left rim softbox strip (-X side near u = 0.04 & 0.96)
  drawSoftbox(25, 105, 95, 165, '#e8f1ff', 'rgba(220, 234, 254, 0.62)');
  drawSoftbox(915, 105, 90, 165, '#e8f1ff', 'rgba(220, 234, 254, 0.58)');

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHinokiBoardMaps() {
  const w = 1024;
  const h = 512;
  const { canvas: colCanvas, ctx: colCtx } = makeCanvas(w, h);
  const heights = new Float32Array(w * h);

  // Rich seasoned & oiled warm amber Hinoki/cedar timber
  const grad = colCtx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#b57a41');
  grad.addColorStop(0.5, '#9b632f');
  grad.addColorStop(1, '#824f21');
  colCtx.fillStyle = grad;
  colCtx.fillRect(0, 0, w, h);

  // Initialize continuous height field for wood grain normal map
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const wave = Math.sin(y * 0.18 + Math.sin(x * 0.012) * 3.2) * 0.35;
      const micro = Math.sin(y * 0.65 + x * 0.04) * 0.14;
      heights[y * w + x] = wave + micro;
    }
  }

  // Cathedral cypress grain & warmer earlywood / darker latewood growth rings
  for (let i = 0; i < 116; i++) {
    const yBase = (i / 116) * h + Math.sin(i * 1.4) * 3.2;
    const isDark = i % 3 === 0;
    const alpha = 0.10 + (i % 5) * 0.028;
    colCtx.strokeStyle = isDark ? `rgba(68, 36, 12, ${alpha})` : `rgba(222, 168, 108, ${alpha * 0.5})`;
    colCtx.lineWidth = 1.2 + (i % 3) * 0.85;
    colCtx.beginPath();
    colCtx.moveTo(0, yBase);
    colCtx.bezierCurveTo(
      340,
      yBase + Math.sin(i * 0.55) * 6.5,
      680,
      yBase - Math.cos(i * 0.45) * 6.5,
      w,
      yBase
    );
    colCtx.stroke();

    // Carve slight grain ridge/groove into height field
    const cy = Math.max(2, Math.min(h - 3, Math.round(yBase)));
    const delta = isDark ? -0.42 : 0.25;
    for (let x = 0; x < w; x++) {
      const offset = Math.round(Math.sin(x * 0.008 + i * 0.5) * 3);
      const yy = Math.max(0, Math.min(h - 1, cy + offset));
      heights[yy * w + x] += delta;
    }
  }

  // Fine wood vessel pores
  colCtx.fillStyle = 'rgba(54, 28, 10, 0.11)';
  for (let i = 0; i < 1100; i++) {
    const x = (i * 173) % w;
    const y = (i * 97) % h;
    const len = 8 + (i % 18);
    colCtx.fillRect(x, y, len, 1);
    for (let dx = 0; dx < len; dx++) {
      const xx = (x + dx) % w;
      heights[y * w + xx] -= 0.28;
    }
  }

  // Subtle knife-score marks near central cutting lane
  colCtx.strokeStyle = 'rgba(60, 32, 12, 0.14)';
  colCtx.lineWidth = 0.9;
  for (let i = 0; i < 24; i++) {
    const sx = 430 + ((i * 23) % 150);
    const sy = 150 + ((i * 37) % 190);
    const len = 18 + (i % 24);
    colCtx.beginPath();
    colCtx.moveTo(sx, sy);
    colCtx.lineTo(sx + ((i % 5) - 2) * 1.4, sy + len);
    colCtx.stroke();
  }

  const normalCanvas = heightGridToNormalCanvas(heights, w, h, 0.95);

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 6;

  return { map, normalMap };
}

export function createPotatoFleshMaps() {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);

  const bg = ctx.createRadialGradient(170, 256, 22, 230, 256, 320);
  bg.addColorStop(0, '#fdf4c7');
  bg.addColorStop(0.54, '#f2da84');
  bg.addColorStop(1, '#e2c063');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Soft medullary core rays for raw starchy flesh realism
  ctx.save();
  ctx.translate(185, 256);
  for (let r = 0; r < 6; r++) {
    const ang = (r / 6) * Math.PI * 2 + 0.35;
    ctx.strokeStyle = 'rgba(255, 252, 235, 0.22)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(
      Math.cos(ang + 0.2) * 70,
      Math.sin(ang + 0.2) * 70,
      Math.cos(ang) * 145,
      Math.sin(ang) * 145
    );
    ctx.stroke();
  }
  ctx.restore();

  // Soft vascular cortex ring
  ctx.strokeStyle = 'rgba(196, 154, 62, 0.24)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(225, 256, 165, 184, 0, 0, Math.PI * 2);
  ctx.stroke();

  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell =
        Math.sin(x * 0.29 + Math.cos(y * 0.23) * 1.4) *
        Math.cos(y * 0.32 + Math.sin(x * 0.19) * 1.3);
      const fine = Math.sin(x * 0.81 + y * 0.67) * 0.45;
      heights[y * size + x] = cell * 0.58 + fine * 0.38;
    }
  }

  for (let i = 0; i < 1200; i++) {
    const x = (i * 131 + (i % 7) * 19) % size;
    const y = (i * 199 + (i % 11) * 13) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 252, 236, 0.26)' : 'rgba(180, 138, 48, 0.14)';
    ctx.fillRect(x, y, 2, 2);
  }

  const normalCanvas = heightGridToNormalCanvas(heights, size, size, 0.65);

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.anisotropy = 4;

  return { map, normalMap };
}

export function createPotatoSkinMaps() {
  const size = 512;
  const { canvas: colCanvas, ctx: colCtx } = makeCanvas(size, size);
  const { canvas: roughCanvas, ctx: roughCtx } = makeCanvas(size, size);
  const heights = new Float32Array(size * size);

  const grad = colCtx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#7a5128');
  grad.addColorStop(0.5, '#59391a');
  grad.addColorStop(1, '#3e2610');
  colCtx.fillStyle = grad;
  colCtx.fillRect(0, 0, size, size);

  roughCtx.fillStyle = '#c8c8c8';
  roughCtx.fillRect(0, 0, size, size);

  // Continuous cellular russet peel roughness & terrain
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      heights[y * size + x] =
        Math.sin(x * 0.14 + Math.cos(y * 0.11)) * 0.45 +
        Math.cos(y * 0.19 - Math.sin(x * 0.15)) * 0.35 +
        Math.sin(x * 0.52 + y * 0.47) * 0.2;
    }
  }

  // Organic soil/lenticel specks
  for (let i = 0; i < 2200; i++) {
    const x = (i * 149) % size;
    const y = (i * 223) % size;
    const r = 1 + (i % 4) * 0.9;
    const dark = i % 3 === 0;
    colCtx.fillStyle = dark ? 'rgba(28, 16, 6, 0.38)' : 'rgba(154, 110, 62, 0.24)';
    colCtx.beginPath();
    colCtx.ellipse(x, y, r * 1.7, r, (i % 6) * 0.5, 0, Math.PI * 2);
    colCtx.fill();

    roughCtx.fillStyle = dark ? 'rgba(235, 235, 235, 0.35)' : 'rgba(175, 175, 175, 0.25)';
    roughCtx.fillRect(x, y, 4, 3);

    heights[y * size + x] += dark ? -0.65 : 0.45;
  }

  // 5 Sunken dark potato eye dimples
  const eyes = [
    [135, 155],
    [295, 210],
    [195, 325],
    [390, 345],
    [265, 435]
  ];
  eyes.forEach(([ex, ey]) => {
    const rg = colCtx.createRadialGradient(ex, ey, 1, ex, ey, 18);
    rg.addColorStop(0, 'rgba(24, 13, 5, 0.85)');
    rg.addColorStop(0.55, 'rgba(42, 24, 10, 0.42)');
    rg.addColorStop(1, 'rgba(42, 24, 10, 0)');
    colCtx.fillStyle = rg;
    colCtx.beginPath();
    colCtx.arc(ex, ey, 18, 0, Math.PI * 2);
    colCtx.fill();

    for (let dy = -16; dy <= 16; dy++) {
      for (let dx = -16; dx <= 16; dx++) {
        const dist = Math.hypot(dx, dy);
        if (dist <= 16) {
          const xx = (ex + dx + size) % size;
          const yy = (ey + dy + size) % size;
          heights[yy * size + xx] -= (1 - dist / 16) * 1.65;
        }
      }
    }
  });

  const normalCanvas = heightGridToNormalCanvas(heights, size, size, 1.25);

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, normalMap, roughnessMap };
}

export function createSteelMaps() {
  const size = 512;
  const { canvas: colCanvas, ctx: colCtx } = makeCanvas(size, size);
  const { canvas: roughCanvas, ctx: roughCtx } = makeCanvas(size, size);

  colCtx.fillStyle = '#e2e8f0';
  colCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = '#343434';
  roughCtx.fillRect(0, 0, size, size);

  const heights = new Float32Array(size * size);
  for (let x = 0; x < size; x++) {
    const stripe =
      Math.sin(x * 0.92) * 0.42 +
      Math.cos(x * 2.4) * 0.36 +
      (((x * 37) % 19) / 19 - 0.5) * 0.55;
    const v = Math.round(218 + stripe * 24);
    colCtx.strokeStyle = `rgb(${v}, ${v + 4}, ${v + 8})`;
    colCtx.lineWidth = 1;
    colCtx.beginPath();
    colCtx.moveTo(x, 0);
    colCtx.lineTo(x, size);
    colCtx.stroke();

    const rv = Math.round(46 + (stripe + 0.8) * 28);
    roughCtx.strokeStyle = `rgb(${rv}, ${rv}, ${rv})`;
    roughCtx.beginPath();
    roughCtx.moveTo(x, 0);
    roughCtx.lineTo(x, size);
    roughCtx.stroke();

    for (let y = 0; y < size; y++) {
      heights[y * size + x] = stripe + Math.sin(y * 0.16 + x * 0.08) * 0.08;
    }
  }

  // Subtle hand-rubbed diagonal sheen micro-scratches
  colCtx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  colCtx.lineWidth = 0.7;
  for (let i = 0; i < 65; i++) {
    const sx = (i * 73) % size;
    const sy = (i * 137) % size;
    colCtx.beginPath();
    colCtx.moveTo(sx, sy);
    colCtx.lineTo(sx + 28, sy + 18);
    colCtx.stroke();
  }

  // Subtle dark-engraved craftsman kanji mark ("作") on hira zone
  colCtx.save();
  colCtx.font = '600 22px serif';
  colCtx.fillStyle = 'rgba(42, 48, 60, 0.24)';
  colCtx.fillText('作', 238, 178);
  colCtx.restore();

  const normalCanvas = heightGridToNormalCanvas(heights, size, size, 0.70);

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, normalMap, roughnessMap };
}

export function createKasumiMaps() {
  const size = 256;
  const { canvas: colCanvas, ctx: colCtx } = makeCanvas(size, size);
  const { canvas: roughCanvas, ctx: roughCtx } = makeCanvas(size, size);

  colCtx.fillStyle = '#bcc8d6';
  colCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = '#6c6c6c';
  roughCtx.fillRect(0, 0, size, size);

  // Soft misty kasumi stone slurry stipple
  for (let i = 0; i < 2400; i++) {
    const x = (i * 113) % size;
    const y = (i * 179) % size;
    const shade = 178 + (i % 44);
    colCtx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade + 10}, 0.26)`;
    colCtx.fillRect(x, y, 2 + (i % 3), 2);
    const rv = 90 + (i % 40);
    roughCtx.fillStyle = `rgba(${rv}, ${rv}, ${rv}, 0.26)`;
    roughCtx.fillRect(x, y, 3, 2);
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, roughnessMap };
}

export function createWalnutWoodMaps() {
  const size = 512;
  const { canvas: colCanvas, ctx: colCtx } = makeCanvas(size, size);
  const { canvas: bumpCanvas, ctx: bumpCtx } = makeCanvas(size, size);

  colCtx.fillStyle = '#3b2213';
  colCtx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 96; i++) {
    const x = (i / 96) * size;
    const dark = i % 2 === 0;
    colCtx.strokeStyle = dark ? 'rgba(20, 10, 4, 0.50)' : 'rgba(128, 78, 42, 0.34)';
    colCtx.lineWidth = 1.4 + (i % 4);
    colCtx.beginPath();
    colCtx.moveTo(x, 0);
    colCtx.bezierCurveTo(x + Math.sin(i) * 14, 170, x - Math.cos(i) * 14, 340, x, size);
    colCtx.stroke();

    bumpCtx.strokeStyle = dark ? 'rgba(48, 48, 48, 0.40)' : 'rgba(185, 185, 185, 0.24)';
    bumpCtx.lineWidth = 1.2 + (i % 3);
    bumpCtx.beginPath();
    bumpCtx.moveTo(x, 0);
    bumpCtx.bezierCurveTo(x + Math.sin(i) * 14, 170, x - Math.cos(i) * 14, 340, x, size);
    bumpCtx.stroke();
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

export function createContactShadowTexture() {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);
  const rg = ctx.createRadialGradient(256, 256, 18, 256, 256, 248);
  rg.addColorStop(0.0, 'rgba(18, 10, 4, 0.82)');
  rg.addColorStop(0.32, 'rgba(22, 12, 5, 0.56)');
  rg.addColorStop(0.68, 'rgba(28, 16, 6, 0.18)');
  rg.addColorStop(1.0, 'rgba(28, 16, 6, 0.0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWetBoardPatchTexture() {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const rg = ctx.createRadialGradient(128, 128, 10, 128, 128, 120);
  rg.addColorStop(0, 'rgba(38, 24, 10, 0.34)');
  rg.addColorStop(0.5, 'rgba(54, 35, 16, 0.16)');
  rg.addColorStop(1, 'rgba(54, 35, 16, 0.0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStudioBackdropTexture() {
  const { canvas, ctx } = makeCanvas(512, 512);
  const rg = ctx.createRadialGradient(256, 232, 34, 256, 256, 360);
  rg.addColorStop(0, '#efe5d4');
  rg.addColorStop(0.55, '#dbccb5');
  rg.addColorStop(1, '#bca88f');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
