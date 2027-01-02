import { state } from './state.js';
import { esc, coverImg } from './util.js';

/* Up to 6 related books: rare shared tags count more, same author gets a boost. */
export function similar(book) {
  const total = Object.keys(state.books).length;
  const tags = new Set((book.tags || []).map(t => t.toLowerCase().trim()));
  const own = state.bookToSeriesSlug[book.id];
  const best = new Map(); // one entry per series or standalone
  Object.values(state.books).forEach(b => {
    const slug = state.bookToSeriesSlug[b.id];
    if (b.id === book.id || (own && slug === own)) return;
    let score = (b.authors || []).some(a => (book.authors || []).includes(a)) ? 3 : 0;
    new Set((b.tags || []).map(t => t.toLowerCase().trim())).forEach(t => {
      if (tags.has(t) && state.tags[t]) score += Math.log(total / state.tags[t].count);
    });
    const key = slug || b.id;
    if (score >= 1.5 && score > (best.get(key)?.score || 0)) best.set(key, { b, slug, score });
  });
  const box = document.createElement('div');
  box.className = 'similar-box';
  const top = [...best.values()].sort((a, b) => b.score - a.score).slice(0, 6);
  if (top.length) box.innerHTML = `<h3 class="section-title">More like this</h3><div class="similar">${top.map(({ b, slug }) => {
    const name = slug ? state.series.find(s => s.slug === slug).name : b.title;
    return `<a href="${slug ? `#/series/${slug}` : `#/standalone/${b.id}`}">${coverImg(b, 300, '')}<span>${esc(name)}</span></a>`;
  }).join('')}</div>`;
  return box;
}
