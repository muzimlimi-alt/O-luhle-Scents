import { useState, useEffect, useCallback } from 'react';
import { adminOpsApi } from '../services/api';
import { Drawer } from '../components/Drawer';
import { PageHeader } from '../components/PageHeader';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
import { DataTable } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { useMessaging } from '../context/MessagingContext';
import { Percent, Plus, Trash2, Pencil } from 'lucide-react';

const EMPTY_FORM = { name: '', rate: '', region: '', isDefault: false };

export function TaxRates() {
  const { showMessage } = useMessaging();
  const [rates, setRates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);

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
  }, []);

  useEffect(() => { fetchRates(); }, [fetchRates]);

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowModal(true);
  };

  const openEdit = (rate) => {
    setEditingId(rate.id);
    setForm({ name: rate.name, rate: (Number(rate.rate) * 100).toString(), region: rate.region || '', isDefault: rate.isDefault });
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        name: form.name,
        rate: parseFloat(form.rate) / 100,
        region: form.region || null,
        isDefault: form.isDefault,
      };
      if (editingId) {
        await adminOpsApi.taxRates.update(editingId, payload);
        showMessage('success', 'Tax Rate Updated', `${form.name} has been saved.`);
      } else {
        await adminOpsApi.taxRates.create(payload);
        showMessage('success', 'Tax Rate Added', `${form.name} is now active.`);
      }
      setShowModal(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
      fetchRates();
    } catch (err) {
      showMessage('error', editingId ? 'Update Failed' : 'Create Failed', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (rate) => {
    try {
      await adminOpsApi.taxRates.update(rate.id, { active: !rate.active });
      showMessage('success', rate.active ? 'Tax Rate Disabled' : 'Tax Rate Enabled', `${rate.name} is now ${rate.active ? 'disabled' : 'active'}.`);
      fetchRates();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    }
  };

  const handleDelete = async (rate) => {
    if (!window.confirm(`Delete "${rate.name}"? This cannot be undone.`)) return;
    try {
      await adminOpsApi.taxRates.delete(rate.id);
      showMessage('success', 'Tax Rate Deleted', `${rate.name} has been removed.`);
      fetchRates();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    }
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
                <button className="icon-btn danger" title="Disable" onClick={() => handleDelete(r)}><Trash2 size={14} /></button>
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

      <Drawer isOpen={showModal} onClose={() => { setShowModal(false); setEditingId(null); }} title={editingId ? 'Edit Tax Rate' : 'Add Tax Rate'} width={440}>
        <form onSubmit={handleSubmit} className="admin-form">
          <FormField label="Name" required>
            <input type="text" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} required placeholder="e.g. VAT" />
          </FormField>
          <FormField label="Rate (%)" required>
            <input type="number" step="0.01" min="0" max="100" value={form.rate} onChange={e => setForm(f => ({ ...f, rate: e.target.value }))} required placeholder="15" />
          </FormField>
          <FormField label="Region (optional)" hint="Leave blank to apply everywhere, or set as the default below.">
            <input type="text" value={form.region} onChange={e => setForm(f => ({ ...f, region: e.target.value }))} placeholder="Western Cape" />
          </FormField>
          <label className="tax-default-check">
            <input type="checkbox" checked={form.isDefault} onChange={e => setForm(f => ({ ...f, isDefault: e.target.checked }))} />
            Use as the default rate when no region matches
          </label>
          <div className="attr-actions">
            <button type="button" className="btn" onClick={() => { setShowModal(false); setEditingId(null); }}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting ? 'Saving...' : editingId ? 'Save Changes' : 'Add Tax Rate'}
            </button>
          </div>
        </form>
      </Drawer>

      <style dangerouslySetInnerHTML={{ __html: `
        .attr-actions { display: flex; justify-content: flex-end; gap: var(--sp-3); margin-top: var(--sp-2); }
        .icon-btn.danger { color: var(--error); }
        .tax-default-check { display: flex; align-items: center; gap: var(--sp-2); font-size: 0.82rem; color: var(--text-muted); margin-bottom: var(--sp-5); }

        @media (max-width: 480px) {
          .attr-actions { flex-wrap: wrap; }
          .attr-actions button { flex: 1; }
        }
      `}} />
    </div>
  );
}

export default TaxRates;
