/**
 * MilanoToday Eventi Crawler (`services/crawlers/milanoTodayCrawler.js`)
 * Targets:
 * - https://www.milanotoday.it/eventi/dal/${today}/al/${today}/
 * - https://www.milanotoday.it/eventi/dal/${tomorrow}/al/${tomorrow}/
 * - Fallback: https://www.milanotoday.it/eventi/
 */

import {
  universalFetch,
  cleanDescription,
  decodeHtml,
  hashString,
  getRomeDateStrings,
  buildRomeTimestampMs,
  parseItalianDateRange,
  isDateRangeActiveOnDay,
  classifyMilanCategory,
  detectFreeEntry,
  resolveVenueInstagram,
  verifyEventTemporalConsistency
} from './crawlerUtils.js';

export async function crawlMilanoToday({ nowMs = Date.now(), fetcher = universalFetch } = {}) {
  const { today, tomorrow } = getRomeDateStrings(nowMs);
  const fallbackYear = parseInt(today.slice(0, 4), 10);
  const scopedUrls = [
    { url: `https://www.milanotoday.it/eventi/dal/${today}/al/${today}/`, scope: 'today' },
    { url: `https://www.milanotoday.it/eventi/dal/${tomorrow}/al/${tomorrow}/`, scope: 'tomorrow' }
  ];

  const events = [];
  const candidateCards = [];
  const seenIds = new Set();
  const windowEndMs = nowMs + 24 * 3600 * 1000;

  const processListingHtml = (html, url, scope) => {
    // Match <article class="...c-card...">
    const cardMatches = [...html.matchAll(/<article\b[^>]*class="[^"]*c-card[^"]*"[^>]*>([\s\S]*?)<\/article>/gi)];

    for (const cm of cardMatches) {
      const chunk = cm[1];
      const headingMatch = chunk.match(/<(?:h2|h3)\b[^>]*class="[^"]*c-card__heading[^"]*"[^>]*>([\s\S]*?)<\/(?:h2|h3)>/i)
        || chunk.match(/<(?:h2|h3)\b[^>]*>([\s\S]*?)<\/(?:h2|h3)>/i);
      if (!headingMatch) continue;

      const title = decodeHtml(headingMatch[1].replace(/<[^>]+>/g, '')).trim();
      if (!title || title.length < 3) continue;

      const linkMatch = chunk.match(/href="(\/eventi\/[^"]+)"/i) || chunk.match(/href="([^"*]+\/eventi\/[^"]+)"/i);
      let sourceUrl = linkMatch ? linkMatch[1] : url;
      if (sourceUrl.startsWith('//')) sourceUrl = 'https:' + sourceUrl;
      else if (sourceUrl.startsWith('/')) sourceUrl = 'https://www.milanotoday.it' + sourceUrl;

      // Venue from #icon-map-pin
      const venuePinMatch = chunk.match(/#icon-map-pin[\s\S]*?<span\b[^>]*>([\s\S]*?)<\/span>/i);
      const venueName = venuePinMatch ? decodeHtml(venuePinMatch[1].replace(/<[^>]+>/g, '')).trim() : 'Milano';

      // Date / calendar details
      const calMatch = chunk.match(/#icon-calendar[\s\S]*?<span\b[^>]*>([\s\S]*?)<\/span>/i);
      const calText = calMatch ? decodeHtml(calMatch[1].replace(/<[^>]+>/g, '')).trim() : '';

      // Parse explicit calendar date or date range from the card and strictly verify against [today, tomorrow]
      const calRange = parseItalianDateRange(calText, { fallbackYear, allowYearless: true });
      let targetDate = null;

      if (scope === 'today') {
        if (calRange && !isDateRangeActiveOnDay(calRange, today)) continue;
        targetDate = today;
      } else if (scope === 'tomorrow') {
        if (calRange && !isDateRangeActiveOnDay(calRange, tomorrow)) continue;
        targetDate = tomorrow;
      } else {
        // Unscoped fallback page (/eventi/): require an explicit date active on today or tomorrow
        if (!calRange) continue;
        if (isDateRangeActiveOnDay(calRange, today)) {
          targetDate = today;
        } else if (isDateRangeActiveOnDay(calRange, tomorrow)) {
          targetDate = tomorrow;
        } else {
          continue;
        }
      }

      const id = `milanotoday-${hashString(sourceUrl + title)}`;
      if (seenIds.has(id)) continue;

      // Category from kicker
      const kickerMatch = chunk.match(/class="[^"]*c-card__kicker[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      const kicker = kickerMatch ? decodeHtml(kickerMatch[1].replace(/<[^>]+>/g, '')).trim() : '';

      // Pricing badge
      const isFree = detectFreeEntry(`${title} ${chunk}`) || /gratis|gratuito/i.test(chunk);
      const priceDetails = isFree ? 'GRATIS' : 'A Pagamento / Consulta MilanoToday';

      const category = classifyMilanCategory(`${title} ${kicker} ${venueName}`);

      // Extract hour if explicitly mentioned (e.g. ore 21:00)
      const hourMatch = chunk.match(/ore\s+(\d{1,2})[.:](\d{2})/i) || title.match(/ore\s+(\d{1,2})[.:](\d{2})/i);
      const startHour = hourMatch ? parseInt(hourMatch[1], 10) : (category === 'mostre' ? 10 : 20);
      const startMin = hourMatch ? parseInt(hourMatch[2], 10) : 0;

      const startMs = buildRomeTimestampMs(targetDate, startHour, startMin);
      const durationHours = category === 'mostre' ? 8 : 2.5;
      const endMs = startMs + durationHours * 3600 * 1000;

      if (Number.isNaN(startMs)) continue;

      // If today's slot has already finished, skip here so tomorrow's scoped URL (if active tomorrow) can pick it up
      if (endMs <= nowMs || startMs > windowEndMs) continue;

      seenIds.add(id);

      const isInterval = Boolean(calText && (calText.includes('dal') || calText.includes('al')));

      candidateCards.push({
        id,
        sourceUrl,
        title,
        chunk,
        venueName,
        calText,
        isFree,
        priceDetails,
        category,
        startHour,
        startMin,
        targetDate,
        startMs,
        endMs,
        isInterval
      });
    }
  };

  for (const { url, scope } of scopedUrls) {
    try {
      const html = await fetcher(url);
      processListingHtml(html, url, scope);
    } catch {
      // Continue to next URL
    }
  }

  // Only consult the unscoped /eventi/ homepage if scoped date queries returned nothing
  if (candidateCards.length === 0) {
    try {
      const fallbackUrl = 'https://www.milanotoday.it/eventi/';
      const html = await fetcher(fallbackUrl);
      processListingHtml(html, fallbackUrl, 'fallback');
    } catch {
      // Ignore fallback error
    }
  }

  // Fetch detail pages in batches for events (prioritizing interval/recurring ones)
  const batchSize = 5;
  for (let i = 0; i < candidateCards.length; i += batchSize) {
    const batch = candidateCards.slice(i, i + batchSize);
    const detailResults = await Promise.allSettled(
      batch.map(async card => {
        // Fetch article detail page if it has an interval date or title suggests recurrence
        if (card.sourceUrl && (card.isInterval || /comedy|openmic|rassegna|corso|laboratorio|serata|tutti/i.test(card.title))) {
          try {
            const detailHtml = await fetcher(card.sourceUrl);
            return { card, detailHtml };
          } catch {
            return { card, detailHtml: '' };
          }
        }
        return { card, detailHtml: '' };
      })
    );

    for (const res of detailResults) {
      if (res.status !== 'fulfilled') continue;
      const { card, detailHtml } = res.value;

      // Validate JSON-LD Event startDate/endDate when present on detail page
      let detailDateConflict = false;
      if (detailHtml) {
        const ldMatches = [...detailHtml.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
        for (const lm of ldMatches) {
          try {
            const parsed = JSON.parse(lm[1]);
            const items = Array.isArray(parsed) ? parsed : [parsed];
            const evLd = items.find(it => it && (it['@type'] === 'Event' || it['@type'] === 'MusicEvent'));
            if (evLd && (evLd.startDate || evLd.endDate)) {
              const ldStartYMD = evLd.startDate ? String(evLd.startDate).slice(0, 10) : null;
              const ldEndYMD = evLd.endDate ? String(evLd.endDate).slice(0, 10) : null;
              if (!isDateRangeActiveOnDay({ startYMD: ldStartYMD, endYMD: ldEndYMD }, card.targetDate)) {
                detailDateConflict = true;
                break;
              }
            }
          } catch {
            // Ignore malformed JSON-LD
          }
        }
      }
      if (detailDateConflict) continue;

      // Extract description or body text from detail page
      let detailSnippet = '';
      if (detailHtml) {
        const bodyMatch = detailHtml.match(/class="[^"]*(?:entry-content|article-body|c-entry__content|body)[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
        detailSnippet = (bodyMatch ? bodyMatch[1] : detailHtml.slice(0, 4000)).replace(/<[^>]+>/g, ' ');
      }

      const description = `Evento a Milano (${card.calText || 'oggi/domani'}) segnalato da MilanoToday presso ${card.venueName}.`;

      const candidateEvent = {
        id: card.id,
        source: 'MilanoToday',
        sourceName: 'MilanoToday Eventi',
        title: card.title,
        description,
        pageText: `${card.chunk} ${detailSnippet}`,
        startTime: new Date(card.startMs).toISOString(),
        endTime: new Date(card.endMs).toISOString(),
        venueName: card.venueName,
        address: /milano/i.test(card.venueName) ? card.venueName : `${card.venueName}, Milano`,
        neighborhood: 'Milano',
        isFree: card.isFree,
        isSoldOut: false,
        priceDetails: card.priceDetails,
        category: card.category,
        eventType: 'SPECIAL_EVENT',
        mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(card.venueName + ' Milano')}`,
        instagramUrl: resolveVenueInstagram(card.venueName),
        facebookUrl: null,
        sourceUrl: card.sourceUrl,
        origin: 'milanotoday_crawler',
        sourceBadge: 'MILANOTODAY'
      };

      const consistency = verifyEventTemporalConsistency(candidateEvent, nowMs);
      if (!consistency.isValidForScheduledDate) {
        // Exclude events explicitly scheduled for a different date or weekday
        continue;
      }

      const finalEvent = consistency.event || candidateEvent;
      const finalStartMs = Date.parse(finalEvent.startTime);
      const finalEndMs = Date.parse(finalEvent.endTime);
      if (finalEndMs <= nowMs || finalStartMs > windowEndMs) {
        continue;
      }

      events.push(finalEvent);
    }
  }

  return events;
}

export default { crawlMilanoToday };

