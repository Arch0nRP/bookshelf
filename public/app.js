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

function showPreview(html, title, anchorRect) {
  hidePreview();
  previewEl = document.createElement('div');
  previewEl.className = 'card-preview';
  previewEl.innerHTML = `<div class="preview-title">${title}</div><div class="preview-body">${html}</div>`;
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

function attachPreview(card, html, title) {
  const text = stripHtml(html);
  if (!text) return;
  const truncated = text.length > 380 ? text.slice(0, 380) + '…' : text;
  const titleSafe = (title || '').replace(/</g, '&lt;');
  card.addEventListener('mouseenter', () => {
    previewTimer = setTimeout(
      () => showPreview(truncated, titleSafe, card.getBoundingClientRect()),
      400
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

  populateFilters();
  updateThemeToggle();
  render();
}

/* ============ Helpers ============ */
function slugify(s) {
  return String(s)
    .normalize('NFKD')                 // split accented chars into base + mark
    .replace(/[\u0300-\u036f]/g, '')   // drop the accent marks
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
    const letter = (book && book.title ? book.title[0] : '?').toUpperCase();
    return `<div class="cover-placeholder ${classes}" aria-hidden="true">${letter}</div>`;
  }
  return `<img class="${classes}" src="${url}" alt="" ${loading} draggable="false">`;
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
  return {
    key: document.getElementById('sort').value,
    dir: state.sortDir === 'asc' ? 1 : -1,
  };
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

function selectSeriesBook(bookId) {
  const { parts } = parseRoute();
  if (parts[0] !== 'series' || !parts[1]) return;
  const slug = parts[1];
  const isMobile = window.matchMedia('(max-width: 720px)').matches;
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

/* ============ Theme ============ */
function updateThemeToggle() {
  const btn = document.getElementById('theme-toggle');
  btn.textContent = state.theme === 'dark' ? '☀️' : '🌙';
}
function toggleTheme() {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', state.theme);
  localStorage.setItem('theme', state.theme);
  updateThemeToggle();
}

/* ============ Filters ============ */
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
    [...values].sort().forEach(v => {
      const o = document.createElement('option');
      o.value = v; o.textContent = v; el.appendChild(o);
    });
  };
  fill('filter-author', authors);
  fill('filter-type', types);
  fill('filter-year', [...years].sort((a, b) => b - a).map(String));
}

/* ============ Series list ============ */
function getFilteredSortedSeries() {
  const q = document.getElementById('search').value.trim();
  const author = document.getElementById('filter-author').value;
  const type = document.getElementById('filter-type').value;
  const year = document.getElementById('filter-year').value;
  const { key: sortKey, dir } = getSortState();

  let list = state.series.filter(s => {
    if (q) {
      const hit = matchesSearch(s.name, q)
        || s.authors.some(a => matchesSearch(a, q))
        || s.books.some(id => state.books[id] && matchesSearch(state.books[id].title, q));
      if (!hit) return false;
    }
    if (author && !s.authors.includes(author)) return false;
    if (type && s.type !== type) return false;
    if (year && String(s.earliestYear) !== year) return false;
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

function getSeriesBooksForMosaic(s) {
  return s.books
    .map(id => state.books[id])
    .filter(Boolean)
    .sort((a, b) => (a.series_index ?? 9999) - (b.series_index ?? 9999))
    .slice(0, 3);
}

function renderSeriesMosaic(s) {
  const books = getSeriesBooksForMosaic(s);
  const back  = books[2] ? coverImg(books[2], 300, 'back')  : '';
  const mid   = books[1] ? coverImg(books[1], 300, 'mid')   : '';
  const front = books[0] ? coverImg(books[0], 300, 'front') : '';
  return `<div class="cover-stack">${back}${mid}${front}</div>`;
}

function renderSeriesCard(s, i = 0) {
  const card = document.createElement('div');
  card.className = 'card';
  card.style.animationDelay = `${Math.min(i * 20, 400)}ms`;

  let badge;
  if (s.complete) badge = `<span class="badge complete">Complete</span>`;
  else if (s.totalKnown && s.bookCount < s.totalKnown)
    badge = `<span class="badge">${s.bookCount} of ${s.totalKnown}</span>`;
  else if (s.gaps.length)
    badge = `<span class="badge">${s.bookCount} · ${s.gaps.length} gap${s.gaps.length > 1 ? 's' : ''}</span>`;
  else badge = `<span class="badge">${s.bookCount}</span>`;

    card.innerHTML = `
    ${renderSeriesMosaic(s)}
    <div class="title">${esc(s.name)}${badge}</div>
    <div class="sub">${esc(s.authors.join(', '))}</div>
  `;

  const firstBook = state.books[s.firstBookId];
  if (firstBook && firstBook.comment) {
    attachPreview(card, firstBook.comment, firstBook.title);
  }

  card.onclick = () => { location.hash = `#/series/${s.slug}`; };
  return card;
}

function renderBookCard(b, i = 0) {
  const c = document.createElement('div');
  c.className = 'card';
  c.style.animationDelay = `${Math.min(i * 20, 400)}ms`;
  c.innerHTML = `
    ${coverImg(b, 300, '')}
    <div class="title">${esc(b.title)}</div>
    <div class="sub">${esc((b.authors || []).join(', '))}</div>
  `;
  if (b.comment) attachPreview(c, b.comment, b.title);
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
    featured.forEach((s, i) => g.appendChild(renderSeriesCard(s, i)));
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
function renderSeriesDetail(app, slug, specificBookId) {
  const s = state.series.find(x => x.slug === slug);
  if (!s) { app.innerHTML = '<p class="empty-state">Series not found.</p>'; return; }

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
    // View 2: synopsis view (URL has a book ID)
    if (specificBookId) {
      const sel = state.books[specificBookId];
      if (!sel) { app.innerHTML = '<p class="empty-state">Book not found.</p>'; return; }
      const idx = ordered.findIndex(b => b.id === sel.id);
      const prev = idx > 0 ? ordered[idx - 1] : null;
      const next = idx < ordered.length - 1 ? ordered[idx + 1] : null;

      const wrap = document.createElement('div');
      wrap.className = 'm-synopsis-view';

      const idxLabel = sel.series_index != null ? `#${sel.series_index}` : '';
      const metaParts = [];
      if (sel.year) metaParts.push(sel.year);
      if (sel.type) metaParts.push(sel.type);
      const tags = (sel.tags || []).map(t => `<span class="tag">${t}</span>`).join('');
      const commentHtml = sel.comment && sel.comment.trim()
        ? sel.comment
        : '<p style="color:var(--muted);font-style:italic;margin:0">No synopsis available.</p>';

      wrap.innerHTML = `
        <button class="m-back-btn" id="m-back-to-list">← ${esc(s.name)}</button>
        <div class="m-syn-header">
          ${coverImg(sel, 300, 'm-syn-cover')}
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
        // Back to list: remove book id from URL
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

    // View 1: list view (no book ID in URL)
    const listWrap = document.createElement('div');
    listWrap.className = 'm-series-list-view';

    const hint = document.createElement('div');
    hint.className = 'm-series-hint';
    hint.textContent = `${s.bookCount} book${s.bookCount > 1 ? 's' : ''} · Tap to read`;
    listWrap.appendChild(hint);

    ordered.forEach(b => {
      const item = document.createElement('div');
      item.className = 'book-item m-book-card';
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
        // Navigate to synopsis view: add book id to URL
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

  /* ---------- DESKTOP: keep existing layout ---------- */
  const layout = document.createElement('div');
  layout.className = 'series-detail-layout';

  const listEl = document.createElement('div');
  listEl.className = 'series-list';
  ordered.forEach(b => {
    const item = document.createElement('div');
    item.className = 'book-item' + (b.id === state.selectedSeriesBookId ? ' selected' : '');
    const idxLabel = b.series_index != null ? `#${b.series_index}` : '';
    item.innerHTML = `
      ${coverImg(b, 100, '', true)}
      <div class="info">
        <div class="sbi-index">${idxLabel}</div>
        <div class="sbi-title">${esc ? esc(b.title) : b.title}</div>
        <div class="sbi-meta">${b.year || ''}${b.type ? ' · ' + b.type : ''}</div>
      </div>
    `;
    item.onclick = () => selectSeriesBook(b.id);
    listEl.appendChild(item);
  });
  layout.appendChild(listEl);

  const sel = state.books[state.selectedSeriesBookId];
  const idx = ordered.findIndex(b => b.id === sel.id);
  const prev = idx > 0 ? ordered[idx - 1] : null;
  const next = idx < ordered.length - 1 ? ordered[idx + 1] : null;

  const right = document.createElement('div');
  right.className = 'series-selected';
  const idxLabel = sel.series_index != null ? `#${sel.series_index}` : '';
  const metaParts = [];
  if (sel.year) metaParts.push(sel.year);
  if (sel.type) metaParts.push(sel.type);
  const tags = (sel.tags || []).map(t => `<span class="tag">${t}</span>`).join('');
  const commentHtml = sel.comment && sel.comment.trim()
    ? sel.comment
    : '<p style="color:var(--muted);font-style:italic;margin:0">No synopsis available.</p>';

  right.innerHTML = `
    <div class="series-selected-header">
      ${coverImg(sel, 300, '')}
      <div>
        <h2>${sel.title}</h2>
        <div class="meta">
          ${idxLabel ? `<div class="index-badge">${idxLabel}</div>` : ''}
          <div>${esc ? esc(sel.authors.join(', ')) : sel.authors.join(', ')}</div>
          ${metaParts.length ? `<div>${metaParts.join(' · ')}</div>` : ''}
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

  layout.appendChild(right);
  app.appendChild(layout);

  setBreadcrumb([
    { label: 'Series', href: '#/' },
    { label: s.name, href: `#/series/${s.slug}` },
    { label: sel.title, href: null },
  ]);
}

/* ============ Standalones ============ */
function getFilteredSortedStandalones() {
  const q = document.getElementById('search').value.trim();
  const author = document.getElementById('filter-author').value;
  const type = document.getElementById('filter-type').value;
  const year = document.getElementById('filter-year').value;
  const { key: sortKey, dir } = getSortState();

  let list = state.standalones.filter(b => {
    if (q && !matchesSearch(b.title, q) && !b.authors.some(a => matchesSearch(a, q))) return false;
    if (author && !b.authors.includes(author)) return false;
    if (type && b.type !== type) return false;
    if (year && String(b.year) !== year) return false;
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

function renderStandalones(app) {
  const list = getFilteredSortedStandalones();
  const grid = document.createElement('div'); grid.className = 'grid';
  list.forEach((b, i) => {
    const c = document.createElement('div'); c.className = 'card';
    c.style.animationDelay = `${Math.min(i * 20, 400)}ms`;
    c.innerHTML = `
      ${coverImg(b, 300, '')}
      <div class="title">${b.title}</div>
      <div class="sub">${b.authors.join(', ')}</div>
    `;
    if (b.comment) attachPreview(c, b.comment, b.title);
    c.onclick = () => { location.hash = `#/standalone/${b.id}`; };
    grid.appendChild(c);
  });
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

  const layout = document.createElement('div');
  layout.className = 'detail-layout';
  const metaParts = [];
  if (b.year) metaParts.push(b.year);
  if (b.type) metaParts.push(b.type);
  const tags = (b.tags || []).map(t => `<span class="tag">${t}</span>`).join('');
  const commentHtml = b.comment && b.comment.trim()
    ? b.comment
    : '<p style="color:var(--muted);font-style:italic;margin:0">No synopsis available.</p>';

  layout.innerHTML = `
    <div class="detail-left">
      ${coverImg(b, 300, 'detail-cover')}
      <h2>${b.title}</h2>
      <div class="meta">
        <div>${b.authors.join(', ')}</div>
        ${metaParts.length ? `<div>${metaParts.join(' · ')}</div>` : ''}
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
    row.innerHTML = `<a href="#/author/${a.slug}">${a.name}</a><span class="count">${a.bookCount} book${a.bookCount === 1 ? '' : 's'} · ${a.series.length} series</span>`;
    list.appendChild(row);
  });
  app.appendChild(list);
}

function renderAuthorDetail(app, slug) {
  const a = state.authors.find(x => x.slug === slug);
  if (!a) { app.innerHTML = '<p class="empty-state">Author not found.</p>'; return; }

  if (a.series.length) {
    const st = document.createElement('div'); st.className = 'section-title'; st.textContent = 'Series';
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
    const st = document.createElement('div'); st.className = 'section-title'; st.textContent = 'Standalones';
    app.appendChild(st);
    const g = document.createElement('div'); g.className = 'grid';
    sa.forEach((id, i) => {
      const b = state.books[id]; if (!b) return;
      const c = document.createElement('div'); c.className = 'card';
      c.style.animationDelay = `${Math.min(i * 20, 400)}ms`;
      c.innerHTML = `${coverImg(b, 300, '')}<div class="title">${b.title}</div>`;
      if (b.comment) attachPreview(c, b.comment, b.title);
      c.onclick = () => { location.hash = `#/standalone/${b.id}`; };
      g.appendChild(c);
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
    chip.innerHTML = `${t.name}<span class="tag-count">${t.count}</span>`;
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

  // Series that contain at least one book with this tag
  const seriesSet = new Map();
  tag.books.forEach(id => {
    const sSlug = state.bookToSeriesSlug[id];
    if (sSlug && !seriesSet.has(sSlug)) {
      const s = state.series.find(x => x.slug === sSlug);
      if (s) seriesSet.set(sSlug, s);
    }
  });

  // Standalone books with this tag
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
    standaloneBooks.forEach((b, i) => {
      const c = document.createElement('div'); c.className = 'card';
      c.style.animationDelay = `${Math.min(i * 20, 400)}ms`;
      c.innerHTML = `${coverImg(b, 300, '')}<div class="title">${b.title}</div><div class="sub">${b.authors.join(', ')}</div>`;
      if (b.comment) attachPreview(c, b.comment, b.title);
      c.onclick = () => { location.hash = `#/standalone/${b.id}`; };
      g.appendChild(c);
    });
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
      item = document.createElement('div');
      item.className = 'hall-item';
      item.innerHTML = `
        <div class="hall-rank">${i + 1}</div>
        ${renderSeriesMosaic(s)}
        <div class="title">${s.name}</div>
        <div class="sub">${s.authors.join(', ')} · ${s.bookCount} book${s.bookCount > 1 ? 's' : ''}</div>
        ${entry.note ? `<div class="hall-note">${entry.note}</div>` : ''}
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
      item = document.createElement('div');
      item.className = 'hall-item';
      item.innerHTML = `
        <div class="hall-rank">${i + 1}</div>
        <div class="cover-stack">${coverImg(b, 300, 'front')}</div>
        <div class="title">${b.title}</div>
        <div class="sub">${b.authors.join(', ')}</div>
        ${entry.note ? `<div class="hall-note">${entry.note}</div>` : ''}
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
  const grid = document.createElement('div'); grid.className = 'stats-grid';
  const items = [
    ['Total books', state.stats.totalBooks],
    ['Series', state.stats.totalSeries],
    ['Standalones', state.stats.totalStandalones],
    ['Complete series', state.stats.completeSeries],
    ['Series with gaps', state.stats.seriesWithGaps],
  ];
  items.forEach(([l, n]) => {
    const d = document.createElement('div'); d.className = 'stat';
    d.innerHTML = `<div class="n">${n}</div><div class="l">${l}</div>`;
    grid.appendChild(d);
  });
  app.appendChild(grid);
  const note = document.createElement('p');
  note.className = 'stats-note';
  note.textContent = `Generated: ${state.stats.generatedAt}`;
  app.appendChild(note);
}

/* ============ Cover wall (all books, standalones first) ============ */
function renderWall(app) {
  const standaloneBooks = state.standalones.slice();
  const seriesBooks = [];
  state.series.forEach(s => {
    s.books.forEach(id => {
      const b = state.books[id];
      if (b) seriesBooks.push({ book: b, seriesSlug: s.slug });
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
      const wrap = document.createElement('div');
      wrap.className = 'wall-item' + (b.accent ? ` accent-${b.accent}` : '');
      wrap.innerHTML = `
        <img loading="lazy" src="${coverUrl(b, 100)}" alt="${b.title}" draggable="false">
        <div class="wall-title">${b.title}</div>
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
    seriesBooks.forEach(({ book, seriesSlug }) => {
      const wrap = document.createElement('div');
      wrap.className = 'wall-item' + (book.accent ? ` accent-${book.accent}` : '');
      wrap.innerHTML = `
        <img loading="lazy" src="${coverUrl(book, 100)}" alt="${book.title}" draggable="false">
        <div class="wall-title">${book.title}</div>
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
function hasActiveFilters() {
  const q = document.getElementById('search').value.trim();
  const author = document.getElementById('filter-author').value;
  const type = document.getElementById('filter-type').value;
  const year = document.getElementById('filter-year').value;
  return !!(q || author || type || year);
}

function renderSearchResults(app) {
  const clearBtn = document.createElement('button');
  clearBtn.className = 'clear-filters-btn';
  clearBtn.textContent = 'Clear search & filters';
  clearBtn.onclick = () => {
    document.getElementById('search').value = '';
    document.getElementById('filter-author').value = '';
    document.getElementById('filter-type').value = '';
    document.getElementById('filter-year').value = '';
    render();
  };
  app.appendChild(clearBtn);

  const seriesList = getFilteredSortedSeries();
  const standaloneList = getFilteredSortedStandalones();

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

function render() {
  hidePreview();
  const { parts, tab } = parseRoute();
  const app = document.getElementById('app');
  const headerEl = document.querySelector('header');
  if (headerEl) headerEl.classList.remove('mobile-hidden');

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

  const tabChanged = state._lastTab !== tab;
  state._lastTab = tab;
  if (tabChanged) {
    if (headerEl) headerEl.classList.remove('filters-open', 'search-open');
    app.classList.remove('view-enter');
    void app.offsetWidth;
    app.classList.add('view-enter');
  }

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

  // Any active search/filter shows unified results across series + standalones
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

/* ============ Events ============ */
function bindEvents() {
  document.getElementById('theme-toggle').onclick = toggleTheme;

  // Mobile search / filter panel toggles (distinct panels)
  const headerEl = document.querySelector('header');
  const closeMobilePanels = () => {
    if (!headerEl) return;
    headerEl.classList.remove('filters-open', 'search-open');
  };
  const toggleMobilePanel = (panel) => {
    if (!headerEl) return;
    const cls = panel === 'search' ? 'search-open' : 'filters-open';
    const other = panel === 'search' ? 'filters-open' : 'search-open';
    headerEl.classList.remove(other);
    const open = headerEl.classList.toggle(cls);
    if (open && panel === 'search') {
      const search = document.getElementById('search');
      if (search) setTimeout(() => search.focus(), 50);
    }
  };

  const mSearchBtn = document.getElementById('mobile-search-btn');
  const mFilterBtn = document.getElementById('mobile-filter-btn');

  if (mSearchBtn) {
    mSearchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMobilePanel('search');
    });
  }
  if (mFilterBtn) {
    mFilterBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleMobilePanel('filters');
    });
  }

  document.addEventListener('click', (e) => {
    if (!headerEl) return;
    if (!headerEl.classList.contains('filters-open') && !headerEl.classList.contains('search-open')) return;
    if (e.target.closest('header')) return;
    closeMobilePanels();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMobilePanels();
  });

  document.getElementById('sort').addEventListener('change', render);
  document.getElementById('sort-dir').onclick = () => {
    state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    document.getElementById('sort-dir').textContent = state.sortDir === 'asc' ? '↑' : '↓';
    render();
  };

  document.getElementById('search').addEventListener('input', render);
  document.getElementById('filter-author').addEventListener('change', render);
  document.getElementById('filter-type').addEventListener('change', render);
  document.getElementById('filter-year').addEventListener('change', render);
  window.addEventListener('hashchange', () => {
    closeMobilePanels();
    const h = document.querySelector('header');
    if (h) h.classList.remove('mobile-hidden');
    window.scrollTo(0, 0);
    render();
  });
  window.addEventListener('scroll', hidePreview, true);
  window.addEventListener('resize', hidePreview);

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

  // Back-to-top button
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
      const y = window.scrollY;
      const headerEl = document.querySelector('header');
      if (!headerEl) { ticking = false; return; }
      // Never hide if filters panel is open
      if (headerEl.classList.contains('filters-open') || headerEl.classList.contains('search-open')) {
        
        headerEl.classList.remove('mobile-hidden');
      } else if (y > 120 && y > lastScrollY + 10) {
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
    // Strip leading "[HH:MM:SS] " for a cleaner toast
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
boot().catch(err => {
  console.error('Boot failed:', err);
  const app = document.getElementById('app');
  if (app) {
    app.innerHTML = `<p class="empty-state">Could not load library data.<br><small>${err.message}</small></p>`;
  }
});