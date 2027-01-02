import { BASE_URL } from './util.js';

const cache = new Map();

/* Synopses come from Calibre comments and are inserted as HTML, so they are cleaned
   first: only the tags below survive, and the only attribute kept is a web/mail link's
   href. Scripts, styles, images, forms, inline styles and event handlers are all dropped.
   Unknown tags are unwrapped (their text stays). */
const XHTML = 'http://www.w3.org/1999/xhtml';
const ALLOWED = new Set([
  'A', 'ABBR', 'B', 'BLOCKQUOTE', 'BR', 'CODE', 'DEL', 'DIV', 'EM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'HR', 'I', 'INS', 'LI', 'OL', 'P', 'PRE', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP',
  'TABLE', 'TBODY', 'TD', 'TH', 'THEAD', 'TR', 'U', 'UL',
]);
const DROP = new Set([
  'SCRIPT', 'STYLE', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'NOSCRIPT', 'TEMPLATE',
  'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION', 'LINK', 'META', 'BASE',
  'TITLE', 'HEAD', 'AUDIO', 'VIDEO', 'CANVAS', 'APPLET', 'IMG', 'PICTURE', 'SOURCE',
]);
const SAFE_HREF = /^(https?:|mailto:)/i;

export function sanitizeHtml(html) {
  const src = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const outDoc = document.implementation.createHTMLDocument('');
  const out = outDoc.createElement('div');

  const walk = (from, to) => {
    for (const node of from.childNodes) {
      if (node.nodeType === 3) { to.appendChild(outDoc.createTextNode(node.data)); continue; }
      if (node.nodeType !== 1) continue; // comments, processing instructions
      const tag = node.localName.toUpperCase();
      if (node.namespaceURI !== XHTML || DROP.has(tag)) continue;
      if (!ALLOWED.has(tag)) { walk(node, to); continue; }

      if (tag === 'A') {
        const href = (node.getAttribute('href') || '').trim();
        if (!SAFE_HREF.test(href.replace(/[\u0000-\u001f\u007f\s]/g, ''))) { walk(node, to); continue; }
        const a = outDoc.createElement('a');
        a.setAttribute('href', href);
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
        walk(node, a);
        to.appendChild(a);
        continue;
      }
      const el = outDoc.createElement(tag.toLowerCase());
      walk(node, el);
      to.appendChild(el);
    }
  };
  walk(src.body, out);
  return out.innerHTML;
}

/* Synopses are separate files, loaded the first time they are needed. */
export function loadSynopsis(id) {
  if (!cache.has(id)) {
    const request = fetch(`${BASE_URL}data/synopsis/${encodeURIComponent(id)}.json`)
      .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(d => sanitizeHtml(d.html));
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
