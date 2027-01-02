export const BASE_URL = (window.LIBRARY_CONFIG && window.LIBRARY_CONFIG.baseUrl) || '';

export function slugify(s) {
  return String(s)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim()
    .replace(/[^\p{L}\p{M}\p{N}_\s-]/gu, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function debounce(fn, ms = 140) {
  let t = null;
  return (...args) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => { t = null; fn(...args); }, ms);
  };
}

export function prefersReducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

export function matchesSearch(text, q) {
  if (!q) return true;
  const fold = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return fold(text).includes(fold(q));
}

/* Alphabetical as a person would do it: 2 before 10, É next to E. */
export const compareText = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;

export function compareValues(a, b, dir) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === 'string' && typeof b === 'string') return compareText(a, b) * dir;
  if (a < b) return -1 * dir;
  if (a > b) return 1 * dir;
  return 0;
}

/* Plain text of an HTML string. DOMParser documents are inert: unlike setting
   innerHTML on a detached <div>, nothing in them loads or runs. */
export function stripHtml(html) {
  const spaced = String(html || '').replace(/<\/(p|div|li)>|<br\s*\/?>/gi, '$& ');
  const doc = new DOMParser().parseFromString(spaced, 'text/html');
  doc.querySelectorAll('script, style, noscript, template').forEach(n => n.remove());
  return (doc.body.textContent || '').trim();
}

export function parseRoute() {
  const hash = location.hash.slice(1) || '/';
  const parts = hash.split('/').filter(Boolean).map(p => {
    try { return decodeURIComponent(p); } catch { return p; }
  });
  return { parts, tab: parts[0] || 'home' };
}

export function coverUrl(book, size = 300) {
  const path = book && book.cover && book.cover[String(size)] ? book.cover[String(size)] : '';
  if (!path) return '';
  return BASE_URL + path;
}

export function coverImg(book, size, cls, lazy = true) {
  const url = coverUrl(book, size);
  const loading = lazy ? 'loading="lazy"' : '';
  const accent = book && book.accent ? `accent-${book.accent}` : '';
  const classes = [cls, accent].filter(Boolean).join(' ');
  if (!url) {
    const letter = (book && book.title ? book.title.trim()[0] : '?')?.toUpperCase() || '?';
    return `<div class="cover-placeholder ${classes}" aria-hidden="true">${esc(letter)}</div>`;
  }
  return `<img class="${classes}" src="${url}" alt="" ${loading} decoding="async" draggable="false">`;
}