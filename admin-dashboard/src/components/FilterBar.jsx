import { Search as SearchIcon, X } from 'lucide-react';

/**
 * Standardised filter bar for list pages. Replaces the hand-rolled
 * `.atelier-discovery` + `.search-glass-wrapper` block that Notifications,
 * AdminUsers and Suppliers each inlined with slight variations.
 *
 * Mobile-first: inputs stack full-width ≤640 px; promote to inline row
 * at ≥640 px. Tap targets ≥44 px on mobile, 40 px on desktop.
 *
 * Props
 * - search / onSearchChange: controlled search string.
 * - placeholder: search input placeholder (defaults to "Search…").
 * - selects: [{ value, onChange, options: [{value, label}], ariaLabel }]
 *            Each select renders as the same input family as the search.
 * - rightSlot: optional ReactNode pinned to the right end of the bar
 *              (e.g. a refresh button or a "New X" action).
 * - onClear: optional. When provided, a small × shows on the search input.
 */
export function FilterBar({
  search = '',
  onSearchChange,
  placeholder = 'Search…',
  selects = [],
  rightSlot = null,
  onClear,
}) {
  return (
    <div className="filter-bar" role="search">
      <div className="filter-bar__search">
        <SearchIcon size={16} className="filter-bar__search-icon" aria-hidden="true" />
        <input
          type="search"
          className="filter-bar__input"
          value={search}
          onChange={(e) => onSearchChange?.(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
        />
        {onClear && search && (
          <button
            type="button"
            className="filter-bar__clear"
            onClick={onClear}
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {selects.map((s, i) => (
        <select
          key={i}
          className="filter-bar__select"
          value={s.value}
          onChange={(e) => s.onChange?.(e.target.value)}
          aria-label={s.ariaLabel}
        >
          {s.options.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
      ))}

      {rightSlot && <div className="filter-bar__right">{rightSlot}</div>}

      <style dangerouslySetInnerHTML={{ __html: `
        .filter-bar {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          margin-bottom: var(--sp-4, 16px);
          width: 100%;
        }
        .filter-bar__search {
          position: relative;
          display: flex;
          align-items: center;
          width: 100%;
        }
        .filter-bar__search-icon {
          position: absolute;
          left: 12px;
          color: var(--text-muted, #9a8f85);
          pointer-events: none;
        }
        .filter-bar__input {
          flex: 1;
          height: 44px;
          padding: 0 36px 0 36px;
          background: var(--bg-elevated, #2e2318);
          border: 1px solid var(--border-default, rgba(253,248,241,.15));
          border-radius: var(--r, 8px);
          color: var(--text-primary, #fdf8f1);
          font-family: var(--f-body, inherit);
          font-size: 0.9rem;
          transition: border-color 0.18s ease;
        }
        .filter-bar__input:hover { border-color: var(--border-strong, rgba(253,248,241,.3)); }
        .filter-bar__input:focus {
          outline: none;
          border-color: var(--y-base, #D4AF37);
        }
        .filter-bar__input::-webkit-search-cancel-button { display: none; }
        .filter-bar__clear {
          position: absolute;
          right: 8px;
          width: 28px;
          height: 28px;
          border: 0;
          background: transparent;
          color: var(--text-muted, #9a8f85);
          border-radius: 50%;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          touch-action: manipulation;
        }
        .filter-bar__clear:hover { color: var(--text-primary, #fdf8f1); background: rgba(255,255,255,0.05); }
        .filter-bar__select {
          height: 44px;
          padding: 0 var(--sp-3, 12px);
          background: var(--bg-elevated, #2e2318);
          border: 1px solid var(--border-default, rgba(253,248,241,.15));
          border-radius: var(--r, 8px);
          color: var(--text-primary, #fdf8f1);
          font-family: var(--f-body, inherit);
          font-size: 0.86rem;
          cursor: pointer;
          transition: border-color 0.18s ease;
          width: 100%;
        }
        .filter-bar__select:hover { border-color: var(--border-strong, rgba(253,248,241,.3)); }
        .filter-bar__select:focus { outline: none; border-color: var(--y-base, #D4AF37); }
        .filter-bar__right {
          display: flex;
          gap: var(--sp-2, 8px);
          align-items: center;
          justify-content: stretch;
        }
        .filter-bar__right > * { flex: 1; justify-content: center; }

        @media (min-width: 640px) {
          .filter-bar {
            flex-direction: row;
            align-items: center;
            flex-wrap: wrap;
          }
          .filter-bar__search { flex: 1 1 240px; min-width: 240px; max-width: 420px; }
          .filter-bar__input { height: 40px; }
          .filter-bar__select { width: auto; min-width: 160px; height: 40px; }
          .filter-bar__right { flex: 0 0 auto; margin-left: auto; }
          .filter-bar__right > * { flex: 0 0 auto; }
        }
      `}} />
    </div>
  );
}

export default FilterBar;
