import { prefersReducedMotion } from './util.js';

export function initHeaderScroll() {
  const header = document.querySelector('header');
  if (!header) return;
  let ticking = false;
  const update = () => {
    ticking = false;
    header.classList.toggle('scrolled', window.scrollY > 10);
  };
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  }, { passive: true });
  update();
}

export function initCoverTilt() {
  if (!window.matchMedia) return;
  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  if (prefersReducedMotion()) return;

  let activeStack = null;
  let activeTarget = null;
  let raf = null;
  let lastX = 0;
  let lastY = 0;

  const reset = () => {
    if (activeStack) {
      activeStack.classList.remove('tilting');
      activeStack.style.removeProperty('--tilt-x');
      activeStack.style.removeProperty('--tilt-y');
    }
    activeStack = null;
    activeTarget = null;
  };

  document.addEventListener('mousemove', (e) => {
    const target = e.target && e.target.closest ? e.target.closest('.card, .hall-item') : null;
    const stack = target && target.querySelector('.cover-stack');
    if (!stack || target.classList.contains('flip-moving')) {
      reset();
      return;
    }
    if (activeStack !== stack) reset();
    activeTarget = target;
    activeStack = stack;
    lastX = e.clientX;
    lastY = e.clientY;

    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      if (!activeStack || !activeTarget) return;
      const r = activeTarget.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const px = (lastX - r.left) / r.width - 0.5;
      const py = (lastY - r.top) / r.height - 0.5;
      activeStack.classList.add('tilting');
      activeStack.style.setProperty('--tilt-y', `${(px * 4).toFixed(2)}deg`);
      activeStack.style.setProperty('--tilt-x', `${(-py * 4).toFixed(2)}deg`);
    });
  }, { passive: true });

  document.documentElement.addEventListener('mouseleave', reset);
  window.addEventListener('scroll', reset, { passive: true, capture: true });
  window.addEventListener('hashchange', reset);
  window.addEventListener('resize', reset);
}

export function initKeyboardShortcuts() {
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented) return;
    const t = e.target;
    const typing = t && (
      t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' ||
      t.tagName === 'SELECT' || t.isContentEditable
    );
    if (typing) return;
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const search = document.getElementById('search');
      if (search && search.offsetParent !== null) {
        e.preventDefault();
        search.focus();
        search.select();
      }
    }
  });
}

export function initMotion() {
  initHeaderScroll();
  initCoverTilt();
  initKeyboardShortcuts();
}