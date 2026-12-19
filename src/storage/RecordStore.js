import { GRIND_ORDER } from '../constants/grinds.js';

const STORAGE_KEY = 'pixels_to_steel_records_v2';
const LEGACY_KEY = 'pixels_to_steel_records_v1';
const validMm = n => Number.isFinite(n) && n > 0;
const validCount = n => Number.isSafeInteger(n) && n >= 0;

function createEmptyStore() {
  const store = {};
  for (const id of GRIND_ORDER) {
    store[id] = { bestMm: null, bestUniformityMm: null, successCount: 0, attemptCount: 0, topHistory: [] };
  }
  return store;
}

export class RecordStore {
  constructor() {
    this.data = this._load(STORAGE_KEY);
    this.legacy = this._load(LEGACY_KEY);
    this.persistent = true;
  }

  _load(storageKey) {
    const store = createEmptyStore();
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey));
      for (const id of GRIND_ORDER) {
        const saved = raw?.[id];
        if (!saved || typeof saved !== 'object') continue;
        const row = store[id];
        if (validMm(saved.bestMm)) {
          row.bestMm = saved.bestMm;
          if (Number.isFinite(saved.bestUniformityMm) && saved.bestUniformityMm >= 0) {
            row.bestUniformityMm = saved.bestUniformityMm;
          }
        }
        if (validCount(saved.attemptCount)) row.attemptCount = saved.attemptCount;
        if (validCount(saved.successCount)) row.successCount = Math.min(row.attemptCount, saved.successCount);
        if (Array.isArray(saved.topHistory)) {
          row.topHistory = saved.topHistory.filter(item => validMm(item?.mm))
            .sort((a, b) => a.mm - b.mm).slice(0, 5);
        }
      }
    } catch (_) {
      // A blocked or malformed store should not keep the game from starting.
    }
    return store;
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      this.persistent = true;
    } catch (_) {
      this.persistent = false;
    }
  }

  getGrindRecord(grindId = 'flat') {
    return this.data[grindId] || createEmptyStore().flat;
  }

  getOverallBest() {
    let best = null;
    for (const id of GRIND_ORDER) {
      const rec = this.data[id];
      if (rec && rec.bestMm !== null) {
        if (!best || rec.bestMm < best.bestMm) {
          best = { grindId: id, bestMm: rec.bestMm };
        }
      }
    }
    return best;
  }

  recordAttemptFailure(grindId = 'flat') {
    const rec = this.getGrindRecord(grindId);
    rec.attemptCount += 1;
    this._save();
  }

  recordSuccess(grindId = 'flat', thicknessMm, uniformityMm) {
    const rec = this.getGrindRecord(grindId);
    rec.attemptCount += 1;
    rec.successCount += 1;

    // Rank at the same resolution players see. Never round material geometry.
    thicknessMm = Number(thicknessMm.toFixed(2));
    let isNewBest = false;
    if (rec.bestMm === null || thicknessMm < rec.bestMm) {
      rec.bestMm = thicknessMm;
      rec.bestUniformityMm = uniformityMm;
      isNewBest = true;
    }

    rec.topHistory.push({
      mm: Number(thicknessMm.toFixed(3)),
      uniformityMm: Number(uniformityMm.toFixed(3)),
      ts: Date.now()
    });
    rec.topHistory.sort((a, b) => a.mm - b.mm);
    rec.topHistory = rec.topHistory.slice(0, 5);

    this._save();
    return { isNewBest, record: rec };
  }

  clearAll() {
    this.data = createEmptyStore();
    this._save();
  }
}
