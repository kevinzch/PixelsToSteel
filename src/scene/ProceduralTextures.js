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

export function createHinokiBoardMaps() {
  const w = 1024;
  const h = 512;
  const { canvas: colCanvas, ctx: colCtx } = makeCanvas(w, h);
  const { canvas: bumpCanvas, ctx: bumpCtx } = makeCanvas(w, h);

  const grad = colCtx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#d2a366');
  grad.addColorStop(0.5, '#c69353');
  grad.addColorStop(1, '#b58142');
  colCtx.fillStyle = grad;
  colCtx.fillRect(0, 0, w, h);

  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, w, h);

  // Cathedral cypress grain & fine wood fiber relief
  for (let i = 0; i < 110; i++) {
    const y = (i / 110) * h + Math.sin(i * 1.4) * 3.5;
    const isDark = i % 3 === 0;
    const alpha = 0.08 + (i % 5) * 0.024;
    colCtx.strokeStyle = isDark ? `rgba(104, 62, 22, ${alpha})` : `rgba(255, 228, 184, ${alpha * 0.55})`;
    colCtx.lineWidth = 1.1 + (i % 3) * 0.8;
    colCtx.beginPath();
    colCtx.moveTo(0, y);
    colCtx.bezierCurveTo(340, y + Math.sin(i * 0.55) * 6, 680, y - Math.cos(i * 0.45) * 6, w, y);
    colCtx.stroke();

    bumpCtx.strokeStyle = isDark ? 'rgba(65, 65, 65, 0.35)' : 'rgba(195, 195, 195, 0.25)';
    bumpCtx.lineWidth = 1.0 + (i % 3) * 0.6;
    bumpCtx.beginPath();
    bumpCtx.moveTo(0, y);
    bumpCtx.bezierCurveTo(340, y + Math.sin(i * 0.55) * 6, 680, y - Math.cos(i * 0.45) * 6, w, y);
    bumpCtx.stroke();
  }

  // Fine wood vessel pores
  colCtx.fillStyle = 'rgba(72, 38, 12, 0.07)';
  bumpCtx.fillStyle = 'rgba(40, 40, 40, 0.3)';
  for (let i = 0; i < 900; i++) {
    const x = (i * 173) % w;
    const y = (i * 97) % h;
    const len = 8 + (i % 18);
    colCtx.fillRect(x, y, len, 1);
    bumpCtx.fillRect(x, y, len, 1);
  }

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

export function createPotatoFleshMaps() {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);
  const bg = ctx.createRadialGradient(145, 256, 26, 220, 256, 330);
  bg.addColorStop(0, '#fbf0b6');
  bg.addColorStop(0.55, '#f0d57d');
  bg.addColorStop(1, '#dfc066');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Vascular cortex ring + subtle radial starch mottling
  ctx.strokeStyle = 'rgba(196, 158, 68, 0.28)';
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.ellipse(215, 256, 162, 186, 0, 0, Math.PI * 2);
  ctx.stroke();

  const heights = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Multi-frequency micro-crystalline cellular starch grain
      const cell =
        Math.sin(x * 0.28 + Math.cos(y * 0.22) * 1.4) *
        Math.cos(y * 0.31 + Math.sin(x * 0.19) * 1.3);
      const fine = Math.sin(x * 0.77 + y * 0.63) * 0.45;
      heights[y * size + x] = cell * 0.55 + fine * 0.35;
    }
  }

  for (let i = 0; i < 1100; i++) {
    const x = (i * 131 + (i % 7) * 19) % size;
    const y = (i * 199 + (i % 11) * 13) % size;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 252, 232, 0.25)' : 'rgba(180, 142, 54, 0.14)';
    ctx.fillRect(x, y, 2, 2);
  }

  const normalCanvas = heightGridToNormalCanvas(heights, size, size, 0.45);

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
  const { canvas: bumpCanvas, ctx: bumpCtx } = makeCanvas(size, size);

  const grad = colCtx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, '#855c31');
  grad.addColorStop(0.5, '#6b4723');
  grad.addColorStop(1, '#503418');
  colCtx.fillStyle = grad;
  colCtx.fillRect(0, 0, size, size);

  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, size, size);

  // Organic russet mottling & lenticel specks
  for (let i = 0; i < 1800; i++) {
    const x = (i * 149) % size;
    const y = (i * 223) % size;
    const r = 1 + (i % 4) * 0.85;
    const dark = i % 3 === 0;
    colCtx.fillStyle = dark ? 'rgba(34, 20, 8, 0.34)' : 'rgba(162, 118, 68, 0.22)';
    colCtx.beginPath();
    colCtx.ellipse(x, y, r * 1.6, r, (i % 6) * 0.5, 0, Math.PI * 2);
    colCtx.fill();

    bumpCtx.fillStyle = dark ? 'rgba(42, 42, 42, 0.38)' : 'rgba(190, 190, 190, 0.24)';
    bumpCtx.beginPath();
    bumpCtx.ellipse(x, y, r * 1.4, r, (i % 6) * 0.5, 0, Math.PI * 2);
    bumpCtx.fill();
  }

  // Natural darker potato eye lenticel marks
  const eyes = [[165, 190], [340, 285], [250, 380]];
  eyes.forEach(([ex, ey]) => {
    const rg = colCtx.createRadialGradient(ex, ey, 1, ex, ey, 16);
    rg.addColorStop(0, 'rgba(32, 18, 8, 0.72)');
    rg.addColorStop(1, 'rgba(32, 18, 8, 0)');
    colCtx.fillStyle = rg;
    colCtx.beginPath();
    colCtx.arc(ex, ey, 16, 0, Math.PI * 2);
    colCtx.fill();

    const bg = bumpCtx.createRadialGradient(ex, ey, 1, ex, ey, 16);
    bg.addColorStop(0, 'rgba(20, 20, 20, 0.85)');
    bg.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bumpCtx.fillStyle = bg;
    bumpCtx.beginPath();
    bumpCtx.arc(ex, ey, 16, 0, Math.PI * 2);
    bumpCtx.fill();
  });

  const map = new THREE.CanvasTexture(colCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

export function createSteelMaps() {
  const size = 512;
  const { canvas: colCanvas, ctx: colCtx } = makeCanvas(size, size);
  const { canvas: roughCanvas, ctx: roughCtx } = makeCanvas(size, size);

  colCtx.fillStyle = '#dde4ec';
  colCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = '#383838';
  roughCtx.fillRect(0, 0, size, size);

  const heights = new Float32Array(size * size);
  for (let x = 0; x < size; x++) {
    const stripe = Math.sin(x * 0.95) * 0.4 + Math.cos(x * 2.3) * 0.35 + (((x * 37) % 19) / 19 - 0.5) * 0.5;
    const v = Math.round(212 + stripe * 22);
    colCtx.strokeStyle = `rgb(${v}, ${v + 3}, ${v + 7})`;
    colCtx.lineWidth = 1;
    colCtx.beginPath();
    colCtx.moveTo(x, 0);
    colCtx.lineTo(x, size);
    colCtx.stroke();

    const rv = Math.round(54 + (stripe + 0.8) * 26);
    roughCtx.strokeStyle = `rgb(${rv}, ${rv}, ${rv})`;
    roughCtx.beginPath();
    roughCtx.moveTo(x, 0);
    roughCtx.lineTo(x, size);
    roughCtx.stroke();

    for (let y = 0; y < size; y++) {
      heights[y * size + x] = stripe + Math.sin(y * 0.14 + x * 0.05) * 0.06;
    }
  }

  const normalCanvas = heightGridToNormalCanvas(heights, size, size, 0.55);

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

  colCtx.fillStyle = '#c8d2dc';
  colCtx.fillRect(0, 0, size, size);
  roughCtx.fillStyle = '#626262';
  roughCtx.fillRect(0, 0, size, size);

  // Soft misty kasumi stone slurry stipple
  for (let i = 0; i < 2200; i++) {
    const x = (i * 113) % size;
    const y = (i * 179) % size;
    const shade = 190 + (i % 38);
    colCtx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade + 10}, 0.24)`;
    colCtx.fillRect(x, y, 2 + (i % 3), 2);
    const rv = 84 + (i % 36);
    roughCtx.fillStyle = `rgba(${rv}, ${rv}, ${rv}, 0.25)`;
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

  colCtx.fillStyle = '#4a2e1b';
  colCtx.fillRect(0, 0, size, size);
  bumpCtx.fillStyle = '#808080';
  bumpCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 90; i++) {
    const x = (i / 90) * size;
    const dark = i % 2 === 0;
    colCtx.strokeStyle = dark ? 'rgba(34, 18, 9, 0.42)' : 'rgba(116, 74, 44, 0.28)';
    colCtx.lineWidth = 1.5 + (i % 4);
    colCtx.beginPath();
    colCtx.moveTo(x, 0);
    colCtx.bezierCurveTo(x + Math.sin(i) * 14, 170, x - Math.cos(i) * 14, 340, x, size);
    colCtx.stroke();

    bumpCtx.strokeStyle = dark ? 'rgba(55, 55, 55, 0.35)' : 'rgba(175, 175, 175, 0.2)';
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

export function createWetBoardPatchTexture() {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const rg = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
  rg.addColorStop(0, 'rgba(32, 22, 10, 0.48)');
  rg.addColorStop(0.45, 'rgba(48, 32, 14, 0.22)');
  rg.addColorStop(1, 'rgba(48, 32, 14, 0.0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createStudioBackdropTexture() {
  const { canvas, ctx } = makeCanvas(512, 512);
  const rg = ctx.createRadialGradient(256, 225, 30, 256, 256, 360);
  rg.addColorStop(0, '#f2e8d9');
  rg.addColorStop(0.55, '#e0d3be');
  rg.addColorStop(1, '#c3b29b');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, 512, 512);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
