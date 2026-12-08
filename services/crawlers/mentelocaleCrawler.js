/**
 * Mentelocale Milano Eventi Crawler (`services/crawlers/mentelocaleCrawler.js`)
 * Targets:
 * - https://www.mentelocale.it/milano/eventi/oggi/
 * - https://www.mentelocale.it/milano/eventi/domani/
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
  resolveVenueInstagram
} from './crawlerUtils.js';

export async function crawlMentelocale({ nowMs = Date.now(), fetcher = universalFetch } = {}) {
  const targetUrls = [
    'https://www.mentelocale.it/milano/eventi/oggi/',
    'https://www.mentelocale.it/milano/eventi/domani/'
  ];

  const { today, tomorrow } = getRomeDateStrings(nowMs);
  const nowYear = parseInt(today.slice(0, 4), 10);
  const windowEndMs = nowMs + 24 * 3600 * 1000;
  const events = [];
  const seenIds = new Set();

  for (const url of targetUrls) {
    try {
      const html = await fetcher(url);
      const isTomorrow = url.includes('/domani/');
      const targetDate = isTomorrow ? tomorrow : today;

      // Scope card extraction strictly to `.lab-sec` sections (the actual daily agenda categories: musica, teatro, mostre, cinema, etc.)
      // This strictly prevents pulling editorial news from `.redrail` / `.redstrip` (e.g. far-future 2027 stadium tour announcements).
      const labSections = [...html.matchAll(/<section\b[^>]*class="[^"]*lab-sec[^"]*"[^>]*>([\s\S]*?)<\/section>/gi)];
      const agendaHtml = labSections.length > 0 ? labSections.map(s => s[1]).join('\n') : html;

      // Match event card anchors (`<a ... href=".../milano/.../ID-slug.htm">`)
      const cardMatches = [...agendaHtml.matchAll(/<a\b[^>]*href="([^"]*\/milano\/[^"]*\d+-[^"]+\.htm)"[^>]*>([\s\S]*?)<\/a>/gi)];

      for (const cm of cardMatches) {
        let sourceUrl = cm[1];
        if (sourceUrl.startsWith('/')) {
          sourceUrl = 'https://www.mentelocale.it' + sourceUrl;
        }
        const inner = cm[2];

        // Heading / Title in h3 or h4
        const headingMatch = inner.match(/<(?:h2|h3|h4)\b[^>]*>([\s\S]*?)<\/(?:h2|h3|h4)>/i);
        if (!headingMatch) continue;

        const title = decodeHtml(headingMatch[1].replace(/<[^>]+>/g, '')).trim();
        if (!title || title.length < 4) continue;

        // Temporal Guard: Exclude future years that do not match the current rolling 24h window
        const futureYearMatch = title.match(/\b(202[7-9]|20[3-9]\d)\b/);
        if (futureYearMatch && parseInt(futureYearMatch[1], 10) > nowYear) {
          continue;
        }

        // Excerpt / Description
        const descMatch = inner.match(/class="[^"]*(?:lab-lead-estratto|descrizione|excerpt|lead)[^"]*"[^>]*>([\s\S]*?)<\/[a-z]+>/i);
        const descRaw = descMatch ? descMatch[1] : '';
        const description = cleanDescription(descRaw) || `Appuntamento in programma a Milano selezionato da Mentelocale.`;

        // If the excerpt explicitly specifies a date/range with a year, ensure targetDate falls inside it
        const excerptRange = parseItalianDateRange(descRaw, { fallbackYear: nowYear, allowYearless: false });
        if (excerptRange && !isDateRangeActiveOnDay(excerptRange, targetDate)) {
          continue;
        }

        const id = `mentelocale-${hashString(sourceUrl + title)}`;
        if (seenIds.has(id)) continue;

        // Venue
        const placeMatch = inner.match(/class="[^"]*(?:lab-lead-place|luogo|place)[^"]*"[^>]*>([\s\S]*?)<\/[a-z]+>/i);
        const venueName = placeMatch ? decodeHtml(placeMatch[1].replace(/<[^>]+>/g, '')).trim() : 'Milano';

        // Hour extraction (e.g. ore 21.00 or ore 20:30)
        const hourMatch = inner.match(/ore\s+(\d{1,2})[.:](\d{2})/i) || title.match(/ore\s+(\d{1,2})[.:](\d{2})/i);
        const category = classifyMilanCategory(`${title} ${inner}`);
        const startHour = hourMatch ? parseInt(hourMatch[1], 10) : (category === 'mostre' ? 10 : 20);
        const startMin = hourMatch ? parseInt(hourMatch[2], 10) : (hourMatch ? 0 : 30);

        const startMs = buildRomeTimestampMs(targetDate, startHour, startMin);
        const endMs = startMs + 2 * 3600 * 1000;

        if (Number.isNaN(startMs) || endMs <= nowMs || startMs > windowEndMs) {
          continue;
        }

        seenIds.add(id);

        const isFree = detectFreeEntry(`${title} ${inner}`);

        events.push({
          id,
          source: 'Mentelocale',
          sourceName: 'Mentelocale Milano',
          title,
          description,
          startTime: new Date(startMs).toISOString(),
          endTime: new Date(endMs).toISOString(),
          venueName,
          address: `${venueName}, Milano`,
          neighborhood: 'Milano',
          isFree,
          isSoldOut: false,
          priceDetails: isFree ? 'GRATIS' : 'Biglietti su Mentelocale',
          category,
          eventType: 'SPECIAL_EVENT',
          mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venueName + ' Milano')}`,
          instagramUrl: resolveVenueInstagram(venueName),
          facebookUrl: null,
          sourceUrl,
          origin: 'mentelocale_crawler',
          sourceBadge: 'MENTELOCALE'
        });
      }

      if (events.length >= 15) break;
    } catch {
      // Continue next target URL
    }
  }

  return events;
}

export default { crawlMentelocale };

