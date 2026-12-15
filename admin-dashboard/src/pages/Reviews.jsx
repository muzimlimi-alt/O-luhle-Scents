import { useState, useEffect, useCallback, useMemo } from 'react';
import { Check, X, Trash2, MessageSquare, RefreshCw, Clock, CheckCircle2, XCircle } from 'lucide-react';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import { reviewsApi } from '../services/api';

const STATUS_TONE = { pending: 'warning', approved: 'success', rejected: 'error' };

const TABS = [
  { id: 'all', label: 'All reviews', icon: MessageSquare },
  { id: 'pending', label: 'Pending', icon: Clock },
  { id: 'approved', label: 'Approved', icon: CheckCircle2 },
  { id: 'rejected', label: 'Rejected', icon: XCircle },
];

function Stars({ rating }) {
  return (
    <span style={{ color: 'var(--y-base, #b89b6a)', fontSize: '0.95rem', letterSpacing: 2 }}>
      {[1, 2, 3, 4, 5].map(i => (
        <span key={i} style={{ opacity: i <= rating ? 1 : 0.25 }}>&#9733;</span>
      ))}
    </span>
  );
}

export function Reviews() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('reviews', 'write');
  const canDelete = hasPermission('reviews', 'delete');

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState({});

  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, 'all');

  const statusFilter = activeTab === 'all' ? '' : activeTab;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      params.limit = 200;
      const res = await reviewsApi.list(params);
      setItems(res.reviews || []);
      setTotal(res.total || 0);
      if (!statusFilter) {
        setPendingCount((res.reviews || []).filter(r => r.status === 'pending').length);
      } else {
        const allRes = await reviewsApi.list({ limit: 200 });
        setPendingCount((allRes.reviews || []).filter(r => r.status === 'pending').length);
      }
    } catch (err) {
      showMessage('error', 'Load Failed', err.message || 'Unable to load reviews.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, showMessage]);

  useEffect(() => { load(); }, [load]);

  async function moderate(id, status) {
    setBusyId(id);
    try {
      await reviewsApi.moderate(id, status);
      showMessage('success', status === 'approved' ? 'Approved' : 'Rejected');
      load();
    } catch (err) {
      showMessage('error', 'Failed', err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await reviewsApi.remove(deleteTarget.id);
      showMessage('success', 'Deleted', 'Review removed.');
      setDeleteTarget(null);
      load();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  }

  const filtered = useMemo(() => {
    if (!search.trim()) return items;
    const q = search.toLowerCase();
    return items.filter(r =>
      (r.product?.name || '').toLowerCase().includes(q) ||
      (r.customer?.name || '').toLowerCase().includes(q) ||
      (r.customer?.email || '').toLowerCase().includes(q) ||
      (r.title || '').toLowerCase().includes(q) ||
      (r.body || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const toggle = (id) => setCollapsed(prev => ({ ...prev, [id]: prev[id] === false ? true : false }));

  const fmtDate = (d) => new Date(d).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });

  const tabsWithDirty = TABS.map(t => ({
    ...t,
    dirty: t.id === 'pending' && pendingCount > 0,
  }));

  return (
    <div className="ws-page">
      {/* ── Hero ── */}
      <div className="ws-hero">
        <div className="ws-hero__ornament">
          <span className="ws-hero__line" />
          <MessageSquare size={20} className="ws-hero__icon" />
          <span className="ws-hero__line" />
        </div>
        <span className="ws-hero__eyebrow">Customer voice</span>
        <h1 className="ws-hero__title">Reviews</h1>
        <p className="ws-hero__subtitle">
          {total} review{total === 1 ? '' : 's'}{pendingCount ? ` · ${pendingCount} pending moderation` : ''}
        </p>
        <p className="ws-hero__subtitle ws-hero__subtitle--muted">
          Moderate feedback before it appears on the storefront
        </p>
        <div className="ws-hero__divider" />
      </div>

      {/* ── Tabs ── */}
      <WorkspaceTabs
        tabs={tabsWithDirty}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={scrollRef}
        ariaLabel="Reviews tabs"
      />

      {/* ── Filter bar ── */}
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by product, customer, title, or body…"
        rightSlot={
          <button type="button" className="btn btn--sm" onClick={load} title="Refresh">
            <RefreshCw size={14} />
          </button>
        }
      />

      {/* ── Card stack ── */}
      <div className="ws-stack">
        {loading && items.length === 0 ? (
          <LoadingState label="Loading reviews…" />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<MessageSquare size={40} />}
            title={search ? 'No reviews match your search' : 'No reviews yet'}
            description={search ? 'Try a different search term.' : 'Customer reviews will appear here once submitted.'}
          />
        ) : (
          filtered.map(r => {
            const id = r.id;
            const isBusy = busyId === id;
            const customerName = r.customer?.name || r.customer?.email || 'Anonymous';
            return (
              <WorkspaceCard
                key={id}
                id={`rv-${id}`}
                icon={MessageSquare}
                title={r.product?.name || 'Unknown product'}
                subtitle={[
                  customerName,
                  `${r.rating} star${r.rating === 1 ? '' : 's'}`,
                  fmtDate(r.createdAt),
                ].filter(Boolean).join(' · ')}
                collapsed={collapsed[id] !== false}
                onToggle={() => toggle(id)}
                headerRight={<StatusBadge status={r.status} tone={STATUS_TONE[r.status]} />}
                footer={
                  <>
                    {canDelete && (
                      <button
                        type="button"
                        className="btn btn--sm btn--danger"
                        onClick={() => setDeleteTarget(r)}
                        disabled={isBusy}
                      >
                        <Trash2 size={14} /> Delete
                      </button>
                    )}
                    {canWrite && r.status !== 'rejected' && (
                      <button
                        type="button"
                        className="btn btn--sm"
                        onClick={() => moderate(id, 'rejected')}
                        disabled={isBusy}
                      >
                        <X size={14} /> Reject
                      </button>
                    )}
                    {canWrite && r.status !== 'approved' && (
                      <button
                        type="button"
                        className="btn btn--primary ws-save-btn"
                        onClick={() => moderate(id, 'approved')}
                        disabled={isBusy}
                      >
                        <Check size={14} /> {isBusy ? 'Working…' : 'Approve'}
                      </button>
                    )}
                  </>
                }
              >
                <div className="rv-meta">
                  <div className="rv-meta__field">
                    <span className="rv-meta__label">RATING</span>
                    <Stars rating={r.rating} />
                  </div>
                  <div className="rv-meta__field">
                    <span className="rv-meta__label">PRODUCT</span>
                    <span className="rv-meta__value">{r.product?.name || '—'}</span>
                  </div>
                  <div className="rv-meta__field">
                    <span className="rv-meta__label">CUSTOMER</span>
                    <span className="rv-meta__value">{customerName}</span>
                    {r.customer?.email && <span className="rv-meta__sub">{r.customer.email}</span>}
                  </div>
                  <div className="rv-meta__field">
                    <span className="rv-meta__label">SUBMITTED</span>
                    <span className="rv-meta__value">{fmtDate(r.createdAt)}</span>
                  </div>
                </div>
                {r.title && (
                  <div className="rv-body-block">
                    <span className="rv-meta__label">TITLE</span>
                    <p className="rv-body-block__title">{r.title}</p>
                  </div>
                )}
                {r.body && (
                  <div className="rv-body-block">
                    <span className="rv-meta__label">REVIEW</span>
                    <p className="rv-body-block__body">{r.body}</p>
                  </div>
                )}
              </WorkspaceCard>
            );
          })
        )}
      </div>

      <ConfirmDelete
        isOpen={!!deleteTarget}
        title="Delete review?"
        body={
          <p>
            Permanently remove this {deleteTarget?.rating}-star review by{' '}
            <strong>{deleteTarget?.customer?.name || deleteTarget?.customer?.email || 'Anonymous'}</strong>?
          </p>
        }
        confirmLabel="Delete"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        busy={deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .rv-meta {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
          margin-bottom: var(--sp-4, 16px);
        }
        @media (min-width: 640px) {
          .rv-meta { grid-template-columns: repeat(2, 1fr); }
        }
        @media (min-width: 1024px) {
          .rv-meta { grid-template-columns: repeat(4, 1fr); }
        }
        .rv-meta__field {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 10px 12px;
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          border-radius: var(--r, 10px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
        }
        .rv-meta__label {
          font-size: 0.68rem;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: var(--text-muted);
          font-weight: 600;
        }
        .rv-meta__value {
          font-size: 0.86rem;
          color: var(--text-primary);
          font-weight: 500;
        }
        .rv-meta__sub {
          font-size: 0.74rem;
          color: var(--text-muted);
        }
        .rv-body-block {
          display: flex;
          flex-direction: column;
          gap: 6px;
          padding: 12px 14px;
          margin-top: var(--sp-3, 12px);
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          border-radius: var(--r, 10px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
        }
        .rv-body-block__title {
          margin: 0;
          font-size: 0.95rem;
          font-weight: 600;
          color: var(--text-primary);
          line-height: 1.4;
        }
        .rv-body-block__body {
          margin: 0;
          font-size: 0.86rem;
          color: var(--text-secondary);
          line-height: 1.6;
          white-space: pre-wrap;
        }
      ` }} />
    </div>
  );
}

export default Reviews;
