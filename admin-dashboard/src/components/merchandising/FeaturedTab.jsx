import { useCallback, useEffect, useMemo, useState } from 'react';
import { ReactSortable } from 'react-sortablejs';
import {
  Star, GripVertical, ArrowUp, ArrowDown, X, Save, Undo2, ExternalLink, Pin, Store, House, Info, AlertTriangle,
} from 'lucide-react';
import { merchandisingApi } from '../../services/api';
import { WorkspaceCard, WorkspaceDirtyBadge } from '../WorkspaceCard';
import { LoadingState } from '../LoadingState';
import { EmptyState } from '../EmptyState';
import { useMessaging } from '../../context/MessagingContext';
import { useAuth } from '../../context/AuthContext';
import { useBeforeUnloadDirty } from '../../hooks/useBeforeUnloadDirty';
import { API_ORIGIN, FAMILY_SINGULAR, ProductCell, ProductPicker, money } from './shared';

const describe = (p) => [FAMILY_SINGULAR[p.family], p.minPrice != null ? `from ${money(p.minPrice)}` : null].filter(Boolean).join(' · ');

function notLiveReason(p) {
  if (p.live) return null;
  if (p.status === 'DRAFT') return 'Draft: not on the shop until it is published';
  if (p.family === 'GIFT_SET') return 'Outside its launch and retirement dates';
  return 'Not on the shop';
}

export function FeaturedTab() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('products', 'write');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [data, setData] = useState(null); // { pinned, catalogue, max, homepage }
  const [rows, setRows] = useState([]);   // [{ id }]: ReactSortable needs objects
  const [baseline, setBaseline] = useState('');
  const [saving, setSaving] = useState(false);

  const apply = (payload) => {
    setData(payload);
    setRows(payload.pinned.map((p) => ({ id: p.id })));
    setBaseline(payload.pinned.map((p) => p.id).join(','));
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      apply(await merchandisingApi.getFeatured());
      setLoadError(null);
    } catch (err) {
      setLoadError(err.message || 'Could not load the featured products.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const ids = rows.map((r) => r.id);
  const dirty = ids.join(',') !== baseline;
  useBeforeUnloadDirty(dirty);

  const byId = useMemo(() => new Map((data?.catalogue || []).map((p) => [p.id, p])), [data]);
  const available = useMemo(() => {
    const pinned = new Set(ids);
    return (data?.catalogue || []).filter((p) => !pinned.has(p.id));
  }, [data, ids.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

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
    setSaving(true);
    try {
      apply(await merchandisingApi.saveFeatured(ids));
      showMessage('success', 'Featured products saved', 'The shop shows the new order now.');
    } catch (err) {
      showMessage('error', 'Save failed', err.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const undo = () => setRows(baseline ? baseline.split(',').map((id) => ({ id })) : []);

  if (loading) return <LoadingState label="Loading featured products..." />;
  if (loadError) {
    return (
      <EmptyState
        icon={<Star size={40} />}
        title="Couldn't load the featured products"
        description={loadError}
        action={<button type="button" className="btn btn--outline" onClick={load}>Try again</button>}
      />
    );
  }

  const full = rows.length >= data.max;
  const home = data.homepage;
  const pinnedLive = rows.filter((r) => byId.get(r.id)?.live).length;

  return (
    <div className="mx-body">
      <div className="mx-grid-2">
        <WorkspaceCard
          id="mx-pins"
          icon={Pin}
          title="Pinned products"
          subtitle={`${rows.length} of ${data.max} pinned${rows.length > 1 && canWrite ? ' · drag a product, or use the arrows, to change its place' : ''}`}
          dirty={dirty}
          headerRight={dirty ? <WorkspaceDirtyBadge /> : null}
          footer={canWrite ? (
            <div className="mx-actions">
              <button type="button" className="btn btn--primary" onClick={save} disabled={!dirty || saving}>
                <Save size={16} /> {saving ? 'Saving...' : 'Save featured'}
              </button>
              <button type="button" className="btn btn--outline" onClick={undo} disabled={!dirty || saving}>
                <Undo2 size={16} /> Undo changes
              </button>
              <a className="btn btn--outline mx-actions__end" href={`${API_ORIGIN}/shop.html`} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={16} /> View shop
              </a>
            </div>
          ) : null}
        >
          <p className="mx-hint">
            Pinned products lead the shop's default Featured order, in this order. On the homepage they are labelled TOCA Pick
            whenever the Favourites row shows.
          </p>

          {rows.length === 0 ? (
            <div className="mx-notice"><Info size={16} aria-hidden="true" /><span>Nothing is pinned yet. {canWrite ? 'Choose a product below to pin it.' : ''}</span></div>
          ) : (
            <ReactSortable
              tag="ol"
              list={rows}
              setList={setRows}
              className="mx-list"
              animation={200}
              handle=".mx-item__drag"
              ghostClass="mx-item--ghost"
              disabled={!canWrite}
            >
              {rows.map((row, index) => {
                const p = byId.get(row.id);
                if (!p) return <li key={row.id} className="mx-item">Product unavailable</li>;
                const warning = notLiveReason(p);
                return (
                  <li key={row.id} className="mx-item">
                    {canWrite && <span className="mx-item__drag" title="Drag to move" aria-hidden="true"><GripVertical size={18} /></span>}
                    <span className="mx-item__num" aria-hidden="true">{index + 1}</span>
                    <div className="mx-item__main">
                      <ProductCell product={p} meta={describe(p)} />
                      {warning && (
                        <span className="mx-badge mx-badge--warn" style={{ marginTop: 6 }}>
                          <AlertTriangle size={11} aria-hidden="true" /> {warning}
                        </span>
                      )}
                    </div>
                    {canWrite && (
                      <div className="mx-item__controls">
                        <button type="button" className="btn btn--sm btn--outline mx-icon-btn" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move ${p.name} up`}>
                          <ArrowUp size={14} />
                        </button>
                        <button type="button" className="btn btn--sm btn--outline mx-icon-btn" onClick={() => move(index, 1)} disabled={index === rows.length - 1} aria-label={`Move ${p.name} down`}>
                          <ArrowDown size={14} />
                        </button>
                        <button type="button" className="btn btn--sm btn--outline mx-icon-btn" onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))} aria-label={`Unpin ${p.name}`} title="Unpin">
                          <X size={14} />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ReactSortable>
          )}

          {canWrite && (
            <div style={{ marginTop: 'var(--sp-5)' }}>
              <h4 className="mx-subhead">Pin a product</h4>
              <ProductPicker
                id="mx-pin-search"
                products={available}
                onPick={(p) => setRows((prev) => [...prev, { id: p.id }])}
                actionLabel="Pin"
                actionIcon={Pin}
                disabledReason={full ? `You can pin up to ${data.max} products. Unpin one first.` : null}
                describe={describe}
              />
            </div>
          )}
        </WorkspaceCard>

        <WorkspaceCard id="mx-placements" icon={Star} title="Where pinned products appear" subtitle={`${pinnedLive} of ${rows.length} pinned ${rows.length === 1 ? 'product is' : 'products are'} live`}>
          <ul className="mx-places">
            <li className="mx-place">
              <Store size={18} aria-hidden="true" />
              <span>
                <strong>Shop, Featured order</strong>
                First on the shop page, in your order, whenever a visitor hasn't chosen another sort. This applies to All products
                and to each category, so a pinned candle leads the Candles page too.
              </span>
            </li>
            <li className="mx-place">
              <House size={18} aria-hidden="true" />
              <span>
                <strong>Homepage, Favourites row</strong>
                {home.favouritesRowShowing
                  ? `Showing now. Fewer than ${home.giftsMin} gift items are live, so "Gifted by TOCA" shows your Favourites: pinned products first as TOCA Pick, then Bestsellers and Popular products, up to ${home.grid}.`
                  : `Not showing now. ${home.liveGiftItems} gift items are live, so the homepage shows "Gifted by TOCA" instead. The Favourites row returns, led by your pins, if fewer than ${home.giftsMin} gift items are live.`}
              </span>
            </li>
            <li className="mx-place">
              <Info size={18} aria-hidden="true" />
              <span>
                <strong>Not affected</strong>
                The Best-selling, Newest and price sorts, and the shop's Gifts and New Arrivals views, keep their own order.
                Drafts and gift sets outside their dates never show, even when pinned.
              </span>
            </li>
          </ul>
        </WorkspaceCard>
      </div>
    </div>
  );
}
