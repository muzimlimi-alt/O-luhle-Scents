import { useState, useEffect, useCallback } from 'react';
import { campaignsApi } from '../services/api';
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
import { Megaphone, Plus, Edit2, Trash2, Eye, Loader2 } from 'lucide-react';

const EMPTY_FORM = {
  name: '', eyebrow: '', heading: '', subheading: '',
  ctaLabel: '', ctaHref: '', startsAt: '', endsAt: '',
  isActive: false, priority: '0',
};

const STATUS_MAP = {
  live: 'success',
  scheduled: 'info',
  draft: 'default',
  ended: 'warning',
};

function toLocalDatetime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const toFormFromRow = (row) => ({
  name: row.name || '',
  eyebrow: row.eyebrow || '',
  heading: row.heading || '',
  subheading: row.subheading || '',
  ctaLabel: row.ctaLabel || '',
  ctaHref: row.ctaHref || '',
  startsAt: toLocalDatetime(row.startsAt),
  endsAt: toLocalDatetime(row.endsAt),
  isActive: row.isActive ?? false,
  priority: String(row.priority ?? 0),
});

const toPayloadFromForm = (form) => ({
  name: form.name,
  eyebrow: form.eyebrow,
  heading: form.heading,
  subheading: form.subheading,
  ctaLabel: form.ctaLabel,
  ctaHref: form.ctaHref,
  startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : undefined,
  endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
  isActive: form.isActive,
  priority: parseInt(form.priority, 10) || 0,
});

export function Campaigns() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('campaigns', 'write');
  const canDelete = hasPermission('campaigns', 'delete');

  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState(null); // 'desktop' | 'mobile' | null

  const fetchCampaigns = useCallback(async () => {
    setLoading(true);
    try {
      const data = await campaignsApi.list();
      setCampaigns(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to fetch campaigns:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load campaigns. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchCampaigns(); }, [fetchCampaigns]);

  const crud = useRowCrud({
    api: {
      create: (payload) => campaignsApi.create(payload),
      update: (id, payload) => campaignsApi.update(id, payload),
      delete: (id) => campaignsApi.delete(id),
    },
    emptyForm: EMPTY_FORM,
    toForm: toFormFromRow,
    toPayload: toPayloadFromForm,
    onAfterMutate: async (mode, row) => {
      if (mode === 'create') {
        showMessage('success', 'Created', `Campaign "${row?.name || ''}" created.`);
        setIsDrawerOpen(false);
        crud.reset();
      } else if (mode === 'update') {
        showMessage('success', 'Updated', `Campaign "${row?.name || ''}" saved.`);
        setIsDrawerOpen(false);
        crud.reset();
      } else if (mode === 'delete') {
        showMessage('success', 'Deleted', `Campaign "${row?.name || ''}" removed.`);
      }
      fetchCampaigns();
    },
  });

  const openCreate = () => { crud.openCreate(); setIsDrawerOpen(true); };
  const openEdit = (row) => { crud.openEdit(row); setIsDrawerOpen(true); };

  const closeDrawer = () => {
    if (crud.submitting || uploadingSlot) return;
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

  const confirmDeleteRow = async () => {
    try {
      await crud.confirmDelete();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    }
  };

  const handleImageUpload = async (file, slot) => {
    if (!crud.editing) return;
    setUploadingSlot(slot);
    try {
      const updated = await campaignsApi.uploadImage(crud.editing.id, file, slot);
      crud.openEdit(updated);
      fetchCampaigns();
      showMessage('success', 'Uploaded', `${slot === 'mobile' ? 'Mobile' : 'Desktop'} image uploaded.`);
    } catch (err) {
      showMessage('error', 'Upload Failed', err.message);
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleImageRemove = async (slot) => {
    if (!crud.editing) return;
    try {
      const updated = await campaignsApi.removeImage(crud.editing.id, slot);
      showMessage('success', 'Image Removed', `${slot === 'mobile' ? 'Mobile' : 'Desktop'} image cleared.`);
      crud.openEdit(updated);
      fetchCampaigns();
    } catch (err) {
      showMessage('error', 'Remove Failed', err.message);
    }
  };

  const previewCampaign = (campaign) => {
    window.open(`/?campaignPreview=${campaign.id}`, '_blank');
  };

  const setField = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    crud.setForm((f) => ({ ...f, [key]: value }));
  };

  const columns = [
    { key: 'name', label: 'Campaign', render: (val) => <span style={{ fontWeight: 600 }}>{val}</span> },
    {
      key: 'status', label: 'Status',
      render: (val) => <StatusBadge status={val} variant={STATUS_MAP[val] || 'default'} />,
    },
    {
      key: 'startsAt', label: 'Starts',
      render: (val) => val ? new Date(val).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }) : '—',
    },
    {
      key: 'endsAt', label: 'Ends',
      render: (val) => val ? new Date(val).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }) : 'No end date',
    },
    { key: 'priority', label: 'Priority' },
    {
      key: 'actions', label: '',
      render: (_, row) => (
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button className="btn-icon" title="Preview on storefront" onClick={() => previewCampaign(row)}>
            <Eye size={15} />
          </button>
          {canWrite && (
            <button className="btn-icon" title="Edit" onClick={() => openEdit(row)}>
              <Edit2 size={15} />
            </button>
          )}
          {canDelete && (
            <button className="btn-icon btn-icon--danger" title="Delete" onClick={() => crud.askDelete(row)}>
              <Trash2 size={15} />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="campaigns-page">
      <PageHeader
        title="Campaigns"
        subtitle="Schedule hero banners for the homepage"
        icon={<Megaphone size={22} />}
        actions={canWrite ? (
          <button className="btn btn--primary" onClick={openCreate}>
            <Plus size={16} /> New Campaign
          </button>
        ) : null}
      />

      <DataTable
        columns={columns}
        data={campaigns}
        loading={loading}
        emptyMessage="No campaigns yet"
        mobileCardRenderer={(row) => (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--sp-2)' }}>
              <span style={{ fontWeight: 600 }}>{row.name}</span>
              <StatusBadge status={row.status} variant={STATUS_MAP[row.status] || 'default'} />
            </div>
            {row.heading && <div style={{ fontSize: '.82rem', color: 'var(--text-secondary)', marginBottom: 'var(--sp-1)' }}>{row.heading}</div>}
            <div style={{ fontSize: '.78rem', color: 'var(--text-muted)' }}>Priority {row.priority}</div>
          </div>
        )}
      />

      <Drawer isOpen={isDrawerOpen} onClose={closeDrawer} title={crud.editing ? 'Edit Campaign' : 'New Campaign'}>
        <form onSubmit={handleSubmit} className="campaigns-form">
          <FormField label="Campaign Name" required>
            <input
              className="input" value={crud.form.name}
              onChange={setField('name')}
              placeholder="e.g. Summer Sale 2027"
              required
            />
          </FormField>

          <FormField label="Eyebrow Text" hint="Small text above the heading">
            <input
              className="input" value={crud.form.eyebrow}
              onChange={setField('eyebrow')}
              placeholder="e.g. Limited Time"
            />
          </FormField>

          <FormField label="Heading" required>
            <input
              className="input" value={crud.form.heading}
              onChange={setField('heading')}
              placeholder="e.g. The Summer Collection"
              required
            />
          </FormField>

          <FormField label="Subheading">
            <textarea
              className="input" rows={2} value={crud.form.subheading}
              onChange={setField('subheading')}
              placeholder="e.g. Discover fragrances inspired by warm summer evenings"
            />
          </FormField>

          <div className="campaigns-form__grid">
            <FormField label="CTA Label">
              <input
                className="input" value={crud.form.ctaLabel}
                onChange={setField('ctaLabel')}
                placeholder="e.g. Shop Now"
              />
            </FormField>
            <FormField label="CTA Link">
              <input
                className="input" value={crud.form.ctaHref}
                onChange={setField('ctaHref')}
                placeholder="e.g. shop.html?collection=summer"
              />
            </FormField>
          </div>

          <div className="campaigns-form__grid">
            <FormField label="Starts At" required>
              <input
                className="input" type="datetime-local" value={crud.form.startsAt}
                onChange={setField('startsAt')}
                required
              />
            </FormField>
            <FormField label="Ends At" hint="Leave empty for no end date">
              <input
                className="input" type="datetime-local" value={crud.form.endsAt}
                onChange={setField('endsAt')}
              />
            </FormField>
          </div>

          <div className="campaigns-form__grid">
            <FormField label="Priority" hint="Higher = shown first">
              <input
                className="input" type="number" value={crud.form.priority}
                onChange={setField('priority')}
              />
            </FormField>
            <FormField label="Published">
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minHeight: 44 }}>
                <input
                  type="checkbox" checked={crud.form.isActive}
                  onChange={setField('isActive')}
                  style={{ width: 20, height: 20, accentColor: 'var(--y-base)' }}
                />
                Active (visible when within date range)
              </label>
            </FormField>
          </div>

          {/* Image slots are only meaningful once the campaign has an id
              to upload against. Permission-gated: read-only admins see a
              disabled slot without upload affordance. */}
          {crud.editing && (
            <div className="campaigns-form__images">
              <h4>Hero Images</h4>
              <div className="campaigns-form__image-grid">
                <FormField label="Desktop Image" hint="16:9 landscape; shown ≥768 px.">
                  <ImageSlot
                    label="Desktop image"
                    imageUrl={crud.editing.desktopImage}
                    onUpload={canWrite ? (file) => handleImageUpload(file, 'desktop') : undefined}
                    onRemove={canWrite ? () => handleImageRemove('desktop') : undefined}
                    uploading={uploadingSlot === 'desktop'}
                    aspectRatio="16 / 9"
                    maxWidth="320px"
                    disabled={!canWrite}
                    accept="image/*"
                  />
                </FormField>
                <FormField label="Mobile Image" hint="4:5 portrait; shown <768 px.">
                  <ImageSlot
                    label="Mobile image"
                    imageUrl={crud.editing.mobileImage}
                    onUpload={canWrite ? (file) => handleImageUpload(file, 'mobile') : undefined}
                    onRemove={canWrite ? () => handleImageRemove('mobile') : undefined}
                    uploading={uploadingSlot === 'mobile'}
                    aspectRatio="4 / 5"
                    maxWidth="240px"
                    disabled={!canWrite}
                    accept="image/*"
                  />
                </FormField>
              </div>
            </div>
          )}

          <div className="campaigns-form__actions">
            <button type="button" className="btn btn--ghost" onClick={closeDrawer} disabled={crud.submitting || uploadingSlot}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={crud.submitting || uploadingSlot || !canWrite}>
              {crud.submitting ? <Loader2 size={14} className="spin" /> : null}
              <span>{crud.submitting ? 'Saving…' : crud.editing ? 'Save Changes' : 'Create Campaign'}</span>
            </button>
          </div>
        </form>
      </Drawer>

      <ConfirmDelete
        isOpen={!!crud.deleteTarget}
        title={crud.deleteTarget ? `Delete campaign "${crud.deleteTarget.name}"?` : 'Delete campaign?'}
        body={<p>This cannot be undone. The campaign is removed from the homepage immediately.</p>}
        onCancel={crud.cancelDelete}
        onConfirm={confirmDeleteRow}
        busy={crud.deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .campaigns-page { max-width: 1400px; margin: 0 auto; }
        .campaigns-form { display: flex; flex-direction: column; }
        .campaigns-form__grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
        }
        .campaigns-form__images {
          margin-top: var(--sp-4, 16px);
          border-top: 1px solid var(--border-default);
          padding-top: var(--sp-4, 16px);
        }
        .campaigns-form__images h4 {
          margin: 0 0 var(--sp-3, 12px) 0;
          font-size: 0.9rem;
          font-weight: 600;
        }
        .campaigns-form__image-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
        }
        .campaigns-form__actions {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          margin-top: var(--sp-5, 20px);
        }
        .campaigns-form__actions .btn { width: 100%; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
        @media (min-width: 640px) {
          .campaigns-form__grid { grid-template-columns: 1fr 1fr; }
          .campaigns-form__image-grid { grid-template-columns: 1fr 1fr; align-items: start; }
          .campaigns-form__actions { flex-direction: row; justify-content: flex-end; }
          .campaigns-form__actions .btn { width: auto; min-height: 40px; }
        }
      `}} />
    </div>
  );
}

export default Campaigns;
