import * as THREE from 'three';
import { POTATO_H_MM, POTATO_W_MM } from '../constants/grinds.js';

import { sample, worldX, FRONT_LIMIT } from '../physics/SurfaceProfile.js';

const NY = 60;
const NZ = 32;
const NU_FRONT = 18;
const NU_TOP = 14;
const BODY_DEPTH_MM = 52;
const X_SHOULDER = 24.5; // Fixed world X where flat top/bottom tangent-join the plump right ovoid nose

/**
 * Fixed world-space potato cross-section contour (100% independent of wallX or cutPath).
 * phi = 0 -> bottom board tangent (X_SHOULDER, 0)
 * phi = pi/2 -> plump right nose (~55.3, 23)
 * phi = pi -> top crown tangent (X_SHOULDER, POTATO_H_MM)
 */
export function sampleFixedOuterPoint(phi) {
  const sinP = Math.sin(phi);
  const cosP = Math.cos(phi);
  const y = 0.5 * POTATO_H_MM * (1 - cosP);
  const x = X_SHOULDER + 30.8 * Math.pow(Math.max(0, sinP), 0.88) * (1 + 0.08 * cosP);
  return { x, y };
}

function rearRoundAt(uz) {
  return uz > 0.45 ? Math.sqrt(Math.max(0.08, 1 - Math.pow((uz - 0.45) / 0.55, 2))) : 1.0;
}

function yScaleAt(uz) {
  const rr = rearRoundAt(uz);
  return uz > 0.45 ? 0.88 + 0.12 * rr : 1.0;
}

function sampleOrganicDisplacement(phiNorm, uz) {
  if (uz < 0.07) return 0; // Keep front D cut rim clean and razor crisp
  const envelope = Math.sin(Math.min(1, uz) * Math.PI) * Math.sin(phiNorm * Math.PI);
  const wave =
    Math.sin(phiNorm * 7.8 + uz * 4.4) * 0.55 +
    Math.cos(phiNorm * 13.0 - uz * 3.1) * 0.34;

  // Three subtle oval potato-eye dimples on the fixed right russet flank
  const d1 = Math.hypot((phiNorm - 0.45) / 0.11, (uz - 0.34) / 0.13);
  const d2 = Math.hypot((phiNorm - 0.65) / 0.10, (uz - 0.54) / 0.13);
  const d3 = Math.hypot((phiNorm - 0.52) / 0.09, (uz - 0.72) / 0.12);
  const dimple =
    (d1 < 1 ? -1.0 * (1 - d1 * d1) : 0) +
    (d2 < 1 ? -0.92 * (1 - d2 * d2) : 0) +
    (d3 < 1 ? -0.82 * (1 - d3 * d3) : 0);

  return envelope * wave + dimple * Math.sin(phiNorm * Math.PI);
}

export class PotatoMesh {
  constructor(fleshMaps, skinMaps) {
    this.group = new THREE.Group();
    // Show the exposed seam even when the attached slice springs back.
    this.seam = new THREE.Line(new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x996428, transparent: true, opacity: 0.85 }));
    this.seam.visible = false;
    this.seam.frustumCulled = false;
    this.group.add(this.seam);
    this.halfZ = 18;
    this.rearZ = this.halfZ - BODY_DEPTH_MM;
    this.skinThickMm = 0.95;

    // Precompute immutable row Y and right-outer X coordinates in world space
    this.rowPhi = new Float32Array(NY + 1);
    this.rowY = new Float32Array(NY + 1);
    this.rowRightX = new Float32Array(NY + 1);
    for (let iy = 0; iy <= NY; iy++) {
      const phi = (iy / NY) * Math.PI;
      const pt = sampleFixedOuterPoint(phi);
      this.rowPhi[iy] = phi;
      this.rowY[iy] = pt.y;
      this.rowRightX[iy] = pt.x;
    }

    // Moist, dense raw potato flesh (clearcoat starch sheen, zero crumbly noise)
    this.fleshMat = new THREE.MeshPhysicalMaterial({
      map: fleshMaps.map,
      normalMap: fleshMaps.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughness: 0.22,
      metalness: 0.0,
      clearcoat: 0.62,
      clearcoatRoughness: 0.11,
      sheen: 0.22,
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

    // Static, world-anchored meshes (NEVER mutated during slicing!)
    this._buildStaticRightDome();
    this._buildStaticRightSkinRim();

    // Locally left-clipped meshes with strict world-space planar UVs
    this._buildFrontFace();
    this._buildTopAndBottomSkinRims();
    this._buildTopSkinCap();
    this._buildLeftWall();
    this._buildBackCap();

    this.updateCutProfile(0, null, null);
  }

  _buildStaticRightDome() {
    // 100% immutable right russet ovoid shell (phi = pi -> 0, x >= X_SHOULDER)
    const cols = NZ + 1;
    const rows = NY + 1;
    const pos = new Float32Array(cols * rows * 3);
    const uv = new Float32Array(cols * rows * 2);
    const idx = [];

    for (let ir = 0; ir < rows; ir++) {
      // Trace top (phi = pi) down to bottom (phi = 0) for outward-facing winding
      const iy = NY - ir;
      const phi = this.rowPhi[iy];
      const phiNorm = phi / Math.PI;
      const sinP = Math.sin(phi);
      const baseX = this.rowRightX[iy];
      const baseY = this.rowY[iy];
      const relX = Math.max(0, baseX - X_SHOULDER);

      for (let iz = 0; iz < cols; iz++) {
        const uz = iz / NZ;
        const z = this.halfZ - uz * BODY_DEPTH_MM;
        const swell = Math.sin(uz * Math.PI * 0.88);
        const rr = rearRoundAt(uz);
        const ys = yScaleAt(uz);
        const organic = sampleOrganicDisplacement(phiNorm, uz);

        const sx =
          X_SHOULDER +
          relX * rr +
          swell * 6.8 * Math.pow(Math.max(0, sinP), 0.72) +
          organic * 0.85;
        const sy =
          iy === 0
            ? 0
            : Math.max(0, baseY * ys + swell * 1.8 * sinP + organic * 0.25);

        const k = ir * cols + iz;
        pos[k * 3 + 0] = sx;
        pos[k * 3 + 1] = sy;
        pos[k * 3 + 2] = z;
        uv[k * 2 + 0] = uz * 1.35;
        uv[k * 2 + 1] = (ir / NY) * 1.45;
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
    geom.computeVertexNormals();
    this.staticDomeGeom = geom;

    const mesh = new THREE.Mesh(geom, this.skinMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  _buildStaticRightSkinRim() {
    // 100% immutable 0.95mm 3D russet skin peel rim along the curved right front edge (phi = pi -> 0)
    const rows = NY + 1;
    const pos = new Float32Array(rows * 2 * 3);
    const uv = new Float32Array(rows * 2 * 2);
    const idx = [];

    for (let ir = 0; ir < rows; ir++) {
      const iy = NY - ir;
      const curX = this.rowRightX[iy];
      const curY = this.rowY[iy];
      const prevIy = Math.min(NY, iy + 1);
      const nextIy = Math.max(0, iy - 1);
      const tx = this.rowRightX[nextIy] - this.rowRightX[prevIy];
      const ty = this.rowY[nextIy] - this.rowY[prevIy];
      const len = Math.hypot(tx, ty) || 1;
      // Clockwise perimeter inward normal
      const inX = ty / len;
      const inY = -tx / len;

      const innerX = curX + inX * this.skinThickMm;
      const innerY = Math.max(0.02, Math.min(POTATO_H_MM - 0.02, curY + inY * this.skinThickMm));

      pos[ir * 6 + 0] = innerX;
      pos[ir * 6 + 1] = innerY;
      pos[ir * 6 + 2] = this.halfZ + 0.03;

      pos[ir * 6 + 3] = curX;
      pos[ir * 6 + 4] = curY;
      pos[ir * 6 + 5] = this.halfZ + 0.12;

      const v = (ir / NY) * 2.0;
      uv[ir * 4 + 0] = 0.0;
      uv[ir * 4 + 1] = v;
      uv[ir * 4 + 2] = 0.45;
      uv[ir * 4 + 3] = v;
    }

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
    geom.computeVertexNormals();

    const mesh = new THREE.Mesh(geom, this.skinMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  _buildFrontFace() {
    const cols = NU_FRONT + 1;
    const rows = NY + 1;
    const pos = new Float32Array(cols * rows * 3);
    const norm = new Float32Array(cols * rows * 3);
    const uv = new Float32Array(cols * rows * 2);
    const idx = [];

    for (let iy = 0; iy < rows; iy++) {
      for (let ix = 0; ix < cols; ix++) {
        const k = iy * cols + ix;
        pos[k * 3 + 2] = this.halfZ;
        // Exact +Z normal on the flat sliced face — zero shading wobble
        norm[k * 3 + 0] = 0;
        norm[k * 3 + 1] = 0;
        norm[k * 3 + 2] = 1;
      }
    }

    for (let iy = 0; iy < NY; iy++) {
      for (let ix = 0; ix < NU_FRONT; ix++) {
        const a = iy * cols + ix;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        idx.push(a, b, d, a, d, c);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geom.setIndex(idx);
    this.frontGeom = geom;

    const mesh = new THREE.Mesh(geom, this.fleshMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  _buildTopAndBottomSkinRims() {
    // Two trimmed world-UV strips: top edge (xTopLeft..X_SHOULDER) and bottom edge (xBotLeft..X_SHOULDER)
    const makeStrip = () => {
      const pos = new Float32Array(4 * 3);
      const norm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
      const uv = new Float32Array(4 * 2);
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geom.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
      geom.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geom.setIndex([0, 1, 2, 0, 2, 3]);
      const mesh = new THREE.Mesh(geom, this.skinMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return geom;
    };
    this.topRimGeom = makeStrip();
    this.botRimGeom = makeStrip();
  }

  _buildTopSkinCap() {
    // Top horizontal russet skin cap spanning x in [xTopLeft, X_SHOULDER], welded to staticRightDome at X_SHOULDER
    const cols = NZ + 1;
    const rows = NU_TOP + 1;
    const pos = new Float32Array(cols * rows * 3);
    const uv = new Float32Array(cols * rows * 2);
    const idx = [];

    for (let ix = 0; ix < rows; ix++) {
      for (let iz = 0; iz < cols; iz++) {
        const uz = iz / NZ;
        const k = ix * cols + iz;
        pos[k * 3 + 2] = this.halfZ - uz * BODY_DEPTH_MM;
        uv[k * 2 + 0] = uz * 1.35;
      }
    }

    for (let ix = 0; ix < rows - 1; ix++) {
      for (let iz = 0; iz < cols - 1; iz++) {
        const a = ix * cols + iz;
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
    this.topCapGeom = geom;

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
      const yNorm = this.rowY[iy] / POTATO_H_MM;
      for (let iz = 0; iz < cols; iz++) {
        const uz = iz / NZ;
        const k = iy * cols + iz;
        pos[k * 3 + 2] = this.halfZ - uz * BODY_DEPTH_MM;
        uv[k * 2 + 0] = uz;
        uv[k * 2 + 1] = yNorm;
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

  _buildBackCap() {
    const cols = NU_FRONT + 1;
    const rows = NY + 1;
    const pos = new Float32Array(cols * rows * 3);
    const uv = new Float32Array(cols * rows * 2);
    const idx = [];

    for (let iy = 0; iy < rows; iy++) {
      for (let ix = 0; ix < cols; ix++) {
        const k = iy * cols + ix;
        pos[k * 3 + 2] = this.rearZ;
      }
    }

    for (let iy = 0; iy < NY; iy++) {
      for (let ix = 0; ix < NU_FRONT; ix++) {
        const a = iy * cols + ix;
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
    this.backGeom = geom;

    const mesh = new THREE.Mesh(geom, this.skinMat);
    mesh.castShadow = true;
    this.group.add(mesh);
  }

  updateCutProfile(wallX, activePath, notchPath, surface = null, showSeam = false) {
    const path = activePath && activePath.length > 1 ? activePath : notchPath;
    const minCutY = path && path.length > 1 ? path[path.length - 1].y : POTATO_H_MM + 1;

    const frontPos = this.frontGeom.attributes.position;
    const frontUv = this.frontGeom.attributes.uv;
    const leftPos = this.leftGeom.attributes.position;
    const backPos = this.backGeom.attributes.position;
    const backUv = this.backGeom.attributes.uv;

    const fCols = NU_FRONT + 1;
    const lCols = NZ + 1;

    const getLeftCutXAtY = (y) => {
      const x = y >= minCutY ? worldX(path, y, wallX) : sample(surface, y, 'x', wallX);
      return Math.min(FRONT_LIMIT, x);
    };

    this.seam.visible = showSeam && !!activePath && activePath.length > 1;
    if (this.seam.visible) {
      const geometry = this.seam.geometry;
      const count = activePath.length;
      if (!geometry.attributes.position || geometry.attributes.position.count < count) {
        geometry.dispose();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * count), 3));
      }
      activePath.forEach((p, i) => {
        geometry.attributes.position.setXYZ(i, (p.base ?? wallX) + p.x, p.y, this.halfZ + 0.16);
      });
      geometry.attributes.position.needsUpdate = true;
      geometry.setDrawRange(0, count);
    }

    const topLeftX = getLeftCutXAtY(POTATO_H_MM);
    const botLeftX = getLeftCutXAtY(0);

    const rearRr = rearRoundAt(1);
    const rearYs = yScaleAt(1);

    // 1. Update Front Cut Face (strict world-space planar UV), Left Wall, and Rear Cap
    for (let iy = 0; iy <= NY; iy++) {
      const y = this.rowY[iy];
      const rightX = this.rowRightX[iy]; // 100% immutable world X!
      const xLeft = Math.min(rightX - 1.0, getLeftCutXAtY(y));

      for (let ix = 0; ix < fCols; ix++) {
        const u = ix / NU_FRONT;
        const fx = xLeft + (rightX - xLeft) * u;
        const k = iy * fCols + ix;
        frontPos.setXYZ(k, fx, y, this.halfZ);
        // World-space planar UV locks every starch grain & vascular ring pixel immobile in world space
        frontUv.setXY(k, fx / POTATO_W_MM, y / POTATO_H_MM);
      }

      for (let iz = 0; iz < lCols; iz++) {
        const uz = iz / NZ;
        const z = this.halfZ - uz * BODY_DEPTH_MM;
        const kl = iy * lCols + iz;
        leftPos.setXYZ(kl, xLeft, y * yScaleAt(uz), z);
      }

      const relRight = Math.max(0, rightX - X_SHOULDER);
      const backRightX = X_SHOULDER + relRight * rearRr;
      const backY = y * rearYs;
      for (let ix = 0; ix < fCols; ix++) {
        const u = ix / NU_FRONT;
        const bx = xLeft + (backRightX - xLeft) * u;
        const kb = iy * fCols + ix;
        backPos.setXYZ(kb, bx, backY, this.rearZ);
        backUv.setXY(kb, bx / POTATO_W_MM, backY / POTATO_H_MM);
      }
    }

    // 2. Update Top Russet Skin Cap (right edge strictly welded to immutable X_SHOULDER)
    const topPos = this.topCapGeom.attributes.position;
    const topUv = this.topCapGeom.attributes.uv;
    for (let ix = 0; ix <= NU_TOP; ix++) {
      const u = ix / NU_TOP;
      const x = topLeftX + (X_SHOULDER - topLeftX) * u;
      for (let iz = 0; iz < lCols; iz++) {
        const uz = iz / NZ;
        const z = this.halfZ - uz * BODY_DEPTH_MM;
        const yTop = POTATO_H_MM * yScaleAt(uz);
        const k = ix * lCols + iz;
        topPos.setXYZ(k, x, yTop, z);
        topUv.setXY(k, uz * 1.35, (x / POTATO_W_MM) * 1.45);
      }
    }

    // 3. Update Top & Bottom Trimmed Horizontal Skin Rims (world-space UVs so peel never slides)
    const tPos = this.topRimGeom.attributes.position;
    const tUv = this.topRimGeom.attributes.uv;
    const zIn = this.halfZ + 0.03;
    const zOut = this.halfZ + 0.12;
    tPos.setXYZ(0, topLeftX, POTATO_H_MM - this.skinThickMm, zIn);
    tPos.setXYZ(1, X_SHOULDER, POTATO_H_MM - this.skinThickMm, zIn);
    tPos.setXYZ(2, X_SHOULDER, POTATO_H_MM, zOut);
    tPos.setXYZ(3, topLeftX, POTATO_H_MM, zOut);
    tUv.setXY(0, 0.0, (topLeftX / POTATO_W_MM) * 2.0);
    tUv.setXY(1, 0.0, (X_SHOULDER / POTATO_W_MM) * 2.0);
    tUv.setXY(2, 0.45, (X_SHOULDER / POTATO_W_MM) * 2.0);
    tUv.setXY(3, 0.45, (topLeftX / POTATO_W_MM) * 2.0);

    const bPos = this.botRimGeom.attributes.position;
    const bUv = this.botRimGeom.attributes.uv;
    bPos.setXYZ(0, botLeftX, 0, zOut);
    bPos.setXYZ(1, X_SHOULDER, 0, zOut);
    bPos.setXYZ(2, X_SHOULDER, this.skinThickMm, zIn);
    bPos.setXYZ(3, botLeftX, this.skinThickMm, zIn);
    bUv.setXY(0, 0.45, (botLeftX / POTATO_W_MM) * 2.0);
    bUv.setXY(1, 0.45, (X_SHOULDER / POTATO_W_MM) * 2.0);
    bUv.setXY(2, 0.0, (X_SHOULDER / POTATO_W_MM) * 2.0);
    bUv.setXY(3, 0.0, (botLeftX / POTATO_W_MM) * 2.0);

    frontPos.needsUpdate = true;
    frontUv.needsUpdate = true;
    topPos.needsUpdate = true;
    topUv.needsUpdate = true;
    tPos.needsUpdate = true;
    tUv.needsUpdate = true;
    bPos.needsUpdate = true;
    bUv.needsUpdate = true;
    leftPos.needsUpdate = true;
    backPos.needsUpdate = true;
    backUv.needsUpdate = true;

    this.topCapGeom.computeVertexNormals();
    this.leftGeom.computeVertexNormals();
    this.backGeom.computeVertexNormals();
    // Refresh bounds after editing vertices in place, including after a refill.
    for (const geom of [this.frontGeom, this.leftGeom, this.backGeom,
      this.topCapGeom, this.topRimGeom, this.botRimGeom]) {
      geom.computeBoundingSphere();
    }
  }
}
