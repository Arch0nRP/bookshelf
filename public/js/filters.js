import { matchesSearch, compareValues } from './util.js';
import { state, DEFAULT_FILTERS, getSeriesTagSet, resetPages } from './state.js';

export function setFilters(patch) {
  const f = state.filters;
  if (patch && typeof patch === 'object') {
    for (const k of Object.keys(patch)) {
      const v = patch[k];
      if (k === 'includeTags' || k === 'excludeTags') {
        f[k] = Array.isArray(v) ? v.slice() : [];
      } else {
        f[k] = v;
      }
    }
  }
  resetPages();
  syncFilterUI();
}

export function resetFilters() {
  state.filters = { ...DEFAULT_FILTERS, includeTags: [], excludeTags: [] };
  resetPages();
  syncFilterUI();
}

export function syncFilterUI() {
  const f = state.filters;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && el.value !== val) el.value = val;
  };
  setVal('search', f.q || '');
  setVal('filter-author', f.author || '');
  setVal('filter-type', f.type || '');
  const yEl = document.getElementById('filter-year');
  if (yEl) {
    let yv = '';
    if (f.yearFrom && f.yearTo && String(f.yearFrom) === String(f.yearTo)) {
      const s = String(f.yearFrom);
      if ([...yEl.options].some(o => o.value === s)) yv = s;
    }
    if (yEl.value !== yv) yEl.value = yv;
  }
  setVal('sort', f.sortKey || 'name');
  const sd = document.getElementById('sort-dir');
  if (sd) sd.textContent = f.sortDir === 'desc' ? '↓' : '↑';
  const clear = document.getElementById('clear-filters');
  if (clear) clear.hidden = !hasActiveFilters();
}

export function hasActiveFilters() {
  const f = state.filters;
  return !!(
    (f.q && f.q.trim()) ||
    f.author ||
    f.type ||
    (f.kind && f.kind !== 'all') ||
    (f.status && f.status !== 'any') ||
    (f.includeTags && f.includeTags.length) ||
    (f.excludeTags && f.excludeTags.length) ||
    f.yearFrom ||
    f.yearTo
  );
}

export function getActiveFilterState() {
  const f = state.filters;
  const parseYear = v => {
    if (v === '' || v == null) return null;
    const n = parseInt(v, 10);
    return Number.isNaN(n) ? null : n;
  };
  return {
    q: (f.q || '').trim(),
    author: f.author || '',
    type: f.type || '',
    kind: f.kind || 'all',
    status: f.status || 'any',
    includeTags: Array.isArray(f.includeTags) ? f.includeTags : [],
    excludeTags: Array.isArray(f.excludeTags) ? f.excludeTags : [],
    yearFrom: parseYear(f.yearFrom),
    yearTo: parseYear(f.yearTo),
  };
}

export function getSortState() {
  const f = state.filters;
  return {
    key: f.sortKey || 'name',
    dir: f.sortDir === 'asc' ? 1 : -1,
  };
}

function yearInRange(year, fs) {
  if (fs.yearFrom != null || fs.yearTo != null) {
    if (year == null) return false;
    if (fs.yearFrom != null && year < fs.yearFrom) return false;
    if (fs.yearTo != null && year > fs.yearTo) return false;
  }
  return true;
}

export function getFilteredSortedSeries() {
  const fs = getActiveFilterState();
  const { key: sortKey, dir } = getSortState();

  const list = state.series.filter(s => {
    if (fs.q) {
      const ql = fs.q.toLowerCase();
      const hitName = matchesSearch(s.name, ql);
      const hitAuthor = s.authors.some(a => matchesSearch(a, ql));
      const hitBook = s.books.some(id => state.books[id] && matchesSearch(state.books[id].title, ql));
      let hitTag = false;
      const tagSet = getSeriesTagSet(s);
      for (const t of tagSet) {
        if (matchesSearch(t, ql)) { hitTag = true; break; }
      }
      if (!hitName && !hitAuthor && !hitBook && !hitTag) return false;
    }
    if (fs.author && !s.authors.includes(fs.author)) return false;
    if (fs.type && s.type !== fs.type) return false;
    if ((fs.yearFrom != null || fs.yearTo != null)
      && !s.books.some(id => yearInRange(state.books[id]?.year, fs))) return false;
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

export function getFilteredSortedStandalones() {
  const fs = getActiveFilterState();
  if (fs.status !== 'any') return [];
  const { key: sortKey, dir } = getSortState();

  const list = state.standalones.filter(b => {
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

export function getVisibleSearchResults() {
  const fs = getActiveFilterState();
  const seriesList = fs.kind === 'standalones' ? [] : getFilteredSortedSeries();
  let standaloneList = fs.kind === 'series' ? [] : getFilteredSortedStandalones();
  if (fs.status !== 'any') standaloneList = [];
  return { seriesList, standaloneList };
}