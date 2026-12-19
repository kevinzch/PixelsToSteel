import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import * as THREE from 'three';
import { CutPhysicsEngine } from '../src/physics/CutPhysicsEngine.js';
import { SliceRibbonManager } from '../src/scene/SliceRibbonMesh.js';
import { GRIND_ORDER, POTATO_H_MM as H } from '../src/constants/grinds.js';

const dt = 1 / 120;
const profile = (x, y = 0) => [{ y: H, x }, { y, x }];

test('large input enters at the swept surface and starts material resistance immediately', () => {
  const p = new CutPhysicsEngine();
  let contacts = 0;
  const callbacks = { onSkinBite() { contacts++; } };
  p.setTargetTip(1.25, 0);
  p.step(dt, callbacks);
  assert.equal(p.phase, 'cutting');
  assert.ok(p.submergedDepthMm > 0 && p.submergedDepthMm < 1);
  assert.ok(p.resistance > 0);
  p.step(dt, callbacks);
  assert.equal(contacts, 1);
});

test('a side approach cannot enter through the strip directly below the top', () => {
  for (const y of [H - 0.001, H - 0.7, H - 1.2, 10]) {
    const p = new CutPhysicsEngine();
    for (const [x, target] of [[-2, 52], [-2, y], [2, y], [2, 8]]) {
      p.setTargetTip(x, target);
      for (let i = 0; i < 50; i++) p.step(dt);
    }
    assert.equal(p.phase, 'aiming');
    assert.equal(p.localXMm, 0);
    assert.equal(p.cutPath.length, 0);
    p.setTargetTip(2, 52);
    for (let i = 0; i < 40; i++) p.step(dt);
    p.setTargetTip(2, 25);
    p.step(dt);
    assert.equal(p.phase, 'cutting');
  }
});

test('diagonal top/side crossing uses the earlier intersection', () => {
  const p = new CutPhysicsEngine();
  p.setTargetTip(-2, 51);
  for (let i = 0; i < 50; i++) p.step(dt);
  p.setTargetTip(6, 0);
  p.step(dt);
  assert.equal(p.phase, 'aiming');
  assert.equal(p.localXMm, 0);
});

test('all six presets can complete, issue one outcome, and reach the board', () => {
  for (const id of GRIND_ORDER) {
    const p = new CutPhysicsEngine();
    p.setGrind(id);
    let outcomes = 0;
    const callbacks = { onSuccess() { outcomes++; }, onFail() { outcomes++; } };
    for (let i = 1; i <= 420; i++) {
      p.setTargetTip(1.15, 50.8 - i * 20 * dt);
      p.step(dt, callbacks);
    }
    assert.equal(outcomes, 1);
    assert.equal(p.phase, 'success', id);
    assert.equal(p.lastOutcome.path.at(-1).y, 0);
  }
});

test('100 alternating complete and broken slices retain exactly one owner and dispose once', () => {
  const group = new THREE.Group();
  const manager = new SliceRibbonManager(group);
  const disposed = new Map();
  for (let i = 0; i < 100; i++) {
    if (i % 2) manager.spawnBrokenSlice(0, profile(1, 23));
    else manager.spawnCompletedSlice(0, profile(1), 1);
    const { mesh, chain } = manager.fallingState;
    assert.equal(chain.cutLen, i % 2 ? 23 : 46);
    for (const resource of [mesh.geometry, mesh.material]) {
      disposed.set(resource, 0);
      resource.addEventListener('dispose', () => disposed.set(resource, disposed.get(resource) + 1));
    }
    manager.releasePreviousCut();
    for (let j = 0; j < 10; j++) manager.update(dt, 0, 0);
    manager.syncGeometry();
    assert.equal(group.children.length, 1 + manager.fallingSlices.length + manager.restingSlices.length);
    assert.ok(manager.restingSlices.length <= 4);
  }
  manager.clearAll();
  manager.clearAll();
  assert.deepEqual(group.children, [manager.activeMesh]);
  assert.equal(disposed.size, 200);
  assert.ok([...disposed.values()].every(n => n === 1));
});

test('previous slice is independent of the new pointer after reset', () => {
  const simulate = x => {
    const m = new SliceRibbonManager(new THREE.Group());
    m.spawnCompletedSlice(0, profile(1), 1);
    m.releasePreviousCut();
    for (let i = 0; i < 12; i++) m.update(dt, x, 0);
    return m.fallingState.chain.x;
  };
  assert.deepEqual(simulate(-15), simulate(12));
});

// Keep the production entry, real mesh buffers and physics. Replace WebGL and
// pointer coordinates only, so each synthetic frame can be inspected.
async function game(t) {
  const elements = new Map();
  let queue = [], now = 0, id = 0, scene;
  const noop = () => {};
  const element = () => ({
    style: {}, classList: { add: noop, remove: noop, toggle: noop },
    addEventListener(type, listener) { this[type] = listener; },
    setAttribute: noop, appendChild: noop, setPointerCapture: noop, releasePointerCapture: noop
  });
  function get(key) {
    if (!elements.has(key)) elements.set(key, element());
    return elements.get(key);
  }
  const { PotatoMesh } = await import('../src/scene/PotatoMesh.js');
  class FakeScene {
    constructor() {
      scene = this;
      this.sliceManager = new SliceRibbonManager(new THREE.Group());
      this.potatoMesh = new PotatoMesh({map:null,normalMap:null}, {map:null,normalMap:null,roughnessMap:null});
      this.knifeMesh = { updateVisualState: noop };
    }
    updateHandGuide() {}
    updateCameras() { return false; }
    renderFrame() {}
    screenDeltaToMm(x, y) { return {dxMm: x, dyMm: -y}; }
  }
  const bindings = {
    window: element(), document: { getElementById: get, querySelectorAll: () => [], createElementNS: element },
    performance: { now: () => now }, requestAnimationFrame(cb) { queue.push(cb); return ++id; },
    setTimeout: noop, clearTimeout: noop, FakeScene
  };
  for (const [key, value] of Object.entries(bindings)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === './scene/StudioScene.js') {
        return { shortCircuit: true, url: 'data:text/javascript,export const StudioScene = globalThis.FakeScene#' + encodeURIComponent(t.name) };
      }
      return next(specifier, context);
    }
  });
  try { await import('../src/main.js?case=' + encodeURIComponent(t.name)); }
  finally { hooks.deregister(); }
  const canvas = get('gl-canvas');
  return {
    scene, get,
    down: () => canvas.pointerdown({pointerId:1,clientX:0,clientY:0}),
    move: y => canvas.pointermove({pointerId:1,clientX:0,clientY:y}),
    up: () => canvas.pointerup({pointerId:1}),
    frame(hz = 60) {
      now += 1000 / hz;
      const current = queue;
      queue = [];
      for (const callback of current) callback(now);
      assert.ok(queue.length <= 1, 'duplicate frame request');
      return queue.length;
    }
  };
}

for (const hz of [30, 60, 120, 144]) {
  test('terminal frame closes a full slice at ' + hz + ' Hz', async t => {
    const g = await game(t);
    const m = g.scene.sliceManager;
    g.down();
    for (let i = 1; i <= hz * 4 && !m.fallingState; i++) {
      g.move(i * 23 / hz);
      assert.equal(g.frame(hz), 1);
    }
    assert.equal(m.fallingState.type, 'success');
    assert.equal(m.fallingState.chain.cutLen, H);
    assert.equal(m.fallingState.thicknessMm, 1.25);
    assert.equal(g.get('loupe-readout').textContent, '0.00 mm');
    assert.equal(g.get('footer-x').textContent, '0.00 mm');
    assert.equal(g.frame(hz), 1);
  });
}

test('shallow withdrawal rolls back the actual preview and can re-enter', async t => {
  const g = await game(t);
  const {sliceManager, potatoMesh} = g.scene;
  g.down();
  for (let i = 1; i <= 20; i++) { g.move(i * 0.3); g.frame(); }
  assert.ok(sliceManager.activeMesh.visible);
  g.move(-4);
  for (let i = 0; i < 45; i++) g.frame();
  assert.equal(sliceManager.activeMesh.visible, false);
  assert.equal(sliceManager.activeChain.initialized, false);
  const pos = potatoMesh.leftGeom.attributes.position;
  for (let i = 0; i < pos.count; i++) assert.equal(pos.getX(i), 0);
  g.move(10);
  g.frame();
  assert.ok(sliceManager.activeMesh.visible);
});

test('a static grip sleeps and a fresh drag wakes the loop', async t => {
  const g = await game(t);
  g.down();
  for (let i = 1; i <= 100; i++) { g.move(i * 0.28); g.frame(); }
  g.up();
  for (let i = 0; i < 300; i++) g.frame();
  assert.equal(g.frame(), 0);
  assert.ok(g.scene.sliceManager.activeMesh.visible);
  g.down();
  assert.equal(g.frame(), 1);
});

test('a failed attempt also schedules only once, and a fresh potato clears the detached piece', async t => {
  const g = await game(t);
  const m = g.scene.sliceManager;
  g.down();
  for (let i = 1; i <= 90; i++) { g.move(i * 0.28); g.frame(); }
  g.get('gl-canvas').pointermove({ pointerId: 1, clientX: -8, clientY: 26 });
  for (let i = 0; i < 90 && !m.fallingState; i++) g.frame();
  assert.equal(m.fallingState.type, 'snapped');
  assert.ok(m.fallingState.chain.cutLen < H);
  assert.equal(g.frame(), 1);
  g.get('btn-new-potato').click();
  g.frame();
  assert.deepEqual(m.parentGroup.children, [m.activeMesh]);
  assert.equal(m.fallingState, null);
  assert.equal(m.activeMesh.visible, false);
});

test('half-cut withdrawal preserves the rendered hinge and seam, then resumes the same slice', async t => {
  const g = await game(t);
  const { sliceManager: m, potatoMesh } = g.scene;
  g.down();
  for (let i = 1; i <= 100; i++) { g.move(i * 0.28); g.frame(); }
  for (let i = 0; i < 60; i++) g.frame();
  const len = m.activeChain.cutLen;
  const rootY = m.activeChain.y[0];
  assert.ok(len > 20 && len < 26);
  g.move(-8);
  for (let i = 0; i < 120; i++) g.frame();
  g.up();
  assert.equal(m.activeChain.cutLen, len);
  assert.equal(m.activeChain.y[0], rootY);
  assert.ok(m.activeMesh.visible && potatoMesh.seam.visible);
  assert.equal(m.fallingState, null);
  assert.match(g.get('footer-phase').textContent, /切口保留/);
  g.down();
  for (let i = 1; i <= 280 && !m.fallingState; i++) { g.move(i * 0.28); g.frame(); }
  assert.equal(m.fallingState.type, 'success');
  assert.equal(m.fallingState.chain.cutLen, H);
  assert.equal(potatoMesh.seam.visible, false);
  assert.equal(m.fallingSlices.length, 1);
});
