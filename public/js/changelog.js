import { state, getSeriesAccent } from './state.js';
import { BASE_URL, esc, coverImg } from './util.js';
import { attachPreview } from './preview.js';

const LIMIT = 15; // per group per day, until "Show all"
const GROUPS = [
  ['added', 'Added', 'added'],
  ['updated', 'Updated', 'updated'],
  ['completed', 'Series completed', 'series completed'],
  ['removed', 'Removed', 'removed'],
];

/* Kept after the first load so that Back returns to the same spot straight away. */
let cache = null;

/* Open months and expanded groups live in state.pages, which "keeping your place"
   saves and restores: 1 (or nothing) is the default, 2 is toggled. */
const toggled = key => state.pages[key] === 2;

const dateText = (date, options) =>
  new Date(date + 'T00:00').toLocaleDateString(undefined, options);

function bookItem(x, showWhat) {
  const book = state.books[x.id];
  const el = document.createElement(book ? 'a' : 'div');
  const isPink = !!book && book.accent === 'pinkgold';
  el.className = 'log-item' + (isPink ? ' pink-accent' : '');
  const title = book ? book.title : x.title;
  const what = showWhat && x.what && x.what.length
    ? `<span class="log-what">new ${esc(x.what.join(' and '))}</span>` : '';
  el.innerHTML = `${coverImg(book || { title }, 300, '')}<span class="log-title">${esc(title)}</span>${what}`;
  if (book) {
    const slug = state.bookToSeriesSlug[book.id];
    el.href = slug ? `#/series/${slug}/${book.id}` : `#/standalone/${book.id}`;
    attachPreview(el, book, isPink);
  }
  return el;
}

function seriesItem(x) {
  const s = state.series.find(y => y.slug === x.id);
  const first = s && state.books[s.firstBookId];
  const el = document.createElement(s ? 'a' : 'div');
  const isPink = !!s && getSeriesAccent(s) === 'pinkgold';
  el.className = 'log-item' + (isPink ? ' pink-accent' : '');
  const title = s ? s.name : x.title;
  el.innerHTML = `${coverImg(first || { title }, 300, '')}<span class="log-title">${esc(title)}</span>`;
  if (s) el.href = `#/series/${s.slug}`;
  return el;
}

/* Removed books have no page or cover any more, so they are just listed. */
function removedItem(x) {
  const li = document.createElement('li');
  li.textContent = x.title;
  return li;
}

function group(day, key, label) {
  const items = day[key];
  const wrap = document.createElement('div');
  wrap.innerHTML = `<h4>${label} (${items.length})</h4>`;
  const list = document.createElement(key === 'removed' ? 'ul' : 'div');
  list.className = key === 'removed' ? 'log-removed' : 'log-grid';
  const make = x => key === 'removed' ? removedItem(x)
    : key === 'completed' ? seriesItem(x) : bookItem(x, key === 'updated');
  wrap.appendChild(list);

  if (items.length <= LIMIT) {
    items.forEach(x => list.appendChild(make(x)));
    return wrap;
  }

  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'tier-more log-more'; // same look as "Show all" on the tier list
  const stateKey = `log:${day.date}:${key}`;
  const draw = () => {
    const all = toggled(stateKey);
    list.replaceChildren(...items.slice(0, all ? items.length : LIMIT).map(make));
    more.textContent = all ? 'Show fewer' : `Show all ${items.length}`;
    more.setAttribute('aria-expanded', String(all));
  };
  more.onclick = () => {
    state.pages[stateKey] = toggled(stateKey) ? 1 : 2;
    draw();
    // after "Show fewer" the button may be far above the window
    if (!toggled(stateKey)) more.scrollIntoView({ block: 'nearest' });
  };
  draw();
  wrap.appendChild(more);
  return wrap;
}

function month(key, days, isLatest) {
  const counts = GROUPS
    .map(([k, , word]) => [days.reduce((n, d) => n + (d[k] || []).length, 0), word])
    .filter(([n]) => n)
    .map(([n, word]) => `${n} ${word}`)
    .join(' · ');

  const box = document.createElement('details');
  box.className = 'log-month' + (isLatest ? '' : ' log-older');
  box.innerHTML = `<summary><h2 class="section-title">${esc(dateText(key + '-01', { month: 'long', year: 'numeric' }))}</h2>
    <span class="log-sum">${counts}</span></summary>`;

  // Older months are only built when opened
  let built = false;
  const build = () => {
    if (built || !box.open) return;
    built = true;
    days.forEach(day => {
      const section = document.createElement('section');
      section.className = 'log-day';
      section.innerHTML = `<h3>${esc(dateText(day.date, { day: 'numeric', month: 'long' }))}</h3>`;
      GROUPS.forEach(([k, label]) => {
        if (day[k] && day[k].length) section.appendChild(group(day, k, label));
      });
      box.appendChild(section);
    });
  };

  const stateKey = `logmonth:${key}`;
  box.open = isLatest !== toggled(stateKey);
  build();
  box.addEventListener('toggle', () => {
    state.pages[stateKey] = box.open === isLatest ? 1 : 2;
    build();
  });
  return box;
}

function draw(box, log) {
  if (!log.length) {
    box.innerHTML = '<p class="empty-state">No changes recorded yet. New books will appear here after your next export.</p>';
    return;
  }
  const months = new Map(); // the log is newest first, so the months are too
  log.forEach(day => {
    const key = day.date.slice(0, 7);
    if (!months.has(key)) months.set(key, []);
    months.get(key).push(day);
  });
  [...months].forEach(([key, days], i) => box.appendChild(month(key, days, i === 0)));
}

export async function renderLog(app) {
  const box = document.createElement('div');
  box.className = 'changelog';
  app.appendChild(box);
  if (!cache) {
    try {
      const r = await fetch(BASE_URL + 'data/changelog.json');
      if (r.ok) cache = await r.json();
    } catch { /* shown as empty; tried again next visit */ }
    if (!box.isConnected) return; // moved to another page while loading
  }
  draw(box, cache || []);
}
