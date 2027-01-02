import { BASE_URL } from './util.js';

const cache = new Map();

/* Synopses are separate files, loaded the first time they are needed. */
export function loadSynopsis(id) {
  if (!cache.has(id)) {
    const request = fetch(`${BASE_URL}data/synopsis/${encodeURIComponent(id)}.json`)
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => d.html);
    request.catch(() => cache.delete(id)); // let a later visit retry
    cache.set(id, request);
  }
  return cache.get(id);
}

const note = text => `<p style="color:var(--muted);font-style:italic;margin:0">${text}</p>`;

export function fillSynopses(root) {
  root.querySelectorAll('[data-synopsis]').forEach(el => {
    const id = el.dataset.synopsis;
    if (!id) { el.innerHTML = note('No synopsis available.'); return; }
    el.innerHTML = note('Loading…');
    loadSynopsis(id)
      .then(html => { el.innerHTML = html; })
      .catch(() => { el.innerHTML = note('Could not load the synopsis. Reload the page to try again.'); });
  });
}
