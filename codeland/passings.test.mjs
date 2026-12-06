import assert from 'node:assert/strict';
import { test } from 'node:test';
import { brief, lotIndex, lotsNear, selectPassed } from '../src/passings.js';

const at = (uid, x, z) => ({ uid, x, z });

test('a building line is shortened on character boundaries', () => {
  assert.equal(brief('  展示待结算的商品和金额。 '), '展示待结算的商品和金额。');
  assert.equal(brief(''), '');
  assert.equal(brief(null), '');
  const long = '这里把让助手自己走完一轮所经过的源码收在一起，共 85 个文件。';
  const cut = brief(long, 16);
  assert.equal(Array.from(cut).length, 17);
  assert.ok(cut.endsWith('…'));
  assert.ok(long.startsWith(cut.slice(0, -1)));
});

test('passing keeps the nearest buildings beside and ahead, and drops those behind or far away', () => {
  const sites = [
    at('beside', 10, 0),
    at('ahead', 0, 12),
    at('next', 4, 16),
    at('far', 0, 40),
    at('behind', 0, -12),
    at('fourth', -9, 2),
  ];
  const passed = selectPassed(sites, { x: 0, z: 0 }, { x: 0, z: 1 }, { radius: 18, behind: 7, limit: 3 });
  assert.deepEqual(passed.map(site => site.uid), ['fourth', 'beside', 'ahead']);
  const gone = selectPassed([at('behind', 0, -12)], { x: 0, z: 0 }, { x: 0, z: 1 });
  assert.deepEqual(gone, []);
});

test('a tower parked eight units ahead of the cabin stays in the passing set', () => {
  const parked = selectPassed([at('tower', 0, 0)], { x: 0, z: 8 }, { x: 0, z: 1 }, { radius: 18, behind: 12, limit: 3 });
  assert.deepEqual(parked.map(site => site.uid), ['tower']);
});

test('the lot index only returns buckets the vehicle can reach, including below the origin', () => {
  const index = lotIndex([at('near', -40, -40), at('far', 80, 80)], 32);
  assert.deepEqual(lotsNear(index, -40, -40, 10).map(site => site.uid), ['near']);
  assert.deepEqual(lotsNear(index, 0, 0, 18).map(site => site.uid), []);
});
