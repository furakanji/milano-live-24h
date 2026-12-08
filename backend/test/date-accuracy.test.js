import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseItalianDateRange,
  isDateRangeActiveOnDay,
  buildRomeTimestampMs,
  verifyEventTemporalConsistency
} from '../../services/crawlers/crawlerUtils.js';
import { crawlMilanoToday } from '../../services/crawlers/milanoTodayCrawler.js';
import { crawlYesMilano, extractYesMilanoDateRange } from '../../services/crawlers/yesMilanoCrawler.js';

test('parseItalianDateRange: parses single dates, same-month, cross-month, cross-year, and fino al ranges', () => {
  assert.deepEqual(
    parseItalianDateRange('12 dicembre 2026'),
    { startYMD: '2026-12-12', endYMD: '2026-12-12' }
  );
  assert.deepEqual(
    parseItalianDateRange('dal 12 al 13 dicembre 2026'),
    { startYMD: '2026-12-12', endYMD: '2026-12-13' }
  );
  assert.deepEqual(
    parseItalianDateRange('dal 20 ottobre al 17 dicembre 2026'),
    { startYMD: '2026-10-20', endYMD: '2026-12-17' }
  );
  assert.deepEqual(
    parseItalianDateRange('dal 4 dicembre 2026 al 28 febbraio 2027'),
    { startYMD: '2026-12-04', endYMD: '2027-02-28' }
  );
  assert.deepEqual(
    parseItalianDateRange('fino al 7 dicembre 2026'),
    { startYMD: null, endYMD: '2026-12-07' }
  );

  // Active-on-day checks for 2026-12-08
  assert.equal(isDateRangeActiveOnDay({ startYMD: '2026-12-12', endYMD: '2026-12-12' }, '2026-12-08'), false);
  assert.equal(isDateRangeActiveOnDay({ startYMD: '2026-12-03', endYMD: '2026-12-07' }, '2026-12-08'), false);
  assert.equal(isDateRangeActiveOnDay({ startYMD: '2026-12-05', endYMD: '2026-12-08' }, '2026-12-08'), true);
});

test('MilanoToday Crawler: rejects future event (12 dicembre 2026) and keeps active event on 8 dicembre 2026', async () => {
  // 2026-12-08 17:00 Europe/Rome (16:00 UTC)
  const nowMs = buildRomeTimestampMs('2026-12-08', 17, 0);

  const mockListingHtml = `
    <article class="c-card">
      <h2 class="c-card__heading">Natale al Libraccio, una festa tra libri e autori</h2>
      <a href="/eventi/festa-libraccio-romolo-incontro-autori.html">Dettagli</a>
      <svg><use href="#icon-map-pin"></use></svg><span>Libraccio</span>
      <svg><use href="#icon-calendar"></use></svg><span>12 dicembre 2026</span>
    </article>
    <article class="c-card">
      <h2 class="c-card__heading">Concerto di Sant'Ambrogio in Duomo</h2>
      <a href="/eventi/concerto-sant-ambrogio.html">Dettagli</a>
      <svg><use href="#icon-map-pin"></use></svg><span>Duomo di Milano</span>
      <svg><use href="#icon-calendar"></use></svg><span>8 dicembre 2026</span>
    </article>
  `;

  const fetcher = async (url) => {
    if (url.includes('dal/2026-12-08/al/2026-12-08')) return mockListingHtml;
    if (url.includes('dal/2026-12-09/al/2026-12-09')) return '';
    return '';
  };

  const events = await crawlMilanoToday({ nowMs, fetcher });

  assert.equal(events.length, 1);
  assert.match(events[0].title, /Concerto di Sant'Ambrogio/i);
  assert.equal(events.some(e => /Libraccio/i.test(e.title)), false);
});

test('YesMilano Crawler: rejects ended event (3-7 Dec) and undated event, keeps active event (5-8 Dec)', async () => {
  // 2026-12-08 17:00 Europe/Rome
  const nowMs = buildRomeTimestampMs('2026-12-08', 17, 0);

  const listingHtml = `
    <article>
      <a href="/eventi/tutti-gli-eventi/rassegna-cinematografica-prima-diffusa">
        <h3>Rassegna cinematografica per la Prima Diffusa 2026</h3>
      </a>
    </article>
    <article>
      <a href="/eventi/tutti-gli-eventi/fiera-oh-bej-oh-bej">
        <h3>Fiera degli Oh Bej! Oh Bej!</h3>
      </a>
    </article>
    <article>
      <a href="/eventi/tutti-gli-eventi/evento-senza-data">
        <h3>Evento Senza Data Verificabile</h3>
      </a>
    </article>
  `;

  const detailEnded = `
    <div class="field--name-field-location">Cineteca Milano MIC</div>
    <time datetime="2026-12-03T12:00:00Z"><span>3</span> Dicembre 2026</time>
    <time datetime="2026-12-07T12:00:00Z"><span>7</span> Dicembre 2026</time>
  `;

  const detailActive = `
    <div class="field--name-field-location">Castello Sforzesco</div>
    <time datetime="2026-12-05T12:00:00Z"><span>5</span> Dicembre 2026</time>
    <time datetime="2026-12-08T12:00:00Z"><span>8</span> Dicembre 2026</time>
  `;

  const detailUndated = `
    <div class="field--name-field-location">Milano</div>
    <div class="field--name-field-descrizione">Descrizione senza alcuna data.</div>
  `;

  assert.deepEqual(extractYesMilanoDateRange(detailEnded), { startYMD: '2026-12-03', endYMD: '2026-12-07' });
  assert.equal(extractYesMilanoDateRange(detailUndated), null);

  const fetcher = async (url) => {
    if (url.endsWith('/tutti-gli-eventi')) return listingHtml;
    if (url.includes('rassegna-cinematografica-prima-diffusa')) return detailEnded;
    if (url.includes('fiera-oh-bej-oh-bej')) return detailActive;
    if (url.includes('evento-senza-data')) return detailUndated;
    return '';
  };

  const events = await crawlYesMilano({ nowMs, fetcher });

  assert.equal(events.length, 1);
  assert.match(events[0].title, /Oh Bej/i);
  assert.equal(events.some(e => /Prima Diffusa/i.test(e.title)), false);
  assert.equal(events.some(e => /Senza Data/i.test(e.title)), false);
});

test('Gate 5 (verifyEventTemporalConsistency): rejects event stamped Dec 8 whose description specifies 12 dicembre 2026', () => {
  const wrongEvent = {
    id: 'milanotoday-a9g1up',
    title: 'Natale al Libraccio, una festa tra libri e autori',
    description: 'Evento a Milano (12 dicembre 2026) segnalato da MilanoToday presso Libraccio.',
    startTime: '2026-12-08T19:00:00.000Z',
    endTime: '2026-12-08T21:30:00.000Z'
  };

  const check = verifyEventTemporalConsistency(wrongEvent, Date.parse('2026-12-08T16:00:00.000Z'));
  assert.equal(check.isValidForScheduledDate, false);
  assert.ok(check.issues.some(msg => /Data calendario non corrispondente/i.test(msg)));
});
