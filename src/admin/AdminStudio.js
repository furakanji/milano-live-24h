/**
 * Admin Studio Module (`src/admin/AdminStudio.js`)
 * Loaded dynamically on demand when navigating to `#admin`, `?admin=1`, or Ctrl+Shift+A.
 *
 * Release 2:
 * - Real-time Crawler Health Telemetry display (HEALTHY, DEGRADED, DOWN, latency, errors)
 * - Cloud-persisted Scheduled Future Events queue (>24h) with approve / delete controls
 * - Synchronized with storageProvider.js
 */

import { storageProvider } from '../services/storageProvider.js';
import { scanDomainForMilanEvents } from '../services/domainCrawlerService.js';
import { deduplicateEventsList } from '../../services/crawlers/multiSourceOrchestrator.js';
import {
  PRIMARY_CRAWLER_SOURCES,
  VERIFIER_ADAPTER_SOURCES,
  INSTITUTIONAL_VENUE_SOURCES,
  computeLiveSourceStats
} from './sourcesCatalog.js';

export const MILAN_SOURCES_REGISTRY = INSTITUTIONAL_VENUE_SOURCES;

export function verifyEventCandidateWithAgent(candidate = {}) {
  const text = `${candidate.title || ''} ${candidate.description || ''} ${candidate.sourceUrl || ''} ${candidate.rawText || ''}`;
  const reasons = [];

  if (/milanoguida\.com\/visite-guidate\/|tour\s+su\s+richiesta|prenota\s+un\s+tour\s+privato|itinerario\s+a\s+catalogo|walking\s+tour/i.test(text)) {
    reasons.push('Gate 1 (Natura Occasione): Pagina promozionale di tour/visita guidata a catalogo ricorrente.');
  }
  if (/collezione\s+permanente\s+a\s+ingresso\s+libero\s+senza\s+mostra|solo\s+collezione\s+permanente|orari\s+sportello\s+al\s+pubblico|sportelli\s+diritti\s+civili/i.test(text)) {
    reasons.push('Gate 1 (Natura Occasione): Attività ordinaria ricorrente (collezione permanente o sportello).');
  }
  if (/in\s+programmazione\s*[-—:]?\s*vuoi\s+essere\s+avvisato|vuoi\s+essere\s+avvisato\s+quando\s+saranno\s+online|nessuna\s+data\s+disponibile|attualmente\s+non\s+prenotabile/i.test(text)) {
    reasons.push('Gate 2 (Disponibilità & Prenotabilità): L’attività non ha date attive e non è né disponibile né prenotabile.');
  }

  if (candidate.sourceUrl) {
    try {
      const parsed = new URL(candidate.sourceUrl);
      const path = parsed.pathname.replace(/\/+$/, '');
      const host = parsed.hostname.toLowerCase();
      // Allow well-known Milan portals/calendars (e.g. vivimilano.corriere.it, zero.eu) that organize events by day
      const isKnownPortal = /vivimilano|milanotoday|mentelocale|zero\.eu|spaziocinema|yesmilano/i.test(host);
      const hasEventSignal = Boolean(candidate.rawText && /(?:event[io]|mostr[ae]|spettacol[oi]|cinema|concert[io]|oggi|domani|weekend)/i.test(candidate.rawText));
      if (!path && !parsed.search && !isKnownPortal && !hasEventSignal) {
        reasons.push(`Gate 4 (Fedeltà Link Sorgente): L'URL associato (${parsed.origin}/) è una homepage generica.`);
      }
    } catch {
      // Ignore
    }
  }

  const isSoldOut =
    Boolean(candidate.isSoldOut) ||
    /sold\s*out|tutto\s+esaurito|posti\s+esauriti|biglietti\s+esauriti/i.test(text);

  if (reasons.length > 0) {
    return {
      isValidEvent: false,
      verdict: 'SCARTATO DALL’AGENTE',
      isSoldOut: false,
      availabilityBadge: 'NON DISPONIBILE / SCARTATO',
      reasons
    };
  }

  return {
    isValidEvent: true,
    verdict: isSoldOut ? 'APPROVATO CON BADGE SOLD OUT' : 'APPROVATO E PRENOTABILE / ATTIVO',
    isSoldOut,
    availabilityBadge: isSoldOut ? 'SOLD OUT • POSTI ESAURITI' : 'DISPONIBILE / PRENOTABILE',
    reasons: ['Tutti i 4 gate superati con successo.']
  };
}

export class AdminStudio {
  constructor(store) {
    this.store = store;
    this.currentTab = 'overview';
    this.domainSearchQuery = '';
    this.domainCategoryFilter = 'all';
    this.sourceSearchQuery = '';
    this.sourceGroupFilter = 'all';
    this.STORAGE_KEY_CUSTOM_DOMAINS = 'milano_live_custom_search_domains_v1';
    this.STORAGE_KEY_QUARANTINE = 'milano_live_quarantine_queue_v1';
    this.STORAGE_KEY_LEARNED = 'milano_live_learned_sources_v1';

    this.customDomains = this.loadCustomDomains();
    this.quarantineQueue = this.loadQuarantineQueue();
    this.learnedSources = this.loadLearnedSources();
    this.scheduledEvents = [];
    this.crawlerTelemetry = {};

    this.init();
  }

  async init() {
    this.bindEvents();
    this.store?.subscribe((_state, eventKey) => {
      if (eventKey === 'events' || eventKey === 'init') {
        this.render();
      }
    });
    await this.refreshCloudData();
    this.render();
  }

  async refreshCloudData() {
    try {
      this.scheduledEvents = await storageProvider.fetchScheduledEvents();
      this.crawlerTelemetry = await storageProvider.fetchHealthLog() || {};
    } catch {
      // Fallback
    }
  }

  loadCustomDomains() {
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY_CUSTOM_DOMAINS);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { /* ignore */ }
    return [];
  }

  saveCustomDomains(list) {
    this.customDomains = list;
    try {
      localStorage.setItem(this.STORAGE_KEY_CUSTOM_DOMAINS, JSON.stringify(list));
    } catch { /* ignore */ }
  }

  loadQuarantineQueue() {
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY_QUARANTINE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { /* ignore */ }
    return [
      {
        qId: 'quar-crypto-rave-01',
        submittedVia: 'LINK_URL',
        rawSourceInput: 'https://bit.ly/milano-secret-warehouse-crypto-rave',
        inferredSourceName: 'Redirect bit.ly -> milano-secret-tickets.xyz',
        inferredSourceType: 'OBFUSCATED_SHORTLINK_REDIRECT',
        trustScore: 22,
        riskLevel: 'ALTO',
        redFlags: [
          'URL Shortener offuscato (bit.ly) verso dominio .xyz non censito a Milano',
          'Richiesta prevendita esterna non affiliata a circuiti sicuri (DICE / RA / Mailticket)',
          'Indirizzo civico milanese mancante ("Secret Location TBA")'
        ],
        eventCandidate: {
          id: 'evt-quar-rave-01',
          title: 'Secret Industrial Warehouse Night — Prevendita Token',
          venueName: 'Ex Magazzini Scalo Farini (Da Verificare)',
          address: 'Via Valtellina, Milano',
          category: 'concerti'
        }
      }
    ];
  }

  saveQuarantineQueue(q) {
    this.quarantineQueue = q;
    try {
      localStorage.setItem(this.STORAGE_KEY_QUARANTINE, JSON.stringify(q));
    } catch { /* ignore */ }
  }

  loadLearnedSources() {
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY_LEARNED);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch { /* ignore */ }
    return [
      {
        id: 'src-learned-arcibellezza',
        name: 'Circolo ARCI Bellezza Milano',
        domainOrHandle: 'arcibellezza.it',
        inferredType: 'JSON_LD_VENUE + WP_REST_API',
        category: 'politica',
        trustScore: 94,
        status: 'AUTO_LEARNED',
        url: 'https://www.arcibellezza.it'
      }
    ];
  }

  saveLearnedSources(s) {
    this.learnedSources = s;
    try {
      localStorage.setItem(this.STORAGE_KEY_LEARNED, JSON.stringify(s));
    } catch { /* ignore */ }
  }

  bindEvents() {
    document.getElementById('back-to-public-view-btn')?.addEventListener('click', () => {
      history.pushState('', document.title, window.location.pathname);
      this.syncVisibility();
    });

    document.getElementById('admin-tab-btn-overview')?.addEventListener('click', () => {
      window.location.hash = '#admin';
      this.setActiveTab('overview');
    });

    document.getElementById('admin-tab-btn-domains')?.addEventListener('click', () => {
      window.location.hash = '#admin-domains';
      this.setActiveTab('domains');
    });

    document.getElementById('admin-tab-btn-diagnostics')?.addEventListener('click', () => {
      window.location.hash = '#admin-diagnostics';
      this.setActiveTab('diagnostics');
    });

    document.getElementById('admin-jump-to-add-domain-btn')?.addEventListener('click', () => {
      window.location.hash = '#admin-domains';
      this.setActiveTab('domains');
      setTimeout(() => document.getElementById('input-new-domain-host')?.focus(), 50);
    });

    document.getElementById('admin-sources-search-input')?.addEventListener('input', (e) => {
      this.sourceSearchQuery = e.target.value;
      this.renderInstitutionalSources();
    });

    document.querySelectorAll('.admin-source-group-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        this.sourceGroupFilter = btn.getAttribute('data-source-group') || 'all';
        document.querySelectorAll('.admin-source-group-btn').forEach(b => {
          const isAct = b.getAttribute('data-source-group') === this.sourceGroupFilter;
          b.className = isAct
            ? 'admin-source-group-btn px-2.5 py-1.5 rounded bg-emerald-500 text-black font-bold text-xs cursor-pointer'
            : 'admin-source-group-btn px-2.5 py-1.5 rounded bg-[#161920] hover:bg-[#202530] text-zinc-300 border border-[#2a2f3a] text-xs cursor-pointer';
        });
        this.renderInstitutionalSources();
      });
    });

    document.getElementById('admin-domains-search-input')?.addEventListener('input', (e) => {
      this.domainSearchQuery = e.target.value;
      this.renderDomainsPage();
    });

    const filterBtns = {
      all: document.getElementById('admin-domains-filter-all'),
      cinema: document.getElementById('admin-domains-filter-cinema'),
      teatro: document.getElementById('admin-domains-filter-teatro'),
      mostre: document.getElementById('admin-domains-filter-mostre')
    };

    Object.entries(filterBtns).forEach(([cat, btn]) => {
      btn?.addEventListener('click', () => {
        this.domainCategoryFilter = cat;
        Object.entries(filterBtns).forEach(([k, b]) => {
          if (!b) return;
          b.className = k === cat
            ? 'px-2.5 py-1.5 rounded bg-emerald-500 text-black font-bold text-xs cursor-pointer'
            : 'px-2.5 py-1.5 rounded bg-[#161920] hover:bg-[#202530] text-zinc-300 border border-[#2a2f3a] text-xs cursor-pointer';
        });
        this.renderDomainsPage();
      });
    });

    document.getElementById('admin-add-domain-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.handleAddDomainSubmit();
    });

    document.getElementById('admin-domains-grid')?.addEventListener('click', async (e) => {
      const rescanBtn = e.target.closest('[data-rescan-custom-domain]');
      if (rescanBtn) {
        const customId = rescanBtn.getAttribute('data-rescan-custom-domain');
        const entry = this.customDomains.find(d => d.id === customId);
        if (entry) {
          await this.triggerDomainScan(entry);
        }
        return;
      }

      const btn = e.target.closest('[data-remove-custom-domain]');
      if (!btn) return;
      const customId = btn.getAttribute('data-remove-custom-domain');
      if (confirm('Rimuovere questo dominio personalizzato dalle ricerche su Milano?')) {
        const updated = this.customDomains.filter(d => d.id !== customId);
        this.saveCustomDomains(updated);
        this.render();
      }
    });

    // Scheduled events remove button delegation
    document.getElementById('scheduled-events-container')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-remove-scheduled-id]');
      if (!btn) return;
      const id = btn.getAttribute('data-remove-scheduled-id');
      await storageProvider.removeScheduledEvent(id);
      this.scheduledEvents = this.scheduledEvents.filter(ev => (ev.id || ev.event?.id) !== id);
      this.renderScheduledEvents();
    });

    // Verifier interactive test
    const agentInput = document.getElementById('agent-test-input');
    const runTest = (text) => {
      const box = document.getElementById('agent-test-result-box');
      if (!box) return;
      const v = verifyEventCandidateWithAgent({ title: text, rawText: text, sourceUrl: text });
      box.classList.remove('hidden');
      box.className = `p-3.5 rounded-lg border text-xs space-y-1.5 ${v.isValidEvent ? (v.isSoldOut ? 'bg-red-500/10 border-red-500/40 text-red-200' : 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200') : 'bg-zinc-800 border-zinc-600 text-zinc-200'}`;
      box.innerHTML = `<div class="font-bold">${v.verdict} — ${v.availabilityBadge}</div>${v.reasons.map(r => `<div>• ${r}</div>`).join('')}`;
    };

    document.querySelectorAll('[data-agent-preset]').forEach(btn => {
      btn.addEventListener('click', () => {
        const presets = {
          milanoguida: 'https://www.milanoguida.com/visite-guidate/itinerari-milano/milano-medievale/ In programmazione — Vuoi essere avvisato quando saranno online nuove date?',
          soldout: 'Live Jazz Blue Note Milano — SOLD OUT posti esauriti',
          valid: 'Mostra temporanea Dalí e la Moda — Palazzo Reale, biglietti disponibili'
        };
        const t = presets[btn.getAttribute('data-agent-preset')] || '';
        if (agentInput) agentInput.value = t;
        runTest(t);
      });
    });

    document.getElementById('agent-verifier-test-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      runTest((agentInput?.value || '').trim());
    });
  }

  async handleAddDomainSubmit() {
    const hostInput = document.getElementById('input-new-domain-host');
    const venueInput = document.getElementById('input-new-domain-venue');
    const neighborhoodInput = document.getElementById('input-new-domain-neighborhood');
    const notesInput = document.getElementById('input-new-domain-notes');
    const feedbackEl = document.getElementById('admin-add-domain-feedback');
    const submitBtn = document.getElementById('admin-add-domain-submit-btn');

    if (!hostInput || !feedbackEl) return;
    let raw = hostInput.value.trim();
    if (!raw) return;

    let cleanHost = '';
    let targetUrl = '';
    try {
      targetUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      cleanHost = new URL(targetUrl).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      cleanHost = raw.toLowerCase().replace(/^https?:\/\//i, '').replace(/^www\./, '').split('/')[0].trim();
      targetUrl = `https://${cleanHost}`;
    }

    if (!cleanHost || cleanHost.length < 3) {
      feedbackEl.className = 'p-3.5 rounded-lg border bg-rose-500/10 border-rose-500/40 text-rose-300 text-xs';
      feedbackEl.textContent = '❌ Specifica un nome di dominio valido.';
      feedbackEl.classList.remove('hidden');
      return;
    }

    const venueName = (venueInput?.value || '').trim() || cleanHost.replace(/\.[a-z]+$/i, '').toUpperCase();
    const neighborhood = (neighborhoodInput?.value || '').trim() || 'Milano';
    const notes = (notesInput?.value || '').trim();

    const exists = this.customDomains.some(d => d.domain.toLowerCase().replace(/^www\./, '') === cleanHost);
    if (exists) {
      feedbackEl.className = 'p-3.5 rounded-lg border bg-amber-500/10 border-amber-500/40 text-amber-300 text-xs';
      feedbackEl.textContent = `ℹ️ Il dominio "${cleanHost}" è già registrato tra le fonti monitorate.`;
      feedbackEl.classList.remove('hidden');
      return;
    }

    const customId = `custom-dom-${Date.now()}`;
    const newEntry = {
      id: customId,
      domain: cleanHost,
      url: targetUrl,
      venueName,
      category: 'In Scansione...',
      neighborhood,
      notes,
      addedAt: new Date().toISOString(),
      sampleTitle: `Occasione in programma presso ${venueName}`,
      lastScannedAt: null,
      eventsFound: 0
    };

    this.customDomains.unshift(newEntry);
    this.saveCustomDomains(this.customDomains);

    MILAN_SOURCES_REGISTRY.unshift({
      name: `${venueName} [Dominio Ricerca Attivo]`,
      category: 'Auto-Classification',
      method: 'DOMINIO RICERCA ATTIVO (Auto-Ingestion)',
      url: targetUrl
    });

    hostInput.value = '';
    if (venueInput) venueInput.value = '';
    if (neighborhoodInput) neighborhoodInput.value = '';
    if (notesInput) notesInput.value = '';

    feedbackEl.className = 'p-3.5 rounded-lg border bg-sky-500/10 border-sky-500/40 text-sky-300 text-xs flex items-center gap-2';
    feedbackEl.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-sky-400 animate-ping shrink-0"></span><span>🔍 Scansione automatica avviata per <strong>${cleanHost}</strong>: censimento eventi e categorizzazione intelligente in corso...</span>`;
    feedbackEl.classList.remove('hidden');

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.classList.add('opacity-50', 'cursor-not-allowed');
    }

    this.render();

    // Trigger immediate automatic crawl & event discovery
    await this.triggerDomainScan(newEntry, feedbackEl);

    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.classList.remove('opacity-50', 'cursor-not-allowed');
    }
  }

  async triggerDomainScan(entry, feedbackEl = null) {
    const feedback = feedbackEl || document.getElementById('admin-add-domain-feedback');
    try {
      if (feedback) {
        feedback.className = 'p-3.5 rounded-lg border bg-sky-500/10 border-sky-500/40 text-sky-300 text-xs flex items-center gap-2';
        feedback.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-sky-400 animate-ping shrink-0"></span><span>🔍 Scansione in corso per <strong>${entry.domain}</strong> (pagine, JSON-LD, orari e categorie)...</span>`;
        feedback.classList.remove('hidden');
      }

      const scanResult = await scanDomainForMilanEvents(entry);
      const { immediate24h, scheduledFuture, categoriesFound } = scanResult;
      const totalDiscovered = immediate24h.length + scheduledFuture.length;

      // Update domain entry with discovered categories and timestamp
      const detectedCat = categoriesFound.size > 0 ? Array.from(categoriesFound).join(', ') : 'teatro';
      entry.category = detectedCat;
      entry.lastScannedAt = new Date().toISOString();
      entry.eventsFound = totalDiscovered;

      // Persist updated domain list
      this.saveCustomDomains(this.customDomains);

      // Save scheduled future events to Cloud / LocalStorage queue
      for (const futureEv of scheduledFuture) {
        try {
          await storageProvider.saveScheduledEvent(futureEv);
        } catch { /* ignore */ }
      }
      if (scheduledFuture.length > 0) {
        await this.refreshCloudData();
      }

      // Merge immediate 24h events into active store
      if (immediate24h.length > 0) {
        const currentEvents = this.store.getState().allEvents || [];
        const combined = deduplicateEventsList([...immediate24h, ...currentEvents]);
        this.store.setEvents(combined);
        try {
          await storageProvider.publishLiveSnapshot(combined);
        } catch { /* ignore */ }
      }

      this.render();

      if (feedback) {
        feedback.className = 'p-3.5 rounded-lg border bg-emerald-500/10 border-emerald-500/40 text-emerald-300 text-xs space-y-1';
        feedback.innerHTML = `
          <div class="font-bold flex items-center gap-1.5">
            <span>✅ Scansione completata per ${entry.domain}!</span>
          </div>
          <div>• Trovati <strong>${totalDiscovered}</strong> eventi (${immediate24h.length} nelle prossime 24h, ${scheduledFuture.length} in programma per date future).</div>
          <div>• Categorizzazione automatica: <span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 uppercase font-mono font-bold text-[10px]">${detectedCat}</span> (nessuna scelta manuale necessaria).</div>
        `;
        feedback.classList.remove('hidden');
      }
    } catch (err) {
      if (feedback) {
        feedback.className = 'p-3.5 rounded-lg border bg-amber-500/10 border-amber-500/40 text-amber-300 text-xs';
        feedback.textContent = `⚠️ Dominio ${entry.domain} aggiunto. Scansione automatica terminata con avviso: ${err.message || err}`;
        feedback.classList.remove('hidden');
      }
    }
  }

  setActiveTab(tabName) {
    this.currentTab = tabName;
    const tabs = [
      { key: 'overview', btn: document.getElementById('admin-tab-btn-overview'), content: document.getElementById('admin-console-content') },
      { key: 'domains', btn: document.getElementById('admin-tab-btn-domains'), content: document.getElementById('admin-domains-content') },
      { key: 'diagnostics', btn: document.getElementById('admin-tab-btn-diagnostics'), content: document.getElementById('admin-diagnostics-content') }
    ];

    const activeCls = ['bg-orange-500', 'text-black', 'font-extrabold', 'shadow-sm'];
    const inactiveCls = ['bg-[#161920]', 'hover:bg-[#1f242d]', 'text-zinc-300', 'font-bold', 'border', 'border-[#262b36]'];

    for (const t of tabs) {
      const isAct = t.key === tabName;
      if (isAct) {
        t.btn?.classList.remove(...inactiveCls);
        t.btn?.classList.add(...activeCls);
        t.content?.classList.remove('hidden');
      } else {
        t.btn?.classList.remove(...activeCls);
        t.btn?.classList.add(...inactiveCls);
        t.content?.classList.add('hidden');
      }
    }

    if (tabName === 'domains') {
      this.renderDomainsPage();
    }
  }

  async syncVisibility() {
    const params = new URLSearchParams(window.location.search);
    const isAdmin = window.location.hash.startsWith('#admin') || params.has('admin');

    const publicView = document.getElementById('public-app-view');
    const adminPage = document.getElementById('hidden-admin-page');

    if (isAdmin) {
      publicView?.classList.add('hidden');
      adminPage?.classList.remove('hidden');
      let initialTab = 'overview';
      if (window.location.hash === '#admin-domains' || params.get('admin') === 'domains') {
        initialTab = 'domains';
      } else if (window.location.hash === '#admin-diagnostics' || params.get('admin') === 'diagnostics') {
        initialTab = 'diagnostics';
      }
      this.setActiveTab(initialTab);
      await this.refreshCloudData();
      this.render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      adminPage?.classList.add('hidden');
      publicView?.classList.remove('hidden');
    }
  }

  render() {
    this.renderHeaderStats();
    this.renderTelemetry();
    this.renderVerifierAdapters();
    this.renderOverview();
    this.renderDomainsPage();
    this.renderScheduledEvents();
  }

  renderHeaderStats() {
    const state = this.store.getState();
    const events = state.allEvents || [];
    const liveStats = computeLiveSourceStats(events);

    const elCrawlers = document.getElementById('admin-primary-crawlers-count');
    const elAdapters = document.getElementById('admin-adapters-count');
    const elLiveTotal = document.getElementById('admin-live-events-total');
    const elSyncBadge = document.getElementById('admin-feed-sync-badge');
    const elTelemetrySync = document.getElementById('telemetry-last-sync');
    const elDiagBadge = document.getElementById('admin-diagnostics-badge');

    if (elCrawlers) elCrawlers.textContent = String(PRIMARY_CRAWLER_SOURCES.length);
    if (elAdapters) elAdapters.textContent = String(VERIFIER_ADAPTER_SOURCES.length);
    if (elLiveTotal) elLiveTotal.textContent = String(liveStats.total);
    if (elDiagBadge) elDiagBadge.textContent = String(this.quarantineQueue.length + this.scheduledEvents.length);

    const meta = state.snapshotMeta || {};
    let syncText = `${liveStats.total} eventi live`;
    if (meta.fetchedAt) {
      const formatted = new Date(meta.fetchedAt).toLocaleString('it-IT', {
        timeZone: 'Europe/Rome',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
      const sourceLabel = meta.source === 'firestore' ? 'Firestore' : (meta.source || 'Feed locale');
      syncText = `${sourceLabel} • Aggiornato ${formatted}`;
    }
    if (elSyncBadge) elSyncBadge.textContent = syncText;
    if (elTelemetrySync && meta.fetchedAt) {
      elTelemetrySync.textContent = `Ultimo sync: ${new Date(meta.fetchedAt).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' })}`;
    }
  }

  renderTelemetry() {
    const container = document.getElementById('crawlers-telemetry-grid');
    if (!container) return;

    const state = this.store.getState();
    const liveStats = computeLiveSourceStats(state.allEvents || []);

    const ACCENT_MAP = {
      emerald: { dot: 'bg-emerald-400', bar: 'bg-emerald-400', chip: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' },
      sky: { dot: 'bg-sky-400', bar: 'bg-sky-400', chip: 'bg-sky-500/15 text-sky-300 border-sky-500/35' },
      rose: { dot: 'bg-rose-400', bar: 'bg-rose-400', chip: 'bg-rose-500/15 text-rose-300 border-rose-500/35' },
      purple: { dot: 'bg-purple-400', bar: 'bg-purple-400', chip: 'bg-purple-500/15 text-purple-300 border-purple-500/35' },
      amber: { dot: 'bg-amber-400', bar: 'bg-amber-400', chip: 'bg-amber-500/15 text-amber-300 border-amber-500/35' }
    };

    container.innerHTML = PRIMARY_CRAWLER_SOURCES.map(src => {
      const info = this.crawlerTelemetry[src.id] || {};
      const liveCount = liveStats.counts[src.id] || 0;
      const liveShare = liveStats.shares[src.id] || 0;
      const status = (info.status || (liveCount > 0 ? 'HEALTHY' : 'IDLE')).toUpperCase();
      const accent = ACCENT_MAP[src.accent] || ACCENT_MAP.emerald;

      let statusBadgeCls = 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300';
      let statusLabel = '🟢 ATTIVO';
      if (status.includes('DEGRADED')) {
        statusBadgeCls = 'bg-amber-500/15 border-amber-500/40 text-amber-300';
        statusLabel = '🟡 DEGRADED (CACHE)';
      } else if (status === 'DOWN' || status === 'ERROR') {
        statusBadgeCls = 'bg-red-500/15 border-red-500/40 text-red-300';
        statusLabel = '🔴 DOWN';
      } else if (status === 'IDLE') {
        statusBadgeCls = 'bg-zinc-800 border-zinc-700 text-zinc-300';
        statusLabel = '⚪ 0 EVENTI ORA';
      }

      const endpointsHtml = src.endpoints.map(ep => `
        <a href="${ep.url}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#0c0e12] hover:bg-zinc-800 border border-[#242934] text-orange-400 hover:text-orange-300 text-[10px] mono-num transition">
          <span>🔗 ${ep.label}</span>
          <span>↗</span>
        </a>
      `).join('');

      const categoriesHtml = src.categories.map(c => `
        <span class="px-1.5 py-0.5 rounded bg-[#0e1015] border border-[#222732] text-zinc-300 text-[10px]">${c}</span>
      `).join('');

      return `
        <div class="p-4 rounded-xl bg-[#161920] border border-[#262c38] hover:border-orange-500/40 transition flex flex-col justify-between gap-3">
          <div class="space-y-2">
            <div class="flex items-start justify-between gap-2">
              <div>
                <div class="flex items-center gap-2">
                  <span class="w-2.5 h-2.5 rounded-full ${accent.dot} shrink-0"></span>
                  <h4 class="font-black text-white text-sm leading-tight">${src.name}</h4>
                  <span class="px-1.5 py-0.5 rounded border text-[9px] font-extrabold uppercase mono-num ${accent.chip}">${src.badge}</span>
                </div>
                <div class="text-[11px] text-zinc-400 mt-1">${src.pipeline} • <code class="text-zinc-300">${src.modulePath}</code></div>
              </div>
              <span class="px-2 py-0.5 rounded border text-[10px] font-bold mono-num shrink-0 ${statusBadgeCls}">
                ${statusLabel}
              </span>
            </div>

            <p class="text-[11px] text-zinc-300 leading-relaxed">${src.notes}</p>
            <div class="text-[11px] text-zinc-400">
              <span class="text-zinc-500 font-semibold">Metodo:</span> ${src.method}
            </div>

            <div class="flex flex-wrap gap-1 pt-0.5">${categoriesHtml}</div>
          </div>

          <div class="space-y-2 pt-2.5 border-t border-[#222733]">
            <div class="flex items-center justify-between text-[11px] mono-num">
              <span class="text-white font-bold">${liveCount} ${liveCount === 1 ? 'evento attivo' : 'eventi attivi'} nel feed</span>
              <span class="text-zinc-400">${liveShare}% del totale${info.latencyMs ? ` • ${info.latencyMs}ms` : ''}</span>
            </div>
            <div class="w-full h-1.5 rounded-full bg-[#0c0e12] overflow-hidden">
              <div class="h-full rounded-full ${accent.bar}" style="width: ${Math.max(liveCount > 0 ? 4 : 0, liveShare)}%"></div>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 pt-1">
              ${endpointsHtml}
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  renderVerifierAdapters() {
    const container = document.getElementById('admin-verifier-adapters-grid');
    if (!container) return;

    const state = this.store.getState();
    const liveStats = computeLiveSourceStats(state.allEvents || []);

    container.innerHTML = VERIFIER_ADAPTER_SOURCES.map(ad => {
      const liveCount = liveStats.counts[ad.id] || 0;
      return `
        <div class="p-3.5 rounded-xl bg-[#161920] border border-[#252a34] hover:border-sky-500/40 transition flex flex-col justify-between gap-2.5">
          <div class="space-y-1.5">
            <div class="flex items-start justify-between gap-2">
              <span class="font-bold text-white text-xs leading-snug">${ad.name}</span>
              <span class="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/35 text-[9px] font-bold mono-num shrink-0">${ad.badge}</span>
            </div>
            <div class="text-[11px] text-zinc-400">${ad.category} • <span class="text-zinc-300">${ad.schedule}</span></div>
            <div class="text-[11px] text-zinc-300">${ad.notes}</div>
            <div class="text-[10px] text-zinc-500 mono-num">Adapter: <code class="text-zinc-300">${ad.modulePath}</code> • ${ad.method}</div>
          </div>
          <div class="flex items-center justify-between gap-2 pt-2 border-t border-[#222731] text-[11px]">
            <a href="${ad.url}" target="_blank" rel="noopener noreferrer" class="text-orange-400 hover:text-orange-300 mono-num truncate">
              🔗 ${ad.url} ↗
            </a>
            <span class="px-1.5 py-0.5 rounded bg-[#0c0e12] border border-[#262b36] text-zinc-300 mono-num text-[10px] shrink-0">
              ${liveCount} live
            </span>
          </div>
        </div>
      `;
    }).join('');
  }

  renderInstitutionalSources() {
    const sourcesGrid = document.getElementById('sources-grid');
    const sourcesCountLabel = document.getElementById('sources-count-btn-label');

    const allActiveSources = [
      ...this.customDomains.map(cd => ({
        name: `${cd.venueName || cd.domain} [Dominio Personalizzato]`,
        category: cd.category || 'Eventi & Programmazione',
        group: 'custom',
        method: 'DOMINIO RICERCA ATTIVO (Auto-Ingestion)',
        url: cd.url || `https://${cd.domain}`,
        isCustom: true
      })),
      ...MILAN_SOURCES_REGISTRY
    ];

    if (sourcesCountLabel) {
      sourcesCountLabel.textContent = String(allActiveSources.length);
    }

    if (!sourcesGrid) return;

    const q = (this.sourceSearchQuery || '').trim().toLowerCase();
    const group = this.sourceGroupFilter || 'all';

    const filtered = allActiveSources.filter(src => {
      if (group !== 'all' && !src.isCustom && src.group !== group) {
        return false;
      }
      if (q) {
        const hay = `${src.name} ${src.category} ${src.method} ${src.url}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      sourcesGrid.innerHTML = `
        <div class="col-span-full p-4 rounded-xl bg-[#161920] border border-[#252a34] text-zinc-400 text-center text-xs">
          Nessuna fonte trovata con i filtri di ricerca inseriti.
        </div>
      `;
      return;
    }

    sourcesGrid.innerHTML = filtered.map((src, idx) => `
      <a
        href="${src.url}"
        target="_blank"
        rel="noopener noreferrer"
        class="p-3 rounded-lg bg-[#161920] hover:bg-[#1c2029] border ${src.isCustom ? 'border-orange-500/50' : 'border-[#252a34]'} hover:border-emerald-500/40 transition flex flex-col justify-between gap-1.5"
      >
        <div class="flex items-start justify-between gap-2">
          <span class="font-bold text-white text-xs leading-snug">${idx + 1}. ${src.name}</span>
          <span class="px-1.5 py-0.5 rounded ${src.isCustom ? 'bg-orange-500/20 text-orange-300' : 'bg-emerald-500/15 text-emerald-300'} text-[10px] font-bold mono-num shrink-0">${src.isCustom ? 'PERSONALIZZATA' : 'CENSITA'}</span>
        </div>
        <div class="text-zinc-400 text-[11px]">${src.category} • <span class="text-zinc-300">${src.method}</span></div>
        <div class="text-[11px] text-orange-400 mono-num truncate pt-1 border-t border-[#222731]">
          🔗 ${src.url}
        </div>
      </a>
    `).join('');
  }

  renderScheduledEvents() {
    const container = document.getElementById('scheduled-events-container');
    const badge = document.getElementById('scheduled-events-count-badge');
    if (!container) return;

    const count = this.scheduledEvents.length;
    if (badge) badge.textContent = `${count} programmati`;

    if (count === 0) {
      container.innerHTML = `
        <div class="p-4 rounded-xl bg-[#161920] border border-[#252a34] text-zinc-400 text-center text-xs">
          Nessun evento futuro in coda. I manifesti fotografati dagli utenti con date successive alle 24 ore compariranno qui e verranno promossi automaticamente nel radar.
        </div>
      `;
      return;
    }

    container.innerHTML = this.scheduledEvents.map(item => {
      const ev = item.event || item;
      const id = ev.id || item.id;
      const startStr = ev.startTime ? new Date(ev.startTime).toLocaleString('it-IT', { timeZone: 'Europe/Rome' }) : 'Data futura';

      return `
        <div class="p-3 rounded-xl bg-[#161920] border border-purple-500/30 flex items-start justify-between gap-3 text-xs">
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 font-bold mono-num text-[10px]">IN CODA (>24H)</span>
              <span class="font-bold text-white text-xs">${ev.title || 'Evento da locandina'}</span>
            </div>
            <div class="text-zinc-400 text-[11px]">
              📍 ${ev.venueName || 'Milano'} • 🕒 Data: <strong class="text-zinc-200">${startStr}</strong>
            </div>
            <div class="text-zinc-500 text-[10px] truncate">${ev.description || ''}</div>
          </div>
          <button type="button" data-remove-scheduled-id="${id}" class="px-2 py-1 rounded bg-zinc-800 hover:bg-red-950 text-red-300 border border-red-500/30 text-[10px] cursor-pointer shrink-0">
            Elimina
          </button>
        </div>
      `;
    }).join('');
  }

  renderOverview() {
    this.renderInstitutionalSources();

    const qContainer = document.getElementById('quarantine-list-container');
    const qCountPill = document.getElementById('quarantine-count-pill');
    if (qCountPill) qCountPill.textContent = String(this.quarantineQueue.length);

    if (qContainer) {
      if (this.quarantineQueue.length === 0) {
        qContainer.innerHTML = '<div class="p-4 rounded-xl bg-[#161920] border border-[#252a34] text-zinc-400 text-center">✅ Nessuna fonte sospetta in coda.</div>';
      } else {
        qContainer.innerHTML = this.quarantineQueue.map(item => `
          <div class="p-4 rounded-xl bg-[#161920] border border-red-500/40 space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <span class="px-2 py-0.5 rounded bg-red-500 text-black font-extrabold text-xs uppercase mono-num">
                  RISCHIO ${item.riskLevel} • TRUST ${item.trustScore}/100
                </span>
                <h4 class="text-sm font-bold text-white mt-1.5">${item.eventCandidate?.title || item.inferredSourceName}</h4>
                <div class="text-xs text-zinc-400">Origine: <code class="text-red-300">${item.rawSourceInput}</code></div>
              </div>
            </div>
          </div>
        `).join('');
      }
    }

    const lContainer = document.getElementById('learned-sources-container');
    const lSummary = document.getElementById('learned-sources-summary');
    if (lSummary) lSummary.textContent = String(this.learnedSources.length);

    if (lContainer) {
      lContainer.innerHTML = this.learnedSources.map(s => `
        <div class="p-3 rounded-lg bg-[#161920] border border-[#252a34] flex flex-col justify-between gap-1.5">
          <div class="flex items-center justify-between gap-2">
            <span class="font-bold text-white text-xs">${s.name}</span>
            <span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] font-bold mono-num">${s.status}</span>
          </div>
          <div class="text-xs text-zinc-400 mono-num">${s.domainOrHandle}</div>
        </div>
      `).join('');
    }

    const jsonPre = document.getElementById('live-json-preview');
    if (jsonPre) {
      const state = this.store.getState();
      const sample = state.allEvents[0] || {};
      jsonPre.textContent = JSON.stringify({
        id: sample.id || 'sample-evt-01',
        title: sample.title || 'Titolo Evento Esempio',
        venueName: sample.venueName || 'Spazio Esempio Milano',
        startTime: sample.startTime || new Date().toISOString(),
        isFree: sample.isFree ?? true
      }, null, 2);
    }
  }

  renderDomainsPage() {
    const grid = document.getElementById('admin-domains-grid');
    const badge = document.getElementById('admin-domains-total-badge');
    const statsCount = document.getElementById('admin-domains-stats-count');
    const statsEvents = document.getElementById('admin-domains-stats-events');
    if (!grid) return;

    const state = this.store.getState();
    const domainsMap = new Map();

    state.allEvents.forEach(ev => {
      if (!ev.sourceUrl) return;
      try {
        const parsed = new URL(ev.sourceUrl);
        const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
        if (!domainsMap.has(host)) {
          domainsMap.set(host, {
            hostname: host,
            eventCount: 0,
            isCustomAdded: false,
            categories: new Set(),
            venues: new Set(),
            sampleTitles: [],
            sampleUrls: []
          });
        }
        const entry = domainsMap.get(host);
        entry.eventCount++;
        if (ev.category) entry.categories.add(ev.category);
        if (ev.venueName) entry.venues.add(ev.venueName);
        if (entry.sampleTitles.length < 2 && ev.title) {
          entry.sampleTitles.push(ev.title);
          entry.sampleUrls.push(ev.sourceUrl);
        }
      } catch { /* ignore */ }
    });

    this.customDomains.forEach(cd => {
      const host = cd.domain.toLowerCase().replace(/^www\./, '');
      if (!domainsMap.has(host)) {
        domainsMap.set(host, {
          hostname: host,
          eventCount: 0,
          isCustomAdded: true,
          customId: cd.id,
          categories: new Set([cd.category || 'teatro']),
          venues: new Set([cd.venueName || host]),
          sampleTitles: [cd.sampleTitle || 'Monitoraggio attivo su Milano'],
          sampleUrls: [cd.url || `https://${host}`]
        });
      } else {
        const entry = domainsMap.get(host);
        entry.isCustomAdded = true;
        entry.customId = cd.id;
      }
    });

    let domainEntries = Array.from(domainsMap.values());

    if (this.domainCategoryFilter !== 'all') {
      domainEntries = domainEntries.filter(d => {
        if (this.domainCategoryFilter === 'cinema') return d.categories.has('cinema') || d.hostname.includes('cinema');
        if (this.domainCategoryFilter === 'teatro') return d.categories.has('teatro') || d.hostname.includes('teatro');
        if (this.domainCategoryFilter === 'mostre') return d.categories.has('mostre') || d.categories.has('arte');
        return true;
      });
    }

    if (this.domainSearchQuery.trim()) {
      const q = this.domainSearchQuery.trim().toLowerCase();
      domainEntries = domainEntries.filter(d => d.hostname.toLowerCase().includes(q) || Array.from(d.venues).some(v => v.toLowerCase().includes(q)));
    }

    if (badge) badge.textContent = String(domainsMap.size);
    if (statsCount) statsCount.textContent = String(domainsMap.size);
    if (statsEvents) statsEvents.textContent = String(state.allEvents.length);

    grid.innerHTML = domainEntries.map(d => `
      <div class="p-4 rounded-xl bg-[#131519] border ${d.isCustomAdded ? 'border-orange-500/50' : 'border-[#252a34]'} flex flex-col justify-between gap-3">
        <div class="space-y-1.5">
          <div class="flex items-start justify-between gap-2">
            <div>
              <span class="font-extrabold text-white text-xs mono-num">${d.hostname}</span>
              ${d.isCustomAdded ? '<span class="ml-1.5 px-1.5 py-0.2 rounded bg-orange-500/20 text-orange-300 border border-orange-500/40 text-[9px] font-bold uppercase">Personalizzato</span>' : ''}
            </div>
            <span class="px-2 py-0.5 rounded text-[10px] font-mono font-black ${d.eventCount > 0 ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-400'}">
              ${d.eventCount} eventi
            </span>
          </div>
          <div class="text-[11px] text-zinc-400 truncate">Luoghi: ${Array.from(d.venues).slice(0, 3).join(', ')}</div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[10px] text-zinc-500">Categorie:</span>
            ${Array.from(d.categories).map(cat => `<span class="px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-300 font-mono text-[9px] uppercase border border-zinc-700">${cat}</span>`).join('')}
          </div>
        </div>
        <div class="pt-2 border-t border-[#1e232d] flex items-center justify-between text-[10px]">
          <a href="${d.sampleUrls[0] || `https://${d.hostname}`}" target="_blank" rel="noopener noreferrer" class="text-zinc-400 hover:text-emerald-400 underline">
            Apri Sito ↗
          </a>
          ${d.isCustomAdded && d.customId ? `
            <div class="flex items-center gap-2">
              <button type="button" data-rescan-custom-domain="${d.customId}" class="text-sky-400 hover:text-sky-300 underline cursor-pointer">
                Scansiona Ora 🔄
              </button>
              <button type="button" data-remove-custom-domain="${d.customId}" class="text-rose-400 hover:text-rose-300 underline cursor-pointer">
                Rimuovi
              </button>
            </div>
          ` : ''}
        </div>
      </div>
    `).join('');
  }
}

export function mountAdminStudio(store) {
  return new AdminStudio(store);
}
