import { state } from './state.js';

/* Each pool entry is a page to open. Series count once, as a whole. */
function pool(kind) {
  const out = [];
  state.series.forEach(s => {
    if (kind === 'toread') {
      const id = s.books.find(i => state.books[i] && state.books[i].toread);
      if (id) out.push(`#/series/${s.slug}/${id}`);
    } else if (kind !== 'top' || s.tier === 'S' || s.tier === 'A') {
      out.push(`#/series/${s.slug}`);
    }
  });
  state.standalones.forEach(b => {
    if (kind === 'toread' ? b.toread : kind !== 'top' || b.tier === 'S' || b.tier === 'A') {
      out.push(`#/standalone/${b.id}`);
    }
  });
  return out;
}

export function initSurprise() {
  const btn = document.getElementById('surprise-btn');
  const menu = document.getElementById('surprise-menu');
  if (!btn || !menu) return;
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };

  btn.onclick = e => {
    e.stopPropagation();
    if (!menu.hidden) { close(); return; }
    menu.querySelectorAll('button').forEach(b => { b.disabled = !pool(b.dataset.pool).length; });
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
  };
  menu.addEventListener('click', e => {
    const choice = e.target.closest('button');
    if (!choice) return;
    const here = location.hash;
    const all = pool(choice.dataset.pool);
    const others = all.filter(h => h !== here && !here.startsWith(h + '/'));
    const list = others.length ? others : all;
    close();
    if (list.length) location.hash = list[Math.floor(Math.random() * list.length)];
  });
  document.addEventListener('click', e => { if (!menu.contains(e.target)) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  window.addEventListener('hashchange', close);
}
