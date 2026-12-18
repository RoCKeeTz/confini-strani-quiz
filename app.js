/* Confini Strani — gioco giornaliero di geografia.
 * JavaScript vanilla, nessuna dipendenza. Testi da i18n/*.json, config da config.js.
 * Dati del giocatore salvati esclusivamente in localStorage["geoquiz_v1"].
 */
(function () {
  'use strict';

  // ------------------------------------------------------------------ costanti
  const CFG = window.GEOQUIZ_CONFIG || {};
  const LANGS = ['it', 'en', 'es', 'de', 'fr', 'pt'];
  const STORAGE_KEY = 'geoquiz_v1';
  const TZ = 'Europe/Rome';
  const TIERS = ['comune', 'non-comune', 'rara', 'rarissima', 'leggendaria'];
  const TIER_PTS = { 'comune': 40, 'non-comune': 55, 'rara': 70, 'rarissima': 85, 'leggendaria': 100 };
  const GREEN_TIERS = ['rara', 'rarissima', 'leggendaria'];
  const CONTINENT_BONUS = 25;
  const QUIZ_PTS = 100;
  const RARITY_ROUNDS = 4;
  const TOTAL_ROUNDS = 5;
  const SAVER_DAYS = 7;
  const MAX_SUGGESTIONS = 8;
  const CONTINENTS = ['EU', 'AF', 'AS', 'NA', 'SA', 'OC'];
  let WORLD_VIEW = [0, 0, 1000, 507]; // sovrascritto con il viewBox reale di assets/world.svg
  const MIN_ZOOM_WIDTH = 42;
  const MARKER_HIT_RADIUS_PX = 23; // >= 44px diametro sullo schermo
  const MARKER_PIN_RADIUS_PX = 4.5;
  const MARKER_ZOOM_SHARE = 0.25; // puntini visibili sotto il 25% della larghezza del mondo
  const FOCUS_MIN_WIDTH = 160;
  const MAX_VIEW_FACTOR = 2;      // da lontano si può vedere fino a due volte la larghezza del mondo (schermi larghi)
  const PORTRAIT_WORLD_ZOOM = 1;   // il mondo resta intero anche in verticale: meglio oceano ai bordi che paesi tagliati    // inquadratura minima della rivelazione (sotto la soglia dei puntini)
  const SVG_NS = 'http://www.w3.org/2000/svg';

  // ------------------------------------------------------------------ stato
  const DEFAULT_STATE = {
    lang: null,
    lastCompleted: null,
    streak: 0,
    bestStreak: 0,
    played: 0,
    totalScore: 0,
    bestScore: 0,
    saverAvailable: true,
    saverLastUsed: null,
    today: null
  };

  let S = null;
  let I18N = {};
  let COUNTRIES = [];
  let BY_ISO = {};
  let SEARCH_INDEX = [];
  let DAYS = [];
  let MAP_TEMPLATE = null;
  let REGION_BOXES = null;
  let todayDate = '';
  let series = null;
  let seriesNumber = 0;
  let rerender = null;
  let countdownTimer = null;
  let toastTimer = null;

  const $app = document.getElementById('app');

  // ------------------------------------------------------------------ utilità
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return node;
  }

  function lang() { return S && LANGS.includes(S.lang) ? S.lang : detectLang(); }

  function detectLang() {
    const list = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || 'en'];
    for (const l of list) {
      const code = String(l || '').slice(0, 2).toLowerCase();
      if (LANGS.includes(code)) return code;
    }
    return 'en';
  }

  function t(key, vars) {
    const dict = I18N[lang()] || {};
    let s = dict[key];
    if (typeof s !== 'string' || s === '') s = (I18N.en || {})[key];
    if (typeof s !== 'string' || s === '') s = key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
    return s;
  }

  function tx(obj) {
    if (!obj) return '';
    return obj[lang()] || obj.en || '';
  }

  function countryName(iso) {
    const c = BY_ISO[iso];
    if (!c) return iso;
    return c.names[lang()] || c.names.en || iso;
  }

  function normalize(s) {
    return String(s || '')
      .replace(/ß/g, 'ss')
      .replace(/ø/g, 'o')
      .replace(/ł/g, 'l')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[’'`´ʼ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  // ------------------------------------------------------------------ date (Europe/Rome)
  function romeParts(ms) {
    const fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    });
    const p = {};
    for (const part of fmt.formatToParts(new Date(ms))) p[part.type] = part.value;
    return {
      y: +p.year, m: +p.month, d: +p.day,
      h: +p.hour % 24, mi: +p.minute, s: +p.second
    };
  }

  function romeDate(ms) {
    const p = romeParts(ms === undefined ? Date.now() : ms);
    return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
  }

  function dayNumber(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86400000);
  }

  function addDays(dateStr, n) {
    const ms = (dayNumber(dateStr) + n) * 86400000;
    return new Date(ms).toISOString().slice(0, 10);
  }

  function romeOffsetMs(utcMs) {
    const p = romeParts(utcMs);
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
    return asUtc - Math.floor(utcMs / 1000) * 1000;
  }

  function msToNextRomeMidnight() {
    const now = Date.now();
    const next = addDays(romeDate(now), 1);
    const [y, m, d] = next.split('-').map(Number);
    const wall = Date.UTC(y, m - 1, d, 0, 0, 0);
    let guess = wall - romeOffsetMs(wall);
    guess = wall - romeOffsetMs(guess);
    return Math.max(0, guess - now);
  }

  function formatCountdown(ms) {
    const total = Math.ceil(ms / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
  }

  function formatSeriesDate(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    try {
      return new Intl.DateTimeFormat(lang(), { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
    } catch (e) {
      return dateStr;
    }
  }

  // ------------------------------------------------------------------ localStorage
  function loadState() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (e) { raw = null; }
    const st = Object.assign({}, DEFAULT_STATE, raw && typeof raw === 'object' ? raw : {});
    if (!LANGS.includes(st.lang)) st.lang = null;
    if (st.today && (typeof st.today !== 'object' || !Array.isArray(st.today.answers))) st.today = null;
    // fascia rinominata il 14/12/2026: i risultati salvati con il vecchio nome restano validi
    if (st.today) {
      for (const a of st.today.answers) if (a && a.tier === 'enclave') a.tier = 'leggendaria';
    }
    return st;
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch (e) { /* storage pieno o disattivato */ }
  }

  function refreshSaver() {
    if (!S.saverAvailable && S.saverLastUsed && dayNumber(todayDate) - dayNumber(S.saverLastUsed) >= SAVER_DAYS) {
      S.saverAvailable = true;
    }
  }

  function currentStreak() {
    if (!S.lastCompleted || !S.streak) return 0;
    const gap = dayNumber(todayDate) - dayNumber(S.lastCompleted);
    if (gap <= 1) return S.streak;
    if (gap === 2 && S.saverAvailable) return S.streak;
    return 0;
  }

  // ------------------------------------------------------------------ caricamento
  async function fetchJSON(path) {
    const res = await fetch(path, { cache: 'no-cache' });
    if (!res.ok) throw new Error(path + ' ' + res.status);
    return res.json();
  }

  async function fetchText(path) {
    const res = await fetch(path, { cache: 'no-cache' });
    if (!res.ok) throw new Error(path + ' ' + res.status);
    return res.text();
  }

  async function ensureLang(code) {
    if (I18N[code]) return;
    try { I18N[code] = await fetchJSON(`i18n/${code}.json`); } catch (e) { I18N[code] = {}; }
  }

  function parseMapTemplate(svgText) {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const root = doc && doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
      throw new Error('Invalid world.svg');
    }
    for (const bad of root.querySelectorAll('script, foreignObject')) bad.remove();
    return document.importNode(root, true);
  }

  function showFatal(withText) {
    $app.replaceChildren(el('div', { class: 'card center', role: 'alert' },
      el('p', { class: 'big-total', 'aria-hidden': 'true', text: '⚠' }),
      withText ? el('p', { text: t('app.loadError') }) : null));
  }

  async function boot() {
    S = loadState();
    const code = lang();
    try {
      I18N.en = await fetchJSON('i18n/en.json');
    } catch (e) {
      console.error(e);
      showFatal(false);
      return;
    }
    await ensureLang(code);
    try {
      const [days, countries, svgText] = await Promise.all([
        fetchJSON('data/days.json'), fetchJSON('data/countries.json'), fetchText('assets/world.svg')
      ]);
      DAYS = Array.isArray(days) ? days : [];
      COUNTRIES = countries;
      MAP_TEMPLATE = parseMapTemplate(svgText);
      const vbAttr = (MAP_TEMPLATE.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
      if (vbAttr.length === 4 && vbAttr.every(Number.isFinite) && vbAttr[2] > 0 && vbAttr[3] > 0) WORLD_VIEW = vbAttr;
    } catch (e) {
      console.error(e);
      showFatal(true);
      return;
    }
    BY_ISO = {};
    for (const c of COUNTRIES) BY_ISO[c.iso2] = c;
    SEARCH_INDEX = COUNTRIES.map((c) => {
      const names = Object.entries(c.names).map(([l, n]) => ({ l, n, k: normalize(n) }));
      for (const a of (c.aliases || [])) names.push({ l: 'alias', n: a, k: normalize(a) });
      return { iso: c.iso2, names };
    });
    setupHeader();
    route();
  }

  // ------------------------------------------------------------------ header e lingua
  function setupHeader() {
    const sel = document.getElementById('langSelect');
    sel.replaceChildren(...LANGS.map((l) => el('option', { value: l, text: t('lang.' + l) })));
    sel.value = lang();
    sel.hidden = false;
    sel.onchange = async () => {
      const code = sel.value;
      await ensureLang(code);
      S.lang = code;
      saveState();
      applyChrome();
      if (rerender) setScreen(rerender);
    };
    const stats = document.getElementById('btnStats');
    stats.hidden = false;
    stats.onclick = () => renderStats();
    applyChrome();
  }

  function applyChrome() {
    document.documentElement.lang = lang();
    document.title = CFG.GAME_NAME || '';
    document.getElementById('brand').textContent = CFG.GAME_NAME || '';
    document.getElementById('langLabel').textContent = t('app.language');
    document.getElementById('btnStats').textContent = t('app.stats');
    const sel = document.getElementById('langSelect');
    for (const opt of sel.options) opt.textContent = t('lang.' + opt.value);
    sel.value = lang();
  }

  function toast(msg) {
    const box = document.getElementById('toast');
    box.textContent = msg;
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('show'), 2600);
  }

  function setScreen(render, focusSelector) {
    clearInterval(countdownTimer);
    countdownTimer = null;
    rerender = render;
    const nodes = render();
    $app.replaceChildren(...[].concat(nodes));
    document.body.classList.toggle('map-mode', !!$app.querySelector('.stage'));
    const target = focusSelector ? $app.querySelector(focusSelector) : null;
    // sopra la mappa i pannelli scorrono da soli: il fuoco non deve spostarli
    (target || $app.querySelector('h1, h2') || $app).focus({ preventScroll: document.body.classList.contains('map-mode') });
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ statistiche anonime
  // Ogni evento è una "pagina virtuale" (/e/<evento>/...) caricata in un riquadro invisibile e contata
  // da Cloudflare Web Analytics, attivato sul progetto Pages: nessun cookie, nessun identificativo.
  // Se il caricamento fallisce o un blocco pubblicità lo ferma, il gioco non se ne accorge.
  const EVENT_BASE = 'e/';
  const EVENT_FRAME_MS = 15000;
  let trafficSource = null;

  function slugPart(v) {
    return String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  }

  function deviceKind() {
    try {
      return (window.matchMedia && matchMedia('(pointer: coarse)').matches) || window.innerWidth < 768 ? 'mobile' : 'desktop';
    } catch (e) { return 'desktop'; }
  }

  // Provenienza: utm_source se c'è, altrimenti il sito da cui si arriva (solo il dominio)
  function trafficSourceOf() {
    if (trafficSource !== null) return trafficSource;
    let src = '';
    try {
      src = new URLSearchParams(location.search).get('utm_source') || '';
      if (!src && document.referrer) {
        const host = new URL(document.referrer).hostname;
        if (host && host !== location.hostname) src = host.replace(/^www\./, '');
      }
    } catch (e) { src = ''; }
    trafficSource = slugPart(src) || 'diretto';
    return trafficSource;
  }

  function scoreBand(score) {
    if (score >= 500) return '500-plus';
    if (score >= 400) return '400-499';
    if (score >= 200) return '200-399';
    return '0-199';
  }

  function track(name, extra) {
    if (location.protocol !== 'https:' && location.protocol !== 'http:') return; // anteprima da file
    if (window.top !== window.self) return; // mai eventi da dentro un riquadro
    try {
      const parts = [name, 's' + seriesNumber, lang(), deviceKind()].concat(extra || []).map(slugPart).filter(Boolean);
      const frame = document.createElement('iframe');
      frame.src = EVENT_BASE + parts.join('/') + '/';
      frame.setAttribute('aria-hidden', 'true');
      frame.setAttribute('tabindex', '-1');
      frame.setAttribute('title', '');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.style.cssText = 'position:absolute;width:1px;height:1px;border:0;left:-9999px;top:-9999px;visibility:hidden';
      document.body.appendChild(frame);
      setTimeout(() => frame.remove(), EVENT_FRAME_MS);
    } catch (e) { /* le statistiche non devono mai fermare il gioco */ }
  }

  // ------------------------------------------------------------------ instradamento
  function route() {
    todayDate = romeDate();
    seriesNumber = dayNumber(todayDate) - dayNumber(CFG.launchDate || todayDate) + 1;
    series = DAYS.find((d) => d && d.date === todayDate) || null;
    refreshSaver();
    if (S.today && S.today.date !== todayDate) S.today = null;
    saveState();
    if (!series) return setScreen(renderUnavailable);
    if (S.today && S.today.finished) return setScreen(renderFinal);
    return setScreen(renderHome);
  }

  function dayChanged() {
    if (romeDate() !== todayDate) { route(); return true; }
    return false;
  }

  function startCountdown(node) {
    const tick = () => {
      const ms = msToNextRomeMidnight();
      node.textContent = formatCountdown(ms);
      if (ms <= 0 || romeDate() !== todayDate) {
        clearInterval(countdownTimer);
        route();
      }
    };
    tick();
    countdownTimer = setInterval(tick, 1000);
  }

  function countdownBlock() {
    const out = el('p', { class: 'countdown', 'aria-live': 'off' });
    const block = el('div', { class: 'card center' },
      el('p', { class: 'muted', text: t('countdown.label') }), out);
    setTimeout(() => startCountdown(out), 0);
    return block;
  }

  // ------------------------------------------------------------------ schermata: home
  function renderHome() {
    const started = S.today && S.today.answers.length > 0;
    const finished = S.today && S.today.finished;
    const next = started ? S.today.answers.length + 1 : 1;
    const streak = currentStreak();

    let plate = null;
    if (MAP_TEMPLATE) {
      const svg = MAP_TEMPLATE.cloneNode(true);
      svg.removeAttribute('id');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      svg.setAttribute('viewBox', WORLD_VIEW.join(' '));
      const markers = svg.querySelector('#markers');
      if (markers) markers.remove();
      for (const node of svg.querySelectorAll('[id]')) node.removeAttribute('id');
      plate = el('figure', { class: 'atlas-plate' },
        el('div', { class: 'atlas-frame' }, svg),
        el('figcaption', { class: 'atlas-caption', text: t('home.plateCaption') }));
    }

    const romans = ['I', 'II', 'III', 'IV', 'V'];
    const indexItems = [];
    for (let i = 0; i < TOTAL_ROUNDS; i++) {
      const catLabel = i < RARITY_ROUNDS
        ? t('cat.' + series.rarityRounds[i].category)
        : t('round.quiz');
      indexItems.push(el('li', { class: 'index-row' },
        el('span', { class: 'index-cat' },
          el('span', { class: 'index-num', text: romans[i] + ' · ' }),
          catLabel),
        el('span', { class: 'index-dots', 'aria-hidden': 'true' }),
        el('span', { class: 'index-round', text: t('home.indexRound', { n: i + 1 }) })));
    }

    const ctaBlock = finished
      ? el('div', { class: 'home-done' },
          el('p', { class: 'done-stamp', text: t('home.doneStamp', { score: S.today.score }) }),
          el('p', { text: t('home.doneText') }),
          el('div', { class: 'btn-row' },
            el('button', {
              type: 'button', class: 'btn btn-primary',
              text: t('home.viewSummary'),
              onclick: () => setScreen(renderFinal)
            })),
          countdownBlock())
      : el('div', { class: 'home-cta' },
          el('button', {
            type: 'button', class: 'btn btn-primary', id: 'btnPlay',
            text: started ? t('home.resume', { n: next }) : t('home.play'),
            onclick: startOrResume
          }),
          el('p', { class: 'home-how', text: t('home.how') }));

    return [
      el('section', { class: 'passport-cover' },
        el('div', { class: 'passport-head' },
          el('div', null,
            el('h1', { class: 'passport-title', tabindex: '-1', text: CFG.GAME_NAME || '' }),
            el('p', { class: 'passport-sub', text: t('home.tagline') }),
            el('div', { class: 'home-meta' },
              el('span', { text: t('home.series', { n: seriesNumber }) }),
              el('span', { 'aria-hidden': 'true', text: '·' }),
              el('span', { text: formatSeriesDate(todayDate) }))),
          streak > 0 ? el('p', { class: 'streak-pill', text: t('home.streak', { n: streak }) }) : null),
        plate,
        ctaBlock,
        el('div', { class: 'airmail-bar', 'aria-hidden': 'true' }),
        el('div', { class: 'home-index' },
          el('h2', { class: 'home-index-title', text: t('home.indexTitle') }),
          el('ol', { class: 'index-list' }, indexItems)),
        el('footer', { class: 'passport-footer' },
          el('span', { text: t('app.credit') }),
          CFG.SHARE_URL ? el('a', {
            class: 'footer-link',
            href: CFG.SHARE_URL,
            text: CFG.SHARE_URL.replace(/^https?:\/\//, '')
          }) : null,
          el('p', { class: 'privacy-note', text: t('app.privacy') })))
    ];
  }

  function renderUnavailable() {
    const streak = currentStreak();
    return [
      el('section', { class: 'passport-cover' },
        el('h1', { tabindex: '-1', text: t('unavailable.title') }),
        el('p', { class: 'muted', text: t('unavailable.text') }),
        streak > 0 ? el('p', { class: 'streak-pill', text: t('home.streak', { n: streak }) }) : null,
        el('div', { class: 'airmail-bar', 'aria-hidden': 'true' }),
        countdownBlock())
    ];
  }

  function startOrResume() {
    if (dayChanged()) return;
    if (!S.today) {
      S.today = { date: todayDate, answers: [], score: 0, finished: false, saverUsed: false };
      saveState();
      // "ritorno" = su questo dispositivo è già stata completata almeno una serie (dato che resta locale)
      track('quiz_start', [S.played > 0 ? 'ritorno' : 'nuovo', trafficSourceOf()]);
    }
    goToRound(S.today.answers.length);
  }

  function goToRound(idx) {
    if (idx >= TOTAL_ROUNDS) return setScreen(renderFinal);
    if (idx < RARITY_ROUNDS) return setScreen(() => renderRarityRound(idx), '#countryInput');
    return setScreen(renderQuizRound);
  }

  // ------------------------------------------------------------------ intestazione dei round
  function pipClassFor(a) {
    if (a.kind === 'quiz') return a.correct ? 'pip-green' : 'pip-miss';
    if (!a.valid) return 'pip-miss';
    return GREEN_TIERS.includes(a.tier) ? 'pip-green' : 'pip-yellow';
  }

  function roundHeader(idx, isQuiz) {
    const ans = S.today ? S.today.answers : [];
    const pips = [];
    for (let i = 0; i < TOTAL_ROUNDS; i++) {
      if (i < ans.length) {
        const cls = pipClassFor(ans[i]);
        pips.push(el('span', { class: 'round-pip ' + cls, text: cls === 'pip-miss' ? '✕' : '✓' }));
      } else if (i === idx) {
        const plane = document.createElementNS(SVG_NS, 'svg');
        plane.setAttribute('viewBox', '0 0 24 24');
        plane.setAttribute('width', '13');
        plane.setAttribute('height', '13');
        plane.setAttribute('aria-hidden', 'true');
        const p = document.createElementNS(SVG_NS, 'path');
        p.setAttribute('d', 'M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z');
        p.setAttribute('fill', 'currentColor');
        plane.appendChild(p);
        pips.push(el('span', { class: 'round-pip active' }, plane));
      } else {
        pips.push(el('span', { class: 'round-pip', text: '○' }));
      }
    }
    return el('div', null,
      el('div', { class: 'round-head' },
        el('h2', { class: 'round-num', tabindex: '-1', text: t('round.header', { n: idx + 1 }) }),
        el('span', { class: 'score-badge' },
          el('span', { class: 'visually-hidden', text: t('round.scoreLabel') + ': ' }),
          t('round.score', { score: S.today.score })),
        el('div', { class: 'round-progress', 'aria-hidden': 'true' }, pips)),
      el('span', { class: 'cat-badge', text: isQuiz ? t('round.quiz') : t('cat.' + series.rarityRounds[idx].category) }));
  }

  function usedIsos() {
    return S.today.answers.filter((a) => a.kind === 'rarity').map((a) => a.iso);
  }

  // ------------------------------------------------------------------ round rarità
  function searchIconSvg() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'combo-icon');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('aria-hidden', 'true');
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', '8.5'); c.setAttribute('cy', '8.5'); c.setAttribute('r', '5.5');
    c.setAttribute('fill', 'none'); c.setAttribute('stroke', 'currentColor'); c.setAttribute('stroke-width', '1.8');
    const l = document.createElementNS(SVG_NS, 'path');
    l.setAttribute('d', 'M12.8 12.8L17 17');
    l.setAttribute('stroke', 'currentColor'); l.setAttribute('stroke-width', '1.8'); l.setAttribute('stroke-linecap', 'round');
    svg.append(c, l);
    return svg;
  }

  // Campo di ricerca con suggerimenti: usato da tutti i round (rarità e domanda finale)
  function searchCombo(used, onPick) {
    const listId = 'suggestions';
    const input = el('input', {
      id: 'countryInput', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
      role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': listId,
      placeholder: t('search.placeholder')
    });
    const list = el('ul', { id: listId, class: 'suggestions', role: 'listbox', hidden: true });
    const hint = el('p', { class: 'hint', id: 'searchHint', 'aria-live': 'polite' });
    input.setAttribute('aria-describedby', 'searchHint');

    let items = [];
    let active = -1;

    function pick(iso) {
      if (used.has(iso)) {
        toast(t('msg.alreadyUsed'));
        hint.textContent = t('msg.alreadyUsed');
        input.focus();
        return;
      }
      onPick(iso);
    }

    function setActive(i) {
      active = i;
      [...list.children].forEach((li, j) => li.setAttribute('aria-selected', j === i ? 'true' : 'false'));
      if (i >= 0 && list.children[i]) {
        input.setAttribute('aria-activedescendant', list.children[i].id);
        list.children[i].scrollIntoView({ block: 'nearest' });
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    }

    function closeList() {
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      setActive(-1);
    }

    function update() {
      const q = normalize(input.value);
      hint.textContent = '';
      if (!q) {
        items = [];
        list.replaceChildren();
        closeList();
        return;
      }
      items = searchCountries(q);
      list.replaceChildren(...(items.length ? items.map((it) => {
        const name = countryName(it.iso);
        const showAlt = normalize(it.matched) !== normalize(name);
        return el('li', {
          id: 'opt-' + it.iso, role: 'option', 'aria-selected': 'false',
          class: used.has(it.iso) ? 'used' : null,
          onclick: () => pick(it.iso),
          onpointerdown: (e) => e.preventDefault()
        }, el('span', { text: name }), showAlt ? el('span', { class: 'alt', text: t('search.alsoKnownAs', { name: it.matched }) }) : null);
      }) : [el('li', { class: 'empty', role: 'option', 'aria-disabled': 'true', text: t('search.noResults') })]));
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      setActive(-1);
    }

    // Invio: il suggerimento evidenziato, oppure il paese se il nome scritto lo indica senza dubbi
    function enterChoice() {
      if (active >= 0 && items[active]) return items[active].iso;
      const q = normalize(input.value);
      if (!q) return null;
      if (!items.length) update();
      const exact = items.filter((it) => normalize(it.matched) === q || normalize(countryName(it.iso)) === q);
      if (exact.length === 1) return exact[0].iso;
      if (items.length === 1) return items[0].iso;
      return null;
    }

    input.addEventListener('input', update);
    input.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== input) closeList(); }, 120); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); setActive((active + 1) % items.length); }
      else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); setActive(active <= 0 ? items.length - 1 : active - 1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        const choice = enterChoice();
        if (choice) pick(choice);
        else if (input.value.trim()) hint.textContent = t('search.hint');
      } else if (e.key === 'Escape') {
        closeList();
      }
    });

    return {
      pick,
      nodes: [
        el('label', { class: 'visually-hidden', for: 'countryInput', text: t('search.label') }),
        el('div', { class: 'combo' }, searchIconSvg(), input, list),
        hint
      ]
    };
  }

  function renderRarityRound(idx) {
    const round = series.rarityRounds[idx];
    const used = new Set(usedIsos());
    const combo = searchCombo(used, (iso) => submitRarity(idx, iso));
    return [
      el('section', { class: 'hud hud-top' },
        roundHeader(idx, false),
        el('p', { class: 'prompt', id: 'promptText', text: tx(round.prompt) }),
        el('p', { class: 'muted small hud-help', text: t('round.rarityHelp') }),
        ...combo.nodes),
      mapBlock(used, combo.pick)
    ];
  }

  function searchCountries(q) {
    const res = [];
    for (const entry of SEARCH_INDEX) {
      let best = null;
      for (const nm of entry.names) {
        let score = -1;
        if (nm.k.startsWith(q)) score = 0;
        else if (nm.k.split(' ').some((w) => w.startsWith(q))) score = 1;
        else if (q.length >= 3 && nm.k.includes(q)) score = 2;
        if (score < 0) continue;
        const pref = nm.l === lang() ? 0 : 1;
        if (!best || score < best.score || (score === best.score && pref < best.pref)) best = { score, pref, matched: nm.n };
      }
      if (best) res.push({ iso: entry.iso, score: best.score, pref: best.pref, matched: best.matched });
    }
    const coll = new Intl.Collator(lang());
    res.sort((a, b) => a.score - b.score || a.pref - b.pref || coll.compare(countryName(a.iso), countryName(b.iso)));
    return res.slice(0, MAX_SUGGESTIONS);
  }

  function submitRarity(idx, iso) {
    if (dayChanged()) return;
    if (!S.today || S.today.answers.length !== idx) return;
    const round = series.rarityRounds[idx];
    const hit = round.answers.find((a) => a.iso2 === iso);
    const valid = !!hit;
    const tier = valid ? hit.tier : null;
    const pts = valid ? (TIER_PTS[tier] || 0) : 0;
    let bonus = 0;
    if (valid && idx > 0) {
      const prev = S.today.answers[idx - 1];
      if (prev && prev.valid && BY_ISO[prev.iso] && BY_ISO[iso] && BY_ISO[prev.iso].continent !== BY_ISO[iso].continent) {
        bonus = CONTINENT_BONUS;
      }
    }
    S.today.answers.push({ kind: 'rarity', iso, valid, tier, pts, bonus });
    S.today.score += pts + bonus;
    saveState();
    track('round_complete', ['r' + (idx + 1)]);
    setScreen(() => renderRarityReveal(idx), '#btnNext');
  }

  function renderRarityReveal(idx) {
    const round = series.rarityRounds[idx];
    const ans = S.today.answers[idx];
    const pointRows = [];
    if (ans.valid) pointRows.push(el('li', { text: t('reveal.tierPoints', { tier: t('tier.' + ans.tier), pts: ans.pts }) }));
    else pointRows.push(el('li', { text: t('reveal.invalidPoints') }));
    if (idx > 0) {
      pointRows.push(el('li', { text: ans.bonus ? t('reveal.bonus', { pts: ans.bonus }) : t('reveal.noBonus') }));
    }
    pointRows.push(el('li', { class: 'total', text: t('reveal.roundTotal', { pts: ans.pts + ans.bonus }) }));

    const coll = new Intl.Collator(lang());
    const groups = TIERS.map((tier) => {
      const names = round.answers.filter((a) => a.tier === tier)
        .map((a) => ({ iso: a.iso2, name: countryName(a.iso2) }))
        .sort((a, b) => coll.compare(a.name, b.name));
      if (!names.length) return null;
      return el('div', { class: 'tier-group tier-' + tier },
        el('div', { class: 'tier-head' },
          el('span', { class: 'tier-chip tier-' + tier, text: t('tier.' + tier) }),
          el('span', { class: 'muted small', text: t('stats.km', { pts: TIER_PTS[tier] }) })),
        el('ul', { class: 'tier-names' }, names.map((n) => el('li', { class: n.iso === ans.iso ? 'mine' : null },
          n.name, n.iso === ans.iso ? el('span', { class: 'visually-hidden', text: ' (' + t('reveal.yours') + ')' }) : null))));
    });

    const marks = {};
    for (const a of round.answers) marks[a.iso2] = 'answer';
    marks[ans.iso] = ans.valid ? 'correct' : 'wrong';
    return [
      el('section', { class: 'hud hud-sheet' },
      roundHeader(idx, false),
      el('p', { class: 'prompt', text: tx(round.prompt) }),
      el('div', { class: 'postage-stamp' },
        el('div', { class: 'postage-inner' },
          el('p', {
            class: 'result-line ' + (ans.valid ? 'ok' : 'bad'),
            text: (ans.valid ? '✓ ' : '✕ ') + (ans.valid
              ? t('reveal.valid', { name: countryName(ans.iso) })
              : t('reveal.invalid', { name: countryName(ans.iso) }))
          }),
          ans.valid ? el('span', { class: 'tier-chip tier-' + ans.tier, text: t('tier.' + ans.tier) }) : null,
          el('ul', { class: 'points-list' }, pointRows),
          idx > 0 ? el('p', { class: 'muted small', text: t('reveal.bonusHelp') }) : null)),
      el('h3', { text: t('reveal.allAnswers') }),
      el('div', null, groups),
      el('div', { class: 'note' }, el('h3', { text: t('reveal.fieldNote') }), el('p', { text: tx(round.fieldNote) })),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'btnNext', text: t('btn.next'), onclick: () => { if (!dayChanged()) goToRound(idx + 1); } })),
      mapBlock(new Set(), null, { marks, focus: [ans.iso] })
    ];
  }

  // ------------------------------------------------------------------ round quiz
  // La domanda finale si gioca come gli altri round: tocco sulla mappa o nome scritto.
  // Nessun paese è "già usato" qui: la risposta può coincidere con uno dei round precedenti.
  function renderQuizRound() {
    const idx = RARITY_ROUNDS;
    const none = new Set();
    const combo = searchCombo(none, (iso) => submitQuiz(iso));
    return [
      el('section', { class: 'hud hud-top' },
        roundHeader(idx, true),
        el('p', { class: 'prompt', id: 'quizQuestion', text: tx(series.quiz.question) }),
        ...combo.nodes),
      mapBlock(none, combo.pick)
    ];
  }

  function submitQuiz(iso) {
    if (dayChanged()) return;
    if (!S.today || S.today.answers.length !== RARITY_ROUNDS) return;
    const correct = iso === series.quiz.correctIso2;
    const pts = correct ? QUIZ_PTS : 0;
    S.today.answers.push({ kind: 'quiz', iso, correct, pts, bonus: 0 });
    S.today.score += pts;
    completeSeries();
    saveState();
    track('round_complete', ['r' + TOTAL_ROUNDS]);
    track('quiz_complete', [scoreBand(S.today.score)]);
    setScreen(renderQuizReveal, '#btnNext');
  }

  function completeSeries() {
    const st = S.today;
    if (st.finished) return;
    const last = S.lastCompleted;
    const gap = last ? dayNumber(todayDate) - dayNumber(last) : null;
    if (gap === 0) {
      // già completata oggi
    } else if (gap === 1) {
      S.streak += 1;
    } else if (gap === 2 && S.saverAvailable && S.streak > 0) {
      S.streak += 1;
      S.saverAvailable = false;
      S.saverLastUsed = todayDate;
      st.saverUsed = true;
    } else {
      S.streak = 1;
    }
    S.bestStreak = Math.max(S.bestStreak, S.streak);
    S.played += 1;
    S.totalScore += st.score;
    S.bestScore = Math.max(S.bestScore, st.score);
    S.lastCompleted = todayDate;
    st.finished = true;
  }

  function renderQuizReveal() {
    const ans = S.today.answers[RARITY_ROUNDS];
    const correctIso = series.quiz.correctIso2;
    const marks = { [correctIso]: 'correct' };
    if (!ans.correct) marks[ans.iso] = 'wrong';
    return [
      el('section', { class: 'hud hud-sheet' },
        roundHeader(RARITY_ROUNDS, true),
        el('p', { class: 'prompt', text: tx(series.quiz.question) }),
        el('div', { class: 'postage-stamp' },
          el('div', { class: 'postage-inner' },
            el('p', {
              class: 'result-line ' + (ans.correct ? 'ok' : 'bad'),
              text: (ans.correct ? '✓ ' : '✕ ') + (ans.correct ? t('quiz.correct') : t('quiz.wrong'))
            }),
            ans.correct ? null : el('p', { text: '✕ ' + countryName(ans.iso) }),
            el('p', { text: '✓ ' + t('quiz.correctAnswer', { name: countryName(correctIso) }) }))),
        el('div', { class: 'note' }, el('h3', { text: t('quiz.fact') }), el('p', { text: tx(series.quiz.fact) })),
        el('button', { type: 'button', class: 'btn btn-primary', id: 'btnNext', text: t('btn.next'), onclick: () => setScreen(renderFinal) })),
      mapBlock(new Set(), null, { marks, focus: Object.keys(marks) })
    ];
  }

  // ------------------------------------------------------------------ schermata finale
  function squareFor(a) {
    if (a.kind === 'quiz') return a.correct ? '🟩' : '⬛';
    if (!a.valid) return '⬛';
    return GREEN_TIERS.includes(a.tier) ? '🟩' : '🟨';
  }

  function shareText() {
    const st = S.today;
    const streak = S.streak;
    const lines = [
      t('share.line1', { name: CFG.GAME_NAME || '', n: seriesNumber }),
      st.answers.map(squareFor).join(''),
      streak === 1 ? t('share.line3one', { score: st.score }) : t('share.line3', { score: st.score, streak }),
      t('share.line4')
    ];
    if (CFG.SHARE_URL) lines.push(CFG.SHARE_URL);
    return lines.join('\n');
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) { /* ripiego */ }
    try {
      const ta = el('textarea', { readonly: true, 'aria-hidden': 'true' });
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) {
      return false;
    }
  }

  function renderFinal() {
    const st = S.today;
    const details = st.answers.map((a, i) => {
      let label, chip = null;
      if (a.kind === 'quiz') {
        label = t('final.roundLine', { n: i + 1, cat: t('round.quiz') });
        chip = el('span', {
          class: 'small ' + (a.correct ? 'ok' : 'bad'),
          text: (a.correct ? '✓ ' : '✕ ') + (a.correct ? t('final.quizCorrect') : t('final.quizWrong'))
        });
      } else {
        label = t('final.roundLine', { n: i + 1, cat: t('cat.' + series.rarityRounds[i].category) });
        chip = a.valid ? el('span', { class: 'tier-chip tier-' + a.tier, text: t('tier.' + a.tier) })
          : el('span', { class: 'small', text: '✕ ' + t('final.invalid') });
      }
      const pts = el('span', { class: 'detail-pts' },
        t('stats.km', { pts: a.pts }),
        a.bonus ? el('span', { class: 'muted small', text: ' ' + t('final.bonusShort', { pts: a.bonus }) }) : null);
      return el('li', null, el('span', null, el('span', { text: label }), el('br'), chip), pts);
    });

    const preview = el('pre', { class: 'share-preview', id: 'sharePreview', text: shareText() });
    const buttons = [
      el('button', {
        type: 'button', class: 'btn btn-primary', id: 'btnCopy', text: t('final.copy'),
        onclick: async () => {
          track('share_click', ['copia']);
          const ok = await copyText(shareText());
          toast(ok ? t('final.copied') : t('final.copyFail'));
          if (!ok) {
            const range = document.createRange();
            range.selectNodeContents(preview);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
          }
        }
      })
    ];
    if (navigator.share) {
      buttons.push(el('button', {
        type: 'button', class: 'btn', id: 'btnShare', text: t('final.share'),
        onclick: () => {
          track('share_click', ['condividi']);
          navigator.share({ text: shareText() }).catch(() => {});
        }
      }));
    }

    const streakText = S.streak === 1 ? t('final.streakOne') : t('final.streak', { n: S.streak });
    return [
      el('h1', { tabindex: '-1', text: t('final.title', { n: seriesNumber }) }),
      el('p', { class: 'home-meta', text: formatSeriesDate(todayDate) }),
      el('div', { class: 'airmail-bar', 'aria-hidden': 'true' }),
      el('div', { class: 'card center' },
        el('p', { class: 'muted small', text: t('final.total') }),
        el('p', { class: 'big-total', text: t('round.score', { score: st.score }) }),
        el('p', { class: 'squares', 'aria-hidden': 'true', text: st.answers.map(squareFor).join('') }),
        el('p', { class: 'streak-pill', text: streakText + ' · ' + todayDate }),
        el('p', { class: 'small ' + (st.saverUsed ? '' : 'muted'), text: st.saverUsed ? t('final.saverUsed') : t('final.saverInfo') })),
      el('div', { class: 'card' }, el('h2', { text: t('final.details') }), el('ul', { class: 'detail-list' }, details)),
      el('div', { class: 'card' }, el('div', { class: 'btn-row' }, buttons), preview),
      el('div', { class: 'card margin-note center' }, countdownBlock()),
      el('div', { class: 'btn-row' },
        el('button', {
          type: 'button', class: 'btn',
          text: t('final.home'),
          onclick: () => setScreen(renderHome)
        })),
      el('p', { class: 'muted small center', text: t('final.localNote') })
    ];
  }

  // ------------------------------------------------------------------ statistiche
  function renderStats() {
    const back = rerender && !rerender.isStats ? rerender : null;
    const avg = S.played ? Math.round(S.totalScore / S.played) : 0;
    const stat = (val, lbl) => el('div', { class: 'stat' }, el('div', { class: 'val', text: String(val) }), el('div', { class: 'lbl', text: lbl }));
    const draw = () => [
      el('h1', { tabindex: '-1', text: t('stats.title') }),
      el('div', { class: 'stats-grid' },
        stat(S.played, t('stats.played')),
        stat(currentStreak(), t('stats.streak')),
        stat(S.bestStreak, t('stats.bestStreak')),
        stat(t('stats.km', { pts: S.bestScore }), t('stats.bestScore')),
        stat(t('stats.km', { pts: avg }), t('stats.average'))),
      el('div', { class: 'card' },
        el('h2', { text: t('stats.legend') }),
        el('ul', { class: 'legend' }, TIERS.map((tier) => el('li', null,
          el('span', { class: 'tier-chip tier-' + tier, text: t('tier.' + tier) }),
          el('span', { class: 'small detail-pts', text: t('stats.km', { pts: TIER_PTS[tier] }) }))))),
      el('button', {
        type: 'button', class: 'btn btn-primary', text: t('stats.back'),
        onclick: () => { if (back) setScreen(back); else route(); }
      })
    ];
    draw.isStats = true;
    setScreen(draw);
  }

  // ------------------------------------------------------------------ mappa Equal Earth
  function median(nums) {
    if (!nums.length) return 0;
    const s = nums.slice().sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // Calcola i riquadri dei continenti via getBBox() escludendo code transcontinentali/antimeridiano.
  function computeRegionBoxes(svg) {
    const boxes = { world: WORLD_VIEW.slice() };
    // riquadri scritti nel file della mappa (#regions): hanno la precedenza sul calcolo automatico,
    // che verrebbe allargato dai territori d'oltremare (es. Groenlandia nella Danimarca)
    const fixed = svg.querySelectorAll('#regions [data-region]');
    if (fixed.length) {
      for (const r of fixed) {
        const v = ['x', 'y', 'width', 'height'].map((k) => parseFloat(r.getAttribute(k)));
        if (v.every(Number.isFinite)) boxes[r.getAttribute('data-region')] = v;
      }
      if (CONTINENTS.every((c) => boxes[c])) return boxes;
    }
    for (const cont of CONTINENTS) {
      const paths = [...svg.querySelectorAll(`#countries .country[data-cont="${cont}"]`)];
      const raw = [];
      for (const p of paths) {
        try {
          const b = p.getBBox();
          if (b && (b.width > 0 || b.height > 0)) {
            raw.push({ x1: b.x, y1: b.y, x2: b.x + b.width, y2: b.y + b.height, w: b.width, cx: b.x + b.width / 2 });
          }
        } catch (e) { /* ok */ }
      }
      if (!raw.length) {
        boxes[cont] = WORLD_VIEW.slice();
        continue;
      }
      let pool = raw.filter((b) => b.w <= 270);
      if (!pool.length) pool = raw;
      const medCx = median(pool.map((b) => b.cx));
      let core = pool.filter((b) => Math.abs(b.cx - medCx) <= 280);
      if (!core.length) core = pool;

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const b of core) {
        if (b.x1 < minX) minX = b.x1;
        if (b.y1 < minY) minY = b.y1;
        if (b.x2 > maxX) maxX = b.x2;
        if (b.y2 > maxY) maxY = b.y2;
      }
      const padX = Math.max(8, (maxX - minX) * 0.07);
      const padY = Math.max(8, (maxY - minY) * 0.07);
      const x = Math.max(0, minX - padX);
      const y = Math.max(0, minY - padY);
      const x2 = Math.min(WORLD_VIEW[2], maxX + padX);
      const y2 = Math.min(WORLD_VIEW[3], maxY + padY);
      boxes[cont] = [x, y, Math.max(20, x2 - x), Math.max(20, y2 - y)];
    }
    return boxes;
  }

  // Mappa a tutto schermo (fondale della schermata di gioco).
  // onConfirm assente = sola lettura (rivelazione): niente selezione, solo zoom e pan.
  // opts.marks: { iso: 'answer' | 'correct' | 'wrong' } evidenzia paesi; opts.focus: paesi da inquadrare.
  function mapBlock(used, onConfirm, opts) {
    if (!MAP_TEMPLATE) return null;
    const options = opts || {};
    const readOnly = typeof onConfirm !== 'function';
    const marks = options.marks || {};
    const svg = MAP_TEMPLATE.cloneNode(true);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', t('map.aria'));
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

    const countriesGroup = svg.querySelector('#countries');
    const markersGroup = svg.querySelector('#markers');
    const countryMap = new Map();
    const markerItems = [];

    for (const p of svg.querySelectorAll('#countries .country[data-iso]')) {
      const iso = p.getAttribute('data-iso');
      countryMap.set(iso, p);
      if (used.has(iso)) p.classList.add('used');
      if (marks[iso]) p.classList.add('mark-' + marks[iso]);
      const title = document.createElementNS(SVG_NS, 'title');
      title.textContent = countryName(iso);
      p.prepend(title);
    }

    const pinsGroup = document.createElementNS(SVG_NS, 'g');
    pinsGroup.setAttribute('id', 'marker-pins');
    pinsGroup.setAttribute('aria-hidden', 'true');

    if (markersGroup) {
      for (const m of markersGroup.querySelectorAll('.marker[data-iso]')) {
        const iso = m.getAttribute('data-iso');
        const cx = parseFloat(m.getAttribute('cx'));
        const cy = parseFloat(m.getAttribute('cy'));
        if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
        const title = document.createElementNS(SVG_NS, 'title');
        title.textContent = countryName(iso);
        m.replaceChildren(title);

        const pin = document.createElementNS(SVG_NS, 'circle');
        pin.setAttribute('class', 'marker-pin' + (used.has(iso) ? ' used' : '') + (marks[iso] ? ' mark-' + marks[iso] : ''));
        pin.setAttribute('data-iso', iso);
        pin.setAttribute('cx', String(cx));
        pin.setAttribute('cy', String(cy));
        pin.setAttribute('r', '3');
        pinsGroup.appendChild(pin);
        markerItems.push({ iso, cx, cy, hit: m, pin });
      }
      markersGroup.after(pinsGroup);
    }

    const frame = el('div', { class: 'map-frame' }, svg);
    let vb = WORLD_VIEW.slice();
    let lastZoomW = -1;
    let selected = null;
    let activeRegion = 'world';
    let userMoved = false; // dopo uno zoom o un trascinamento la vista non si reimposta da sola

    const pickBox = el('div', { class: 'map-pick', hidden: true, 'aria-live': 'polite' });
    const pickText = el('strong');
    const confirmBtn = el('button', { type: 'button', class: 'btn btn-primary', text: t('map.confirm') });
    const cancelBtn = el('button', { type: 'button', class: 'btn', text: t('map.cancel') });
    const choiceWrap = el('div', { class: 'map-choices', hidden: true });
    pickBox.append(pickText, choiceWrap, confirmBtn, cancelBtn);

    function setSelected(iso) {
      if (selected) {
        const prevPath = countryMap.get(selected);
        if (prevPath) prevPath.classList.remove('selected');
        for (const item of markerItems) {
          if (item.iso === selected) item.pin.classList.remove('selected');
        }
      }
      selected = iso;
      if (iso) {
        const path = countryMap.get(iso);
        if (path) {
          path.classList.add('selected');
          if (countriesGroup) countriesGroup.appendChild(path);
        }
        for (const item of markerItems) {
          if (item.iso === iso) {
            item.pin.classList.add('selected');
            pinsGroup.appendChild(item.pin);
          }
        }
        pickText.textContent = t('map.selected', { name: countryName(iso) });
        choiceWrap.hidden = true;
        confirmBtn.hidden = false;
        pickBox.hidden = false;
      } else {
        pickBox.hidden = true;
      }
    }

    // Tocco ambiguo (paese + microstati vicini): il giocatore sceglie tra i candidati
    function showChoices(list) {
      setSelected(null);
      pickText.textContent = t('map.which');
      choiceWrap.replaceChildren(...list.map((iso) => el('button', {
        type: 'button', class: 'btn', text: countryName(iso), onclick: () => setSelected(iso)
      })));
      choiceWrap.hidden = false;
      confirmBtn.hidden = true;
      pickBox.hidden = false;
    }

    confirmBtn.addEventListener('click', () => { if (selected && !readOnly) onConfirm(selected); });
    cancelBtn.addEventListener('click', () => setSelected(null));

    function frameSize() {
      return {
        w: svg.clientWidth || frame.clientWidth || 336,
        h: svg.clientHeight || frame.clientHeight || 300
      };
    }

    function unitsPerPx() {
      const { w, h } = frameSize();
      return Math.max(vb[2] / w, vb[3] / h);
    }

    // Spazio coperto da barra in alto, pannelli e barra in basso: la mappa si inquadra nel resto
    function insets() {
      const fr = frame.getBoundingClientRect();
      const out = { top: 0, right: 0, bottom: 0, left: 0 };
      if (!fr.width || !fr.height) return out;
      const bar = document.querySelector('.topbar');
      if (bar) out.top = Math.max(0, bar.getBoundingClientRect().bottom - fr.top);
      for (const node of document.querySelectorAll('.hud, .map-dock')) {
        const r = node.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.width < fr.width * 0.6 && !node.classList.contains('map-dock')) {
          out.left = Math.max(out.left, r.right - fr.left); // pannello laterale (schermi larghi)
        } else if (node.classList.contains('hud-top')) {
          out.top = Math.max(out.top, r.bottom - fr.top);
        } else {
          out.bottom = Math.max(out.bottom, fr.bottom - r.top); // foglio della rivelazione o barra in basso
        }
      }
      // mai meno di un terzo dello schermo per la mappa
      const freeH = fr.height - out.top - out.bottom;
      if (freeH < fr.height / 3) { out.top = 0; out.bottom = 0; }
      if (fr.width - out.left - out.right < fr.width / 3) out.left = 0;
      return out;
    }

    function clampViewBox(next) {
      const { w, h } = frameSize();
      const ratio = w / h;
      const vw = Math.min(WORLD_VIEW[2] * MAX_VIEW_FACTOR, Math.max(MIN_ZOOM_WIDTH, next[2]));
      const vh = vw / ratio;
      const cx = next[0] + vw / 2;
      const cy = next[1] + vh / 2;
      // il centro può uscire un po' dal mondo, così una regione resta visibile accanto ai pannelli
      const mx = vw * 0.35;
      const my = vh * 0.35;
      const clampedCx = Math.min(WORLD_VIEW[2] + mx, Math.max(-mx, cx));
      const clampedCy = Math.min(WORLD_VIEW[3] + my, Math.max(-my, cy));
      return [clampedCx - vw / 2, clampedCy - vh / 2, vw, vh];
    }

    // Inquadra il riquadro nello spazio libero; sui telefoni in verticale il mondo è un po' ingrandito
    let freeShare = 1; // quota della larghezza dello schermo non coperta da pannelli laterali
    function fitBox(box, isWorld) {
      const { w, h } = frameSize();
      const ins = insets();
      const fw = Math.max(1, w - ins.left - ins.right);
      freeShare = fw / w;
      const fh = Math.max(1, h - ins.top - ins.bottom);
      let [bx, by, bw, bh] = box;
      const cx = bx + bw / 2;
      const cy = by + bh / 2;
      if (isWorld && fw / fh < 1) bw = bw / PORTRAIT_WORLD_ZOOM;
      const u = Math.max(bw / fw, bh / fh);
      const vw = w * u;
      const vh = h * u;
      const vx = cx - (ins.left + fw / 2) * u;
      const vy = cy - (ins.top + fh / 2) * u;
      return [vx, vy, vw, vh];
    }

    function updateMarkerSizes(force) {
      if (!force && Math.abs(vb[2] - lastZoomW) < 0.01) return;
      lastZoomW = vb[2];
      const u = unitsPerPx();
      const hitR = (MARKER_HIT_RADIUS_PX * u).toFixed(2);
      const pinR = (MARKER_PIN_RADIUS_PX * u).toFixed(2);
      for (const item of markerItems) {
        item.hit.setAttribute('r', hitR);
        item.pin.setAttribute('r', pinR);
      }
    }

    // I puntini dei microstati compaiono solo da vicino: a vista mondo la mappa resta pulita
    let markersOn = false;
    function applyView(forceMarkers) {
      svg.setAttribute('viewBox', vb.map((v) => v.toFixed(2)).join(' '));
      // larghezza visibile = parte della vista non coperta dai pannelli laterali
      markersOn = vb[2] * freeShare < WORLD_VIEW[2] * MARKER_ZOOM_SHARE;
      svg.classList.toggle('markers-on', markersOn);
      updateMarkerSizes(forceMarkers);
    }

    function zoomBy(factor, anchorClientX, anchorClientY) {
      const { w, h } = frameSize();
      const rect = svg.getBoundingClientRect();
      let fx = 0.5, fy = 0.5;
      if (anchorClientX !== undefined && rect.width && rect.height) {
        fx = Math.min(1, Math.max(0, (anchorClientX - rect.left) / rect.width));
        fy = Math.min(1, Math.max(0, (anchorClientY - rect.top) / rect.height));
      }
      const nextW = Math.min(WORLD_VIEW[2] * MAX_VIEW_FACTOR, Math.max(MIN_ZOOM_WIDTH, vb[2] * factor));
      const nextH = nextW * (h / w);
      const ax = vb[0] + fx * vb[2];
      const ay = vb[1] + fy * vb[3];
      vb = clampViewBox([ax - fx * nextW, ay - fy * nextH, nextW, nextH]);
      userMoved = true;
      applyView(true);
    }

    function clientToSvg(clientX, clientY) {
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const scale = Math.min(rect.width / vb[2], rect.height / vb[3]);
      const drawW = vb[2] * scale;
      const drawH = vb[3] * scale;
      const offX = rect.left + (rect.width - drawW) / 2;
      const offY = rect.top + (rect.height - drawH) / 2;
      return {
        x: vb[0] + (clientX - offX) / scale,
        y: vb[1] + (clientY - offY) / scale
      };
    }

    function handleTap(clientX, clientY) {
      if (readOnly) return;
      const pt = clientToSvg(clientX, clientY);
      const cands = [];
      // paese sotto il dito (anche se coperto da un bersaglio trasparente dei marcatori)
      const stack = document.elementsFromPoint ? document.elementsFromPoint(clientX, clientY) : [document.elementFromPoint(clientX, clientY)];
      for (const e of stack) {
        const path = e && e.closest ? e.closest('#countries .country[data-iso]') : null;
        if (path) { cands.push(path.getAttribute('data-iso')); break; }
      }
      // marcatori entro il raggio da 44 px, dal più vicino
      if (pt && markersOn && markerItems.length) {
        const maxDist = MARKER_HIT_RADIUS_PX * unitsPerPx();
        markerItems
          .map((item) => ({ iso: item.iso, d: Math.hypot(pt.x - item.cx, pt.y - item.cy) }))
          .filter((o) => o.d <= maxDist)
          .sort((a, b) => a.d - b.d)
          .forEach((o) => { if (!cands.includes(o.iso)) cands.push(o.iso); });
      }
      if (!cands.length) { setSelected(null); return; }
      const free = cands.filter((iso) => !used.has(iso));
      if (!free.length) { toast(t('msg.alreadyUsed')); return; }
      if (free.length === 1) { setSelected(free[0]); return; }
      showChoices(free);
    }

    // Pan a un dito, pinch-to-zoom a due dita, tap preciso e rotellina mouse
    const pointers = new Map();
    let gesture = null;

    function resetGesture() {
      if (pointers.size === 1) {
        const [id, p] = [...pointers.entries()][0];
        gesture = { mode: 'pan', id, x: p.x, y: p.y, vb: vb.slice(), moved: false };
      } else if (pointers.size >= 2) {
        const pts = [...pointers.values()].slice(0, 2);
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const rect = svg.getBoundingClientRect();
        const fx = rect.width ? (midX - rect.left) / rect.width : 0.5;
        const fy = rect.height ? (midY - rect.top) / rect.height : 0.5;
        gesture = {
          mode: 'pinch', dist, midX, midY, vb: vb.slice(),
          ax: vb[0] + fx * vb[2], ay: vb[1] + fy * vb[3]
        };
      } else {
        gesture = null;
      }
    }

    svg.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
      if (pointers.size === 1) {
        gesture = { mode: 'pan', id: e.pointerId, x: e.clientX, y: e.clientY, vb: vb.slice(), moved: false };
      } else {
        resetGesture();
      }
    });

    svg.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!gesture) return;
      if (gesture.mode === 'pan' && pointers.size === 1 && gesture.id === e.pointerId) {
        const dx = e.clientX - gesture.x;
        const dy = e.clientY - gesture.y;
        if (!gesture.moved && Math.hypot(dx, dy) < 8) return;
        gesture.moved = true;
        userMoved = true;
        const u = unitsPerPx();
        vb = clampViewBox([gesture.vb[0] - dx * u, gesture.vb[1] - dy * u, gesture.vb[2], gesture.vb[3]]);
        applyView(false);
      } else if (gesture.mode === 'pinch' && pointers.size >= 2) {
        const pts = [...pointers.values()].slice(0, 2);
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const scale = gesture.dist / dist;
        const rect = svg.getBoundingClientRect();
        const fx = rect.width ? (midX - rect.left) / rect.width : 0.5;
        const fy = rect.height ? (midY - rect.top) / rect.height : 0.5;
        const nextW = Math.min(WORLD_VIEW[2] * MAX_VIEW_FACTOR, Math.max(MIN_ZOOM_WIDTH, gesture.vb[2] * scale));
        const nextH = nextW * (gesture.vb[3] / gesture.vb[2]);
        vb = clampViewBox([gesture.ax - fx * nextW, gesture.ay - fy * nextH, nextW, nextH]);
        userMoved = true;
        applyView(true);
      }
    });

    function onPointerEnd(e) {
      if (!pointers.has(e.pointerId)) return;
      const wasTap = e.type === 'pointerup' && gesture && gesture.mode === 'pan' && !gesture.moved && pointers.size === 1;
      pointers.delete(e.pointerId);
      if (pointers.size > 0) {
        resetGesture();
        if (gesture) gesture.moved = true;
      } else {
        gesture = null;
      }
      if (wasTap) handleTap(e.clientX, e.clientY);
    }

    svg.addEventListener('pointerup', onPointerEnd);
    svg.addEventListener('pointercancel', onPointerEnd);
    svg.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoomBy(e.deltaY > 0 ? 1.25 : 0.8, e.clientX, e.clientY);
    }, { passive: false });

    const regionIds = ['world', ...CONTINENTS];
    const regionButtons = regionIds.map((code) => el('button', {
      type: 'button',
      class: 'region-pill',
      'aria-pressed': code === activeRegion ? 'true' : 'false',
      text: code === 'world' ? t('map.world') : t('cont.' + code),
      onclick: () => {
        activeRegion = code;
        userMoved = false;
        for (const btn of regionButtons) {
          btn.setAttribute('aria-pressed', btn === regionButtons[regionIds.indexOf(code)] ? 'true' : 'false');
        }
        const boxes = REGION_BOXES || computeRegionBoxes(svg);
        vb = clampViewBox(fitBox(boxes[code] || WORLD_VIEW, code === 'world'));
        applyView(true);
      }
    }));

    const regionStrip = el('div', { class: 'map-regions', role: 'group', 'aria-label': t('map.label') }, regionButtons);

    const zoomControls = el('div', { class: 'map-zoom' },
      el('button', {
        type: 'button', class: 'btn', 'aria-label': t('map.zoomIn'), title: t('map.zoomIn'), text: '+',
        onclick: () => zoomBy(1 / 1.6)
      }),
      el('button', {
        type: 'button', class: 'btn', 'aria-label': t('map.zoomOut'), title: t('map.zoomOut'), text: '−',
        onclick: () => zoomBy(1.6)
      }));
    frame.appendChild(zoomControls);

    function focusBox(isos) {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const iso of isos) {
        const path = countryMap.get(iso);
        if (path) {
          try {
            const b = path.getBBox();
            x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y);
            x2 = Math.max(x2, b.x + b.width); y2 = Math.max(y2, b.y + b.height);
          } catch (e) { /* ok */ }
        }
        for (const item of markerItems) {
          if (item.iso !== iso) continue;
          x1 = Math.min(x1, item.cx); y1 = Math.min(y1, item.cy);
          x2 = Math.max(x2, item.cx); y2 = Math.max(y2, item.cy);
        }
      }
      if (!Number.isFinite(x1)) return null;
      const w = Math.max(FOCUS_MIN_WIDTH, (x2 - x1) * 1.6);
      const h = Math.max(FOCUS_MIN_WIDTH * 0.5, (y2 - y1) * 1.6);
      return [(x1 + x2) / 2 - w / 2, (y1 + y2) / 2 - h / 2, w, h];
    }

    requestAnimationFrame(() => {
      if (!REGION_BOXES) REGION_BOXES = computeRegionBoxes(svg);
      const focus = options.focus && options.focus.length ? focusBox(options.focus) : null;
      if (focus) activeRegion = null;
      vb = clampViewBox(fitBox(focus || REGION_BOXES[activeRegion] || WORLD_VIEW, !focus && activeRegion === 'world'));
      applyView(true);
    });

    if (window.ResizeObserver) {
      new ResizeObserver(() => {
        const boxes = REGION_BOXES || computeRegionBoxes(svg);
        if (!userMoved && !gesture && activeRegion) {
          vb = clampViewBox(fitBox(boxes[activeRegion] || boxes.world, activeRegion === 'world'));
        } else {
          vb = clampViewBox(vb);
        }
        applyView(true);
      }).observe(frame);
    } else {
      window.addEventListener('resize', () => applyView(true));
    }

    return el('div', { class: 'map-block stage' + (readOnly ? ' is-readonly' : '') },
      frame,
      readOnly ? null : el('div', { class: 'map-dock' }, pickBox, regionStrip));
  }

  // ------------------------------------------------------------------ avvio
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S && DAYS.length && romeDate() !== todayDate) route();
  });

  boot();
})();