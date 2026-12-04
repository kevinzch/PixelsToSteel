import * as THREE from 'three';
import {
  POTATO_H_MM,
  POTATO_DEPTH_MM,
  BLADE_H_MM,
  GRIND_DEFS,
  getProfileWidthsAtHeight
} from '../constants/grinds.js';

const RIBBON_ROWS = 28;

function samplePathXAt(path, yMm) {
  if (!path || path.length === 0) return 0.5;
  const topPt = path[0];
  const botPt = path[path.length - 1];
  if (yMm >= topPt.y) return topPt.x;
  if (yMm <= botPt.y) return botPt.x;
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

function buildRibbonGeometry(rows, depthMm) {
  const geom = new THREE.BufferGeometry();
  const halfZ = depthMm * 0.5;
  const vertsPerSlice = 4;
  const totalVerts = (rows + 1) * vertsPerSlice;
  const pos = new Float32Array(totalVerts * 3);
  const idx = [];

  for (let iy = 0; iy <= rows; iy++) {
    const base = iy * vertsPerSlice;
    pos[base * 3 + 2] = halfZ;
    pos[(base + 1) * 3 + 2] = halfZ;
    pos[(base + 2) * 3 + 2] = -halfZ;
    pos[(base + 3) * 3 + 2] = -halfZ;
  }

  for (let iy = 0; iy < rows; iy++) {
    const r0 = iy * vertsPerSlice;
    const r1 = (iy + 1) * vertsPerSlice;
    idx.push(r0 + 0, r0 + 1, r1 + 1, r0 + 0, r1 + 1, r1 + 0);
    idx.push(r0 + 1, r0 + 2, r1 + 2, r0 + 1, r1 + 2, r1 + 1);
    idx.push(r0 + 2, r0 + 3, r1 + 3, r0 + 2, r1 + 3, r1 + 2);
    idx.push(r0 + 3, r0 + 0, r1 + 0, r0 + 3, r1 + 0, r1 + 3);
  }
  idx.push(0, 3, 2, 0, 2, 1);
  const top = rows * vertsPerSlice;
  idx.push(top + 0, top + 1, top + 2, top + 0, top + 2, top + 3);

  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setIndex(idx);
  return geom;
}

export class SliceRibbonManager {
  constructor(parentGroup) {
    this.parentGroup = parentGroup;
    this.activeMaterial = this._createSliceMaterial(1.0);
    this.activeGeom = buildRibbonGeometry(RIBBON_ROWS, POTATO_DEPTH_MM - 0.8);
    this.activeMesh = new THREE.Mesh(this.activeGeom, this.activeMaterial);
    this.activeMesh.castShadow = true;
    this.activeMesh.receiveShadow = true;
    this.activeMesh.visible = false;
    this.parentGroup.add(this.activeMesh);

    this.fallingState = null;
    this.restingSlices = [];
  }

  _createSliceMaterial(thicknessMm) {
    const isUltraThin = thicknessMm <= 0.55;
    const isThin = thicknessMm <= 1.2;
    return new THREE.MeshPhysicalMaterial({
      color: isUltraThin ? 0xfff8d6 : 0xf7e6aa,
      emissive: isUltraThin ? 0xfbe59c : isThin ? 0xf3d778 : 0x000000,
      emissiveIntensity: isUltraThin ? 0.16 : isThin ? 0.06 : 0.0,
      roughness: 0.24,
      metalness: 0.0,
      clearcoat: 0.30,
      clearcoatRoughness: 0.18,
      transparent: isUltraThin || isThin,
      opacity: isUltraThin ? 0.80 : isThin ? 0.92 : 1.0
    });
  }

  _populateRibbon(geom, wallX, path, yBottom, yTop, tipYMm, grindId) {
    const pos = geom.attributes.position;
    const spanY = Math.max(0.5, yTop - yBottom);
    const halfZ = (POTATO_DEPTH_MM - 0.8) * 0.5;
    const cfg = (GRIND_DEFS[grindId] || GRIND_DEFS.flat).physics;

    for (let iy = 0; iy <= RIBBON_ROWS; iy++) {
      const u = iy / RIBBON_ROWS;
      const y = yBottom + u * spanY;
      const thick = Math.max(0.12, samplePathXAt(path, y));
      const aboveTip = Math.max(0, y - tipYMm);

      let bevelPush = 0;
      if (aboveTip <= BLADE_H_MM) {
        const leftW = getProfileWidthsAtHeight(aboveTip, grindId).leftW;
        bevelPush = Math.max(0, leftW) * 1.15;
      }

      // Shinogi ridge kick for Wide-Bevel above 14.4 mm
      const shinogiKick =
        grindId === 'widebevel' && aboveTip > BLADE_H_MM * 0.38
          ? Math.min(3.4, (aboveTip - BLADE_H_MM * 0.38) * 0.22)
          : 0;

      // Outward curl scales by grind food-release profile
      const baseCurl = Math.pow(Math.max(0, aboveTip / POTATO_H_MM), 1.45) * (thick < 1.0 ? 5.2 : 2.2);
      const curlLeft = baseCurl * cfg.curlScale + shinogiKick;

      const xRight = wallX + thick - bevelPush - curlLeft;
      const xLeft = xRight - thick;

      const base = iy * 4;
      pos.setXYZ(base + 0, xLeft, y, halfZ);
      pos.setXYZ(base + 1, xRight, y, halfZ);
      pos.setXYZ(base + 2, xRight, y, -halfZ);
      pos.setXYZ(base + 3, xLeft, y, -halfZ);
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();
  }

  updateActiveCut(wallX, cutPath, tipYMm, avgThicknessMm, grindId = 'flat') {
    if (!cutPath || cutPath.length < 2) {
      this.activeMesh.visible = false;
      return;
    }
    this.activeMesh.visible = true;
    this.activeMesh.position.set(0, 0, 0);
    this.activeMesh.rotation.set(0, 0, 0);

    const ultraThin = avgThicknessMm <= 0.55;
    const thin = avgThicknessMm <= 1.2;
    this.activeMaterial.emissive.setHex(ultraThin ? 0xfbe59c : thin ? 0xf3d778 : 0x000000);
    this.activeMaterial.emissiveIntensity = ultraThin ? 0.16 : thin ? 0.06 : 0.0;
    this.activeMaterial.transparent = ultraThin || thin;
    this.activeMaterial.opacity = ultraThin ? 0.80 : thin ? 0.92 : 1.0;

    this._populateRibbon(this.activeGeom, wallX, cutPath, tipYMm, POTATO_H_MM, tipYMm, grindId);
  }

  spawnCompletedSlice(wallX, path, thicknessMm, grindId = 'flat') {
    this.activeMesh.visible = false;

    const geom = buildRibbonGeometry(RIBBON_ROWS, POTATO_DEPTH_MM - 0.8);
    const pos = geom.attributes.position;
    const halfZ = (POTATO_DEPTH_MM - 0.8) * 0.5;
    for (let iy = 0; iy <= RIBBON_ROWS; iy++) {
      const y = (iy / RIBBON_ROWS) * POTATO_H_MM;
      const thick = Math.max(0.14, samplePathXAt(path, y));
      const base = iy * 4;
      pos.setXYZ(base + 0, -thick, y, halfZ);
      pos.setXYZ(base + 1, 0, y, halfZ);
      pos.setXYZ(base + 2, 0, y, -halfZ);
      pos.setXYZ(base + 3, -thick, y, -halfZ);
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();

    const mat = this._createSliceMaterial(thicknessMm);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.parentGroup.add(mesh);

    const cfg = (GRIND_DEFS[grindId] || GRIND_DEFS.flat).physics;
    const clingsToBlade = cfg.clingMaxMm > 0 && thicknessMm <= cfg.clingMaxMm;
    const clingDuration = clingsToBlade ? cfg.clingDuration : 0;
    const stackOffset = Math.min(3, this.restingSlices.length) * 0.8;

    this.fallingState = {
      type: 'success',
      mesh,
      wallX,
      thicknessMm,
      clingsToBlade,
      clingDuration,
      timer: 0,
      targetY: stackOffset + thicknessMm * 0.4,
      targetX: wallX - 8 - this.restingSlices.length * 4
    };
    mesh.position.set(wallX - 0.4, 0.3, 0);
    mesh.rotation.z = clingsToBlade ? 0.035 : 0.16;
  }

  spawnBrokenSlice(wallX, notchPath) {
    this.activeMesh.visible = false;
    if (!notchPath || notchPath.length < 2) return;

    const failY = notchPath[notchPath.length - 1].y;
    const pieceH = Math.max(4, POTATO_H_MM - failY);
    const geom = buildRibbonGeometry(16, POTATO_DEPTH_MM - 0.8);
    const pos = geom.attributes.position;
    const halfZ = (POTATO_DEPTH_MM - 0.8) * 0.5;

    for (let iy = 0; iy <= 16; iy++) {
      const localY = (iy / 16) * pieceH;
      const worldY = failY + localY;
      const thick = Math.max(0.15, samplePathXAt(notchPath, worldY));
      const base = iy * 4;
      pos.setXYZ(base + 0, -thick * 0.5, localY - pieceH * 0.5, halfZ);
      pos.setXYZ(base + 1, thick * 0.5, localY - pieceH * 0.5, halfZ);
      pos.setXYZ(base + 2, thick * 0.5, localY - pieceH * 0.5, -halfZ);
      pos.setXYZ(base + 3, -thick * 0.5, localY - pieceH * 0.5, -halfZ);
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();

    const avgThick = notchPath.reduce((s, p) => s + p.x, 0) / notchPath.length;
    const mat = this._createSliceMaterial(avgThick);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.set(wallX - 2.5, failY + pieceH * 0.5, 0);
    mesh.rotation.z = 0.12;
    this.parentGroup.add(mesh);

    this.fallingState = {
      type: 'snapped',
      mesh,
      vx: -28,
      vy: 14,
      angVel: 2.6,
      bounced: false,
      pieceH
    };
  }

  update(dt, bladeTipXMm, bladeTipYMm) {
    if (!this.fallingState) return;
    const fs = this.fallingState;

    if (fs.type === 'success') {
      fs.timer += dt;
      if (fs.clingsToBlade && fs.timer < fs.clingDuration) {
        fs.mesh.position.set(bladeTipXMm - 0.25, Math.max(0.2, bladeTipYMm + 0.4), 0);
        fs.mesh.rotation.z = 0.035;
        return;
      }
      const elapsed = fs.clingsToBlade ? fs.timer - fs.clingDuration : fs.timer;
      const startRot = fs.clingsToBlade ? 0.035 : 0.16;
      const tFall = Math.min(1, elapsed * (fs.clingsToBlade ? 2.2 : 2.9));
      const ease = 1 - Math.pow(1 - tFall, 2);
      fs.mesh.rotation.z = startRot + ease * (Math.PI * 0.5 - startRot);
      fs.mesh.position.x = (fs.wallX - 0.4) + (fs.targetX - (fs.wallX - 0.4)) * ease;
      fs.mesh.position.y = Math.max(fs.targetY, 0.3 * (1 - ease) + fs.targetY * ease);

      if (tFall >= 1) {
        this._pushRestingSlice(fs.mesh);
        this.fallingState = null;
      }
    } else if (fs.type === 'snapped') {
      fs.vy -= 220 * dt;
      fs.mesh.position.x += fs.vx * dt;
      fs.mesh.position.y += fs.vy * dt;
      fs.mesh.rotation.z += fs.angVel * dt;

      const floorY = 1.6;
      if (fs.mesh.position.y <= floorY) {
        fs.mesh.position.y = floorY;
        if (!fs.bounced) {
          fs.vy = 26;
          fs.vx *= 0.45;
          fs.angVel = (Math.PI * 0.5 - fs.mesh.rotation.z) * 4;
          fs.bounced = true;
        } else {
          fs.mesh.rotation.z = Math.PI * 0.5;
          this._pushRestingSlice(fs.mesh);
          this.fallingState = null;
        }
      }
    }
  }

  _pushRestingSlice(mesh) {
    this.restingSlices.push(mesh);
    while (this.restingSlices.length > 4) {
      const oldest = this.restingSlices.shift();
      this.parentGroup.remove(oldest);
      oldest.geometry.dispose();
      oldest.material.dispose();
    }
  }

  clearAll() {
    this.activeMesh.visible = false;
    if (this.fallingState) {
      this.parentGroup.remove(this.fallingState.mesh);
      this.fallingState.mesh.geometry.dispose();
      this.fallingState.mesh.material.dispose();
      this.fallingState = null;
    }
    while (this.restingSlices.length > 0) {
      const m = this.restingSlices.pop();
      this.parentGroup.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
