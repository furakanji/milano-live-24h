import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PRIMARY_CRAWLER_SOURCES,
  VERIFIER_ADAPTER_SOURCES,
  INSTITUTIONAL_VENUE_SOURCES,
  matchEventSourceId,
  computeLiveSourceStats
} from '../../src/admin/sourcesCatalog.js';

test('Admin Sources Catalog: exposes all 5 primary crawlers, 4 verifier adapters, and institutional venues with valid URLs', () => {
  assert.deepEqual(
    PRIMARY_CRAWLER_SOURCES.map(s => s.id),
    ['zero', 'milanotoday', 'yesmilano', 'mentelocale', 'dice']
  );
  assert.deepEqual(
    VERIFIER_ADAPTER_SOURCES.map(s => s.id),
    ['cinemino', 'milanocinema', 'verso', 'vivimilano']
  );
  assert.ok(INSTITUTIONAL_VENUE_SOURCES.length >= 25);

  for (const s of PRIMARY_CRAWLER_SOURCES) {
    assert.ok(s.endpoints.length > 0);
    assert.match(s.primaryUrl, /^https?:\/\//);
  }
  for (const a of VERIFIER_ADAPTER_SOURCES) {
    assert.match(a.url, /^https?:\/\//);
  }
});

test('Admin Sources Stats: accurately computes live counts, shares, and unique domains per source', () => {
  const sampleEvents = [
    { id: 'zero-1', source: 'Zero', sourceUrl: 'https://zero.eu/it/eventi/1/' },
    { id: 'milanotoday-1', source: 'MilanoToday', sourceUrl: 'https://www.milanotoday.it/eventi/a.html' },
    { id: 'milanotoday-2', source: 'MilanoToday', sourceUrl: 'https://www.milanotoday.it/eventi/b.html' },
    { id: 'yesmilano-1', source: 'YesMilano', sourceUrl: 'https://www.yesmilano.it/eventi/c' },
    { id: 'dice-1', source: 'DICE', sourceUrl: 'https://dice.fm/event/abc' }
  ];

  assert.equal(matchEventSourceId(sampleEvents[0]), 'zero');
  assert.equal(matchEventSourceId(sampleEvents[1]), 'milanotoday');
  assert.equal(matchEventSourceId(sampleEvents[3]), 'yesmilano');
  assert.equal(matchEventSourceId(sampleEvents[4]), 'dice');

  const stats = computeLiveSourceStats(sampleEvents);
  assert.equal(stats.total, 5);
  assert.equal(stats.counts.zero, 1);
  assert.equal(stats.counts.milanotoday, 2);
  assert.equal(stats.counts.yesmilano, 1);
  assert.equal(stats.counts.dice, 1);
  assert.equal(stats.counts.mentelocale, 0);
  assert.equal(stats.shares.milanotoday, 40);
  assert.equal(stats.shares.zero, 20);
  assert.equal(stats.activeDomainCount, 4);
});
