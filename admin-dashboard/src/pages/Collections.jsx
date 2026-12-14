import { useState, useEffect, useCallback } from 'react';
import { collectionsApi } from '../services/api';
import { DataTable } from '../components/DataTable';
import { Drawer } from '../components/Drawer';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge } from '../components/StatusBadge';
import { FormField } from '../components/FormField';
import { ImageSlot } from '../components/ImageSlot';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useRowCrud } from '../hooks/useRowCrud';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import { Layers, Plus, Edit2, Archive, Loader2 } from 'lucide-react';

// Collections are the merchandising groupings (Premium, Signature, Flame &
// Bloom, Gourmet Petite…) that cut across — or sit inside — a Category.
// Permission gates: canWrite controls New/Edit/image upload; canDelete
// controls Archive.

const EMPTY_FORM = { name: '', description: '', displayOrder: '0', isActive: true };

const toFormFromRow = (row) => ({
  name: row.name,
  description: row.description || '',
  displayOrder: String(row.displayOrder ?? 0),
  isActive: row.isActive ?? true,
});

const toPayloadFromForm = (form) => ({
  name: form.name,
  description: form.description,
  displayOrder: parseInt(form.displayOrder, 10) || 0,
  isActive: form.isActive,
});

export function Collections() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('collections', 'write');
  const canDelete = hasPermission('collections', 'delete');

  const [collections, setCollections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const fetchCollections = useCallback(async () => {
    setLoading(true);
    try {
      const data = await collectionsApi.list();
      setCollections(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to fetch collections:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load collections. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchCollections(); }, [fetchCollections]);

  const crud = useRowCrud({
    api: {
      create: (payload) => collectionsApi.create(payload),
      update: (id, payload) => collectionsApi.update(id, payload),
      delete: (id) => collectionsApi.delete(id),
    },
    emptyForm: EMPTY_FORM,
    toForm: toFormFromRow,
    toPayload: toPayloadFromForm,
    onAfterMutate: async (mode, row) => {
      if (mode === 'create') {
        showMessage('success', 'Collection Created', `${row?.name || ''} is now available.`);
        setIsDrawerOpen(false);
        crud.reset();
      } else if (mode === 'update') {
        showMessage('success', 'Collection Updated', `${row?.name || ''} has been saved.`);
        setIsDrawerOpen(false);
        crud.reset();
      } else if (mode === 'delete') {
        showMessage('success', 'Collection Archived', `"${row?.name || ''}" is now hidden from the storefront.`);
      }
      fetchCollections();
    },
  });

  const openCreate = () => { crud.openCreate(); setIsDrawerOpen(true); };
  const openEdit = (row) => { crud.openEdit(row); setIsDrawerOpen(true); };

  const closeDrawer = () => {
    if (crud.submitting || uploadingImage) return;
    setIsDrawerOpen(false);
    crud.reset();
  };

  const handleSubmit = async (e) => {
    try {
      await crud.handleSubmit(e);
    } catch (err) {
      showMessage('error', 'Save Failed', err.message);
    }
  };

  const confirmArchive = async () => {
    try {
      await crud.confirmDelete();
    } catch (err) {
      showMessage('error', 'Archive Failed', err.message);
    }
  };

  const handleImageUpload = async (file) => {
    if (!crud.editing) return;
    setUploadingImage(true);
    try {
      const updated = await collectionsApi.uploadImage(crud.editing.id, file);
      // Patch the local editing row so the preview updates without a
      // Drawer close/reopen.
      crud.openEdit(updated);
      showMessage('success', 'Image Uploaded', 'Collection image has been updated.');
      fetchCollections();
    } catch (err) {
      showMessage('error', 'Image Upload Failed', err.message);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleImageRemove = async () => {
    if (!crud.editing) return;
    try {
      const updated = await collectionsApi.removeImage(crud.editing.id);
      crud.openEdit(updated);
      showMessage('success', 'Image Removed', 'Collection image has been cleared.');
      fetchCollections();
    } catch (err) {
      showMessage('error', 'Image Remove Failed', err.message);
    }
  };

  const setField = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    crud.setForm((f) => ({ ...f, [key]: value }));
  };

  const columns = [
    { key: 'name', label: 'Collection', render: (val) => <span style={{ fontWeight: 600 }}>{val}</span> },
    { key: 'slug', label: 'Slug', render: (val) => <code style={{ fontSize: '0.75rem' }}>{val}</code> },
    { key: '_count', label: 'Products', render: (val) => val?.products ?? 0 },
    { key: 'displayOrder', label: 'Order' },
    { key: 'isActive', label: 'Status', render: (val) => (
      <StatusBadge tone={val ? 'success' : 'neutral'} label={val ? 'Active' : 'Archived'} />
    )},
  ];

  const heroImageUrl = crud.editing?.image ? `/images/collections/${crud.editing.image}` : '';

  return (
    <div className="collections-page">
      <PageHeader
        icon={<Layers size={22} />}
        title="Collections"
        subtitle="Merchandising groupings — Premium, Signature, Flame & Bloom. Sit alongside Categories; one product can belong to many."
        actions={canWrite ? (
          <button className="btn btn--primary" onClick={openCreate}>
            <Plus size={16} /> New Collection
          </button>
        ) : null}
      />

      <div className="card">
        <DataTable
          columns={columns}
          data={collections}
          loading={loading}
          actions={(row) => (
            <>
              {canWrite && <button className="icon-btn" title="Edit" onClick={() => openEdit(row)}><Edit2 size={16} /></button>}
              {canDelete && <button className="icon-btn" title="Archive" onClick={() => crud.askDelete(row)}><Archive size={16} /></button>}
            </>
          )}
          mobileCardRenderer={(row, _cols, actions) => (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--sp-2)' }}>
                <span style={{ fontWeight: 600 }}>{row.name}</span>
                <StatusBadge tone={row.isActive ? 'success' : 'neutral'} label={row.isActive ? 'Active' : 'Archived'} />
              </div>
              <div style={{ fontSize: '.78rem', color: 'var(--text-secondary)', display: 'flex', gap: 'var(--sp-4)', marginBottom: 'var(--sp-2)' }}>
                <code style={{ fontSize: '.72rem' }}>{row.slug}</code>
                <span>{row._count?.products ?? 0} products</span>
                {row.displayOrder != null && <span>#{row.displayOrder}</span>}
              </div>
              {actions && <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>{actions(row)}</div>}
            </div>
          )}
        />
      </div>

      <Drawer isOpen={isDrawerOpen} onClose={closeDrawer} title={crud.editing ? 'Edit Collection' : 'New Collection'} width={480}>
        <form onSubmit={handleSubmit} className="col-form">
          <FormField label="Name" required>
            <input
              type="text"
              value={crud.form.name}
              onChange={setField('name')}
              required
              placeholder="e.g. Flame & Bloom"
            />
          </FormField>
          <FormField label="Description">
            <textarea
              rows={3}
              value={crud.form.description}
              onChange={setField('description')}
              placeholder="A short editorial line shown on the storefront landing page."
            />
          </FormField>
          <FormField label="Display Order">
            <input
              type="number"
              value={crud.form.displayOrder}
              onChange={setField('displayOrder')}
            />
          </FormField>

          {/* Hero image slot — only shown once the collection has been
              created (we need its id to upload against). Permission-gated:
              a read-only admin sees the preview but no upload affordance. */}
          {crud.editing && (
            <FormField
              label="Hero image"
              hint={`Shown on /shop.html?collection=${crud.editing.slug}. Portrait storefront crop is 3:4 on mobile, 2:3 on desktop.`}
            >
              <ImageSlot
                label="Hero image"
                imageUrl={heroImageUrl}
                onUpload={canWrite ? handleImageUpload : undefined}
                onRemove={canWrite ? handleImageRemove : undefined}
                uploading={uploadingImage}
                aspectRatio="3 / 4"
                maxWidth="240px"
                disabled={!canWrite}
                accept="image/jpeg,image/png,image/webp"
              />
            </FormField>
          )}

          <FormField label="Active">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
              <input
                type="checkbox"
                checked={crud.form.isActive}
                onChange={setField('isActive')}
                style={{ width: 20, height: 20, accentColor: 'var(--y-base)' }}
              />
              <span>Visible on the storefront</span>
            </label>
          </FormField>

          <div className="col-actions">
            <button type="button" className="btn" onClick={closeDrawer} disabled={crud.submitting || uploadingImage}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={crud.submitting || uploadingImage || !canWrite}>
              {crud.submitting ? <Loader2 size={14} className="spin" /> : null}
              <span>{crud.submitting ? 'Saving…' : crud.editing ? 'Save Changes' : 'Create Collection'}</span>
            </button>
          </div>
        </form>
      </Drawer>

      <ConfirmDelete
        isOpen={!!crud.deleteTarget}
        title={crud.deleteTarget ? `Archive "${crud.deleteTarget.name}"?` : 'Archive collection?'}
        confirmLabel="Archive"
        destructive={false}
        body={
          <p>
            This only works if the collection has no linked products. It hides
            the collection from the storefront but keeps its data for reference.
          </p>
        }
        onCancel={crud.cancelDelete}
        onConfirm={confirmArchive}
        busy={crud.deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .col-form { display: flex; flex-direction: column; }
        .col-actions {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          margin-top: var(--sp-3, 12px);
        }
        .col-actions .btn { width: 100%; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
        @media (min-width: 640px) {
          .col-actions { flex-direction: row; justify-content: flex-end; }
          .col-actions .btn { width: auto; min-height: 40px; }
        }
      `}} />
    </div>
  );
}

export default Collections;
