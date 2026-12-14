import { useState, useEffect, useCallback } from 'react';
import { adminOpsApi } from '../services/api';
import { Drawer } from '../components/Drawer';
import { PageHeader } from '../components/PageHeader';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
import { DataTable } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useRowCrud } from '../hooks/useRowCrud';
import { useMessaging } from '../context/MessagingContext';
import { Truck, Plus, Trash2, Pencil, Loader2 } from 'lucide-react';

const EMPTY_FORM = { key: '', name: '', trackingUrlTemplate: '', estimatedDays: '' };

const slugifyKey = (s) =>
  (s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');

const toFormFromRow = (row) => ({
  key: row.key,
  name: row.name,
  trackingUrlTemplate: row.trackingUrlTemplate || '',
  estimatedDays: row.estimatedDays?.toString() || '',
});

// Edit mode omits `key` — it's immutable after creation; create mode
// sends everything. The hook passes a `mode` argument so this is cheap
// to split.
const toPayloadFromForm = (form, mode) => {
  const base = {
    name: form.name,
    trackingUrlTemplate: form.trackingUrlTemplate || undefined,
    estimatedDays: form.estimatedDays || undefined,
  };
  if (mode === 'create') return { key: form.key, ...base };
  return base;
};

export function ShippingMethods() {
  const { showMessage } = useMessaging();
  const [methods, setMethods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const fetchMethods = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminOpsApi.shippingMethods.list();
      setMethods(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to fetch shipping methods:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load shipping methods. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchMethods(); }, [fetchMethods]);

  const crud = useRowCrud({
    api: {
      create: (payload) => adminOpsApi.shippingMethods.create(payload),
      update: (id, payload) => adminOpsApi.shippingMethods.update(id, payload),
      delete: (id) => adminOpsApi.shippingMethods.delete(id),
    },
    emptyForm: EMPTY_FORM,
    toForm: toFormFromRow,
    toPayload: toPayloadFromForm,
    onAfterMutate: async (mode, row) => {
      if (mode === 'create') {
        showMessage('success', 'Courier Added', `${row?.name || ''} has been saved.`);
      } else if (mode === 'update') {
        showMessage('success', 'Courier Updated', `${row?.name || ''} has been saved.`);
      } else if (mode === 'delete') {
        showMessage('success', 'Courier Removed', `${row?.name || ''} has been deleted.`);
      }
      setIsDrawerOpen(false);
      crud.reset();
      fetchMethods();
    },
  });

  const openCreate = () => { crud.openCreate(); setIsDrawerOpen(true); };
  const openEdit = (row) => { crud.openEdit(row); setIsDrawerOpen(true); };

  const closeDrawer = () => {
    if (crud.submitting) return;
    setIsDrawerOpen(false);
    crud.reset();
  };

  const handleSubmit = async (e) => {
    try {
      await crud.handleSubmit(e);
    } catch (err) {
      showMessage('error', crud.editing ? 'Update Failed' : 'Create Failed', err.message);
    }
  };

  const confirmDeleteRow = async () => {
    try {
      await crud.confirmDelete();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    }
  };

  const handleToggleActive = async (method) => {
    try {
      await adminOpsApi.shippingMethods.update(method.id, { active: !method.active });
      showMessage(
        'success',
        method.active ? 'Courier Disabled' : 'Courier Enabled',
        `${method.name} is now ${method.active ? 'hidden from' : 'available for'} future dispatches.`,
      );
      fetchMethods();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    }
  };

  // Auto-derive `key` from `name` on create only. Edit mode keeps the
  // key readonly (it's immutable on the server).
  const handleNameChange = (e) => {
    const name = e.target.value;
    crud.setForm((f) => ({
      ...f,
      name,
      key: crud.editing ? f.key : (f.key || slugifyKey(name)),
    }));
  };

  const setField = (key) => (e) => {
    crud.setForm((f) => ({ ...f, [key]: e.target.value }));
  };

  const columns = [
    { key: 'name', label: 'Courier', render: (val, row) => (
      <div>
        <p style={{ margin: 0, fontWeight: 600 }}>{val}</p>
        <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-text-muted)', fontFamily: 'monospace' }}>{row.key}</p>
      </div>
    )},
    { key: 'estimatedDays', label: 'Est. Days', render: (val) => val ? `${val} days` : '—' },
    { key: 'active', label: 'Status', render: (val) => (
      <StatusBadge tone={val ? 'success' : 'neutral'} label={val ? 'Active' : 'Disabled'} />
    )},
  ];

  return (
    <div className="shipping-methods-page">
      <PageHeader
        icon={<Truck size={22} />}
        title="Shipping Methods"
        subtitle="Couriers available for order dispatch and fulfillment tracking."
        actions={(
          <button className="btn btn--primary" onClick={openCreate}>
            <Plus size={16} /> Add Courier
          </button>
        )}
      />

      {loading ? (
        <LoadingState label="Loading shipping methods..." />
      ) : (
        <div className="card">
          <DataTable
            columns={columns}
            data={methods}
            emptyState={<EmptyState icon={<Truck size={40} />} title="No shipping methods configured" description="Add a courier to enable order dispatch." />}
            actions={(m) => (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="icon-btn" title="Edit" onClick={() => openEdit(m)}><Pencil size={14} /></button>
                <button className="btn btn--outline btn--sm" onClick={() => handleToggleActive(m)}>
                  {m.active ? 'Disable' : 'Enable'}
                </button>
                <button className="icon-btn danger" title="Delete" onClick={() => crud.askDelete(m)}><Trash2 size={14} /></button>
              </div>
            )}
            mobileCardRenderer={(m, _cols, actions) => (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--sp-2)' }}>
                  <span style={{ fontWeight: 600 }}>{m.name}</span>
                  <StatusBadge tone={m.active ? 'success' : 'neutral'} label={m.active ? 'Active' : 'Disabled'} />
                </div>
                <div style={{ fontSize: '.8rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 'var(--sp-1)', marginBottom: 'var(--sp-2)' }}>
                  <code style={{ fontSize: '.72rem' }}>{m.key}</code>
                  {m.estimatedDays && <span>Est. {m.estimatedDays} days</span>}
                </div>
                {actions && <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>{actions(m)}</div>}
              </div>
            )}
          />
        </div>
      )}

      <Drawer isOpen={isDrawerOpen} onClose={closeDrawer} title={crud.editing ? 'Edit Shipping Method' : 'Add Shipping Method'} width={440}>
        <form onSubmit={handleSubmit} className="shipping-form">
          <FormField label="Courier Name" required>
            <input type="text" value={crud.form.name} onChange={handleNameChange} required placeholder="e.g. The Courier Guy" />
          </FormField>
          <FormField label="Key (used internally)" required hint={crud.editing ? 'Key cannot be changed after creation.' : undefined}>
            <input type="text" value={crud.form.key} onChange={setField('key')} required placeholder="THE_COURIER_GUY" disabled={!!crud.editing} />
          </FormField>
          <FormField label="Tracking URL Template (optional)" hint="Use {trackingNumber} as a placeholder.">
            <input type="text" value={crud.form.trackingUrlTemplate} onChange={setField('trackingUrlTemplate')} placeholder="https://example.com/track/{trackingNumber}" />
          </FormField>
          <FormField label="Estimated Delivery Days (optional)">
            <input type="number" min="1" value={crud.form.estimatedDays} onChange={setField('estimatedDays')} placeholder="3" />
          </FormField>
          <div className="shipping-form__actions">
            <button type="button" className="btn" onClick={closeDrawer} disabled={crud.submitting}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={crud.submitting}>
              {crud.submitting ? <Loader2 size={14} className="spin" /> : null}
              <span>{crud.submitting ? 'Saving…' : crud.editing ? 'Save Changes' : 'Add Courier'}</span>
            </button>
          </div>
        </form>
      </Drawer>

      <ConfirmDelete
        isOpen={!!crud.deleteTarget}
        title={crud.deleteTarget ? `Delete "${crud.deleteTarget.name}"?` : 'Delete courier?'}
        body={<p>Historical orders keep their courier name; this only removes it from future dispatches.</p>}
        onCancel={crud.cancelDelete}
        onConfirm={confirmDeleteRow}
        busy={crud.deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .shipping-form { display: flex; flex-direction: column; }
        .shipping-form__actions {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          margin-top: var(--sp-3, 12px);
        }
        .shipping-form__actions .btn { width: 100%; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
        .icon-btn.danger { color: var(--error); }
        @media (min-width: 640px) {
          .shipping-form__actions { flex-direction: row; justify-content: flex-end; }
          .shipping-form__actions .btn { width: auto; min-height: 40px; }
        }
      `}} />
    </div>
  );
}

export default ShippingMethods;
