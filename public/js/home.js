import { state } from './state.js';
import { esc, coverImg, prefersReducedMotion } from './util.js';

const FORTUNES = [
  'Your next favourite book is already on the shelf.', 'A plot twist approaches. Bring snacks.',
  '"One more chapter" will not be one more chapter.', 'Beware a cliffhanger near bedtime.',
  'The cat has read your to-read list. The cat is judging.', 'A side character will steal your heart.'];
const pick = a => a[Math.floor(Math.random() * a.length)];
const bits = (n, cls) => Array.from({ length: n }, () =>
  `<i class="${cls}" style="left:${(Math.random() * 100).toFixed(1)}%;--t:${(Math.random() * 60).toFixed(0)}%;--d:-${(Math.random() * 9).toFixed(1)}s"></i>`).join('');

const CAT = `<svg viewBox="0 0 160 100" aria-hidden="true">
<path class="tail" d="M128 84C158 86 156 44 140 50" fill="none" stroke="currentColor" stroke-width="11" stroke-linecap="round"/>
<g class="body"><path d="M40 94C36 56 66 42 94 46S138 70 134 94Z"/><path class="stripe" d="M84 48q7 10 2 20M100 50q8 9 5 20M115 59q7 7 5 17"/></g>
<g class="head"><path class="ear" d="M27 52L25 22L48 40Z"/><path class="ear r" d="M56 40L78 24L76 54Z"/><circle cx="52" cy="62" r="27"/>
<path class="inner" d="M30 44l-1-15 12 10zM63 39l11-8-1 16z"/><ellipse class="muzzle" cx="52" cy="73" rx="13" ry="9"/><path class="nose" d="M48 68h8l-4 5z"/>
<path class="line" d="M52 73q-3 6-8 3M52 73q3 6 8 3M36 70l-22-3M36 75l-20 5M68 70l22-3M68 75l20 5"/>
<path class="line shut" d="M35 60q6 5 12 0M57 60q6 5 12 0"/>
<g class="open"><ellipse class="eye" cx="41" cy="60" rx="6.5" ry="7"/><ellipse class="eye" cx="63" cy="60" rx="6.5" ry="7"/><g class="pupils"><ellipse cx="41" cy="60" rx="2.2" ry="5.5"/><ellipse cx="63" cy="60" rx="2.2" ry="5.5"/></g></g></g>
<ellipse cx="45" cy="94" rx="13" ry="6"/><ellipse cx="75" cy="94" rx="13" ry="6"/>
<g class="zzz"><text x="80" y="36">z</text><text x="92" y="24">z</text><text x="106" y="12">Z</text></g></svg>`;

function banner() {
  const books = Object.values(state.books).filter(b => b.added)
    .sort((a, b) => String(b.added).localeCompare(String(a.added))).slice(0, 15);
  if (!books.length) return '';
  const copies = Math.max(2, Math.ceil(20 / books.length)); // enough to overflow wide screens
  const set = i => books.map(b => {
    const s = state.bookToSeriesSlug[b.id];
    return `<a href="${s ? `#/series/${s}/${b.id}` : `#/standalone/${b.id}`}" title="${esc(b.title)}" aria-label="${esc(b.title)}" ${i ? 'aria-hidden="true" tabindex="-1"' : ''}>${coverImg(b, 300, '', false)}</a>`;
  }).join('');
  return `<h2 class="section-title">Recently added</h2><div class="marquee" data-count="${books.length}">${Array.from({ length: copies }, (_, i) => set(i)).join('')}</div>`;
}

/* Drifts left and wraps after one full set, so the loop has no visible seam. */
function scrollStrip(strip, home) {
  if (!strip) return;
  let pos = 0, last = performance.now(), held = false;
  const hold = v => () => { held = v; };
  strip.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') held = true; });
  ['pointerleave', 'pointerup', 'pointercancel', 'focusout'].forEach(n => strip.addEventListener(n, hold(false)));
  ['pointerdown', 'focusin'].forEach(n => strip.addEventListener(n, hold(true)));
  const tick = now => {
    if (!strip.isConnected) return;
    const dt = Math.min(now - last, 100); last = now;
    const first = strip.children[0], next = strip.children[+strip.dataset.count];
    const loop = next.offsetLeft - first.offsetLeft;
    if (Math.abs(strip.scrollLeft - pos) > 2) pos = strip.scrollLeft; // the visitor swiped
    if (!held && home.classList.contains('live')) pos += dt * 0.035; // 35px a second
    if (loop > 0 && pos >= loop) pos -= loop;
    strip.scrollLeft = pos;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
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
  el.className = 'home';
  app.appendChild(el);

  // Desktop: size the page to whatever is left under the header
  const fit = () => {
    if (!el.isConnected) { window.removeEventListener('resize', fit); return; }
    el.style.setProperty('--home-h', `${window.innerHeight - document.querySelector('header').offsetHeight - 18}px`);
  };
  window.addEventListener('resize', fit);
  fit();

  // Follows the device's reduced-motion setting until the visitor chooses
  let live = (localStorage.getItem('homeMotion') ?? (prefersReducedMotion() ? 'off' : 'on')) === 'on';
  const toggle = document.createElement('button');
  toggle.className = 'page-btn motion-toggle';
  const apply = () => {
    el.classList.toggle('live', live);
    toggle.textContent = live ? 'Pause animations' : 'Play animations';
  };
  toggle.onclick = () => { live = !live; localStorage.setItem('homeMotion', live ? 'on' : 'off'); apply(); };
  el.prepend(toggle);
  apply();
  scrollStrip(el.querySelector('.marquee'), el);

  const cat = el.querySelector('.cat');
  const say = cat.querySelector('span');
  let pets = 0;
  cat.onclick = () => {
    const awake = cat.classList.contains('awake');
    pets = awake ? pets + 1 : 0;
    cat.classList.add('awake');
    say.textContent = !awake ? pick(['Mrrp?', 'Do you mind?', 'Is it dinner?']) : pets > 1 ? 'Purrrr ♥' : 'Hmm. Continue.';
    cat.classList.toggle('happy', pets > 1);
    clearTimeout(cat.timer);
    cat.timer = setTimeout(() => { cat.classList.remove('awake', 'happy'); say.textContent = ''; }, 4000);
  };
  el.onpointermove = e => { // awake eyes follow the pointer
    const r = cat.getBoundingClientRect();
    const clamp = v => Math.max(-1, Math.min(1, v / 200));
    cat.querySelector('.pupils').style.transform = `translate(${clamp(e.clientX - r.x - r.width / 3) * 3}px, ${clamp(e.clientY - r.y - r.height / 2) * 2}px)`;
  };
  const cookie = el.querySelector('.cookie');
  cookie.onclick = () => {
    cookie.classList.remove('crack'); void cookie.offsetWidth; cookie.classList.add('crack');
    el.querySelector('.fortune').textContent = pick(FORTUNES);
  };
  el.querySelector('.candle').onclick = () => document.getElementById('theme-toggle').click();

  if (!live) return;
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
