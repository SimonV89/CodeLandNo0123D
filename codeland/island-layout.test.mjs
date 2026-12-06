import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILDING_GAP, placeArchipelago } from '../src/island-layout.js';

test('buildings around one town keep an open gap', () => {
  const town = { uid: 'town', parentUid: 'domain' };
  const elements = Array.from({ length: 8 }, (_, i) => ({ uid: `e${i}`, parentUid: 'town' }));
  const positions = placeArchipelago({
    domains: [{ uid: 'domain' }],
    towns: [town],
    elements,
  });
  const points = elements.map((el) => positions.get(el.uid));
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const dx = points[i].x - points[j].x;
      const dz = points[i].z - points[j].z;
      assert.ok(Math.hypot(dx, dz) >= BUILDING_GAP - 0.05);
    }
  }
});
