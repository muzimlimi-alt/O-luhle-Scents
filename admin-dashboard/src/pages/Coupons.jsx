import { useState, useEffect } from 'react';
import { adminOpsApi } from '../services/api';
import { DataTable } from '../components/DataTable';
import { Plus, Ticket, Calendar, Trash2 } from 'lucide-react';
import { Drawer } from '../components/Drawer';
import { PageHeader } from '../components/PageHeader';
import { FormField } from '../components/FormField';
import { useMessaging } from '../context/MessagingContext';

export function Coupons() {
  const { showMessage } = useMessaging();
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [formData, setFormData] = useState({
    code: '',
    discountType: 'PERCENT',
    value: '',
    expiryDate: '',
    usageLimit: '',
  });

  const fetchCoupons = async () => {
    setLoading(true);
    try {
      const data = await adminOpsApi.coupons.list();
      setCoupons(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to fetch coupons:', err);
      showMessage('error', 'Load Failed', 'Could not load coupons. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCoupons();
  }, []);

  const handleChange = (field, value) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!formData.code.trim()) {
      showMessage('warning', 'Missing Field', 'Coupon code is required.');
      return;
    }
    if (!formData.value || parseFloat(formData.value) <= 0) {
      showMessage('warning', 'Invalid Value', 'Please provide a valid discount value.');
      return;
    }
    if ((formData.discountType === 'PERCENT' || formData.discountType === 'PERCENTAGE') && parseFloat(formData.value) > 100) {
      showMessage('warning', 'Invalid Value', 'Percentage discount cannot exceed 100%.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        code: formData.code.trim().toUpperCase(),
        discountType: formData.discountType,
        value: parseFloat(formData.value),
        expiryDate: formData.expiryDate ? formData.expiryDate : null,
        usageLimit: formData.usageLimit ? parseInt(formData.usageLimit) : null,
      };

      const newCoupon = await adminOpsApi.coupons.create(payload);
      showMessage('success', 'Coupon Created', `Coupon "${newCoupon.code}" is now active.`);
      setCoupons(prev => [newCoupon, ...prev]);
      setIsModalOpen(false);
      setFormData({
        code: '',
        discountType: 'PERCENT',
        value: '',
        expiryDate: '',
        usageLimit: '',
      });
    } catch (err) {
      console.error('Failed to create coupon:', err);
      showMessage('error', 'Create Failed', err.message || 'Failed to create coupon.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteCoupon = async (id, code) => {
    if (!window.confirm(`Are you sure you want to delete coupon "${code}"?`)) return;
    try {
      await adminOpsApi.coupons.delete(id);
      showMessage('success', 'Coupon Deleted', `Coupon "${code}" has been removed.`);
      setCoupons(prev => prev.filter(c => c.id !== id));
    } catch (err) {
      console.error('Failed to delete coupon:', err);
      showMessage('error', 'Delete Failed', err.message || 'Failed to delete coupon.');
    }
  };

  const columns = [
    { key: 'code', label: 'Coupon Code', render: (val) => (
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600, color: 'var(--color-primary)' }}>
        <Ticket size={16} /> {val}
      </div>
    )},
    { key: 'discountType', label: 'Type', render: (val) => val === 'PERCENT' || val === 'PERCENTAGE' ? 'Percentage' : 'Fixed Amount' },
    { key: 'value', label: 'Discount', render: (val, row) => (row.discountType === 'PERCENT' || row.discountType === 'PERCENTAGE') ? `${val}%` : `R${val}` },
    { key: 'expiryDate', label: 'Expiry', render: (val) => (
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.8rem' }}>
        <Calendar size={14} /> {val ? new Date(val).toLocaleDateString() : 'Never'}
      </div>
    )},
    { key: 'usedCount', label: 'Usage', render: (val, row) => `${val || 0} / ${row.usageLimit || '∞'}` },
  ];

  return (
    <div className="coupons-page">
      <PageHeader
        icon={<Ticket size={22} />}
        title="Coupons & Discounts"
        subtitle="Promotional codes available at checkout."
        actions={(
          <button className="btn btn--primary" onClick={() => setIsModalOpen(true)}>
            <Plus size={18} /> Create Coupon
          </button>
        )}
      />

      <div className="card">
        <DataTable 
          columns={columns} 
          data={coupons} 
          loading={loading}
          actions={(row) => (
            <button
              className="icon-btn danger"
              onClick={() => handleDeleteCoupon(row.id, row.code)}
              title="Delete Coupon"
            >
              <Trash2 size={16} />
            </button>
          )}
          mobileCardRenderer={(row, _cols, actions) => (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--sp-2)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: 'var(--color-primary)' }}>
                  <Ticket size={14} /> {row.code}
                </div>
                <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                  {(row.discountType === 'PERCENT' || row.discountType === 'PERCENTAGE') ? `${row.value}%` : `R${row.value}`}
                </span>
              </div>
              <div style={{ fontSize: '.8rem', color: 'var(--text-secondary)', display: 'flex', gap: 'var(--sp-4)', marginBottom: 'var(--sp-2)' }}>
                <span>{(row.discountType === 'PERCENT' || row.discountType === 'PERCENTAGE') ? 'Percentage' : 'Fixed'}</span>
                <span>Used: {row.usedCount || 0} / {row.usageLimit || '∞'}</span>
                <span>{row.expiryDate ? new Date(row.expiryDate).toLocaleDateString() : 'No expiry'}</span>
              </div>
              {actions && <div>{actions(row)}</div>}
            </div>
          )}
        />
      </div>

      <Drawer isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Create New Coupon" width={480}>
        <form className="admin-form" onSubmit={handleSubmit}>
          <FormField label="Coupon Code" required>
            <input 
              type="text" 
              placeholder="e.g. SUMMER2026" 
              value={formData.code} 
              onChange={(e) => handleChange('code', e.target.value)}
              required 
            />
          </FormField>
          <div className="form-grid-2">
            <FormField label="Type">
              <select 
                value={formData.discountType}
                onChange={(e) => handleChange('discountType', e.target.value)}
              >
                <option value="PERCENT">Percentage (%)</option>
                <option value="FIXED">Fixed Amount (R)</option>
              </select>
            </FormField>
            <FormField label="Value" required>
              <input 
                type="number" 
                step="0.01" 
                min="0.01" 
                placeholder="20" 
                value={formData.value} 
                onChange={(e) => handleChange('value', e.target.value)}
                required 
              />
            </FormField>
          </div>
          <div className="form-grid-2">
            <FormField label="Expiry Date">
              <input 
                type="date" 
                value={formData.expiryDate} 
                onChange={(e) => handleChange('expiryDate', e.target.value)}
              />
            </FormField>
            <FormField label="Usage Limit">
              <input 
                type="number" 
                min="1" 
                placeholder="100" 
                value={formData.usageLimit} 
                onChange={(e) => handleChange('usageLimit', e.target.value)}
              />
            </FormField>
          </div>
          <div className="form-actions" style={{ marginTop: '16px', display: 'flex', gap: '12px' }}>
            <button type="submit" className="btn btn--primary" style={{ flexGrow: 1 }} disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Coupon'}
            </button>
            <button type="button" className="btn btn--outline" onClick={() => setIsModalOpen(false)} disabled={submitting}>
              Cancel
            </button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
