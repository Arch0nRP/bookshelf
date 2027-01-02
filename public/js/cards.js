import { state, getSeriesAccent, getSeriesBooksForMosaic } from './state.js';
import { esc, coverImg } from './util.js';
import { attachPreview } from './preview.js';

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