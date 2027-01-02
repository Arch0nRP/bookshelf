import { esc, stripHtml } from './util.js';

let previewTimer = null;
let previewEl = null;

export function hidePreview() {
  if (previewTimer) { clearTimeout(previewTimer); previewTimer = null; }
  if (previewEl) { previewEl.remove(); previewEl = null; }
}

export function showPreview(html, title, anchorRect, isPink = false) {
  hidePreview();
  previewEl = document.createElement('div');
  previewEl.className = 'card-preview' + (isPink ? ' pink-accent' : '');
  previewEl.innerHTML = `<div class="preview-title">${title}</div><div class="preview-body">${esc(html)}</div>`;
  previewEl.style.top = '-9999px';
  previewEl.style.left = '-9999px';
  document.body.appendChild(previewEl);

  const pr = previewEl.getBoundingClientRect();
  let top = anchorRect.bottom + 10;
  let left = anchorRect.left + anchorRect.width / 2 - pr.width / 2;

  if (left < 8) left = 8;
  if (left + pr.width > window.innerWidth - 8) left = window.innerWidth - pr.width - 8;
  if (top + pr.height > window.innerHeight - 8) {
    top = anchorRect.top - pr.height - 10;
    if (top < 8) top = 8;
  }
  previewEl.style.top = top + 'px';
  previewEl.style.left = left + 'px';
}

export function attachPreview(card, html, title, isPink = false) {
  const text = stripHtml(html);
  if (!text) return;
  const truncated = text.length > 380 ? text.slice(0, 380) + '…' : text;
  const titleSafe = esc(title || '');
  card.addEventListener('mouseenter', () => {
    previewTimer = setTimeout(
      () => showPreview(truncated, titleSafe, card.getBoundingClientRect(), isPink),
      280
    );
  });
  card.addEventListener('mouseleave', hidePreview);
}