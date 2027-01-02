import { state } from './state.js';
import { getVisibleSearchResults, getSortState } from './filters.js';
import { compareValues, esc } from './util.js';
import {
  renderSeriesCard, renderBookCard, renderSeriesListItem, renderBookListItem
} from './cards.js';

export const TIERS = ['S', 'A', 'B', 'C', 'D', 'E'];
const ROW_LIMIT = 16;

/* An "entry" is a whole series or one standalone. */
const asSeries = data => ({ kind: 'series', data });
const asBook = data => ({ kind: 'book', data });

const SORT_KEYS = {
  name: e => (e.data.name || e.data.title).toLowerCase(),
  author: e => (e.data.authors[0] || '').toLowerCase(),
  count: e => e.data.bookCount || 1,
  year: e => e.data.earliestYear || e.data.year,
  type: e => e.data.type,
};

/* Everything that passes the current search and filters, in one sorted list. */
export function visibleEntries() {
  const { seriesList, standaloneList } = getVisibleSearchResults();
  const { key, dir } = getSortState();
  const get = SORT_KEYS[key] || SORT_KEYS.name;
  return [...seriesList.map(asSeries), ...standaloneList.map(asBook)]
    .sort((a, b) => compareValues(get(a), get(b), dir));
}

export function recentEntries(kind) {
  return (kind === 'series' ? state.series.map(asSeries) : state.standalones.map(asBook))
    .filter(e => e.data.added)
    .sort((a, b) => String(b.data.added).localeCompare(String(a.data.added)))
    .slice(0, ROW_LIMIT);
}

function card(e, i, prefix, list) {
  if (e.kind === 'series') return (list ? renderSeriesListItem : renderSeriesCard)(e.data, i, prefix);
  return (list ? renderBookListItem : renderBookCard)(e.data, i, prefix);
}

/* On desktop, covers that wrap out of view are also taken out of the tab order. */
const rowSizes = new ResizeObserver(changes => changes.forEach(({ target }) => {
  const top = target.firstElementChild?.offsetTop;
  [...target.children].forEach(c => { c.inert = c.offsetTop > top; });
}));

/* One line of covers: clipped to fit on desktop, swipeable on mobile (see CSS). */
export function buildRow(entries, prefix) {
  const row = document.createElement('div');
  row.className = 'shelf-row';
  row.dataset.row = prefix;
  entries.slice(0, ROW_LIMIT).forEach((e, i) => row.appendChild(card(e, i, prefix, false)));
  rowSizes.observe(row);
  return row;
}

export function buildAll(entries, prefix) {
  const list = state.viewMode === 'list';
  const wrap = document.createElement('div');
  wrap.className = list ? 'catalog-list' : 'grid';
  entries.forEach((e, i) => wrap.appendChild(card(e, i, prefix, list)));
  return wrap;
}

export function renderTierList(app) {
  const entries = visibleEntries();
  TIERS.forEach(t => {
    const inTier = entries.filter(e => e.data.tier === t);
    const section = document.createElement('section');
    section.className = 'tier';
    section.innerHTML = `
      <div class="tier-head">
        <h2 class="tier-letter">${t}</h2>
        <span class="tier-count">${inTier.length}</span>
        ${inTier.length ? `<a class="tier-more" href="#/tiers/${t.toLowerCase()}">Show all</a>` : ''}
      </div>`;
    if (inTier.length) section.appendChild(buildRow(inTier, `tier${t}`));
    else section.insertAdjacentHTML('beforeend',
      `<p class="tier-empty">Nothing here. Add the tag <code>${esc('tier.' + t)}</code> in Calibre.</p>`);
    app.appendChild(section);
  });

  const unranked = entries.filter(e => !e.data.tier).length;
  if (unranked) {
    app.insertAdjacentHTML('beforeend',
      `<p class="tier-unranked"><a href="#/tiers/unranked">Unranked (${unranked.toLocaleString()})</a></p>`);
  }
}
