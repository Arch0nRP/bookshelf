import { debounce, esc, parseRoute } from './util.js';
import {
  state, loadLibraryData, populateFilters, updateThemeToggle, toggleTheme,
  toggleViewMode, updateViewToggle, syncThemeColor
} from './state.js';
import { setFilters, resetFilters } from './filters.js';
import { render, renderRoute, selectSeriesBook, gridPageSize } from './views.js';
import { hidePreview } from './preview.js';
import {
  setMobileRenderCallback, openMobileSheet, closeMobileSheet,
  setMobileAdvanced, updateMobileFilterIndicator, updateMobileSheetHeight
} from './mobile-sheet.js';
import { initMotion } from './motion.js';
import { initSurprise } from './surprise.js';
import { initImageFadeObserver } from './image-fade.js';

/* ============ Status toast + SSE (local dev) ============ */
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

/* ============ Filters application helpers ============ */
function applyAndRender(patch) {
  setFilters(patch);
  render();
  updateMobileFilterIndicator();
}

const debouncedSearchRender = debounce(() => {
  render();
  updateMobileFilterIndicator();
}, 140);

/* ============ Breakpoint watcher ============ */
function initBreakpointWatcher() {
  const mq = window.matchMedia('(max-width: 720px)');
  const onChange = () => {
    closeMobileSheet(false);
    document.documentElement.style.removeProperty('--m-sheet-h');
    render();
  };
  if (mq.addEventListener) mq.addEventListener('change', onChange);
  else if (mq.addListener) mq.addListener(onChange);
}

/* ============ Events ============ */
function bindEvents() {
  const themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) themeBtn.onclick = toggleTheme;

  const viewBtn = document.getElementById('view-toggle');
  if (viewBtn) {
    viewBtn.onclick = () => {
      toggleViewMode();
      render();
    };
  }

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
      applyAndRender({ sortKey: e.target.value });
    });
  }

  const sortDirBtn = document.getElementById('sort-dir');
  if (sortDirBtn) {
    sortDirBtn.onclick = () => {
      const next = state.filters.sortDir === 'asc' ? 'desc' : 'asc';
      applyAndRender({ sortDir: next });
    };
  }

  const clearBtn = document.getElementById('clear-filters');
  if (clearBtn) {
    clearBtn.onclick = () => {
      resetFilters();
      render();
      updateMobileFilterIndicator();
    };
  }

  const searchEl = document.getElementById('search');
  if (searchEl) {
    searchEl.addEventListener('input', () => {
      setFilters({ q: searchEl.value });
      debouncedSearchRender();
    });
  }

  const authorEl = document.getElementById('filter-author');
  if (authorEl) {
    authorEl.addEventListener('change', (e) => {
      applyAndRender({ author: e.target.value });
    });
  }

  const typeEl = document.getElementById('filter-type');
  if (typeEl) {
    typeEl.addEventListener('change', (e) => {
      applyAndRender({ type: e.target.value });
    });
  }

  const yearEl = document.getElementById('filter-year');
  if (yearEl) {
    yearEl.addEventListener('change', () => {
      const v = yearEl.value || '';
      applyAndRender({ yearFrom: v, yearTo: v });
    });
  }

  window.addEventListener('hashchange', () => {
    closeMobileSheet(false);
    const h = document.querySelector('header');
    if (h) h.classList.remove('mobile-hidden');
    renderRoute();
  });

  // Back/Forward between pages of one list: the hash is the same, so no hashchange fires
  window.addEventListener('popstate', e => {
    if ((location.hash || '#/') !== state._lastRenderHash || !e.state?.pages) return;
    state.pages = { ...e.state.pages };
    render();
    window.scrollTo(0, 0);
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
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;

    const { parts, tab } = parseRoute();
    if (tab !== 'series' || !parts[2]) return;
    const s = state.series.find(x => x.slug === parts[1]);
    if (!s) return;

    const ordered = s.books
      .map(id => state.books[id]).filter(Boolean)
      .sort((a, b) => (a.series_index ?? 9999) - (b.series_index ?? 9999));
    const idx = ordered.findIndex(b => b.id === state.selectedSeriesBookId);
    if (idx < 0) return;

    if (e.key === 'ArrowLeft') {
      if (idx > 0) { e.preventDefault(); selectSeriesBook(ordered[idx - 1].id); }
    } else if (e.key === 'ArrowRight') {
      if (idx < ordered.length - 1) { e.preventDefault(); selectSeriesBook(ordered[idx + 1].id); }
    }
  });

  document.querySelector('.brand').addEventListener('click', () => {
    resetFilters();
    if ((location.hash || '#/') === '#/') render();
  });

  window.addEventListener('resize', debounce(() => {
    if (document.querySelector('.pagination') && gridPageSize() !== state.pageSize) render();
  }, 200));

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

/* ============ Boot ============ */
async function boot() {
  const appEl = document.getElementById('app');
  if (appEl) appEl.innerHTML = '<p class="empty-state">Loading library…</p>';
  syncThemeColor();

  await loadLibraryData();
  populateFilters();
  updateThemeToggle();
  updateViewToggle();
  updateMobileFilterIndicator();
  if (location.hash.startsWith('#/hall')) history.replaceState(null, '', '#/tiers'); // old links
  if (location.hash === '#/stats') history.replaceState(null, '', '#/wall');
  history.replaceState({ ...history.state, seen: true }, '');
  Object.assign(state.pages, history.state.pages); // same page after a reload
  render();
}

setMobileRenderCallback(render);
bindEvents();
initBreakpointWatcher();
initMotion();
initSurprise();
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
initImageFadeObserver();
boot().catch(err => {
  console.error('Boot failed:', err);
  const app = document.getElementById('app');
  if (app) {
    app.innerHTML = `<p class="empty-state">Could not load library data.<br><small>${esc(err.message)}</small></p>`;
  }
});