import { GRIND_ORDER } from '../constants/grinds.js';

const STORAGE_KEY = 'pixels_to_steel_records_v1';

function createEmptyStore() {
  const store = {};
  for (const id of GRIND_ORDER) {
    store[id] = { bestMm: null, bestUniformityMm: null, successCount: 0, attemptCount: 0, topHistory: [] };
  }
  return store;
}

export class RecordStore {
  constructor() {
    this.data = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const base = createEmptyStore();
          for (const key of Object.keys(base)) {
            if (parsed[key] && typeof parsed[key] === 'object') {
              base[key] = { ...base[key], ...parsed[key] };
              if (!Array.isArray(base[key].topHistory)) base[key].topHistory = [];
            }
          }
          return base;
        }
      }
    } catch (_) {}
    return createEmptyStore();
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch (_) {}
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
