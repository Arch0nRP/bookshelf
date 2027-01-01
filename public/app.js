/* ============ State ============ */
const state = {
  series: [],
  standalones: [],
  books: {},
  authors: [],
  stats: {},
  tags: {},
  tagSlugs: {},
  bookToSeriesSlug: {},
  overrides: null,
  theme: document.documentElement.getAttribute('data-theme') || 'light',
  sortDir: 'asc',
  selectedSeriesBookId: null,
  _lastTab: null,
  _lastIsDetail: null,
  _lastRenderHash: null,
  _vtCapturing: false,
  mobileFilters: {
    kind: 'all',
    status: 'any',
    includeTags: [],
    excludeTags: [],
    yearFrom: '',
    yearTo: '',
    sortKey: 'name',
    sortDir: 'asc',
  },
};

const BASE_URL = (window.LIBRARY_CONFIG && window.LIBRARY_CONFIG.baseUrl) || '';

let statusTimer = null;
function setStatus(text, kind = 'progress', autoHideMs = 4000) {
  const el = document.getElementById('status');
  if (!el) return;
  if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
  if (!text) { el.classList.add('hidden'); return; }
  el.textContent = text;
  el.dataset.kind = kind;
  el.classList.remove('hidden');
  if (autoHideMs > 0) {
    statusTimer = setTimeout(() => {
      el.classList.add('hidden');
      statusTimer = null;
    }, autoHideMs);
  }
}

/* ============ Hover preview (module-level) ============ */
let previewTimer = null;
let previewEl = null;

function hidePreview() {
  if (previewTimer) { clearTimeout(previewTimer); previewTimer = null; }
  if (previewEl) { previewEl.remove(); previewEl = null; }
}

function showPreview(html, title, anchorRect, isPink = false) {
  hidePreview();
  previewEl = document.createElement('div');
  previewEl.className = 'card-preview' + (isPink ? ' pink-accent' : '');
  previewEl.innerHTML = `<div class="preview-title">${title}</div><div class="preview-body">${esc(html)}</div>`;
  previewEl.style.top = '-9999px';
  previewEl.style.left = '-9999px';
  document.body.appendChild(previewEl);

  const pr = previewEl.getBoundingClientRect();
  let top = anchorRect.bottom + 10;
  let left = anchorRect.left + anchorRect.width / 2 - pr.width / 2;

  if (left < 8) left = 8;
  if (left + pr.width > window.innerWidth - 8) left = window.innerWidth - pr.width - 8;
  if (top + pr.height > window.innerHeight - 8) {
    top = anchorRect.top - pr.height - 10;
    if (top < 8) top = 8;
  }
  previewEl.style.top = top + 'px';
  previewEl.style.left = left + 'px';
}

function stripHtml(html) {
  const t = document.createElement('div');
  t.innerHTML = html || '';
  return (t.textContent || '').trim();
}

function attachPreview(card, html, title, isPink = false) {
  const text = stripHtml(html);
  if (!text) return;
  const truncated = text.length > 380 ? text.slice(0, 380) + '…' : text;
  const titleSafe = esc(title || '');
  card.addEventListener('mouseenter', () => {
    previewTimer = setTimeout(
      () => showPreview(truncated, titleSafe, card.getBoundingClientRect(), isPink),
      280
    );
  });
  card.addEventListener('mouseleave', hidePreview);
}

/* ============ Boot ============ */
async function boot() {
  const appEl = document.getElementById('app');
  if (appEl) appEl.innerHTML = '<p class="empty-state">Loading library…</p>';

  const [series, standalones, books, authors, stats, overrides] = await Promise.all([
    fetch(BASE_URL + 'data/series.json').then(r => r.json()),
    fetch(BASE_URL + 'data/standalones.json').then(r => r.json()),
    fetch(BASE_URL + 'data/books.json').then(r => r.json()),
    fetch(BASE_URL + 'data/authors.json').then(r => r.json()),
    fetch(BASE_URL + 'data/stats.json').then(r => r.json()),
    fetch(BASE_URL + 'data/overrides.json').then(r => r.json()).catch(() => ({})),
  ]);
  Object.assign(state, { series, standalones, books, authors, stats, overrides });

  // Build tag index (case-insensitive)
  Object.values(books).forEach(b => {
    (b.tags || []).forEach(t => {
      const key = t.toLowerCase().trim();
      if (!key) return;
      if (!state.tags[key]) state.tags[key] = { name: t, count: 0, books: [] };
      state.tags[key].count++;
      state.tags[key].books.push(b.id);
    });
  });
  Object.keys(state.tags).forEach(key => {
    state.tagSlugs[slugify(key)] = key;
  });

  // Book → series slug map
  state.series.forEach(s => {
    s.books.forEach(id => { state.bookToSeriesSlug[id] = s.slug; });
  });

  state.mobileFilters.sortKey = document.getElementById('sort').value || 'name';
  state.mobileFilters.sortDir = state.sortDir || 'asc';

  populateFilters();
  updateThemeToggle();
  updateMobileFilterIndicator();
  render();
}

/* ============ Helpers ============ */
function slugify(s) {
  return String(s)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function coverUrl(book, size = 300) {
  const path = book && book.cover && book.cover[String(size)] ? book.cover[String(size)] : '';
  if (!path) return '';
  return BASE_URL + path;
}

function coverImg(book, size, cls, lazy = true) {
  const url = coverUrl(book, size);
  const loading = lazy ? 'loading="lazy"' : '';
  const accent = book && book.accent ? `accent-${book.accent}` : '';
  const classes = [cls, accent].filter(Boolean).join(' ');
  if (!url) {
    const letter = (book && book.title ? book.title.trim()[0] : '?')?.toUpperCase() || '?';
    return `<div class="cover-placeholder ${classes}" aria-hidden="true">${esc(letter)}</div>`;
  }
  return `<img class="${classes}" src="${url}" alt="" ${loading} decoding="async" draggable="false">`;
}

function parseRoute() {
  const hash = location.hash.slice(1) || '/';
  const parts = hash.split('/').filter(Boolean);
  return { parts, tab: parts[0] || 'series' };
}

function matchesSearch(text, q) {
  if (!q) return true;
  return String(text).toLowerCase().includes(q.toLowerCase());
}

function compareValues(a, b, dir) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (a < b) return -1 * dir;
  if (a > b) return 1 * dir;
  return 0;
}

function getSortState() {
  const mf = state.mobileFilters || {};
  const key = mf.sortKey || document.getElementById('sort').value || 'name';
  const dirVal = mf.sortDir || state.sortDir || 'asc';
  return { key, dir: dirVal === 'asc' ? 1 : -1 };
}

function setBreadcrumb(segments) {
  const el = document.getElementById('breadcrumb');
  if (!el) return;
  el.innerHTML = '';
  segments.forEach((seg, i) => {
    if (i > 0) {
      const sep = document.createElement('span');
      sep.className = 'crumb-sep';
      sep.textContent = '/';
      el.appendChild(sep);
    }
    if (seg.href) {
      const a = document.createElement('a');
      a.href = seg.href;
      a.textContent = seg.label;
      el.appendChild(a);
    } else {
      const span = document.createElement('span');
      span.className = 'crumb-current';
      span.textContent = seg.label;
      el.appendChild(span);
    }
  });
}

function prefersReducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function debounce(fn, ms = 140) {
  let t = null;
  return (...args) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      fn(...args);
    }, ms);
  };
}

function selectSeriesBook(bookId) {
  const { parts } = parseRoute();
  if (parts[0] !== 'series' || !parts[1]) return;
  const slug = parts[1];
  const isMobile = window.matchMedia('(max-width: 720px)').matches;

  // Desktop: update only the right pane for buttery navigation
  if (!isMobile) {
    const s = state.series.find(x => x.slug === slug);
    const sel = state.books[bookId];
    if (s && sel && s.books.includes(bookId)) {
      const ordered = s.books
        .map(id => state.books[id]).filter(Boolean)
        .sort((a, b) => (a.series_index ?? 9999) - (b.series_index ?? 9999));
      state.selectedSeriesBookId = bookId;
      history.replaceState(null, '', `#/series/${slug}/${bookId}`);
      state._lastRenderHash = location.hash || '#/';
      updateDesktopSeriesSelection(s, ordered, sel);
      return;
    }
  }

  const listEl = document.querySelector('.series-list');
  const scrollTop = listEl ? listEl.scrollTop : 0;
  state.selectedSeriesBookId = bookId;
  history.replaceState(null, '', `#/series/${slug}/${bookId}`);
  render();
  if (isMobile) {
    window.scrollTo(0, 0);
  } else {
    requestAnimationFrame(() => {
      const nl = document.querySelector('.series-list');
      if (nl) nl.scrollTop = scrollTop;
    });
  }
}

function updateDesktopSeriesSelection(s, ordered, sel) {
  const rightExisting = document.querySelector('.series-selected');
  if (!rightExisting) { render(); return; }
  hidePreview();

  const items = document.querySelectorAll('.series-list .book-item');
  items.forEach((el, idx) => {
    const match = ordered[idx] && ordered[idx].id === sel.id;
    el.classList.toggle('selected', match);
  });

  const newRight = buildSeriesRightContent(s, ordered, sel);
  newRight.classList.add('series-pane-enter');
  rightExisting.replaceWith(newRight);

  setBreadcrumb([
    { label: 'Series', href: '#/' },
    { label: s.name, href: `#/series/${s.slug}` },
    { label: sel.title, href: null },
  ]);

  wireImageFades(newRight);

  requestAnimationFrame(() => {
    const selectedEl = document.querySelector('.series-list .book-item.selected');
    if (selectedEl) {
      selectedEl.scrollIntoView({
        block: 'nearest',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
      });
    }
  });
}

/* ============ Theme ============ */
function updateThemeToggle() {
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.textContent = state.theme === 'dark' ? '☀️' : '🌙';
}
function toggleTheme() {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', state.theme);
  localStorage.setItem('theme', state.theme);
  updateThemeToggle();
}

/* ============ Filters & query logic ============ */
function populateFilters() {
  const authors = new Set(), types = new Set(), years = new Set();
  state.series.forEach(s => {
    s.authors.forEach(a => authors.add(a));
    if (s.type) types.add(s.type);
    if (s.earliestYear) years.add(s.earliestYear);
  });
  state.standalones.forEach(b => {
    b.authors.forEach(a => authors.add(a));
    if (b.type) types.add(b.type);
    if (b.year) years.add(b.year);
  });
  const fill = (id, values) => {
    const el = document.getElementById(id);
    if (!el) return;
    [...values].sort().forEach(v => {
      const o = document.createElement('option');
      o.value = v; o.textContent = v; el.appendChild(o);
    });
  };
  fill('filter-author', authors);
  fill('filter-type', types);
  fill('filter-year', [...years].sort((a, b) => b - a).map(String));
}

function hasActiveFilters() {
  const q = (document.getElementById('search')?.value || '').trim();
  const author = document.getElementById('filter-author')?.value || '';
  const type = document.getElementById('filter-type')?.value || '';
  const year = document.getElementById('filter-year')?.value || '';
  const mf = state.mobileFilters || {};
  return !!(
    q || author || type || year ||
    (mf.kind && mf.kind !== 'all') ||
    (mf.status && mf.status !== 'any') ||
    (mf.includeTags && mf.includeTags.length) ||
    (mf.excludeTags && mf.excludeTags.length) ||
    mf.yearFrom ||
    mf.yearTo
  );
}

function getSeriesTagSet(s) {
  const set = new Set();
  (s.books || []).forEach(id => {
    const b = state.books[id];
    if (b && b.tags) {
      b.tags.forEach(t => {
        const tl = String(t).toLowerCase().trim();
        if (tl) set.add(tl);
      });
    }
  });
  return set;
}

function getActiveFilterState() {
  const q = (document.getElementById('search')?.value || '').trim();
  const author = document.getElementById('filter-author')?.value || '';
  const type = document.getElementById('filter-type')?.value || '';
  const desktopYear = document.getElementById('filter-year')?.value || '';
  const mf = state.mobileFilters || {};
  return {
    q,
    author,
    type,
    desktopYear,
    yearFrom: mf.yearFrom ? parseInt(mf.yearFrom, 10) : null,
    yearTo: mf.yearTo ? parseInt(mf.yearTo, 10) : null,
    kind: mf.kind || 'all',
    status: mf.status || 'any',
    includeTags: Array.isArray(mf.includeTags) ? mf.includeTags : [],
    excludeTags: Array.isArray(mf.excludeTags) ? mf.excludeTags : [],
  };
}

function yearInRange(year, fs) {
  if (fs.yearFrom != null || fs.yearTo != null) {
    if (year == null) return false;
    if (fs.yearFrom != null && year < fs.yearFrom) return false;
    if (fs.yearTo != null && year > fs.yearTo) return false;
  }
  if (fs.desktopYear && String(year) !== fs.desktopYear) return false;
  return true;
}

function getFilteredSortedSeries() {
  const fs = getActiveFilterState();
  const { key: sortKey, dir } = getSortState();

  let list = state.series.filter(s => {
    if (fs.q) {
      const ql = fs.q.toLowerCase();
      const hitName = matchesSearch(s.name, ql);
      const hitAuthor = s.authors.some(a => matchesSearch(a, ql));
      const hitBook = s.books.some(id => state.books[id] && matchesSearch(state.books[id].title, ql));
      let hitTag = false;
      const tagSet = getSeriesTagSet(s);
      for (const t of tagSet) {
        if (t.includes(ql)) { hitTag = true; break; }
      }
      if (!hitName && !hitAuthor && !hitBook && !hitTag) return false;
    }
    if (fs.author && !s.authors.includes(fs.author)) return false;
    if (fs.type && s.type !== fs.type) return false;
    if (!yearInRange(s.earliestYear, fs)) return false;
    if (fs.status === 'complete' && !s.complete) return false;
    if (fs.status === 'gaps' && !(s.gaps && s.gaps.length)) return false;
    if (fs.status === 'incomplete' && s.complete) return false;

    if (fs.includeTags.length || fs.excludeTags.length) {
      const tagSet = getSeriesTagSet(s);
      if (fs.includeTags.length && !fs.includeTags.every(t => tagSet.has(t))) return false;
      if (fs.excludeTags.length && fs.excludeTags.some(t => tagSet.has(t))) return false;
    }
    return true;
  });

  const keys = {
    name: s => s.name.toLowerCase(),
    author: s => (s.authors[0] || '').toLowerCase(),
    count: s => s.bookCount,
    year: s => s.earliestYear,
    type: s => s.type,
  };
  const getKey = keys[sortKey] || keys.name;
  list.sort((a, b) => compareValues(getKey(a), getKey(b), dir));
  return list;
}

function getFilteredSortedStandalones() {
  const fs = getActiveFilterState();
  if (fs.status !== 'any') return [];
  const { key: sortKey, dir } = getSortState();

  let list = state.standalones.filter(b => {
    if (fs.q) {
      const ql = fs.q.toLowerCase();
      const hitTitle = matchesSearch(b.title, ql);
      const hitAuthor = (b.authors || []).some(a => matchesSearch(a, ql));
      const hitTag = (b.tags || []).some(t => matchesSearch(t, ql));
      if (!hitTitle && !hitAuthor && !hitTag) return false;
    }
    if (fs.author && !(b.authors || []).includes(fs.author)) return false;
    if (fs.type && b.type !== fs.type) return false;
    if (!yearInRange(b.year, fs)) return false;

    if (fs.includeTags.length || fs.excludeTags.length) {
      const tagSet = new Set((b.tags || []).map(t => String(t).toLowerCase().trim()));
      if (fs.includeTags.length && !fs.includeTags.every(t => tagSet.has(t))) return false;
      if (fs.excludeTags.length && fs.excludeTags.some(t => tagSet.has(t))) return false;
    }
    return true;
  });

  const keys = {
    name: b => b.title.toLowerCase(),
    author: b => (b.authors[0] || '').toLowerCase(),
    count: () => 0,
    year: b => b.year,
    type: b => b.type,
  };
  const getKey = keys[sortKey] || keys.name;
  list.sort((a, b) => compareValues(getKey(a), getKey(b), dir));
  return list;
}

/* ============ Series cards & list ============ */
function getSeriesBooksForMosaic(s) {
  return s.books
    .map(id => state.books[id])
    .filter(Boolean)
    .sort((a, b) => (a.series_index ?? 9999) - (b.series_index ?? 9999))
    .slice(0, 3);
}

function getSeriesAccent(s) {
  if (!s || !Array.isArray(s.books)) return null;
  for (const id of s.books) {
    const b = state.books[id];
    if (b && b.accent === 'pinkgold') return 'pinkgold';
  }
  return null;
}

function renderSeriesMosaic(s) {
  const books = getSeriesBooksForMosaic(s);
  const seriesAccent = getSeriesAccent(s);
  const isPink = seriesAccent === 'pinkgold';
  const withAccent = (b, cls) => {
    if (!b) return '';
    const book = isPink && b.accent !== 'pinkgold' ? { ...b, accent: 'pinkgold' } : b;
    return coverImg(book, 300, cls);
  };
  const back  = withAccent(books[2], 'back');
  const mid   = withAccent(books[1], 'mid');
  const front = withAccent(books[0], 'front');
  return `<div class="cover-stack">${back}${mid}${front}</div>`;
}

function renderSeriesCard(s, i = 0, keyPrefix = 'series') {
  const card = document.createElement('div');
  const isPink = getSeriesAccent(s) === 'pinkgold';
  card.className = 'card' + (isPink ? ' pink-accent' : '');
  card.dataset.cardKey = `${keyPrefix}:${s.slug}`;
  card.style.animationDelay = `${Math.min(i * 20, 400)}ms`;

  const gapCount = (s.gaps && s.gaps.length) || 0;
  let badge;
  if (s.complete) badge = `<span class="badge complete">Complete</span>`;
  else if (s.totalKnown && s.bookCount < s.totalKnown)
    badge = `<span class="badge">${s.bookCount} of ${s.totalKnown}</span>`;
  else if (gapCount)
    badge = `<span class="badge">${s.bookCount} · ${gapCount} gap${gapCount > 1 ? 's' : ''}</span>`;
  else badge = `<span class="badge">${s.bookCount}</span>`;

  card.innerHTML = `
    ${renderSeriesMosaic(s)}
    <div class="title">${esc(s.name)}${badge}</div>
    <div class="sub">${esc(s.authors.join(', '))}</div>
  `;

  const firstBook = state.books[s.firstBookId];
    if (firstBook && firstBook.comment) {
    attachPreview(card, firstBook.comment, firstBook.title, isPink);
  }

  card.onclick = () => { location.hash = `#/series/${s.slug}`; };
  return card;
}

function renderBookCard(b, i = 0, keyPrefix = 'book') {
  const c = document.createElement('div');
  const isPink = b.accent === 'pinkgold';
  c.className = 'card' + (isPink ? ' pink-accent' : '');
  c.dataset.cardKey = `${keyPrefix}:${b.id}`;
  c.style.animationDelay = `${Math.min(i * 20, 400)}ms`;
  c.innerHTML = `
    ${coverImg(b, 300, '')}
    <div class="title">${esc(b.title)}</div>
    <div class="sub">${esc((b.authors || []).join(', '))}</div>
  `;
  if (b.comment) attachPreview(c, b.comment, b.title, isPink);
  c.onclick = () => { location.hash = `#/standalone/${b.id}`; };
  return c;
}

function renderSeriesList(app) {
  const list = getFilteredSortedSeries();

  const featured = state.series.filter(s => s.featured);
  if (featured.length && !document.getElementById('search').value.trim()) {
    const h = document.createElement('div');
    h.className = 'section-title'; h.textContent = 'Featured';
    app.appendChild(h);
    const g = document.createElement('div'); g.className = 'grid';
    featured.forEach((s, i) => g.appendChild(renderSeriesCard(s, i, 'featured')));
    app.appendChild(g);

    const h2 = document.createElement('div');
    h2.className = 'section-title'; h2.textContent = 'All series';
    app.appendChild(h2);
  }

  const grid = document.createElement('div'); grid.className = 'grid';
  list.forEach((s, i) => grid.appendChild(renderSeriesCard(s, i)));
  app.appendChild(grid);

  if (!list.length) {
    const e = document.createElement('p');
    e.className = 'empty-state';
    e.textContent = 'No series match your filters.';
    app.appendChild(e);
  }
}

/* ============ Series detail ============ */
function buildSeriesRightContent(s, ordered, sel) {
  const idx = ordered.findIndex(b => b.id === sel.id);
  const prev = idx > 0 ? ordered[idx - 1] : null;
  const next = idx < ordered.length - 1 ? ordered[idx + 1] : null;

  const right = document.createElement('div');
  right.className = 'series-selected';

  const idxLabel = sel.series_index != null ? `#${sel.series_index}` : '';
  const metaParts = [];
  if (sel.year) metaParts.push(sel.year);
  if (sel.type) metaParts.push(sel.type);
  const tags = (sel.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('');
  const commentHtml = sel.comment && sel.comment.trim()
    ? sel.comment
    : '<p style="color:var(--muted);font-style:italic;margin:0">No synopsis available.</p>';

  right.innerHTML = `
    <div class="series-selected-header">
      ${coverImg(sel, 300, '', false)}
      <div>
        <h2>${esc(sel.title)}</h2>
        <div class="meta">
          ${idxLabel ? `<div class="index-badge">${idxLabel}</div>` : ''}
          <div>${esc(sel.authors.join(', '))}</div>
          ${metaParts.length ? `<div>${esc(metaParts.join(' · '))}</div>` : ''}
          ${tags ? `<div style="margin-top:6px">${tags}</div>` : ''}
        </div>
      </div>
    </div>
    <div class="series-nav">
      <button class="nav-btn" data-dir="prev" ${prev ? '' : 'disabled'}>
        ${prev ? `← ${esc(prev.title)}` : '← Start'}
      </button>
      <button class="nav-btn" data-dir="next" ${next ? '' : 'disabled'}>
        ${next ? `${esc(next.title)} →` : 'End →'}
      </button>
    </div>
    <h3 class="section">Synopsis</h3>
    <div class="synopsis-content">${commentHtml}</div>
  `;

  const prevBtn = right.querySelector('.nav-btn[data-dir="prev"]');
  const nextBtn = right.querySelector('.nav-btn[data-dir="next"]');
  if (prev && prevBtn) prevBtn.onclick = () => selectSeriesBook(prev.id);
  if (next && nextBtn) nextBtn.onclick = () => selectSeriesBook(next.id);
  return right;
}

function renderSeriesDetail(app, slug, specificBookId) {
  const s = state.series.find(x => x.slug === slug);
  if (!s) { app.innerHTML = '<p class="empty-state">Series not found.</p>'; return; }
  const seriesPink = getSeriesAccent(s) === 'pinkgold';

  const isMobile = window.matchMedia('(max-width: 720px)').matches;

  if (specificBookId && s.books.includes(specificBookId)) {
    state.selectedSeriesBookId = specificBookId;
  } else if (!state.selectedSeriesBookId || !s.books.includes(state.selectedSeriesBookId)) {
    state.selectedSeriesBookId = s.books[0];
  }

  const ordered = s.books
    .map(id => state.books[id]).filter(Boolean)
    .sort((a, b) => (a.series_index ?? 9999) - (b.series_index ?? 9999));

  /* ---------- MOBILE: two separate views ---------- */
  if (isMobile) {
    if (specificBookId) {
      const sel = state.books[specificBookId];
      if (!sel) { app.innerHTML = '<p class="empty-state">Book not found.</p>'; return; }
      const idx = ordered.findIndex(b => b.id === sel.id);
      const prev = idx > 0 ? ordered[idx - 1] : null;
      const next = idx < ordered.length - 1 ? ordered[idx + 1] : null;

      const wrap = document.createElement('div');
      wrap.className = 'm-synopsis-view' + (seriesPink ? ' pink-accent' : '');

      const idxLabel = sel.series_index != null ? `#${sel.series_index}` : '';
      const metaParts = [];
      if (sel.year) metaParts.push(sel.year);
      if (sel.type) metaParts.push(sel.type);
      const tags = (sel.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('');
      const commentHtml = sel.comment && sel.comment.trim()
        ? sel.comment
        : '<p style="color:var(--muted);font-style:italic;margin:0">No synopsis available.</p>';

      wrap.innerHTML = `
        <button class="m-back-btn" id="m-back-to-list">← ${esc(s.name)}</button>
        <div class="m-syn-header">
          ${coverImg(sel, 300, 'm-syn-cover', false)}
          <div class="m-syn-meta">
            <h2>${esc(sel.title)}</h2>
            <div class="m-syn-author">${esc(sel.authors.join(', '))}</div>
            <div class="m-syn-line">
              ${idxLabel ? `<span class="index-badge">${idxLabel}</span>` : ''}
              ${metaParts.length ? `<span>${esc(metaParts.join(' · '))}</span>` : ''}
            </div>
            ${tags ? `<div class="m-syn-tags">${tags}</div>` : ''}
          </div>
        </div>
        <div class="m-syn-nav">
          <button class="nav-btn" data-dir="prev" ${prev ? '' : 'disabled'}>${prev ? '← Previous' : '← Start'}</button>
          <button class="nav-btn" data-dir="next" ${next ? '' : 'disabled'}>${next ? 'Next →' : 'End →'}</button>
        </div>
        <div class="m-syn-label">Synopsis</div>
        <div class="synopsis-content m-synopsis">${commentHtml}</div>
      `;

      const backBtn = wrap.querySelector('#m-back-to-list');
      if (backBtn) backBtn.onclick = () => {
        history.replaceState(null, '', `#/series/${slug}`);
        render();
        window.scrollTo(0, 0);
      };

      const prevBtn = wrap.querySelector('.nav-btn[data-dir="prev"]');
      const nextBtn = wrap.querySelector('.nav-btn[data-dir="next"]');
      if (prev && prevBtn) prevBtn.onclick = () => selectSeriesBook(prev.id);
      if (next && nextBtn) nextBtn.onclick = () => selectSeriesBook(next.id);

      app.appendChild(wrap);

      setBreadcrumb([
        { label: 'Series', href: '#/' },
        { label: s.name, href: `#/series/${s.slug}` },
        { label: sel.title, href: null },
      ]);
      return;
    }

    const listWrap = document.createElement('div');
    listWrap.className = 'm-series-list-view' + (seriesPink ? ' pink-accent' : '');

    const hint = document.createElement('div');
    hint.className = 'm-series-hint';
    hint.textContent = `${s.bookCount} book${s.bookCount > 1 ? 's' : ''} · Tap to read`;
    listWrap.appendChild(hint);

    ordered.forEach(b => {
      const item = document.createElement('div');
      item.className = 'book-item m-book-card';
      item.dataset.bookId = b.id;
      const idxLabel = b.series_index != null ? `#${b.series_index}` : '';
      item.innerHTML = `
        ${coverImg(b, 100, '', true)}
        <div class="info">
          <div class="sbi-index">${idxLabel}</div>
          <div class="sbi-title">${esc(b.title)}</div>
          <div class="sbi-meta">${b.year || ''}${b.type ? ' · ' + esc(b.type) : ''}</div>
        </div>
      `;
      item.onclick = () => {
        history.replaceState(null, '', `#/series/${slug}/${b.id}`);
        render();
        window.scrollTo(0, 0);
      };
      listWrap.appendChild(item);
    });

    app.appendChild(listWrap);

    setBreadcrumb([
      { label: 'Series', href: '#/' },
      { label: s.name, href: null },
    ]);
    return;
  }

  /* ---------- DESKTOP: locked two-pane ---------- */
  const layout = document.createElement('div');
  layout.className = 'series-detail-layout' + (seriesPink ? ' pink-accent' : '');

  const listEl = document.createElement('div');
  listEl.className = 'series-list';
  ordered.forEach(b => {
    const item = document.createElement('div');
    item.className = 'book-item' + (b.id === state.selectedSeriesBookId ? ' selected' : '');
    item.dataset.bookId = b.id;
    const idxLabel = b.series_index != null ? `#${b.series_index}` : '';
    item.innerHTML = `
      ${coverImg(b, 100, '', true)}
      <div class="info">
        <div class="sbi-index">${idxLabel}</div>
        <div class="sbi-title">${esc(b.title)}</div>
        <div class="sbi-meta">${b.year || ''}${b.type ? ' · ' + esc(b.type) : ''}</div>
      </div>
    `;
    item.onclick = () => selectSeriesBook(b.id);
    listEl.appendChild(item);
  });
  layout.appendChild(listEl);

  const sel = state.books[state.selectedSeriesBookId];
  if (!sel) { app.innerHTML = '<p class="empty-state">Book not found.</p>'; return; }

  const right = buildSeriesRightContent(s, ordered, sel);
  layout.appendChild(right);
  app.appendChild(layout);

  setBreadcrumb([
    { label: 'Series', href: '#/' },
    { label: s.name, href: `#/series/${s.slug}` },
    { label: sel.title, href: null },
  ]);
}

/* ============ Standalones ============ */
function renderStandalones(app) {
  const list = getFilteredSortedStandalones();
  const grid = document.createElement('div');
  grid.className = 'grid';
  list.forEach((b, i) => grid.appendChild(renderBookCard(b, i)));
  app.appendChild(grid);

  if (!list.length) {
    const e = document.createElement('p');
    e.className = 'empty-state';
    e.textContent = 'No standalones match your filters.';
    app.appendChild(e);
  }
}

function renderStandaloneDetail(app, id) {
  const b = state.books[id];
  if (!b) { app.innerHTML = '<p class="empty-state">Book not found.</p>'; return; }

  const isPink = b.accent === 'pinkgold';
  const layout = document.createElement('div');
  layout.className = 'detail-layout' + (isPink ? ' pink-accent' : '');
  const metaParts = [];
  if (b.year) metaParts.push(b.year);
  if (b.type) metaParts.push(b.type);
  const tags = (b.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('');
  const commentHtml = b.comment && b.comment.trim()
    ? b.comment
    : '<p style="color:var(--muted);font-style:italic;margin:0">No synopsis available.</p>';

  layout.innerHTML = `
    <div class="detail-left">
      ${coverImg(b, 300, 'detail-cover', false)}
      <h2>${esc(b.title)}</h2>
      <div class="meta">
        <div>${esc((b.authors || []).join(', '))}</div>
        ${metaParts.length ? `<div>${esc(metaParts.join(' · '))}</div>` : ''}
        ${tags ? `<div style="margin-top:6px">${tags}</div>` : ''}
      </div>
    </div>
    <div class="detail-right">
      <h3 class="section">Synopsis</h3>
      <div class="synopsis-content">${commentHtml}</div>
    </div>
  `;
  app.appendChild(layout);

  setBreadcrumb([
    { label: 'Standalones', href: '#/standalones' },
    { label: b.title, href: null },
  ]);
}

/* ============ Authors ============ */
function renderAuthors(app) {
  const list = document.createElement('div');
  state.authors.forEach(a => {
    const row = document.createElement('div');
    row.className = 'author-row';
    row.innerHTML = `<a href="#/author/${a.slug}">${esc(a.name)}</a><span class="count">${a.bookCount} book${a.bookCount === 1 ? '' : 's'} · ${a.series.length} series</span>`;
    list.appendChild(row);
  });
  app.appendChild(list);
}

function renderAuthorDetail(app, slug) {
  const a = state.authors.find(x => x.slug === slug);
  if (!a) { app.innerHTML = '<p class="empty-state">Author not found.</p>'; return; }

  if (a.series.length) {
    const st = document.createElement('div');
    st.className = 'section-title'; st.textContent = 'Series';
    app.appendChild(st);
    const g = document.createElement('div'); g.className = 'grid';
    a.series.forEach(slugS => {
      const s = state.series.find(x => x.slug === slugS);
      if (s) g.appendChild(renderSeriesCard(s));
    });
    app.appendChild(g);
  }

  const seriesBookIds = new Set();
  state.series.forEach(s => s.books.forEach(id => seriesBookIds.add(id)));
  const sa = a.books.filter(id => !seriesBookIds.has(id));

  if (sa.length) {
    const st = document.createElement('div');
    st.className = 'section-title'; st.textContent = 'Standalones';
    app.appendChild(st);
    const g = document.createElement('div'); g.className = 'grid';
    sa.forEach((id, i) => {
      const b = state.books[id];
      if (b) g.appendChild(renderBookCard(b, i));
    });
    app.appendChild(g);
  }

  setBreadcrumb([
    { label: 'Authors', href: '#/authors' },
    { label: a.name, href: null },
  ]);
}

/* ============ Tags ============ */
function renderTags(app) {
  const keys = Object.keys(state.tags);
  if (!keys.length) {
    const e = document.createElement('p');
    e.className = 'empty-state';
    e.innerHTML = 'No tags in your library yet.<br><small>Add tags in Calibre and they’ll appear here after the next export.</small>';
    app.appendChild(e);
    return;
  }

  const sorted = keys
    .map(k => ({ key: k, ...state.tags[k] }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const cloud = document.createElement('div');
  cloud.className = 'tag-cloud';
  sorted.forEach(t => {
    const chip = document.createElement('span');
    chip.className = 'tag-chip';
    chip.innerHTML = `${esc(t.name)}<span class="tag-count">${t.count}</span>`;
    chip.onclick = () => { location.hash = `#/tags/${slugify(t.key)}`; };
    cloud.appendChild(chip);
  });
  app.appendChild(cloud);
}

function renderTagDetail(app, tagSlug) {
  const key = state.tagSlugs[tagSlug];
  if (!key || !state.tags[key]) {
    app.innerHTML = '<p class="empty-state">Tag not found.</p>';
    return;
  }
  const tag = state.tags[key];

  const seriesSet = new Map();
  tag.books.forEach(id => {
    const sSlug = state.bookToSeriesSlug[id];
    if (sSlug && !seriesSet.has(sSlug)) {
      const s = state.series.find(x => x.slug === sSlug);
      if (s) seriesSet.set(sSlug, s);
    }
  });

  const standaloneBooks = tag.books
    .map(id => state.books[id])
    .filter(b => b && !state.bookToSeriesSlug[b.id]);

  if (seriesSet.size) {
    const st = document.createElement('div');
    st.className = 'section-title';
    st.textContent = `Series containing “${tag.name}”`;
    app.appendChild(st);
    const g = document.createElement('div'); g.className = 'grid';
    [...seriesSet.values()].forEach(s => g.appendChild(renderSeriesCard(s)));
    app.appendChild(g);
  }

  if (standaloneBooks.length) {
    const st = document.createElement('div');
    st.className = 'section-title';
    st.textContent = `Standalones tagged “${tag.name}”`;
    app.appendChild(st);
    const g = document.createElement('div'); g.className = 'grid';
    standaloneBooks.forEach((b, i) => g.appendChild(renderBookCard(b, i)));
    app.appendChild(g);
  }

  if (!seriesSet.size && !standaloneBooks.length) {
    const e = document.createElement('p');
    e.className = 'empty-state';
    e.textContent = 'No series or standalones with this tag.';
    app.appendChild(e);
  }

  setBreadcrumb([
    { label: 'Tags', href: '#/tags' },
    { label: tag.name, href: null },
  ]);
}

/* ============ Hall of Fame ============ */
function renderHallOfFame(app) {
  const entries = (state.overrides && state.overrides.hall_of_fame) || [];
  if (!entries.length) {
    const e = document.createElement('p');
    e.className = 'empty-state';
    e.innerHTML = 'Hall of Fame is empty.<br><small>Add entries to <code>overrides.json</code> under <code>hall_of_fame</code> and reload.</small>';
    app.appendChild(e);
    return;
  }

  const grid = document.createElement('div');
  grid.className = 'hall-grid';
  const missing = [];

  entries.forEach((entry, i) => {
    let item = null;
    if (entry.kind === 'series') {
      const s = state.series.find(x => x.slug === entry.slug);
      if (!s) {
        console.warn(`Hall of Fame: series slug "${entry.slug}" not found.`);
        missing.push(`series "${entry.slug}"`);
        return;
      }
      const sPink = getSeriesAccent(s) === 'pinkgold';
      item = document.createElement('div');
      item.className = 'hall-item' + (sPink ? ' pink-accent' : '');
      item.innerHTML = `
        <div class="hall-rank">${i + 1}</div>
        ${renderSeriesMosaic(s)}
        <div class="title">${esc(s.name)}</div>
        <div class="sub">${esc(s.authors.join(', '))} · ${s.bookCount} book${s.bookCount > 1 ? 's' : ''}</div>
        ${entry.note ? `<div class="hall-note">${esc(entry.note)}</div>` : ''}
      `;
      item.onclick = () => { location.hash = `#/series/${s.slug}`; };
      item.style.cursor = 'pointer';
    } else if (entry.kind === 'book') {
      const b = state.books[entry.id];
      if (!b) {
        console.warn(`Hall of Fame: book id "${entry.id}" not found.`);
        missing.push(`book "${entry.id}"`);
        return;
      }
      const seriesSlug = state.bookToSeriesSlug[b.id];
      const parentSeries = seriesSlug ? state.series.find(x => x.slug === seriesSlug) : null;
      const bPink = b.accent === 'pinkgold' || (parentSeries && getSeriesAccent(parentSeries) === 'pinkgold');
      item = document.createElement('div');
      item.className = 'hall-item' + (bPink ? ' pink-accent' : '');
      item.innerHTML = `
        <div class="hall-rank">${i + 1}</div>
        <div class="cover-stack">${coverImg(b, 300, 'front', false)}</div>
        <div class="title">${esc(b.title)}</div>
        <div class="sub">${esc((b.authors || []).join(', '))}</div>
        ${entry.note ? `<div class="hall-note">${esc(entry.note)}</div>` : ''}
      `;
      item.style.cursor = 'pointer';
      item.onclick = () => {
        if (seriesSlug) location.hash = `#/series/${seriesSlug}/${b.id}`;
        else location.hash = `#/standalone/${b.id}`;
      };
    }
    if (item) grid.appendChild(item);
  });

  app.appendChild(grid);

  if (missing.length) {
    const w = document.createElement('p');
    w.style.color = 'var(--muted)';
    w.style.fontSize = '12px';
    w.style.marginTop = '18px';
    w.style.textAlign = 'center';
    w.textContent = `Could not resolve: ${missing.join(', ')} — check overrides.json`;
    app.appendChild(w);
  }
}

/* ============ Stats ============ */
function renderStats(app) {
  const grid = document.createElement('div');
  grid.className = 'stats-grid';
  const items = [
    ['Total books', state.stats.totalBooks],
    ['Series', state.stats.totalSeries],
    ['Standalones', state.stats.totalStandalones],
    ['Complete series', state.stats.completeSeries],
    ['Series with gaps', state.stats.seriesWithGaps],
  ];
  items.forEach(([l, n]) => {
    const d = document.createElement('div');
    d.className = 'stat';
    d.innerHTML = `<div class="n">${n ?? 0}</div><div class="l">${l}</div>`;
    grid.appendChild(d);
  });
  app.appendChild(grid);

  const note = document.createElement('p');
  note.className = 'stats-note';
  note.textContent = `Generated: ${state.stats.generatedAt || ''}`;
  app.appendChild(note);
}

/* ============ Cover wall ============ */
function renderWall(app) {
  const standaloneBooks = state.standalones.slice();
  const seriesBooks = [];
  state.series.forEach(s => {
    const seriesPink = getSeriesAccent(s) === 'pinkgold';
    s.books.forEach(id => {
      const b = state.books[id];
      if (b) seriesBooks.push({ book: b, seriesSlug: s.slug, seriesPink });
    });
  });

  if (standaloneBooks.length) {
    const h = document.createElement('div');
    h.className = 'section-title';
    h.textContent = `Standalones (${standaloneBooks.length})`;
    app.appendChild(h);

    const wall = document.createElement('div');
    wall.className = 'wall';
    standaloneBooks.forEach(b => {
      const isPink = b.accent === 'pinkgold';
      const wrap = document.createElement('div');
      wrap.className = 'wall-item' + (isPink ? ' accent-pinkgold pink-accent' : (b.accent ? ` accent-${b.accent}` : ''));
      wrap.innerHTML = `
        <img loading="lazy" decoding="async" src="${coverUrl(b, 100)}" alt="${esc(b.title)}" draggable="false">
        <div class="wall-title">${esc(b.title)}</div>
      `;
      wrap.onclick = () => { location.hash = `#/standalone/${b.id}`; };
      wall.appendChild(wrap);
    });
    app.appendChild(wall);
  }

  if (seriesBooks.length) {
    const h = document.createElement('div');
    h.className = 'section-title';
    h.textContent = `Series (${seriesBooks.length} books)`;
    app.appendChild(h);

    const wall = document.createElement('div');
    wall.className = 'wall';
    seriesBooks.forEach(({ book, seriesSlug, seriesPink }) => {
      const isPink = seriesPink || book.accent === 'pinkgold';
      const wrap = document.createElement('div');
      wrap.className = 'wall-item' + (isPink ? ' accent-pinkgold pink-accent' : (book.accent ? ` accent-${book.accent}` : ''));
      wrap.innerHTML = `
        <img loading="lazy" decoding="async" src="${coverUrl(book, 100)}" alt="${esc(book.title)}" draggable="false">
        <div class="wall-title">${esc(book.title)}</div>
      `;
      wrap.onclick = () => {
        location.hash = `#/series/${seriesSlug}/${book.id}`;
      };
      wall.appendChild(wrap);
    });
    app.appendChild(wall);
  }

  if (!standaloneBooks.length && !seriesBooks.length) {
    const e = document.createElement('p');
    e.className = 'empty-state';
    e.textContent = 'No books to display.';
    app.appendChild(e);
  }
}

/* ============ Render / router ============ */
function getVisibleSearchResults() {
  const fs = getActiveFilterState();
  let seriesList = fs.kind === 'standalones' ? [] : getFilteredSortedSeries();
  let standaloneList = fs.kind === 'series' ? [] : getFilteredSortedStandalones();
  if (fs.status !== 'any') standaloneList = [];
  return { seriesList, standaloneList };
}

function renderSearchResults(app) {
  const { seriesList, standaloneList } = getVisibleSearchResults();

  if (seriesList.length) {
    const h = document.createElement('div');
    h.className = 'section-title';
    h.textContent = `Series (${seriesList.length})`;
    app.appendChild(h);
    const g = document.createElement('div');
    g.className = 'grid';
    seriesList.forEach((s, i) => g.appendChild(renderSeriesCard(s, i)));
    app.appendChild(g);
  }

  if (standaloneList.length) {
    const h = document.createElement('div');
    h.className = 'section-title';
    h.textContent = `Standalones (${standaloneList.length})`;
    app.appendChild(h);
    const g = document.createElement('div');
    g.className = 'grid';
    standaloneList.forEach((b, i) => g.appendChild(renderBookCard(b, i)));
    app.appendChild(g);
  }

  if (!seriesList.length && !standaloneList.length) {
    const e = document.createElement('p');
    e.className = 'empty-state';
    e.textContent = 'No series or books match your search/filters.';
    app.appendChild(e);
  }
}

function renderView() {
  hidePreview();
  const { parts, tab } = parseRoute();
  const app = document.getElementById('app');
  const headerEl = document.querySelector('header');
  if (headerEl) headerEl.classList.remove('mobile-hidden');
  updateMobileFilterIndicator();

  const isSeriesDetail = tab === 'series' && !!parts[1];
  const isReadingDetail = (tab === 'series' && !!parts[1])
    || (tab === 'standalone' && !!parts[1]);
  document.documentElement.classList.toggle('series-detail-active', isSeriesDetail);
  document.body.classList.toggle('series-detail-active', isSeriesDetail);
  document.body.classList.toggle('reading-detail', isReadingDetail);

  const isDetail = isReadingDetail
    || (tab === 'author' && !!parts[1])
    || (tab === 'tags' && !!parts[1]);

  const wasDetail = state._lastIsDetail;
  state._lastIsDetail = isDetail;
  state._lastTab = tab;

  if (isDetail && !wasDetail && headerEl) {
    headerEl.classList.remove('filters-open', 'search-open');
  }

  app.innerHTML = '';

  document.body.classList.toggle('detail-active', isDetail);
  document.getElementById('list-toolbar').style.display = isDetail ? 'none' : '';
  document.getElementById('detail-toolbar').style.display = isDetail ? '' : 'none';

  const tabMap = {
    series: 'series',
    standalones: 'standalones',
    standalone: 'standalones',
    author: 'authors',
    authors: 'authors',
    tags: 'tags',
    hall: 'hall',
    wall: 'wall',
    stats: 'stats',
  };
  const activeTab = tabMap[tab] || tab;
  document.querySelectorAll('.tabs a').forEach(a =>
    a.classList.toggle('active', a.dataset.tab === activeTab));

  if (hasActiveFilters() && !isReadingDetail) {
    renderSearchResults(app);
    return;
  }

  if (tab === 'series' && parts[1]) return renderSeriesDetail(app, parts[1], parts[2]);
  if (tab === 'series' || !tab) return renderSeriesList(app);
  if (tab === 'standalones') return renderStandalones(app);
  if (tab === 'standalone' && parts[1]) return renderStandaloneDetail(app, parts[1]);
  if (tab === 'authors') return renderAuthors(app);
  if (tab === 'author' && parts[1]) return renderAuthorDetail(app, parts[1]);
  if (tab === 'tags' && parts[1]) return renderTagDetail(app, parts[1]);
  if (tab === 'tags') return renderTags(app);
  if (tab === 'hall') return renderHallOfFame(app);
  if (tab === 'stats') return renderStats(app);
  if (tab === 'wall') return renderWall(app);

  app.innerHTML = '<p class="empty-state">Not found.</p>';
}

/* ---------- FLIP + live render wrapper ---------- */
function captureCardRects() {
  const map = new Map();
  const app = document.getElementById('app');
  if (!app) return map;
  app.querySelectorAll('[data-card-key]').forEach(el => {
    const key = el.dataset.cardKey;
    if (!map.has(key)) map.set(key, el.getBoundingClientRect());
  });
  return map;
}

function animateCardFlip(oldRects) {
  const app = document.getElementById('app');
  if (!app) return;
  const moved = [];

  app.querySelectorAll('[data-card-key]').forEach(el => {
    const old = oldRects.get(el.dataset.cardKey);
    if (!old) return; // new card: gets live fade animation
    el.classList.add('flip-moving');

    const now = el.getBoundingClientRect();
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;

    el.style.transform = `translate(${dx}px, ${dy}px)`;
    el.style.transition = 'none';
    moved.push(el);
  });

  if (!moved.length) return;
  void app.offsetWidth;

  requestAnimationFrame(() => {
    moved.forEach(el => {
      el.style.transition = 'transform .42s cubic-bezier(.22, 1, .36, 1)';
      el.style.transform = '';
    });
  });

  setTimeout(() => {
    moved.forEach(el => {
      el.style.transition = '';
      el.style.transform = '';
    });
  }, 500);
}

function render() {
  const hash = location.hash || '#/';
  const isLive = state._lastRenderHash === hash;
  state._lastRenderHash = hash;

  const app = document.getElementById('app');
  if (app) app.classList.toggle('live-view', isLive);

  const oldRects = isLive ? captureCardRects() : null;

  renderView();

  if (isLive && oldRects && oldRects.size) {
    animateCardFlip(oldRects);
  }

  if (app && !isLive) {
    app.classList.remove('view-enter');
    if (state._vtCapturing) {
      // Prevent card entrance animations from being captured invisibly
      app.querySelectorAll('.card').forEach(el => { el.style.animation = 'none'; });
    } else {
      void app.offsetWidth;
      app.classList.add('view-enter');
    }
  }

  if (document.body.classList.contains('m-sheet-open')) {
    updateMobileSheetHeight();
  }
}

function renderRoute() {
  const run = () => {
    window.scrollTo(0, 0);
    render();
  };
  const canVT = typeof document.startViewTransition === 'function' && !prefersReducedMotion();
  if (!canVT) { run(); return; }

  document.startViewTransition(() => {
    state._vtCapturing = true;
    try { run(); }
    finally { state._vtCapturing = false; }
  });
}

/* ============ Mobile unified filter sheet ============ */
let _mSheetBuilt = false;
let _mTagDrawerMode = null;

function ensureMobileSheet() {
  if (_mSheetBuilt) return;

  const backdrop = document.createElement('div');
  backdrop.id = 'mobile-sheet-backdrop';
  backdrop.className = 'm-sheet-backdrop hidden';
  document.body.appendChild(backdrop);

  const sheet = document.createElement('div');
  sheet.id = 'mobile-filter-sheet';
  sheet.className = 'm-filter-sheet hidden';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', 'Search and filters');
  sheet.innerHTML = `
    <div class="m-sheet-topbar">
      <div class="m-sheet-search-row">
        <span class="m-sheet-search-icon">🔍</span>
        <input id="m-sheet-search" type="search" placeholder="Search title, series, author, tag…" autocomplete="off">
      </div>
      <div class="m-sheet-actions-row">
        <span id="m-sheet-count" class="m-sheet-count">0 series · 0 books</span>
        <div class="m-sheet-btns">
          <button type="button" id="m-sheet-clear" class="m-sheet-btn m-sheet-clear">Clear</button>
          <button type="button" id="m-sheet-done" class="m-sheet-btn m-sheet-done">Done</button>
        </div>
      </div>
      <div class="m-sheet-more-row">
        <button type="button" id="m-more-options-btn" class="m-more-options-btn" aria-expanded="false">
          <span id="m-more-options-label">More options</span>
          <span class="m-more-arrow">▼</span>
        </button>
      </div>
    </div>
    <div class="m-sheet-body">
      <div class="m-dots-divider" aria-hidden="true"></div>
      <div class="m-filter-grid">
        <div class="m-field">
          <label class="m-label">Format</label>
          <div class="m-chip-row" id="m-kind-chips">
            <button type="button" class="m-chip active" data-kind="all">All</button>
            <button type="button" class="m-chip" data-kind="series">Series</button>
            <button type="button" class="m-chip" data-kind="standalones">Standalones</button>
          </div>
        </div>
        <div class="m-field">
          <label class="m-label">Type</label>
          <select id="m-type" class="m-select">
            <option value="">All types</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-label">Series status</label>
          <select id="m-status" class="m-select">
            <option value="any">* Any</option>
            <option value="complete">Complete</option>
            <option value="gaps">Has gaps</option>
            <option value="incomplete">Incomplete / Ongoing</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-label">Author</label>
          <select id="m-author" class="m-select">
            <option value="">All authors</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-label">Tags</label>
          <button type="button" id="m-include-tags-btn" class="m-select m-select-btn">
            <span class="m-select-text">Any tag</span>
            <span class="m-chevron">⌄</span>
          </button>
        </div>
        <div class="m-field">
          <label class="m-label m-label-exclude">Exclude tags</label>
          <button type="button" id="m-exclude-tags-btn" class="m-select m-select-btn">
            <span class="m-select-text">Any tag</span>
            <span class="m-chevron">⌄</span>
          </button>
        </div>
        <div class="m-tag-drawer hidden" id="m-tag-drawer">
          <div class="m-tag-drawer-head">
            <span id="m-tag-drawer-title">Select tags</span>
            <button type="button" id="m-tag-drawer-close" class="m-tag-drawer-clear">Done</button>
          </div>
          <div id="m-tag-cloud" class="m-tag-cloud"></div>
        </div>
        <div class="m-field">
          <label class="m-label">Sort results</label>
          <select id="m-sort" class="m-select">
            <option value="name-asc">Name (A–Z)</option>
            <option value="name-desc">Name (Z–A)</option>
            <option value="author-asc">Author (A–Z)</option>
            <option value="author-desc">Author (Z–A)</option>
            <option value="year-desc">Newest first</option>
            <option value="year-asc">Oldest first</option>
            <option value="count-desc">Most books</option>
            <option value="count-asc">Fewest books</option>
            <option value="type-asc">Type</option>
          </select>
        </div>
        <div class="m-field">
          <label class="m-label">Sort direction</label>
          <div class="m-chip-row" id="m-sort-dir-chips">
            <button type="button" class="m-chip active" data-dir="asc">Ascending ↑</button>
            <button type="button" class="m-chip" data-dir="desc">Descending ↓</button>
          </div>
        </div>
        <div class="m-field m-field-span2">
          <label class="m-label">Year of release <span class="m-info" title="Filter by earliest publication year">ⓘ</span></label>
          <div class="m-range-row">
            <input id="m-year-from" class="m-input" type="number" inputmode="numeric" placeholder="From: e.g. 2007" min="1900" max="2100">
            <span class="m-range-dash"></span>
            <input id="m-year-to" class="m-input" type="number" inputmode="numeric" placeholder="To: e.g. 2026" min="1900" max="2100">
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(sheet);
  _mSheetBuilt = true;

  // Populate selects from desktop filters
  const mAuthor = document.getElementById('m-author');
  const deskAuthor = document.getElementById('filter-author');
  if (mAuthor && deskAuthor) {
    mAuthor.innerHTML = '';
    [...deskAuthor.options].forEach(opt => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.textContent;
      mAuthor.appendChild(o);
    });
  }
  const mType = document.getElementById('m-type');
  const deskType = document.getElementById('filter-type');
  if (mType && deskType) {
    mType.innerHTML = '';
    [...deskType.options].forEach(opt => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.textContent;
      mType.appendChild(o);
    });
  }

  // Debounced mobile search input
  const searchInput = document.getElementById('m-sheet-search');
  const debouncedSheetSearch = debounce(() => {
    const desk = document.getElementById('search');
    if (desk && desk.value !== searchInput.value) desk.value = searchInput.value;
    render();
    updateMobileCounts();
  }, 140);
  searchInput.addEventListener('input', () => {
    const desk = document.getElementById('search');
    if (desk) desk.value = searchInput.value;
    debouncedSheetSearch();
  });

  document.getElementById('m-sheet-clear').onclick = clearAllFilters;
  document.getElementById('m-sheet-done').onclick = () => closeMobileSheet(hasActiveFilters());

  document.querySelectorAll('#m-kind-chips .m-chip').forEach(btn => {
    btn.onclick = () => {
      state.mobileFilters.kind = btn.dataset.kind;
      document.querySelectorAll('#m-kind-chips .m-chip').forEach(b => b.classList.toggle('active', b === btn));
      render();
      updateMobileCounts();
    };
  });

  document.getElementById('m-status').addEventListener('change', (e) => {
    state.mobileFilters.status = e.target.value;
    render();
    updateMobileCounts();
  });

  mType.addEventListener('change', (e) => {
    document.getElementById('filter-type').value = e.target.value;
    render();
    updateMobileCounts();
  });

  mAuthor.addEventListener('change', (e) => {
    document.getElementById('filter-author').value = e.target.value;
    render();
    updateMobileCounts();
  });

  document.getElementById('m-sort').addEventListener('change', (e) => {
    const [key, dir] = e.target.value.split('-');
    state.mobileFilters.sortKey = key;
    state.mobileFilters.sortDir = dir;
    document.getElementById('sort').value = key;
    state.sortDir = dir;
    const sd = document.getElementById('sort-dir');
    if (sd) sd.textContent = dir === 'asc' ? '↑' : '↓';
    updateMobileSortDirChips();
    render();
    updateMobileCounts();
  });

  document.querySelectorAll('#m-sort-dir-chips .m-chip').forEach(btn => {
    btn.onclick = () => {
      state.mobileFilters.sortDir = btn.dataset.dir;
      state.sortDir = btn.dataset.dir;
      const sd = document.getElementById('sort-dir');
      if (sd) sd.textContent = btn.dataset.dir === 'asc' ? '↑' : '↓';
      updateMobileSortDirChips();
      syncMobileSortSelect();
      render();
      updateMobileCounts();
    };
  });

  ['m-year-from', 'm-year-to'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      state.mobileFilters.yearFrom = document.getElementById('m-year-from').value.trim();
      state.mobileFilters.yearTo = document.getElementById('m-year-to').value.trim();
      const dy = document.getElementById('filter-year');
      if (dy) dy.value = '';
      render();
      updateMobileCounts();
    });
  });

  const incBtn = document.getElementById('m-include-tags-btn');
  const excBtn = document.getElementById('m-exclude-tags-btn');
  incBtn.onclick = () => {
    _mTagDrawerMode = _mTagDrawerMode === 'include' ? null : 'include';
    renderMobileTagDrawer();
    const d = document.getElementById('m-tag-drawer');
    if (_mTagDrawerMode && d) setTimeout(() => d.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  };
  excBtn.onclick = () => {
    _mTagDrawerMode = _mTagDrawerMode === 'exclude' ? null : 'exclude';
    renderMobileTagDrawer();
    const d = document.getElementById('m-tag-drawer');
    if (_mTagDrawerMode && d) setTimeout(() => d.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  };
  document.getElementById('m-tag-drawer-close').onclick = () => {
    _mTagDrawerMode = null;
    renderMobileTagDrawer();
  };
  document.getElementById('m-more-options-btn').onclick = () => {
    const sheetEl = document.getElementById('mobile-filter-sheet');
    if (!sheetEl) return;
    setMobileAdvanced(!sheetEl.classList.contains('advanced-open'));
  };
  backdrop.addEventListener('click', () => {
    const sheetEl = document.getElementById('mobile-filter-sheet');
    if (sheetEl && sheetEl.classList.contains('advanced-open')) {
      setMobileAdvanced(false);
    } else {
      closeMobileSheet(false);
    }
  });
}

function updateMobileSortDirChips() {
  const dir = state.mobileFilters.sortDir || 'asc';
  document.querySelectorAll('#m-sort-dir-chips .m-chip').forEach(b => {
    b.classList.toggle('active', b.dataset.dir === dir);
  });
}

function syncMobileSortSelect() {
  const sel = document.getElementById('m-sort');
  if (!sel) return;
  const val = `${state.mobileFilters.sortKey || 'name'}-${state.mobileFilters.sortDir || 'asc'}`;
  if ([...sel.options].some(o => o.value === val)) {
    sel.value = val;
  }
  updateMobileSortDirChips();
}

function updateMobileTagButtons() {
  const incEl = document.querySelector('#m-include-tags-btn .m-select-text');
  const excEl = document.querySelector('#m-exclude-tags-btn .m-select-text');
  if (!incEl || !excEl) return;
  const fmt = (arr) => {
    if (!arr || !arr.length) return 'Any tag';
    if (arr.length === 1) return state.tags[arr[0]]?.name || arr[0];
    return `${arr.length} selected`;
  };
  incEl.textContent = fmt(state.mobileFilters.includeTags);
  excEl.textContent = fmt(state.mobileFilters.excludeTags);
}

function renderMobileTagDrawer() {
  const drawer = document.getElementById('m-tag-drawer');
  const cloud = document.getElementById('m-tag-cloud');
  const title = document.getElementById('m-tag-drawer-title');
  if (!drawer || !cloud || !title) return;
  if (!_mTagDrawerMode) {
    drawer.classList.add('hidden');
    return;
  }
  drawer.classList.remove('hidden');
  title.textContent = _mTagDrawerMode === 'include' ? 'Include tags' : 'Exclude tags';

  const keys = Object.keys(state.tags || {}).sort((a, b) => {
    const ca = state.tags[a].count || 0;
    const cb = state.tags[b].count || 0;
    if (cb !== ca) return cb - ca;
    return (state.tags[a].name || a).localeCompare(state.tags[b].name || b);
  });

  cloud.innerHTML = '';
  if (!keys.length) {
    cloud.innerHTML = '<span style="color:var(--muted);font-size:12px">No tags available.</span>';
    return;
  }
  const activeArr = _mTagDrawerMode === 'include'
    ? state.mobileFilters.includeTags
    : state.mobileFilters.excludeTags;

  keys.forEach(k => {
    const t = state.tags[k];
    const btn = document.createElement('button');
    btn.type = 'button';
    const active = activeArr.includes(k);
    btn.className = 'm-tag-pill' +
      (active ? (_mTagDrawerMode === 'include' ? ' active-include' : ' active-exclude') : '');
    btn.innerHTML = `${esc(t.name)}<span class="m-tag-cnt">${t.count}</span>`;
    btn.onclick = () => {
      const arr = _mTagDrawerMode === 'include'
        ? state.mobileFilters.includeTags
        : state.mobileFilters.excludeTags;
      const other = _mTagDrawerMode === 'include'
        ? state.mobileFilters.excludeTags
        : state.mobileFilters.includeTags;
      const idx = arr.indexOf(k);
      if (idx >= 0) arr.splice(idx, 1);
      else {
        arr.push(k);
        const oi = other.indexOf(k);
        if (oi >= 0) other.splice(oi, 1);
      }
      renderMobileTagDrawer();
      updateMobileTagButtons();
      render();
      updateMobileCounts();
    };
    cloud.appendChild(btn);
  });
}

function syncMobileSheetFromState() {
  if (!_mSheetBuilt) return;
  const deskSearch = document.getElementById('search');
  const mSearch = document.getElementById('m-sheet-search');
  if (deskSearch && mSearch) mSearch.value = deskSearch.value;

  const deskAuthor = document.getElementById('filter-author');
  const mAuthor = document.getElementById('m-author');
  if (deskAuthor && mAuthor) mAuthor.value = deskAuthor.value;

  const deskType = document.getElementById('filter-type');
  const mType = document.getElementById('m-type');
  if (deskType && mType) mType.value = deskType.value;

  document.querySelectorAll('#m-kind-chips .m-chip').forEach(b => {
    b.classList.toggle('active', b.dataset.kind === (state.mobileFilters.kind || 'all'));
  });

  const statusEl = document.getElementById('m-status');
  if (statusEl) statusEl.value = state.mobileFilters.status || 'any';

  const yf = document.getElementById('m-year-from');
  const yt = document.getElementById('m-year-to');
  if (yf) yf.value = state.mobileFilters.yearFrom || '';
  if (yt) yt.value = state.mobileFilters.yearTo || '';

  syncMobileSortSelect();
  updateMobileTagButtons();
  renderMobileTagDrawer();
}

function updateMobileCounts() {
  if (!_mSheetBuilt) return;
  const el = document.getElementById('m-sheet-count');
  if (!el) return;
  const { seriesList, standaloneList } = getVisibleSearchResults();
  el.textContent = `${seriesList.length} series · ${standaloneList.length} book${standaloneList.length === 1 ? '' : 's'}`;
  updateMobileMoreLabel();
  updateMobileSheetHeight();
}

function updateMobileFilterIndicator() {
  const btn = document.getElementById('mobile-search-btn');
  if (!btn) return;
  btn.classList.toggle('has-filters', hasActiveFilters());
  updateMobileCounts();
}

function clearAllFilters() {
  const s = document.getElementById('search');
  if (s) s.value = '';
  const a = document.getElementById('filter-author');
  if (a) a.value = '';
  const t = document.getElementById('filter-type');
  if (t) t.value = '';
  const y = document.getElementById('filter-year');
  if (y) y.value = '';
  const sort = document.getElementById('sort');
  if (sort) sort.value = 'name';
  state.sortDir = 'asc';
  const sd = document.getElementById('sort-dir');
  if (sd) sd.textContent = '↑';

  state.mobileFilters.kind = 'all';
  state.mobileFilters.status = 'any';
  state.mobileFilters.includeTags = [];
  state.mobileFilters.excludeTags = [];
  state.mobileFilters.yearFrom = '';
  state.mobileFilters.yearTo = '';
  state.mobileFilters.sortKey = 'name';
  state.mobileFilters.sortDir = 'asc';

  _mTagDrawerMode = null;
  syncMobileSheetFromState();
  render();
  updateMobileCounts();
  updateMobileFilterIndicator();
}

function hasAdvancedMobileFilters() {
  const mf = state.mobileFilters || {};
  return !!(
    (mf.kind && mf.kind !== 'all') ||
    (mf.status && mf.status !== 'any') ||
    (mf.includeTags && mf.includeTags.length) ||
    (mf.excludeTags && mf.excludeTags.length) ||
    mf.yearFrom ||
    mf.yearTo ||
    (document.getElementById('filter-type')?.value) ||
    (document.getElementById('filter-author')?.value) ||
    (document.getElementById('filter-year')?.value)
  );
}

function updateMobileMoreLabel() {
  const label = document.getElementById('m-more-options-label');
  const btn = document.getElementById('m-more-options-btn');
  if (!label || !btn) return;
  const active = hasAdvancedMobileFilters();
  const sheet = document.getElementById('mobile-filter-sheet');
  const open = sheet && sheet.classList.contains('advanced-open');
  label.textContent = open
    ? 'Fewer options'
    : (active ? 'More options (active)' : 'More options');
}

function setMobileAdvanced(open) {
  const sheet = document.getElementById('mobile-filter-sheet');
  const backdrop = document.getElementById('mobile-sheet-backdrop');
  const btn = document.getElementById('m-more-options-btn');
  if (!sheet) return;

  sheet.classList.toggle('advanced-open', open);
  document.body.classList.toggle('m-sheet-expanded', open);
  if (backdrop) backdrop.classList.toggle('hidden', !open);
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');

  updateMobileMoreLabel();
  updateMobileSheetHeight();
}

function updateMobileSheetHeight() {
  const sheet = document.getElementById('mobile-filter-sheet');
  if (!sheet || sheet.classList.contains('hidden')) return;
  if (sheet.classList.contains('advanced-open')) return;
  const h = Math.ceil(sheet.getBoundingClientRect().height);
  document.documentElement.style.setProperty('--m-sheet-h', h + 'px');
}

function openMobileSheet(focusSearch = true) {
  ensureMobileSheet();
  syncMobileSheetFromState();

  const backdrop = document.getElementById('mobile-sheet-backdrop');
  const sheet = document.getElementById('mobile-filter-sheet');
  if (sheet) {
    sheet.classList.remove('advanced-open');
    sheet.classList.remove('hidden');
  }
  if (backdrop) backdrop.classList.add('hidden');
  document.body.classList.add('m-sheet-open');
  document.body.classList.remove('m-sheet-expanded');

  const headerEl = document.querySelector('header');
  if (headerEl) headerEl.classList.remove('mobile-hidden');

  setMobileAdvanced(false);
  updateMobileCounts();
  updateMobileSheetHeight();

  if (focusSearch) {
    setTimeout(() => {
      const inp = document.getElementById('m-sheet-search');
      if (inp) inp.focus();
    }, 60);
  }
}

function closeMobileSheet(scrollTop = false) {
  const backdrop = document.getElementById('mobile-sheet-backdrop');
  const sheet = document.getElementById('mobile-filter-sheet');
  if (backdrop) backdrop.classList.add('hidden');
  if (sheet) {
    sheet.classList.add('hidden');
    sheet.classList.remove('advanced-open');
  }
  document.body.classList.remove('m-sheet-open', 'm-sheet-expanded');
  document.documentElement.style.removeProperty('--m-sheet-h');
  _mTagDrawerMode = null;
  renderMobileTagDrawer();
  if (scrollTop) window.scrollTo(0, 0);
  updateMobileFilterIndicator();
}

/* ============ Premium desktop motion helpers ============ */
function wireImageFades(root = document) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('img:not([data-fade-wired])').forEach(img => {
    img.dataset.fadeWired = '1';
    if (img.complete && img.naturalWidth > 0) return;
    img.classList.add('img-pending');
    const done = () => {
      img.classList.remove('img-pending');
      img.classList.add('img-loaded');
      img.addEventListener('animationend', () => {
        img.classList.remove('img-loaded');
      }, { once: true });
    };
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', done, { once: true });
    if (img.complete && img.naturalWidth > 0) done();
  });
}

function initImageFadeObserver() {
  const app = document.getElementById('app');
  if (!app) return;
  wireImageFades(app);
  let raf = null;
  const obs = new MutationObserver(() => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      wireImageFades(app);
    });
  });
  obs.observe(app, { childList: true, subtree: true });
}

function initHeaderScroll() {
  const header = document.querySelector('header');
  if (!header) return;
  let ticking = false;
  const update = () => {
    ticking = false;
    header.classList.toggle('scrolled', window.scrollY > 10);
  };
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }, { passive: true });
  update();
}

function initCoverTilt() {
  if (!window.matchMedia) return;
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  if (prefersReducedMotion()) return;

  let activeStack = null;
  let activeTarget = null;
  let raf = null;
  let lastX = 0;
  let lastY = 0;

  const reset = () => {
    if (activeStack) {
      activeStack.classList.remove('tilting');
      activeStack.style.removeProperty('--tilt-x');
      activeStack.style.removeProperty('--tilt-y');
    }
    activeStack = null;
    activeTarget = null;
  };

  document.addEventListener('mousemove', (e) => {
    const target = e.target && e.target.closest ? e.target.closest('.card, .hall-item') : null;
    const stack = target && target.querySelector('.cover-stack');
    if (!stack || target.classList.contains('flip-moving')) {
      reset();
      return;
    }
    if (activeStack !== stack) reset();
    activeTarget = target;
    activeStack = stack;
    lastX = e.clientX;
    lastY = e.clientY;

    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      if (!activeStack || !activeTarget) return;
      const r = activeTarget.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const px = (lastX - r.left) / r.width - 0.5;
      const py = (lastY - r.top) / r.height - 0.5;
      activeStack.classList.add('tilting');
      activeStack.style.setProperty('--tilt-y', `${(px * 4).toFixed(2)}deg`);
      activeStack.style.setProperty('--tilt-x', `${(-py * 4).toFixed(2)}deg`);
    });
  }, { passive: true });

  document.documentElement.addEventListener('mouseleave', reset);
  window.addEventListener('scroll', reset, { passive: true, capture: true });
  window.addEventListener('hashchange', reset);
  window.addEventListener('resize', reset);
}

function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    const t = e.target;
    const typing = t && (
      t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' ||
      t.tagName === 'SELECT' || t.isContentEditable
    );
    if (typing) return;
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const search = document.getElementById('search');
      if (search && search.offsetParent !== null) {
        e.preventDefault();
        search.focus();
        search.select();
      }
    }
  });
}

function initPremiumMotion() {
  initHeaderScroll();
  initImageFadeObserver();
  initCoverTilt();
  initKeyboardShortcuts();
}

/* ============ Events ============ */
function bindEvents() {
  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) themeBtn.onclick = toggleTheme;

  const mSearchBtn = document.getElementById('mobile-search-btn');
  if (mSearchBtn) {
    mSearchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openMobileSheet(true);
    });
  }

  const sortEl = document.getElementById('sort');
  if (sortEl) {
    sortEl.addEventListener('change', (e) => {
      state.mobileFilters.sortKey = e.target.value;
      syncMobileSortSelect();
      render();
    });
  }

  const sortDirBtn = document.getElementById('sort-dir');
  if (sortDirBtn) {
    sortDirBtn.onclick = () => {
      state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      state.mobileFilters.sortDir = state.sortDir;
      sortDirBtn.textContent = state.sortDir === 'asc' ? '↑' : '↓';
      syncMobileSortSelect();
      render();
    };
  }

  // Debounced desktop search
  const searchEl = document.getElementById('search');
  if (searchEl) {
    const syncMobileSearch = () => {
      const ms = document.getElementById('m-sheet-search');
      if (ms && ms.value !== searchEl.value) ms.value = searchEl.value;
    };
    const debouncedDesktopSearch = debounce(() => {
      syncMobileSearch();
      render();
    }, 140);
    searchEl.addEventListener('input', () => {
      syncMobileSearch();
      debouncedDesktopSearch();
    });
  }

  const authorEl = document.getElementById('filter-author');
  if (authorEl) {
    authorEl.addEventListener('change', (e) => {
      const ma = document.getElementById('m-author');
      if (ma) ma.value = e.target.value;
      render();
    });
  }

  const typeEl = document.getElementById('filter-type');
  if (typeEl) {
    typeEl.addEventListener('change', (e) => {
      const mt = document.getElementById('m-type');
      if (mt) mt.value = e.target.value;
      render();
    });
  }

  const yearEl = document.getElementById('filter-year');
  if (yearEl) {
    yearEl.addEventListener('change', () => {
      if (yearEl.value) {
        state.mobileFilters.yearFrom = '';
        state.mobileFilters.yearTo = '';
        const yf = document.getElementById('m-year-from');
        const yt = document.getElementById('m-year-to');
        if (yf) yf.value = '';
        if (yt) yt.value = '';
      }
      render();
    });
  }

  window.addEventListener('hashchange', () => {
    closeMobileSheet(false);
    const h = document.querySelector('header');
    if (h) h.classList.remove('mobile-hidden');
    renderRoute();
  });

  window.addEventListener('scroll', hidePreview, true);
  window.addEventListener('resize', () => {
    hidePreview();
    updateMobileSheetHeight();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const sheet = document.getElementById('mobile-filter-sheet');
    if (!sheet || sheet.classList.contains('hidden')) return;
    if (sheet.classList.contains('advanced-open')) {
      setMobileAdvanced(false);
    } else {
      closeMobileSheet(false);
    }
  });

  // Arrow-key navigation in series detail
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;

    const { parts, tab } = parseRoute();
    if (tab !== 'series' || !parts[1]) return;
    const s = state.series.find(x => x.slug === parts[1]);
    if (!s) return;

    const ordered = s.books
      .map(id => state.books[id]).filter(Boolean)
      .sort((a, b) => (a.series_index ?? 9999) - (b.series_index ?? 9999));
    const idx = ordered.findIndex(b => b.id === state.selectedSeriesBookId);
    if (idx < 0) return;

    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      if (idx > 0) { e.preventDefault(); selectSeriesBook(ordered[idx - 1].id); }
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      if (idx < ordered.length - 1) { e.preventDefault(); selectSeriesBook(ordered[idx + 1].id); }
    }
  });

  const toTop = document.getElementById('to-top');
  if (toTop) {
    toTop.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });
    window.addEventListener('scroll', () => {
      toTop.classList.toggle('visible', window.scrollY > 600);
    }, { passive: true });
  }

  initSSE();

  // Auto-hide header on scroll down (mobile only)
  let lastScrollY = window.scrollY;
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (window.innerWidth > 720) return;
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      if (document.body.classList.contains('m-sheet-open')) {
        ticking = false;
        return;
      }
      const y = window.scrollY;
      const headerEl = document.querySelector('header');
      if (!headerEl) { ticking = false; return; }
      if (y > 120 && y > lastScrollY + 10) {
        headerEl.classList.add('mobile-hidden');
      } else if (y < lastScrollY - 10 || y < 80) {
        headerEl.classList.remove('mobile-hidden');
      }
      lastScrollY = y;
      ticking = false;
    });
  }, { passive: true });
}

function initSSE() {
  if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  const es = new EventSource('/__sse');
  es.addEventListener('progress', (e) => {
    const msg = e.data.replace(/^\[[\d:]+\]\s*/, '');
    setStatus(msg, 'progress', 4000);
  });
  es.addEventListener('export-error', (e) => {
    setStatus(e.data || 'Export failed', 'error', 10000);
  });
  es.addEventListener('reload', () => {
    setStatus('Reloading…', 'progress', 0);
    setTimeout(() => location.reload(), 150);
  });
}

bindEvents();
initPremiumMotion();
boot().catch(err => {
  console.error('Boot failed:', err);
  const app = document.getElementById('app');
  if (app) {
    app.innerHTML = `<p class="empty-state">Could not load library data.<br><small>${esc(err.message)}</small></p>`;
  }
});