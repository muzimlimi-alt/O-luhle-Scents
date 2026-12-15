import { useState, useEffect, useCallback, useMemo } from 'react';
import { Heart, ChevronRight, RefreshCw, User, Package } from 'lucide-react';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { Modal } from '../components/Modal';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import { wishlistsApi } from '../services/api';

const TABS = [
  { id: 'all', label: 'All wishlists', icon: Heart },
];

export function Wishlists() {
  const { showMessage } = useMessaging();
  const [wishlists, setWishlists] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState(null);
  const [collapsed, setCollapsed] = useState({});
  const limit = 25;

  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, 'all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await wishlistsApi.list({ page, limit });
      setWishlists(res.wishlists || []);
      setTotal(res.total || 0);
    } catch (err) {
      showMessage('error', 'Load Failed', err.message || 'Unable to load wishlists.');
    } finally {
      setLoading(false);
    }
  }, [page, showMessage]);

  useEffect(() => { load(); }, [load]);

  const viewCustomer = async (customerId) => {
    try {
      const res = await wishlistsApi.getByCustomer(customerId);
      setDetail(res);
    } catch (err) {
      showMessage('error', 'Load Failed', err.message || 'Unable to load customer wishlist.');
    }
  };

  const filtered = useMemo(() => {
    if (!search.trim()) return wishlists;
    const q = search.toLowerCase();
    return wishlists.filter(w =>
      (w.customer?.name || '').toLowerCase().includes(q) ||
      (w.customer?.email || '').toLowerCase().includes(q) ||
      (w.name || '').toLowerCase().includes(q)
    );
  }, [wishlists, search]);

  const toggle = (id) => setCollapsed(prev => ({ ...prev, [id]: prev[id] === false ? true : false }));

  const totalPages = Math.ceil(total / limit);

  const fmtDate = (d) => new Date(d).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });

  return (
    <div className="ws-page">
      {/* ── Hero ── */}
      <div className="ws-hero">
        <div className="ws-hero__ornament">
          <span className="ws-hero__line" />
          <Heart size={20} className="ws-hero__icon" />
          <span className="ws-hero__line" />
        </div>
        <span className="ws-hero__eyebrow">Customer intent</span>
        <h1 className="ws-hero__title">Wishlists</h1>
        <p className="ws-hero__subtitle">
          {total} wishlist{total !== 1 ? 's' : ''} saved by customers
        </p>
        <p className="ws-hero__subtitle ws-hero__subtitle--muted">
          Review the products your customers are saving for later
        </p>
        <div className="ws-hero__divider" />
      </div>

      {/* ── Tabs ── */}
      <WorkspaceTabs
        tabs={TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={scrollRef}
        ariaLabel="Wishlists tabs"
      />

      {/* ── Filter bar ── */}
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by customer or list name…"
        rightSlot={
          <button type="button" className="btn btn--sm" onClick={load} title="Refresh">
            <RefreshCw size={14} />
          </button>
        }
      />

      {/* ── Card stack ── */}
      <div className="ws-stack">
        {loading && wishlists.length === 0 ? (
          <LoadingState label="Loading wishlists…" />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Heart size={40} style={{ opacity: 0.4 }} />}
            title={search ? 'No wishlists match your search' : 'No wishlists yet'}
            description={search
              ? 'Try a different name or email.'
              : 'Customer wishlists will appear here once customers start saving products.'}
          />
        ) : (
          filtered.map(w => {
            const id = w.id;
            const itemCount = w._count?.items ?? w.items?.length ?? 0;
            const displayName = w.customer?.name || w.customer?.email || 'Unknown customer';
            return (
              <WorkspaceCard
                key={id}
                id={`wl-${id}`}
                icon={User}
                title={displayName}
                subtitle={[
                  w.name,
                  `${itemCount} item${itemCount === 1 ? '' : 's'}`,
                  `Updated ${fmtDate(w.updatedAt)}`,
                ].filter(Boolean).join(' · ')}
                collapsed={collapsed[id] !== false}
                onToggle={() => toggle(id)}
                footer={
                  <button
                    type="button"
                    className="btn btn--primary ws-save-btn"
                    onClick={() => viewCustomer(w.customerId)}
                  >
                    View full wishlist <ChevronRight size={14} />
                  </button>
                }
              >
                <div className="wl-meta">
                  <div className="wl-meta__field">
                    <span className="wl-meta__label">CUSTOMER</span>
                    <span className="wl-meta__value">{w.customer?.name || '—'}</span>
                  </div>
                  <div className="wl-meta__field">
                    <span className="wl-meta__label">EMAIL</span>
                    <span className="wl-meta__value">{w.customer?.email || '—'}</span>
                  </div>
                  <div className="wl-meta__field">
                    <span className="wl-meta__label">LIST NAME</span>
                    <span className="wl-meta__value">{w.name || '—'}</span>
                  </div>
                  <div className="wl-meta__field">
                    <span className="wl-meta__label">ITEMS</span>
                    <span className="wl-meta__value">{itemCount}</span>
                  </div>
                  <div className="wl-meta__field">
                    <span className="wl-meta__label">LAST UPDATED</span>
                    <span className="wl-meta__value">{fmtDate(w.updatedAt)}</span>
                  </div>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      {/* ── Pagination ── */}
      {totalPages > 1 && (
        <div className="ws-pagination">
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setPage(p => Math.max(1, p - 1))}
            disabled={page <= 1 || loading}
          >
            Previous
          </button>
          <span className="ws-pagination__label">Page {page} of {totalPages}</span>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setPage(p => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages || loading}
          >
            Next
          </button>
        </div>
      )}

      {/* ── Wishlist detail modal (preserved) ── */}
      <Modal
        isOpen={!!detail}
        title={`${detail?.customer?.name || 'Customer'}'s Wishlist`}
        onClose={() => setDetail(null)}
      >
        {detail?.wishlists?.length > 0 ? (
          detail.wishlists.map((wl) => (
            <div key={wl.id} style={{ marginBottom: 24 }}>
              <h4 style={{ marginBottom: 12, color: 'var(--y-base)' }}>
                <Package size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                {wl.name}
              </h4>
              {wl.items?.length > 0 ? (
                <table className="table" style={{ width: '100%' }}>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Added</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wl.items.map((item) => (
                      <tr key={item.id}>
                        <td>{item.product?.name || item.productId}</td>
                        <td>{new Date(item.addedAt).toLocaleDateString('en-ZA')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p style={{ color: 'var(--text-muted)' }}>No items in this list.</p>
              )}
            </div>
          ))
        ) : (
          <p style={{ color: 'var(--text-muted)' }}>No wishlists found.</p>
        )}
      </Modal>

      <style dangerouslySetInnerHTML={{ __html: `
        .wl-meta {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
        }
        @media (min-width: 640px) {
          .wl-meta { grid-template-columns: repeat(2, 1fr); }
        }
        @media (min-width: 1024px) {
          .wl-meta { grid-template-columns: repeat(3, 1fr); }
        }
        .wl-meta__field {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 10px 12px;
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          border-radius: var(--r, 10px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
        }
        .wl-meta__label {
          font-size: 0.68rem;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: var(--text-muted);
          font-weight: 600;
        }
        .wl-meta__value {
          font-size: 0.86rem;
          color: var(--text-primary);
          font-weight: 500;
        }
        .ws-pagination {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: var(--sp-3, 12px);
          margin-top: var(--sp-5, 20px);
        }
        .ws-pagination__label {
          font-size: 0.85rem;
          color: var(--text-muted);
          min-width: 110px;
          text-align: center;
        }
      ` }} />
    </div>
  );
}
