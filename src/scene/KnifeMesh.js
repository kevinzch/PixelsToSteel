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
    this.frontZ = 20.5;
    this.grindId = 'flat';

    // Zone 0: Mirror Micro-Bevel Edge (bottom ~1.2mm)
    this.mirrorMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.98,
      roughness: 0.05,
      clearcoat: 0.55,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.45
    });

    // Zone 1: Kasumi Matte-Satin Bevel / Hollow Contrast
    this.kasumiMat = new THREE.MeshStandardMaterial({
      map: kasumiMaps.map,
      roughnessMap: kasumiMaps.roughnessMap,
      color: 0xcbd5e1,
      metalness: 0.78,
      roughness: 0.38,
      envMapIntensity: 1.25
    });

    // Zone 2: Hand-Satin Hira / Convex / Front Choil
    this.satinMat = new THREE.MeshPhysicalMaterial({
      map: steelMaps.map,
      normalMap: steelMaps.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.15),
      roughnessMap: steelMaps.roughnessMap,
      color: 0xf4f7fb,
      metalness: 0.90,
      roughness: 0.20,
      envMapIntensity: 1.38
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
    if (grindId === 'widebevel') return t <= 0.40;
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
    const N_PROF = 50;
    const pos = [];
    const norm = [];
    const uv = [];
    const idxMirror = [];
    const idxKasumi = [];
    const idxSatin = [];

    // Split normals cleanly only across hard mechanical bevel creases
    const getDomainBounds = (tMid) => {
      if (tMid >= 0.96) return [0.96, 1.0];
      if (grindId === 'widebevel') {
        return tMid <= 0.40 ? [0.0, 0.40] : [0.40, 0.96];
      }
      if (grindId === 'singlebevel') {
        return tMid <= 0.48 ? [0.0, 0.48] : [0.48, 0.96];
      }
      if (grindId === 'hollow') {
        return tMid <= 0.62 ? [0.0, 0.62] : [0.62, 0.96];
      }
      return [0.0, 0.96];
    };

    const stationPoint = (uz, j) => {
      const tRaw = j / N_PROF;
      const z = this.frontZ - uz * BLADE_LEN_MM;

      // Subtle distal widening and spine rise; curved Ago heel near rear
      const heelCurveT = uz > 0.78 ? (uz - 0.78) / 0.22 : 0;
      const edgeY = Math.pow(heelCurveT, 2.0) * 16.0;
      const spineH = BLADE_H_MM * (1.0 + 0.05 * uz);
      const wScale = 1.0 + 0.10 * uz;

      const isTopChamfer = j === N_PROF;
      const tSample = isTopChamfer ? 0.96 : tRaw;
      const w =
        j === 0 ? { leftW: 0, rightW: 0 } : getProfileWidthsAtHeight(tSample * BLADE_H_MM, grindId);
      const chamferScale = isTopChamfer ? 0.84 : 1.0;

      const y = edgeY + tRaw * (spineH - edgeY);
      return {
        lx: -w.leftW * wScale * chamferScale,
        rx: w.rightW * wScale * chamferScale,
        y,
        z,
        t: tRaw,
        uz,
        edgeY,
        spineH,
        wScale
      };
    };

    const bevelNormal = (uz, tRaw, side, tMin, tMax) => {
      if (tMin >= 0.96) {
        return side === 'left' ? { x: -0.78, y: 0.62, z: 0.06 } : { x: 0.78, y: 0.62, z: 0.06 };
      }
      const heelCurveT = uz > 0.78 ? (uz - 0.78) / 0.22 : 0;
      const edgeY = Math.pow(heelCurveT, 2.0) * 16.0;
      const spineH = BLADE_H_MM * (1.0 + 0.05 * uz);
      const wScale = 1.0 + 0.10 * uz;

      const ta = Math.max(tMin, tRaw - 0.008);
      const tb = Math.min(tMax, tRaw + 0.008);
      const wa = ta <= 1e-5 ? { leftW: 0, rightW: 0 } : getProfileWidthsAtHeight(ta * BLADE_H_MM, grindId);
      const wb = getProfileWidthsAtHeight(tb * BLADE_H_MM, grindId);

      const dy = Math.max(0.08, (tb - ta) * (spineH - edgeY));
      const dw = side === 'left' ? (wb.leftW - wa.leftW) * wScale : (wb.rightW - wa.rightW) * wScale;
      // Left bevel outward normal: (-dy, -dw, +zFlare); Right bevel: (+dy, -dw, +zFlare)
      let nx = side === 'left' ? -dy : dy;
      let ny = -dw;
      let nz = 0.08 * dy;
      const inv = 1 / Math.hypot(nx, ny, nz);
      return { x: nx * inv, y: ny * inv, z: nz * inv };
    };

    const frontChoilNormal = (x, t) => {
      const nx = 0.18 * (x / 2.2);
      const ny = 0.06 * (t - 0.5);
      const nz = 0.985;
      const inv = 1 / Math.hypot(nx, ny, nz);
      return { x: nx * inv, y: ny * inv, z: nz * inv };
    };

    const pushQuad = (bucket, p0, p1, p2, p3, n0, n1, n2, n3, u0, v0, u1, v1) => {
      const base = pos.length / 3;
      pos.push(
        p0.x, p0.y, p0.z,
        p1.x, p1.y, p1.z,
        p2.x, p2.y, p2.z,
        p3.x, p3.y, p3.z
      );
      norm.push(
        n0.x, n0.y, n0.z,
        n1.x, n1.y, n1.z,
        n2.x, n2.y, n2.z,
        n3.x, n3.y, n3.z
      );
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      bucket.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };

    // 1. Lofted Left & Right Bevel Surfaces with smooth analytical normals
    for (let iz = 0; iz < NZ; iz++) {
      const uz0 = iz / NZ;
      const uz1 = (iz + 1) / NZ;

      for (let j = 0; j < N_PROF; j++) {
        const tMid = (j + 0.5) / N_PROF;
        const [dMin, dMax] = getDomainBounds(tMid);
        const a0 = stationPoint(uz0, j);
        const a1 = stationPoint(uz0, j + 1);
        const b0 = stationPoint(uz1, j);
        const b1 = stationPoint(uz1, j + 1);

        const bucketLeft =
          tMid <= 0.032 ? idxMirror : this._isKasumiZone(tMid, 'left', grindId) ? idxKasumi : idxSatin;
        const bucketRight =
          tMid <= 0.032 ? idxMirror : this._isKasumiZone(tMid, 'right', grindId) ? idxKasumi : idxSatin;

        const nlA0 = bevelNormal(uz0, a0.t, 'left', dMin, dMax);
        const nlA1 = bevelNormal(uz0, a1.t, 'left', dMin, dMax);
        const nlB0 = bevelNormal(uz1, b0.t, 'left', dMin, dMax);
        const nlB1 = bevelNormal(uz1, b1.t, 'left', dMin, dMax);

        pushQuad(
          bucketLeft,
          { x: a0.lx, y: a0.y, z: a0.z },
          { x: a1.lx, y: a1.y, z: a1.z },
          { x: b1.lx, y: b1.y, z: b1.z },
          { x: b0.lx, y: b0.y, z: b0.z },
          nlA0,
          nlA1,
          nlB1,
          nlB0,
          uz0 * 1.4,
          a0.t,
          uz1 * 1.4,
          a1.t
        );

        const nrA0 = bevelNormal(uz0, a0.t, 'right', dMin, dMax);
        const nrA1 = bevelNormal(uz0, a1.t, 'right', dMin, dMax);
        const nrB0 = bevelNormal(uz1, b0.t, 'right', dMin, dMax);
        const nrB1 = bevelNormal(uz1, b1.t, 'right', dMin, dMax);

        pushQuad(
          bucketRight,
          { x: a0.rx, y: a0.y, z: a0.z },
          { x: b0.rx, y: b0.y, z: b0.z },
          { x: b1.rx, y: b1.y, z: b1.z },
          { x: a1.rx, y: a1.y, z: a1.z },
          nrA0,
          nrB0,
          nrB1,
          nrA1,
          uz0 * 1.4,
          a0.t,
          uz1 * 1.4,
          a1.t
        );
      }

      // Spine top strip
      const topA = stationPoint(uz0, N_PROF);
      const topB = stationPoint(uz1, N_PROF);
      const upN = { x: 0, y: 0.99, z: 0.12 };
      pushQuad(
        idxSatin,
        { x: topA.lx, y: topA.y, z: topA.z },
        { x: topA.rx, y: topA.y, z: topA.z },
        { x: topB.rx, y: topB.y, z: topB.z },
        { x: topB.lx, y: topB.y, z: topB.z },
        upN,
        upN,
        upN,
        upN,
        uz0,
        0,
        uz1,
        1
      );
    }

    // 2. Front Choil Cross-Section Face (z = frontZ, subtle metallic dome catchlight)
    const f0 = stationPoint(0, 0);
    const f1 = stationPoint(0, 1);
    const tipBase = pos.length / 3;
    pos.push(f0.lx, f0.y, f0.z, f1.rx, f1.y, f1.z, f1.lx, f1.y, f1.z);
    const nf0 = frontChoilNormal(0, 0);
    const nf1r = frontChoilNormal(f1.rx, f1.t);
    const nf1l = frontChoilNormal(f1.lx, f1.t);
    norm.push(nf0.x, nf0.y, nf0.z, nf1r.x, nf1r.y, nf1r.z, nf1l.x, nf1l.y, nf1l.z);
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
        frontChoilNormal(p0.lx, p0.t),
        frontChoilNormal(p0.rx, p0.t),
        frontChoilNormal(p1.rx, p1.t),
        frontChoilNormal(p1.lx, p1.t),
        0,
        p0.t,
        1,
        p1.t
      );
    }

    // 3. Build BufferGeometry with explicit analytical normals & 3 PBR material groups
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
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

    this.bladeMesh = new THREE.Mesh(geom, [this.mirrorMat, this.kasumiMat, this.satinMat]);
    this.bladeMesh.castShadow = true;
    this.bladeMesh.receiveShadow = true;
    this.group.add(this.bladeMesh);

    // Subtle stress-only warning rim (hidden during calm slicing)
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

    // Tapered forged Machi / Tang neck connecting spine smoothly to Wa-handle
    const neckMat = new THREE.MeshStandardMaterial({
      color: 0x3b4250,
      metalness: 0.84,
      roughness: 0.34,
      envMapIntensity: 1.15
    });
    const neckGeom = new THREE.BoxGeometry(3.8, 12, 14);
    const neck = new THREE.Mesh(neckGeom, neckMat);
    neck.position.set(1.8, BLADE_H_MM * 0.64, rearZ - 5);
    neck.castShadow = true;
    this.group.add(neck);

    const handleGroup = new THREE.Group();
    handleGroup.position.set(3.4, BLADE_H_MM * 0.64, rearZ - 9);
    handleGroup.rotation.z = Math.PI / 8;
    handleGroup.rotation.y = -0.14;
    handleGroup.rotation.x = 0.03;

    // 1) Glossy Black Buffalo Horn Octagonal Ferrule (20mm)
    const ferruleMat = new THREE.MeshPhysicalMaterial({
      color: 0x16171b,
      roughness: 0.15,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
      envMapIntensity: 1.25
    });
    const ferruleGeom = new THREE.CylinderGeometry(8.2, 8.8, 20, 8);
    ferruleGeom.rotateX(Math.PI / 2);
    const ferrule = new THREE.Mesh(ferruleGeom, ferruleMat);
    ferrule.position.z = -10.0;
    ferrule.castShadow = true;
    handleGroup.add(ferrule);

    // 2) Gleaming Brass Spacer Ring (2.6mm)
    const spacerMat = new THREE.MeshStandardMaterial({
      color: 0xe0b85c,
      metalness: 0.95,
      roughness: 0.14,
      envMapIntensity: 1.4
    });
    const spacerGeom = new THREE.CylinderGeometry(8.85, 8.95, 2.6, 8);
    spacerGeom.rotateX(Math.PI / 2);
    const spacer = new THREE.Mesh(spacerGeom, spacerMat);
    spacer.position.z = -21.3;
    handleGroup.add(spacer);

    // 3) Cream/Ivory G10 Micro-Liner (1.4mm)
    const linerMat = new THREE.MeshStandardMaterial({
      color: 0xf3ead8,
      roughness: 0.28,
      metalness: 0.02
    });
    const linerGeom = new THREE.CylinderGeometry(8.95, 9.0, 1.4, 8);
    linerGeom.rotateX(Math.PI / 2);
    const liner = new THREE.Mesh(linerGeom, linerMat);
    liner.position.z = -23.3;
    handleGroup.add(liner);

    // 4) Rich Figured Dark Walnut Octagonal Handle (68mm)
    const walnutMat = new THREE.MeshPhysicalMaterial({
      map: walnutMaps.map,
      bumpMap: walnutMaps.bumpMap,
      bumpScale: 0.28,
      roughness: 0.42,
      metalness: 0.02,
      clearcoat: 0.22,
      clearcoatRoughness: 0.28
    });
    const woodGeom = new THREE.CylinderGeometry(9.0, 10.6, 68, 8);
    woodGeom.rotateX(Math.PI / 2);
    const wood = new THREE.Mesh(woodGeom, walnutMat);
    wood.position.z = -58.0;
    wood.castShadow = true;
    handleGroup.add(wood);

    // Chamfered walnut butt cap
    const capGeom = new THREE.CylinderGeometry(10.6, 9.2, 3.0, 8);
    capGeom.rotateX(Math.PI / 2);
    const cap = new THREE.Mesh(capGeom, walnutMat);
    cap.position.z = -93.5;
    handleGroup.add(cap);

    this.group.add(handleGroup);
  }

  _buildLiquidFilm() {
    const filmGeom = new THREE.PlaneGeometry(BLADE_LEN_MM * 0.85, 1, 1, 1);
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
    this.filmMesh.position.set(-0.2, 0, -6);
    this.group.add(this.filmMesh);
  }

  updateVisualState(tipXMm, tipYMm, submergedDepthMm, stress) {
    this.group.position.set(tipXMm, tipYMm, 0);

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
      this.filmMesh.position.set(-Math.max(0, leftAtMid) - 0.14, midY, -6);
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
