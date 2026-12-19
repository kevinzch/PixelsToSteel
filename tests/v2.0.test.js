import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { GRIND_ORDER, POTATO_H_MM as H } from '../src/constants/grinds.js';
import { CutPhysicsEngine } from '../src/physics/CutPhysicsEngine.js';
import { AttachedStrip } from '../src/physics/PotatoMaterial.js';
import { SliceRibbonManager } from '../src/scene/SliceRibbonMesh.js';

const dt = 1 / 120;
const sizes = [0.6, 1.2, 2.5, 5];

function move(p, x, y, ticks = 1) {
  p.setTargetTip(x, y);
  for (let k = 0; k < ticks; k++) p.step(dt);
}

function stroke(mm, grindId = 'flat', speed = 20, depth = 30) {
  const p = new CutPhysicsEngine();
  p.setGrind(grindId);
  assert.ok(p.aimThickness(mm));
  move(p, mm, H + 5, 100);
  for (let k = 1; k < 500 && !p.lastOutcome && p.submergedDepthMm < depth; k++) {
    move(p, mm, H + 5 - k * dt * speed);
  }
  return p;
}

for (const id of GRIND_ORDER) {
  test(id + ' responds to thickness in motion, resistance and actual strip curvature', () => {
    let prev;
    for (const mm of sizes) {
      const p = stroke(mm, id);
      assert.equal(p.phase, 'cutting');
      assert.ok(Math.abs(p.submergedDepthMm - 30) < 0.25);
      assert.ok(p.strip.bendMm > 0 && p.resistance > 0 && p.resistance < 1);
      assert.equal(p.stress, 0);
      if (prev) {
        assert.ok(p.strip.bendMm < prev.strip.bendMm);
        assert.ok(p.handLagMm > prev.handLagMm);
        assert.ok(p.resistance > prev.resistance);
      }
      prev = p;
    }
  });
}

test('a narrow section bends locally without stretching the strip', () => {
  function solve(thin) {
    const strip = new AttachedStrip();
    const path = [{y:H,x:3}, {y:28,x:3}, {y:26,x:thin}, {y:22,x:thin}, {y:20,x:3}, {y:16,x:3}];
    for (let i = 0; i < 120; i++) strip.solve(dt, path, 3, 16, -20, 'flat');
    let arc = 0;
    for (let i = 1; i < strip.count; i++) {
      arc += Math.hypot(strip.x[i] - strip.x[i - 1], strip.y[i] - strip.y[i - 1]);
    }
    assert.ok(Math.abs(arc - 30) < 1e-8);
    return strip;
  }
  const local = solve(0.6), uniform = solve(3);
  assert.ok(local.curvature[8] > uniform.curvature[8] * 5);
  assert.ok(local.bendMm > uniform.bendMm);
  assert.ok(local.weakMm < 1);
});

test('sustained lateral displacement tears thin slices earlier and leaves thick slices attached', () => {
  const limits = sizes.map(mm => {
    const p = new CutPhysicsEngine();
    move(p, mm, 51, 90);
    for (let i = 0; i < 166; i++) move(p, mm, 51 - i / 6);
    move(p, mm, 23, 90);
    let k = 0;
    while (!p.lastOutcome && k < 150) { move(p, mm + 1.5, 22); k++; }
    if (p.lastOutcome) assert.equal(p.lastOutcome.tag, '局部弯折撕裂');
    return { k, phase: p.phase, stress: p.stress };
  });
  assert.deepEqual(limits.map(r => r.phase), ['snapped', 'snapped', 'cutting', 'cutting']);
  assert.ok(limits[0].k < limits[1].k);
  assert.ok(limits[2].stress > limits[3].stress);
});

test('withdrawal unloads the elastic strip and preserves its path and peak metrics', () => {
  for (const mm of sizes) {
    const p = stroke(mm);
    const before = structuredClone(p.cutPath);
    const peak = p.strip.peakBendMm;
    assert.equal(p.aimThickness(2), false);
    move(p, mm, H + 7, 200);
    assert.equal(p.phase, 'paused');
    assert.equal(p.aimThickness(2), false);
    assert.ok(p.strip.bendMm < 0.001);
    assert.ok(p.strip.peakBendMm >= peak);
    assert.equal(p.stress, 0);
    assert.ok(p.cutPath.length >= before.length);
    assert.deepEqual(p.cutPath.slice(0, before.length), before);
    move(p, mm, -8, 300);
    assert.equal(p.phase, 'success');
    assert.ok(p.lastOutcome.peakBendMm >= peak);
    assert.equal(p.lastOutcome.peakResistance, p.peakResistance);
    p.resetForNextCut();
    assert.equal(p.strip.peakBendMm + p.peakResistance, 0);
    assert.ok(p.aimThickness(1.2));
    assert.ok(Math.abs(p.localXMm - 1.2) < 1e-9);
  }
});

test('presets respect the remaining material and reject invalid thicknesses', () => {
  const p = new CutPhysicsEngine();
  p.wallX = 21;
  assert.ok(p.aimThickness(2.5));
  for (const mm of [NaN, 0, -1, Infinity, 5]) assert.equal(p.aimThickness(mm), false);
  assert.equal(p.handXMm, 23.5);
  assert.equal(p.tipXMm, 23.5);
});

test('fast drag peaks stay distinguishable without saturating', () => {
  const peaks = sizes.map(mm => stroke(mm, 'flat', 92, H).lastOutcome.peakResistance);
  assert.ok(peaks[0] > 0.6 && peaks.at(-1) < 1);
  for (let i = 1; i < peaks.length; i++) assert.ok(peaks[i] > peaks[i-1]);
});

test('detachment transfers the curved pose and thick slices settle without launching', () => {
  for (const mm of [...sizes, 10]) {
    const p = stroke(mm, 'flat', 20, H);
    const m = new SliceRibbonManager(new Group());
    const o = p.lastOutcome;
    assert.equal(o.type, 'success');
    m.spawnCompletedSlice(o.prevWallX, o.path, o.achievedMm, o.grindId, p.strip);
    const c = m.fallingState.chain;
    for (let i = 0; i < c.count; i++) {
      assert.ok(Math.hypot(c.x[i] - p.strip.x[i], c.y[i] - p.strip.y[i]) < 1e-5);
    }
    for (let i = 0; i < 240 && m.fallingState; i++) {
      m.update(dt, mm, 0);
      assert.ok(c.y.every(y => Number.isFinite(y) && y >= 0 && y < H + 0.5));
    }
    assert.equal(m.fallingState, null);
    assert.ok(c.y.every(y => Math.abs(y - mm / 2) < 0.5));
  }
});

test('120 trajectories keep finite state, clear suction and emit exactly one terminal event', () => {
  let cases = 0;
  for (const grind of GRIND_ORDER) {
    for (const mm of [0.4, ...sizes]) {
      for (const mode of ['slow', 'fast', 'withdraw', 'lateral']) {
        const label = [grind, mm, mode].join(' ');
        const p = new CutPhysicsEngine();
        p.setGrind(grind);
        p.aimThickness(mm);
        const events = [];
        const record = event => events.push(event.type);
        const callbacks = { onSuccess: record, onFail: record };
        function tick(x, y) {
          p.setTargetTip(x, y);
          p.step(dt, callbacks);
          const s = p.strip;
          assert.ok([p.tipXMm, p.tipYMm, p.velYMmS, p.stress, p.resistance, p.suction,
            s.bendMm, s.strain, s.reaction, s.wetContact, s.motion].every(Number.isFinite), label);
          assert.ok(p.resistance >= 0 && p.resistance <= 1, label);
          if (s.contact === 0 || p.lastOutcome) assert.equal(p.suction, 0, label);
        }

        const speed = mode === 'fast' ? 100 : mode === 'slow' ? 10 : 20;
        for (let i = 0; p.progress < 0.45 && !p.lastOutcome && i < 500; i++) {
          tick(mm, H + 5 - i * dt * speed);
        }
        if (mode === 'withdraw') {
          for (let i = 0; i < 160; i++) tick(mm, H + 6);
          assert.equal(p.phase, 'paused', label);
          assert.equal(p.strip.wetContact, 0, label);
          assert.equal(events.length, 0, label);
        }
        if (mode === 'lateral') {
          const holdY = p.tipYMm - 1;
          for (let i = 0; i < 150; i++) tick(mm + 1.5, holdY);
        }
        const start = p.tipYMm;
        for (let i = 1; !p.lastOutcome && i < 800; i++) {
          tick(mode === 'lateral' ? mm + 1.5 : mm, start - i * dt * speed);
        }
        tick(mm, -10);
        assert.ok(p.lastOutcome, label);
        assert.deepEqual(events, [p.phase], label);
        assert.ok(p.strip.x.every(Number.isFinite) && p.strip.y.every(Number.isFinite), label);
        cases++;
      }
    }
  }
  assert.equal(cases, 120);
});
