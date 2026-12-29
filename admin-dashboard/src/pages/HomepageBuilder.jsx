import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ReactSortable } from 'react-sortablejs';
import {
  LayoutTemplate, GripVertical, ArrowUp, ArrowDown, Lock, RotateCcw, Undo2, Save, ExternalLink, Pencil,
} from 'lucide-react';
import { settingsApi } from '../services/api';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { LoadingState } from '../components/LoadingState';
import { EmptyState } from '../components/EmptyState';
import { useHashTab } from '../hooks/useHashTab';
import { useBeforeUnloadDirty } from '../hooks/useBeforeUnloadDirty';
import { useMessaging } from '../context/MessagingContext';

const TABS = [{ id: 'all', label: 'Sections', icon: LayoutTemplate }];
const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');

// The homepage's movable sections in their built-in order — the
// data-section attributes in index.html. js/content.js applies the saved
// order (homepage_section_order) and the show_<id> switches.
const ORDER_KEY = 'homepage_section_order';
const SECTIONS = [
  { id: 'features', name: 'Features strip', about: 'Four short promises under the hero.', tab: 'storefront' },
  { id: 'collections', name: 'Our Collections', about: 'The perfume, candle and bath salt cards.', tab: 'storefront' },
  { id: 'new_arrivals', name: 'New Arrivals', about: 'Recently launched products (the New window is set under Bestsellers & Featured).', note: 'Only appears while something is new.', tab: 'storefront' },
  { id: 'gifts', name: 'Gifted by TOCA', about: 'Gift sets and gift picks.', note: 'Shows "Discover Our Favourites" until 3 gift items are live.', tab: 'storefront' },
  { id: 'mood', name: 'Shop by Mood', about: 'Collections ticked for the homepage.', note: 'Only appears when a collection is ticked for the homepage.', tab: 'storefront' },
  { id: 'video_showcase', name: 'In Motion video', about: 'Full-width looping video band under Shop by Mood.', tab: 'storefront' },
  { id: 'story', name: 'Our Story', about: 'The brand story and its two buttons.', tab: 'storefront' },
  { id: 'testimonials', name: 'Testimonials', about: 'Customer quotes and the review form.', tab: 'storefront' },
  { id: 'newsletter', name: 'Newsletter', about: 'The sign-up band.', tab: 'growth' },
  { id: 'contact', name: 'Contact', about: 'The message form and contact details.', tab: 'footprint' },
];
const DEFAULT_ORDER = SECTIONS.map((s) => s.id);
const BY_ID = Object.fromEntries(SECTIONS.map((s) => [s.id, s]));
const showKey = (id) => `show_${id}`;

// Saved order → every known section once. Sections the saved order doesn't
// name follow in built-in order, which is also how the storefront reads it.
function normaliseOrder(saved) {
  const named = [...new Set(String(saved || '').split(',').map((s) => s.trim()).filter((id) => BY_ID[id]))];
  return [...named, ...DEFAULT_ORDER.filter((id) => !named.includes(id))];
}

export function HomepageBuilder() {
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);
  const { showMessage } = useMessaging();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  // ReactSortable needs objects with an id.
  const [rows, setRows] = useState(DEFAULT_ORDER.map((id) => ({ id })));
  const [shown, setShown] = useState({});
  const [baseline, setBaseline] = useState({ order: DEFAULT_ORDER.join(','), shown: {} });

  const load = async () => {
    setLoading(true);
    try {
      const data = await settingsApi.list();
      const content = Object.fromEntries((data.content || []).map((s) => [s.key, s.value]));
      const order = normaliseOrder(content[ORDER_KEY]);
      const vis = Object.fromEntries(SECTIONS.map((s) => [s.id, content[showKey(s.id)] !== 'false']));
      setRows(order.map((id) => ({ id })));
      setShown(vis);
      setBaseline({ order: order.join(','), shown: vis });
      setLoadError(null);
    } catch (err) {
      setLoadError(err.message || 'Could not load the homepage settings.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const order = rows.map((r) => r.id);
  const orderDirty = order.join(',') !== baseline.order;
  const changedSwitches = useMemo(
    () => SECTIONS.filter((s) => shown[s.id] !== baseline.shown[s.id]).map((s) => s.id),
    [shown, baseline],
  );
  const dirty = orderDirty || changedSwitches.length > 0;
  const isDefaultOrder = order.join(',') === DEFAULT_ORDER.join(',');
  useBeforeUnloadDirty(dirty);

  const move = (index, delta) => {
    const to = index + delta;
    if (to < 0 || to >= rows.length) return;
    setRows((prev) => {
      const next = prev.slice();
      const [item] = next.splice(index, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  const save = async () => {
    const payload = [];
    if (orderDirty) payload.push({ key: ORDER_KEY, value: order.join(','), group: 'content' });
    for (const id of changedSwitches) payload.push({ key: showKey(id), value: shown[id] ? 'true' : 'false', group: 'content' });
    if (!payload.length) return;
    setSaving(true);
    try {
      await settingsApi.update(payload);
      setBaseline({ order: order.join(','), shown: { ...shown } });
      showMessage('success', 'Homepage saved', 'The storefront shows the new layout within about a minute.');
    } catch (err) {
      showMessage('error', 'Save failed', err.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const undo = () => {
    setRows(baseline.order.split(',').map((id) => ({ id })));
    setShown({ ...baseline.shown });
  };

  const visibleCount = order.filter((id) => shown[id]).length;

  return (
    <div className="ws-page">
      <WorkspaceHero icon={LayoutTemplate} eyebrow="Marketing" title="Homepage Builder" sub="Choose the order of the homepage sections and which ones show" />
      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Homepage Builder" />

      {loading ? (
        <LoadingState label="Loading homepage layout..." />
      ) : loadError ? (
        <EmptyState
          icon={<LayoutTemplate size={40} />}
          title="Couldn't load the homepage layout"
          description={loadError}
          action={<button type="button" className="btn btn--outline" onClick={load}>Try again</button>}
        />
      ) : (
        <WorkspaceCard
          id="homepage-sections"
          icon={LayoutTemplate}
          title="Homepage sections"
          subtitle={`${visibleCount} of ${SECTIONS.length} sections showing · drag a section, or use the arrows, to move it`}
          dirty={dirty}
          footer={
            <div className="hb-actions">
              <button type="button" className="btn btn--primary" onClick={save} disabled={!dirty || saving}>
                <Save size={16} /> {saving ? 'Saving...' : 'Save changes'}
              </button>
              <button type="button" className="btn btn--outline" onClick={undo} disabled={!dirty || saving}>
                <Undo2 size={16} /> Undo changes
              </button>
              <button type="button" className="btn btn--outline" onClick={() => setRows(DEFAULT_ORDER.map((id) => ({ id })))} disabled={isDefaultOrder || saving}>
                <RotateCcw size={16} /> Default order
              </button>
              <a className="btn btn--outline hb-actions__view" href={`${API_ORIGIN}/`} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={16} /> View homepage
              </a>
            </div>
          }
        >
          <p className="hb-hint">
            Saved changes reach the storefront within about a minute. To change a section's words or pictures, use its Edit text link.
          </p>

          <div className="hb-row hb-row--fixed" aria-label="Hero, always first">
            <span className="hb-row__lock"><Lock size={14} aria-hidden="true" /></span>
            <div className="hb-row__text">
              <span className="hb-row__name">Hero</span>
              <span className="hb-row__about">Always first. Edit it in <Link to="/content#storefront">Site Content</Link> or with a campaign.</span>
            </div>
          </div>

          <ReactSortable
            tag="ol"
            list={rows}
            setList={setRows}
            className="hb-list"
            animation={200}
            handle=".hb-row__drag"
            ghostClass="hb-row--ghost"
          >
            {rows.map((row, index) => {
              const s = BY_ID[row.id];
              const on = shown[row.id];
              return (
                <li key={row.id} className={`hb-row${on ? '' : ' hb-row--off'}`}>
                  <span className="hb-row__drag" title="Drag to move" aria-hidden="true"><GripVertical size={18} /></span>
                  <span className="hb-row__num" aria-hidden="true">{index + 1}</span>
                  <div className="hb-row__text">
                    <span className="hb-row__name">
                      {s.name}
                      {!on && <span className="hb-row__pill">Hidden</span>}
                    </span>
                    <span className="hb-row__about">
                      {s.about}{s.note && <> <em>{s.note}</em></>}
                    </span>
                    <Link className="hb-row__edit" to={`/content#${s.tab}`}><Pencil size={12} aria-hidden="true" /> Edit text</Link>
                  </div>
                  <div className="hb-row__controls">
                    <button type="button" className="btn btn--sm btn--outline hb-row__arrow" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move ${s.name} up`}>
                      <ArrowUp size={14} />
                    </button>
                    <button type="button" className="btn btn--sm btn--outline hb-row__arrow" onClick={() => move(index, 1)} disabled={index === rows.length - 1} aria-label={`Move ${s.name} down`}>
                      <ArrowDown size={14} />
                    </button>
                    <label className="hb-row__switch">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={(e) => setShown((prev) => ({ ...prev, [row.id]: e.target.checked }))}
                        aria-label={`Show ${s.name} on the homepage`}
                      />
                      Show
                    </label>
                  </div>
                </li>
              );
            })}
          </ReactSortable>

          <div className="hb-row hb-row--fixed" aria-label="Footer, always last">
            <span className="hb-row__lock"><Lock size={14} aria-hidden="true" /></span>
            <div className="hb-row__text">
              <span className="hb-row__name">Footer</span>
              <span className="hb-row__about">Always last.</span>
            </div>
          </div>
        </WorkspaceCard>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .hb-hint { margin: 0 0 var(--sp-4); font-size: 0.8rem; line-height: 1.5; color: var(--text-muted); }
        .hb-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
        .hb-row {
          display: flex; align-items: center; gap: var(--sp-3);
          padding: var(--sp-3); border: 1px solid var(--border-default); border-radius: var(--r);
          background: var(--bg-elevated);
        }
        .hb-row--fixed { opacity: 0.7; margin: var(--sp-2) 0; background: transparent; border-style: dashed; }
        .hb-row--off .hb-row__name, .hb-row--off .hb-row__about { opacity: 0.55; }
        .hb-row--ghost { opacity: 0.4; border-color: var(--y-base); }
        .hb-row__drag {
          display: inline-flex; align-items: center; justify-content: center;
          width: 32px; min-height: 44px; cursor: grab; color: var(--text-muted); touch-action: none;
        }
        .hb-row__drag:active { cursor: grabbing; }
        .hb-row__lock { display: inline-flex; justify-content: center; width: 32px; color: var(--text-muted); }
        .hb-row__num {
          flex: 0 0 auto; width: 24px; height: 24px; border-radius: 999px;
          display: inline-flex; align-items: center; justify-content: center;
          font-size: 0.72rem; font-weight: 700; color: var(--y-base); border: 1px solid var(--border-default);
        }
        .hb-row__text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
        .hb-row__name { display: flex; align-items: center; gap: var(--sp-2); font-weight: 600; color: var(--text-primary); }
        .hb-row__about { font-size: 0.8rem; color: var(--text-secondary); }
        .hb-row__about em { color: var(--text-muted); font-style: normal; }
        .hb-row__edit { display: inline-flex; align-items: center; gap: 4px; font-size: 0.75rem; color: var(--y-base); width: fit-content; }
        .hb-row__pill {
          padding: 1px 8px; border-radius: 999px; border: 1px solid var(--border-default);
          font-size: 0.65rem; letter-spacing: 0.06em; text-transform: uppercase; font-weight: 500; color: var(--text-muted);
        }
        .hb-row__controls { display: flex; align-items: center; gap: var(--sp-2); flex: 0 0 auto; }
        .hb-row__arrow { min-width: 40px; min-height: 40px; justify-content: center; }
        .hb-row__switch {
          display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding-left: var(--sp-2);
          font-size: 0.85rem; color: var(--text-secondary); cursor: pointer;
        }
        .hb-row__switch input { width: 18px; height: 18px; accent-color: var(--y-base); cursor: pointer; }
        .hb-actions { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
        .hb-actions .btn { min-height: 44px; }
        @media (max-width: 640px) {
          .hb-row { flex-wrap: wrap; }
          .hb-row__num { display: none; }
          .hb-row__controls { width: 100%; justify-content: flex-end; }
          .hb-actions .btn { flex: 1 1 100%; justify-content: center; }
        }
        @media (min-width: 641px) {
          .hb-actions__view { margin-left: auto; }
        }
      `}} />
    </div>
  );
}
