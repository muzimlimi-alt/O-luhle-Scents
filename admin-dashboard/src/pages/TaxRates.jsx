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
import { Percent, Plus, Trash2, Pencil, Loader2 } from 'lucide-react';

const EMPTY_FORM = { name: '', rate: '', region: '', isDefault: false };

// Rate is stored as a decimal (0.15) on the server but shown as % to admins.
const toFormFromRow = (row) => ({
  name: row.name,
  rate: (Number(row.rate) * 100).toString(),
  region: row.region || '',
  isDefault: !!row.isDefault,
});

const toPayloadFromForm = (form) => ({
  name: form.name,
  rate: parseFloat(form.rate) / 100,
  region: form.region || null,
  isDefault: form.isDefault,
});

export function TaxRates() {
  const { showMessage } = useMessaging();
  const [rates, setRates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const fetchRates = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminOpsApi.taxRates.list();
      setRates(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to fetch tax rates:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load tax rates. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchRates(); }, [fetchRates]);

  const crud = useRowCrud({
    api: {
      create: (payload) => adminOpsApi.taxRates.create(payload),
      update: (id, payload) => adminOpsApi.taxRates.update(id, payload),
      delete: (id) => adminOpsApi.taxRates.delete(id),
    },
    emptyForm: EMPTY_FORM,
    toForm: toFormFromRow,
    toPayload: toPayloadFromForm,
    onAfterMutate: async (mode, row) => {
      if (mode === 'create') {
        showMessage('success', 'Tax Rate Added', `${row?.name || ''} is now active.`);
      } else if (mode === 'update') {
        showMessage('success', 'Tax Rate Updated', `${row?.name || ''} has been saved.`);
      } else if (mode === 'delete') {
        showMessage('success', 'Tax Rate Deleted', `${row?.name || ''} has been removed.`);
      }
      setIsDrawerOpen(false);
      crud.reset();
      fetchRates();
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

  const handleToggleActive = async (rate) => {
    try {
      await adminOpsApi.taxRates.update(rate.id, { active: !rate.active });
      showMessage(
        'success',
        rate.active ? 'Tax Rate Disabled' : 'Tax Rate Enabled',
        `${rate.name} is now ${rate.active ? 'disabled' : 'active'}.`,
      );
      fetchRates();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    }
  };

  const setField = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    crud.setForm((f) => ({ ...f, [key]: value }));
  };

  const columns = [
    { key: 'name', label: 'Tax Rate', render: (val, row) => (
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
        <Percent size={14} color="var(--color-primary)" /> {val}
        {row.isDefault && <StatusBadge tone="info" label="Default" />}
      </div>
    )},
    { key: 'rate', label: 'Rate', render: (val) => `${(Number(val) * 100).toFixed(2)}%` },
    { key: 'region', label: 'Region', render: (val) => val || 'All regions' },
    { key: 'active', label: 'Status', render: (val) => (
      <StatusBadge tone={val ? 'success' : 'neutral'} label={val ? 'Active' : 'Disabled'} />
    )},
  ];

  return (
    <div className="tax-rates-page">
      <PageHeader
        icon={<Percent size={22} />}
        title="Tax Rates"
        subtitle="Applied automatically to checkout and admin-created orders based on region, or the default rate if none matches."
        actions={(
          <button className="btn btn--primary" onClick={openCreate}>
            <Plus size={16} /> Add Tax Rate
          </button>
        )}
      />

      {loading ? (
        <LoadingState label="Loading tax rates..." />
      ) : (
        <div className="card">
          <DataTable
            columns={columns}
            data={rates}
            emptyState={<EmptyState icon={<Percent size={40} />} title="No tax rates configured" description="Orders will be created with no tax applied until a rate is added." />}
            actions={(r) => (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button className="icon-btn" title="Edit" onClick={() => openEdit(r)}><Pencil size={14} /></button>
                <button className="btn btn--outline btn--sm" onClick={() => handleToggleActive(r)}>
                  {r.active ? 'Disable' : 'Enable'}
                </button>
                <button className="icon-btn danger" title="Delete" onClick={() => crud.askDelete(r)}><Trash2 size={14} /></button>
              </div>
            )}
            mobileCardRenderer={(r, _cols, actions) => (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--sp-2)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontWeight: 600 }}>{r.name}</span>
                    {r.isDefault && <StatusBadge tone="info" label="Default" />}
                  </div>
                  <StatusBadge tone={r.active ? 'success' : 'neutral'} label={r.active ? 'Active' : 'Disabled'} />
                </div>
                <div style={{ fontSize: '.8rem', color: 'var(--text-secondary)', display: 'flex', gap: 'var(--sp-4)', marginBottom: 'var(--sp-2)' }}>
                  <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{(Number(r.rate) * 100).toFixed(2)}%</span>
                  <span>{r.region || 'All regions'}</span>
                </div>
                {actions && <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>{actions(r)}</div>}
              </div>
            )}
          />
        </div>
      )}

      <Drawer isOpen={isDrawerOpen} onClose={closeDrawer} title={crud.editing ? 'Edit Tax Rate' : 'Add Tax Rate'} width={440}>
        <form onSubmit={handleSubmit} className="tax-rates-form">
          <FormField label="Name" required>
            <input type="text" value={crud.form.name} onChange={setField('name')} required placeholder="e.g. VAT" />
          </FormField>
          <FormField label="Rate (%)" required>
            <input type="number" step="0.01" min="0" max="100" value={crud.form.rate} onChange={setField('rate')} required placeholder="15" />
          </FormField>
          <FormField label="Region (optional)" hint="Leave blank to apply everywhere, or set as the default below.">
            <input type="text" value={crud.form.region} onChange={setField('region')} placeholder="Western Cape" />
          </FormField>
          <label className="tax-default-check">
            <input type="checkbox" checked={crud.form.isDefault} onChange={setField('isDefault')} />
            Use as the default rate when no region matches
          </label>
          <div className="tax-rates-form__actions">
            <button type="button" className="btn" onClick={closeDrawer} disabled={crud.submitting}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={crud.submitting}>
              {crud.submitting ? <Loader2 size={14} className="spin" /> : null}
              <span>{crud.submitting ? 'Saving…' : crud.editing ? 'Save Changes' : 'Add Tax Rate'}</span>
            </button>
          </div>
        </form>
      </Drawer>

      <ConfirmDelete
        isOpen={!!crud.deleteTarget}
        title={crud.deleteTarget ? `Delete "${crud.deleteTarget.name}"?` : 'Delete tax rate?'}
        body={<p>This cannot be undone. Existing orders keep their already-applied rate.</p>}
        onCancel={crud.cancelDelete}
        onConfirm={confirmDeleteRow}
        busy={crud.deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .tax-rates-form { display: flex; flex-direction: column; }
        .tax-rates-form__actions {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          margin-top: var(--sp-3, 12px);
        }
        .tax-rates-form__actions .btn { width: 100%; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
        .icon-btn.danger { color: var(--error); }
        .tax-default-check {
          display: flex;
          align-items: center;
          gap: var(--sp-2, 8px);
          font-size: 0.85rem;
          color: var(--text-muted);
          margin-bottom: var(--sp-5, 20px);
          min-height: 44px;
        }
        .tax-default-check input[type="checkbox"] { width: 20px; height: 20px; accent-color: var(--y-base); }
        @media (min-width: 640px) {
          .tax-rates-form__actions { flex-direction: row; justify-content: flex-end; }
          .tax-rates-form__actions .btn { width: auto; min-height: 40px; }
          .tax-default-check { min-height: 0; }
          .tax-default-check input[type="checkbox"] { width: 16px; height: 16px; }
        }
      `}} />
    </div>
  );
}

export default TaxRates;
