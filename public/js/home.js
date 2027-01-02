import { state } from './state.js';
import { esc, coverImg, prefersReducedMotion } from './util.js';

const FORTUNES = [
  'Your next favourite book is already on the shelf.', 'A plot twist approaches. Bring snacks.',
  '"One more chapter" will not be one more chapter.', 'Beware a cliffhanger near bedtime.',
  'The cat has read your to-read list. The cat is judging.', 'A side character will steal your heart.'];
const pick = a => a[Math.floor(Math.random() * a.length)];
const bits = (n, cls) => Array.from({ length: n }, () =>
  `<i class="${cls}" style="left:${(Math.random() * 100).toFixed(1)}%;--t:${(Math.random() * 60).toFixed(0)}%;--d:-${(Math.random() * 9).toFixed(1)}s"></i>`).join('');

const CAT = `<svg viewBox="0 0 120 70" aria-hidden="true"><path class="tail" d="M92 58q26 4 20-18" fill="none" stroke="currentColor" stroke-width="8" stroke-linecap="round"/><g class="body"><ellipse cx="66" cy="50" rx="36" ry="18"/><circle cx="34" cy="44" r="17"/><path d="M19 38l2-20 14 11zM35 28l13-10 2 21z"/></g><g class="shut"><path d="M25 45q4 3 8 0M38 45q4 3 8 0"/></g><g class="open"><circle cx="29" cy="44" r="3"/><circle cx="42" cy="44" r="3"/></g></svg>`;

function banner() {
  const books = Object.values(state.books).filter(b => b.added)
    .sort((a, b) => String(b.added).localeCompare(String(a.added))).slice(0, 20);
  const set = copy => books.map(b => {
    const s = state.bookToSeriesSlug[b.id];
    return `<a href="${s ? `#/series/${s}/${b.id}` : `#/standalone/${b.id}`}" title="${esc(b.title)}" aria-label="${esc(b.title)}" ${copy ? 'class="copy" aria-hidden="true" tabindex="-1"' : ''}>${coverImg(b, 300, '')}</a>`;
  }).join('');
  return books.length ? `<h2 class="section-title">Recently added</h2><div class="marquee"><div class="track">${set(false)}${set(true)}</div></div>` : '';
}

export function renderHome(app) {
  const h = new Date().getHours();
  const time = h >= 5 && h < 8 ? 'dawn' : h >= 8 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night';
  const greet = h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : h >= 17 && h < 22 ? 'Good evening' : 'Up late reading?';
  const weather = pick(['clear', 'rain', 'snow']);
  const el = document.createElement('div');
  el.innerHTML = `${banner()}
  <section class="nook">
    <h2>${greet}</h2>
    <div class="totals">${[['books', state.stats.totalBooks], ['series', state.stats.totalSeries], ['standalones', state.stats.totalStandalones]]
      .map(([l, n]) => `<span><b data-n="${n || 0}">${n || 0}</b> ${l}</span>`).join('')}</div>
    <div class="window ${time}">
      <i class="orb"></i><i class="cloud"></i><i class="cloud two"></i>
      ${time === 'night' ? bits(30, 'star') + '<i class="shooting"></i>' : ''}
      ${weather === 'clear' ? '' : bits(45, weather)}
    </div>
    <div class="sill">
      <button class="cat" aria-label="Wake the cat">${CAT}<span></span></button>
      <button class="cookie" aria-label="Crack a fortune cookie">🥠</button>
      <button class="candle" aria-label="Toggle theme"><i></i></button>
    </div>
    <p class="fortune" aria-live="polite">Crack the cookie for your fortune.</p>
    ${bits(18, time === 'night' ? 'firefly' : 'mote')}
  </section>`;
  app.appendChild(el);

  const cat = el.querySelector('.cat');
  cat.onclick = () => {
    cat.classList.add('awake');
    cat.querySelector('span').textContent = pick(['Mrrp.', 'Do you mind?', 'Feed me, then we talk.']);
    clearTimeout(cat.timer);
    cat.timer = setTimeout(() => { cat.classList.remove('awake'); cat.querySelector('span').textContent = ''; }, 2500);
  };
  const cookie = el.querySelector('.cookie');
  cookie.onclick = () => {
    cookie.classList.remove('crack'); void cookie.offsetWidth; cookie.classList.add('crack');
    el.querySelector('.fortune').textContent = pick(FORTUNES);
  };
  el.querySelector('.candle').onclick = () => document.getElementById('theme-toggle').click();

  if (prefersReducedMotion()) return;
  const start = performance.now();
  const step = now => {
    const p = Math.max(0, Math.min(1, (now - start) / 1200));
    el.querySelectorAll('[data-n]').forEach(b => { b.textContent = Math.round(b.dataset.n * p); });
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/* Secret word: type "read" on Home and books rain down. */
let typed = '';
document.addEventListener('keydown', e => {
  if (!['', '#/'].includes(location.hash) || e.target.closest('input, select, textarea') || prefersReducedMotion()) return;
  typed = (typed + e.key.toLowerCase()).slice(-4);
  if (typed !== 'read') return;
  const rain = document.createElement('div');
  rain.className = 'book-rain';
  rain.innerHTML = bits(40, 'drop').replaceAll('></i>', '>📚</i>');
  document.body.appendChild(rain);
  setTimeout(() => rain.remove(), 5000);
});
