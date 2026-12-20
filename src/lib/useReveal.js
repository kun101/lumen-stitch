import { useEffect, useRef } from 'react';

// Fade sections in as they scroll into view.
export function useReveal(deps = []) {
  const observerRef = useRef(null);
  const observedRef = useRef(null);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    const observed = new WeakSet();
    const observer = new IntersectionObserver(
      (entries) => {
        let visibleIndex = 0;
        entries.forEach((entry) => {
          const bottom = entry.rootBounds?.bottom ?? window.innerHeight - 40;
          if (entry.isIntersecting || entry.boundingClientRect.top < bottom) {
            const el = entry.target;
            el.style.transitionDelay = `${(visibleIndex % 4) * 60}ms`;
            visibleIndex += 1;
            el.classList.add('is-visible');
            observer.unobserve(el);
          }
        });
      },
      { rootMargin: '0px 0px -40px 0px', threshold: 0 },
    );

    observerRef.current = observer;
    observedRef.current = observed;

    return () => {
      observer.disconnect();
      observerRef.current = null;
      observedRef.current = null;
    };
  }, []);

  useEffect(() => {
    const elements = document.querySelectorAll('.reveal:not(.is-visible)');
    if (typeof IntersectionObserver === 'undefined') {
      elements.forEach((el) => {
        el.classList.add('is-visible');
      });
      return;
    }

    const observer = observerRef.current;
    const observed = observedRef.current;
    if (!observer || !observed) return;

    elements.forEach((el) => {
      if (!observed.has(el)) {
        observed.add(el);
        observer.observe(el);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
