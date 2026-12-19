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

const thicknessChoices = document.querySelectorAll('.thickness-choice');
const wetChoices = document.querySelectorAll('.wet-choice');
const telemetryCrack = document.getElementById('telemetry-crack');
const telemetryWet = document.getElementById('telemetry-wet');
const peelSummary = document.getElementById('peel-summary');
const telemetryCurve = document.getElementById('telemetry-curve');
const telemetryStressPct = document.getElementById('telemetry-stress-pct');
const damageTrack = document.getElementById('damage-track');
const filmTrack = document.getElementById('film-track');
const telemetrySpeed = document.getElementById('telemetry-speed');
const telemetrySuction = document.getElementById('telemetry-suction');
const telemetryBend = document.getElementById('telemetry-bend');

const dragHint = document.getElementById('drag-hint');
const resumeHint = document.getElementById('resume-hint');
const toastBanner = document.getElementById('toast-banner');

const resultBanner = document.getElementById('result-banner');
const resultTitle = document.getElementById('result-title');
const resultBadge = document.getElementById('result-badge');
const resultDesc = document.getElementById('result-desc');
const btnNextCut = document.getElementById('btn-next-cut');

const footerX = document.getElementById('footer-x');
const footerRemain = document.getElementById('footer-remain');
const footerPhase = document.getElementById('footer-phase');
const surfaceMode = document.getElementById('surface-mode');
const surfaceModeKey = 'pixels_to_steel_surface_mode';
const btnSquarePotato = document.getElementById('btn-square-potato');
const btnNewPotato = document.getElementById('btn-new-potato');

const recordsModal = document.getElementById('records-modal');
const recordsBody = document.getElementById('records-body');
const btnCloseModal = document.getElementById('btn-close-modal');
const btnClearRecords = document.getElementById('btn-clear-records');

const studio = new StudioScene(mainCanvas, loupeCanvas, loupeContainer);
// Store this preference independently of the score history.
let autoSquare = true;
try { autoSquare = localStorage.getItem(surfaceModeKey) !== 'inherit'; }
catch { /* Use the default when storage is unavailable. */ }
const physics = new CutPhysicsEngine({ autoSquare });
surfaceMode.value = autoSquare ? 'auto' : 'inherit';
const sound = new SoundSynth();
studio.sliceManager.onPeel = (rows, last) => sound.playPeel(rows, last);
const recordStore = new RecordStore();

let toastTimeout = null;

// Left to right: free top to rooted cut. Both bands use material coordinates.
const stripBands = Array.from({length: physics.strip.count - 1}, () => {
  const cell = track => {
    const mark = document.createElementNS('http://www.w3.org/1999/xhtml','span');
    track.appendChild(mark);
    return mark;
  };
  return { damage: cell(damageTrack), wet: cell(filmTrack) };
});

function updateBands(strip, film) {
  const n = stripBands.length;
  for (let i = 0; i < n; i++) {
    const row = stripBands[i];
    const d = strip.damage.atDepth(strip.length * (i + 0.5) / n);
    const bond = film?.bond[n-i] || 0;
    row.damage.style.opacity = d ? Math.min(1, 0.15 + d) : 0;
    row.wet.style.opacity = bond > 0.12 ? Math.min(1, 0.28 + bond) : 0;
  }
}

const rulerMarks = [];
function buildMacroRulerSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  loupeRuler.innerHTML = '';

  const wallLine = document.createElementNS(ns, 'line');
  rulerMarks.push({ line: wallLine, mm: 0 });
  wallLine.setAttribute('y1', '8');
  wallLine.setAttribute('y2', '76');
  wallLine.setAttribute('stroke', 'rgba(139, 98, 56, 0.58)');
  wallLine.setAttribute('stroke-width', '0.6');
  wallLine.setAttribute('stroke-dasharray', '1.8,1.5');
  loupeRuler.appendChild(wallLine);

  const axis = document.createElementNS(ns, 'line');
  rulerMarks.push({ line: axis, mm: 0, endMm: 5.36 });
  axis.setAttribute('y1', '68');
  axis.setAttribute('y2', '68');
  axis.setAttribute('stroke', 'rgba(30, 27, 24, 0.48)');
  axis.setAttribute('stroke-width', '0.5');
  loupeRuler.appendChild(axis);

  for (let tenth = 0; tenth <= 53; tenth++) {
    const mm = tenth / 10;


    const isMajor = tenth % 10 === 0;
    const isHalf = tenth % 5 === 0;
    const tickH = isMajor ? 7 : isHalf ? 4.5 : 2.5;

    const tick = document.createElementNS(ns, 'line');
    rulerMarks.push({ line: tick, mm });
    tick.setAttribute('y1', '68');
    tick.setAttribute('y2', (68 + tickH).toFixed(2));
    tick.setAttribute('stroke', isMajor ? 'rgba(30, 27, 24, 0.80)' : 'rgba(30, 27, 24, 0.45)');
    tick.setAttribute('stroke-width', isMajor ? '0.7' : '0.45');
    loupeRuler.appendChild(tick);

    if (isMajor && mm <= 5) {
      const txt = document.createElementNS(ns, 'text');
      rulerMarks.push({ label: txt, mm });
      txt.setAttribute('text-anchor', 'middle');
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

// Keep tick labels legible while the camera zooms. Reuse the SVG nodes.
let rulerHalfSpan;
function syncMacroRuler(halfSpan = 4) {
  if (halfSpan === rulerHalfSpan) return;
  rulerHalfSpan = halfSpan;
  const x = mm => (50 + (mm - 2) * 50 / halfSpan).toFixed(2);
  for (const { line, label, mm, endMm = mm } of rulerMarks) {
    if (label) label.setAttribute('x', x(mm));
    else {
      line.setAttribute('x1', x(mm));
      line.setAttribute('x2', x(endMm));
    }
  }
}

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
    const oldBest = recordStore.legacy[id].bestMm;
    const bestText = rec.bestMm !== null ? `${rec.bestMm.toFixed(2)} mm` : '尚无完整切片';
    const tierText = rec.bestMm !== null ? getSliceTier(rec.bestMm).label : '等待挑战';
    const uniText = rec.bestUniformityMm !== null ? `${rec.bestUniformityMm.toFixed(2)} mm` : '--';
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
          <span>厚度标准差: <strong class="mono-num">${uniText}</strong></span>
          <span>成功率: <strong class="mono-num">${rec.successCount}/${rec.attemptCount}</strong> (${rate}%)</span>
        </div>
        ${historyHtml}
        ${oldBest === null ? '' : `<p class="record-desc">旧版最佳 ${oldBest.toFixed(2)} mm · 不参与本版排名</p>`}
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
    if (physics.phase === 'cutting' || physics.phase === 'paused') {
      showToast('当前切口已保留，请先完成切片或削平切面再切换。');
      return;
    }

    forceReleaseDrag();
    const refill = physics.setGrind(g);
    if (refill) studio.sliceManager.clearAll();
    else studio.sliceManager.releasePreviousCut();
    studio.knifeMesh.setGrind(g);
    studio.sliceManager.resetActive();
    studio.potatoMesh.updateCutProfile(physics.wallX, null, null, physics.surface);
    sound.updateCutting(0, 0, 0, false);
    resultBanner.classList.add('hidden');

    updateActiveGrindUI();
    updateHudTelemetry();
    requestRender();

    const note = refill ? '已换新土豆。' : trimMessage();
    showToast(note ? '已切换至' + meta.name + '。' + note : meta.name + ' · ' + meta.description);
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
  showToast(recordStore.persistent ? '已重置本版纪录，旧版纪录保留。' : '无法写入本地存储，仅本次生效。');
});

surfaceMode.addEventListener('change', () => {
  physics.autoSquare = surfaceMode.value !== 'inherit';
  let note = physics.autoSquare
    ? '成功切片后，准备下一片时自动削平。'
    : '下一片将继承真实切面，凹凸处可能使切片中途断开。';
  try { localStorage.setItem(surfaceModeKey, surfaceMode.value); }
  catch { note += ' 设置仅本次有效。'; }
  showToast(note);
});

function trimMessage() {
  return physics.lastTrimMm >= 0.005
    ? '已自动削平，平均修去 ' + physics.lastTrimMm.toFixed(2) + ' mm，不计成绩。'
    : '';
}

function handleNextCut(newPotato = false) {
  forceReleaseDrag();
  const refill = physics.resetForNextCut(newPotato);
  if (refill) {
    studio.sliceManager.clearAll();
    showToast('已换上一颗完整新鲜的半切土豆！');
  } else {
    studio.sliceManager.releasePreviousCut();
    studio.sliceManager.resetActive();
    const note = trimMessage();
    if (note) showToast(note);
  }
  sound.updateCutting(0, 0, 0, false);
  studio.potatoMesh.updateCutProfile(physics.wallX, null, null, physics.surface);
  resultBanner.classList.add('hidden');
  updateHudTelemetry();
  requestRender();
}

btnNextCut.addEventListener('click', () => handleNextCut(false));
btnSquarePotato.addEventListener('click', () => {
  const before = physics.wallX;
  physics.squareFace();
  const trimmed = physics.wallX - before;
  const refill = physics.needsRefill;
  handleNextCut(false);
  if (refill) showToast('已到切片区末端，换上一颗新土豆。');
  else if (trimmed > 0) showToast('已削平切面，平均修去 ' + trimmed.toFixed(2) + ' mm，不计成绩。');
});
btnNewPotato.addEventListener('click', () => handleNextCut(true));

for (const button of wetChoices) {
  button.addEventListener('click', () => {
    if (dragState.active || physics.phase !== 'aiming') return;
    physics.strip.moisture = Number(button.dataset.wet);
    updateHudTelemetry();
    requestRender();
  });
}

for (const button of thicknessChoices) {
  button.addEventListener('click', () => {
    if (dragState.active || !physics.aimThickness(Number(button.dataset.mm))) return;
    updateHudTelemetry();
    requestRender();
  });
}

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
  if (dragState.active) return;
  if (physics.phase === 'success' || physics.phase === 'snapped') return;
  sound.ensureContext();
  mainCanvas.setPointerCapture(e.pointerId);
  dragHint.style.opacity = '0';
  toastBanner.classList.remove('visible');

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
mainCanvas.addEventListener('lostpointercapture', stopDrag);
window.addEventListener('blur', () => {
  if (dragState.active) stopDrag({ pointerId: dragState.pointerId });
});

// =========================================================
// Physics Callbacks & Telemetry Sync
// =========================================================
const physicsCallbacks = {
  onSkinBite() {
    sound.playSkinBite();
  },
  onWithdraw(keep) {
    if (!keep) {
      studio.sliceManager.resetActive();
      studio.potatoMesh.updateCutProfile(physics.wallX, null, null, physics.surface);
    }
    sound.updateCutting(0, 0, 0, false);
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
    if (!recordStore.persistent) showToast('浏览器未允许保存，纪录仅本次有效。');

    studio.potatoMesh.updateCutProfile(physics.wallX, null, null, physics.surface);
    studio.sliceManager.spawnCompletedSlice(
      outcome.prevWallX,
      outcome.path,
      outcome.achievedMm,
      outcome.grindId,
      physics.strip
    );

    const def = GRIND_DEFS[outcome.grindId] || GRIND_DEFS.flat;
    const tier = getSliceTier(outcome.achievedMm);
    resultTitle.textContent = `完整切片！平均厚度 ${outcome.achievedMm.toFixed(2)} mm`;
    resultTitle.style.color = 'var(--success)';
    resultBadge.textContent = isNewBest ? `🎉 刷新${def.shortName}最薄纪录！` : tier.label;
    resultBadge.style.background = isNewBest ? 'rgba(180, 83, 9, 0.14)' : 'rgba(21, 128, 61, 0.12)';
    resultBadge.style.color = isNewBest ? 'var(--warning)' : 'var(--success)';

    const min = outcome.minMm.toFixed(2), max = outcome.maxMm.toFixed(2);
    const range = min === max ? '' : '厚度 ' + min + '–' + max + ' mm · ';
    resultDesc.textContent = range + '标准差 ' + outcome.uniformityMm.toFixed(2) + ' mm · 最大弯曲 ' +
      outcome.peakBendMm.toFixed(2) + ' mm · 峰值阻力 ' + Math.round(outcome.peakResistance * 100) + '%';
    btnNextCut.textContent = physics.needsRefill ? '换新土豆继续' : '继续切下一片';
    resultBanner.classList.remove('hidden');
  },
  onFail(outcome) {
    forceReleaseDrag();
    sound.updateCutting(0, 0, 0, false);
    sound.playTear();
    recordStore.recordAttemptFailure(outcome.grindId);

    studio.potatoMesh.updateCutProfile(physics.wallX, null, outcome.notchPath, physics.surface);
    studio.sliceManager.spawnBrokenSlice(physics.wallX, outcome.fragment, outcome.grindId, physics.strip);

    const pct = Math.round(outcome.progress * 100);
    resultTitle.textContent = `${outcome.tag}（完成度 ${pct}%）`;
    resultTitle.style.color = 'var(--danger)';
    resultBadge.textContent = `入刀约 ${outcome.avgEntryMm.toFixed(2)} mm`;
    resultBadge.style.background = 'rgba(185, 28, 28, 0.12)';
    resultBadge.style.color = 'var(--danger)';
    resultDesc.textContent = outcome.reason;
    btnNextCut.textContent = '削平重来';
    resultBanner.classList.remove('hidden');
  }
};

function updateHudTelemetry() {
  const localX = physics.localXMm;
  // The committed surface can coincide with the pointer. Round to the
  // same precision as the ruler before labelling negative coordinates.
  const shownX = Number(localX.toFixed(2));
  const outside = shownX < 0;
  const distance = shownX.toFixed(2) + ' mm';
  loupeReadout.textContent = outside ? '墙外' : distance;
  const warn = outside || (physics.phase === 'cutting' && localX <= 0.04);
  loupeReadout.style.color = warn ? 'var(--danger)' : 'var(--accent-steel)';
  footerX.textContent = outside ? '墙外空气' : distance;
  footerRemain.textContent = `${Math.max(0, POTATO_W_MM - physics.wallX).toFixed(1)} mm`;

  const phaseMap = {
    aiming: dragState.active ? '对准入刀位置中' : '悬停待命',
    cutting: (!dragState.active ? '已切入 ' : physics.inGroove ? '沿原缝移动 ' : '下切中 ')
      + Math.floor(physics.progress * 100) + '%',
    paused: '切口保留 ' + Math.floor(physics.progress * 100) + '%',
    success: '切片完成',
    snapped: '切片撕裂'
  };
  footerPhase.textContent = phaseMap[physics.phase] || '';
  resumeHint.classList.toggle('hidden', physics.phase !== 'paused');
  if (physics.phase === 'paused') {
    resumeHint.textContent = '已切入 ' + Math.floor(physics.progress * 100)
      + '% · 向下拖动沿原缝续切，或削平切面重来';
  }

  const entry = physics.cutPath[0]?.x ?? localX;
  for (const button of thicknessChoices) {
    const mm = Number(button.dataset.mm);
    button.disabled = dragState.active || !physics.canAimThickness(mm);
    button.setAttribute('aria-pressed', String(Math.abs(entry - mm) < 0.005));
  }
  const attached = physics.phase === 'cutting' || physics.phase === 'paused';
  telemetryCurve.textContent = attached ? physics.strip.bendMm.toFixed(2) + ' mm' : '—';

  for (const button of wetChoices) {
    button.disabled = dragState.active || physics.phase !== 'aiming';
    button.setAttribute('aria-pressed', String(Number(button.dataset.wet) === physics.strip.moisture));
  }
  const flaw = physics.strip.damage;
  const activeCrack = flaw.crack > 0;
  telemetryCrack.textContent = activeCrack ? (flaw.width * flaw.crack).toFixed(2) + ' mm' : '—';
  if (activeCrack && physics.phase === 'cutting') {
    footerPhase.textContent += ' · 裂纹距顶 ' + flaw.depth.toFixed(1) + ' mm';
  }
  const peel = physics.phase === 'success' ? studio.sliceManager.peelResult : null;
  const wetLength = attached ? physics.strip.film.length : peel?.remaining || 0;
  telemetryWet.textContent = wetLength.toFixed(1) + ' mm';
  let summary = '';
  if (peel) {
    if (!peel.initial) summary = '切断时无贴附，直接落板';
    else if (peel.remaining) summary = '逐段剥离中 · 剩余贴附 ' + peel.remaining.toFixed(1) + ' mm';
    else summary = '初始贴附 ' + peel.initial.toFixed(1) + ' mm · 剥离用时 ' + peel.seconds.toFixed(2) + ' 秒';
  }
  if (peelSummary.textContent !== summary) peelSummary.textContent = summary;

  const stressPct = Math.round(flaw.peak * 100);
  telemetryStressPct.textContent = `${stressPct}%`;
  telemetryStressPct.style.color = stressPct >= 70 ? 'var(--danger)' : stressPct > 0 ? 'var(--warning)' : 'var(--text-ink)';
  updateBands(physics.strip, attached ? physics.strip.film :
    (peel?.remaining ? studio.sliceManager.fallingState?.film : null));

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
let renderRequested = false;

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

function stepSimulation() {
  // Only older pieces advance here. The terminal callback owns this tick's
  // new slice, which starts falling on the following simulation tick.
  studio.sliceManager.update(FIXED_DT, physics.tipXMm, physics.tipYMm);
  physics.step(FIXED_DT, physicsCallbacks);
  if (physics.phase === 'cutting' || physics.phase === 'paused') {
    studio.sliceManager.updateActiveCut(
      FIXED_DT,
      physics.wallX,
      physics.cutPath,
      physics.tipXMm,
      physics.tipYMm,
      physics.velYMmS,
      physics.avgCurrentThicknessMm,
      physics.grindId,
      physics.strip
    );
  }
}

function animate(now) {
  // Retain the current request ID through callbacks. Only this function's
  // epilogue may schedule a successor while a frame is being processed.
  renderRequested = false;
  const elapsed = Math.max(0, (now - lastNow) / 1000);
  lastNow = Math.max(now, lastNow);
  accumulator += Math.min(6 * FIXED_DT, elapsed);
  while (accumulator + 1e-10 >= FIXED_DT) {
    stepSimulation();
    accumulator = Math.max(0, accumulator - FIXED_DT);
  }

  sound.updateCutting(
    physics.vDownMmS,
    physics.suction,
    physics.resistance,
    physics.phase === 'cutting',
    physics.strip.thick[0] || physics.localXMm
  );

  if (physics.phase === 'cutting' || physics.phase === 'paused') {
    studio.potatoMesh.updateCutProfile(physics.wallX, physics.cutPath, null, physics.surface, physics.inGroove);
  }
  studio.sliceManager.syncGeometry();
  studio.knifeMesh.updateVisualState(
    physics.tipXMm,
    physics.tipYMm,
    physics.stress
  );
  studio.updateHandGuide(
    physics.tipXMm,
    physics.tipYMm,
    physics.handXMm,
    physics.handYMm,
    dragState.active && physics.phase === 'cutting'
  );
  const cameraSettling = studio.updateCameras(physics.wallX, physics.tipYMm, physics.surfaceAt(physics.tipYMm));
  syncMacroRuler(studio.macroCamera?.right);
  studio.renderFrame();

  updateHudTelemetry();

  const physicsMoving =
    (physics.phase === 'aiming' || physics.phase === 'cutting' || physics.phase === 'paused') &&
    // Static friction and a blocked side can leave a permanent target gap.
    (Math.abs(physics.velYMmS) > 0.25 ||
      Math.abs(physics.velXMmS) > 0.25 ||
      physics.vDownMmS > 0.5 ||
      physics.stress > 0);

  const shouldContinue =
    dragState.active ||
    studio.sliceManager.fallingState !== null ||
    ((physics.phase === 'cutting' || physics.phase === 'paused') &&
      (physics.strip.motion > 0.0005 || physics.strip.film.motion > 0.0005)) ||
    cameraSettling ||
    physicsMoving;

  rafId = shouldContinue || renderRequested ? requestAnimationFrame(animate) : null;
}

updateHudTelemetry();
requestRender();
