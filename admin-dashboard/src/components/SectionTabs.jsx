import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { visibleGroups, findLocation, rememberVisit } from '../navigation/navConfig';

/**
 * The pages of the current sidebar group, shown as a row of links above
 * the page. These are route links (navigation semantics, aria-current),
 * not ARIA tabs — each one is a real URL, so refresh, deep links and
 * back/forward work as before. Pages keep their own in-page WorkspaceTabs
 * below this row; the pill style here keeps the two levels distinct.
 *
 * Renders nothing on routes that aren't in the nav config.
 */
export function SectionTabs() {
  const location = useLocation();
  const { user } = useAuth();
  const role = user?.role?.toLowerCase() || '';
  const current = findLocation(location.pathname, visibleGroups(role));
  const scrollRef = useRef(null);

  // Remember the page (and its #tab) so the sidebar returns here next time.
  useEffect(() => {
    if (!current) return;
    const exact = current.tab.path === location.pathname.replace(/(.)\/+$/, '$1');
    rememberVisit(current.group.id, exact ? location.pathname + location.hash : current.tab.path);
  }, [current?.group.id, current?.tab.path, location.pathname, location.hash]);

  // Keep the active link in view when the row scrolls on narrow screens.
  useEffect(() => {
    const active = scrollRef.current?.querySelector('[aria-current="page"]');
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current?.tab.path]);

  if (!current) return null;
  const { group, tab: activeTab } = current;

  return (
    <nav className="section-tabs" aria-label={`${group.label} pages`}>
      <span className="section-tabs__group">{group.label}</span>
      <div className="section-tabs__scroll" ref={scrollRef}>
        {group.tabs.map((tab) => {
          const isActive = tab.path === activeTab.path;
          return (
            <Link
              key={tab.path}
              to={tab.path}
              className={`section-tab ${isActive ? 'is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .section-tabs {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2);
          padding: var(--sp-3) var(--sp-4) var(--sp-2);
          border-bottom: 1px solid var(--border-low);
          background: var(--bg-page);
          min-width: 0;
        }
        .section-tabs__group {
          font-size: .58rem;
          letter-spacing: .24em;
          text-transform: uppercase;
          color: var(--y-base);
        }
        .section-tabs__scroll {
          display: flex;
          gap: var(--sp-2);
          overflow-x: auto;
          scrollbar-width: none;
          -webkit-overflow-scrolling: touch;
          margin: 0 calc(var(--sp-4) * -1);
          padding: 2px var(--sp-4) var(--sp-1);
          scroll-padding-inline: var(--sp-4);
        }
        .section-tabs__scroll::-webkit-scrollbar { display: none; }
        .section-tab {
          flex: none;
          display: inline-flex;
          align-items: center;
          min-height: 40px;
          padding: 0 var(--sp-4);
          border: 1px solid var(--border-low);
          border-radius: var(--r-pill);
          color: var(--text-secondary);
          font-size: .82rem;
          letter-spacing: .01em;
          white-space: nowrap;
          text-decoration: none;
          transition: background .12s ease, color .12s ease, border-color .12s ease;
        }
        .section-tab:hover { color: var(--text-primary); border-color: var(--border-default); text-decoration: none; }
        .section-tab.is-active {
          color: var(--text-primary);
          background: rgba(var(--y-rgb), .12);
          border-color: var(--y-base);
          font-weight: 500;
        }
        .section-tab:focus-visible { outline: none; box-shadow: 0 0 0 2px var(--color-border-focus); }

        @media (min-width: 769px) {
          .section-tabs {
            flex-direction: row;
            align-items: center;
            gap: var(--sp-4);
            padding: var(--sp-3) var(--sp-6);
          }
          .section-tabs__group { flex: none; }
          .section-tabs__scroll { margin: 0; padding: 2px; scroll-padding-inline: 0; flex: 1; min-width: 0; }
        }
        /* Denser pills only for a mouse on a wide screen. */
        @media (hover: hover) and (min-width: 1024px) {
          .section-tab { min-height: 34px; padding: 0 var(--sp-3); }
        }
      `}} />
    </nav>
  );
}

export default SectionTabs;
