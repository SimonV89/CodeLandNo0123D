// Buildings the vehicle is passing. Selection is horizontal, so a tall shuttle
// and a low broom use the same test.

export function brief(value, limit = 32) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const chars = Array.from(text);
  if (chars.length <= limit) return text;
  return `${chars.slice(0, limit).join('')}…`;
}

export function lotIndex(sites, cell = 32) {
  const grid = new Map();
  for (const site of sites) {
    const key = `${Math.floor(site.x / cell)}:${Math.floor(site.z / cell)}`;
    const bucket = grid.get(key);
    if (bucket) bucket.push(site);
    else grid.set(key, [site]);
  }
  return { cell, grid };
}

export function lotsNear(index, x, z, radius) {
  const { cell, grid } = index;
  const reach = Math.ceil(radius / cell);
  const ix = Math.floor(x / cell), iz = Math.floor(z / cell);
  const out = [];
  for (let i = ix - reach; i <= ix + reach; i++) {
    for (let j = iz - reach; j <= iz + reach; j++) {
      const bucket = grid.get(`${i}:${j}`);
      if (bucket) out.push(...bucket);
    }
  }
  return out;
}

export function selectPassed(sites, point, direction, { radius = 18, behind = 7, limit = 3 } = {}) {
  const fx = direction?.x || 0, fz = direction?.z || 0;
  const len = Math.hypot(fx, fz);
  const ux = len ? fx / len : 0, uz = len ? fz / len : 1;
  const hits = [];
  for (const site of sites) {
    const ox = site.x - point.x, oz = site.z - point.z;
    const along = ox * ux + oz * uz;
    if (along < -behind) continue;
    const dist = Math.hypot(ox, oz);
    if (dist > radius) continue;
    hits.push({ site, dist, along });
  }
  hits.sort((a, b) => a.dist - b.dist || b.along - a.along || (a.site.uid < b.site.uid ? -1 : 1));
  return hits.slice(0, limit).map(hit => hit.site);
}
