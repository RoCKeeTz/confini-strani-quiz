/* Confini Strani — gioco giornaliero di geografia (v1).
 * JavaScript vanilla, nessuna dipendenza. Tutti i testi visibili arrivano da i18n/*.json;
 * il nome del gioco arriva da config.js. Dati del giocatore solo in localStorage["geoquiz_v1"].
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
  const MAX_SCORE = 575;
  const RARITY_ROUNDS = 4;
  const TOTAL_ROUNDS = 5;
  const SAVER_DAYS = 7;
  const MAX_SUGGESTIONS = 8;

  // Proiezione equirettangolare usata da assets/world.svg: x = (lon + 170) * 2.5, y = (90 - lat) * 2.5
  const MAP_REGIONS = {
    world: [0, 30, 900, 340],
    EU: [362, 45, 176, 95],
    AF: [375, 130, 188, 185],
    AS: [487, 85, 313, 170],
    NA: [0, 37, 295, 175],
    SA: [212, 190, 133, 175],
    OC: [700, 170, 200, 180]
  };
  const CONTINENTS = ['EU', 'AF', 'AS', 'NA', 'SA', 'OC'];

  // ------------------------------------------------------------------ stato
  const DEFAULT_STATE = {
    lang: null,
    lastCompleted: null,   // data (Europe/Rome) dell'ultima serie completata
    streak: 0,
    bestStreak: 0,
    played: 0,
    totalScore: 0,         // somma dei punteggi, per la media
    bestScore: 0,
    saverAvailable: true,  // salva-striscia disponibile
    saverLastUsed: null,   // data dell'ultimo uso del salva-striscia
    today: null            // { date, answers: [], score, finished, saverUsed }
  };

  let S = null;
  let I18N = {};           // lingua -> dizionario
  let COUNTRIES = [];
  let BY_ISO = {};
  let SEARCH_INDEX = [];
  let DAYS = [];
  let MAP_SVG_TEXT = '';
  let todayDate = '';
  let series = null;
  let seriesNumber = 0;
  let rerender = null;     // funzione che ridisegna la schermata corrente (cambio lingua)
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

  // Testo dei dati (prompt, fieldNote, fact...): lingua attiva, poi inglese.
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
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[’'`´ʼ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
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

  // Millisecondi alla prossima mezzanotte Europe/Rome (gestisce ora legale).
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

  // Streak "viva" oggi (senza modificarla): si azzera solo se ormai è persa.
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
      const [days, countries, svg] = await Promise.all([
        fetchJSON('data/days.json'), fetchJSON('data/countries.json'), fetchText('assets/world.svg')
      ]);
      DAYS = Array.isArray(days) ? days : [];
      COUNTRIES = countries;
      MAP_SVG_TEXT = svg;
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
    const next = started ? S.today.answers.length + 1 : 1;
    return [
      el('h1', { tabindex: '-1', text: CFG.GAME_NAME || '' }),
      el('div', { class: 'home-meta' },
        el('span', { text: t('home.series', { n: seriesNumber }) }),
        el('span', { text: formatSeriesDate(todayDate) })),
      el('p', { class: 'streak-pill', text: t('home.streak', { n: currentStreak() }) }),
      el('div', { class: 'card' },
        el('p', { text: t('home.tagline') }),
        el('p', { class: 'muted small', text: t('home.how') })),
      el('button', {
        type: 'button', class: 'btn btn-primary', id: 'btnPlay',
        text: started ? t('home.resume', { n: next }) : t('home.play'),
        onclick: startOrResume
      })
    ];
  }

  function renderUnavailable() {
    return [
      el('h1', { tabindex: '-1', text: t('unavailable.title') }),
      el('p', { class: 'muted', text: t('unavailable.text') }),
      el('p', { class: 'streak-pill', text: t('home.streak', { n: currentStreak() }) }),
      countdownBlock()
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
  function roundHeader(idx, isQuiz) {
    return el('div', null,
      el('div', { class: 'round-head' },
        el('h2', { class: 'round-num', tabindex: '-1', text: t('round.header', { n: idx + 1 }) }),
        el('span', { class: 'score-badge' },
          el('span', { class: 'visually-hidden', text: t('round.scoreLabel') + ': ' }),
          t('round.score', { score: S.today.score }))),
      el('span', { class: 'cat-badge', text: isQuiz ? t('round.quiz') : t('cat.' + series.rarityRounds[idx].category) }));
  }

  function usedIsos() {
    return S.today.answers.filter((a) => a.kind === 'rarity').map((a) => a.iso);
  }

  // ------------------------------------------------------------------ round rarità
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

    function update() {
      const q = normalize(input.value);
      hint.textContent = '';
      if (!q) {
        items = [];
        list.replaceChildren();
        list.hidden = true;
        input.setAttribute('aria-expanded', 'false');
        setActive(-1);
        return;
      }
      items = searchCountries(q);
      list.replaceChildren(...(items.length ? items.map((it, j) => {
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
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); setActive((active + 1) % items.length); }
      else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); setActive(active <= 0 ? items.length - 1 : active - 1); }
      else if (e.key === 'Enter') {
        e.preventDefault();
        if (active >= 0 && items[active]) pick(items[active].iso);
        else if (input.value.trim()) hint.textContent = t('search.hint');
      } else if (e.key === 'Escape') {
        list.hidden = true; input.setAttribute('aria-expanded', 'false'); setActive(-1);
      }
    });

    return [
      roundHeader(idx, false),
      el('p', { class: 'prompt', id: 'promptText', text: tx(round.prompt) }),
      el('p', { class: 'muted small', text: t('round.rarityHelp') }),
      el('label', { class: 'field-label', for: 'countryInput', text: t('search.label') }),
      el('div', { class: 'combo' }, input, list),
      hint,
      mapBlock(used, (iso) => pick(iso))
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
    if (!S.today || S.today.answers.length !== idx) return; // doppio invio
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
      el('div', { class: 'card' },
        el('p', {
          class: 'result-line ' + (ans.valid ? 'ok' : 'bad'),
          text: ans.valid ? t('reveal.valid', { name: countryName(ans.iso) }) : t('reveal.invalid', { name: countryName(ans.iso) })
        }),
        ans.valid ? el('span', { class: 'tier-chip tier-' + ans.tier, text: t('tier.' + ans.tier) }) : null,
        el('ul', { class: 'points-list' }, pointRows),
        idx > 0 ? el('p', { class: 'muted small', text: t('reveal.bonusHelp') }) : null),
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
    return function () { // mulberry32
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
      // già completata oggi: streak invariata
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
      el('div', { class: 'card' },
        el('p', { class: 'result-line ' + (ans.correct ? 'ok' : 'bad'), text: ans.correct ? t('quiz.correct') : t('quiz.wrong') }),
        el('p', { text: t('quiz.correctAnswer', { name: countryName(correctIso) }) })),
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
    } catch (e) { /* ripiego sotto */ }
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
        chip = el('span', { class: 'small', text: a.correct ? t('final.quizCorrect') : t('final.quizWrong') });
      } else {
        label = t('final.roundLine', { n: i + 1, cat: t('cat.' + series.rarityRounds[i].category) });
        chip = a.valid ? el('span', { class: 'tier-chip tier-' + a.tier, text: t('tier.' + a.tier) })
          : el('span', { class: 'small', text: t('final.invalid') });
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
      el('p', { class: 'muted', text: formatSeriesDate(todayDate) }),
      el('div', { class: 'card center' },
        el('p', { class: 'muted', text: t('final.total') }),
        el('p', { class: 'big-total', text: t('round.score', { score: st.score }) }),
        el('p', { class: 'squares', 'aria-hidden': 'true', text: st.answers.map(squareFor).join('') }),
        el('p', { class: 'streak-pill', text: streakText }),
        el('p', { class: 'small ' + (st.saverUsed ? '' : 'muted'), text: st.saverUsed ? t('final.saverUsed') : t('final.saverInfo') })),
      el('div', { class: 'card' }, el('h2', { text: t('final.details') }), el('ul', { class: 'detail-list' }, details)),
      el('div', { class: 'card' }, el('div', { class: 'btn-row' }, buttons), preview),
      countdownBlock(),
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
          el('span', { class: 'small', text: t('stats.km', { pts: TIER_PTS[tier] }) }))))),
      el('button', {
        type: 'button', class: 'btn btn-primary', text: t('stats.back'),
        onclick: () => { if (back) setScreen(back); else route(); }
      })
    ];
    draw.isStats = true;
    setScreen(draw);
  }

  // ------------------------------------------------------------------ mappa
  function mapBlock(used, onConfirm) {
    const frame = el('div', { class: 'map-frame' });
    frame.innerHTML = MAP_SVG_TEXT; // file statico del repository
    const svg = frame.querySelector('svg');
    if (!svg) return null;
    svg.removeAttribute('id');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', t('map.aria'));
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

    const groups = [...svg.querySelectorAll('.country')];
    for (const g of groups) {
      const iso = g.getAttribute('data-iso');
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = countryName(iso);
      g.prepend(title);
      if (used.has(iso)) g.classList.add('used');
    }

    let vb = MAP_REGIONS.world.slice();
    let selected = null;

    const pickBox = el('div', { class: 'map-pick', hidden: true, 'aria-live': 'polite' });
    const pickText = el('strong');
    const confirmBtn = el('button', { type: 'button', class: 'btn btn-primary', text: t('map.confirm') });
    const cancelBtn = el('button', { type: 'button', class: 'btn', text: t('map.cancel') });
    pickBox.append(pickText, confirmBtn, cancelBtn);

    function setSelected(iso) {
      selected = iso;
      for (const g of groups) g.classList.toggle('selected', g.getAttribute('data-iso') === iso);
      if (iso) {
        pickText.textContent = t('map.selected', { name: countryName(iso) });
        pickBox.hidden = false;
      } else {
        pickBox.hidden = true;
      }
    }
    confirmBtn.addEventListener('click', () => { if (selected) onConfirm(selected); });
    cancelBtn.addEventListener('click', () => setSelected(null));

    function unitsPerPx() {
      const w = svg.clientWidth || frame.clientWidth || 360;
      const h = svg.clientHeight || frame.clientHeight || 300;
      return Math.max(vb[2] / w, vb[3] / h);
    }

    function applyView() {
      svg.setAttribute('viewBox', vb.map((v) => v.toFixed(2)).join(' '));
      const u = unitsPerPx();
      for (const g of groups) {
        const micro = g.classList.contains('micro');
        g.querySelector('.hit').setAttribute('r', (22 * u).toFixed(3));
        g.querySelector('.dot').setAttribute('r', ((micro ? 8 : 6) * u).toFixed(3));
      }
    }

    function zoom(f) {
      const cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2;
      const w = Math.min(900, Math.max(30, vb[2] * f));
      const h = w * (vb[3] / vb[2]);
      vb = [cx - w / 2, cy - h / 2, w, h];
      applyView();
    }

    // trascinamento (pan) e tocco
    let drag = null;
    svg.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, vb: vb.slice(), moved: false, id: e.pointerId };
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 8) return;
      drag.moved = true;
      const u = unitsPerPx();
      vb = [drag.vb[0] - dx * u, drag.vb[1] - dy * u, vb[2], vb[3]];
      applyView();
    });
    svg.addEventListener('pointerup', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const wasDrag = drag.moved;
      drag = null;
      if (wasDrag) return;
      const hitEl = document.elementFromPoint(e.clientX, e.clientY);
      const g = hitEl && hitEl.closest ? hitEl.closest('.country') : null;
      if (!g) return;
      const iso = g.getAttribute('data-iso');
      if (used.has(iso)) { toast(t('msg.alreadyUsed')); return; }
      setSelected(iso);
    });
    svg.addEventListener('pointercancel', () => { drag = null; });

    const regionSel = el('select', { id: 'mapRegion', 'aria-label': t('map.label') },
      el('option', { value: 'world', text: t('map.world') }),
      CONTINENTS.map((c) => el('option', { value: c, text: t('cont.' + c) })));
    regionSel.addEventListener('change', () => { vb = MAP_REGIONS[regionSel.value].slice(); applyView(); });

    const tools = el('div', { class: 'map-tools' },
      regionSel,
      el('button', { type: 'button', class: 'btn', 'aria-label': t('map.zoomIn'), title: t('map.zoomIn'), text: '+', onclick: () => zoom(1 / 1.6) }),
      el('button', { type: 'button', class: 'btn', 'aria-label': t('map.zoomOut'), title: t('map.zoomOut'), text: '−', onclick: () => zoom(1.6) }));

    frame.appendChild(svg);
    requestAnimationFrame(applyView);
    if (window.ResizeObserver) new ResizeObserver(() => applyView()).observe(frame);
    else window.addEventListener('resize', applyView);

    return el('div', { class: 'map-block' },
      el('label', { class: 'field-label', for: 'mapRegion', text: t('map.label') }),
      tools, frame, pickBox);
  }

  // ------------------------------------------------------------------ avvio
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S && DAYS.length && romeDate() !== todayDate) route();
  });

  boot();
})();
