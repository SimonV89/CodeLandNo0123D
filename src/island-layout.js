import * as THREE from 'three';

// Center spacing for buildings on the archipelago. First person flies between
// them, so neighbors need a street of open ground, not overlapping walls.
export const BUILDING_GAP = 16;

function byUid(nodes) {
  return [...nodes].sort((a, b) => (a.uid < b.uid ? -1 : 1));
}

function childrenOf(nodes) {
  const grouped = new Map();
  for (const node of nodes) {
    const key = node.parentUid || '';
    const list = grouped.get(key) ?? [];
    list.push(node);
    grouped.set(key, list);
  }
  for (const list of grouped.values()) list.sort((a, b) => (a.uid < b.uid ? -1 : 1));
  return grouped;
}

export function ringRadius(count, gap) {
  if (count <= 1) return 0;
  return gap / (2 * Math.sin(Math.PI / count));
}

function placeRing(positions, nodes, origin, gap) {
  const list = byUid(nodes);
  if (!list.length) return 0;
  const radius = ringRadius(list.length, gap);
  list.forEach((node, index) => {
    const angle = (index / list.length) * Math.PI * 2 + 0.4;
    const point = origin.clone();
    if (radius > 0) point.add(new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius));
    positions.set(node.uid, point);
  });
  return radius;
}

export function placeArchipelago({ domains = [], towns = [], elements = [] } = {}) {
  const positions = new Map();
  const townsOf = childrenOf(towns);
  const elementsOf = childrenOf(elements);
  const elementCloud = (town) => {
    const count = (elementsOf.get(town.uid) ?? []).length;
    return ringRadius(count, BUILDING_GAP) + 8;
  };
  const townGap = (domain) => {
    const kids = townsOf.get(domain.uid) ?? [];
    if (!kids.length) return BUILDING_GAP;
    return Math.max(BUILDING_GAP, ...kids.map((town) => elementCloud(town) * 2));
  };

  const origin = new THREE.Vector3();
  const domainGap = Math.max(BUILDING_GAP, ...domains.map(townGap), BUILDING_GAP);
  placeRing(positions, domains, origin, domainGap);
  for (const domain of byUid(domains)) {
    const at = positions.get(domain.uid) ?? origin;
    placeRing(positions, townsOf.get(domain.uid) ?? [], at, townGap(domain));
  }
  for (const town of byUid(towns)) {
    const at = positions.get(town.uid) ?? origin;
    placeRing(positions, elementsOf.get(town.uid) ?? [], at, BUILDING_GAP);
  }
  return positions;
}
