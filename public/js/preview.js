import { esc, stripHtml } from './util.js';
import { loadSynopsis } from './synopsis.js';

let previewTimer = null;
let previewEl = null;
let hoverId = 0;

export function hidePreview() {
  hoverId++;
  if (previewTimer) { clearTimeout(previewTimer); previewTimer = null; }
  if (previewEl) { previewEl.remove(); previewEl = null; }
}

function showPreviewKeepingHover(html, title, anchorRect, isPink = false) {
  if (previewEl) previewEl.remove();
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

export function attachPreview(card, book, isPink = false) {
  if (!book || !book.hasComment) return;
  card.addEventListener('mouseenter', () => {
    if (window.matchMedia('(hover: none)').matches) return;
    hidePreview();
    previewTimer = setTimeout(async () => {
      const mine = hoverId;
      const html = await loadSynopsis(book.id).catch(() => '');
      const text = stripHtml(html);
      if (!text || mine !== hoverId || !card.isConnected) return;
      const short = text.length > 380 ? text.slice(0, 380) + '…' : text;
      showPreviewKeepingHover(short, esc(book.title || ''), card.getBoundingClientRect(), isPink);
    }, 280);
  });
  card.addEventListener('mouseleave', hidePreview);
}
