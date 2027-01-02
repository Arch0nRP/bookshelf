import { BASE_URL, slugify } from './util.js';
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
  tags: {},
  tagSlugs: {},
  bookToSeriesSlug: {},
  overrides: null,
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

export async function loadLibraryData() {
  const [series, standalones, books, authors, stats, overrides] = await Promise.all([
    fetch(BASE_URL + 'data/series.json').then(r => r.json()),
    fetch(BASE_URL + 'data/standalones.json').then(r => r.json()),
    fetch(BASE_URL + 'data/books.json').then(r => r.json()),
    fetch(BASE_URL + 'data/authors.json').then(r => r.json()),
    fetch(BASE_URL + 'data/stats.json').then(r => r.json()),
    fetch(BASE_URL + 'data/overrides.json').then(r => r.json()).catch(() => ({})),
  ]);
  Object.assign(state, { series, standalones, books, authors, stats, overrides });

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
  state.series.forEach(s => {
    s.books.forEach(id => { state.bookToSeriesSlug[id] = s.slug; });
  });
}

export function populateFilters() {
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

export function updateThemeToggle() {
  const btn = document.getElementById('theme-toggle');
  if (btn) btn.innerHTML = icon(state.theme === 'dark' ? 'sun' : 'moon');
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