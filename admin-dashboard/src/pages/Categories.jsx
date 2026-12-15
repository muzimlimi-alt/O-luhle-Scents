import { useState, useEffect, useCallback, useMemo } from 'react';
import { categoriesApi } from '../services/api';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceDirtyBadge } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { FormField } from '../components/FormField';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { ImageSlot } from '../components/ImageSlot';
import { useHashTab } from '../hooks/useHashTab';
import { useDirtyKeys } from '../hooks/useDirtyKeys';
import { useBeforeUnloadDirty } from '../hooks/useBeforeUnloadDirty';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import { LoadingState } from '../components/LoadingState';
import { EmptyState } from '../components/EmptyState';
import {
  FolderTree, CornerDownRight, Plus, RefreshCw, Image as ImageIcon,
} from 'lucide-react';

const TABS = [
  { id: 'all', label: 'All categories', icon: FolderTree },
];

const EMPTY_FORM = { name: '', description: '', parentId: '', displayOrder: '0' };

function pickFields(c) {
  return {
    name: c.name || '',
    description: c.description || '',
    parentId: c.parentId || '',
    displayOrder: String(c.displayOrder ?? 0),
  };
}

function flattenForDirty(forms) {
  const map = {};
  Object.entries(forms).forEach(([id, f]) => {
    Object.entries(f).forEach(([k, v]) => { map[`${id}.${k}`] = v; });
  });
  return map;
}

export function Categories() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('categories', 'write');
  const canDelete = hasPermission('categories', 'delete');

  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [forms, setForms] = useState({});
  const [baselines, setBaselines] = useState({});
  const [collapsed, setCollapsed] = useState({});
  const [saving, setSaving] = useState({});

  const [showNew, setShowNew] = useState(false);
  const [newForm, setNewForm] = useState(EMPTY_FORM);
  const [newSubmitting, setNewSubmitting] = useState(false);

  const [archiveTarget, setArchiveTarget] = useState(null);
  const [archiving, setArchiving] = useState(false);

  const [uploadingId, setUploadingId] = useState(null);

  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, 'all');

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    try {
      const data = await categoriesApi.list();
      const list = Array.isArray(data) ? data : [];
      setCategories(list);
      const nextForms = {};
      const nextBaselines = {};
      list.forEach(c => {
        const fields = pickFields(c);
        nextForms[c.id] = forms[c.id] || fields;
        nextBaselines[c.id] = fields;
      });
      setForms(nextForms);
      setBaselines(nextBaselines);
    } catch (err) {
      console.error('Failed to fetch categories:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load categories. Please refresh.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchCategories(); }, [fetchCategories]);

  const orderedRows = useMemo(() => {
    const byParent = {};
    categories.forEach(c => {
      const key = c.parentId || 'root';
      (byParent[key] = byParent[key] || []).push(c);
    });
    const rows = [];
    const walk = (parentKey, depth) => {
      (byParent[parentKey] || []).forEach(c => {
        rows.push({ ...c, depth });
        walk(c.id, depth + 1);
      });
    };
    walk('root', 0);
    return rows;
  }, [categories]);

  const filtered = orderedRows.filter(c =>
    !search || c.name.toLowerCase().includes(search.toLowerCase()) ||
    (c.slug || '').toLowerCase().includes(search.toLowerCase())
  );

  const dirtyMap = useMemo(() => flattenForDirty(forms), [forms]);
  const baselineMap = useMemo(() => flattenForDirty(baselines), [baselines]);
  const { dirtyKeys, anyDirty: anyFieldDirty } = useDirtyKeys(dirtyMap, baselineMap);

  // dirtyKeys is a Set — convert to iterable to use .some(), or check membership directly.
  const isDirty = (id) => {
    for (const k of dirtyKeys) {
      if (k.startsWith(`${id}.`)) return true;
    }
    return false;
  };
  const anyDirty = anyFieldDirty || showNew;

  useBeforeUnloadDirty(anyDirty);

  const setField = (id, field) => (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForms(prev => ({ ...prev, [id]: { ...prev[id], [field]: val } }));
  };

  const handleSave = async (id) => {
    const form = forms[id];
    if (!form) return;
    setSaving(prev => ({ ...prev, [id]: true }));
    try {
      const payload = { ...form, parentId: form.parentId || null };
      await categoriesApi.update(id, payload);
      showMessage('success', 'Category Updated', `"${form.name}" has been saved.`);
      const fields = pickFields({ ...form, id });
      setBaselines(prev => ({ ...prev, [id]: fields }));
      fetchCategories();
    } catch (err) {
      showMessage('error', 'Save Failed', err.message);
    } finally {
      setSaving(prev => ({ ...prev, [id]: false }));
    }
  };

  const handleReset = (id) => {
    if (baselines[id]) setForms(prev => ({ ...prev, [id]: { ...baselines[id] } }));
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!newForm.name.trim()) return;
    setNewSubmitting(true);
    try {
      const payload = { ...newForm, parentId: newForm.parentId || null };
      await categoriesApi.create(payload);
      showMessage('success', 'Category Created', `"${newForm.name}" is now live.`);
      setNewForm(EMPTY_FORM);
      setShowNew(false);
      fetchCategories();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    } finally {
      setNewSubmitting(false);
    }
  };

  const confirmArchive = async () => {
    if (!archiveTarget) return;
    setArchiving(true);
    try {
      await categoriesApi.delete(archiveTarget.id);
      showMessage('success', 'Category Archived', `"${archiveTarget.name}" is now hidden from the storefront.`);
      setArchiveTarget(null);
      fetchCategories();
    } catch (err) {
      showMessage('error', 'Archive Failed', err.message);
    } finally {
      setArchiving(false);
    }
  };

  const handleImageUpload = async (catId, file) => {
    setUploadingId(catId);
    try {
      await categoriesApi.uploadImage(catId, file);
      showMessage('success', 'Image Uploaded', 'Category banner has been updated.');
      fetchCategories();
    } catch (err) {
      showMessage('error', 'Image Upload Failed', err.message);
    } finally {
      setUploadingId(null);
    }
  };

  const handleImageRemove = async (catId) => {
    setUploadingId(catId);
    try {
      await categoriesApi.removeImage(catId);
      showMessage('success', 'Image Removed', 'Category banner has been cleared.');
      fetchCategories();
    } catch (err) {
      showMessage('error', 'Image Remove Failed', err.message);
    } finally {
      setUploadingId(null);
    }
  };

  const availableParents = (excludeId) => categories.filter(c => c.id !== excludeId);

  const topLevelCount = categories.filter(c => !c.parentId).length;
  const subCount = categories.filter(c => !!c.parentId).length;

  return (
    <div className="ws-page">
      {/* ── Hero ── */}
      <div className="ws-hero">
        <div className="ws-hero__ornament">
          <span className="ws-hero__line" />
          <FolderTree size={20} className="ws-hero__icon" />
          <span className="ws-hero__line" />
        </div>
        <span className="ws-hero__eyebrow">Catalogue</span>
        <h1 className="ws-hero__title">Categories</h1>
        <p className="ws-hero__subtitle">
          {topLevelCount} top-level · {subCount} sub-categor{subCount === 1 ? 'y' : 'ies'} · {categories.length} total
        </p>
        <p className="ws-hero__subtitle ws-hero__subtitle--muted">
          Organize the catalog into a browsable hierarchy
        </p>
        <div className="ws-hero__divider" />
      </div>

      {/* ── New Category button ── */}
      {canWrite && (
        <div className="ws-list-actions">
          <button type="button" className="btn btn--primary" onClick={() => setShowNew(v => !v)}>
            <Plus size={16} /> {showNew ? 'Cancel' : 'New Category'}
          </button>
        </div>
      )}

      {/* ── Tabs ── */}
      <WorkspaceTabs
        tabs={TABS.map(t => ({ ...t, dirty: anyDirty && t.id === 'all' }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={scrollRef}
        ariaLabel="Categories tabs"
      />

      {/* ── New Category Card ── */}
      {showNew && (
        <div className="ws-stack" style={{ marginBottom: 'var(--sp-3, 12px)' }}>
          <WorkspaceCard
            id="new-category"
            icon={Plus}
            title="New Category"
            as="form"
            onSubmit={handleCreate}
            footer={
              <>
                <button type="button" className="btn btn--sm" onClick={() => { setShowNew(false); setNewForm(EMPTY_FORM); }}>Cancel</button>
                <button type="submit" className="btn btn--primary ws-save-btn" disabled={newSubmitting || !newForm.name.trim()}>
                  {newSubmitting ? 'Creating…' : 'Create Category'}
                </button>
              </>
            }
          >
            <div className="ws-row">
              <FormField label="Name" required>
                <input type="text" value={newForm.name} onChange={e => setNewForm(f => ({ ...f, name: e.target.value }))} required placeholder="e.g. Candles" />
              </FormField>
              <FormField label="Parent Category">
                <select value={newForm.parentId} onChange={e => setNewForm(f => ({ ...f, parentId: e.target.value }))}>
                  <option value="">None — top level</option>
                  {categories.filter(c => !c.parentId).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </FormField>
            </div>
            <FormField label="Description">
              <textarea rows={2} value={newForm.description} onChange={e => setNewForm(f => ({ ...f, description: e.target.value }))} placeholder="Short description for the storefront" />
            </FormField>
            <FormField label="Display Order">
              <input type="number" value={newForm.displayOrder} onChange={e => setNewForm(f => ({ ...f, displayOrder: e.target.value }))} />
            </FormField>
          </WorkspaceCard>
        </div>
      )}

      {/* ── Filter ── */}
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search categories…"
        rightSlot={
          <button type="button" className="btn btn--sm" onClick={fetchCategories} title="Refresh">
            <RefreshCw size={14} />
          </button>
        }
      />

      {/* ── Card Stack ── */}
      <div className="ws-stack">
        {loading && categories.length === 0 ? (
          <LoadingState label="Loading categories…" />
        ) : filtered.length === 0 ? (
          <EmptyState icon={<FolderTree size={40} />} title="No categories found" description="Adjust your search or create your first category." />
        ) : (
          filtered.map(c => {
            const form = forms[c.id] || pickFields(c);
            const dirty = isDirty(c.id);
            const isSaving = saving[c.id];
            return (
              <WorkspaceCard
                key={c.id}
                id={`cat-${c.id}`}
                icon={c.depth > 0 ? <CornerDownRight size={16} /> : <FolderTree size={16} />}
                title={c.name}
                subtitle={[
                  c.slug,
                  `${c._count?.products ?? 0} product${(c._count?.products ?? 0) === 1 ? '' : 's'}`,
                  c.isActive ? 'Active' : 'Archived',
                ].filter(Boolean).join(' · ')}
                collapsed={collapsed[c.id] !== false}
                onToggle={() => setCollapsed(prev => ({ ...prev, [c.id]: prev[c.id] === false ? true : false }))}
                headerRight={<WorkspaceDirtyBadge dirty={dirty} />}
                as="form"
                onSubmit={(e) => { e.preventDefault(); handleSave(c.id); }}
                footer={
                  <>
                    {canDelete && (
                      <button type="button" className="btn btn--sm btn--danger" onClick={() => setArchiveTarget(c)}>Archive</button>
                    )}
                    {dirty && (
                      <button type="button" className="btn btn--sm" onClick={() => handleReset(c.id)}>Reset</button>
                    )}
                    {canWrite && (
                      <button type="submit" className="btn btn--primary ws-save-btn" disabled={!dirty || isSaving}>
                        {isSaving ? 'Saving…' : 'Save Changes'}
                      </button>
                    )}
                  </>
                }
              >
                <div className="ws-row">
                  <FormField label="Name" required>
                    <input type="text" value={form.name} onChange={setField(c.id, 'name')} disabled={!canWrite} required placeholder="e.g. Candles" />
                  </FormField>
                  <FormField label="Parent Category">
                    <select value={form.parentId} onChange={setField(c.id, 'parentId')} disabled={!canWrite}>
                      <option value="">None — top level</option>
                      {availableParents(c.id).filter(p => !p.parentId || p.parentId !== c.id).map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </FormField>
                </div>
                <FormField label="Description">
                  <textarea rows={2} value={form.description} onChange={setField(c.id, 'description')} disabled={!canWrite} />
                </FormField>
                <div className="ws-row">
                  <FormField label="Display Order">
                    <input type="number" value={form.displayOrder} onChange={setField(c.id, 'displayOrder')} disabled={!canWrite} />
                  </FormField>
                  <FormField label="Status">
                    <input type="text" value={c.isActive ? 'Active' : 'Archived'} disabled className="form-input" />
                  </FormField>
                </div>

                {/* Banner Image */}
                <div className="cat-banner-section">
                  <div className="cat-banner-section__head">
                    <span className="cat-banner-section__title">Banner Image</span>
                    <span className="cat-banner-section__hint">Shown behind the title on this category's shop page</span>
                  </div>
                  <ImageSlot
                    label={`${c.name} banner`}
                    imageUrl={c.image ? `/images/categories/${c.image}` : null}
                    onUpload={canWrite ? (file) => handleImageUpload(c.id, file) : undefined}
                    onRemove={canWrite ? () => handleImageRemove(c.id) : undefined}
                    uploading={uploadingId === c.id}
                    aspectRatio="16 / 5"
                    maxWidth="400px"
                    disabled={!canWrite}
                    accept="image/jpeg,image/png,image/webp"
                  />
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      <ConfirmDelete
        isOpen={!!archiveTarget}
        title={archiveTarget ? `Archive "${archiveTarget.name}"?` : 'Archive category?'}
        body={<p>It will be hidden from the storefront. Categories with products or subcategories cannot be archived.</p>}
        confirmLabel="Archive"
        destructive={false}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={confirmArchive}
        busy={archiving}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .ws-list-actions {
          display: flex;
          justify-content: stretch;
          margin-bottom: var(--sp-2, 8px);
        }
        .ws-list-actions > * { flex: 1; justify-content: center; }

        .cat-banner-section {
          margin-top: var(--sp-4, 16px);
          padding-top: var(--sp-4, 16px);
          border-top: 1px dashed var(--border-default, rgba(253,248,241,.15));
        }
        .cat-banner-section__head {
          display: flex;
          flex-direction: column;
          gap: 2px;
          margin-bottom: var(--sp-3, 12px);
        }
        .cat-banner-section__title {
          font-size: 0.82rem;
          font-weight: 600;
          color: var(--text-primary);
        }
        .cat-banner-section__hint {
          font-size: 0.72rem;
          color: var(--text-muted);
        }

        @media (min-width: 640px) {
          .ws-list-actions { justify-content: flex-end; }
          .ws-list-actions > * { flex: 0 0 auto; }
        }
      `}} />
    </div>
  );
}
