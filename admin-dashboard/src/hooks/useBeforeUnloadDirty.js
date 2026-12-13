import { useEffect } from 'react';

/**
 * Attach a beforeunload warning while `dirty` is true. Covers close / reload
 * / address-bar nav. SPA navigation inside the dashboard is governed by
 * React Router and left to the caller to intercept if needed; hash swaps
 * (tab switches) don't trigger beforeunload anyway, which keeps workspace
 * tab switching smooth.
 *
 * Chrome requires both `preventDefault()` and `returnValue = ''` to show
 * the native dialog — set together for cross-browser safety.
 */
export function useBeforeUnloadDirty(dirty) {
  useEffect(() => {
    if (!dirty) return undefined;
    const handler = (e) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);
}
