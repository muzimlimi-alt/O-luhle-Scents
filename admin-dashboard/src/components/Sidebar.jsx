import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ChevronsLeft } from 'lucide-react';
import { visibleGroups, findLocation, groupTarget } from '../navigation/navConfig';

export const RAIL_KEY = 'toca_admin_nav_rail';

// The sidebar lists the functional groups only. Each group's pages appear
// as tabs above the page (SectionTabs); both read navigation/navConfig.js.
export function Sidebar({ isOpen = false, onNavigate, isRail = false, onToggleRail }) {
  const location = useLocation();
  const { user } = useAuth();
  const role = user?.role?.toLowerCase() || '';
  const groups = visibleGroups(role);
  const activeId = findLocation(location.pathname, groups)?.group.id || null;

  // Swipe-left to close the sidebar drawer on mobile.
  const asideRef = useRef(null);
  const touchStartX = useRef(null);
  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    const onStart = (e) => { touchStartX.current = e.touches[0].clientX; };
    const onEnd = (e) => {
      if (touchStartX.current === null) return;
      const delta = touchStartX.current - e.changedTouches[0].clientX;
      if (delta > 50) onNavigate();
      touchStartX.current = null;
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchend', onEnd);
    };
  }, [onNavigate]);

  return (
    <aside ref={asideRef} className={`side ${isOpen ? 'nav-open' : ''} ${isRail ? 'rail' : ''}`}>
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">T</span>
        <span className="brand-txt">
          <span className="brand-name">TOCA</span>
          <span className="brand-sub">Admin</span>
        </span>
      </div>

      <nav className="nav" aria-label="Sections">
        <ul className="nav-list">
          {groups.map((group) => {
            const Icon = group.icon;
            const isCurrent = group.id === activeId;
            return (
              <li key={group.id}>
                <Link
                  to={groupTarget(group)}
                  onClick={onNavigate}
                  className={`nav-item ${isCurrent ? 'is-current' : ''}`}
                  aria-current={isCurrent ? 'true' : undefined}
                  aria-label={isRail ? group.label : undefined}
                  title={isRail ? group.label : undefined}
                >
                  <span className="ic" aria-hidden="true"><Icon size={18} /></span>
                  <span className="lbl">{group.label}</span>
                  <span className="cnt" aria-hidden="true">{group.tabs.length}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="side-foot">
        <button
          type="button"
          className="rail-toggle"
          onClick={onToggleRail}
          aria-expanded={!isRail}
          aria-label={isRail ? 'Expand side menu' : 'Collapse side menu'}
        >
          <span className="ic" aria-hidden="true"><ChevronsLeft size={18} /></span>
          <span className="lbl">{isRail ? 'Expand menu' : 'Collapse menu'}</span>
        </button>
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .side {
          grid-area: side;
          display: flex;
          flex-direction: column;
          background: var(--bg-section);
          border-right: 1px solid var(--border-low);
          min-width: 0;
          z-index: 60;
          transition: width .3s var(--ease-out);
        }

        .brand {
          display: flex;
          align-items: center;
          gap: var(--sp-3);
          height: var(--top-h);
          padding: 0 var(--sp-5);
          border-bottom: 1px solid var(--border-low);
          flex: none;
          overflow: hidden;
        }
        .brand-mark {
          flex: none;
          width: 34px; height: 34px;
          display: grid; place-items: center;
          border-radius: var(--r);
          background: linear-gradient(135deg, var(--y-base), var(--y-dark));
          font-family: var(--f-display);
          font-size: 1.1rem;
          font-weight: 500;
          color: var(--text-inverse);
        }
        .brand-txt { display: flex; flex-direction: column; line-height: 1.2; overflow: hidden; }
        .brand-name { font-family: var(--f-display); font-size: 1.05rem; letter-spacing: .18em; color: var(--text-primary); white-space: nowrap; }
        .brand-sub { font-size: .6rem; letter-spacing: .12em; text-transform: uppercase; color: var(--text-muted); white-space: nowrap; }
        .side.rail .brand { padding: 0; justify-content: center; }
        .side.rail .brand-txt { display: none; }

        .nav {
          flex: 1;
          overflow-y: auto;
          overflow-x: hidden;
          padding: var(--sp-4) var(--sp-3);
          scrollbar-width: thin;
        }
        .nav-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }

        .nav-item {
          display: flex;
          align-items: center;
          gap: var(--sp-3);
          width: 100%;
          min-height: var(--tap, 44px);
          padding: 8px var(--sp-3);
          color: var(--text-secondary);
          border-left: 2px solid transparent;
          border-radius: var(--r);
          transition: background .12s ease, color .12s ease;
          text-decoration: none;
          font-size: .88rem;
        }
        .nav-item:hover { background: rgba(255, 255, 255, .04); color: var(--text-primary); text-decoration: none; }
        .nav-item .ic { width: 20px; flex: none; display: inline-flex; justify-content: center; color: var(--text-muted); transition: color .12s ease; }
        .nav-item:hover .ic { color: var(--y-base); }
        .nav-item .lbl { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: .01em; }
        .nav-item .cnt { font-family: var(--f-mono); font-size: .62rem; color: var(--text-muted); }
        .nav-item.is-current {
          background: rgba(var(--y-rgb), .1);
          color: var(--text-primary);
          border-left-color: var(--y-base);
        }
        .nav-item.is-current .ic { color: var(--y-base); }
        .nav-item:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--color-border-focus); }

        .side.rail .nav-item { justify-content: center; padding: 10px 0; }
        .side.rail .nav-item .lbl, .side.rail .nav-item .cnt { display: none; }

        .side-foot { flex: none; border-top: 1px solid var(--border-low); padding: var(--sp-3); }

        .rail-toggle {
          display: flex; align-items: center; gap: var(--sp-3);
          width: 100%; min-height: var(--tap); padding: 0 var(--sp-3);
          background: none; border: none; cursor: pointer;
          color: var(--text-muted); border-radius: var(--r);
          transition: background .12s ease, color .12s ease;
        }
        .rail-toggle:hover { background: rgba(255, 255, 255, .04); color: var(--y-base); }
        .rail-toggle:focus-visible { outline: none; box-shadow: inset 0 0 0 2px var(--color-border-focus); }
        .rail-toggle .ic { width: 20px; display: inline-flex; justify-content: center; transition: transform .3s ease; }
        .rail-toggle .lbl { font-size: .8rem; white-space: nowrap; }
        .side.rail .rail-toggle { justify-content: center; padding: 0; }
        .side.rail .rail-toggle .lbl { display: none; }
        .side.rail .rail-toggle .ic { transform: rotate(180deg); }

        @media (max-width: 1024px) {
          .side {
            position: fixed; top: 0; left: 0; width: var(--nav-w); height: 100vh;
            transform: translateX(-100%); visibility: hidden;
            transition: transform .3s var(--ease-out), visibility .3s;
            box-shadow: var(--sh-lg);
          }
          .side.nav-open { transform: none; visibility: visible; }
          .side.rail { width: var(--nav-w); }
          /* The drawer always shows labels, even if the desktop rail is on. */
          .side.rail .brand { padding: 0 var(--sp-5); justify-content: flex-start; }
          .side.rail .brand-txt { display: flex; }
          .side.rail .nav-item { justify-content: flex-start; padding: 8px var(--sp-3); }
          .side.rail .nav-item .lbl, .side.rail .nav-item .cnt { display: inline; }
          .side-foot { display: none; }
        }

        @media (max-width: 480px) {
          .side { width: 100vw; }
        }
      `}} />
    </aside>
  );
}

export default Sidebar;
