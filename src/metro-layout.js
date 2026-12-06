import { Box3, CurvePath, LineCurve3, QuadraticBezierCurve3 } from 'three';
import { ground, noise, V } from './spatial.js';

// All three levels use the same street lattice. The widest podium is 7.6 units.
export const CELL = 16;
const encoder = new TextEncoder();

// Bytewise radix order, independent of JSON order (including common UID prefixes).
// Only the populated byte buckets are visited; their fanout is bounded by 256.
function uidOrder(nodes) {
  const out = [], work = [{ items: nodes.map(node => ({ node, key: encoder.encode(node.uid) })), byte: 0 }];
  while (work.length) {
    const { items, byte } = work.pop();
    if (items.length === 1) { out.push(items[0].node); continue; }
    const buckets = new Map();
    for (const item of items) {
      if (item.key.length === byte) { out.push(item.node); continue; }
      const b = item.key[byte];
      if (!buckets.has(b)) buckets.set(b, []);
      buckets.get(b).push(item);
    }
    for (const b of [...buckets.keys()].sort((a, b) => b - a)) {
      work.push({ items: buckets.get(b), byte: byte + 1 });
    }
  }
  return out;
}

// Pack rectangular children into tracks sized by the largest child in each
// row/column, not the largest child in the whole city. Sizes are integer cells.
function pack(items, gap, minimum = 1) {
  const cols = Math.max(1, Math.ceil(Math.sqrt(items.length)));
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const widths = Array(cols).fill(minimum), depths = Array(rows).fill(minimum);
  items.forEach((v, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    widths[col] = Math.max(widths[col], v.w);
    depths[row] = Math.max(depths[row], v.d);
  });
  function starts(sizes) {
    let tail = 0;
    return sizes.map(size => { const start = tail; tail += size + gap; return start; });
  }
  const xs = starts(widths), zs = starts(depths);
  items.forEach((v, i) => { v.x = xs[i % cols]; v.z = zs[Math.floor(i / cols)]; });
  return { w: xs.at(-1) + widths.at(-1), d: zs.at(-1) + depths.at(-1) };
}

export function towerSpec(el) {
  const style = Math.floor(noise(`${el.uid}:tower`) * 4);
  const volume = Number(el.volume);
  const h = 9 + 7 * Math.log2(1 + Math.max(0, Number.isFinite(volume) ? volume : 0)) + 2.4 * noise(el.uid);
  const w = [5.2, 6, 4.2, 6.7][style] + .55 * noise(`${el.uid}:width`);
  const d = [4.6, 5.2, 4.2, 3.9][style] + .55 * noise(`${el.uid}:depth`);
  return { style, w, d, h };
}

export function metroLayout({ continent, domains, towns, elements }) {
  const positions = new Map([[continent.uid, V()]]);
  const blocks = new Map(), districts = new Map(), specs = new Map();
  const region = (map, uid, node) => {
    if (!map.has(uid)) map.set(uid, { node, items: [] });
    return map.get(uid);
  };
  for (const d of uidOrder(domains)) region(districts, d.uid, d);
  for (const t of uidOrder(towns)) {
    (districts.get(t.parentUid) ?? region(districts, null)).items.push(region(blocks, t.uid, t));
  }
  for (const el of uidOrder(elements)) {
    let block = blocks.get(el.parentUid);
    if (!block) { // Older/partial worlds: keep unowned elements on their own block.
      if (!blocks.has(null)) region(districts, null).items.push(region(blocks, null));
      block = blocks.get(null);
    }
    block.items.push(el);
    specs.set(el.uid, towerSpec(el));
  }
  for (const block of blocks.values()) {
    const count = block.items.length + 1; // Reserve cell (0,0) for the block plaza.
    block.w = Math.ceil(Math.sqrt(count));
    block.d = Math.ceil(count / block.w);
  }
  for (const district of districts.values()) {
    Object.assign(district, pack(district.items, 1));
    // Reserve a single forecourt lot for the district instead of consuming
    // a whole block-sized track (especially wasteful beside a large block).
    district.w++;
    for (const block of district.items) block.x++;
  }
  pack([...districts.values()], 2, 5); // At least 7 cells / 112 units between district origins.

  const bounds = new Box3(), parcels = [], sites = [], neighborhoods = [];
  function site(node, x, z, radius, height) {
    const p = V(x * CELL, 0, z * CELL);
    if (node) positions.set(node.uid, p);
    bounds.expandByPoint(V(p.x - radius, ground, p.z - radius));
    bounds.expandByPoint(V(p.x + radius, ground + height, p.z + radius));
    sites.push({x:p.x,z:p.z,r:radius,y:ground+height/2,halfH:height/2});
    return p;
  }
  for (const district of districts.values()) {
    site(district.node, district.x, district.z, 5.2, 2.6);
    neighborhoods.push({
      uid:district.node?.uid??'',
      x:district.x*CELL, z:district.z*CELL, w:district.w*CELL, d:district.d*CELL,
      blockXs:new Set(), blockZs:new Set(),
    });
    const neighborhood=neighborhoods.at(-1);
    for (const block of district.items) {
      const x = district.x + block.x, z = district.z + block.z;
      const origin = site(block.node, x, z, 3.6, 1.8);
      parcels.push({ origin, cols: block.w, rows: block.d });
      neighborhood.blockXs.add(origin.x-CELL/2);
      neighborhood.blockZs.add(origin.z-CELL/2);
      block.items.forEach((el, i) => {
        const { h } = specs.get(el.uid), slot = i + 1;
        const p = site(el, x + slot % block.w, z + Math.floor(slot / block.w), 4, h);
        // Include the shuttle's stop, not just the building's footprint.
        const shuttleY=ground+h*.48;
        sites.push({x:p.x,z:p.z+CELL/2,r:2.3,y:shuttleY,halfH:1});
        bounds.expandByPoint(V(p.x + 2.3, shuttleY + 1, p.z + CELL / 2 + 2.3));
      });
    }
  }
  if (bounds.isEmpty()) bounds.set(V(-10, ground, -10), V(10, ground + 4, 10));
  return { positions, specs, parcels, bounds, sites, neighborhoods };
}

// Project each occupied lot (base and roof) rather than the city's empty
// bounding-box corners. Cache this for each overview direction before resize.
export function skylineFit({bounds, sites}, dir) {
  const side=V(dir.z,0,-dir.x).normalize(), up=dir.clone().cross(side).normalize();
  const target=bounds.getCenter(V());
  if(!sites.length)return {target,width:28,height:24};
  function interval(axis) {
    let min=Infinity, max=-Infinity;
    for (const {x,z,y,r,halfH} of sites) {
      const mid=x*axis.x+y*axis.y+z*axis.z;
      const reach=r*(Math.abs(axis.x)+Math.abs(axis.z))+halfH*Math.abs(axis.y);
      min=Math.min(min,mid-reach); max=Math.max(max,mid+reach);
    }
    return {mid:(min+max)/2,size:max-min};
  }
  const horizontal=interval(side), vertical=interval(up);
  target.addScaledVector(side,horizontal.mid-target.dot(side));
  target.addScaledVector(up,vertical.mid-target.dot(up));
  return {target,width:horizontal.size,height:vertical.size};
}

// Fly along open street centerlines at facade height. Round the two avenue
// turns *inside* the street gap. The flight clock and holds are shared with the island.
export function streetLeg(a, b) {
  const crossX = b.x + (a.x > b.x ? CELL / 2 : -CELL / 2);
  const points = [a.clone()];
  if (a.z !== b.z) points.push(V(crossX, 0, a.z), V(crossX, 0, b.z));
  points.push(b.clone());
  const runs = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.z - points[i].z));
  const length = runs.reduce((s, n) => s + n, 0);
  const path = new CurvePath();
  if (!length) { path.add(new LineCurve3(a.clone(), b.clone())); return path; }
  let distance = 0, start = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    distance += runs[i - 1];
    points[i].y = a.y + (b.y - a.y) * distance / length;
  }
  for (let i = 1; i < points.length - 1; i++) {
    const corner = points[i], before = corner.clone().lerp(points[i - 1], 1.4 / runs[i - 1]);
    const after = corner.clone().lerp(points[i + 1], 1.4 / runs[i]);
    path.add(new LineCurve3(start, before));
    path.add(new QuadraticBezierCurve3(before, corner, after));
    start = after;
  }
  path.add(new LineCurve3(start, b.clone()));
  return path;
}
