import * as THREE from 'three';
import {
  BLADE_H_MM,
  BLADE_LEN_MM,
  GRIND_DEFS,
  getProfileWidthsAtHeight
} from '../constants/grinds.js';

export class KnifeMesh {
  constructor(steelMaps, kasumiMaps, walnutMaps) {
    this.group = new THREE.Group();
    this.frontZ = 23.5;
    this.grindId = 'flat';

    // Zone 0: Mirror Micro-Bevel Edge (bottom ~1.2mm)
    this.mirrorMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.98,
      roughness: 0.05,
      clearcoat: 0.55,
      clearcoatRoughness: 0.08
    });

    // Zone 1: Kasumi Matte-Satin Bevel / Hollow Contrast
    this.kasumiMat = new THREE.MeshStandardMaterial({
      map: kasumiMaps.map,
      roughnessMap: kasumiMaps.roughnessMap,
      color: 0xd4dde7,
      metalness: 0.84,
      roughness: 0.36
    });

    // Zone 2: Hand-Satin Hira / Convex / Front Choil
    this.satinMat = new THREE.MeshPhysicalMaterial({
      map: steelMaps.map,
      normalMap: steelMaps.normalMap,
      normalScale: new THREE.Vector2(0.35, 0.08),
      roughnessMap: steelMaps.roughnessMap,
      color: 0xebf0f5,
      metalness: 0.93,
      roughness: 0.18
    });

    this.bladeMesh = null;
    this.stressRim = null;

    this._buildBlade('flat');
    this._buildHandle(walnutMaps);
    this._buildLiquidFilm();
  }

  setGrind(grindId) {
    if (!GRIND_DEFS[grindId]) return;
    this.grindId = grindId;
    this._buildBlade(grindId);
  }

  _isKasumiZone(t, side, grindId) {
    if (grindId === 'hollow') return t <= 0.62;
    if (grindId === 'widebevel') return t <= 0.38;
    if (grindId === 'sgrind') return t > 0.20 && t <= 0.82;
    if (grindId === 'singlebevel') {
      return side === 'right' ? t <= 0.48 : (t > 0.10 && t <= 0.88);
    }
    return false;
  }

  _buildBlade(grindId) {
    if (this.bladeMesh) {
      this.group.remove(this.bladeMesh);
      this.bladeMesh.geometry.dispose();
    }
    if (this.stressRim) {
      this.group.remove(this.stressRim);
      this.stressRim.geometry.dispose();
    }

    const NZ = 18;
    const N_PROF = 38;
    const pos = [];
    const uv = [];
    const idxMirror = [];
    const idxKasumi = [];
    const idxSatin = [];

    const stationPoint = (uz, j) => {
      const tRaw = j / N_PROF;
      const z = this.frontZ - uz * BLADE_LEN_MM;

      // Subtle distal spine thickness taper & gyuto heel height rise; smooth choil curve near rear heel
      const heelCurveT = uz > 0.85 ? (uz - 0.85) / 0.15 : 0;
      const edgeY = Math.pow(heelCurveT, 1.8) * 14.5;
      const spineH = BLADE_H_MM * (1.0 + 0.08 * Math.min(1, uz / 0.85));
      const wScale = 1.0 + 0.12 * uz;

      // Micro-chamfer at top spine corner (j === N_PROF)
      const isTopChamfer = j === N_PROF;
      const tSample = isTopChamfer ? 0.975 : tRaw;
      const w = j === 0 ? { leftW: 0, rightW: 0 } : getProfileWidthsAtHeight(tSample * BLADE_H_MM, grindId);
      const chamferScale = isTopChamfer ? 0.82 : 1.0;

      const y = edgeY + tRaw * (spineH - edgeY);
      return {
        lx: -w.leftW * wScale * chamferScale,
        rx: w.rightW * wScale * chamferScale,
        y,
        z,
        t: tRaw,
        uz
      };
    };

    const pushQuad = (bucket, p0, p1, p2, p3, u0, v0, u1, v1) => {
      const base = pos.length / 3;
      pos.push(
        p0.x, p0.y, p0.z,
        p1.x, p1.y, p1.z,
        p2.x, p2.y, p2.z,
        p3.x, p3.y, p3.z
      );
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      bucket.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };

    // 1. Lofted Left & Right Bevel Surfaces
    for (let iz = 0; iz < NZ; iz++) {
      const uz0 = iz / NZ;
      const uz1 = (iz + 1) / NZ;

      for (let j = 0; j < N_PROF; j++) {
        const tMid = (j + 0.5) / N_PROF;
        const a0 = stationPoint(uz0, j);
        const a1 = stationPoint(uz0, j + 1);
        const b0 = stationPoint(uz1, j);
        const b1 = stationPoint(uz1, j + 1);

        const bucketLeft =
          tMid <= 0.032 ? idxMirror : this._isKasumiZone(tMid, 'left', grindId) ? idxKasumi : idxSatin;
        const bucketRight =
          tMid <= 0.032 ? idxMirror : this._isKasumiZone(tMid, 'right', grindId) ? idxKasumi : idxSatin;

        // Left bevel facing -X
        pushQuad(
          bucketLeft,
          { x: a0.lx, y: a0.y, z: a0.z },
          { x: a1.lx, y: a1.y, z: a1.z },
          { x: b1.lx, y: b1.y, z: b1.z },
          { x: b0.lx, y: b0.y, z: b0.z },
          uz0 * 2, tMid, uz1 * 2, (j + 1) / N_PROF
        );

        // Right bevel facing +X
        pushQuad(
          bucketRight,
          { x: a0.rx, y: a0.y, z: a0.z },
          { x: b0.rx, y: b0.y, z: b0.z },
          { x: b1.rx, y: b1.y, z: b1.z },
          { x: a1.rx, y: a1.y, z: a1.z },
          uz0 * 2, tMid, uz1 * 2, (j + 1) / N_PROF
        );
      }

      // Spine top strip
      const topA = stationPoint(uz0, N_PROF);
      const topB = stationPoint(uz1, N_PROF);
      pushQuad(
        idxSatin,
        { x: topA.lx, y: topA.y, z: topA.z },
        { x: topA.rx, y: topA.y, z: topA.z },
        { x: topB.rx, y: topB.y, z: topB.z },
        { x: topB.lx, y: topB.y, z: topB.z },
        uz0, 0, uz1, 1
      );
    }

    // 2. Front Choil Cross-Section Face (z = frontZ, facing +Z)
    const f0 = stationPoint(0, 0);
    const f1 = stationPoint(0, 1);
    const tipBase = pos.length / 3;
    pos.push(f0.lx, f0.y, f0.z, f1.rx, f1.y, f1.z, f1.lx, f1.y, f1.z);
    uv.push(0.5, 0, 1, 1 / N_PROF, 0, 1 / N_PROF);
    idxMirror.push(tipBase, tipBase + 1, tipBase + 2);

    for (let j = 1; j < N_PROF; j++) {
      const p0 = stationPoint(0, j);
      const p1 = stationPoint(0, j + 1);
      pushQuad(
        idxSatin,
        { x: p0.lx, y: p0.y, z: p0.z },
        { x: p0.rx, y: p0.y, z: p0.z },
        { x: p1.rx, y: p1.y, z: p1.z },
        { x: p1.lx, y: p1.y, z: p1.z },
        0, p0.t, 1, p1.t
      );
    }

    // 3. Build single indexed/non-indexed BufferGeometry with 3 PBR material groups
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));

    const combinedIdx = [];
    const g0Start = 0;
    for (let i = 0; i < idxMirror.length; i++) combinedIdx.push(idxMirror[i]);
    const g1Start = combinedIdx.length;
    for (let i = 0; i < idxKasumi.length; i++) combinedIdx.push(idxKasumi[i]);
    const g2Start = combinedIdx.length;
    for (let i = 0; i < idxSatin.length; i++) combinedIdx.push(idxSatin[i]);

    geom.setIndex(combinedIdx);
    geom.clearGroups();
    geom.addGroup(g0Start, idxMirror.length, 0);
    geom.addGroup(g1Start, idxKasumi.length, 1);
    geom.addGroup(g2Start, idxSatin.length, 2);
    geom.computeVertexNormals();

    this.bladeMesh = new THREE.Mesh(geom, [this.mirrorMat, this.kasumiMat, this.satinMat]);
    this.bladeMesh.castShadow = true;
    this.bladeMesh.receiveShadow = true;
    this.group.add(this.bladeMesh);

    // Subtle stress-only warning rim (hidden during calm slicing so zero cartoon wireframe shows)
    const pts = [];
    pts.push(new THREE.Vector3(0, 0, this.frontZ + 0.08));
    for (let j = 1; j <= N_PROF; j++) {
      const p = stationPoint(0, j);
      pts.push(new THREE.Vector3(p.rx, p.y, this.frontZ + 0.08));
    }
    for (let j = N_PROF; j >= 1; j--) {
      const p = stationPoint(0, j);
      pts.push(new THREE.Vector3(p.lx, p.y, this.frontZ + 0.08));
    }
    pts.push(new THREE.Vector3(0, 0, this.frontZ + 0.08));

    const lineGeom = new THREE.BufferGeometry().setFromPoints(pts);
    this.stressRimMat = new THREE.LineBasicMaterial({ color: 0xdc2626, transparent: true, opacity: 0.0 });
    this.stressRim = new THREE.Line(lineGeom, this.stressRimMat);
    this.group.add(this.stressRim);
  }

  _buildHandle(walnutMaps) {
    const rearZ = this.frontZ - BLADE_LEN_MM;

    // Tapered Machi / Tang neck connecting spine smoothly to Wa-handle
    const neckMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.82, roughness: 0.30 });
    const neckGeom = new THREE.BoxGeometry(2.8, 12, 18);
    const neck = new THREE.Mesh(neckGeom, neckMat);
    neck.position.set(1.6, BLADE_H_MM * 0.78, rearZ - 7);
    neck.castShadow = true;
    this.group.add(neck);

    const handleGroup = new THREE.Group();
    handleGroup.position.set(2.8, BLADE_H_MM * 0.82, rearZ - 15);
    handleGroup.rotation.z = Math.PI / 8;
    handleGroup.rotation.y = -0.05;
    handleGroup.rotation.x = 0.04;

    // 1) Polished Black Buffalo Horn Ferrule
    const ferruleMat = new THREE.MeshPhysicalMaterial({
      color: 0x18191d,
      roughness: 0.20,
      metalness: 0.04,
      clearcoat: 0.65,
      clearcoatRoughness: 0.16
    });
    const ferruleGeom = new THREE.CylinderGeometry(8.6, 9.2, 23, 8);
    ferruleGeom.rotateX(Math.PI / 2);
    const ferrule = new THREE.Mesh(ferruleGeom, ferruleMat);
    ferrule.position.z = -11.5;
    ferrule.castShadow = true;
    handleGroup.add(ferrule);

    // 2) Gleaming Brass / Nickel-Gold Spacer Ring (2.4mm)
    const spacerMat = new THREE.MeshStandardMaterial({
      color: 0xd9b359,
      metalness: 0.92,
      roughness: 0.18
    });
    const spacerGeom = new THREE.CylinderGeometry(9.25, 9.3, 2.4, 8);
    spacerGeom.rotateX(Math.PI / 2);
    const spacer = new THREE.Mesh(spacerGeom, spacerMat);
    spacer.position.z = -24.2;
    handleGroup.add(spacer);

    // 3) Stabilized Grained Walnut Octagonal Wood Handle
    const walnutMat = new THREE.MeshStandardMaterial({
      map: walnutMaps.map,
      bumpMap: walnutMaps.bumpMap,
      bumpScale: 0.25,
      roughness: 0.48,
      metalness: 0.02
    });
    const woodGeom = new THREE.CylinderGeometry(9.3, 10.8, 84, 8);
    woodGeom.rotateX(Math.PI / 2);
    const wood = new THREE.Mesh(woodGeom, walnutMat);
    wood.position.z = -67.4;
    wood.castShadow = true;
    handleGroup.add(wood);

    // Chamfered butt cap
    const capGeom = new THREE.CylinderGeometry(10.8, 9.4, 3.0, 8);
    capGeom.rotateX(Math.PI / 2);
    const cap = new THREE.Mesh(capGeom, walnutMat);
    cap.position.z = -110.9;
    handleGroup.add(cap);

    this.group.add(handleGroup);
  }

  _buildLiquidFilm() {
    const filmGeom = new THREE.PlaneGeometry(BLADE_LEN_MM * 0.46, 1, 1, 1);
    filmGeom.rotateY(-Math.PI / 2);
    this.filmMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      roughness: 0.10,
      metalness: 0.15,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.filmMesh = new THREE.Mesh(filmGeom, this.filmMat);
    this.filmMesh.position.set(-0.2, 0, 2);
    this.group.add(this.filmMesh);
  }

  updateVisualState(tipXMm, tipYMm, submergedDepthMm, stress) {
    this.group.position.set(tipXMm, tipYMm, 0);

    // Only show subtle red warning contour when stress approaches fracture threshold
    if (stress > 0.65) {
      this.stressRimMat.opacity = Math.min(0.85, (stress - 0.65) * 2.4);
    } else {
      this.stressRimMat.opacity = 0;
    }

    const cfg = (GRIND_DEFS[this.grindId] || GRIND_DEFS.flat).physics;
    if (submergedDepthMm > 1.5) {
      const h = Math.min(BLADE_H_MM * cfg.filmMaxRatio, submergedDepthMm);
      const midY = h * 0.5;
      const leftAtMid = getProfileWidthsAtHeight(midY, this.grindId).leftW;
      const leftAtTop = getProfileWidthsAtHeight(h, this.grindId).leftW;
      const bevelSlopeAngle = Math.atan2(Math.max(0, leftAtTop), Math.max(1, h));

      this.filmMesh.scale.set(1, h, 1);
      this.filmMesh.position.set(-Math.max(0, leftAtMid) - 0.14, midY, 1.5);
      this.filmMesh.rotation.z = -bevelSlopeAngle;

      const suctionFactor = Math.max(0.28, cfg.suctionScale);
      this.filmMat.opacity = Math.min(0.68, (0.16 + (h / BLADE_H_MM) * 0.50) * suctionFactor);

      if (stress > 0.70) {
        this.filmMat.color.setHex(0xf87171);
      } else if (stress > 0.40) {
        this.filmMat.color.setHex(0xfbbf24);
      } else {
        this.filmMat.color.setHex(0x7dd3fc);
      }
    } else {
      this.filmMat.opacity = 0;
    }
  }
}
