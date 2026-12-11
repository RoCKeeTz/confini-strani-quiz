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
  const TIERS = ['comune', 'non-comune', 'rara', 'rarissima', 'enclave'];
  const TIER_PTS = { 'comune': 40, 'non-comune': 55, 'rara': 70, 'rarissima': 85, 'enclave': 100 };
  const GREEN_TIERS = ['rara', 'rarissima', 'enclave'];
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
  const MARKER_PIN_RADIUS_PX = 5.5;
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
    const target = focusSelector ? $app.querySelector(focusSelector) : null;
    (target || $app.querySelector('h1, h2') || $app).focus({ preventScroll: false });
    window.scrollTo(0, 0);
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
          }) : null))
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

  function renderRarityRound(idx) {
    const round = series.rarityRounds[idx];
    const used = new Set(usedIsos());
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
      submitRarity(idx, iso);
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

    input.addEventListener('input', update);
    input.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== input) closeList(); }, 120); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); setActive((active + 1) % items.length); }
      else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); setActive(active <= 0 ? items.length - 1 : active - 1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (active >= 0 && items[active]) pick(items[active].iso);
        else if (input.value.trim()) hint.textContent = t('search.hint');
      } else if (e.key === 'Escape') {
        closeList();
      }
    });

    return [
      roundHeader(idx, false),
      el('p', { class: 'prompt', id: 'promptText', text: tx(round.prompt) }),
      el('p', { class: 'muted small', text: t('round.rarityHelp') }),
      el('label', { class: 'field-label', for: 'countryInput', text: t('search.label') }),
      el('div', { class: 'combo' }, searchIconSvg(), input, list),
      hint,
      mapBlock(used, (iso) => pick(iso)),
      el('p', { class: 'map-caption', text: t('map.caption') })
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

    return [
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
      el('button', { type: 'button', class: 'btn btn-primary', id: 'btnNext', text: t('btn.next'), onclick: () => { if (!dayChanged()) goToRound(idx + 1); } })
    ];
  }

  // ------------------------------------------------------------------ round quiz
  function seededRandom(seedStr) {
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) { h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
    let a = h >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let r = Math.imul(a ^ (a >>> 15), 1 | a);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function quizOptions() {
    const opts = series.quiz.optionsIso2.slice();
    const rnd = seededRandom(series.date + '|quiz');
    for (let i = opts.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [opts[i], opts[j]] = [opts[j], opts[i]];
    }
    return opts;
  }

  function renderQuizRound() {
    const idx = RARITY_ROUNDS;
    return [
      roundHeader(idx, true),
      el('p', { class: 'prompt', id: 'quizQuestion', text: tx(series.quiz.question) }),
      el('div', { class: 'options', role: 'group', 'aria-labelledby': 'quizQuestion' },
        quizOptions().map((iso) => el('button', {
          type: 'button', class: 'btn option', text: countryName(iso),
          onclick: () => submitQuiz(iso)
        })))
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
    return [
      roundHeader(RARITY_ROUNDS, true),
      el('p', { class: 'prompt', text: tx(series.quiz.question) }),
      el('div', { class: 'options' }, quizOptions().map((iso) => el('button', {
        type: 'button', class: 'btn option' + (iso === correctIso ? ' correct' : (iso === ans.iso ? ' wrong' : '')),
        disabled: true, text: countryName(iso)
      }))),
      el('div', { class: 'postage-stamp' },
        el('div', { class: 'postage-inner' },
          el('p', {
            class: 'result-line ' + (ans.correct ? 'ok' : 'bad'),
            text: (ans.correct ? '✓ ' : '✕ ') + (ans.correct ? t('quiz.correct') : t('quiz.wrong'))
          }),
          el('p', { text: t('quiz.correctAnswer', { name: countryName(correctIso) }) }))),
      el('div', { class: 'note' }, el('h3', { text: t('quiz.fact') }), el('p', { text: tx(series.quiz.fact) })),
      el('button', { type: 'button', class: 'btn btn-primary', id: 'btnNext', text: t('btn.next'), onclick: () => setScreen(renderFinal) })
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
        onclick: () => { navigator.share({ text: shareText() }).catch(() => {}); }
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

  function mapBlock(used, onConfirm) {
    if (!MAP_TEMPLATE) return null;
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
        pin.setAttribute('class', 'marker-pin' + (used.has(iso) ? ' used' : ''));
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
        pickBox.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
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
      pickBox.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }

    confirmBtn.addEventListener('click', () => { if (selected) onConfirm(selected); });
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

    function clampViewBox(next) {
      const { w, h } = frameSize();
      const ratio = w / h;
      let vw = Math.min(WORLD_VIEW[2], Math.max(MIN_ZOOM_WIDTH, next[2]));
      let vh = vw / ratio;
      let vx = next[0];
      let vy = next[1];
      const cx = vx + vw / 2;
      const cy = vy + vh / 2;
      const clampedCx = Math.min(WORLD_VIEW[2], Math.max(0, cx));
      const clampedCy = Math.min(WORLD_VIEW[3], Math.max(0, cy));
      vx = clampedCx - vw / 2;
      vy = clampedCy - vh / 2;
      return [vx, vy, vw, vh];
    }

    function fitBox(box) {
      const { w, h } = frameSize();
      const ratio = w / h;
      let [bx, by, bw, bh] = box;
      const cx = bx + bw / 2;
      const cy = by + bh / 2;
      if (bw / bh < ratio) bw = bh * ratio;
      else bh = bw / ratio;
      if (bw > WORLD_VIEW[2]) {
        bw = WORLD_VIEW[2];
        bh = bw / ratio;
      }
      return [cx - bw / 2, cy - bh / 2, bw, bh];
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

    function applyView(forceMarkers) {
      svg.setAttribute('viewBox', vb.map((v) => v.toFixed(2)).join(' '));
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
      const nextW = Math.min(WORLD_VIEW[2], Math.max(MIN_ZOOM_WIDTH, vb[2] * factor));
      const nextH = nextW * (h / w);
      const ax = vb[0] + fx * vb[2];
      const ay = vb[1] + fy * vb[3];
      vb = clampViewBox([ax - fx * nextW, ay - fy * nextH, nextW, nextH]);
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
      const pt = clientToSvg(clientX, clientY);
      const cands = [];
      // paese sotto il dito (anche se coperto da un bersaglio trasparente dei marcatori)
      const stack = document.elementsFromPoint ? document.elementsFromPoint(clientX, clientY) : [document.elementFromPoint(clientX, clientY)];
      for (const e of stack) {
        const path = e && e.closest ? e.closest('#countries .country[data-iso]') : null;
        if (path) { cands.push(path.getAttribute('data-iso')); break; }
      }
      // marcatori entro il raggio da 44 px, dal più vicino
      if (pt && markerItems.length) {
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
        const nextW = Math.min(WORLD_VIEW[2], Math.max(MIN_ZOOM_WIDTH, gesture.vb[2] * scale));
        const nextH = nextW * (gesture.vb[3] / gesture.vb[2]);
        vb = clampViewBox([gesture.ax - fx * nextW, gesture.ay - fy * nextH, nextW, nextH]);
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
        for (const btn of regionButtons) {
          btn.setAttribute('aria-pressed', btn === regionButtons[regionIds.indexOf(code)] ? 'true' : 'false');
        }
        const boxes = REGION_BOXES || computeRegionBoxes(svg);
        vb = fitBox(boxes[code] || WORLD_VIEW);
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

    requestAnimationFrame(() => {
      if (!REGION_BOXES) REGION_BOXES = computeRegionBoxes(svg);
      vb = fitBox(REGION_BOXES[activeRegion] || WORLD_VIEW);
      applyView(true);
    });

    if (window.ResizeObserver) {
      new ResizeObserver(() => {
        const boxes = REGION_BOXES || computeRegionBoxes(svg);
        if (activeRegion === 'world' && vb[2] >= WORLD_VIEW[2] - 1) {
          vb = fitBox(boxes.world);
        } else {
          vb = clampViewBox(vb);
        }
        applyView(true);
      }).observe(frame);
    } else {
      window.addEventListener('resize', () => applyView(true));
    }

    return el('div', { class: 'map-block' },
      el('span', { class: 'field-label', text: t('map.label') }),
      regionStrip,
      frame,
      pickBox);
  }

  // ------------------------------------------------------------------ avvio
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S && DAYS.length && romeDate() !== todayDate) route();
  });

  boot();
})();