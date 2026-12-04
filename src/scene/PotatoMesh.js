import * as THREE from 'three';
import { POTATO_H_MM, POTATO_W_MM, POTATO_DEPTH_MM } from '../constants/grinds.js';

const NY = 48;
const NZ = 28;
const NU_TOP_BOT = 16;

function sampleDomeProfile(t) {
  // Plump rounded ovoid profile: stable resting base -> broad curved right belly -> rounded upper shoulder
  const base = 0.36;
  const topShoulder = 0.42;
  const baseLerp = base + (topShoulder - base) * t;
  const arch = Math.pow(Math.sin(Math.pow(t, 0.88) * Math.PI), 0.72);
  return Math.min(1.0, baseLerp + 0.64 * arch);
}

function getOuterRightX(yMm, wallX) {
  const t = Math.max(0, Math.min(1, yMm / POTATO_H_MM));
  const span = Math.max(10, POTATO_W_MM - wallX);
  return wallX + span * sampleDomeProfile(t);
}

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

function sampleOrganicDisplacement(yMm, uz) {
  if (uz < 0.06) return 0; // Keep front D cut plane flat and razor crisp
  const envelope = Math.sin(Math.min(1, uz) * Math.PI);
  const wave =
    Math.sin(yMm * 0.19 + uz * 4.6) * 0.65 +
    Math.cos(yMm * 0.34 - uz * 3.1) * 0.42;

  // Two subtle potato eye dimples on the right skin dome
  const d1 = Math.hypot((yMm - 31) / 4.2, (uz - 0.38) / 0.14);
  const d2 = Math.hypot((yMm - 17) / 4.0, (uz - 0.56) / 0.14);
  const dimple = (d1 < 1 ? -1.1 * (1 - d1 * d1) : 0) + (d2 < 1 ? -1.0 * (1 - d2 * d2) : 0);

  return envelope * wave + dimple;
}

export class PotatoMesh {
  constructor(fleshMaps, skinMaps) {
    this.group = new THREE.Group();
    this.halfZ = POTATO_DEPTH_MM * 0.5;
    this.skinThickMm = 0.58;

    this.fleshMat = new THREE.MeshPhysicalMaterial({
      map: fleshMaps.map,
      normalMap: fleshMaps.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.30,
      metalness: 0.0,
      clearcoat: 0.46,
      clearcoatRoughness: 0.16,
      color: 0xffffff
    });

    this.skinMat = new THREE.MeshStandardMaterial({
      map: skinMaps.map,
      bumpMap: skinMaps.bumpMap,
      bumpScale: 0.45,
      roughness: 0.84,
      metalness: 0.0,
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
    // True 3D 0.58mm russet skin crust wrapping outer top, right curve, and bottom of front D face
    // Trace perimeter from (top-left) -> (top-right) -> down right curve -> (bottom-left)
    const rimPointsCount = (NU_TOP_BOT - 1) + (NY + 1) + (NU_TOP_BOT - 1);
    const cols = 2; // inner edge (flesh boundary) & outer skin edge
    const rows = rimPointsCount;
    const pos = new Float32Array(rows * cols * 3);
    const uv = new Float32Array(rows * cols * 2);
    const idx = [];

    for (let ir = 0; ir < rows; ir++) {
      const v = ir / Math.max(1, rows - 1);
      for (let ic = 0; ic < cols; ic++) {
        const k = ir * cols + ic;
        pos[k * 3 + 2] = this.halfZ + (ic === 1 ? 0.04 : 0.02);
        uv[k * 2] = ic;
        uv[k * 2 + 1] = v * 2;
      }
    }

    for (let ir = 0; ir < rows - 1; ir++) {
      const a = ir * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      idx.push(a, b, d, a, d, c);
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
        const z = this.halfZ - u * POTATO_DEPTH_MM;
        pos[k * 3 + 2] = z;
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
        const z = this.halfZ - u * POTATO_DEPTH_MM;
        pos[k * 3 + 2] = z;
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

    const backCols = NU_TOP_BOT + 1;
    const bPos = new Float32Array(backCols * rows * 3);
    const bUv = new Float32Array(backCols * rows * 2);
    const bIdx = [];
    for (let iy = 0; iy < rows; iy++) {
      for (let ix = 0; ix < backCols; ix++) {
        const k = iy * backCols + ix;
        bPos[k * 3 + 2] = -this.halfZ;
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
      roughness: 0.06,
      metalness: 0.02,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.86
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
        d.x = wallX + 2 + i * 4.5;
        d.y = 0.16;
        d.z = 16 - i * 6.5;
      } else {
        d.x = wallX + 0.12;
        d.y = 5 + (i - 5) * 7.5;
        d.z = 14 - (i - 5) * 6;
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
        d.z = (Math.random() - 0.5) * 26;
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

    const frontPos = this.frontGeom.attributes.position;
    const leftPos = this.leftGeom.attributes.position;
    const domePos = this.domeGeom.attributes.position;
    const backPos = this.backGeom.attributes.position;

    const fCols = NU_TOP_BOT + 1;
    const lCols = NZ + 1;

    const topLeftX = (() => {
      const rTop = getOuterRightX(POTATO_H_MM, wallX);
      const ko = path && POTATO_H_MM >= minCutY - 0.05 ? Math.max(0, samplePathXAt(path, POTATO_H_MM)) : 0;
      return Math.min(rTop - 1.5, wallX + ko);
    })();
    const botLeftX = (() => {
      const rBot = getOuterRightX(0, wallX);
      const ko = path && 0 >= minCutY - 0.05 ? Math.max(0, samplePathXAt(path, 0)) : 0;
      return Math.min(rBot - 1.5, wallX + ko);
    })();

    for (let iy = 0; iy <= NY; iy++) {
      const y = (iy / NY) * POTATO_H_MM;
      const rightX = getOuterRightX(y, wallX);

      let kerfOffset = 0;
      if (path && y >= minCutY - 0.05) {
        kerfOffset = Math.max(0, samplePathXAt(path, y));
      }
      const xLeft = Math.min(rightX - 1.5, wallX + kerfOffset);

      for (let ix = 0; ix < fCols; ix++) {
        const u = ix / NU_TOP_BOT;
        const k = iy * fCols + ix;
        frontPos.setXYZ(k, xLeft + (rightX - xLeft) * u, y, this.halfZ);
      }

      for (let iz = 0; iz < lCols; iz++) {
        const uz = iz / NZ;
        const z = this.halfZ - uz * POTATO_DEPTH_MM;
        const midSwell = Math.sin(uz * Math.PI) * 5.2 * (1 - Math.abs(y / POTATO_H_MM - 0.5) * 0.8);
        const rearCurve = uz > 0.60 ? Math.pow((uz - 0.60) / 0.40, 2) * 0.24 : 0;
        const organic = sampleOrganicDisplacement(y, uz);
        const domeX = xLeft + (rightX - xLeft) * (1 - rearCurve) + midSwell + organic;
        const domeY = y * (1 - rearCurve * 0.08) + Math.sin(uz * Math.PI) * (y > POTATO_H_MM * 0.78 ? 1.8 : 0);
        const kl = iy * lCols + iz;
        leftPos.setXYZ(kl, xLeft, y, z);
        domePos.setXYZ(kl, domeX, domeY, z);
      }

      const rearRightX = xLeft + (rightX - xLeft) * 0.76;
      const rearY = y * (1 - 0.24 * 0.08);
      for (let ix = 0; ix < fCols; ix++) {
        const u = ix / NU_TOP_BOT;
        const kb = iy * fCols + ix;
        backPos.setXYZ(kb, xLeft + (rearRightX - xLeft) * u, rearY, -this.halfZ);
      }
    }

    // Update 3D 0.58mm russet skin crust rim tracing top -> right dome -> bottom
    const rimPos = this.skinRimGeom.attributes.position;
    let rIdx = 0;
    const topRightX = getOuterRightX(POTATO_H_MM, wallX);
    const botRightX = getOuterRightX(0, wallX);

    // Top shoulder (left -> right)
    for (let ix = 1; ix < NU_TOP_BOT; ix++) {
      const u = ix / NU_TOP_BOT;
      const x = topLeftX + (topRightX - topLeftX) * u;
      rimPos.setXYZ(rIdx * 2, x, POTATO_H_MM - this.skinThickMm, this.halfZ + 0.03);
      rimPos.setXYZ(rIdx * 2 + 1, x, POTATO_H_MM, this.halfZ + 0.05);
      rIdx++;
    }
    // Right curved dome (top -> bottom)
    for (let iy = NY; iy >= 0; iy--) {
      const y = (iy / NY) * POTATO_H_MM;
      const rx = getOuterRightX(y, wallX);
      const t = iy / NY;
      const nx = 0.85;
      const ny = (t - 0.5) * 0.75;
      const inv = 1 / Math.hypot(nx, ny);
      rimPos.setXYZ(rIdx * 2, rx - nx * inv * this.skinThickMm, y - ny * inv * this.skinThickMm, this.halfZ + 0.03);
      rimPos.setXYZ(rIdx * 2 + 1, rx, y, this.halfZ + 0.05);
      rIdx++;
    }
    // Bottom contact base (right -> left)
    for (let ix = NU_TOP_BOT - 1; ix >= 1; ix--) {
      const u = ix / NU_TOP_BOT;
      const x = botLeftX + (botRightX - botLeftX) * u;
      rimPos.setXYZ(rIdx * 2, x, this.skinThickMm, this.halfZ + 0.03);
      rimPos.setXYZ(rIdx * 2 + 1, x, 0, this.halfZ + 0.05);
      rIdx++;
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
