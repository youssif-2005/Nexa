import { useEffect, type RefObject } from 'react';

/**
 * Fades `.reveal` elements in once as they scroll into view, including ones rendered later
 * (e.g. after data loads). Does nothing under reduced motion or without IntersectionObserver,
 * so content is never hidden.
 */
export function useReveal(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current;
    if (!el || !('IntersectionObserver' in window)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const seen = new WeakSet<Element>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            io.unobserve(entry.target);
          }
        }
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.1 },
    );
    const observeAll = () =>
      el.querySelectorAll('.reveal').forEach((node) => {
        if (!seen.has(node)) {
          seen.add(node);
          io.observe(node);
        }
      });

    observeAll();
    const mo = new MutationObserver(observeAll);
    mo.observe(el, { childList: true, subtree: true });
    el.setAttribute('data-reveal-ready', '');
    return () => {
      io.disconnect();
      mo.disconnect();
      el.removeAttribute('data-reveal-ready');
    };
  }, [root]);
}
