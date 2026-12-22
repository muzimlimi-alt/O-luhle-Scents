import { useState, useEffect, useMemo, useCallback } from 'react';
import { collectionsApi } from '../services/api';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { ImageSlot } from '../components/ImageSlot';
import { WorkspaceCard, WorkspaceDirtyBadge } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useDirtyKeys } from '../hooks/useDirtyKeys';
import { useHashTab } from '../hooks/useHashTab';
import { useBeforeUnloadDirty } from '../hooks/useBeforeUnloadDirty';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import {
  Layers, Plus, Save, Loader2, Archive, X, RotateCcw,
} from 'lucide-react';

// Settings-style re-skin. Each collection is a WorkspaceCard; hero image
// slot lives inline inside the card body (only after first save, since
// we need a collection id to upload against). Write / archive buttons
// are permission-gated (canWrite / canDelete) and disappear entirely for
// read-only admins.

const EMPTY_FORM = { name: '', description: '', displayOrder: '0', isActive: true, featuredOnHomepage: false, homepageTagline: '' };

const TABS = [
  { id: 'all', label: 'All collections', icon: Layers },
];

const pickFields = (c) => ({
  name: c.name || '',
  description: c.description || '',
  displayOrder: String(c.displayOrder ?? 0),
  isActive: c.isActive ?? true,
  featuredOnHomepage: c.featuredOnHomepage ?? false,
  homepageTagline: c.homepageTagline || '',
});

const flatten = (formsById) => {
  const out = {};
  for (const id of Object.keys(formsById || {})) {
    const f = formsById[id] || {};
    for (const k of ['name', 'description', 'displayOrder', 'isActive', 'featuredOnHomepage', 'homepageTagline']) {
      out[`${id}.${k}`] = typeof f[k] === 'boolean' ? String(f[k]) : (f[k] || '');
    }
  }
  return out;
};

export function Collections() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('collections', 'write');
  const canDelete = hasPermission('collections', 'delete');

  const [collections, setCollections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  const [baselines, setBaselines] = useState({});
  const [forms, setForms] = useState({});
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [saving, setSaving] = useState({});
  const [uploadingId, setUploadingId] = useState(null);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [newDraft, setNewDraft] = useState(null);
  const [creating, setCreating] = useState(false);

  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS);

  const fetchCollections = useCallback(async () => {
    setLoading(true);
    try {
      const data = await collectionsApi.list();
      const next = Array.isArray(data) ? data : [];
      setCollections(next);
      setBaselines(() => {
        const b = {};
        for (const c of next) b[c.id] = pickFields(c);
        return b;
      });
      setForms((prev) => {
        const f = {};
        for (const c of next) f[c.id] = prev[c.id] || pickFields(c);
        return f;
      });
      setCollapsed((prev) => (prev.size === 0 ? new Set(next.map((c) => c.id)) : prev));
    } catch (err) {
      console.error('Failed to fetch collections:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load collections. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchCollections(); }, [fetchCollections]);

  const currentFlat = useMemo(() => flatten(forms), [forms]);
  const baselineFlat = useMemo(() => flatten(baselines), [baselines]);
  const { isDirty: isKeyDirty, anyDirty } = useDirtyKeys(currentFlat, baselineFlat);

  const isCollectionDirty = (id) =>
    ['name', 'description', 'displayOrder', 'isActive', 'featuredOnHomepage', 'homepageTagline']
      .some((k) => isKeyDirty(`${id}.${k}`));

  useBeforeUnloadDirty(anyDirty || !!newDraft);

  const toggleCollapsed = (id) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const setField = (id, key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForms((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [key]: value } }));
  };

  const resetCollection = (id) => {
    setForms((prev) => ({ ...prev, [id]: { ...baselines[id] } }));
  };

  const saveCollection = async (id) => {
    const form = forms[id];
    if (!form?.name?.trim()) {
      showMessage('warning', 'Name required', 'A collection needs a name.');
      return;
    }
    setSaving((prev) => ({ ...prev, [id]: true }));
    const snapshot = {
      name: form.name,
      description: form.description,
      displayOrder: parseInt(form.displayOrder, 10) || 0,
      isActive: form.isActive,
      featuredOnHomepage: form.featuredOnHomepage,
      homepageTagline: form.homepageTagline,
    };
    try {
      const updated = await collectionsApi.update(id, snapshot);
      setBaselines((prev) => ({ ...prev, [id]: pickFields(updated || { ...form, ...snapshot }) }));
      setCollections((prev) => prev.map((c) => (c.id === id ? { ...c, ...(updated || snapshot) } : c)));
      showMessage('success', 'Collection Updated', `${form.name} has been saved.`);
    } catch (err) {
      showMessage('error', 'Save Failed', err.message);
    } finally {
      setSaving((prev) => ({ ...prev, [id]: false }));
    }
  };

  const askArchive = (c) => setDeleteTarget(c);
  const cancelArchive = () => { if (!deleting) setDeleteTarget(null); };
  const confirmArchive = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await collectionsApi.delete(deleteTarget.id);
      showMessage('success', 'Collection Archived', `"${deleteTarget.name}" is now hidden from the storefront.`);
      setDeleteTarget(null);
      await fetchCollections();
    } catch (err) {
      showMessage('error', 'Archive Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  // ── Image upload ──
  const handleImageUpload = async (id, file) => {
    if (!canWrite) return;
    setUploadingId(id);
    try {
      const updated = await collectionsApi.uploadImage(id, file);
      setCollections((prev) => prev.map((c) => (c.id === id ? updated : c)));
      showMessage('success', 'Image Uploaded', 'Collection image has been updated.');
    } catch (err) {
      showMessage('error', 'Image Upload Failed', err.message);
    } finally {
      setUploadingId(null);
    }
  };

  const handleImageRemove = async (id) => {
    if (!canWrite) return;
    try {
      const updated = await collectionsApi.removeImage(id);
      setCollections((prev) => prev.map((c) => (c.id === id ? updated : c)));
      showMessage('success', 'Image Removed', 'Collection image has been cleared.');
    } catch (err) {
      showMessage('error', 'Image Remove Failed', err.message);
    }
  };

  // ── New collection ──
  const openNewDraft = () => setNewDraft({ form: { ...EMPTY_FORM } });
  const closeNewDraft = () => { if (!creating) setNewDraft(null); };
  const setNewField = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setNewDraft((prev) => (prev ? { ...prev, form: { ...prev.form, [key]: value } } : prev));
  };
  const submitNew = async () => {
    if (!newDraft?.form?.name?.trim()) {
      showMessage('warning', 'Name required', 'A collection needs a name.');
      return;
    }
    setCreating(true);
    try {
      await collectionsApi.create({
        name: newDraft.form.name,
        description: newDraft.form.description,
        displayOrder: parseInt(newDraft.form.displayOrder, 10) || 0,
        isActive: newDraft.form.isActive,
        featuredOnHomepage: newDraft.form.featuredOnHomepage,
        homepageTagline: newDraft.form.homepageTagline,
      });
      showMessage('success', 'Collection Created', `${newDraft.form.name} is now available.`);
      setNewDraft(null);
      await fetchCollections();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    } finally {
      setCreating(false);
    }
  };

  const filteredCollections = useMemo(() => {
    const q = searchTerm.toLowerCase();
    if (!q) return collections;
    return collections.filter((c) =>
      c.name.toLowerCase().includes(q) || (c.slug || '').toLowerCase().includes(q),
    );
  }, [collections, searchTerm]);

  return (
    <div className="ws-page collections-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><Layers size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Merchandising</p>
        <h1 className="ws-hero__title">Collections</h1>
        <p className="ws-hero__sub">
          Merchandising groupings — Premium, Signature, Flame &amp; Bloom. Sit alongside Categories; one product can belong to many.
          <br />
          <span className="ws-hero__sub--muted">
            Each collection saves independently — your edits in one card won't affect another.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      {canWrite && (
        <div className="ws-list-actions">
          <button className="btn btn--primary btn--sm" onClick={openNewDraft} disabled={!!newDraft}>
            <Plus size={15} /> New Collection
          </button>
        </div>
      )}

      <WorkspaceTabs
        tabs={TABS.map((t) => ({ ...t, dirty: anyDirty || !!newDraft }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Collection sections"
        panelIdPrefix="collections-panel"
      />

      <FilterBar
        search={searchTerm}
        onSearchChange={setSearchTerm}
        onClear={() => setSearchTerm('')}
        placeholder="Search by name or slug…"
      />

      <div className="ws-stack" role="tabpanel" id={`collections-panel-${activeTab}`} aria-labelledby={`ws-tab-${activeTab}`}>
        {newDraft && canWrite && (
          <NewCollectionCard
            form={newDraft.form}
            onField={setNewField}
            onCancel={closeNewDraft}
            onSave={submitNew}
            saving={creating}
          />
        )}

        {loading ? (
          <LoadingState label="Loading collections..." />
        ) : filteredCollections.length === 0 ? (
          <EmptyState
            icon={<Layers size={40} />}
            title={searchTerm ? 'No matching collections' : 'No collections yet'}
            description={searchTerm ? 'Try a different search term.' : 'Create your first merchandising collection to get started.'}
          />
        ) : (
          filteredCollections.map((c) => {
            const dirty = isCollectionDirty(c.id);
            const busy = !!saving[c.id];
            const uploading = uploadingId === c.id;
            const form = forms[c.id] || pickFields(c);
            const heroImageUrl = c.image ? `/images/collections/${c.image}` : '';
            return (
              <WorkspaceCard
                key={c.id}
                id={`collection-${c.id}`}
                bodyIdPrefix="collections"
                icon={Layers}
                title={form.name || c.name || 'Unnamed collection'}
                subtitle={buildCollectionSubtitle(c, form)}
                collapsed={collapsed.has(c.id)}
                onToggle={() => toggleCollapsed(c.id)}
                dirty={dirty}
                headerRight={
                  <>
                    {dirty && <WorkspaceDirtyBadge />}
                    <StatusBadge tone={c.isActive ? 'success' : 'neutral'} label={c.isActive ? 'Active' : 'Archived'} />
                  </>
                }
                footer={
                  <>
                    {canDelete && (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => askArchive(c)}
                        disabled={busy || uploading}
                      >
                        <Archive size={14} /> <span>Archive</span>
                      </button>
                    )}
                    {dirty && canWrite && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm ws-reset-btn"
                        onClick={() => resetCollection(c.id)}
                        disabled={busy}
                      >
                        <RotateCcw size={14} /> <span>Reset</span>
                      </button>
                    )}
                    {canWrite && (
                      <button
                        type="button"
                        className="btn btn--primary ws-save-btn"
                        disabled={busy || uploading || !dirty}
                        onClick={() => saveCollection(c.id)}
                        aria-label={`Save ${form.name || c.name}`}
                      >
                        {busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                        <span>{busy ? 'Saving…' : 'Save Changes'}</span>
                      </button>
                    )}
                  </>
                }
              >
                <div className="collection-form">
                  <FormField label="Name" required>
                    <input type="text" value={form.name} onChange={setField(c.id, 'name')} disabled={!canWrite} />
                  </FormField>
                  <FormField label="Description">
                    <textarea
                      rows={3}
                      value={form.description}
                      onChange={setField(c.id, 'description')}
                      disabled={!canWrite}
                      placeholder="A short editorial line shown on the storefront landing page."
                    />
                  </FormField>
                  <FormField label="Display Order">
                    <input type="number" value={form.displayOrder} onChange={setField(c.id, 'displayOrder')} disabled={!canWrite} />
                  </FormField>
                  <label className="collection-active-check">
                    <input
                      type="checkbox"
                      checked={!!form.isActive}
                      onChange={setField(c.id, 'isActive')}
                      disabled={!canWrite}
                    />
                    Visible on the storefront
                  </label>
                  <label className="collection-active-check">
                    <input
                      type="checkbox"
                      checked={!!form.featuredOnHomepage}
                      onChange={setField(c.id, 'featuredOnHomepage')}
                      disabled={!canWrite}
                    />
                    Featured in "Shop by Mood" on homepage
                  </label>
                  {form.featuredOnHomepage && (
                    <FormField label="Homepage tagline" hint="Short description shown on the mood card (max 200 chars)">
                      <input type="text" value={form.homepageTagline} onChange={setField(c.id, 'homepageTagline')} maxLength={200} placeholder="e.g. Understated elegance for the refined spirit" disabled={!canWrite} />
                    </FormField>
                  )}
                  <FormField
                    label="Hero image"
                    hint={`Shown on /shop.html?collection=${c.slug}. Portrait storefront crop is 3:4 on mobile, 2:3 on desktop.`}
                  >
                    <ImageSlot
                      label="Hero image"
                      imageUrl={heroImageUrl}
                      onUpload={canWrite ? (file) => handleImageUpload(c.id, file) : undefined}
                      onRemove={canWrite ? () => handleImageRemove(c.id) : undefined}
                      uploading={uploading}
                      aspectRatio="3 / 4"
                      maxWidth="240px"
                      disabled={!canWrite}
                      accept="image/jpeg,image/png,image/webp"
                    />
                  </FormField>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      <ConfirmDelete
        isOpen={!!deleteTarget}
        title={deleteTarget ? `Archive "${deleteTarget.name}"?` : 'Archive collection?'}
        confirmLabel="Archive"
        destructive={false}
        body={<p>This only works if the collection has no linked products. It hides the collection from the storefront but keeps its data for reference.</p>}
        onCancel={cancelArchive}
        onConfirm={confirmArchive}
        busy={deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .ws-list-actions {
          display: flex;
          justify-content: stretch;
          margin-bottom: var(--sp-2, 8px);
        }
        .ws-list-actions > * { flex: 1; justify-content: center; }

        .collection-form { display: flex; flex-direction: column; gap: var(--sp-3, 12px); }
        .collection-active-check {
          display: flex;
          align-items: center;
          gap: var(--sp-2, 8px);
          font-size: 0.85rem;
          color: var(--text-muted);
          min-height: 44px;
          cursor: pointer;
        }
        .collection-active-check input[type="checkbox"] {
          width: 20px; height: 20px;
          accent-color: var(--y-base);
          cursor: pointer;
        }

        @media (min-width: 640px) {
          .ws-list-actions { justify-content: flex-end; }
          .ws-list-actions > * { flex: 0 0 auto; }
          .collection-active-check { min-height: 0; }
          .collection-active-check input[type="checkbox"] { width: 16px; height: 16px; }
        }
      `}} />
    </div>
  );
}

function buildCollectionSubtitle(c, form) {
  const parts = [];
  if (c.slug) parts.push(c.slug);
  const productCount = c._count?.products ?? 0;
  parts.push(`${productCount} product${productCount === 1 ? '' : 's'}`);
  if ((form.displayOrder || c.displayOrder) != null) {
    parts.push(`#${form.displayOrder || c.displayOrder}`);
  }
  return parts.join(' · ');
}

function NewCollectionCard({ form, onField, onCancel, onSave, saving }) {
  const canSave = !!form.name?.trim() && !saving;
  return (
    <WorkspaceCard
      id="new-collection"
      bodyIdPrefix="collections"
      icon={Plus}
      title="New collection"
      className="ws-card--new"
      headerRight={
        <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel} disabled={saving} aria-label="Cancel">
          <X size={14} />
        </button>
      }
      footer={
        <>
          <button type="button" className="btn btn--outline btn--sm" onClick={onCancel} disabled={saving}>Cancel</button>
          <button type="button" className="btn btn--primary ws-save-btn" onClick={onSave} disabled={!canSave}>
            {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
            <span>{saving ? 'Saving…' : 'Create Collection'}</span>
          </button>
        </>
      }
    >
      <div className="collection-form">
        <FormField label="Name" required>
          <input type="text" value={form.name} onChange={onField('name')} placeholder="e.g. Flame & Bloom" autoFocus />
        </FormField>
        <FormField label="Description">
          <textarea rows={3} value={form.description} onChange={onField('description')} placeholder="A short editorial line shown on the storefront landing page." />
        </FormField>
        <FormField label="Display Order">
          <input type="number" value={form.displayOrder} onChange={onField('displayOrder')} />
        </FormField>
        <label className="collection-active-check">
          <input type="checkbox" checked={!!form.isActive} onChange={onField('isActive')} />
          Visible on the storefront
        </label>
        <label className="collection-active-check">
          <input type="checkbox" checked={!!form.featuredOnHomepage} onChange={onField('featuredOnHomepage')} />
          Featured in "Shop by Mood" on homepage
        </label>
        {form.featuredOnHomepage && (
          <FormField label="Homepage tagline" hint="Short description shown on the mood card">
            <input type="text" value={form.homepageTagline} onChange={onField('homepageTagline')} maxLength={200} placeholder="e.g. Understated elegance for the refined spirit" />
          </FormField>
        )}
        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
          Hero image can be uploaded after creation — save first, then open the card.
        </p>
      </div>
    </WorkspaceCard>
  );
}

export default Collections;
