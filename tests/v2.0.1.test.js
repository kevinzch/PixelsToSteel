import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { GRIND_ORDER, POTATO_H_MM as H } from '../src/constants/grinds.js';
import { CutPhysicsEngine } from '../src/physics/CutPhysicsEngine.js';
import { SliceRibbonManager } from '../src/scene/SliceRibbonMesh.js';
import { StudioScene } from '../src/scene/StudioScene.js';

const dt = 1 / 120;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, actual + ' vs ' + expected);

function cameras() {
  return Object.assign(Object.create(StudioScene.prototype), {
    camTarget: new T.Vector3(11.2, 33, 0),
    mainCamera: new T.PerspectiveCamera(25, 1, 10, 1200),
    macroCamera: new T.OrthographicCamera(-4, 4, 4, -4, 10, 400),
    camDist: 336, contactShadow: new T.Object3D(), wetPatch: new T.Object3D()
  });
}

function frustum(camera) {
  camera.updateMatrixWorld();
  return new T.Frustum().setFromProjectionMatrix(
    new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  );
}

test('the circular loupe includes the crown and hovering tip, including high withdrawal', () => {
  const scene = cameras();
  for (const lift of [0, 1, 4.8, 8, 14]) {
    scene.updateCameras(12, H + lift, 12);
    const cam = scene.macroCamera;
    cam.updateMatrixWorld();
    for (const [x,y] of [[0,H], [0.6,H+lift], [5,H+lift]]) {
      const v = new T.Vector3(12+x,y,0).project(cam);
      assert.ok(Math.hypot(v.x,v.y) < 1);
    }
    if (lift <= 1.2) near(cam.right, 4);
    if (lift >= 4.8) {
      const crown = new T.Vector3(12, H, 0).project(cam);
      assert.ok((1 - crown.y) / 2 < 0.66, 'crown above the ruler at 68%');
    }
  }
});

test('the growing strip stays visible in both camera passes past 30 mm', () => {
  const scene = cameras();
  for (const id of GRIND_ORDER) for (const mm of [0.6,1.39,5]) {
    const m = new SliceRibbonManager(new T.Group());
    const p = new CutPhysicsEngine();
    p.setGrind(id);
    p.aimThickness(mm);
    let deepest = 0;
    for (let i = 0; i < 330 && !p.lastOutcome; i++) {
      p.setTargetTip(mm, H + 4.8 - i / 6);
      p.step(dt);
      if (p.phase !== 'cutting' || p.cutPath.length < 2 || i % 4) continue;
      m.updateActiveCut(dt, 0, p.cutPath, p.tipXMm, p.tipYMm, p.velYMmS, p.avgCurrentThicknessMm, id, p.strip);
      m.syncGeometry();
      scene.updateCameras(0,p.tipYMm,0);
      assert.ok(m.activeMesh.visible);
      assert.equal(m.activeMesh.frustumCulled, false);
      for (const cam of [scene.mainCamera,scene.macroCamera]) {
        assert.ok(frustum(cam).intersectsObject(m.activeMesh), id + ' ' + mm);
      }
      deepest = Math.max(deepest, p.submergedDepthMm);
    }
    assert.ok(deepest > 44);
    assert.equal(p.phase, 'success');
    const o = p.lastOutcome;
    m.spawnCompletedSlice(o.prevWallX, o.path, o.achievedMm, id, p.strip);
    const geom = m.fallingState.geom;
    for (let i = 0; i < 48; i++) m.update(dt, p.tipXMm, 0);
    m.syncGeometry();
    const positions = geom.attributes.position;
    assert.ok(geom.boundingSphere);
    for (let i = 0; i < positions.count; i++) {
      const v = new T.Vector3().fromBufferAttribute(positions, i);
      assert.ok(geom.boundingSphere.distanceToPoint(v) < 1e-5);
    }
  }
});

function stroke(p, getX) {
  for (let i = 0; i < 400 && !p.lastOutcome; i++) {
    const y = H + 5 - i / 6;
    p.setTargetTip(getX(y), y);
    p.step(dt);
  }
  return p.lastOutcome;
}

test('an uneven first stroke remains intact through scoring and is squared only for the next stroke', () => {
  for (const auto of [true,false]) {
    const p = auto ? new CutPhysicsEngine() : new CutPhysicsEngine({autoSquare:false});
    p.aimThickness(1.4);
    const first = stroke(p, y => 1.4 + Math.max(0, H-y) * 0.05);
    assert.equal(first.type, 'success');
    const top = p.surfaceAt(H), end = p.surfaceAt(0);
    assert.ok(end - top > 2);
    const saved = structuredClone(first);
    p.resetForNextCut();
    assert.deepEqual(first, saved);
    near(p.lastTrimMm, auto ? end - first.achievedMm : 0);
    near(p.surfaceAt(H), auto ? end : top);
    const x = p.tipXMm;
    near(x, p.surfaceAt(H) + 1.15);
    const second = stroke(p, () => x);
    if (auto) {
      assert.equal(second.type,'success');
      near(second.achievedMm,1.15);
      near(p.wallX,first.achievedMm + p.lastTrimMm + second.achievedMm);
    } else {
      assert.equal(second.type,'snapped');
      assert.ok(second.progress > 0.5 && second.progress < 0.56);
      p.resetForNextCut();
      near(p.surfaceAt(H), end);
    }
  }
});

test('next and grind switching respect both modes for top, middle and bottom ridges', () => {
  for (const xs of [[3,2,1],[1,3,1],[1,2,3]]) {
    for (const autoSquare of [true,false]) for (const switchGrind of [true,false]) {
      const p = new CutPhysicsEngine({autoSquare});
      p.wallX = 4;
      p.cutPath = xs.map((x,i) => ({y:H-i*H/2,base:4,x}));
      p._triggerSuccess({});
      const score = p.lastOutcome.achievedMm;
      if (switchGrind) p.setGrind('convex');
      else p.resetForNextCut();
      for (let i=0; i<3; i++) near(p.surfaceAt(H-i*H/2), autoSquare ? 7 : 4+xs[i]);
      near(p.wallX,4+score+p.lastTrimMm);
      near(p.localXMm,1.15);
      p.resetForNextCut();
      near(p.lastTrimMm,0);
      p.resetForNextCut(true);
      near(p.wallX,0);
      assert.equal(p.autoSquare,autoSquare);
    }
  }
});
