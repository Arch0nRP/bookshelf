import { BASE_URL, slugify, compareText } from './util.js';
import { icon } from './icons.js';

export const PAGE_SIZE = 100;

export const DEFAULT_FILTERS = {
  q: '',
  author: '',
  type: '',
  kind: 'all',
  status: 'any',
  includeTags: [],
  excludeTags: [],
  yearFrom: '',
  yearTo: '',
  sortKey: 'name',
  sortDir: 'asc',
};

export const state = {
  series: [],
  standalones: [],
  books: {},
  authors: [],
  stats: {},
  tags: Object.create(null),     // no prototype: a tag called "constructor" must be safe
  tagSlugs: Object.create(null),
  bookToSeriesSlug: {},
  viewMode: localStorage.getItem('viewMode') === 'list' ? 'list' : 'grid',
  pages: {},
  theme: document.documentElement.getAttribute('data-theme') || 'light',
  selectedSeriesBookId: null,
  _lastTab: null,
  _lastIsDetail: null,
  _lastRenderHash: null,
  _vtCapturing: false,
  filters: { ...DEFAULT_FILTERS, includeTags: [], excludeTags: [] },
};

async function getJson(path) {
  const r = await fetch(BASE_URL + path);
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
}

export async function loadLibraryData() {
  const [series, standalones, books, authors, stats] = await Promise.all([
    getJson('data/series.json'),
    getJson('data/standalones.json'),
    getJson('data/books.json'),
    getJson('data/authors.json'),
    getJson('data/stats.json'),
  ]);
  series.sort((a, b) => compareText(a.name, b.name));
  standalones.sort((a, b) => compareText(a.title, b.title));
  authors.sort((a, b) => compareText(a.name, b.name));
  Object.assign(state, { series, standalones, books, authors, stats });

  Object.values(books).forEach(b => {
    (b.tags || []).forEach(t => {
      const key = t.toLowerCase().trim();
      if (!key) return;
      if (!state.tags[key]) state.tags[key] = { name: t, count: 0, books: [] };
      state.tags[key].count++;
      state.tags[key].books.push(b.id);
    });
  });
  // One unique slug per tag. Two tags can slugify the same ("sci-fi" / "sci fi"), and a
  // tag made only of symbols slugifies to nothing; without this one of them is unreachable.
  const usedSlugs = new Set();
  Object.keys(state.tags).sort().forEach(key => {
    const base = slugify(key) || 'tag';
    let slug = base, n = 2;
    while (usedSlugs.has(slug)) slug = `${base}-${n++}`;
    usedSlugs.add(slug);
    state.tags[key].slug = slug;
    state.tagSlugs[slug] = key;
  });
  state.series.forEach(s => {
    s.books.forEach(id => { state.bookToSeriesSlug[id] = s.slug; });
  });
}

export function populateFilters() {
  const authors = new Set(), types = new Set(), years = new Set();
  state.series.forEach(s => {
    s.authors.forEach(a => authors.add(a));
    if (s.type) types.add(s.type);
    s.books.forEach(id => { if (state.books[id]?.year) years.add(state.books[id].year); });
  });
  state.standalones.forEach(b => {
    b.authors.forEach(a => authors.add(a));
    if (b.type) types.add(b.type);
    if (b.year) years.add(b.year);
  });
  const fill = (id, values) => {
    const el = document.getElementById(id);
    if (!el) return;
    [...values].sort(compareText).forEach(v => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = v;
      el.appendChild(o);
    });
  };
  fill('filter-author', authors);
  fill('filter-type', types);
  fill('filter-year', [...years].sort((a, b) => b - a).map(String));
}

export function getSeriesTagSet(s) {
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

export function getSeriesBooksForMosaic(s) {
  return s.books
    .map(id => state.books[id])
    .filter(Boolean)
    .sort((a, b) => (a.series_index ?? 9999) - (b.series_index ?? 9999))
    .slice(0, 3);
}

export function getSeriesAccent(s) {
  if (!s || !Array.isArray(s.books)) return null;
  for (const id of s.books) {
    const b = state.books[id];
    if (b && b.accent === 'pinkgold') return 'pinkgold';
  }
  return null;
}

/* Browser chrome colour follows the page background of the current theme. */
export function syncThemeColor() {
  const meta = document.querySelector('meta[name="theme-color"]');
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (meta && bg) meta.setAttribute('content', bg);
}

export function updateThemeToggle() {
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.innerHTML = icon(state.theme === 'dark' ? 'sun' : 'moon');
  syncThemeColor();
}

export function toggleTheme() {
  state.theme = state.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', state.theme);
  localStorage.setItem('theme', state.theme);
  updateThemeToggle();
}

export function resetPages() {
  if (!state.pages) { state.pages = {}; return; }
  for (const k of Object.keys(state.pages)) state.pages[k] = 1;
}

export function setPage(key, page) {
  if (!state.pages) state.pages = {};
  state.pages[key] = page;
}

export function toggleViewMode() {
  state.viewMode = state.viewMode === 'list' ? 'grid' : 'list';
  localStorage.setItem('viewMode', state.viewMode);
  updateViewToggle();
}

export function updateViewToggle() {
  const btn = document.getElementById('view-toggle');
  if (!btn) return;
  const isList = state.viewMode === 'list';
  btn.innerHTML = icon(isList ? 'grid' : 'list');
  const label = isList ? 'Switch to grid view' : 'Switch to list view';
  btn.title = label;
  btn.setAttribute('aria-label', label);
}