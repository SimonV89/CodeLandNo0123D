import assert from 'node:assert/strict';
import { test } from 'node:test';
import { legPace, MIN_LEG_SECONDS, speedAt } from '../src/flight-clock.js';

test('the craft crawls beside a building and cruises in the open', () => {
  assert.ok(speedAt(4) < speedAt(16));
  assert.ok(speedAt(16) < speedAt(80));
});

test('a short hop still lasts long enough to read, a long empty leg keeps its cruise', () => {
  const short = legPace([{ distance: 18, nearest: 4 }]);
  assert.ok(short.factor > 1);
  assert.ok(short.length / speedAt(4) * short.factor >= MIN_LEG_SECONDS - 0.01);
  const far = legPace([{ distance: 800, nearest: 200 }]);
  assert.equal(far.factor, 1);
  assert.ok(far.length / speedAt(200) > MIN_LEG_SECONDS);
});
