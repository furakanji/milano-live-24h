import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUpcomingHourSlots } from '../../src/components/FilterBar.js';

test('Hour Jump Selector: at 19:20 Europe/Rome lists upcoming slots 20:00, 21:00, 22:00... and marks midnight as tomorrow', () => {
  // 19:20 CET (+01:00) in Milan
  const anchorMs = Date.parse('2026-12-04T19:20:00+01:00');
  const nextHourStartMs = (Math.floor(anchorMs / 3600000) + 1) * 3600000;

  const slots = buildUpcomingHourSlots(nextHourStartMs, anchorMs);

  assert.equal(slots.length, 24);
  assert.deepEqual(
    slots.slice(0, 6).map(s => s.label),
    ['20:00', '21:00', '22:00', '23:00', '00:00', '01:00']
  );

  // 20:00 - 23:00 are today
  assert.equal(slots[0].isTomorrow, false);
  assert.equal(slots[3].isTomorrow, false);

  // 00:00 is the first slot of tomorrow
  assert.equal(slots[4].isTomorrow, true);
  assert.equal(slots[4].isFirstTomorrow, true);
  assert.equal(slots[5].isTomorrow, true);
  assert.equal(slots[5].isFirstTomorrow, false);

  // Last slot wraps around to 19:00 tomorrow
  assert.equal(slots[23].label, '19:00');
  assert.equal(slots[23].isTomorrow, true);
});

test('Hour Jump Selector: at 23:45 Europe/Rome starts directly at 00:00 tomorrow', () => {
  const anchorMs = Date.parse('2026-12-04T23:45:00+01:00');
  const nextHourStartMs = (Math.floor(anchorMs / 3600000) + 1) * 3600000;

  const slots = buildUpcomingHourSlots(nextHourStartMs, anchorMs);

  assert.equal(slots.length, 24);
  assert.deepEqual(
    slots.slice(0, 3).map(s => s.label),
    ['00:00', '01:00', '02:00']
  );
  assert.equal(slots[0].isTomorrow, true);
  assert.equal(slots[0].isFirstTomorrow, true);
  assert.equal(slots[1].isFirstTomorrow, false);
});
