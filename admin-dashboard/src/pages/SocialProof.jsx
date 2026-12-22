import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { ReactSortable } from 'react-sortablejs';
import {
  Plus, Check, X, RotateCcw, Trash2, Quote, GripVertical, ArrowUpDown,
  ImagePlus, Clock, CheckCircle2, XCircle, RefreshCw, MessageSquare,
  Star, ExternalLink, Globe, Shield,
} from 'lucide-react';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { Drawer } from '../components/Drawer';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { FormField } from '../components/FormField';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { InfoTip } from '../components/InfoTip';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import { reviewsApi, testimonialsApi } from '../services/api';

const STATUS_TONE = { pending: 'warning', approved: 'success', rejected: 'error' };
const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');
const EMPTY_FORM = { name: '', designation: '', quote: '', photo: null, clearImage: false };

const PRIMARY_TABS = [
  { id: 'reviews', label: 'Product Reviews', icon: MessageSquare },
  { id: 'testimonials', label: 'Testimonials', icon: Quote },
  { id: 'google', label: 'Google Reviews', icon: Globe },
];

const REVIEW_SUB_TABS = [
  { id: 'all', label: 'All', icon: MessageSquare },
  { id: 'pending', label: 'Pending', icon: Clock },
  { id: 'approved', label: 'Approved', icon: CheckCircle2 },
  { id: 'rejected', label: 'Rejected', icon: XCircle },
];

const TEST_SUB_TABS = [
  { id: 'all', label: 'All', icon: Quote },
  { id: 'pending', label: 'Pending', icon: Clock },
  { id: 'approved', label: 'Approved', icon: CheckCircle2 },
  { id: 'rejected', label: 'Rejected', icon: XCircle },
];

const TAB_INFO = {
  reviews: {
    title: 'Product Reviews',
    content: (
      <>
        <p><strong>What it does:</strong> Product Reviews are star-rated feedback from verified customers who have received a delivered order containing the product.</p>
        <p><strong>Available functionality:</strong></p>
        <ul>
          <li>View all submitted reviews with product, customer, rating and date</li>
          <li>Filter by moderation status (pending, approved, rejected)</li>
          <li>Approve reviews to display them on the product detail page</li>
          <li>Reject inappropriate or spam reviews</li>
          <li>Delete reviews permanently</li>
          <li>Search by product name, customer or review content</li>
        </ul>
        <p><strong>How it works:</strong> Only customers with a delivered order can submit a review, once per product — from the product page, or by rating products inside the homepage testimonial form. Reviews start as <em>pending</em> and must be approved before they appear on the storefront. Each review is tied to a specific product and purchase.</p>
        <p><strong>Differs from Testimonials:</strong> Reviews are product-specific with star ratings and require a verified purchase. Testimonials are general brand endorsements from anyone. A review sent together with a testimonial is marked as such; each is still moderated on its own tab.</p>
      </>
    ),
  },
  testimonials: {
    title: 'Testimonials',
    content: (
      <>
        <p><strong>What it does:</strong> Testimonials are general brand endorsements displayed on the homepage or about page. They are not tied to a specific product.</p>
        <p><strong>Available functionality:</strong></p>
        <ul>
          <li>View all submitted testimonials with name, designation and quote</li>
          <li>Add testimonials manually (auto-approved)</li>
          <li>Moderate visitor-submitted testimonials (approve/reject)</li>
          <li>Edit testimonial text, name, designation and photo</li>
          <li>Reorder the display sequence on the storefront</li>
          <li>Delete testimonials permanently</li>
        </ul>
        <p><strong>How it works:</strong> Visitors can submit testimonials from the storefront (they start as <em>pending</em>). Signed-in customers can star-rate the products they've received in the same form, which files verified product reviews alongside the testimonial; customers reviewing on a product page can also opt to share it here. Admin-created testimonials are auto-approved. The display order on the storefront is controlled by the reorder function.</p>
        <p><strong>Differs from Reviews:</strong> Testimonials have no star rating and no purchase requirement. They represent general brand trust. A testimonial from a signed-in customer shows as <em>Verified customer</em>, with any product reviews sent with it listed underneath.</p>
      </>
    ),
  },
  google: {
    title: 'Google Reviews',
    content: (
      <>
        <p><strong>What it does:</strong> Configure your Google Business Profile link so customers can leave reviews on Google, boosting your SEO and local search visibility.</p>
        <p><strong>Available functionality:</strong></p>
        <ul>
          <li>Set your Google Business Profile Place ID</li>
          <li>Configure the Google rating badge displayed on product pages</li>
          <li>Set the average rating and review count (manually updated)</li>
          <li>Toggle the badge and review link visibility</li>
        </ul>
        <p><strong>How it works:</strong> Google Reviews live on Google's platform, not in TOCA's database. This section configures the link and badge that appear on your storefront to encourage customers to review you on Google. The rating shown is manually set — TOCA does not pull live data from Google's API.</p>
        <p><strong>Differs from Product Reviews:</strong> Google Reviews are business-level (not product-specific), managed by Google (not TOCA admin), and visible on Google Search/Maps.</p>
      </>
    ),
  },
};

function Stars({ rating }) {
  return (
    <span style={{ color: 'var(--y-base, #b89b6a)', fontSize: '0.95rem', letterSpacing: 2 }}>
      {[1, 2, 3, 4, 5].map(i => (
        <span key={i} style={{ opacity: i <= rating ? 1 : 0.25 }}>&#9733;</span>
      ))}
    </span>
  );
}

function monogram(name) {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  REVIEWS TAB
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function ReviewsTab() {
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
  const [subTab, setSubTab] = useState('all');
  const subScrollRef = useRef(null);

  const statusFilter = subTab === 'all' ? '' : subTab;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = { limit: 200 };
      if (statusFilter) params.status = statusFilter;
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

  const subTabsWithDirty = REVIEW_SUB_TABS.map(t => ({
    ...t,
    dirty: t.id === 'pending' && pendingCount > 0,
  }));

  return (
    <>
      <div className="sp-summary-row">
        <div className="sp-stat"><span className="sp-stat__num">{total}</span><span className="sp-stat__label">Total</span></div>
        <div className="sp-stat"><span className="sp-stat__num">{pendingCount}</span><span className="sp-stat__label">Pending</span></div>
        <div className="sp-stat"><span className="sp-stat__num">{items.filter(r => r.status === 'approved').length}</span><span className="sp-stat__label">Approved</span></div>
      </div>

      <WorkspaceTabs
        tabs={subTabsWithDirty}
        activeId={subTab}
        onChange={setSubTab}
        scrollRef={subScrollRef}
        ariaLabel="Review status filter"
      />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by product, customer, title or body…"
        rightSlot={
          <button type="button" className="btn btn--sm" onClick={load} title="Refresh">
            <RefreshCw size={14} />
          </button>
        }
      />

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
                subtitle={[customerName, `${r.rating} star${r.rating === 1 ? '' : 's'}`, r.testimonial ? 'With testimonial' : null, fmtDate(r.createdAt)].filter(Boolean).join(' · ')}
                collapsed={collapsed[id] !== false}
                onToggle={() => toggle(id)}
                headerRight={<StatusBadge tone={STATUS_TONE[r.status]} label={r.status[0].toUpperCase() + r.status.slice(1)} />}
                footer={
                  <>
                    {canDelete && (
                      <button type="button" className="btn btn--sm btn--danger" onClick={() => setDeleteTarget(r)} disabled={isBusy}>
                        <Trash2 size={14} /> Delete
                      </button>
                    )}
                    {canWrite && r.status !== 'rejected' && (
                      <button type="button" className="btn btn--sm" onClick={() => moderate(id, 'rejected')} disabled={isBusy}>
                        <X size={14} /> Reject
                      </button>
                    )}
                    {canWrite && r.status !== 'approved' && (
                      <button type="button" className="btn btn--primary ws-save-btn" onClick={() => moderate(id, 'approved')} disabled={isBusy}>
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
                {r.testimonial && (
                  <div className="rv-body-block">
                    <span className="rv-meta__label">SENT WITH A TESTIMONIAL</span>
                    <p className="rv-body-block__body">
                      The customer also left a testimonial ({r.testimonial.status}). It is moderated separately — see the{' '}
                      <a href="#testimonials">Testimonials tab</a>.
                    </p>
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
          <p>Permanently remove this {deleteTarget?.rating}-star review by{' '}
            <strong>{deleteTarget?.customer?.name || deleteTarget?.customer?.email || 'Anonymous'}</strong>?</p>
        }
        confirmLabel="Delete"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        busy={deleting}
      />
    </>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  TESTIMONIALS TAB
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function TestimonialsTab() {
  const { showMessage } = useMessaging();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [collapsed, setCollapsed] = useState({});

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [photoPreview, setPhotoPreview] = useState(null);
  const fileInputRef = useRef(null);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [reorderOpen, setReorderOpen] = useState(false);
  const [reorderList, setReorderList] = useState([]);
  const [reorderSaving, setReorderSaving] = useState(false);

  const [subTab, setSubTab] = useState('all');
  const subScrollRef = useRef(null);
  const statusFilter = subTab === 'all' ? '' : subTab;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await testimonialsApi.list(statusFilter);
      setItems(rows);
      const countSource = statusFilter ? await testimonialsApi.list() : rows;
      setPendingCount(countSource.filter(r => r.status === 'pending').length);
    } catch (err) {
      showMessage('error', 'Load Failed', err.message || 'Unable to load testimonials.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, showMessage]);

  useEffect(() => { load(); }, [load]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setPhotoPreview(null);
    setDrawerOpen(true);
  }
  function openEdit(item) {
    setEditing(item);
    setForm({ name: item.name, designation: item.designation || '', quote: item.quote, photo: null, clearImage: false });
    setPhotoPreview(item.imagePath ? `${API_ORIGIN}/${item.imagePath}` : null);
    setDrawerOpen(true);
  }
  function handlePhotoChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview);
    setForm(prev => ({ ...prev, photo: file, clearImage: false }));
    setPhotoPreview(URL.createObjectURL(file));
  }
  function handleClearPhoto() {
    if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview);
    setForm(prev => ({ ...prev, photo: null, clearImage: true }));
    setPhotoPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }
  function closeDrawer() {
    if (photoPreview?.startsWith('blob:')) URL.revokeObjectURL(photoPreview);
    setDrawerOpen(false);
  }
  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim() || !form.quote.trim()) {
      showMessage('warning', 'Missing Fields', 'Name and testimonial quote are required.');
      return;
    }
    setSaving(true);
    try {
      const body = new FormData();
      body.append('name', form.name.trim());
      body.append('designation', form.designation.trim());
      body.append('quote', form.quote.trim());
      if (form.photo) body.append('photo', form.photo);
      if (form.clearImage) body.append('clearImage', 'true');
      if (editing) {
        await testimonialsApi.update(editing.id, body);
        showMessage('success', 'Testimonial Updated');
      } else {
        await testimonialsApi.create(body);
        showMessage('success', 'Testimonial Added');
      }
      closeDrawer();
      load();
    } catch (err) {
      showMessage('error', 'Save Failed', err.message);
    } finally {
      setSaving(false);
    }
  }
  async function handleModerate(item, status) {
    setBusyId(item.id);
    try {
      await testimonialsApi.update(item.id, { status });
      showMessage('success', 'Status Updated');
      load();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    } finally {
      setBusyId(null);
    }
  }
  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await testimonialsApi.remove(deleteTarget.id);
      showMessage('success', 'Deleted');
      setDeleteTarget(null);
      load();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  }
  function openReorder() {
    setReorderList(items.filter(i => i.status === 'approved').map(i => ({ ...i })));
    setReorderOpen(true);
  }
  async function saveReorder() {
    setReorderSaving(true);
    try {
      await Promise.all(reorderList.map((item, index) =>
        item.displayOrder === index ? null : testimonialsApi.update(item.id, { displayOrder: index })
      ));
      showMessage('success', 'Order Saved');
      setReorderOpen(false);
      load();
    } catch (err) {
      showMessage('error', 'Reorder Failed', err.message);
    } finally {
      setReorderSaving(false);
    }
  }

  const filtered = useMemo(() => {
    if (!search.trim()) return items;
    const q = search.toLowerCase();
    return items.filter(t =>
      (t.name || '').toLowerCase().includes(q) ||
      (t.designation || '').toLowerCase().includes(q) ||
      (t.quote || '').toLowerCase().includes(q) ||
      (t.customer?.email || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const toggle = (id) => setCollapsed(prev => ({ ...prev, [id]: prev[id] === false ? true : false }));
  const approvedCount = items.filter(i => i.status === 'approved').length;
  const sourceLabel = (t) => t.customer ? 'Verified customer'
    : t.submittedBy ? t.submittedBy[0].toUpperCase() + t.submittedBy.slice(1) : 'Admin';
  const fmtDate = (d) => new Date(d).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });

  const subTabsWithDirty = TEST_SUB_TABS.map(t => ({
    ...t,
    dirty: t.id === 'pending' && pendingCount > 0,
  }));

  return (
    <>
      <div className="sp-summary-row">
        <div className="sp-stat"><span className="sp-stat__num">{items.length}</span><span className="sp-stat__label">Total</span></div>
        <div className="sp-stat"><span className="sp-stat__num">{pendingCount}</span><span className="sp-stat__label">Pending</span></div>
        <div className="sp-stat"><span className="sp-stat__num">{approvedCount}</span><span className="sp-stat__label">Approved</span></div>
      </div>

      <WorkspaceTabs
        tabs={subTabsWithDirty}
        activeId={subTab}
        onChange={setSubTab}
        scrollRef={subScrollRef}
        ariaLabel="Testimonials status filter"
      />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by name, designation or quote…"
        rightSlot={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn--sm" onClick={openReorder} disabled={approvedCount < 2}>
              <ArrowUpDown size={14} /> Reorder
            </button>
            <button type="button" className="btn btn--primary btn--sm" onClick={openAdd}>
              <Plus size={14} /> Add testimonial
            </button>
            <button type="button" className="btn btn--sm" onClick={load} title="Refresh">
              <RefreshCw size={14} />
            </button>
          </div>
        }
      />

      <div className="ws-stack">
        {loading && items.length === 0 ? (
          <LoadingState label="Loading testimonials…" />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Quote size={40} />}
            title={search ? 'No testimonials match your search' : 'No testimonials yet'}
            description={search ? 'Try a different search term.' : 'Submissions will appear here.'}
          />
        ) : (
          filtered.map(t => {
            const id = t.id;
            const isBusy = busyId === id;
            return (
              <WorkspaceCard
                key={id}
                id={`ts-${id}`}
                icon={Quote}
                title={t.name}
                subtitle={[
                  t.designation,
                  sourceLabel(t),
                  t.reviews?.length ? `${t.reviews.length} product review${t.reviews.length === 1 ? '' : 's'}` : null,
                  fmtDate(t.createdAt),
                ].filter(Boolean).join(' · ')}
                collapsed={collapsed[id] !== false}
                onToggle={() => toggle(id)}
                headerRight={<StatusBadge tone={STATUS_TONE[t.status]} label={t.status[0].toUpperCase() + t.status.slice(1)} />}
                footer={
                  <>
                    <button type="button" className="btn btn--sm btn--danger" onClick={() => setDeleteTarget(t)} disabled={isBusy}><Trash2 size={14} /> Delete</button>
                    <button type="button" className="btn btn--sm" onClick={() => openEdit(t)}>Edit</button>
                    {t.status === 'pending' ? (
                      <>
                        <button type="button" className="btn btn--sm" onClick={() => handleModerate(t, 'rejected')} disabled={isBusy}><X size={14} /> Reject</button>
                        <button type="button" className="btn btn--primary ws-save-btn" onClick={() => handleModerate(t, 'approved')} disabled={isBusy}>
                          <Check size={14} /> {isBusy ? 'Working…' : 'Approve'}
                        </button>
                      </>
                    ) : (
                      <button type="button" className="btn btn--sm" onClick={() => handleModerate(t, 'pending')} disabled={isBusy}><RotateCcw size={14} /> Return to pending</button>
                    )}
                  </>
                }
              >
                <div className="ts-detail">
                  <div className="ts-detail__avatar" aria-hidden="true">
                    {t.imagePath ? <img src={`${API_ORIGIN}/${t.imagePath}`} alt="" /> : <span>{monogram(t.name)}</span>}
                  </div>
                  <div className="ts-detail__body">
                    <blockquote className="ts-quote">"{t.quote}"</blockquote>
                    <div className="ts-detail__meta">
                      <div className="ts-detail__field"><span className="ts-detail__label">NAME</span><span className="ts-detail__value">{t.name}</span></div>
                      {t.designation && <div className="ts-detail__field"><span className="ts-detail__label">DESIGNATION</span><span className="ts-detail__value">{t.designation}</span></div>}
                      <div className="ts-detail__field">
                        <span className="ts-detail__label">SOURCE</span>
                        <span className="ts-detail__value">{sourceLabel(t)}</span>
                        {t.customer?.email && <span className="rv-meta__sub">{t.customer.email}</span>}
                      </div>
                      <div className="ts-detail__field"><span className="ts-detail__label">SUBMITTED</span><span className="ts-detail__value">{fmtDate(t.createdAt)}</span></div>
                    </div>
                    {t.reviews?.length > 0 && (
                      <div className="ts-linked">
                        <span className="ts-detail__label">PRODUCT REVIEWS SENT WITH THIS</span>
                        <ul className="ts-linked__list">
                          {t.reviews.map(rv => (
                            <li key={rv.id} className="ts-linked__item">
                              <span className="ts-linked__name">{rv.product?.name || 'Unknown product'}</span>
                              <Stars rating={rv.rating} />
                              <StatusBadge tone={STATUS_TONE[rv.status]} label={rv.status[0].toUpperCase() + rv.status.slice(1)} />
                            </li>
                          ))}
                        </ul>
                        <span className="rv-meta__sub">Reviews are moderated separately, in the <a href="#reviews">Product Reviews tab</a>.</span>
                      </div>
                    )}
                  </div>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      {/* Add/Edit drawer */}
      <Drawer isOpen={drawerOpen} onClose={closeDrawer} title={editing ? 'Edit Testimonial' : 'Add Testimonial'} width={480}>
        <form onSubmit={handleSubmit} className="ts-form">
          <FormField label="Name" required>
            <input type="text" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value.slice(0, 120) }))} placeholder="Client name" maxLength={120} required />
          </FormField>
          <FormField label="Designation" hint="Role or company — optional">
            <input type="text" value={form.designation} onChange={e => setForm(f => ({ ...f, designation: e.target.value.slice(0, 120) }))} placeholder="e.g. Loyal Customer" maxLength={120} />
          </FormField>
          <FormField label="Testimonial" required>
            <textarea rows={4} value={form.quote} onChange={e => setForm(f => ({ ...f, quote: e.target.value }))} placeholder="What did they say about TOCA?" required />
          </FormField>
          <div className="ts-photo-field">
            <span className="ts-photo-field__label">Photo <span className="ts-photo-field__hint">(optional)</span></span>
            <div className="ts-photo-row">
              <div className="ts-photo-preview">
                {photoPreview ? <img src={photoPreview} alt="Preview" /> : <span>{monogram(form.name)}</span>}
              </div>
              <div className="ts-photo-actions">
                <label className="btn btn--sm ts-photo-upload">
                  <ImagePlus size={14} /> {photoPreview ? 'Replace' : 'Upload'}
                  <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoChange} style={{ display: 'none' }} />
                </label>
                {photoPreview && <button type="button" className="btn btn--sm btn--danger" onClick={handleClearPhoto}>Remove</button>}
              </div>
            </div>
          </div>
          <div className="ts-drawer-actions">
            <button type="button" className="btn btn--sm" onClick={closeDrawer}>Cancel</button>
            <button type="submit" className="btn btn--primary ws-save-btn" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save Changes' : 'Add Testimonial'}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Reorder modal */}
      <Modal isOpen={reorderOpen} onClose={() => setReorderOpen(false)} title="Reorder Storefront Display" maxWidth={480}>
        <p className="ts-reorder-hint">Drag to set the order approved testimonials appear in on the storefront spotlight.</p>
        <ReactSortable list={reorderList} setList={setReorderList} className="ts-reorder-list" animation={200} handle=".ts-reorder-drag">
          {reorderList.map((item) => (
            <div key={item.id} className="ts-reorder-item">
              <span className="ts-reorder-drag"><GripVertical size={16} /></span>
              <div className="ts-reorder-avatar">
                {item.imagePath ? <img src={`${API_ORIGIN}/${item.imagePath}`} alt={item.name} /> : monogram(item.name)}
              </div>
              <div className="ts-reorder-text">
                <strong>{item.name}</strong>
                <span title={item.quote}>{item.quote.length > 60 ? `${item.quote.slice(0, 60)}…` : item.quote}</span>
              </div>
            </div>
          ))}
        </ReactSortable>
        <div className="ts-drawer-actions">
          <button type="button" className="btn btn--sm" onClick={() => setReorderOpen(false)}>Cancel</button>
          <button type="button" className="btn btn--primary ws-save-btn" onClick={saveReorder} disabled={reorderSaving}>
            {reorderSaving ? 'Saving…' : 'Save Order'}
          </button>
        </div>
      </Modal>

      <ConfirmDelete
        isOpen={!!deleteTarget}
        title="Delete testimonial?"
        body={
          <p>
            Permanently remove <strong>{deleteTarget?.name}</strong>'s testimonial?
            {deleteTarget?.reviews?.length > 0 && ' The product reviews sent with it are kept.'}
          </p>
        }
        confirmLabel="Delete"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        busy={deleting}
      />
    </>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  GOOGLE REVIEWS TAB
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
const GOOGLE_STORAGE_KEY = 'toca_google_reviews_config';

function GoogleReviewsTab() {
  const { showMessage } = useMessaging();

  const [config, setConfig] = useState(() => {
    try {
      const saved = localStorage.getItem(GOOGLE_STORAGE_KEY);
      return saved ? JSON.parse(saved) : { placeId: '', rating: '', reviewCount: '', enabled: false };
    } catch { return { placeId: '', rating: '', reviewCount: '', enabled: false }; }
  });
  const [dirty, setDirty] = useState(false);

  function update(key, value) {
    setConfig(prev => ({ ...prev, [key]: value }));
    setDirty(true);
  }

  function save() {
    localStorage.setItem(GOOGLE_STORAGE_KEY, JSON.stringify(config));
    setDirty(false);
    showMessage('success', 'Google Reviews Settings Saved', 'Changes will appear on the storefront.');
  }

  const reviewUrl = config.placeId
    ? `https://g.page/r/${config.placeId}/review`
    : 'https://g.page/r/YOUR_PLACE_ID/review';

  return (
    <>
      <div className="sp-google-intro">
        <div className="sp-google-intro__icon">
          <svg width="24" height="24" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
        </div>
        <div>
          <h3 style={{ margin: '0 0 4px', fontSize: '0.95rem' }}>Google Business Profile Integration</h3>
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Configure the Google review link and rating badge that appear on product pages. Google Reviews live on Google's platform — this section only controls what TOCA displays.
          </p>
        </div>
      </div>

      <div className="sp-google-cards">
        <WorkspaceCard icon={Globe} title="Place ID" subtitle="Your Google Business Profile identifier">
          <div className="sp-google-field">
            <FormField label="Google Place ID" hint={<>Find your Place ID at <a href="https://developers.google.com/maps/documentation/places/web-service/place-id" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--y-base)' }}>Google's Place ID Finder</a></>}>
              <input type="text" value={config.placeId} onChange={e => update('placeId', e.target.value.trim())} placeholder="e.g. ChIJN1t_tDeuEmsRUsoyG83frY4" />
            </FormField>
            {config.placeId && (
              <a href={reviewUrl} target="_blank" rel="noopener noreferrer" className="sp-google-test-link">
                <ExternalLink size={14} /> Test review link
              </a>
            )}
          </div>
        </WorkspaceCard>

        <WorkspaceCard icon={Star} title="Rating Badge" subtitle="Displayed on the storefront alongside product reviews">
          <div className="sp-google-field">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <FormField label="Average Rating" hint="e.g. 4.8">
                <input type="number" min="1" max="5" step="0.1" value={config.rating} onChange={e => update('rating', e.target.value)} placeholder="4.8" />
              </FormField>
              <FormField label="Review Count" hint="Total Google reviews">
                <input type="number" min="0" value={config.reviewCount} onChange={e => update('reviewCount', e.target.value)} placeholder="47" />
              </FormField>
            </div>
            <InfoTip maxWidth={340}>
              These values are entered manually. TOCA does not pull live data from the Google Places API. Update them periodically to keep the badge accurate.
            </InfoTip>
          </div>
        </WorkspaceCard>

        <WorkspaceCard icon={Shield} title="Visibility" subtitle="Control whether the Google badge appears on the storefront">
          <div className="sp-google-field">
            <label className="sp-toggle-row">
              <input type="checkbox" checked={config.enabled} onChange={e => update('enabled', e.target.checked)} />
              <span>Show Google Reviews badge on product pages</span>
            </label>
            <InfoTip maxWidth={300}>
              When enabled, a Google rating badge and "Review us on Google" link appears below product reviews. It is hidden when disabled or when no Place ID is set.
            </InfoTip>
          </div>
        </WorkspaceCard>
      </div>

      {/* Preview */}
      {config.enabled && config.placeId && config.rating && (
        <WorkspaceCard icon={Globe} title="Badge Preview" subtitle="How it appears on product pages">
          <div className="sp-google-preview">
            <div className="sp-google-preview__badge">
              <svg width="20" height="20" viewBox="0 0 24 24"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/></svg>
              <span style={{ fontWeight: 600 }}>{config.rating}</span>
              <Stars rating={Math.round(Number(config.rating) || 0)} />
              <span style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>({config.reviewCount} reviews)</span>
            </div>
            <a href={reviewUrl} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--y-base)', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ExternalLink size={14} /> Review TOCA on Google
            </a>
          </div>
        </WorkspaceCard>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
        <button type="button" className="btn btn--primary ws-save-btn" onClick={save} disabled={!dirty}>
          {dirty ? 'Save Settings' : 'Saved'}
        </button>
      </div>
    </>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
//  MAIN PAGE
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
export default function SocialProof() {
  const [activeTab, setActiveTab, scrollRef] = useHashTab(PRIMARY_TABS, 'reviews');

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={Star}
        eyebrow="Customer trust"
        title="Social Proof"
        sub="Manage product reviews, brand testimonials and Google Reviews in one place"
        note="Each source retains its own data and moderation — this page connects them"
      />

      <div className="sp-tabs-row">
        <WorkspaceTabs
          tabs={PRIMARY_TABS}
          activeId={activeTab}
          onChange={setActiveTab}
          scrollRef={scrollRef}
          ariaLabel="Social proof tabs"
        />
        <InfoTip maxWidth={420}>
          {TAB_INFO[activeTab]?.content}
        </InfoTip>
      </div>

      {activeTab === 'reviews' && <ReviewsTab />}
      {activeTab === 'testimonials' && <TestimonialsTab />}
      {activeTab === 'google' && <GoogleReviewsTab />}

      <style dangerouslySetInnerHTML={{ __html: `
        .sp-tabs-row {
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .sp-tabs-row .ws-tabs { flex: 1; }

        .sp-summary-row {
          display: flex;
          gap: var(--sp-3, 12px);
          margin-bottom: var(--sp-4, 16px);
          flex-wrap: wrap;
        }
        .sp-stat {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 2px;
          padding: 12px 20px;
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          border-radius: var(--r, 10px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
          flex: 1;
          min-width: 80px;
        }
        .sp-stat__num {
          font-size: 1.4rem;
          font-weight: 700;
          color: var(--y-base, #b89b6a);
          font-family: var(--f-display, inherit);
        }
        .sp-stat__label {
          font-size: 0.7rem;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--text-muted);
          font-weight: 600;
        }

        /* Google tab styles */
        .sp-google-intro {
          display: flex;
          gap: var(--sp-4, 16px);
          align-items: flex-start;
          padding: 16px 20px;
          margin-bottom: var(--sp-4, 16px);
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          border-radius: var(--r, 10px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
        }
        .sp-google-intro__icon {
          flex: none;
          width: 40px;
          height: 40px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .sp-google-cards {
          display: flex;
          flex-direction: column;
          gap: var(--sp-3, 12px);
        }
        .sp-google-field {
          display: flex;
          flex-direction: column;
          gap: var(--sp-3, 12px);
        }
        .sp-google-test-link {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 0.82rem;
          color: var(--y-base, #b89b6a);
          text-decoration: none;
        }
        .sp-google-test-link:hover { text-decoration: underline; }
        .sp-toggle-row {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 0.86rem;
          color: var(--text-primary);
          cursor: pointer;
        }
        .sp-toggle-row input[type="checkbox"] {
          width: 18px;
          height: 18px;
          accent-color: var(--y-base, #b89b6a);
        }
        .sp-google-preview {
          display: flex;
          flex-direction: column;
          gap: 8px;
          align-items: flex-start;
        }
        .sp-google-preview__badge {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 0.95rem;
        }

        /* Reuse existing review/testimonial card styles */
        .rv-meta {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
          margin-bottom: var(--sp-4, 16px);
        }
        @media (min-width: 640px) { .rv-meta { grid-template-columns: repeat(2, 1fr); } }
        @media (min-width: 1024px) { .rv-meta { grid-template-columns: repeat(4, 1fr); } }
        .rv-meta__field {
          display: flex; flex-direction: column; gap: 4px; padding: 10px 12px;
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          border-radius: var(--r, 10px); background: var(--bg-elevated, rgba(0,0,0,.2));
        }
        .rv-meta__label { font-size: 0.68rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-muted); font-weight: 600; }
        .rv-meta__value { font-size: 0.86rem; color: var(--text-primary); font-weight: 500; }
        .rv-meta__sub { font-size: 0.74rem; color: var(--text-muted); }
        .rv-body-block { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; margin-top: var(--sp-3, 12px); border: 1px solid var(--border-default, rgba(253,248,241,.12)); border-radius: var(--r, 10px); background: var(--bg-elevated, rgba(0,0,0,.2)); }
        .rv-body-block__title { margin: 0; font-size: 0.95rem; font-weight: 600; color: var(--text-primary); line-height: 1.4; }
        .rv-body-block__body { margin: 0; font-size: 0.86rem; color: var(--text-secondary); line-height: 1.6; white-space: pre-wrap; }

        .ts-detail { display: flex; flex-direction: column; gap: var(--sp-4, 16px); }
        @media (min-width: 640px) { .ts-detail { flex-direction: row; align-items: flex-start; } }
        .ts-detail__avatar { width: 56px; height: 56px; flex: none; border-radius: 50%; overflow: hidden; background: var(--bg-elevated, rgba(0,0,0,.2)); border: 1px solid var(--border-default, rgba(253,248,241,.12)); display: flex; align-items: center; justify-content: center; font-family: var(--f-display, inherit); font-size: 1.1rem; color: var(--y-base); }
        .ts-detail__avatar img { width: 100%; height: 100%; object-fit: cover; }
        .ts-detail__body { flex: 1; display: flex; flex-direction: column; gap: var(--sp-3, 12px); }
        .ts-quote { margin: 0; padding: 14px 16px; border-left: 3px solid var(--y-base); background: var(--bg-elevated, rgba(0,0,0,.2)); color: var(--text-primary); font-style: italic; font-size: 0.95rem; line-height: 1.6; border-radius: 0 var(--r, 10px) var(--r, 10px) 0; }
        .ts-detail__meta { display: grid; grid-template-columns: 1fr; gap: var(--sp-3, 12px); }
        @media (min-width: 640px) { .ts-detail__meta { grid-template-columns: repeat(2, 1fr); } }
        .ts-detail__field { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border: 1px solid var(--border-default, rgba(253,248,241,.12)); border-radius: var(--r, 10px); background: var(--bg-elevated, rgba(0,0,0,.2)); }
        .ts-detail__label { font-size: 0.68rem; letter-spacing: 0.1em; text-transform: uppercase; color: var(--text-muted); font-weight: 600; }
        .ts-detail__value { font-size: 0.86rem; color: var(--text-primary); font-weight: 500; }
        .ts-linked { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--border-default, rgba(253,248,241,.12)); border-radius: var(--r, 10px); background: var(--bg-elevated, rgba(0,0,0,.2)); }
        .ts-linked__list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
        .ts-linked__item { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
        .ts-linked__name { flex: 1; min-width: 140px; font-size: 0.86rem; color: var(--text-primary); }

        .ts-form { display: flex; flex-direction: column; gap: var(--sp-5, 20px); }
        .ts-form textarea { resize: vertical; min-height: 90px; }
        .ts-photo-field { display: flex; flex-direction: column; gap: var(--sp-2, 8px); }
        .ts-photo-field__label { font-size: 0.8rem; color: var(--text-secondary); }
        .ts-photo-field__hint { color: var(--text-muted); }
        .ts-photo-row { display: flex; align-items: center; gap: var(--sp-4, 16px); flex-wrap: wrap; }
        .ts-photo-preview { width: 64px; height: 64px; border-radius: 50%; overflow: hidden; flex: none; background: var(--bg-elevated, rgba(0,0,0,.2)); border: 1px solid var(--border-default, rgba(253,248,241,.12)); display: flex; align-items: center; justify-content: center; font-family: var(--f-display, inherit); font-size: 1.3rem; color: var(--y-base); }
        .ts-photo-preview img { width: 100%; height: 100%; object-fit: cover; }
        .ts-photo-actions { display: flex; gap: var(--sp-2, 8px); flex-wrap: wrap; }
        .ts-photo-upload { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
        .ts-drawer-actions { display: flex; gap: var(--sp-3, 12px); justify-content: flex-end; flex-wrap: wrap; margin-top: var(--sp-2, 8px); }

        .ts-reorder-hint { font-size: 0.82rem; color: var(--text-muted); margin: 0 0 var(--sp-4, 16px); }
        .ts-reorder-list { display: flex; flex-direction: column; gap: var(--sp-2, 8px); max-height: 50vh; overflow-y: auto; margin-bottom: var(--sp-5, 20px); }
        .ts-reorder-item { display: flex; align-items: center; gap: var(--sp-3, 12px); padding: 10px var(--sp-3, 12px); background: var(--bg-elevated, rgba(0,0,0,.2)); border: 1px solid var(--border-default, rgba(253,248,241,.12)); border-radius: var(--r, 10px); }
        .ts-reorder-drag { color: var(--text-muted); cursor: grab; display: inline-flex; flex: none; }
        .ts-reorder-avatar { width: 32px; height: 32px; font-size: 0.8rem; border-radius: 50%; overflow: hidden; background: var(--bg-elevated, rgba(0,0,0,.2)); border: 1px solid var(--border-default, rgba(253,248,241,.12)); display: flex; align-items: center; justify-content: center; font-family: var(--f-display, inherit); color: var(--y-base); flex: none; }
        .ts-reorder-avatar img { width: 100%; height: 100%; object-fit: cover; }
        .ts-reorder-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
        .ts-reorder-text strong { font-size: 0.85rem; font-weight: 500; }
        .ts-reorder-text span { font-size: 0.75rem; color: var(--text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      ` }} />
    </div>
  );
}
