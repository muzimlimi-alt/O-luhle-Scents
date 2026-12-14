import { useEffect, useState } from 'react';
import { adminOpsApi } from '../services/api';
import { Drawer } from '../components/Drawer';
import { DataTable } from '../components/DataTable';
import { PageHeader } from '../components/PageHeader';
import { FormField } from '../components/FormField';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { FilterBar } from '../components/FilterBar';
import { useRowCrud } from '../hooks/useRowCrud';
import { useMessaging } from '../context/MessagingContext';
import { Truck, Plus, Mail, Phone, Loader2 } from 'lucide-react';

const EMPTY_FORM = { name: '', contactEmail: '', phone: '' };

export function Suppliers() {
  const { showMessage } = useMessaging();
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => { fetchSuppliers(); }, []);

  async function fetchSuppliers() {
    try {
      const data = await adminOpsApi.suppliers.list();
      setSuppliers(data);
    } catch (err) {
      console.error('Failed to fetch suppliers:', err);
      showMessage('error', 'Load Failed', 'Failed to load suppliers. Please refresh.');
    } finally {
      setLoading(false);
    }
  }

  const crud = useRowCrud({
    api: {
      create: (payload) => adminOpsApi.suppliers.create(payload),
    },
    emptyForm: EMPTY_FORM,
    onAfterMutate: async (mode, row) => {
      if (mode === 'create') {
        showMessage(
          'success',
          'Partner Registered',
          `${row?.name || 'Supplier'} has been added as a supplier.`,
        );
        setIsDrawerOpen(false);
        crud.reset();
        fetchSuppliers();
      }
    },
  });

  const openCreate = () => {
    crud.openCreate();
    setIsDrawerOpen(true);
  };

  const closeDrawer = () => {
    if (crud.submitting) return;
    setIsDrawerOpen(false);
    crud.reset();
  };

  const handleSubmit = async (e) => {
    try {
      await crud.handleSubmit(e);
    } catch (err) {
      showMessage('error', 'Registration Failed', err.message);
    }
  };

  const setField = (key) => (e) => crud.setForm((f) => ({ ...f, [key]: e.target.value }));

  const filteredSuppliers = suppliers.filter((s) =>
    s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    s.contactEmail.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  const columns = [
    { key: 'name', label: 'Supplier', render: (val) => (
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 600 }}>
        <Truck size={16} color="var(--color-primary)" /> {val}
      </div>
    )},
    { key: 'contactEmail', label: 'Email', render: (val) => (
      <a href={`mailto:${val}`} style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--color-text)' }}>
        <Mail size={13} color="var(--color-text-muted)" /> {val}
      </a>
    )},
    { key: 'phone', label: 'Phone', render: (val) => (
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        <Phone size={13} color="var(--color-text-muted)" /> {val || '—'}
      </div>
    )},
    { key: 'createdAt', label: 'Partner Since', render: (val) => new Date(val).toLocaleDateString() },
  ];

  return (
    <div className="suppliers-page animate-fade-in">
      <PageHeader
        icon={<Truck size={22} />}
        title="Suppliers"
        subtitle="Distribution and raw material fulfillment partners."
        actions={(
          <button className="btn btn--primary" onClick={openCreate}>
            <Plus size={18} /> Register Partner
          </button>
        )}
      />

      <FilterBar
        search={searchTerm}
        onSearchChange={setSearchTerm}
        onClear={() => setSearchTerm('')}
        placeholder="Search by name or email…"
      />

      {loading ? (
        <LoadingState label="Loading suppliers..." />
      ) : (
        <div className="card">
          <DataTable
            columns={columns}
            data={filteredSuppliers}
            emptyState={<EmptyState icon={<Truck size={40} />} title="No suppliers yet" description="Register your first distribution partner to get started." />}
            mobileCardRenderer={(s) => (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-3)', marginBottom: 'var(--sp-3)' }}>
                  <Truck size={16} color="var(--y-base)" />
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{s.name}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-2)', fontSize: '.83rem', color: 'var(--text-secondary)' }}>
                  <a href={`mailto:${s.contactEmail}`} style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'inherit' }}>
                    <Mail size={12} color="var(--text-muted)" /> {s.contactEmail}
                  </a>
                  {s.phone && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Phone size={12} color="var(--text-muted)" /> {s.phone}
                    </div>
                  )}
                  <div style={{ color: 'var(--text-muted)', fontSize: '.72rem' }}>Partner since {new Date(s.createdAt).toLocaleDateString()}</div>
                </div>
              </div>
            )}
          />
        </div>
      )}

      <Drawer isOpen={isDrawerOpen} onClose={closeDrawer} title="Register Partner" width={480}>
        <form onSubmit={handleSubmit} className="suppliers-form">
          <FormField label="Company Name" required>
            <input
              type="text"
              value={crud.form.name}
              onChange={setField('name')}
              required
              placeholder="e.g. Grasse Essence Co."
            />
          </FormField>
          <FormField label="Email" required>
            <input
              type="email"
              value={crud.form.contactEmail}
              onChange={setField('contactEmail')}
              required
              placeholder="fulfillment@grasse.com"
            />
          </FormField>
          <FormField label="Phone">
            <input
              type="tel"
              value={crud.form.phone}
              onChange={setField('phone')}
              placeholder="+33 4 00 00 00 00"
            />
          </FormField>

          <div className="suppliers-form__actions">
            <button type="button" className="btn btn--outline" onClick={closeDrawer} disabled={crud.submitting}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={crud.submitting}>
              {crud.submitting ? <Loader2 size={14} className="spin" /> : null}
              <span>{crud.submitting ? 'Registering…' : 'Register Partner'}</span>
            </button>
          </div>
        </form>
      </Drawer>

      <style dangerouslySetInnerHTML={{ __html: `
        /* Mobile-first. Everything the old .elite-suppliers-container +
           .atelier-discovery + .modal-actions-elite blocks did, now using
           the shared FilterBar + standard page-level spacing. */
        .suppliers-page {
          padding: var(--sp-4, 16px);
          max-width: 1400px;
          margin: 0 auto;
          min-height: 100vh;
        }
        .suppliers-form { display: flex; flex-direction: column; }
        .suppliers-form__actions {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          margin-top: var(--sp-4, 16px);
        }
        .suppliers-form__actions .btn { width: 100%; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
        @media (min-width: 640px) {
          .suppliers-page { padding: var(--sp-5, 20px); }
          .suppliers-form__actions { flex-direction: row; justify-content: flex-end; }
          .suppliers-form__actions .btn { width: auto; min-height: 40px; }
        }
        @media (min-width: 1024px) {
          .suppliers-page { padding: var(--sp-7, 28px); }
        }
      `}} />
    </div>
  );
}

export default Suppliers;
