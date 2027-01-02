import { state, getSeriesAccent, PAGE_SIZE, setPage, resetPages } from './state.js';
import {
  BASE_URL, esc, parseRoute, prefersReducedMotion, coverImg, coverUrl
} from './util.js';
import {
  hasActiveFilters, getFilteredSortedSeries, getFilteredSortedStandalones,
  getVisibleSearchResults
} from './filters.js';
import {
  renderSeriesCard, renderBookCard, renderSeriesMosaic,
  renderSeriesListItem, renderBookListItem
} from './cards.js';
import { hidePreview } from './preview.js';
import { fillSynopses } from './synopsis.js';
import {
  TIERS, visibleEntries, recentEntries, buildRow, buildAll, renderTierList
} from './tiers.js';
import { wireImageFades } from './image-fade.js';
import { renderLog } from './changelog.js';
import { updateMobileFilterIndicator, updateMobileSheetHeight } from './mobile-sheet.js';

import { renderHome } from './home.js';
import { similar } from './similar.js';

const SITE_TITLE = 'My Bookshelf';
const TAB_TITLES = {
  series: 'Series', standalones: 'Standalones', standalone: 'Standalones', authors: 'Authors', author: 'Authors',
  tags: 'Tags', tiers: 'My Tier-list', wall: 'Cover Wall', log: 'Changelog',
};

function setTitle(label) {
  document.title = label ? `${label} · ${SITE_TITLE}` : SITE_TITLE;
}

/* Screen readers get the new page title after each route change (focus is left alone). */
function announceRoute() {
  const el = document.getElementById('route-announcer');
  if (el) el.textContent = document.title;
}

export function setBreadcrumb(segments) {
  // "Series / Name / Book" becomes "Book · Name · My Bookshelf"
  setTitle(segments.slice(1).map(seg => seg.label).reverse().join(' · '));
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

/* Round the page size up so the last grid row is full (desktop grid only). */
export function gridPageSize() {
  if (state.viewMode === 'list' || window.matchMedia('(max-width: 720px)').matches) return PAGE_SIZE;
  const probe = document.createElement('div');
  probe.className = 'grid';
  document.getElementById('app').appendChild(probe);
  const cols = getComputedStyle(probe).gridTemplateColumns.split(' ').length || 1;
  probe.remove();
  return Math.ceil(PAGE_SIZE / cols) * cols;
}

function getPaginated(items, key) {
  const total = items.length;
  const size = state.pageSize = gridPageSize();
  const totalPages = Math.max(1, Math.ceil(total / size));
  let page = state.pages[key] || 1;
  if (page > totalPages) page = totalPages;
  if (page < 1) page = 1;
  state.pages[key] = page;
  const start = (page - 1) * size;
  return {
    items: items.slice(start, start + size),
    page,
    totalPages,
    total,
  };
}

function getPageNumbers(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [1];
  if (current > 3) pages.push('…');
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let i = start; i <= end; i++) pages.push(i);
  if (current < total - 2) pages.push('…');
  pages.push(total);
  return pages;
}

function renderPagination(key, page, totalPages, total) {
  if (totalPages <= 1) return null;
  const nav = document.createElement('nav');
  nav.className = 'pagination';
  nav.setAttribute('aria-label', 'Pagination');

  const goTo = (p) => {
    history.pushState({ ...history.state }, ''); // render() writes the new page into this entry
    setPage(key, p);
    render();
    window.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  const mkBtn = (label, targetPage, disabled = false, active = false) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'page-btn' + (active ? ' active' : '');
    b.textContent = label;
    if (disabled) b.disabled = true;
    else b.onclick = () => goTo(targetPage);
    return b;
  };

  nav.appendChild(mkBtn('← Prev', page - 1, page === 1));

  getPageNumbers(page, totalPages).forEach(p => {
    if (p === '…') {
      const span = document.createElement('span');
      span.className = 'page-ellipsis';
      span.textContent = '…';
      nav.appendChild(span);
    } else {
      nav.appendChild(mkBtn(String(p), p, false, p === page));
    }
  });

  nav.appendChild(mkBtn('Next →', page + 1, page === totalPages));

  const info = document.createElement('div');
  info.className = 'page-info';
  const start = (page - 1) * state.pageSize + 1;
  const end = Math.min(page * state.pageSize, total);
  info.textContent = `Showing ${start}–${end} of ${total}`;
  nav.appendChild(info);

  return nav;
}

function appendItems(parent, items, keyPrefix, type) {
  const isList = state.viewMode === 'list';
  const wrap = document.createElement('div');
  wrap.className = isList ? 'catalog-list' : 'grid';
  items.forEach((item, i) => {
    if (type === 'series') {
      wrap.appendChild(isList
        ? renderSeriesListItem(item, i, keyPrefix)
        : renderSeriesCard(item, i, keyPrefix));
    } else {
      wrap.appendChild(isList
        ? renderBookListItem(item, i, keyPrefix)
        : renderBookCard(item, i, keyPrefix));
    }
  });
  parent.appendChild(wrap);
}

/* Soft blur of the cover behind a detail page. */
function addGlow(box, book) {
  const url = coverUrl(book, 100);
  if (url) box.insertAdjacentHTML('afterbegin', `<img class="cover-glow" data-fade-wired="1" src="${url}" alt="">`);
}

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
    <div class="synopsis-content" data-synopsis="${sel.hasComment ? sel.id : ''}"></div>
  `;
  fillSynopses(right);
  right.appendChild(similar(sel));
  addGlow(right, sel);

  const prevBtn = right.querySelector('.nav-btn[data-dir="prev"]');
  const nextBtn = right.querySelector('.nav-btn[data-dir="next"]');
  if (prev && prevBtn) prevBtn.onclick = () => selectSeriesBook(prev.id);
  if (next && nextBtn) nextBtn.onclick = () => selectSeriesBook(next.id);
  return right;
}

function updateDesktopSeriesSelection(s, ordered, sel, slide) {
  const rightExisting = document.querySelector('.series-selected');
  if (!rightExisting) { render(); return; }
  hidePreview();

  const items = document.querySelectorAll('.series-list .book-item');
  items.forEach((el, idx) => {
    const match = ordered[idx] && ordered[idx].id === sel.id;
    el.classList.toggle('selected', match);
  });

  const newRight = buildSeriesRightContent(s, ordered, sel);
  newRight.classList.add(slide);
  rightExisting.replaceWith(newRight);

  setBreadcrumb([
    { label: 'Series', href: '#/series' },
    { label: s.name, href: `#/series/${s.slug}` },
    { label: sel.title, href: null },
  ]);

  wireImageFades(newRight);
  if (window.scrollY) window.scrollTo(0, 0);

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

export function selectSeriesBook(bookId) {
  const { parts } = parseRoute();
  if (parts[0] !== 'series' || !parts[1]) return;
  const slug = parts[1];
  const books = state.series.find(x => x.slug === slug)?.books || [];
  const slide = books.indexOf(bookId) < books.indexOf(state.selectedSeriesBookId) ? 'slide-prev' : 'slide-next';
  const isMobile = window.matchMedia('(max-width: 720px)').matches;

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
      updateDesktopSeriesSelection(s, ordered, sel, slide);
      return;
    }
  }

  const listEl = document.querySelector('.series-list');
  const scrollTop = listEl ? listEl.scrollTop : 0;
  state.selectedSeriesBookId = bookId;
  history.replaceState(history.state, '', `#/series/${slug}/${bookId}`);
  render();
  if (isMobile) {
    window.scrollTo(0, 0);
    document.getElementById('app').classList.remove('view-enter');
    document.querySelector('.m-synopsis-view')?.classList.add(slide);
  } else {
    requestAnimationFrame(() => {
      const nl = document.querySelector('.series-list');
      if (nl) nl.scrollTop = scrollTop;
    });
  }
}

/* Plain clicks are handled in place; new-tab and other modified clicks stay native. */
function onPlainClick(link, handler) {
  link.addEventListener('click', e => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    handler();
  });
}

function renderSeriesDetail(app, slug, specificBookId) {
  const s = state.series.find(x => x.slug === slug);
  if (!s) { app.innerHTML = '<p class="empty-state">Series not found.</p>'; return; }
  const seriesPink = getSeriesAccent(s) === 'pinkgold';
  const isMobile = window.matchMedia('(max-width: 720px)').matches;

  const validBookId = (specificBookId && s.books.includes(specificBookId)) ? specificBookId : null;

  if (validBookId) {
    state.selectedSeriesBookId = validBookId;
  } else if (!state.selectedSeriesBookId || !s.books.includes(state.selectedSeriesBookId)) {
    state.selectedSeriesBookId = s.books[0];
  }

  const ordered = s.books
    .map(id => state.books[id]).filter(Boolean)
    .sort((a, b) => (a.series_index ?? 9999) - (b.series_index ?? 9999));

  /* ---------- MOBILE: two separate views ---------- */
  if (isMobile) {
    if (validBookId) {
      const sel = state.books[validBookId];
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
        <div class="synopsis-content m-synopsis" data-synopsis="${sel.hasComment ? sel.id : ''}"></div>
      `;
      fillSynopses(wrap);
      wrap.appendChild(similar(sel));
      addGlow(wrap, sel);

      const backBtn = wrap.querySelector('#m-back-to-list');
      if (backBtn) backBtn.onclick = () => {
        // Came from the list: step back so history doesn't pile up
        if (history.state && history.state.fromList) { history.back(); return; }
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
        { label: 'Series', href: '#/series' },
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
      const item = document.createElement('a');
      item.href = `#/series/${slug}/${b.id}`;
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
      onPlainClick(item, () => {
        rememberPlace(state._lastRenderHash);
        history.pushState({ fromList: true }, '', `#/series/${slug}/${b.id}`);
        render();
        window.scrollTo(0, 0);
      });
      listWrap.appendChild(item);
    });

    app.appendChild(listWrap);

    setBreadcrumb([
      { label: 'Series', href: '#/series' },
      { label: s.name, href: null },
    ]);
    return;
  }

  if (!validBookId) {
    const badge = s.complete ? 'Complete' : (s.gaps && s.gaps.length ? `${s.gaps.length} missing` : '');
    const page = document.createElement('div');
    page.className = seriesPink ? 'pink-accent' : '';
    page.innerHTML = `<h2 class="section-title">${esc(s.name)}</h2>
      <p class="series-sub">${esc(s.authors.join(', '))} · ${s.bookCount} book${s.bookCount === 1 ? '' : 's'}${badge ? ` <span class="badge">${badge}</span>` : ''}</p>`;
    const list = state.viewMode === 'list';
    const wrap = document.createElement('div');
    wrap.className = list ? 'catalog-list' : 'grid';
    ordered.forEach(b => {
      const a = document.createElement('a');
      a.href = `#/series/${slug}/${b.id}`;
      a.className = list ? 'catalog-item' : 'card';
      const meta = [b.series_index != null ? `#${b.series_index}` : '', b.year].filter(Boolean).join(' · ');
      a.innerHTML = list
        ? `${coverImg(b, 100, 'catalog-thumb')}<div class="catalog-info"><div class="catalog-title">${esc(b.title)}</div><div class="catalog-meta">${esc(meta)}</div></div>`
        : `${coverImg(b, 300, '')}<div class="title">${esc(b.title)}</div><div class="sub">${esc(meta)}</div>`;
      wrap.appendChild(a);
    });
    page.appendChild(wrap);
    app.appendChild(page);
    setBreadcrumb([{ label: 'Series', href: '#/series' }, { label: s.name, href: null }]);
    return;
  }

  /* ---------- DESKTOP: two-pane ---------- */
  const layout = document.createElement('div');
  layout.className = 'series-detail-layout' + (seriesPink ? ' pink-accent' : '');

  const listEl = document.createElement('div');
  listEl.className = 'series-list';
  ordered.forEach(b => {
    const item = document.createElement('a');
    item.href = `#/series/${slug}/${b.id}`;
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
    onPlainClick(item, () => selectSeriesBook(b.id));
    listEl.appendChild(item);
  });
  layout.appendChild(listEl);

  const sel = state.books[state.selectedSeriesBookId];
  if (!sel) { app.innerHTML = '<p class="empty-state">Book not found.</p>'; return; }

  const right = buildSeriesRightContent(s, ordered, sel);
  layout.appendChild(right);
  app.appendChild(layout);

  // The book list stays in view while the page scrolls
  const head = document.querySelector('header');
  const top = (getComputedStyle(head).position === 'sticky' ? head.offsetHeight : 0) + 12;
  listEl.style.top = `${top}px`;
  listEl.style.maxHeight = `calc(100vh - ${top + 12}px)`;
  requestAnimationFrame(() => {
    const on = listEl.querySelector('.selected');
    if (on) listEl.scrollTop = on.offsetTop - listEl.firstElementChild.offsetTop;
  });

  setBreadcrumb([
    { label: 'Series', href: '#/series' },
    { label: s.name, href: `#/series/${s.slug}` },
    { label: sel.title, href: null },
  ]);
}

/* Recently added (and its "All …" heading) belongs to page 1 of each list only. */
function appendRecent(app, kind, page) {
  const recent = page === 1 && !(state.filters.q || '').trim() ? recentEntries(kind) : [];
  if (!recent.length) return false;
  app.insertAdjacentHTML('beforeend', '<div class="section-title">Recently added</div>');
  app.appendChild(buildRow(recent, 'recent'));
  return true;
}

function renderList(app, list, key, type, label) {
  const { items, page, totalPages, total } = getPaginated(list, key);
  const featured = type === 'series' && page === 1 ? state.series.filter(s => s.featured) : [];
  if (featured.length) {
    app.insertAdjacentHTML('beforeend', '<div class="section-title">Featured</div>');
    appendItems(app, featured, 'featured', 'series');
  }
  const recent = appendRecent(app, type, page);
  if (featured.length || recent) app.insertAdjacentHTML('beforeend', `<div class="section-title">All ${label}</div>`);
  if (!list.length) {
    app.insertAdjacentHTML('beforeend', `<p class="empty-state">No ${label} match your filters.</p>`);
    return;
  }
  appendItems(app, items, type, type);
  const pg = renderPagination(key, page, totalPages, total);
  if (pg) app.appendChild(pg);
}

const renderSeriesList = app => renderList(app, getFilteredSortedSeries(), 'series', 'series', 'series');
const renderStandalones = app => renderList(app, getFilteredSortedStandalones(), 'standalones', 'book', 'standalones');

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
      <div class="synopsis-content" data-synopsis="${b.hasComment ? b.id : ''}"></div>
    </div>
  `;
  app.appendChild(layout);
  fillSynopses(layout);
  layout.querySelector('.detail-right').appendChild(similar(b));
  addGlow(layout, b);

  setBreadcrumb([
    { label: 'Standalones', href: '#/standalones' },
    { label: b.title, href: null },
  ]);
}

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

  const seriesObjs = a.series
    .map(slugS => state.series.find(x => x.slug === slugS))
    .filter(Boolean);

  if (seriesObjs.length) {
    const st = document.createElement('div');
    st.className = 'section-title'; st.textContent = 'Series';
    app.appendChild(st);
    const { items, page, totalPages, total } = getPaginated(seriesObjs, 'authorSeries');
    appendItems(app, items, 'authorSeries', 'series');
    const pg = renderPagination('authorSeries', page, totalPages, total);
    if (pg) app.appendChild(pg);
  }

  const seriesBookIds = new Set();
  state.series.forEach(s => s.books.forEach(id => seriesBookIds.add(id)));
  const sa = a.books.filter(id => !seriesBookIds.has(id));
  const standaloneObjs = sa.map(id => state.books[id]).filter(Boolean);

  if (standaloneObjs.length) {
    const st = document.createElement('div');
    st.className = 'section-title'; st.textContent = 'Standalones';
    app.appendChild(st);
    const { items, page, totalPages, total } = getPaginated(standaloneObjs, 'authorBooks');
    appendItems(app, items, 'authorBooks', 'book');
    const pg = renderPagination('authorBooks', page, totalPages, total);
    if (pg) app.appendChild(pg);
  }

  setBreadcrumb([
    { label: 'Authors', href: '#/authors' },
    { label: a.name, href: null },
  ]);
}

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
    const chip = document.createElement('a');
    chip.className = 'tag-chip';
    chip.innerHTML = `${esc(t.name)}<span class="tag-count">${t.count}</span>`;
    chip.href = `#/tags/${t.slug}`;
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
    const seriesArr = [...seriesSet.values()];
    const { items, page, totalPages, total } = getPaginated(seriesArr, 'tagSeries');
    appendItems(app, items, 'tagSeries', 'series');
    const pg = renderPagination('tagSeries', page, totalPages, total);
    if (pg) app.appendChild(pg);
  }

  if (standaloneBooks.length) {
    const st = document.createElement('div');
    st.className = 'section-title';
    st.textContent = `Standalones tagged “${tag.name}”`;
    app.appendChild(st);
    const { items, page, totalPages, total } = getPaginated(standaloneBooks, 'tagStandalones');
    appendItems(app, items, 'tagStandalones', 'book');
    const pg = renderPagination('tagStandalones', page, totalPages, total);
    if (pg) app.appendChild(pg);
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

function renderTierPage(app, slug) {
  const tier = slug === 'unranked' ? null : slug.toUpperCase();
  if (tier && !TIERS.includes(tier)) { app.innerHTML = '<p class="empty-state">No such tier.</p>'; return; }
  const name = tier ? `${tier} tier` : 'Unranked';
  setTitle(`${name} · My Tier-list`);
  const entries = visibleEntries().filter(e => (e.data.tier || null) === tier);

  app.insertAdjacentHTML('beforeend', `
    <a class="tier-back" href="#/tiers">← My Tier-list</a>
    <h2 class="section-title">${name} (${entries.length.toLocaleString()})</h2>`);

  if (!entries.length) {
    app.insertAdjacentHTML('beforeend', '<p class="empty-state">Nothing here matches.</p>');
    return;
  }
  const key = `tier-${slug}`;
  const { items, page, totalPages, total } = getPaginated(entries, key);
  app.appendChild(buildAll(items, key));
  const pg = renderPagination(key, page, totalPages, total);
  if (pg) app.appendChild(pg);
}

function renderStats(app) {
  const grid = document.createElement('div');
  grid.className = 'stats-grid wall-stats';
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
  const when = new Date(state.stats.generatedAt);
  note.textContent = isNaN(when) ? '' : `Updated ${when.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}`;
  app.appendChild(note);
}

function wallCover(book) {
  const url = coverUrl(book, 100);
  // alt is empty because the title is printed right under the cover, inside the same link
  if (url) return `<img loading="lazy" decoding="async" src="${url}" alt="" draggable="false">`;
  return `<div class="cover-placeholder">${esc((book.title || '?').trim().charAt(0).toUpperCase())}</div>`;
}

const WALL_BATCH = 200;

function wallItem({ book, href, isPink }) {
  const a = document.createElement('a');
  a.className = 'wall-item' + (isPink ? ' accent-pinkgold pink-accent' : (book.accent ? ` accent-${book.accent}` : ''));
  a.innerHTML = `
    ${wallCover(book)}
    <div class="wall-title">${esc(book.title)}</div>
  `;
  a.href = href;
  return a;
}

/* Thousands of covers at once is slow on a phone, so they are added in batches as the
   page is scrolled. The number shown is kept in state.pages, so Back restores it. */
function renderWall(app) {
  renderStats(app);

  const standalones = state.standalones.map(book => ({
    book, href: `#/standalone/${book.id}`, isPink: book.accent === 'pinkgold',
  }));
  const inSeries = [];
  state.series.forEach(s => {
    const seriesPink = getSeriesAccent(s) === 'pinkgold';
    s.books.forEach(id => {
      const book = state.books[id];
      if (book) inSeries.push({ book, href: `#/series/${s.slug}/${id}`, isPink: seriesPink || book.accent === 'pinkgold' });
    });
  });

  const sections = [
    [`Standalones (${standalones.length})`, standalones],
    [`Series (${inSeries.length} books)`, inSeries],
  ].filter(([, items]) => items.length)
    .map(([title, items]) => ({ title, items, shown: 0, grid: null }));

  if (!sections.length) {
    app.insertAdjacentHTML('beforeend', '<p class="empty-state">No books to display.</p>');
    return;
  }

  const total = standalones.length + inSeries.length;
  const body = document.createElement('div');
  const more = document.createElement('button'); // also works without scrolling, e.g. by keyboard
  more.type = 'button';
  more.className = 'tier-more log-more wall-more';
  more.textContent = 'Show more';
  app.append(body, more);

  let shown = 0;
  const fill = limit => {
    for (const s of sections) {
      if (shown >= limit) break;
      const next = s.items.slice(s.shown, s.shown + limit - shown);
      if (!next.length) continue;
      if (!s.grid) {
        body.insertAdjacentHTML('beforeend', `<div class="section-title">${s.title}</div>`);
        s.grid = document.createElement('div');
        s.grid.className = 'wall';
        body.appendChild(s.grid);
      }
      next.forEach(item => s.grid.appendChild(wallItem(item)));
      s.shown += next.length;
      shown += next.length;
    }
    more.hidden = shown >= total;
  };
  fill((state.pages.wall || 1) * WALL_BATCH);

  if (more.hidden) return;
  const grow = () => {
    state.pages.wall = (state.pages.wall || 1) + 1;
    fill(state.pages.wall * WALL_BATCH);
  };
  // Load the next batch shortly before the end of the page comes into view
  const watch = new IntersectionObserver(([entry]) => {
    if (!more.isConnected) { watch.disconnect(); return; }
    if (!entry.isIntersecting) return;
    grow();
    watch.unobserve(more);
    if (!more.hidden) watch.observe(more); // fires again if still in view
  }, { rootMargin: '800px' });
  more.onclick = grow;
  requestAnimationFrame(() => { if (more.isConnected) watch.observe(more); });
}

function renderSearchResults(app) {
  const { seriesList, standaloneList } = getVisibleSearchResults();

  if (seriesList.length) {
    const h = document.createElement('div');
    h.className = 'section-title';
    h.textContent = `Series (${seriesList.length})`;
    app.appendChild(h);
    const { items, page, totalPages, total } = getPaginated(seriesList, 'searchSeries');
    appendItems(app, items, 'searchSeries', 'series');
    const pg = renderPagination('searchSeries', page, totalPages, total);
    if (pg) app.appendChild(pg);
  }

  if (standaloneList.length) {
    const h = document.createElement('div');
    h.className = 'section-title';
    h.textContent = `Standalones (${standaloneList.length})`;
    app.appendChild(h);
    const { items, page, totalPages, total } = getPaginated(standaloneList, 'searchStandalones');
    appendItems(app, items, 'searchStandalones', 'book');
    const pg = renderPagination('searchStandalones', page, totalPages, total);
    if (pg) app.appendChild(pg);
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

  const isSeriesDetail = tab === 'series' && !!parts[2];
  const isReadingDetail = (tab === 'series' && !!parts[1])
    || (tab === 'standalone' && !!parts[1]);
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

  setTitle(TAB_TITLES[tab] || ''); // detail pages refine this via setBreadcrumb()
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
    tiers: 'tiers',
    wall: 'wall',
    log: 'log',
    home: 'home',
  };
  const activeTab = tabMap[tab] || tab;
  // Home needs only the search box, unless a filter set elsewhere is still active
  document.querySelector('header').classList.toggle('is-home', activeTab === 'home'
    && document.getElementById('clear-filters').hidden || !!state.filters.q);
  document.querySelectorAll('.tabs a').forEach(a => {
    const on = a.dataset.tab === activeTab;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });

  // The tier list filters within its tiers instead of showing unified results
  if (hasActiveFilters() && !isReadingDetail && tab !== 'tiers') {
    renderSearchResults(app);
    return;
  }

  if (tab === 'series' && parts[1]) return renderSeriesDetail(app, parts[1], parts[2]);
  if (tab === 'home') return renderHome(app);
  if (tab === 'series') return renderSeriesList(app);
  if (tab === 'standalones') return renderStandalones(app);
  if (tab === 'standalone' && parts[1]) return renderStandaloneDetail(app, parts[1]);
  if (tab === 'authors') return renderAuthors(app);
  if (tab === 'author' && parts[1]) return renderAuthorDetail(app, parts[1]);
  if (tab === 'tags' && parts[1]) return renderTagDetail(app, parts[1]);
  if (tab === 'tags') return renderTags(app);
  if (tab === 'tiers' && parts[1]) return renderTierPage(app, parts[1]);
  if (tab === 'tiers') return renderTierList(app);
  if (tab === 'log') return renderLog(app);
  if (tab === 'wall') return renderWall(app);

  app.innerHTML = '<p class="empty-state">Not found.</p>';
}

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
    if (!old) return;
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

export function render() {
  const hash = location.hash || '#/';
  const isLive = state._lastRenderHash === hash;
  state._lastRenderHash = hash;

  const app = document.getElementById('app');
  if (app) app.classList.toggle('live-view', isLive);

  const oldRects = isLive ? captureCardRects() : null;

  renderView();
  history.replaceState({ ...history.state, pages: { ...state.pages } }, '');

  if (isLive && oldRects && oldRects.size) {
    animateCardFlip(oldRects);
  }

  if (app && !isLive) {
    app.classList.remove('view-enter');
    if (state._vtCapturing) {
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

/* ============ Keeping your place ============ */
const places = new Map(); // hash -> { y, pages, rows }
const isDeeper = hash => /^#\/(series|standalone|author|tags|tiers)\/[^/]/.test(hash);

function rememberPlace(hash) {
  const rows = {};
  document.querySelectorAll('[data-row]').forEach(r => { rows[r.dataset.row] = r.scrollLeft; });
  places.set(hash, { y: window.scrollY, pages: { ...state.pages }, rows });
}

function markVisited() {
  history.replaceState({ ...history.state, seen: true }, '');
}

export function renderRoute() {
  const from = state._lastRenderHash || '#/';
  const to = location.hash || '#/';
  rememberPlace(from);

  // Restore on browser Back/Forward, and when returning up from a deeper page
  const traversed = !!(history.state && history.state.seen);
  const goingUp = isDeeper(from) && to !== '#/' && from.startsWith(to);
  const fromBook = /^#\/(series|standalone)\/[^/]/.test(from) && !/^#\/(series|standalone)\/[^/]/.test(to);
  const place = (traversed || goingUp || fromBook) ? places.get(to) : null;
  markVisited();

  const saved = (traversed && history.state.pages) || (place && place.pages);
  const run = () => {
    resetPages();
    Object.assign(state.pages, saved);
    window.scrollTo(0, 0);
    render();
    announceRoute();
    if (place) {
      document.querySelectorAll('[data-row]').forEach(r => { r.scrollLeft = place.rows[r.dataset.row] || 0; });
      window.scrollTo({ top: place.y, behavior: 'instant' });
    }
  };

  const canVT = typeof document.startViewTransition === 'function' && !prefersReducedMotion();
  if (!canVT) { run(); return; }

  document.startViewTransition(() => {
    state._vtCapturing = true;
    try { run(); }
    finally { state._vtCapturing = false; }
  });
}