import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { GRIND_ORDER, POTATO_H_MM as H } from '../src/constants/grinds.js';
import { CutPhysicsEngine } from '../src/physics/CutPhysicsEngine.js';
import { measure, sample } from '../src/physics/SurfaceProfile.js';
import { SliceRibbonManager } from '../src/scene/SliceRibbonMesh.js';
import { PotatoMesh } from '../src/scene/PotatoMesh.js';
import { RecordStore } from '../src/storage/RecordStore.js';

const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-8, [a,b].join(' != '));
const dt = 1 / 120;

function finish(p, boundary) {
  p.cutPath = boundary.map(([y, x]) => ({y, base: p.surfaceAt(y), x: x - p.surfaceAt(y)}));
  p._triggerSuccess({});
  return p.lastOutcome;
}

test('a linear profile has the same score and deviation at all sampling densities', () => {
  for (const rows of [[46,23,0],[46,41,36,31,26,23,0],[46,23,20,15,10,5,0]]) {
    const p = new CutPhysicsEngine();
    const result = finish(p, rows.map(y => [y, 1 + y*0.8/H]));
    close(result.achievedMm, 1.4);
    close(result.uniformityMm, 0.8/Math.sqrt(12));
    close(p.wallX, 1.4);
  }
});

test('an uneven surface remains visible and contributes knots to the next slice', () => {
  const p = new CutPhysicsEngine({ autoSquare: false });
  const first = finish(p, [[H,1],[23,2],[0,1]]);
  close(first.achievedMm, 1.5);
  p.resetForNextCut();
  const mesh = new PotatoMesh({map:null, normalMap:null}, {map:null, normalMap:null, roughnessMap:null});
  mesh.updateCutProfile(p.wallX, null, null, p.surface);
  const face = mesh.leftGeom.attributes.position;
  const xs = Array.from({length:face.count}, (_,i) => face.getX(i));
  close(Math.min(...xs),1);
  close(Math.max(...xs),2);
  const second = finish(p, [[H,4],[0,4]]);
  close(second.minMm, 2);
  close(second.maxMm, 3);
  close(second.achievedMm, 2.5);
  close(first.achievedMm + second.achievedMm, p.wallX);
  const m = new SliceRibbonManager(new Group());
  m.spawnCompletedSlice(first.achievedMm,second.path,second.achievedMm);
  close(m.fallingState.chain.thick[14],2);
  close(m.fallingState.chain.x[14],3);
  close(m.fallingState.chain.thick[0],3);
});

test('an old ridge crossing cannot produce a negative-thickness success', () => {
  const p = new CutPhysicsEngine({ autoSquare: false });
  finish(p, [[H,1],[23,3],[0,1]]);
  p.resetForNextCut();
  const result = finish(p, [[H,2],[0,2]]);
  assert.equal(result.type, 'snapped');
  assert.ok(result.notchPath.every(pt => pt.x >= 0));
  p.resetForNextCut();
  close(p.wallX,3);
});

test('the last complete slice is not truncated by the refill threshold', () => {
  const p = new CutPhysicsEngine();
  p.wallX = 21;
  const result = finish(p, [[H,24],[0,24]]);
  close(result.achievedMm, 3);
  close(p.wallX, 24);
  assert.equal(p.needsRefill,true);
  assert.equal(p.resetForNextCut(),true);
  close(p.wallX,0);
});

test('ultrathin mesh and score agree, and manual trimming removes the deepest ridge', () => {
  const p = new CutPhysicsEngine();
  const result = finish(p, [[H,0.08],[0,0.08]]);
  const m = new SliceRibbonManager(new Group());
  m.spawnCompletedSlice(0,result.path,result.achievedMm);
  close(m.fallingState.chain.thick[2],0.08);
  p.resetForNextCut();
  p.cutPath = [{y:H,base:0.08,x:1},{y:25,base:0.08,x:1.52}];
  p.squareFace();
  p.resetForNextCut();
  close(p.surfaceAt(0),1.6);
  close(p.surfaceAt(H),1.6);
});

test('partial withdrawal follows the existing groove without counting its depth twice', () => {
  const p = new CutPhysicsEngine();
  for (let i=0;i<170;i++) {
    p.setTargetTip(1.25, 51-i/6);
    p.step(dt);
  }
  const cut = structuredClone(p.cutPath), progress = p.progress;
  p.setTargetTip(1.25,38);
  for (let i=0;i<100;i++) p.step(dt);
  assert.ok(p.inGroove);
  assert.equal(p.phase,'cutting');
  assert.equal(p.progress,progress);
  assert.deepEqual(p.cutPath, cut);
  close(p.tipXMm,sample(cut,p.tipYMm));
});

for (const preset of GRIND_ORDER) {
  test(preset + ' keeps all six thicknesses attached on full withdrawal and scores only once', () => {
    for (const x of [0.8,1.5,2.19,2.21,3,5]) {
      const p = new CutPhysicsEngine();
      p.setGrind(preset);
      let success=0, contact=0, pause=0;
      const events = {
        onSuccess() { success++; },
        onSkinBite() { contact++; },
        onWithdraw(keep) { assert.ok(keep); pause++; },
        onFail(outcome) { assert.fail(outcome.tag); }
      };
      const run = (y,n=1) => {
        p.setTargetTip(x,y);
        for (let j=0;j<n;j++) p.step(dt,events);
      };
      run(51,90);
      for(let i=1;i<=168;i++) run(51-i/6);
      run(23,120);
      const cut = structuredClone(p.cutPath), progress = p.progress;
      assert.ok(progress>0.45 && progress<0.55);
      run(57,220);
      p.releaseHand();
      assert.equal(p.phase,'paused');
      assert.deepEqual(p.cutPath,cut);
      assert.equal(p.progress,progress);
      assert.equal(p.lastOutcome,null);
      assert.equal(success,0);
      close(p.wallX,0);
      for(let i=0;i<420;i++) run(57-i/6);
      assert.equal(p.phase,'success');
      assert.deepEqual([success,contact,pause],[1,1,1]);
      close(measure(p.cutPath).height,H);
      close(p.lastOutcome.achievedMm,p.wallX);
      assert.ok(p.cutPath.every((pt,i,a) => i===0 || pt.y<a[i-1].y));
    }
  });
}

test('the V1.2 board isolates legacy scores, tolerates malformed data and uses display precision', t => {
  const old = 'pixels_to_steel_records_v1', current = 'pixels_to_steel_records_v2';
  const data = new Map([[old,JSON.stringify({flat:{bestMm:0.7}})],
    [current,JSON.stringify({flat:{bestMm:'bad', topHistory:[null,{mm:'bad'}]}})]]);
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true, value:{
    getItem:k=>data.get(k), setItem:(k,v)=>data.set(k,v)
  }});
  t.after(()=>{if(previous) Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;});
  const store = new RecordStore();
  assert.equal(store.getOverallBest(),null);
  assert.deepEqual(store.data.flat.topHistory,[]);
  assert.equal(store.legacy.flat.bestMm,0.7);
  assert.ok(store.recordSuccess('flat',1.404,0.2).isNewBest);
  assert.equal(store.recordSuccess('flat',1.401,0.1).isNewBest,false);
  assert.equal(new RecordStore().data.flat.bestMm,1.4);
  store.clearAll();
  assert.equal(new RecordStore().legacy.flat.bestMm,0.7);
});

test('the preview threshold uses peak depth, with 8% included in the persistent range', () => {
  for (const ratio of [0.0799, 0.08, 0.0801]) {
    const p = new CutPhysicsEngine();
    const rootY = H * (1 - ratio);
    p.cutPath = [{ y: H, base: 0, x: 1 }, { y: rootY, base: 0, x: 1 }];
    p.phase = 'cutting';
    p.progress = ratio;
    p.minYReachedMm = rootY;
    p.tipXMm = 1;
    p.tipYMm = H - 0.1;
    p.setTargetTip(1, H + 10);
    for (let k = 0; k < 120; k++) p.step(dt);
    assert.equal(p.phase, ratio < 0.08 ? 'aiming' : 'paused');
    assert.equal(p.cutPath.length, ratio < 0.08 ? 0 : 2);
    assert.equal(p.lastOutcome, null);
  }
});
