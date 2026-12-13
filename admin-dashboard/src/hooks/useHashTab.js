import { useState, useEffect, useRef, useCallback, useMemo } from 'react';

/**
 * Hash-synced active tab for workspace-pattern pages.
 *
 * Reads the URL hash (e.g. /admin/settings#payments), lands on the matching
 * tab if the id is valid, otherwise falls back to defaultId or tabs[0].id.
 * On change, replaces the hash via history.replaceState so back-button
 * history stays tidy (one entry per page, not one per tab).
 *
 * Also returns a `scrollRef` to attach to your tab-strip scroll container
 * so the active tab auto-scrolls into view whenever it changes. Uses
 * inline:'nearest' so a mid-strip tap doesn't yank the strip sideways.
 *
 * Edge cases handled:
 *  - Hash points at a tab that doesn't exist → fall back to default and
 *    silently repair the URL.
 *  - Tabs array shrinks (a tab is removed) and the active tab disappears
 *    → fall back to default, don't leave the user on an invalid panel.
 *  - Browser back / forward changes the hash → the hook listens for the
 *    `hashchange` event and resyncs internal state so the UI follows.
 *    (replaceState from THIS hook doesn't fire hashchange, so we avoid an
 *    echo loop.)
 *  - SSR: `typeof window === 'undefined'` on initial render.
 *
 * Params
 *  - tabs: [{ id, ... }]. Only the ids are inspected.
 *  - defaultId: id to fall back to (defaults to tabs[0]?.id).
 *
 * Returns [activeId, setActiveId, scrollRef].
 */
export function useHashTab(tabs, defaultId = null) {
  const scrollRef = useRef(null);

  // Stable id set for validation. Memoised so an identical tabs prop
  // doesn't retrigger the fallback-repair effect on every render.
  const validIds = useMemo(() => new Set(tabs.map((t) => t.id)), [tabs]);
  const fallbackId = defaultId || tabs[0]?.id || null;

  const readHash = useCallback(() => {
    if (typeof window === 'undefined') return null;
    return (window.location.hash || '').replace('#', '') || null;
  }, []);

  const [activeId, setActiveIdInternal] = useState(() => {
    const hash = readHash();
    if (hash && validIds.has(hash)) return hash;
    return fallbackId;
  });

  // Public setter: ignores invalid ids so pages can't put themselves on a
  // non-existent tab. If a consumer really wants a tab that doesn't exist
  // yet (unlikely), add it to `tabs` first.
  const setActiveId = useCallback(
    (nextId) => {
      if (!validIds.has(nextId)) return;
      setActiveIdInternal(nextId);
    },
    [validIds],
  );

  // Repair: if the current tab disappears from the tabs array, fall back.
  useEffect(() => {
    if (activeId && !validIds.has(activeId) && fallbackId) {
      setActiveIdInternal(fallbackId);
    }
  }, [validIds, activeId, fallbackId]);

  // Write the hash. replaceState (not pushState) — tab switching shouldn't
  // pollute browser history.
  useEffect(() => {
    if (typeof window === 'undefined' || !activeId) return;
    const desired = `#${activeId}`;
    if (window.location.hash !== desired) {
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search + desired,
      );
    }
  }, [activeId]);

  // Listen for browser back/forward. Note: replaceState does NOT fire
  // hashchange, so an echo loop is impossible — only genuine navigation
  // or external `location.hash = …` writes trigger this handler.
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handler = () => {
      const hash = readHash();
      if (hash && validIds.has(hash)) {
        setActiveIdInternal(hash);
      } else if (fallbackId) {
        setActiveIdInternal(fallbackId);
      }
    };
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, [readHash, validIds, fallbackId]);

  // Pull the active tab into view when the scroll strip overflows.
  // block:'nearest' so vertical scroll isn't disturbed; inline:'nearest'
  // so a mid-strip tap doesn't yank sideways.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const active = root.querySelector('.ws-tab--active');
    if (!active || typeof active.scrollIntoView !== 'function') return;
    active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  return [activeId, setActiveId, scrollRef];
}
