export function wireImageFades(root = document) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('img:not([data-fade-wired])').forEach(img => {
    img.dataset.fadeWired = '1';
    if (img.complete && img.naturalWidth > 0) return;
    img.classList.add('img-pending');
    const done = () => {
      img.classList.remove('img-pending');
      img.classList.add('img-loaded');
      img.addEventListener('animationend', () => {
        img.classList.remove('img-loaded');
      }, { once: true });
    };
    img.addEventListener('load', done, { once: true });
    img.addEventListener('error', done, { once: true });
    if (img.complete && img.naturalWidth > 0) done();
  });
}

export function initImageFadeObserver() {
  const app = document.getElementById('app');
  if (!app) return;
  wireImageFades(app);
  let raf = null;
  const obs = new MutationObserver(() => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      wireImageFades(app);
    });
  });
  obs.observe(app, { childList: true, subtree: true });
}