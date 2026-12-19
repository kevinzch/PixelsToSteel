import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { CutPhysicsEngine } from '../src/physics/CutPhysicsEngine.js';
import { AttachedStrip } from '../src/physics/PotatoMaterial.js';
import { WetFilm } from '../src/physics/WetFilm.js';
import { GRIND_DEFS, GRIND_ORDER, POTATO_H_MM as H } from '../src/constants/grinds.js';
import { SliceRibbonManager } from '../src/scene/SliceRibbonMesh.js';

const dt = 1/120;
function tick(p, x, y, n = 1, events = {}) {
  p.setTargetTip(x,y);
  for (let i=0; i<n; i++) p.step(dt,events);
}

function halfCut() {
  const p = new CutPhysicsEngine();
  p.aimThickness(0.6);
  for (let i=0; i<166; i++) tick(p,0.6,51-i/6);
  tick(p,0.6,23,90);
  assert.equal(p.phase,'cutting');
  return p;
}

function complete(h, moisture, id='flat') {
  const p = new CutPhysicsEngine(), m = new SliceRibbonManager(new Group());
  p.setGrind(id);
  p.strip.moisture = moisture;
  p.aimThickness(h);
  for (let i=0; i<400 && !p.lastOutcome; i++) tick(p,h,51-i/6);
  const o = p.lastOutcome;
  assert.equal(o.type,'success',id+' '+h);
  m.spawnCompletedSlice(o.prevWallX,o.path,o.achievedMm,id,p.strip);
  assert.equal(o.bondedMm,m.peelResult.initial);
  return {p,m};
}

test('a crack nucleates at a thin section, grows under overload and stays in material coordinates', () => {
  const s = new AttachedStrip();
  const path = [{y:H,x:2.5},{y:24,x:2.5},{y:23,x:0.35},{y:22,x:2.5},{y:19,x:2.5}];
  for(let i=0;i<60;i++) s.solve(dt,path,2.5,19,-10,'flat');
  const d = s.damage;
  for(let i=0;i<50 && !d.crack;i++) d.advance(dt,path,s,2.5,0,1);
  assert.equal(d.depth,23);
  assert.ok(d.crack > 0 && d.crack < 0.1);
  assert.ok(d.atDepth(23) > d.atDepth(24));
  assert.equal(d.atDepth(2),0);
  const before = d.crack;
  for(let i=0;i<5;i++) d.advance(dt,path,s,2.5,0,1);
  assert.ok(d.crack > before && d.crack < 1);
  const stored = d.damage.slice();
  path.push({y:7,x:2.5});
  s.solve(dt,path,2.5,7,-10,'flat');
  assert.equal(d.depth,23);
  assert.deepEqual(d.damage,stored);
});

test('hand release and withdrawal unload stress without healing the slit or growing the crack', () => {
  const p = halfCut();
  tick(p,2.1,22,70);
  const d = p.strip.damage;
  assert.ok(d.crack > 0 && d.crack < 1);
  const prev = d.damage.slice(), front = d.front.slice();
  p.releaseHand();
  for (let i=0;i<240;i++) p.step(dt);
  assert.equal(p.stress,0);
  assert.deepEqual(d.damage,prev);
  tick(p,0.6,53,200);
  assert.equal(p.phase,'paused');
  assert.equal(p.strip.film.length,0);
  assert.deepEqual(d.front,front);
  tick(p,0.6,34,160);
  assert.ok(p.inGroove);
  assert.deepEqual(d.front,front);
  assert.deepEqual(d.damage,prev);
  p.resetForNextCut(true);
  assert.equal(d.peak + d.crack + d.depth,0);
  assert.ok(d.damage.every(x=>x===0));
});

test('the crack separates the upper fragment exactly once and leaves the root attached', () => {
  const p = halfCut(), m = new SliceRibbonManager(new Group());
  const history = [], events = [];
  for(let k=0;k<140;k++) {
    tick(p,2.1,22,1,{onFail(o){
      events.push(o);
      m.spawnBrokenSlice(o.prevWallX ?? p.wallX, o.fragment, o.grindId, p.strip);
    }});
    if (!p.lastOutcome) {
      m.updateActiveCut(dt,0,p.cutPath,p.tipXMm,p.tipYMm,p.velYMmS,p.avgCurrentThicknessMm,p.grindId,p.strip);
      if (p.strip.damage.crack > 0) {
        history.push(p.strip.damage.crack);
        m.syncGeometry();
        assert.ok(m.activeDetail.mesh.visible);
      }
    }
  }
  assert.ok(history.length > 10 && history.every((v,i)=>v<1 && (!i || v>=history[i-1])));
  assert.equal(events.length,1);
  const o = events[0], free = m.fallingState.chain;
  assert.ok(o.fractureDepth > 0 && o.fractureDepth < p.strip.length);
  assert.equal(free.cutLen, o.fractureDepth);
  assert.equal(free.cutLen + m.activeChain.cutLen, p.strip.length);
  assert.ok(m.activeMesh.visible);
  assert.ok(Math.hypot(free.x[0]-m.activeChain.x.at(-1),free.y[0]-m.activeChain.y.at(-1)) < 1e-4);
  assert.ok(o.notchPath.at(-1).y < o.fragment.at(-1).y);
  m.syncGeometry();
  assert.equal(m.activeDetail.mesh.visible,false);
  const before = m.activeChain.x.slice();
  for(let i=0;i<60;i++) m.update(dt,p.tipXMm,p.tipYMm);
  assert.deepEqual(m.activeChain.x,before);
  const max = Math.max(...o.notchPath.map(q=>q.base+q.x));
  p.resetForNextCut();
  assert.equal(p.wallX,max);
});

test('film needs close contact to form, survives a small opening, and breaks beyond reach', () => {
  const f = new WetFilm(3);
  function expose(gap,n=1,slip=0) {
    for(let i=0;i<n;i++) {
      f.begin();
      f.wet(1,dt,1,gap,10,0.6,slip,1,GRIND_DEFS.flat.physics);
      f.measure(6);
    }
  }
  expose(0.7,50);
  assert.equal(f.count,0);
  expose(0.1,30);
  const strength=f.bond[1];
  assert.ok(strength > 0.7);
  expose(0.7,3);
  assert.equal(f.count,1);
  expose(0.1,50,100);
  assert.ok(f.bond[1] < strength);
  expose(1.3);
  assert.equal(f.length + f.coverage,0);
});

test('wet segments peel individually while the outer portion folds under gravity', () => {
  const {p,m} = complete(0.6,1);
  const fs = m.fallingState, film = fs.film;
  const sequence = [film.count];
  const top = fs.chain.y.at(-1);
  let partial = false, released = 0, last = 0;
  m.onPeel = (rows,end) => { released += rows; if(end) last++; };
  for(let i=0;i<200 && m.fallingState;i++) {
    const previous = film.bond.slice();
    m.update(dt,p.tipXMm,0);
    if (film.count !== sequence.at(-1)) sequence.push(film.count);
    assert.ok(film.bond.every((b,j)=>b<=previous[j]));
    if(film.count && fs.chain.y.at(-1) < top - 4) partial = true;
    m.syncGeometry();
    if (m.fallingState) assert.equal(fs.detail.mesh.visible,film.count>0);
  }
  assert.ok(partial);
  assert.ok(sequence.length>6);
  assert.equal(released,sequence[0]);
  assert.equal(last,1);
  assert.equal(sequence.at(-1),0);
  assert.equal(m.fallingState,null);
  assert.ok(m.peelResult.seconds>0.2 && m.peelResult.seconds<1.5);
  assert.equal(m.peelResult.remaining,0);
});

test('moisture affects physical resistance, bond length and release time; a dry face has no film', () => {
  const runs = [0,0.5,1].map(wet=>{
    const {p,m}=complete(0.6,wet);
    for(let i=0;i<170;i++) m.update(dt,p.tipXMm,0);
    return [m.peelResult.initial,m.peelResult.seconds,p.peakResistance];
  });
  assert.deepEqual(runs[0].slice(0,2),[0,0]);
  for(let i=0;i<3;i++) assert.ok(runs[2][i]>runs[1][i] && runs[1][i]>runs[0][i]);
});

test('all grinds release finite wet pieces, with the flat grind retaining more than the relieved surface', () => {
  const results = {};
  for(const id of GRIND_ORDER) for(const mm of [0.6,1.2,2.5,5]) {
    const {p,m}=complete(mm,1,id);
    const fs=m.fallingState;
    for(let i=0;i<300 && m.fallingState;i++) m.update(dt,p.tipXMm,0);
    assert.equal(m.peelResult.remaining,0);
    assert.ok(fs.chain.y.every(Number.isFinite));
    assert.equal(m.fallingState,null,id+' '+mm);
    if(mm===0.6) results[id]=m.peelResult.seconds;
  }
  assert.ok(results.flat > results.sgrind);
});

test('the next cut cannot drag a wet piece or inherit its damage, contact or overlay', () => {
  function run(nextX) {
    const {p,m}=complete(0.6,1);
    const fs=m.fallingState;
    assert.ok(fs.film.count>0);
    m.releasePreviousCut();
    m.resetActive();
    p.resetForNextCut();
    assert.equal(p.strip.film.length,0);
    assert.equal(fs.film.count,0);
    assert.equal(m.peelResult,null);
    for(let i=0;i<15;i++) m.update(dt,nextX,12);
    const positions=fs.chain.x.slice();
    let disposed=0;
    fs.detail.mesh.geometry.addEventListener('dispose',()=>disposed++);
    m.clearAll();
    assert.equal(disposed,1);
    return positions;
  }
  assert.deepEqual(run(-9),run(16));
});
