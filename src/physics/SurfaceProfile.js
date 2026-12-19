import { POTATO_H_MM } from '../constants/grinds.js';

// Profiles run from the crown down to the board. Cut samples store the
// local thickness x and the pre-cut surface base, both in millimetres.
export const flatSurface = x => [{ y: POTATO_H_MM, x }, { y: 0, x }];
export const FRONT_LIMIT = 24.1; // Last drawable x before the rounded shoulder.
export const REFILL_AT = 22;

export function sample(path, y, field = 'x', fallback = 0) {
  if (!path?.length) return fallback;
  let lo = 0, hi = path.length - 1;
  if (y >= path[lo].y) return path[lo][field] ?? fallback;
  if (y <= path[hi].y) return path[hi][field] ?? fallback;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path[mid].y >= y) lo = mid;
    else hi = mid;
  }
  const a = path[lo], b = path[hi];
  const start = a[field] ?? fallback;
  return start + ((b[field] ?? fallback) - start) * ((a.y - y) / (a.y - b.y));
}

export function worldX(path, y, fallback = 0) {
  return sample(path, y, 'base', fallback) + sample(path, y);
}

// Integrate both moments of each linear interval. A cluster of pointer
// events near one end must not give that end a larger statistical weight.
export function measure(path) {
  if (!path.length) throw new RangeError('Empty profile');
  let height = 0, area = 0, square = 0;
  let min = path[0].x, max = min;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const d = a.y - b.y;
    if (d < 0) throw new RangeError('Reversed profile');
    if (!d) continue;
    min = Math.min(min, b.x);
    max = Math.max(max, b.x);
    height += d;
    area += d * (a.x + b.x) / 2;
    square += d * (a.x * a.x + a.x * b.x + b.x * b.x) / 3;
  }
  if (min === max) return { mean: min, min, max, std: 0, height };
  const mean = height ? area / height : path[0].x;
  const variance = height ? square / height - mean * mean : 0;
  return { mean, min, max, std: Math.sqrt(Math.max(0, variance)), height };
}

// Combine every knot from both boundaries. Only the actual trajectory is
// carried to the next cut, so the surface does not grow with every attempt.
export function sliceBetween(surface, next) {
  const endY = next.at(-1).y;
  const ys = new Set(next.map(p => p.y));
  for (const p of surface) if (p.y >= endY && p.y <= next[0].y) ys.add(p.y);
  return [...ys].sort((a, b) => b - a).map(y => {
    const base = sample(surface, y);
    return { y, base, x: sample(next, y) - base };
  });
}
