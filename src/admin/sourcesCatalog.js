/**
 * Complete Catalog of Event Data Sources (`src/admin/sourcesCatalog.js`)
 * Single source of truth for the Admin Sources Console:
 * 1. Primary Automated Crawlers (every 2h via GitHub Actions -> Firestore)
 * 2. Direct Verifier Adapters & Editorial Portals (3x/day via EventVerifierAgent)
 * 3. Institutional Milanese Venues & Cultural Calendars
 */

export const PRIMARY_CRAWLER_SOURCES = [
  {
    id: 'zero',
    name: 'Zero Milano',
    badge: 'ZERO',
    accent: 'emerald',
    pipeline: 'Crawler Automatico (ogni 2h)',
    modulePath: 'services/crawlers/zeroCrawler.js',
    method: 'WP REST API v2 + fallback HTML / JSON-LD',
    categories: ['Concerti & Club', 'Mostre', 'Cinema', 'Talk', 'Mercati'],
    endpoints: [
      { label: 'API Eventi Milano', url: 'https://zero.eu/api/v2/events?metro_area=milano' },
      { label: 'Agenda Oggi', url: 'https://zero.eu/it/milano/eventi/oggi/' },
      { label: 'Agenda Domani', url: 'https://zero.eu/it/milano/eventi/domani/' }
    ],
    primaryUrl: 'https://zero.eu/it/milano/eventi/',
    notes: 'Estrae eventi geolocalizzati su Milano (e rileva Fuori Porta) con orario esatto e prezzo.'
  },
  {
    id: 'milanotoday',
    name: 'MilanoToday Eventi',
    badge: 'MILANOTODAY',
    accent: 'sky',
    pipeline: 'Crawler Automatico (ogni 2h)',
    modulePath: 'services/crawlers/milanoTodayCrawler.js',
    method: 'HTML Cards giornaliere + Parser Date Italiane + JSON-LD + Gate 5',
    categories: ['Mostre & Musei', 'Eventi Cittadini', 'Spettacoli', 'Libri', 'Mercatini'],
    endpoints: [
      { label: 'Eventi Oggi/Domani', url: 'https://www.milanotoday.it/eventi/' }
    ],
    primaryUrl: 'https://www.milanotoday.it/eventi/',
    notes: 'Interroga gli URL filtrati per data (/dal/oggi/al/oggi/ e domani) e verifica rigorosamente le date italiane.'
  },
  {
    id: 'yesmilano',
    name: 'YesMilano (Ufficiale Comune)',
    badge: 'YESMILANO',
    accent: 'rose',
    pipeline: 'Crawler Automatico (ogni 2h)',
    modulePath: 'services/crawlers/yesMilanoCrawler.js',
    method: 'HTML Listing + Pagine Dettaglio + tag <time datetime>',
    categories: ['Grandi Eventi', 'Fiere & Festival', 'Mostre', 'Cinema'],
    endpoints: [
      { label: 'Tutti gli Eventi', url: 'https://www.yesmilano.it/eventi/tutti-gli-eventi' }
    ],
    primaryUrl: 'https://www.yesmilano.it/eventi/tutti-gli-eventi',
    notes: 'Portale ufficiale di promozione di Milano; valida le date di inizio/fine dai tag <time> scartando eventi conclusi o futuri.'
  },
  {
    id: 'mentelocale',
    name: 'Mentelocale Milano',
    badge: 'MENTELOCALE',
    accent: 'purple',
    pipeline: 'Crawler Automatico (ogni 2h)',
    modulePath: 'services/crawlers/mentelocaleCrawler.js',
    method: 'HTML Sezioni Agenda (.lab-sec) + Verifica Estratti',
    categories: ['Musica', 'Teatro', 'Mostre', 'Cinema', 'Food & Incontri'],
    endpoints: [
      { label: 'Agenda Oggi', url: 'https://www.mentelocale.it/milano/eventi/oggi/' },
      { label: 'Agenda Domani', url: 'https://www.mentelocale.it/milano/eventi/domani/' }
    ],
    primaryUrl: 'https://www.mentelocale.it/milano/eventi/oggi/',
    notes: 'Scansiona selettivamente le sezioni agenda giornaliere escludendo annunci di tour futuri.'
  },
  {
    id: 'dice',
    name: 'DICE.fm Milano',
    badge: 'DICE',
    accent: 'amber',
    pipeline: 'Crawler Real-Time (ogni 2h + Verifier)',
    modulePath: 'backend/diceMilanCrawler.js',
    method: 'Next.js SSR (__NEXT_DATA__) + Arricchimento JSON-LD',
    categories: ['Concerti Live', 'Club Night', 'Cinema (es. Beltrade)', 'Workshop'],
    endpoints: [
      { label: 'Browse Milano', url: 'https://dice.fm/browse/milano-5d68e89f7f285e094f60b00e' }
    ],
    primaryUrl: 'https://dice.fm/browse/milano-5d68e89f7f285e094f60b00e',
    notes: 'Dati diretti da biglietteria ufficiale con stato Sold Out, prezzo e orario esatto.'
  }
];

export const VERIFIER_ADAPTER_SOURCES = [
  {
    id: 'cinemino',
    name: 'Il Cinemino — Programmazione Sala',
    badge: 'ADAPTER DIRETTO',
    category: 'Cinema & Rassegne',
    modulePath: 'backend/adapters/cinemino.js',
    method: 'Schedule Table Parser + Gate Completezza',
    schedule: '3× al giorno (EventVerifierAgent)',
    url: 'https://www.ilcinemino.it/programmazione/',
    notes: 'Estrae ogni singola proiezione giornaliera con controllo incrociato del numero di orari.'
  },
  {
    id: 'milanocinema',
    name: 'MilanoCinema — Sale d’Essai Milano',
    badge: 'ADAPTER DIRETTO',
    category: 'Cinema & Rassegne',
    modulePath: 'backend/adapters/milanocinema.js',
    method: 'Daily Showtime Adapter (solo Milano città)',
    schedule: '3× al giorno (EventVerifierAgent)',
    url: 'https://milanocinema.com/',
    notes: 'Copre Anteo, Cinema Beltrade, Cinema Mexico, Cineteca Arlecchino e altre sale milanesi.'
  },
  {
    id: 'verso',
    name: 'Libreria Verso — Appuntamenti',
    badge: 'ADAPTER DIRETTO',
    category: 'Libri & Talk',
    modulePath: 'backend/adapters/verso.js',
    method: 'WordPress Listing Parser con Permalink dedicati',
    schedule: '3× al giorno (EventVerifierAgent)',
    url: 'http://www.libreriaverso.com/appuntamenti/',
    notes: 'Presentazioni editoriali, dialoghi con autori e reading in Porta Ticinese.'
  },
  {
    id: 'vivimilano',
    name: 'ViviMilano (Corriere della Sera)',
    badge: 'PORTALE VERIFICATO',
    category: 'Agenda Cittadina & Spettacoli',
    modulePath: 'src/services/domainCrawlerService.js',
    method: 'Editorial Agenda & Daily Listing',
    schedule: 'Monitoraggio continuo / Verifier',
    url: 'https://vivimilano.corriere.it/',
    notes: 'Agenda cittadina con selezione di spettacoli, locali, cinema e aperture.'
  }
];

export const INSTITUTIONAL_VENUE_SOURCES = [
  { name: 'Santeria Toscana 31 — Calendario Eventi', category: 'Concerti & Club', group: 'concerti', method: 'HTML Calendar + Liveurope', url: 'https://www.santeria.milano.it/eventi/' },
  { name: 'Pirelli HangarBicocca — Mostre Temporanee', category: 'Mostre & Musei', group: 'mostre', method: 'Structured HTML', url: 'https://pirellihangarbicocca.org/mostra/luciano-fabro/' },
  { name: 'Gallerie d’Italia Piazza Scala — Mostre', category: 'Mostre & Musei', group: 'mostre', method: 'Temporary Exhibition Feed', url: 'https://gallerieditalia.com/it/milano/mostre-e-iniziative/mostre/2026/09/24/mostra-libere-1946-2026-le-conquiste-delle-donne-milano/' },
  { name: 'Palazzo Reale Milano — Mostra "Dalí e la Moda"', category: 'Mostre & Musei', group: 'mostre', method: 'Civic Exhibition Portal', url: 'https://www.palazzorealemilano.it/-/dali-e-la-moda' },
  { name: 'GAM Galleria d’Arte Moderna — Mostre', category: 'Mostre & Musei', group: 'mostre', method: 'Civic Exhibition Portal', url: 'https://www.gam-milano.com/mostre/200/pellizza-da-volpedo-i-capolavori' },
  { name: 'Palazzo Reale Milano — Mostra "I Brueghel"', category: 'Mostre & Musei', group: 'mostre', method: 'Civic Exhibition Portal', url: 'https://www.palazzorealemilano.it/-/brueghel' },
  { name: 'Fondazione Prada — Calendario & Cinema Godard', category: 'Mostre & Cinema', group: 'mostre', method: 'Calendar Feed', url: 'https://www.fondazioneprada.org/calendario/?period=current&tmpl=1' },
  { name: 'MUDEC — Mostre Temporanee in Corso', category: 'Mostre & Musei', group: 'mostre', method: 'WP REST + HTML', url: 'https://www.mudec.it/mostre-in-corso-2/' },
  { name: 'Villa Necchi Campiglio — FAI Eventi Speciali', category: 'Aperture Speciali', group: 'mostre', method: 'JSON-LD Events', url: 'https://fondoambiente.it/luoghi/villa-necchi-campiglio/eventi' },
  { name: 'Cineteca Milano Arlecchino', category: 'Cinema & Rassegne', group: 'cinema', method: 'Calendar Scraper', url: 'https://www.cinetecamilano.it/luogo/cineteca-milano-arlecchino/' },
  { name: 'SpazioCinema Anteo Palazzo del Cinema', category: 'Cinema & Rassegne', group: 'cinema', method: 'Showtime Parser', url: 'https://www.spaziocinema.info/milano' },
  { name: 'Cinema Beltrade — Programmazione MilanoCinema', category: 'Cinema & Rassegne', group: 'cinema', method: 'Daily Showtime API', url: 'https://milanocinema.com/it/cinema/beltrade' },
  { name: 'Cinema Mexico — Programmazione MilanoCinema', category: 'Cinema & Rassegne', group: 'cinema', method: 'Daily Showtime API', url: 'https://milanocinema.com/cinema/mexico' },
  { name: 'Il Cinemino — Programmazione Sala & Classics', category: 'Cinema & Rassegne', group: 'cinema', method: 'Schedule Table Parser', url: 'https://www.ilcinemino.it/programmazione/' },
  { name: 'Piccolo Teatro Strehler', category: 'Teatro', group: 'teatro', method: 'Calendar API', url: 'https://www.piccoloteatro.org/it/theaters/piccolo-teatro-strehler' },
  { name: 'Teatro Franco Parenti — Cartellone Spettacoli', category: 'Teatro', group: 'teatro', method: 'HTML + JSON-LD', url: 'https://teatrofrancoparenti.it/cartellone/spettacoli-teatro-milano/' },
  { name: 'Teatro Elfo Puccini — Teatro Contemporaneo', category: 'Teatro', group: 'teatro', method: 'Season Schedule Parser', url: 'https://www.elfo.org/' },
  { name: 'Teatro Manzoni — Programma Spettacoli', category: 'Teatro', group: 'teatro', method: 'Structured HTML', url: 'https://www.teatromanzoni.it/programma/' },
  { name: 'Casa della Cultura Milano (Via Borgogna 3)', category: 'Politica, Attivismo & Sociale', group: 'libri', method: 'WP REST + Calendar', url: 'https://www.casadellacultura.it/' },
  { name: 'Camera del Lavoro / CGIL Milano — Stagione Culturale 2026', category: 'Politica, Attivismo & Sociale', group: 'libri', method: 'WP REST + Agenda', url: 'https://www.cgil.milano.it/stagione-culturale-2026/' },
  { name: 'Casa delle Donne di Milano — Calendario Eventi', category: 'Politica, Attivismo & Sociale', group: 'libri', method: 'WP Calendar Parser', url: 'https://www.casadonnemilano.it/calendario-eventi-nella-casa/' },
  { name: 'Fondazione Giangiacomo Feltrinelli — Partecipa', category: 'Libri, Talk & Conferenze', group: 'libri', method: 'WP REST API', url: 'https://fondazionefeltrinelli.it/partecipa-home/' },
  { name: 'Libreria Verso — Calendario Appuntamenti', category: 'Libri, Talk & Conferenze', group: 'libri', method: 'WP Events Parser', url: 'http://www.libreriaverso.com/appuntamenti/' },
  { name: 'Triennale Milano — Scheda & Programmazione Zero.eu', category: 'Libri, Talk & Mostre', group: 'mostre', method: 'Zero.eu Structured Feed', url: 'https://zero.eu/it/luoghi/4032-triennale-di-milano,milano/' },
  { name: 'ViviMilano Corriere della Sera — Agenda Eventi & Locali', category: 'Agenda Cittadina, Spettacoli & Cinema', group: 'concerti', method: 'Editorial Agenda & Daily Listing', url: 'https://vivimilano.corriere.it/' }
];

/**
 * Matches an event object to one of the known source IDs (crawler or verifier adapter).
 */
export function matchEventSourceId(ev = {}) {
  const src = String(ev.source || ev.sourceBadge || ev.sourceName || '').toLowerCase();
  const id = String(ev.id || '').toLowerCase();
  const url = String(ev.sourceUrl || '').toLowerCase();

  if (src.includes('zero') || id.startsWith('zero-') || url.includes('zero.eu')) return 'zero';
  if (src.includes('milanotoday') || id.startsWith('milanotoday-') || url.includes('milanotoday.it')) return 'milanotoday';
  if (src.includes('yesmilano') || id.startsWith('yesmilano-') || url.includes('yesmilano.it')) return 'yesmilano';
  if (src.includes('mentelocale') || id.startsWith('mentelocale-') || url.includes('mentelocale.it')) return 'mentelocale';
  if (src.includes('dice') || id.startsWith('dice-') || url.includes('dice.fm')) return 'dice';
  if (src.includes('vivimilano') || id.startsWith('vivimilano-') || url.includes('vivimilano.corriere.it')) return 'vivimilano';
  if (id.startsWith('cinemino-') || url.includes('ilcinemino.it')) return 'cinemino';
  if (id.startsWith('milanocinema-') || url.includes('milanocinema.com')) return 'milanocinema';
  if (id.startsWith('verso-') || url.includes('libreriaverso.com')) return 'verso';
  return 'other';
}

/**
 * Computes real-time event counts and percentage shares per source from the active live feed.
 */
export function computeLiveSourceStats(events = []) {
  const counts = {
    zero: 0,
    milanotoday: 0,
    yesmilano: 0,
    mentelocale: 0,
    dice: 0,
    cinemino: 0,
    milanocinema: 0,
    verso: 0,
    vivimilano: 0,
    other: 0
  };
  const activeDomains = new Set();

  for (const ev of (events || [])) {
    if (!ev) continue;
    const key = matchEventSourceId(ev);
    counts[key] = (counts[key] || 0) + 1;

    if (ev.sourceUrl) {
      try {
        const host = new URL(ev.sourceUrl).hostname.toLowerCase().replace(/^www\./, '');
        if (host) activeDomains.add(host);
      } catch { /* ignore invalid URL */ }
    }
  }

  const total = (events || []).length;
  const shares = {};
  for (const [k, count] of Object.entries(counts)) {
    shares[k] = total > 0 ? Math.round((count / total) * 100) : 0;
  }

  return {
    total,
    counts,
    shares,
    activeDomainCount: activeDomains.size
  };
}
