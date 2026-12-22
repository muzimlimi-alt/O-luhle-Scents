import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Gift, Plus, RefreshCw, Pencil, Eye, Copy, Archive, ArchiveRestore, Send, EyeOff,
  Star, Package, AlertTriangle, AlertCircle, CalendarClock, Layers, FileEdit, CheckCircle2,
  Tag, Image as ImageIcon,
} from 'lucide-react';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { GiftSetDrawer, rand } from '../components/GiftSetDrawer';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import { giftSetsApi } from '../services/api';

const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');

// Header badge, matching the Products page: live state for published sets.
function headerStatus(set) {
  if (set.status === 'DRAFT') return { tone: 'neutral', label: 'Draft', icon: <EyeOff size={12} /> };
  if (set.status === 'ARCHIVED') return { tone: 'neutral', label: 'Archived', icon: <Archive size={12} /> };
  if (set.schedule === 'scheduled') return { tone: 'info', label: 'Scheduled', icon: <CalendarClock size={12} /> };
  if (set.schedule === 'expired') return { tone: 'warning', label: 'Ended', icon: <CalendarClock size={12} /> };
  if (set.inactiveItems > 0 || set.buildable <= 0) return { tone: 'error', label: 'Sold out', icon: <Eye size={12} /> };
  return { tone: 'success', label: 'Published', icon: <Eye size={12} /> };
}

const fmtDate = (d) => new Date(d).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });

// One line on whether a customer could buy this set right now.
function availability(set) {
  if (set.status !== 'ACTIVE') return { tone: 'muted', text: set.status === 'ARCHIVED' ? 'Not for sale' : 'Not published' };
  if (set.schedule === 'scheduled') return { tone: 'info', text: `Starts ${fmtDate(set.launchDate)}` };
  if (set.schedule === 'expired') return { tone: 'warn', text: `Ended ${fmtDate(set.retirementDate)}` };
  if (set.buildable <= 0) return { tone: 'warn', text: 'Out of stock' };
  return { tone: 'good', text: `${set.buildable} available${set.retirementDate ? ` · until ${fmtDate(set.retirementDate)}` : ''}` };
}

export function GiftSets() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission ? hasPermission('products', 'write') : true;

  const [sets, setSets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [search, setSearch] = useState('');
  const [featured, setFeatured] = useState('all');
  const [editing, setEditing] = useState(null); // set object, or 'new'
  const [busyId, setBusyId] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  // Cards start collapsed, like the Products page.
  const [collapsed, setCollapsed] = useState({});
  const toggle = (id) => setCollapsed((p) => ({ ...p, [id]: !(p[id] ?? true) }));

  const counts = useMemo(() => ({
    all: sets.filter((s) => s.status !== 'ARCHIVED').length,
    published: sets.filter((s) => s.status === 'ACTIVE').length,
    drafts: sets.filter((s) => s.status === 'DRAFT').length,
    archived: sets.filter((s) => s.status === 'ARCHIVED').length,
  }), [sets]);

  const TABS = useMemo(() => [
    { id: 'all', label: `All (${counts.all})`, icon: Layers },
    { id: 'published', label: `Published (${counts.published})`, icon: CheckCircle2 },
    { id: 'drafts', label: `Drafts (${counts.drafts})`, icon: FileEdit },
    { id: 'archived', label: `Archived (${counts.archived})`, icon: Archive },
  ], [counts]);
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, 'all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await giftSetsApi.list();
      setSets(r.sets || []);
      setLoadError(null);
    } catch (err) {
      setLoadError(err.message || 'Could not load gift sets.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // ?edit=<id> (from the product editors' stock note) opens that set's editor.
  const [searchParams, setSearchParams] = useSearchParams();
  const editId = searchParams.get('edit');
  useEffect(() => {
    if (!editId || loading) return;
    const target = sets.find((s) => s.id === editId);
    if (target) setEditing(target);
    setSearchParams((p) => { p.delete('edit'); return p; }, { replace: true });
  }, [editId, loading, sets, setSearchParams]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sets.filter((s) => {
      if (activeTab === 'all' && s.status === 'ARCHIVED') return false;
      if (activeTab === 'published' && s.status !== 'ACTIVE') return false;
      if (activeTab === 'drafts' && s.status !== 'DRAFT') return false;
      if (activeTab === 'archived' && s.status !== 'ARCHIVED') return false;
      if (featured === 'featured' && !s.isFeatured) return false;
      if (featured === 'not' && s.isFeatured) return false;
      if (!term) return true;
      return [s.name, s.theme, s.shortDescription, ...s.items.map((i) => i.product?.name)]
        .some((t) => t && t.toLowerCase().includes(term));
    });
  }, [sets, activeTab, featured, search]);

  const replace = (saved) => setSets((prev) => {
    const at = prev.findIndex((s) => s.id === saved.id);
    return at >= 0 ? prev.map((s) => (s.id === saved.id ? saved : s)) : [saved, ...prev];
  });

  const changeStatus = async (set, status) => {
    setBusyId(set.id);
    try {
      const saved = await giftSetsApi.setStatus(set.id, status);
      replace(saved);
      const words = { ACTIVE: ['Published', 'It is now on the storefront.'], DRAFT: ['Unpublished', 'It is hidden from the storefront.'], ARCHIVED: ['Archived', 'It is hidden and can be restored any time.'] };
      showMessage('success', words[status][0], `${set.name}: ${words[status][1]}`);
    } catch (err) {
      showMessage('error', 'Could not change status', err.message);
    } finally {
      setBusyId(null);
      setArchiveTarget(null);
    }
  };

  const duplicate = async (set) => {
    setBusyId(set.id);
    try {
      const copy = await giftSetsApi.duplicate(set.id);
      replace(copy);
      showMessage('success', 'Duplicated', `"${copy.name}" was created as a draft.`);
      setEditing(copy);
    } catch (err) {
      showMessage('error', 'Could not duplicate', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const newButton = canWrite && (
    <button type="button" className="btn btn--primary" onClick={() => setEditing('new')}>
      <Plus size={15} aria-hidden="true" /> New gift set
    </button>
  );

  return (
    <div className="ws-page gs-page">
      <WorkspaceHero icon={Gift} eyebrow="Catalogue" title="Gift Sets" sub="Bundle products into themed gift sets with their own price and sale dates" />

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Gift set status" />

      <div className="gs-body">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          onClear={() => setSearch('')}
          placeholder="Search sets, themes or products…"
          selects={[{
            value: featured, onChange: setFeatured, ariaLabel: 'Featured filter',
            options: [{ value: 'all', label: 'Featured and not' }, { value: 'featured', label: 'Featured only' }, { value: 'not', label: 'Not featured' }],
          }]}
          rightSlot={(
            <div className="gs-toolbar">
              <button type="button" className="btn" onClick={load} disabled={loading} aria-label="Refresh gift sets">
                <RefreshCw size={15} className={loading ? 'spin' : ''} aria-hidden="true" /> <span className="gs-hide-sm">Refresh</span>
              </button>
              {newButton}
            </div>
          )}
        />

        {loading && !sets.length ? (
          <LoadingState label="Loading gift sets…" />
        ) : loadError ? (
          <EmptyState
            icon={<AlertTriangle size={36} style={{ color: 'var(--color-warning, #e0a43b)' }} />}
            title="Gift sets didn't load"
            description={loadError}
            action={<button type="button" className="btn" onClick={load}><RefreshCw size={14} /> Try again</button>}
          />
        ) : !sets.length ? (
          <EmptyState
            icon={<Gift size={40} style={{ color: 'var(--y-base)' }} />}
            title="No gift sets yet"
            description="Combine products into a themed set with one price. Customers see what's inside and how much they save."
            action={newButton || undefined}
          />
        ) : !visible.length ? (
          <EmptyState
            icon={<Package size={36} style={{ color: 'var(--text-muted)' }} />}
            title="No gift sets match"
            description="Try another tab, search or filter."
          />
        ) : (
          <div className={`ws-stack ${loading ? 'gs-loading' : ''}`}>
            {visible.map((set) => {
              const st = headerStatus(set);
              const av = availability(set);
              const busy = busyId === set.id;
              const pct = set.saving > 0 && set.contentsValue ? Math.round((set.saving / set.contentsValue) * 100) : 0;
              const theme = set.theme && set.theme !== 'Gift Set' ? set.theme : 'Gift set';
              return (
                <WorkspaceCard
                  key={set.id}
                  id={`giftset-${set.id}`}
                  icon={Gift}
                  title={set.name}
                  subtitle={`${theme} · ${set.setPrice ? rand(set.setPrice) : 'No price'} · ${set.itemCount || 0} item${set.itemCount === 1 ? '' : 's'} · ${av.text}`}
                  collapsed={collapsed[set.id] ?? true}
                  onToggle={() => toggle(set.id)}
                  headerRight={<StatusBadge tone={st.tone} icon={st.icon} label={st.label} />}
                  footer={
                    <div className="gs-actions">
                      {canWrite && (
                        <button type="button" className="btn btn--sm btn--primary" onClick={() => setEditing(set)} disabled={busy}>
                          <Pencil size={14} aria-hidden="true" /> Edit
                        </button>
                      )}
                      {canWrite && set.status === 'DRAFT' && (
                        <button type="button" className="btn btn--sm" onClick={() => changeStatus(set, 'ACTIVE')} disabled={busy || !set.items.length}
                          title={!set.items.length ? 'Add items before publishing' : undefined}>
                          <Send size={14} aria-hidden="true" /> Publish
                        </button>
                      )}
                      {canWrite && set.status === 'ACTIVE' && (
                        <button type="button" className="btn btn--sm" onClick={() => changeStatus(set, 'DRAFT')} disabled={busy}>
                          <EyeOff size={14} aria-hidden="true" /> Unpublish
                        </button>
                      )}
                      {set.status === 'ACTIVE' && set.schedule === 'live' && (
                        <a className="btn btn--sm" href={`/product-detail.html?id=${set.id}`} target="_blank" rel="noopener noreferrer">
                          <Eye size={14} aria-hidden="true" /> View<span className="vh"> {set.name} on the storefront (opens in a new tab)</span>
                        </a>
                      )}
                      {canWrite && (
                        <button type="button" className="btn btn--sm" onClick={() => duplicate(set)} disabled={busy}>
                          <Copy size={14} aria-hidden="true" /> Duplicate
                        </button>
                      )}
                      {canWrite && set.status !== 'ARCHIVED' && (
                        <button type="button" className="btn btn--sm" onClick={() => setArchiveTarget(set)} disabled={busy}>
                          <Archive size={14} aria-hidden="true" /> Archive
                        </button>
                      )}
                      {canWrite && set.status === 'ARCHIVED' && (
                        <button type="button" className="btn btn--sm" onClick={() => changeStatus(set, 'DRAFT')} disabled={busy}>
                          <ArchiveRestore size={14} aria-hidden="true" /> Restore as draft
                        </button>
                      )}
                    </div>
                  }
                >
                  <div className="gs-layout">
                    {/* Image + meta */}
                    <div className="gs-visual">
                      <div className="gs-image-frame">
                        {set.primaryImage
                          ? <img src={`${API_ORIGIN}/images/products/${set.primaryImage}`} alt={set.name} loading="lazy" />
                          : <div className="gs-image-placeholder"><ImageIcon size={32} style={{ opacity: 0.3 }} aria-hidden="true" /></div>}
                      </div>
                      <div className="gs-meta">
                        <div className="gs-meta-item"><Tag size={12} aria-hidden="true" /><span>{theme}</span></div>
                        <div className="gs-meta-item"><Gift size={12} aria-hidden="true" /><span>Gifted by TOCA #{set.giftOrder ?? 0}</span></div>
                        {set.isFeatured && <div className="gs-meta-item"><Star size={12} aria-hidden="true" /><span>Featured</span></div>}
                        {set.schedule === 'scheduled' && <div className="gs-meta-item"><CalendarClock size={12} aria-hidden="true" /><span>Starts {fmtDate(set.launchDate)}</span></div>}
                      </div>
                    </div>

                    {/* Details */}
                    <div className="gs-details">
                      {set.shortDescription && <p className="gs-short">{set.shortDescription}</p>}

                      <div className="gs-box">
                        <div className="gs-box-header"><Package size={14} aria-hidden="true" /><span>What&rsquo;s inside</span></div>
                        {set.items.length === 0 ? (
                          <p className="gs-box-empty">No items yet. Edit the set to add products.</p>
                        ) : (
                          <div className="gs-scroll">
                            <table className="gs-table">
                              <thead>
                                <tr><th>Item</th><th>Size</th><th>Qty</th><th>Price</th><th>Stock</th></tr>
                              </thead>
                              <tbody>
                                {set.items.map((i) => {
                                  const stock = i.variant?.available ?? 0;
                                  const short = stock < i.quantity;
                                  return (
                                    <tr key={i.id || i.variantId}>
                                      <td>
                                        {i.product?.name || 'Removed product'}
                                        {i.product?.status && i.product.status !== 'ACTIVE' && <span className="gs-inline-warn"> · not published</span>}
                                      </td>
                                      <td>{i.variant?.size || '—'}</td>
                                      <td>{i.quantity}</td>
                                      <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{rand(i.variant?.price ?? 0)}</td>
                                      <td>
                                        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                          <span className={short ? 'gs-stock-low' : ''} style={{ fontWeight: 700 }}>{stock}</span>
                                          {short && <AlertCircle size={12} style={{ color: 'var(--warning)' }} aria-label="Not enough stock" />}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      <dl className="gs-summary">
                        <div><dt>Set price</dt><dd className="gs-summary-strong">{set.setPrice ? rand(set.setPrice) : '—'}</dd></div>
                        <div><dt>Bought separately</dt><dd>{set.contentsValue > 0 ? rand(set.contentsValue) : '—'}</dd></div>
                        <div><dt>Customer saves</dt><dd className={pct > 0 ? 'gs-good' : ''}>{pct > 0 ? `${rand(set.saving)} (${pct}%)` : '—'}</dd></div>
                        <div><dt>Availability</dt><dd className={`gs-avail--${av.tone}`}>{av.text}</dd></div>
                      </dl>

                      {set.inactiveItems > 0 && (
                        <p className="gs-alert"><AlertTriangle size={13} aria-hidden="true" /> {set.inactiveItems} item{set.inactiveItems === 1 ? ' is' : 's are'} not published, so the set can&rsquo;t be bought.</p>
                      )}
                    </div>
                  </div>
                </WorkspaceCard>
              );
            })}
          </div>
        )}
      </div>

      <GiftSetDrawer
        isOpen={!!editing}
        set={editing === 'new' ? null : editing}
        onClose={() => setEditing(null)}
        onSaved={replace}
      />

      <ConfirmDelete
        isOpen={!!archiveTarget}
        title={`Archive "${archiveTarget?.name}"?`}
        body={<p>It comes off the storefront and out of this list. Past orders keep their record, and you can restore it from the Archived tab.</p>}
        confirmLabel="Archive"
        destructive={false}
        busy={busyId === archiveTarget?.id}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => changeStatus(archiveTarget, 'ARCHIVED')}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .gs-body { padding: var(--sp-4) 0 var(--sp-6); display: grid; gap: var(--sp-4); }
        .gs-toolbar { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
        .gs-hide-sm { display: none; }
        .gs-warn { color: var(--color-warning, #e0a43b); }

        .gs-loading { opacity: .5; pointer-events: none; }
        .gs-actions { display: flex; gap: var(--sp-3, 12px); flex-wrap: wrap; }

        /* Card body — same layout and measurements as the Products page. */
        .gs-layout { display: flex; flex-direction: column; gap: var(--sp-4); }
        .gs-visual { flex-shrink: 0; }
        .gs-image-frame {
          width: 100%; max-width: 240px; aspect-ratio: 3 / 4;
          border-radius: var(--r, 8px); overflow: hidden;
          background: var(--bg-elevated); border: 1px solid var(--border-default);
          margin-bottom: var(--sp-3);
        }
        .gs-image-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .gs-image-placeholder { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; color: var(--text-muted); }
        .gs-meta { display: flex; flex-direction: column; gap: 6px; }
        .gs-meta-item { display: flex; align-items: center; gap: 6px; font-size: .75rem; color: var(--text-muted); }
        .gs-meta-item span { color: var(--y-base); font-weight: 500; }

        .gs-details { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-3); }
        .gs-short { margin: 0; font-size: .85rem; color: var(--text-secondary); line-height: 1.5; }
        .gs-box { background: var(--bg-page, #1a1917); border-radius: var(--r, 8px); border: 1px solid var(--border-default); overflow: hidden; }
        .gs-box-header {
          padding: 8px 14px; border-bottom: 1px solid var(--border-default);
          display: flex; align-items: center; gap: 8px;
          font-size: .65rem; font-weight: 700; color: var(--y-base); letter-spacing: .1em; text-transform: uppercase;
        }
        .gs-box-empty { margin: 0; padding: 12px 14px; font-size: .8rem; color: var(--color-warning, #e0a43b); }
        .gs-scroll { overflow-x: auto; }
        .gs-table { width: 100%; border-collapse: collapse; }
        .gs-table th { text-align: left; padding: 8px 14px; font-size: .65rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: .08em; }
        .gs-table td { padding: 8px 14px; font-size: .8rem; border-bottom: 1px solid var(--border-low, #2a2825); }
        .gs-table tr:last-child td { border-bottom: none; }
        .gs-stock-low, .gs-inline-warn { color: var(--warning); }

        .gs-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-3); margin: 0; }
        .gs-summary div { min-width: 0; }
        .gs-summary dt { font-size: .65rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: .08em; margin-bottom: 2px; }
        .gs-summary dd { margin: 0; font-size: .85rem; color: var(--text-secondary); }
        .gs-summary-strong { color: var(--text-primary) !important; font-weight: 600; }
        .gs-good, .gs-avail--good { color: var(--color-success, #4cb782) !important; }
        .gs-avail--warn { color: var(--color-warning, #e0a43b) !important; }
        .gs-avail--info { color: var(--y-base) !important; }
        .gs-avail--muted { color: var(--text-muted) !important; }
        .gs-alert { display: flex; align-items: center; gap: 6px; margin: 0; font-size: .8rem; color: var(--color-warning, #e0a43b); }

        @media (min-width: 640px) {
          .gs-hide-sm { display: inline; }
          .gs-layout { flex-direction: row; gap: var(--sp-5); }
          .gs-visual { width: 160px; }
          .gs-image-frame { max-width: none; }
          .gs-summary { grid-template-columns: repeat(4, minmax(0, 1fr)); }
        }
      `}} />
    </div>
  );
}

export default GiftSets;
