// Phase 5 F5.2 — idle-prefetch the routes staff are most likely to
// navigate to next. Fires each `() => import(...)` factory from
// `requestIdleCallback` (with a setTimeout fallback for Safari) so it
// never competes with foreground work.
//
// Usage:
//   useRoutePrefetch([
//     () => import('./Orders'),
//     () => import('./Products'),
//   ]);
//
// Idempotent: a Vite-bundled dynamic import is internally cached, so
// re-calling the factory on subsequent renders is a no-op. We also
// guard with `hasRun` so StrictMode's double-invoke of effects doesn't
// duplicate the prefetches.
import { useEffect, useRef } from 'react';

const DEFAULT_DELAY_MS = 1200;

export function useRoutePrefetch(factories, { delay = DEFAULT_DELAY_MS } = {}) {
  const hasRun = useRef(false);
  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;
    if (!Array.isArray(factories) || factories.length === 0) return;

    const fire = () => {
      for (const factory of factories) {
        try { factory(); } catch { /* network/chunk errors are self-contained */ }
      }
    };

    // requestIdleCallback waits for the browser to have free time, then
    // fires our work. Safari doesn't support it; fall back to a short
    // timeout so mobile staff still get prefetch.
    const w = typeof window !== 'undefined' ? window : undefined;
    if (!w) return;
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(fire, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const id = setTimeout(fire, delay);
    return () => clearTimeout(id);
  }, [factories, delay]);
}

export default useRoutePrefetch;
