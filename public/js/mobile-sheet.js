import { state } from './state.js';
import {
  setFilters, resetFilters, hasActiveFilters, getVisibleSearchResults
} from './filters.js';
import { esc, debounce } from './util.js';

let _mSheetBuilt = false;
let _mTagDrawerMode = null;
let _render = () => {};

export function setMobileRenderCallback(fn) {
  _render = fn || (() => {});
}

export function ensureMobileSheet() {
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
        <span class="m-sheet-search-icon"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg></span>
        <input id="m-sheet-search" type="search" placeholder="Search title, series, author, tag…" autocomplete="off">
      </div>
      <div class="m-sheet-actions-row">
        <span id="m-sheet-count" class="m-sheet-count">0 series · 0 standalones</span>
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
            <option value="type-asc">Type (A–Z)</option>
            <option value="type-desc">Type (Z–A)</option>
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

  // Copy options from populated desktop selects
  const copyOptions = (fromId, toId) => {
    const from = document.getElementById(fromId);
    const to = document.getElementById(toId);
    if (!from || !to) return;
    to.innerHTML = '';
    [...from.options].forEach(opt => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.textContent;
      to.appendChild(o);
    });
  };
  copyOptions('filter-author', 'm-author');
  copyOptions('filter-type', 'm-type');

  const searchInput = document.getElementById('m-sheet-search');
  const debouncedSheetRender = debounce(() => {
    _render();
    updateMobileFilterIndicator();
  }, 140);
  searchInput.addEventListener('input', () => {
    setFilters({ q: searchInput.value });
    debouncedSheetRender();
  });

  const refreshSheet = () => {
    syncMobileSheetFromState();
    _render();
    updateMobileFilterIndicator();
  };

  document.getElementById('m-sheet-clear').onclick = () => {
    resetFilters();
    _mTagDrawerMode = null;
    renderMobileTagDrawer();
    refreshSheet();
  };
  document.getElementById('m-sheet-done').onclick = () => closeMobileSheet(hasActiveFilters());

  document.querySelectorAll('#m-kind-chips .m-chip').forEach(btn => {
    btn.onclick = () => {
      setFilters({ kind: btn.dataset.kind });
      refreshSheet();
    };
  });

  document.getElementById('m-status').addEventListener('change', (e) => {
    setFilters({ status: e.target.value });
    refreshSheet();
  });

  document.getElementById('m-type').addEventListener('change', (e) => {
    setFilters({ type: e.target.value });
    refreshSheet();
  });

  document.getElementById('m-author').addEventListener('change', (e) => {
    setFilters({ author: e.target.value });
    refreshSheet();
  });

  document.getElementById('m-sort').addEventListener('change', (e) => {
    const [key, dir] = e.target.value.split('-');
    setFilters({ sortKey: key, sortDir: dir });
    refreshSheet();
  });

  document.querySelectorAll('#m-sort-dir-chips .m-chip').forEach(btn => {
    btn.onclick = () => {
      setFilters({ sortDir: btn.dataset.dir });
      refreshSheet();
    };
  });

  ['m-year-from', 'm-year-to'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      setFilters({
        yearFrom: document.getElementById('m-year-from').value.trim(),
        yearTo: document.getElementById('m-year-to').value.trim(),
      });
      refreshSheet();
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
  const dir = state.filters.sortDir || 'asc';
  document.querySelectorAll('#m-sort-dir-chips .m-chip').forEach(b => {
    b.classList.toggle('active', b.dataset.dir === dir);
  });
}

function syncMobileSortSelect() {
  const sel = document.getElementById('m-sort');
  if (!sel) return;
  const f = state.filters;
  const val = `${f.sortKey || 'name'}-${f.sortDir || 'asc'}`;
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
  incEl.textContent = fmt(state.filters.includeTags);
  excEl.textContent = fmt(state.filters.excludeTags);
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
    ? state.filters.includeTags
    : state.filters.excludeTags;

  keys.forEach(k => {
    const t = state.tags[k];
    const btn = document.createElement('button');
    btn.type = 'button';
    const active = activeArr.includes(k);
    btn.className = 'm-tag-pill' +
      (active ? (_mTagDrawerMode === 'include' ? ' active-include' : ' active-exclude') : '');
    btn.innerHTML = `${esc(t.name)}<span class="m-tag-cnt">${t.count}</span>`;
    btn.onclick = () => {
      const include = state.filters.includeTags.slice();
      const exclude = state.filters.excludeTags.slice();
      const arr = _mTagDrawerMode === 'include' ? include : exclude;
      const other = _mTagDrawerMode === 'include' ? exclude : include;
      const idx = arr.indexOf(k);
      if (idx >= 0) arr.splice(idx, 1);
      else {
        arr.push(k);
        const oi = other.indexOf(k);
        if (oi >= 0) other.splice(oi, 1);
      }
      setFilters({ includeTags: include, excludeTags: exclude });
      renderMobileTagDrawer();
      updateMobileTagButtons();
      _render();
      updateMobileFilterIndicator();
    };
    cloud.appendChild(btn);
  });
}

export function syncMobileSheetFromState() {
  if (!_mSheetBuilt) return;
  const f = state.filters;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && el.value !== val) el.value = val;
  };
  setVal('m-sheet-search', f.q || '');
  setVal('m-author', f.author || '');
  setVal('m-type', f.type || '');
  document.querySelectorAll('#m-kind-chips .m-chip').forEach(b => {
    b.classList.toggle('active', b.dataset.kind === (f.kind || 'all'));
  });
  setVal('m-status', f.status || 'any');
  setVal('m-year-from', f.yearFrom || '');
  setVal('m-year-to', f.yearTo || '');
  syncMobileSortSelect();
  updateMobileTagButtons();
  renderMobileTagDrawer();
}

export function updateMobileCounts() {
  if (!_mSheetBuilt) return;
  const el = document.getElementById('m-sheet-count');
  if (!el) return;
  const { seriesList, standaloneList } = getVisibleSearchResults();
  el.textContent = `${seriesList.length} series · ${standaloneList.length} standalone${standaloneList.length === 1 ? '' : 's'}`;
  updateMobileMoreLabel();
  updateMobileSheetHeight();
}

export function updateMobileFilterIndicator() {
  const btn = document.getElementById('mobile-search-btn');
  if (btn) btn.classList.toggle('has-filters', hasActiveFilters());
  updateMobileCounts();
}

function hasAdvancedMobileFilters() {
  const f = state.filters;
  return !!(
    (f.kind && f.kind !== 'all') ||
    (f.status && f.status !== 'any') ||
    (f.includeTags && f.includeTags.length) ||
    (f.excludeTags && f.excludeTags.length) ||
    f.yearFrom ||
    f.yearTo ||
    f.type ||
    f.author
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

export function setMobileAdvanced(open) {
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

export function updateMobileSheetHeight() {
  const sheet = document.getElementById('mobile-filter-sheet');
  if (!sheet || sheet.classList.contains('hidden')) return;
  if (sheet.classList.contains('advanced-open')) return;
  const h = Math.ceil(sheet.getBoundingClientRect().height);
  document.documentElement.style.setProperty('--m-sheet-h', h + 'px');
}

export function openMobileSheet(focusSearch = true) {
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

export function closeMobileSheet(scrollTop = false) {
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