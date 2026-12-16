import { useState, useEffect } from 'react';
import { adminOpsApi } from '../services/api';
import { Plus, Ticket, Trash2, RefreshCw, CheckCircle, Archive } from 'lucide-react';
import { Drawer } from '../components/Drawer';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceFields } from '../components/WorkspaceFields';
import { useHashTab } from '../hooks/useHashTab';
import { FilterBar } from '../components/FilterBar';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useMessaging } from '../context/MessagingContext';

const TABS = [
  { id: 'all', label: 'All coupons', icon: Ticket },
  { id: 'active', label: 'Active', icon: CheckCircle },
  { id: 'ended', label: 'Expired or used up', icon: Archive },
];
const isPercent = (c) => c.discountType === 'PERCENT' || c.discountType === 'PERCENTAGE';
const discount = (c) => isPercent(c) ? `${c.value}%` : `R${c.value}`;
const isEnded = (c) => (c.expiryDate && new Date(c.expiryDate) < new Date()) || (c.usageLimit && (c.usedCount || 0) >= c.usageLimit);

export function Coupons() {
  const { showMessage } = useMessaging();
  const [coupons, setCoupons] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen(prev => ({ ...prev, [id]: !prev[id] }));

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

  const handleDeleteCoupon = async () => {
    const { id, code } = deleteTarget;
    setDeleting(true);
    try {
      await adminOpsApi.coupons.delete(id);
      showMessage('success', 'Coupon Deleted', `Coupon "${code}" has been removed.`);
      setCoupons(prev => prev.filter(c => c.id !== id));
      setDeleteTarget(null);
    } catch (err) {
      console.error('Failed to delete coupon:', err);
      showMessage('error', 'Delete Failed', err.message || 'Failed to delete coupon.');
    } finally {
      setDeleting(false);
    }
  };

  const q = search.trim().toLowerCase();
  const visible = coupons.filter(c =>
    (activeTab === 'all' || (activeTab === 'ended') === !!isEnded(c)) &&
    (!q || c.code.toLowerCase().includes(q))
  );

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={Ticket}
        eyebrow="Promotions"
        title="Coupons & Discounts"
        sub="Promotional codes available at checkout."
      />

      <div className="ws-list-actions">
        <button type="button" className="btn btn--primary" onClick={() => setIsModalOpen(true)}><Plus size={16} /> Create Coupon</button>
      </div>

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Coupons" />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by coupon code…"
        rightSlot={
          <button type="button" className="btn btn--outline" onClick={fetchCoupons} aria-label="Refresh"><RefreshCw size={14} /></button>
        }
      />

      <div className="ws-stack">
        {loading && coupons.length === 0 ? (
          <LoadingState label="Loading coupons…" />
        ) : visible.length === 0 ? (
          <EmptyState icon={<Ticket size={40} />} title={coupons.length ? 'No coupons in this view' : 'No coupons yet'} description={coupons.length ? 'Try another tab or search term.' : 'Create a code to offer a discount at checkout.'} />
        ) : visible.map(c => (
          <WorkspaceCard
            key={c.id}
            id={`coupon-${c.id}`}
            icon={Ticket}
            title={c.code}
            subtitle={`${discount(c)} off · ${c.usedCount || 0} of ${c.usageLimit || 'unlimited'} used`}
            collapsed={!open[c.id]}
            onToggle={() => toggle(c.id)}
            headerRight={<StatusBadge tone={isEnded(c) ? 'neutral' : 'success'} label={isEnded(c) ? 'Ended' : 'Active'} />}
            footer={<button type="button" className="btn btn--danger" onClick={() => setDeleteTarget(c)}><Trash2 size={14} /> Delete</button>}
          >
            <WorkspaceFields items={[
              { label: 'Type', value: isPercent(c) ? 'Percentage' : 'Fixed amount' },
              { label: 'Discount', value: discount(c), mono: true },
              { label: 'Expires', value: c.expiryDate ? new Date(c.expiryDate).toLocaleDateString('en-ZA') : 'Never' },
              { label: 'Usage', value: `${c.usedCount || 0} / ${c.usageLimit || '∞'}`, mono: true },
            ]} />
          </WorkspaceCard>
        ))}
      </div>

      <ConfirmDelete
        isOpen={!!deleteTarget}
        title={`Delete coupon "${deleteTarget?.code || ''}"?`}
        busy={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteCoupon}
      />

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
          <div className="ws-row">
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
          <div className="ws-row">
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
          <div className="ws-form-actions">
            <button type="button" className="btn btn--outline" onClick={() => setIsModalOpen(false)} disabled={submitting}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={submitting}>{submitting ? 'Saving…' : 'Save Coupon'}</button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
