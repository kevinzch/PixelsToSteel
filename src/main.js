import { GRIND_DEFS, GRIND_ORDER, POTATO_W_MM, getSliceTier } from './constants/grinds.js';
import { StudioScene } from './scene/StudioScene.js';
import { CutPhysicsEngine } from './physics/CutPhysicsEngine.js';
import { SoundSynth } from './audio/SoundSynth.js';
import { RecordStore } from './storage/RecordStore.js';

const mainCanvas = document.getElementById('gl-canvas');
const loupeCanvas = document.getElementById('loupe-canvas');
const loupeContainer = document.getElementById('macro-loupe');
const loupeRuler = document.getElementById('loupe-ruler');
const loupeReadout = document.getElementById('loupe-readout');

const grindTraitText = document.getElementById('grind-trait-text');
const hudBestValue = document.getElementById('hud-best-value');
const btnAudio = document.getElementById('btn-audio');
const audioIcon = document.getElementById('audio-icon');
const audioLabel = document.getElementById('audio-label');
const btnRecords = document.getElementById('btn-records');

const telemetryStressPct = document.getElementById('telemetry-stress-pct');
const stressFill = document.getElementById('stress-fill');
const telemetrySpeed = document.getElementById('telemetry-speed');
const telemetrySuction = document.getElementById('telemetry-suction');
const telemetryBend = document.getElementById('telemetry-bend');

const dragHint = document.getElementById('drag-hint');
const toastBanner = document.getElementById('toast-banner');

const resultBanner = document.getElementById('result-banner');
const resultTitle = document.getElementById('result-title');
const resultBadge = document.getElementById('result-badge');
const resultDesc = document.getElementById('result-desc');
const btnNextCut = document.getElementById('btn-next-cut');

const footerX = document.getElementById('footer-x');
const footerRemain = document.getElementById('footer-remain');
const footerPhase = document.getElementById('footer-phase');
const btnSquarePotato = document.getElementById('btn-square-potato');
const btnNewPotato = document.getElementById('btn-new-potato');

const recordsModal = document.getElementById('records-modal');
const recordsBody = document.getElementById('records-body');
const btnCloseModal = document.getElementById('btn-close-modal');
const btnClearRecords = document.getElementById('btn-clear-records');

const studio = new StudioScene(mainCanvas, loupeCanvas, loupeContainer);
const physics = new CutPhysicsEngine();
const sound = new SoundSynth();
const recordStore = new RecordStore();

let toastTimeout = null;

function buildMacroRulerSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  loupeRuler.innerHTML = '';

  const mmToPct = (mm) => ((mm + 2.15) / 6.4) * 100;
  const x0 = mmToPct(0);

  const wallLine = document.createElementNS(ns, 'line');
  wallLine.setAttribute('x1', x0.toFixed(2));
  wallLine.setAttribute('x2', x0.toFixed(2));
  wallLine.setAttribute('y1', '8');
  wallLine.setAttribute('y2', '76');
  wallLine.setAttribute('stroke', 'rgba(139, 98, 56, 0.58)');
  wallLine.setAttribute('stroke-width', '0.6');
  wallLine.setAttribute('stroke-dasharray', '1.8,1.5');
  loupeRuler.appendChild(wallLine);

  const axis = document.createElementNS(ns, 'line');
  axis.setAttribute('x1', x0.toFixed(2));
  axis.setAttribute('x2', '92');
  axis.setAttribute('y1', '68');
  axis.setAttribute('y2', '68');
  axis.setAttribute('stroke', 'rgba(30, 27, 24, 0.48)');
  axis.setAttribute('stroke-width', '0.5');
  loupeRuler.appendChild(axis);

  for (let tenth = 0; tenth <= 35; tenth++) {
    const mm = tenth / 10;
    const xPct = mmToPct(mm);
    if (xPct > 92) break;

    const isMajor = tenth % 10 === 0;
    const isHalf = tenth % 5 === 0;
    const tickH = isMajor ? 7 : isHalf ? 4.5 : 2.5;

    const tick = document.createElementNS(ns, 'line');
    tick.setAttribute('x1', xPct.toFixed(2));
    tick.setAttribute('x2', xPct.toFixed(2));
    tick.setAttribute('y1', '68');
    tick.setAttribute('y2', (68 + tickH).toFixed(2));
    tick.setAttribute('stroke', isMajor ? 'rgba(30, 27, 24, 0.80)' : 'rgba(30, 27, 24, 0.45)');
    tick.setAttribute('stroke-width', isMajor ? '0.7' : '0.45');
    loupeRuler.appendChild(tick);

    if (isMajor && mm <= 3) {
      const txt = document.createElementNS(ns, 'text');
      txt.setAttribute('x', (xPct - 1.2).toFixed(2));
      txt.setAttribute('y', '80');
      txt.setAttribute('fill', '#1e1b18');
      txt.setAttribute('font-size', '5.5');
      txt.setAttribute('font-family', 'monospace');
      txt.textContent = `${mm}`;
      loupeRuler.appendChild(txt);
    }
  }
}
buildMacroRulerSvg();

function showToast(msg) {
  toastBanner.textContent = msg;
  toastBanner.classList.add('visible');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    toastBanner.classList.remove('visible');
  }, 3800);
}

function updateBestBadge() {
  const best = recordStore.getGrindRecord(physics.grindId).bestMm;
  hudBestValue.textContent = best !== null ? `${best.toFixed(2)} mm` : '暂无';
}

function updateActiveGrindUI() {
  const def = physics.grindDef;
  grindTraitText.textContent = `${def.symbol} ${def.shortName} · ${def.traitTag}`;
  document.querySelectorAll('.grind-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-grind') === physics.grindId);
  });
  updateBestBadge();
}
updateActiveGrindUI();

function renderRecordsModal() {
  const overall = recordStore.getOverallBest();
  const overallHtml = overall
    ? `<div class="overall-best-bar"><span>全局最薄全纪录（${GRIND_DEFS[overall.grindId].symbol} ${GRIND_DEFS[overall.grindId].shortName}）</span><strong class="mono-num">${overall.bestMm.toFixed(2)} mm</strong></div>`
    : `<div class="overall-best-bar"><span>全局最薄全纪录</span><strong>等待首位挑战者</strong></div>`;

  const itemsHtml = GRIND_ORDER.map((id) => {
    const meta = GRIND_DEFS[id];
    const rec = recordStore.getGrindRecord(id);
    const isActive = id === physics.grindId;
    const bestText = rec.bestMm !== null ? `${rec.bestMm.toFixed(2)} mm` : '尚无完整切片';
    const tierText = rec.bestMm !== null ? getSliceTier(rec.bestMm).label : '等待挑战';
    const uniText = rec.bestUniformityMm !== null ? `±${rec.bestUniformityMm.toFixed(2)} mm` : '--';
    const rate = rec.attemptCount > 0 ? Math.round((rec.successCount / rec.attemptCount) * 100) : 0;
    const historyHtml =
      rec.topHistory && rec.topHistory.length > 0
        ? `<div class="history-chips">${rec.topHistory
            .map((item, idx) => `<span class="history-chip mono-num">#${idx + 1} ${item.mm.toFixed(2)}mm</span>`)
            .join('')}</div>`
        : '';

    return `
      <div class="record-item ${isActive ? 'active-grind' : ''}">
        <div class="record-top">
          <strong>${meta.symbol} ${meta.name}${isActive ? ' · 当前' : ''}</strong>
          <span class="record-best-pill mono-num">${bestText}</span>
        </div>
        <p class="record-desc">${meta.description}</p>
        <div class="record-stats">
          <span>段位: <strong>${tierText}</strong></span>
          <span>均匀度: <strong class="mono-num">${uniText}</strong></span>
          <span>成功率: <strong class="mono-num">${rec.successCount}/${rec.attemptCount}</strong> (${rate}%)</span>
        </div>
        ${historyHtml}
      </div>
    `;
  }).join('');

  recordsBody.innerHTML = overallHtml + itemsHtml;
}

// =========================================================
// Grind Selector & Modal Event Bindings
// =========================================================
function forceReleaseDrag() {
  if (dragState.pointerId !== null) {
    try {
      mainCanvas.releasePointerCapture(dragState.pointerId);
    } catch (_) {
      // ignore if capture already released
    }
  }
  dragState.active = false;
  dragState.pointerId = null;
}

document.querySelectorAll('.grind-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    const g = btn.getAttribute('data-grind');
    const meta = GRIND_DEFS[g];
    if (!meta) return;

    forceReleaseDrag();
    physics.setGrind(g);
    studio.knifeMesh.setGrind(g);
    studio.sliceManager.resetActive();
    studio.potatoMesh.updateCutProfile(physics.wallX, null, null);
    sound.updateCutting(0, 0, 0, false);
    resultBanner.classList.add('hidden');

    updateActiveGrindUI();
    updateHudTelemetry();
    requestRender();

    showToast(`已切换至 ${meta.symbol} ${meta.name}：${meta.description}`);
  });
});

btnAudio.addEventListener('click', () => {
  sound.setEnabled(!sound.enabled);
  audioIcon.textContent = sound.enabled ? '🔊' : '🔇';
  audioLabel.textContent = sound.enabled ? '音效开' : '已静音';
});

btnRecords.addEventListener('click', () => {
  renderRecordsModal();
  recordsModal.classList.remove('hidden');
});
btnCloseModal.addEventListener('click', () => recordsModal.classList.add('hidden'));
recordsModal.addEventListener('click', (e) => {
  if (e.target === recordsModal) recordsModal.classList.add('hidden');
});
btnClearRecords.addEventListener('click', () => {
  recordStore.clearAll();
  updateBestBadge();
  renderRecordsModal();
  showToast('已重置本地全部纪录。');
});

function handleNextCut(newPotato = false) {
  forceReleaseDrag();
  if (newPotato || physics.wallX >= 22) {
    studio.sliceManager.clearAll();
    physics.resetForNextCut(true);
    if (newPotato) showToast('已换上一颗完整新鲜的半切土豆！');
  } else {
    studio.sliceManager.resetActive();
    physics.resetForNextCut(false);
  }
  sound.updateCutting(0, 0, 0, false);
  studio.potatoMesh.updateCutProfile(physics.wallX, null, null);
  resultBanner.classList.add('hidden');
  updateHudTelemetry();
  requestRender();
}

btnNextCut.addEventListener('click', () => handleNextCut(false));
btnSquarePotato.addEventListener('click', () => handleNextCut(false));
btnNewPotato.addEventListener('click', () => handleNextCut(true));

// =========================================================
// Freehand 2D Pointer Drag Controls (Virtual Hand Coupling)
// =========================================================
const dragState = {
  active: false,
  pointerId: null,
  startPxX: 0,
  startPxY: 0,
  startHandXMm: 0,
  startHandYMm: 0
};

mainCanvas.addEventListener('pointerdown', (e) => {
  if (physics.phase === 'success' || physics.phase === 'snapped') return;
  sound.ensureContext();
  mainCanvas.setPointerCapture(e.pointerId);
  dragHint.style.opacity = '0';

  dragState.active = true;
  dragState.pointerId = e.pointerId;
  dragState.startPxX = e.clientX;
  dragState.startPxY = e.clientY;
  dragState.startHandXMm = physics.tipXMm;
  dragState.startHandYMm = physics.tipYMm;
  physics.setTargetTip(physics.tipXMm, physics.tipYMm);
  requestRender();
});

mainCanvas.addEventListener('pointermove', (e) => {
  if (!dragState.active || dragState.pointerId !== e.pointerId) return;
  if (physics.phase === 'success' || physics.phase === 'snapped') return;

  const dxPx = e.clientX - dragState.startPxX;
  const dyPx = e.clientY - dragState.startPxY;
  const { dxMm, dyMm } = studio.screenDeltaToMm(dxPx, dyPx);

  physics.setTargetTip(dragState.startHandXMm + dxMm, dragState.startHandYMm + dyMm);
  requestRender();
});

function stopDrag(e) {
  if (dragState.pointerId === e.pointerId) {
    forceReleaseDrag();
    physics.releaseHand();
    requestRender();
  }
}
mainCanvas.addEventListener('pointerup', stopDrag);
mainCanvas.addEventListener('pointercancel', stopDrag);

// =========================================================
// Physics Callbacks & Telemetry Sync
// =========================================================
const physicsCallbacks = {
  onSkinBite() {
    sound.playSkinBite();
  },
  onSuccess(outcome) {
    forceReleaseDrag();
    sound.updateCutting(0, 0, 0, false);
    sound.playBoardTap();
    const { isNewBest } = recordStore.recordSuccess(
      outcome.grindId,
      outcome.achievedMm,
      outcome.uniformityMm
    );
    updateBestBadge();

    studio.potatoMesh.updateCutProfile(physics.wallX, null, null);
    studio.sliceManager.spawnCompletedSlice(
      outcome.prevWallX,
      outcome.path,
      outcome.achievedMm,
      outcome.grindId
    );

    const def = GRIND_DEFS[outcome.grindId] || GRIND_DEFS.flat;
    const tier = getSliceTier(outcome.achievedMm);
    resultTitle.textContent = `完整切片！厚度 ${outcome.achievedMm.toFixed(2)} mm`;
    resultTitle.style.color = 'var(--success)';
    resultBadge.textContent = isNewBest ? `🎉 刷新${def.shortName}最薄纪录！` : tier.label;
    resultBadge.style.background = isNewBest ? 'rgba(180, 83, 9, 0.14)' : 'rgba(21, 128, 61, 0.12)';
    resultBadge.style.color = isNewBest ? 'var(--warning)' : 'var(--success)';

    let releaseNote = '';
    if (outcome.clingsToBlade) {
      releaseNote = `${def.shortName}湿润淀粉液膜使柔韧薄片短暂贴附在刀面上，随后缓缓剥离落板。`;
    } else if (outcome.grindId === 'convex') {
      releaseNote = '蛤刃凸磨外弧自然顶开土豆片并引入空气，薄片柔韧离刀落板！';
    } else if (outcome.grindId === 'widebevel') {
      releaseNote = '薄片越过镐线折角后阻力骤降并自然脱附，柔顺铺落菜板！';
    } else if (outcome.grindId === 'sgrind') {
      releaseNote = 'S型研磨空气凹槽让薄片悬空脱离，全程丝滑低阻、几乎零粘连！';
    } else if (outcome.grindId === 'singlebevel') {
      releaseNote = '单面片刃里漉气室有效减少接触面积，薄片顺畅离刀落板！';
    } else {
      releaseNote = '切片较厚，自重平稳倾倒在桧木菜板上。';
    }

    resultDesc.textContent = `切面均匀度 ±${outcome.uniformityMm.toFixed(2)} mm。${releaseNote}`;
    btnNextCut.textContent = physics.wallX >= 22 ? '换新土豆继续' : '继续切下一片';
    resultBanner.classList.remove('hidden');
    requestRender();
  },
  onFail(outcome) {
    forceReleaseDrag();
    sound.updateCutting(0, 0, 0, false);
    sound.playTear();
    recordStore.recordAttemptFailure(outcome.grindId);

    studio.potatoMesh.updateCutProfile(physics.wallX, null, outcome.notchPath);
    studio.sliceManager.spawnBrokenSlice(physics.wallX, outcome.notchPath, outcome.grindId);

    const pct = Math.round(outcome.progress * 100);
    resultTitle.textContent = `${outcome.tag}（完成度 ${pct}%）`;
    resultTitle.style.color = 'var(--danger)';
    resultBadge.textContent = `入刀约 ${outcome.avgEntryMm.toFixed(2)} mm`;
    resultBadge.style.background = 'rgba(185, 28, 28, 0.12)';
    resultBadge.style.color = 'var(--danger)';
    resultDesc.textContent = outcome.reason;
    btnNextCut.textContent = '削平重来';
    resultBanner.classList.remove('hidden');
    requestRender();
  }
};

function updateHudTelemetry() {
  const localX = physics.localXMm;
  const xLabel = localX <= 0.02 ? '墙外空气' : `${localX.toFixed(2)} mm`;
  loupeReadout.textContent = localX <= 0.02 ? '墙外' : `${localX.toFixed(2)} mm`;
  loupeReadout.style.color = localX <= 0.04 ? 'var(--danger)' : 'var(--accent-steel)';

  footerX.textContent = xLabel;
  footerRemain.textContent = `${Math.max(0, POTATO_W_MM - physics.wallX).toFixed(1)} mm`;

  const phaseMap = {
    aiming: dragState.active ? '对准入刀位置中' : '悬停待命',
    cutting: `下切中 ${Math.round(physics.progress * 100)}%`,
    success: '切片完成',
    snapped: '薄片撕裂'
  };
  footerPhase.textContent = phaseMap[physics.phase] || '';

  const stressPct = Math.round(Math.max(0, Math.min(1, physics.stress)) * 100);
  telemetryStressPct.textContent = `${stressPct}%`;
  stressFill.style.width = `${stressPct}%`;
  stressFill.style.background =
    stressPct >= 70 ? 'var(--danger)' : stressPct >= 40 ? 'var(--warning)' : 'var(--success)';

  const resPct = physics.phase === 'cutting' ? Math.round(physics.resistance * 100) : 0;
  telemetrySpeed.textContent = `${resPct}%`;
  telemetrySpeed.style.color = resPct > 72 ? 'var(--warning)' : 'var(--text-ink)';

  const sucPct = physics.phase === 'cutting' ? Math.min(100, Math.round((physics.suction / 1.55) * 100)) : 0;
  telemetrySuction.textContent = `${sucPct}%`;
  telemetrySuction.style.color = sucPct > 65 ? 'var(--warning)' : 'var(--text-ink)';

  telemetryBend.textContent = physics.phase === 'cutting' ? `±${physics.bendDeviationMm.toFixed(2)}mm` : '--';
  telemetryBend.style.color = physics.bendDeviationMm > 0.45 ? 'var(--danger)' : 'var(--text-ink)';
}

// =========================================================
// Fixed 120Hz Physics + On-Demand Render Loop
// =========================================================
const FIXED_DT = 1 / 120;
let accumulator = 0;
let lastNow = performance.now();
let rafId = null;
let renderRequested = true;

function requestRender() {
  renderRequested = true;
  if (rafId === null) {
    lastNow = performance.now();
    rafId = requestAnimationFrame(animate);
  }
}

window.addEventListener('resize', () => {
  studio.resize();
  requestRender();
});

function animate(now) {
  rafId = null;
  const frameDt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
  lastNow = now;
  accumulator += frameDt;

  while (accumulator >= FIXED_DT) {
    physics.step(FIXED_DT, physicsCallbacks);
    accumulator -= FIXED_DT;
  }

  sound.updateCutting(
    physics.vDownMmS,
    physics.suction,
    physics.resistance,
    physics.phase === 'cutting'
  );

  if (physics.phase === 'cutting') {
    studio.potatoMesh.updateCutProfile(physics.wallX, physics.cutPath, null);
    studio.sliceManager.updateActiveCut(
      frameDt,
      physics.wallX,
      physics.cutPath,
      physics.tipXMm,
      physics.tipYMm,
      physics.velYMmS,
      physics.avgCurrentThicknessMm,
      physics.grindId
    );
  }
  studio.sliceManager.update(frameDt, physics.tipXMm, physics.tipYMm);
  studio.knifeMesh.updateVisualState(
    physics.tipXMm,
    physics.tipYMm,
    physics.submergedDepthMm,
    physics.stress
  );
  studio.updateHandGuide(
    physics.tipXMm,
    physics.tipYMm,
    physics.handXMm,
    physics.handYMm,
    dragState.active && physics.phase === 'cutting'
  );
  const cameraSettling = studio.updateCameras(physics.wallX, physics.tipYMm);
  studio.renderFrame();

  updateHudTelemetry();

  const physicsMoving =
    (physics.phase === 'aiming' || physics.phase === 'cutting') &&
    (physics.handLagMm > 0.04 ||
      Math.abs(physics.velYMmS) > 0.25 ||
      Math.abs(physics.velXMmS) > 0.25 ||
      physics.vDownMmS > 0.5 ||
      physics.stress > 0.01);

  const shouldContinue =
    dragState.active ||
    studio.sliceManager.fallingState !== null ||
    cameraSettling ||
    physicsMoving;

  renderRequested = false;
  if (shouldContinue || renderRequested) {
    rafId = requestAnimationFrame(animate);
  }
}

updateHudTelemetry();
requestRender();
