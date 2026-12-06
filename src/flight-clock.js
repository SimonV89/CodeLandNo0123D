// Long stretches used to take the same time as a short hop, so the craft
// blurred past anything it flew by. Crawl near a building, cruise in the open,
// and never spend less than a few seconds on a whole leg.

export const MIN_LEG_SECONDS = 4.2;

export function speedAt(nearest) {
  if (!Number.isFinite(nearest)) return 28;
  if (nearest < 10) return 7;
  if (nearest < 24) return 11;
  return 28;
}

export function legPace(samples) {
  let length = 0;
  let time = 0;
  for (const sample of samples) {
    const step = Math.max(0, sample.distance || 0);
    length += step;
    time += step / speedAt(sample.nearest);
  }
  const factor = time <= 0 ? 1 : Math.max(1, MIN_LEG_SECONDS / time);
  return { length, factor };
}
