import { useMemo, useCallback } from 'react';

/**
 * Baseline-based dirty tracking for workspace-pattern pages.
 *
 * Callers pass two FLAT maps keyed by the same string keys. Values are
 * compared with type-aware equality (see `valuesEqual` below). A key that
 * is absent from both maps is equal. A key that is missing from `current`
 * but present (non-null) in `baseline` is dirty — treated as a delete.
 *
 * Why not `String(x ?? '')`: that conflates `false` ↔ `''`, `0` ↔ `'0'`,
 * `null` ↔ `undefined`, nested objects. For a settings surface those
 * collisions silently swallow real edits. The default comparator uses
 * `Object.is` for primitives, deep-equal for plain arrays/objects, and
 * reference equality for anything else (Date, Map, DOM, etc.).
 *
 * Callers can pass a custom `equals(a, b)` if they need looser semantics
 * for a specific page (e.g. trimming whitespace). The comparator runs per
 * key — unstable `equals` identities don't cost correctness, but memoize
 * if possible to avoid re-computing the dirty set every render.
 *
 * Returns
 * - dirtyKeys: Set<string> of keys whose current ≠ baseline.
 * - isDirty(key): boolean convenience for a single key.
 * - sectionDirty(keys): boolean — any of `keys` is dirty.
 * - anyDirty: boolean — at least one key is dirty.
 */
export function useDirtyKeys(current, baseline, equals = valuesEqual) {
  const dirtyKeys = useMemo(() => {
    const dirty = new Set();
    const cur = current || {};
    const base = baseline || {};
    // Walk the union of keys: a key dropped from current is still a change
    // when baseline had a meaningful value.
    const keys = new Set([...Object.keys(cur), ...Object.keys(base)]);
    for (const k of keys) {
      if (!equals(cur[k], base[k])) dirty.add(k);
    }
    return dirty;
  }, [current, baseline, equals]);

  const isDirty = useCallback((key) => dirtyKeys.has(key), [dirtyKeys]);

  const sectionDirty = useCallback(
    (keys) => (keys || []).some((k) => dirtyKeys.has(k)),
    [dirtyKeys],
  );

  return { dirtyKeys, isDirty, sectionDirty, anyDirty: dirtyKeys.size > 0 };
}

/**
 * Type-aware equality for settings-style values.
 * - null and undefined are equal to each other and to "" (unset).
 * - Primitives: Object.is (0 ≠ '0', false ≠ '', NaN === NaN).
 * - Arrays: same length + element-wise recursion.
 * - Plain objects: same key set + value-wise recursion.
 * - Anything else: reference equality.
 */
export function valuesEqual(a, b) {
  // Treat null/undefined/"" as the same "unset" state — most settings
  // forms render `''` for a field whose server value is `null`, so this
  // is the one normalisation we keep from the original implementation.
  const emptyA = a === null || a === undefined || a === '';
  const emptyB = b === null || b === undefined || b === '';
  if (emptyA && emptyB) return true;
  if (emptyA !== emptyB) return false;

  if (Object.is(a, b)) return true;

  const ta = typeof a;
  const tb = typeof b;
  if (ta !== tb) return false;

  if (ta !== 'object') return false; // primitives already handled by Object.is

  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!valuesEqual(a[i], b[i])) return false;
    }
    return true;
  }

  // Plain objects only — Dates, Maps, DOM nodes etc. fall through to the
  // reference check already done by Object.is above.
  if (Object.getPrototypeOf(a) !== Object.prototype) return false;
  if (Object.getPrototypeOf(b) !== Object.prototype) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!valuesEqual(a[k], b[k])) return false;
  }
  return true;
}
