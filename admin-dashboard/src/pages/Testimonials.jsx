import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { ReactSortable } from 'react-sortablejs';
import {
  Plus, Check, X, RotateCcw, Trash2, Quote, GripVertical, ArrowUpDown,
  ImagePlus, Clock, CheckCircle2, XCircle, RefreshCw,
} from 'lucide-react';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { Drawer } from '../components/Drawer';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { FormField } from '../components/FormField';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import { testimonialsApi } from '../services/api';

const STATUS_TONE = { pending: 'warning', approved: 'success', rejected: 'error' };
const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');
const EMPTY_FORM = { name: '', designation: '', quote: '', photo: null, clearImage: false };

const TABS = [
  { id: 'all', label: 'All testimonials', icon: Quote },
  { id: 'pending', label: 'Pending', icon: Clock },
  { id: 'approved', label: 'Approved', icon: CheckCircle2 },
  { id: 'rejected', label: 'Rejected', icon: XCircle },
];

function monogram(name) {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

export default function Testimonials() {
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

  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, 'all');
  const statusFilter = activeTab === 'all' ? '' : activeTab;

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
        showMessage('success', 'Testimonial Updated', 'Changes have been saved.');
      } else {
        await testimonialsApi.create(body);
        showMessage('success', 'Testimonial Added', 'It is now live on the storefront.');
      }
      closeDrawer();
      load();
    } catch (err) {
      showMessage('error', 'Save Failed', err.message || 'Unable to save this testimonial.');
    } finally {
      setSaving(false);
    }
  }

  async function handleModerate(item, status) {
    setBusyId(item.id);
    try {
      await testimonialsApi.update(item.id, { status });
      const VERB = { approved: 'approved', rejected: 'rejected', pending: 'returned to pending' };
      showMessage('success', 'Status Updated', `${item.name}'s testimonial was ${VERB[status]}.`);
      load();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message || 'Unable to update this testimonial.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await testimonialsApi.remove(deleteTarget.id);
      showMessage('success', 'Testimonial Deleted', 'The entry has been permanently removed.');
      setDeleteTarget(null);
      load();
    } catch (err) {
      showMessage('error', 'Deletion Failed', err.message || 'Unable to delete this testimonial.');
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
      showMessage('success', 'Order Saved', 'The storefront spotlight order has been updated.');
      setReorderOpen(false);
      load();
    } catch (err) {
      showMessage('error', 'Reorder Failed', err.message || 'Unable to save the new order.');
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
      (t.quote || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const toggle = (id) => setCollapsed(prev => ({ ...prev, [id]: prev[id] === false ? true : false }));

  const approvedCount = items.filter(i => i.status === 'approved').length;

  const tabsWithDirty = TABS.map(t => ({
    ...t,
    dirty: t.id === 'pending' && pendingCount > 0,
  }));

  const fmtDate = (d) => new Date(d).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });

  return (
    <div className="ws-page">
      {/* ── Hero ── */}
      <div className="ws-hero">
        <div className="ws-hero__ornament">
          <span className="ws-hero__line" />
          <Quote size={20} className="ws-hero__icon" />
          <span className="ws-hero__line" />
        </div>
        <span className="ws-hero__eyebrow">Social proof</span>
        <h1 className="ws-hero__title">Testimonials</h1>
        <p className="ws-hero__subtitle">
          {items.length} testimonial{items.length === 1 ? '' : 's'}
          {pendingCount ? ` · ${pendingCount} pending review` : ''}
        </p>
        <p className="ws-hero__subtitle ws-hero__subtitle--muted">
          Visitors can submit from the storefront — review and approve before it appears publicly
        </p>
        <div className="ws-hero__divider" />
      </div>

      {/* ── Primary actions ── */}
      <div className="ws-list-actions ws-list-actions--split">
        <button type="button" className="btn btn--sm" onClick={openReorder} disabled={approvedCount < 2}>
          <ArrowUpDown size={14} /> Reorder display
        </button>
        <button type="button" className="btn btn--primary btn--sm" onClick={openAdd}>
          <Plus size={14} /> Add testimonial
        </button>
      </div>

      {/* ── Tabs ── */}
      <WorkspaceTabs
        tabs={tabsWithDirty}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={scrollRef}
        ariaLabel="Testimonials tabs"
      />

      {/* ── Filter bar ── */}
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by name, designation or quote…"
        rightSlot={
          <button type="button" className="btn btn--sm" onClick={load} title="Refresh">
            <RefreshCw size={14} />
          </button>
        }
      />

      {/* ── Card stack ── */}
      <div className="ws-stack">
        {loading && items.length === 0 ? (
          <LoadingState label="Loading testimonials…" />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Quote size={40} />}
            title={search ? 'No testimonials match your search' : 'No testimonials yet'}
            description={search ? 'Try a different search term.' : 'Approved and pending submissions will appear here.'}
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
                  t.submittedBy ? t.submittedBy[0].toUpperCase() + t.submittedBy.slice(1) : 'Admin',
                  fmtDate(t.createdAt),
                ].filter(Boolean).join(' · ')}
                collapsed={collapsed[id] !== false}
                onToggle={() => toggle(id)}
                headerRight={<StatusBadge tone={STATUS_TONE[t.status]} label={t.status[0].toUpperCase() + t.status.slice(1)} />}
                footer={
                  <>
                    <button type="button" className="btn btn--sm btn--danger" onClick={() => setDeleteTarget(t)} disabled={isBusy}>
                      <Trash2 size={14} /> Delete
                    </button>
                    <button type="button" className="btn btn--sm" onClick={() => openEdit(t)}>Edit</button>
                    {t.status === 'pending' ? (
                      <>
                        <button type="button" className="btn btn--sm" onClick={() => handleModerate(t, 'rejected')} disabled={isBusy}>
                          <X size={14} /> Reject
                        </button>
                        <button type="button" className="btn btn--primary ws-save-btn" onClick={() => handleModerate(t, 'approved')} disabled={isBusy}>
                          <Check size={14} /> {isBusy ? 'Working…' : 'Approve'}
                        </button>
                      </>
                    ) : (
                      <button type="button" className="btn btn--sm" onClick={() => handleModerate(t, 'pending')} disabled={isBusy}>
                        <RotateCcw size={14} /> Return to pending
                      </button>
                    )}
                  </>
                }
              >
                <div className="ts-detail">
                  <div className="ts-detail__avatar" aria-hidden="true">
                    {t.imagePath ? <img src={`${API_ORIGIN}/${t.imagePath}`} alt="" /> : <span>{monogram(t.name)}</span>}
                  </div>
                  <div className="ts-detail__body">
                    <blockquote className="ts-quote">“{t.quote}”</blockquote>
                    <div className="ts-detail__meta">
                      <div className="ts-detail__field">
                        <span className="ts-detail__label">NAME</span>
                        <span className="ts-detail__value">{t.name}</span>
                      </div>
                      {t.designation && (
                        <div className="ts-detail__field">
                          <span className="ts-detail__label">DESIGNATION</span>
                          <span className="ts-detail__value">{t.designation}</span>
                        </div>
                      )}
                      <div className="ts-detail__field">
                        <span className="ts-detail__label">SOURCE</span>
                        <span className="ts-detail__value">{t.submittedBy ? t.submittedBy[0].toUpperCase() + t.submittedBy.slice(1) : 'Admin'}</span>
                      </div>
                      <div className="ts-detail__field">
                        <span className="ts-detail__label">SUBMITTED</span>
                        <span className="ts-detail__value">{fmtDate(t.createdAt)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      {/* ── Add/Edit drawer (preserved) ── */}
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
                {photoPreview && (
                  <button type="button" className="btn btn--sm btn--danger" onClick={handleClearPhoto}>
                    Remove
                  </button>
                )}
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

      {/* ── Reorder modal (preserved) ── */}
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
        body={<p>Permanently remove <strong>{deleteTarget?.name}</strong>'s testimonial? This cannot be undone.</p>}
        confirmLabel="Delete"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        busy={deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .ws-list-actions--split {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          margin-bottom: var(--sp-3, 12px);
        }
        .ws-list-actions--split > * { flex: 1; justify-content: center; }
        @media (min-width: 640px) {
          .ws-list-actions--split { flex-direction: row; justify-content: flex-end; }
          .ws-list-actions--split > * { flex: 0 0 auto; }
        }

        .ts-detail {
          display: flex;
          flex-direction: column;
          gap: var(--sp-4, 16px);
        }
        @media (min-width: 640px) {
          .ts-detail { flex-direction: row; align-items: flex-start; }
        }
        .ts-detail__avatar {
          width: 56px; height: 56px;
          flex: none;
          border-radius: 50%;
          overflow: hidden;
          background: var(--bg-elevated, rgba(0,0,0,.2));
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: var(--f-display, inherit);
          font-size: 1.1rem;
          color: var(--y-base);
        }
        .ts-detail__avatar img { width: 100%; height: 100%; object-fit: cover; }
        .ts-detail__body { flex: 1; display: flex; flex-direction: column; gap: var(--sp-3, 12px); }
        .ts-quote {
          margin: 0;
          padding: 14px 16px;
          border-left: 3px solid var(--y-base);
          background: var(--bg-elevated, rgba(0,0,0,.2));
          color: var(--text-primary);
          font-style: italic;
          font-size: 0.95rem;
          line-height: 1.6;
          border-radius: 0 var(--r, 10px) var(--r, 10px) 0;
        }
        .ts-detail__meta {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
        }
        @media (min-width: 640px) {
          .ts-detail__meta { grid-template-columns: repeat(2, 1fr); }
        }
        .ts-detail__field {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 10px 12px;
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          border-radius: var(--r, 10px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
        }
        .ts-detail__label {
          font-size: 0.68rem;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: var(--text-muted);
          font-weight: 600;
        }
        .ts-detail__value {
          font-size: 0.86rem;
          color: var(--text-primary);
          font-weight: 500;
        }

        .ts-form {
          display: flex;
          flex-direction: column;
          gap: var(--sp-5, 20px);
        }
        .ts-form textarea {
          resize: vertical;
          min-height: 90px;
        }

        .ts-photo-field {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
        }
        .ts-photo-field__label {
          font-size: 0.8rem;
          color: var(--text-secondary);
        }
        .ts-photo-field__hint {
          color: var(--text-muted);
        }
        .ts-photo-row {
          display: flex;
          align-items: center;
          gap: var(--sp-4, 16px);
          flex-wrap: wrap;
        }
        .ts-photo-preview {
          width: 64px; height: 64px;
          border-radius: 50%;
          overflow: hidden;
          flex: none;
          background: var(--bg-elevated, rgba(0,0,0,.2));
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: var(--f-display, inherit);
          font-size: 1.3rem;
          color: var(--y-base);
        }
        .ts-photo-preview img { width: 100%; height: 100%; object-fit: cover; }
        .ts-photo-actions { display: flex; gap: var(--sp-2, 8px); flex-wrap: wrap; }
        .ts-photo-upload {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
        }
        .ts-drawer-actions {
          display: flex;
          gap: var(--sp-3, 12px);
          justify-content: flex-end;
          flex-wrap: wrap;
          margin-top: var(--sp-2, 8px);
        }

        .ts-reorder-hint {
          font-size: 0.82rem;
          color: var(--text-muted);
          margin: 0 0 var(--sp-4, 16px);
        }
        .ts-reorder-list {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          max-height: 50vh;
          overflow-y: auto;
          margin-bottom: var(--sp-5, 20px);
        }
        .ts-reorder-item {
          display: flex;
          align-items: center;
          gap: var(--sp-3, 12px);
          padding: 10px var(--sp-3, 12px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          border-radius: var(--r, 10px);
        }
        .ts-reorder-drag {
          color: var(--text-muted);
          cursor: grab;
          display: inline-flex;
          flex: none;
        }
        .ts-reorder-avatar {
          width: 32px; height: 32px;
          font-size: 0.8rem;
          border-radius: 50%;
          overflow: hidden;
          background: var(--bg-elevated, rgba(0,0,0,.2));
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          display: flex;
          align-items: center;
          justify-content: center;
          font-family: var(--f-display, inherit);
          color: var(--y-base);
          flex: none;
        }
        .ts-reorder-avatar img { width: 100%; height: 100%; object-fit: cover; }
        .ts-reorder-text {
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;
          flex: 1;
        }
        .ts-reorder-text strong {
          font-size: 0.85rem;
          font-weight: 500;
        }
        .ts-reorder-text span {
          font-size: 0.75rem;
          color: var(--text-muted);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      ` }} />
    </div>
  );
}
