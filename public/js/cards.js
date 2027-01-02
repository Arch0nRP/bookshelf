import { state, getSeriesAccent, getSeriesBooksForMosaic } from './state.js';
import { esc, coverImg } from './util.js';
import { attachPreview } from './preview.js';

function getSeriesBadgeHtml(s, showCount = false) {
  const gapCount = (s.gaps && s.gaps.length) || 0;
  if (s.complete) return `<span class="badge complete">Complete</span>`;
  if (s.totalKnown && s.bookCount < s.totalKnown)
    return `<span class="badge">${s.bookCount} of ${s.totalKnown}</span>`;
  if (gapCount)
    return `<span class="badge">${s.bookCount} · ${gapCount} gap${gapCount > 1 ? 's' : ''}</span>`;
  if (!showCount) return ''; // list rows already say how many books
  return `<span class="badge">${s.bookCount} book${s.bookCount === 1 ? '' : 's'}</span>`;
}

export function renderSeriesMosaic(s) {
  const books = getSeriesBooksForMosaic(s);
  const isPink = getSeriesAccent(s) === 'pinkgold';
  const withAccent = (b, cls) => {
    if (!b) return '';
    const book = isPink && b.accent !== 'pinkgold' ? { ...b, accent: 'pinkgold' } : b;
    return coverImg(book, 300, cls);
  };
  const back = withAccent(books[2], 'back');
  const mid = withAccent(books[1], 'mid');
  const front = withAccent(books[0], 'front');
  return `<div class="cover-stack">${back}${mid}${front}</div>`;
}

export function renderSeriesCard(s, i = 0, keyPrefix = 'series') {
  const card = document.createElement('div');
  const isPink = getSeriesAccent(s) === 'pinkgold';
  card.className = 'card' + (isPink ? ' pink-accent' : '');
  card.dataset.cardKey = `${keyPrefix}:${s.slug}`;
  card.style.animationDelay = `${Math.min(i * 20, 400)}ms`;

  const badge = getSeriesBadgeHtml(s, true);

  card.innerHTML = `
    ${renderSeriesMosaic(s)}
    <div class="title">${esc(s.name)}</div>
    <div class="sub">${esc(s.authors.join(', '))}</div>
    <div class="card-meta">${badge}</div>
  `;

  const firstBook = state.books[s.firstBookId];
  if (firstBook && firstBook.comment) {
    attachPreview(card, firstBook.comment, firstBook.title, isPink);
  }

  card.onclick = () => { location.hash = `#/series/${s.slug}`; };
  return card;
}

export function renderBookCard(b, i = 0, keyPrefix = 'book') {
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

/* ============ List-view row renderers ============ */

export function renderSeriesListItem(s, i = 0, keyPrefix = 'series') {
  const isPink = getSeriesAccent(s) === 'pinkgold';
  const row = document.createElement('div');
  row.className = 'catalog-item' + (isPink ? ' pink-accent' : '');
  row.dataset.cardKey = `${keyPrefix}:${s.slug}`;

  const firstBook = state.books[s.firstBookId]
    || (s.books || []).map(id => state.books[id]).filter(Boolean)[0]
    || { title: s.name };

  const metaParts = [esc((s.authors || []).join(', '))];
  metaParts.push(`${s.bookCount} book${s.bookCount > 1 ? 's' : ''}`);
  if (s.type) metaParts.push(esc(s.type));
  if (s.earliestYear) metaParts.push(esc(s.earliestYear));

  row.innerHTML = `
    ${coverImg(firstBook, 100, 'catalog-thumb')}
    <div class="catalog-info">
      <div class="catalog-title">${esc(s.name)}${getSeriesBadgeHtml(s)}</div>
      <div class="catalog-meta">${metaParts.join(' · ')}</div>
    </div>
  `;

  const fb = state.books[s.firstBookId];
  if (fb && fb.comment) {
    attachPreview(row, fb.comment, fb.title, isPink);
  }

  row.onclick = () => { location.hash = `#/series/${s.slug}`; };
  return row;
}

export function renderBookListItem(b, i = 0, keyPrefix = 'book') {
  const isPink = b.accent === 'pinkgold';
  const row = document.createElement('div');
  row.className = 'catalog-item' + (isPink ? ' pink-accent' : '');
  row.dataset.cardKey = `${keyPrefix}:${b.id}`;

  const metaParts = [];
  if (b.authors && b.authors.length) metaParts.push(esc(b.authors.join(', ')));
  if (b.year) metaParts.push(esc(b.year));
  if (b.type) metaParts.push(esc(b.type));

  const tags = (b.tags || [])
    .slice(0, 4)
    .map(t => `<span class="tag">${esc(t)}</span>`)
    .join('');

  row.innerHTML = `
    ${coverImg(b, 100, 'catalog-thumb')}
    <div class="catalog-info">
      <div class="catalog-title">${esc(b.title)}</div>
      <div class="catalog-meta">${metaParts.join(' · ')}</div>
      ${tags ? `<div class="catalog-tags">${tags}</div>` : ''}
    </div>
  `;

  if (b.comment) attachPreview(row, b.comment, b.title, isPink);
  row.onclick = () => { location.hash = `#/standalone/${b.id}`; };
  return row;
}