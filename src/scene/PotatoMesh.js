import * as THREE from 'three';
import { POTATO_H_MM, POTATO_W_MM } from '../constants/grinds.js';

const NY = 56;
const NZ = 32;
const NU_TOP_BOT = 18;
const SKIN_SEGMENTS = (NU_TOP_BOT - 1) + (NY + 1); // top crown bridge + outer right arch down to base
const BODY_DEPTH_MM = 52;

function samplePathXAt(path, yMm) {
  if (!path || path.length === 0) return 0;
  const topPt = path[0];
  const botPt = path[path.length - 1];
  if (yMm > topPt.y) return topPt.x;
  if (yMm < botPt.y) return 0;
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

/**
 * Continuous C1/C2 outer ovoid arch contour (no polygonal kinks or vertical clipping):
 * s = 0 -> bottom resting corner tangent to y = 0; s = 1 -> rounded upper crown shoulder.
 */
function sampleOuterArchPoint(s, wallX, topLeftX, span) {
  const theta = s * 0.93 * Math.PI;
  const sinHalf = Math.sin(theta * 0.5);
  const cosHalf = Math.cos(theta * 0.5);
  const xBase = wallX + span * 0.30;
  const xArch =
    xBase * (cosHalf * cosHalf) +
    topLeftX * (sinHalf * sinHalf) +
    span * (0.78 + 0.05 * Math.cos(theta)) * Math.sin(theta);
  const yArch =
    POTATO_H_MM * (sinHalf * sinHalf) +
    2.4 * Math.pow(Math.sin(theta), 2) * (sinHalf * sinHalf);
  return { x: xArch, y: yArch };
}

function sampleOrganicDisplacement(sNorm, uz) {
  if (uz < 0.07) return 0; // Keep front D cut rim clean and crisp
  const envelope = Math.sin(Math.min(1, uz) * Math.PI);
  const wave =
    Math.sin(sNorm * 8.2 + uz * 4.4) * 0.58 +
    Math.cos(sNorm * 13.5 - uz * 3.2) * 0.36;

  // Three gentle oval potato eye dimples on the visible right russet skin dome
  const d1 = Math.hypot((sNorm - 0.44) / 0.11, (uz - 0.34) / 0.13);
  const d2 = Math.hypot((sNorm - 0.64) / 0.10, (uz - 0.54) / 0.13);
  const d3 = Math.hypot((sNorm - 0.53) / 0.09, (uz - 0.72) / 0.12);
  const dimple =
    (d1 < 1 ? -1.05 * (1 - d1 * d1) : 0) +
    (d2 < 1 ? -0.95 * (1 - d2 * d2) : 0) +
    (d3 < 1 ? -0.85 * (1 - d3 * d3) : 0);

  return envelope * wave + dimple;
}

export class PotatoMesh {
  constructor(fleshMaps, skinMaps) {
    this.group = new THREE.Group();
    this.halfZ = 18;
    this.rearZ = this.halfZ - BODY_DEPTH_MM;
    this.skinThickMm = 0.95;

    this.fleshMat = new THREE.MeshPhysicalMaterial({
      map: fleshMaps.map,
      normalMap: fleshMaps.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughness: 0.24,
      metalness: 0.0,
      clearcoat: 0.58,
      clearcoatRoughness: 0.12,
      sheen: 0.25,
      sheenColor: new THREE.Color(0xfff3c4),
      envMapIntensity: 0.85,
      color: 0xffffff
    });

    this.skinMat = new THREE.MeshStandardMaterial({
      map: skinMaps.map,
      normalMap: skinMaps.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: skinMaps.roughnessMap,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.65,
      color: 0xffffff
    });

    this._buildFrontFace();
    this._buildSkinRim();
    this._buildLeftWall();
    this._buildOuterDome();
    this._buildDroplets();

    this.updateCutProfile(0, null, null);
  }

  _buildFrontFace() {
    const cols = NU_TOP_BOT + 1;
    const rows = NY + 1;
    const pos = new Float32Array(cols * rows * 3);
    const uv = new Float32Array(cols * rows * 2);
    const idx = [];

    for (let iy = 0; iy < rows; iy++) {
      const v = iy / NY;
      for (let ix = 0; ix < cols; ix++) {
        const u = ix / NU_TOP_BOT;
        const k = iy * cols + ix;
        pos[k * 3 + 2] = this.halfZ;
        uv[k * 2] = u;
        uv[k * 2 + 1] = v;
      }
    }

    for (let iy = 0; iy < NY; iy++) {
      for (let ix = 0; ix < NU_TOP_BOT; ix++) {
        const a = iy * cols + ix;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(idx);
    this.frontGeom = geom;

    const mesh = new THREE.Mesh(geom, this.fleshMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  _buildSkinRim() {
    // True 3D 0.95mm russet skin crust rim with front-facing (+Z) winding
    const rows = (NU_TOP_BOT - 1) + (NY + 1) + (NU_TOP_BOT - 1);
    const cols = 2;
    const pos = new Float32Array(rows * cols * 3);
    const uv = new Float32Array(rows * cols * 2);
    const idx = [];

    for (let ir = 0; ir < rows; ir++) {
      const v = ir / Math.max(1, rows - 1);
      for (let ic = 0; ic < cols; ic++) {
        const k = ir * cols + ic;
        pos[k * 3 + 2] = this.halfZ + (ic === 1 ? 0.12 : 0.03);
        uv[k * 2] = ic * 0.45;
        uv[k * 2 + 1] = v * 2.5;
      }
    }

    // Winding faces +Z outward toward camera
    for (let ir = 0; ir < rows - 1; ir++) {
      const a = ir * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.push(a, c, d, a, d, b);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(idx);
    this.skinRimGeom = geom;
    this.skinRimRows = rows;

    const mesh = new THREE.Mesh(geom, this.skinMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  _buildLeftWall() {
    const cols = NZ + 1;
    const rows = NY + 1;
    const pos = new Float32Array(cols * rows * 3);
    const uv = new Float32Array(cols * rows * 2);
    const idx = [];

    for (let iy = 0; iy < rows; iy++) {
      const v = iy / NY;
      for (let iz = 0; iz < cols; iz++) {
        const u = iz / NZ;
        const k = iy * cols + iz;
        pos[k * 3 + 2] = this.halfZ - u * BODY_DEPTH_MM;
        uv[k * 2] = u;
        uv[k * 2 + 1] = v;
      }
    }

    for (let iy = 0; iy < NY; iy++) {
      for (let iz = 0; iz < NZ; iz++) {
        const a = iy * cols + iz;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        idx.push(a, d, b, a, c, d);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(idx);
    this.leftGeom = geom;

    const mesh = new THREE.Mesh(geom, this.fleshMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  _buildOuterDome() {
    // Watertight organic russet shell spanning top-left shoulder -> crown -> right belly -> base
    const cols = NZ + 1;
    const rows = SKIN_SEGMENTS;
    const pos = new Float32Array(cols * rows * 3);
    const uv = new Float32Array(cols * rows * 2);
    const idx = [];

    for (let ir = 0; ir < rows; ir++) {
      const v = ir / Math.max(1, rows - 1);
      for (let iz = 0; iz < cols; iz++) {
        const u = iz / NZ;
        const k = ir * cols + iz;
        pos[k * 3 + 2] = this.halfZ - u * BODY_DEPTH_MM;
        uv[k * 2] = u * 1.35;
        uv[k * 2 + 1] = v * 1.45;
      }
    }

    for (let ir = 0; ir < rows - 1; ir++) {
      for (let iz = 0; iz < cols - 1; iz++) {
        const a = ir * cols + iz;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        idx.push(a, c, d, a, d, b);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(idx);
    this.domeGeom = geom;

    const mesh = new THREE.Mesh(geom, this.skinMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    // Rounded rear end-cap closing z = rearZ
    const backCols = NU_TOP_BOT + 1;
    const bRows = NY + 1;
    const bPos = new Float32Array(backCols * bRows * 3);
    const bUv = new Float32Array(backCols * bRows * 2);
    const bIdx = [];
    for (let iy = 0; iy < bRows; iy++) {
      for (let ix = 0; ix < backCols; ix++) {
        const k = iy * backCols + ix;
        bPos[k * 3 + 2] = this.rearZ;
        bUv[k * 2] = ix / NU_TOP_BOT;
        bUv[k * 2 + 1] = iy / NY;
      }
    }
    for (let iy = 0; iy < NY; iy++) {
      for (let ix = 0; ix < NU_TOP_BOT; ix++) {
        const a = iy * backCols + ix;
        const b = a + 1;
        const c = a + backCols;
        const d = c + 1;
        bIdx.push(a, d, b, a, c, d);
      }
    }
    const bGeom = new THREE.BufferGeometry();
    bGeom.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    bGeom.setAttribute('uv', new THREE.BufferAttribute(bUv, 2));
    bGeom.setIndex(bIdx);
    this.backGeom = bGeom;

    const backMesh = new THREE.Mesh(bGeom, this.skinMat);
    backMesh.castShadow = true;
    this.group.add(backMesh);
  }

  _buildDroplets() {
    this.dropletCount = 34;
    const dropGeom = new THREE.IcosahedronGeometry(0.28, 1);
    const dropMat = new THREE.MeshPhysicalMaterial({
      color: 0xfff8dc,
      roughness: 0.05,
      metalness: 0.02,
      clearcoat: 0.92,
      transparent: true,
      opacity: 0.88
    });
    this.dropletInst = new THREE.InstancedMesh(dropGeom, dropMat, this.dropletCount);
    this.dropletInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.dropletInst);

    this.droplets = [];
    this._dummy = new THREE.Object3D();
    for (let i = 0; i < this.dropletCount; i++) {
      this.droplets.push({
        isStatic: i < 10,
        active: i < 10,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0.7 + (i % 4) * 0.25,
        life: 0
      });
    }
    this._placeStaticDroplets(0);
  }

  _placeStaticDroplets(wallX) {
    for (let i = 0; i < 10; i++) {
      const d = this.droplets[i];
      d.active = true;
      if (i < 5) {
        d.x = wallX + 2.2 + i * 4.2;
        d.y = 0.16;
        d.z = 14 - i * 5.8;
      } else {
        d.x = wallX + 0.14;
        d.y = 5 + (i - 5) * 7.4;
        d.z = 12 - (i - 5) * 5.2;
      }
      d.scale = 0.55 + (i % 3) * 0.22;
    }
    this._syncDropletMatrices();
  }

  spawnSliceBurst(tipXMm, tipYMm, count = 6) {
    let spawned = 0;
    for (let i = 10; i < this.dropletCount && spawned < count; i++) {
      const d = this.droplets[i];
      if (!d.active || d.life <= 0) {
        d.active = true;
        d.x = tipXMm - 0.3 + (Math.random() - 0.5) * 1.4;
        d.y = Math.max(1.0, tipYMm + (Math.random() - 0.3) * 2.5);
        d.z = (Math.random() - 0.5) * 22;
        d.vx = -6 - Math.random() * 14;
        d.vy = 6 + Math.random() * 16;
        d.vz = (Math.random() - 0.5) * 10;
        d.scale = 0.5 + Math.random() * 0.55;
        d.life = 1.6;
        spawned++;
      }
    }
  }

  updateDroplets(dt, physics) {
    let anyActive = false;
    if (physics.phase === 'cutting' && physics.vDownMmS > 12 && Math.random() < dt * 16) {
      this.spawnSliceBurst(physics.tipXMm, physics.tipYMm, 1);
    }

    for (let i = 10; i < this.dropletCount; i++) {
      const d = this.droplets[i];
      if (!d.active) continue;
      anyActive = true;
      d.life -= dt;
      d.vy -= 210 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y <= 0.18) {
        d.y = 0.18;
        d.vy = 0;
        d.vx *= 0.6;
        d.vz *= 0.6;
      }
      if (d.life <= 0) d.active = false;
    }
    this._syncDropletMatrices();
    return anyActive;
  }

  _syncDropletMatrices() {
    for (let i = 0; i < this.dropletCount; i++) {
      const d = this.droplets[i];
      if (!d.active) {
        this._dummy.position.set(0, -100, 0);
        this._dummy.scale.set(0.001, 0.001, 0.001);
      } else {
        this._dummy.position.set(d.x, d.y, d.z);
        const sy = d.y <= 0.25 ? d.scale * 0.45 : d.scale;
        this._dummy.scale.set(d.scale, sy, d.scale);
      }
      this._dummy.updateMatrix();
      this.dropletInst.setMatrixAt(i, this._dummy.matrix);
    }
    this.dropletInst.instanceMatrix.needsUpdate = true;
  }

  updateCutProfile(wallX, activePath, notchPath) {
    const path = activePath && activePath.length > 1 ? activePath : notchPath;
    const minCutY = path && path.length > 1 ? path[path.length - 1].y : POTATO_H_MM + 1;
    const span = Math.max(12, POTATO_W_MM - wallX);

    const frontPos = this.frontGeom.attributes.position;
    const leftPos = this.leftGeom.attributes.position;
    const domePos = this.domeGeom.attributes.position;
    const backPos = this.backGeom.attributes.position;

    const fCols = NU_TOP_BOT + 1;
    const lCols = NZ + 1;

    const getLeftCutXAtY = (y) => {
      const ko = path && y >= minCutY - 0.05 ? Math.max(0, samplePathXAt(path, y)) : 0;
      return wallX + ko;
    };

    const topArchAnchor = sampleOuterArchPoint(1, wallX, wallX, span);
    const topLeftX = Math.min(topArchAnchor.x - 1.2, getLeftCutXAtY(POTATO_H_MM));
    const botArchAnchor = sampleOuterArchPoint(0, wallX, wallX, span);
    const botLeftX = Math.min(botArchAnchor.x - 1.2, getLeftCutXAtY(0));

    // Rear Z taper parameters (shared identically across left, dome, and back caps so edges weld cleanly)
    const rearRoundAt = (uz) =>
      uz > 0.45 ? Math.sqrt(Math.max(0.08, 1 - Math.pow((uz - 0.45) / 0.55, 2))) : 1.0;
    const yScaleAt = (uz) => {
      const rr = rearRoundAt(uz);
      return uz > 0.45 ? 0.86 + 0.14 * rr : 1.0;
    };

    // 1. Update Front D Face, Left Cut Wall, and Rear Closing Cap
    const rearRr = rearRoundAt(1);
    const rearYs = yScaleAt(1);

    for (let iy = 0; iy <= NY; iy++) {
      const s = iy / NY;
      const yLeft = s * POTATO_H_MM;
      const arch = sampleOuterArchPoint(s, wallX, topLeftX, span);
      const xLeft = Math.min(arch.x - 1.2, getLeftCutXAtY(yLeft));

      for (let ix = 0; ix < fCols; ix++) {
        const u = ix / NU_TOP_BOT;
        const fx = xLeft + (arch.x - xLeft) * u;
        const fy =
          yLeft +
          (arch.y - yLeft) * u +
          Math.pow(s, 4) * Math.sin(u * Math.PI) * 0.45;
        const k = iy * fCols + ix;
        frontPos.setXYZ(k, fx, fy, this.halfZ);
      }

      for (let iz = 0; iz < lCols; iz++) {
        const uz = iz / NZ;
        const z = this.halfZ - uz * BODY_DEPTH_MM;
        const kl = iy * lCols + iz;
        leftPos.setXYZ(kl, xLeft, yLeft * yScaleAt(uz), z);
      }

      // Match back cap perimeter cleanly to outer dome rear edge (uz = 1)
      const relX = Math.max(0, arch.x - xLeft);
      const backRightX = xLeft + relX * rearRr;
      const backRightY = arch.y * rearYs;
      const backLeftY = yLeft * rearYs;
      for (let ix = 0; ix < fCols; ix++) {
        const u = ix / NU_TOP_BOT;
        const bx = xLeft + (backRightX - xLeft) * u;
        const by =
          backLeftY +
          (backRightY - backLeftY) * u +
          Math.pow(s, 4) * Math.sin(u * Math.PI) * 0.4 * rearRr;
        const kb = iy * fCols + ix;
        backPos.setXYZ(kb, bx, by, this.rearZ);
      }
    }

    // 2. Build Perimeter Loop: top-left -> top crown -> down right arch -> resting base -> bottom-left
    const outerSkinPts = [];
    for (let ix = 0; ix < NU_TOP_BOT; ix++) {
      const u = ix / NU_TOP_BOT;
      const archTop = sampleOuterArchPoint(1, wallX, topLeftX, span);
      outerSkinPts.push({
        x: topLeftX + (archTop.x - topLeftX) * u,
        y: POTATO_H_MM + (archTop.y - POTATO_H_MM) * u + Math.sin(u * Math.PI) * 0.45,
        anchorX: topLeftX,
        sNorm: (ix / NU_TOP_BOT) * 0.18
      });
    }
    for (let iy = NY; iy >= 0; iy--) {
      const s = iy / NY;
      const arch = sampleOuterArchPoint(s, wallX, topLeftX, span);
      const xLeft = Math.min(arch.x - 1.2, getLeftCutXAtY(s * POTATO_H_MM));
      outerSkinPts.push({
        x: arch.x,
        y: arch.y,
        anchorX: xLeft,
        sNorm: 0.18 + (1 - s) * 0.82
      });
    }

    // Populate watertight 3D outer russet dome surface along outerSkinPts
    for (let ir = 0; ir < outerSkinPts.length; ir++) {
      const pt = outerSkinPts[ir];
      const relX = Math.max(0, pt.x - pt.anchorX);
      const relH = Math.max(0, Math.min(1.06, pt.y / POTATO_H_MM));
      const xRamp = Math.min(1, relX / (span * 0.28));
      const hBell = Math.sin(Math.min(1, relH) * Math.PI * 0.88);

      for (let iz = 0; iz < lCols; iz++) {
        const uz = iz / NZ;
        const z = this.halfZ - uz * BODY_DEPTH_MM;
        const swell = Math.sin(uz * Math.PI * 0.88);
        const rr = rearRoundAt(uz);
        const ys = yScaleAt(uz);

        const organic = sampleOrganicDisplacement(pt.sNorm, uz) * xRamp;
        const dxOut =
          relX * rr +
          swell * 7.2 * xRamp * Math.pow(hBell, 0.55);
        const dySwell =
          swell * 2.1 * xRamp * Math.sin(Math.min(1, relH) * Math.PI);

        const sx = pt.anchorX + dxOut + organic * 0.85;
        const sy = pt.y <= 0.001 ? 0 : Math.max(0, pt.y * ys + dySwell + organic * 0.3);

        const k = ir * lCols + iz;
        domePos.setXYZ(k, sx, sy, z);
      }
    }

    // 3. Build Ordered Front Perimeter Loop for 0.95mm 3D Russet Skin Crust Rim
    const perim = [];
    for (let ix = 1; ix < outerSkinPts.length; ix++) {
      perim.push({ x: outerSkinPts[ix].x, y: outerSkinPts[ix].y });
    }
    for (let ix = NU_TOP_BOT - 1; ix >= 1; ix--) {
      const u = ix / NU_TOP_BOT;
      perim.push({
        x: botLeftX + (botArchAnchor.x - botLeftX) * u,
        y: 0
      });
    }

    const rimPos = this.skinRimGeom.attributes.position;
    const count = Math.min(this.skinRimRows, perim.length);
    for (let ir = 0; ir < count; ir++) {
      const cur = perim[ir];
      const prev = perim[Math.max(0, ir - 1)];
      const next = perim[Math.min(count - 1, ir + 1)];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      // Clockwise perimeter inward normal
      const inX = ty / len;
      const inY = -tx / len;

      const innerX = Math.max(wallX, cur.x + inX * this.skinThickMm);
      const innerY = Math.max(0.04, Math.min(POTATO_H_MM + 0.6, cur.y + inY * this.skinThickMm));

      rimPos.setXYZ(ir * 2, innerX, innerY, this.halfZ + 0.03);
      rimPos.setXYZ(ir * 2 + 1, cur.x, cur.y, this.halfZ + 0.12);
    }

    frontPos.needsUpdate = true;
    rimPos.needsUpdate = true;
    leftPos.needsUpdate = true;
    domePos.needsUpdate = true;
    backPos.needsUpdate = true;

    this.frontGeom.computeVertexNormals();
    this.skinRimGeom.computeVertexNormals();
    this.leftGeom.computeVertexNormals();
    this.domeGeom.computeVertexNormals();
    this.backGeom.computeVertexNormals();

    if (!activePath && !notchPath) {
      this._placeStaticDroplets(wallX);
    }
  }
}
