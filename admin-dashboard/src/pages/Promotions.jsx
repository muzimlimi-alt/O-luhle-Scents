import { useState, useEffect, useMemo, useCallback } from 'react';
import { promotionsApi, categoriesApi } from '../services/api';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { Drawer } from '../components/Drawer';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceFields } from '../components/WorkspaceFields';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import {
  Tags, Plus, Save, Loader2, Trash2, X, Percent, DollarSign,
  Calendar, Package, Grid3X3, ShoppingCart, Hash, Pause, Play,
  Archive, Clock, AlertCircle,
} from 'lucide-react';

const TABS = [
  { id: 'all', label: 'All promotions', icon: Tags },
  { id: 'active', label: 'Active', icon: Play },
  { id: 'scheduled', label: 'Scheduled', icon: Clock },
  { id: 'ended', label: 'Ended / Archived', icon: Archive },
];

const STATUS_MAP = {
  active: 'success',
  scheduled: 'info',
  draft: 'neutral',
  paused: 'warning',
  expired: 'warning',
  archived: 'neutral',
};

const PROMO_TYPES = [
  { value: 'PRODUCT', label: 'Product-specific' },
  { value: 'CATEGORY', label: 'Category-wide' },
  { value: 'COLLECTION', label: 'Collection' },
  { value: 'CART', label: 'Cart-wide' },
  { value: 'CODE', label: 'Promo code' },
];

const DISCOUNT_TYPES = [
  { value: 'PERCENTAGE', label: 'Percentage (%)' },
  { value: 'FIXED_AMOUNT', label: 'Fixed amount (R)' },
];

const STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PAUSED', label: 'Paused' },
  { value: 'ARCHIVED', label: 'Archived' },
];

const STACK_POLICIES = [
  { value: 'NONE', label: 'Non-stackable' },
  { value: 'SAME_TYPE', label: 'Stack with same type' },
  { value: 'ANY', label: 'Stack with any' },
];

function toLocalDatetime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function discountLabel(p) {
  if (!p) return '';
  if (p.discountType === 'PERCENTAGE') return `${Number(p.discountValue)}% off`;
  return `R${Number(p.discountValue).toFixed(2)} off`;
}

function buildSubtitle(p) {
  const parts = [];
  parts.push(PROMO_TYPES.find(t => t.value === p.promotionType)?.label || p.promotionType);
  parts.push(discountLabel(p));
  if (p.code) parts.push(`Code: ${p.code}`);
  if (p.startsAt) {
    parts.push('from ' + new Date(p.startsAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' }));
  }
  return parts.join(' · ');
}

export function Promotions() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('campaigns', 'write');
  const canDelete = hasPermission('campaigns', 'delete');

  const [promotions, setPromotions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchPromotions = useCallback(async () => {
    setLoading(true);
    try {
      const data = await promotionsApi.list();
      setPromotions(Array.isArray(data) ? data : []);
    } catch (err) {
      showMessage('error', 'Load Failed', 'Could not load promotions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchPromotions(); }, [fetchPromotions]);

  const filtered = useMemo(() => {
    let list = promotions;
    if (activeTab === 'active') list = list.filter(p => p.computedStatus === 'active');
    else if (activeTab === 'scheduled') list = list.filter(p => p.computedStatus === 'scheduled' || p.computedStatus === 'draft');
    else if (activeTab === 'ended') list = list.filter(p => ['expired', 'archived', 'paused'].includes(p.computedStatus));

    if (search) {
      const q = search.toLowerCase();
      list = list.filter(p =>
        p.name.toLowerCase().includes(q) ||
        (p.code || '').toLowerCase().includes(q) ||
        (p.computedStatus || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [promotions, activeTab, search]);

  const openNew = () => {
    setEditing(null);
    setForm({
      name: '', description: '', publicLabel: '',
      promotionType: 'PRODUCT', discountType: 'PERCENTAGE', discountValue: '',
      maxDiscount: '', startsAt: '', endsAt: '',
      minSpend: '', minQuantity: '', usageLimit: '', perCustomerLimit: '',
      code: '', priority: '0', stackPolicy: 'NONE', excludeSaleItems: false,
      status: 'DRAFT',
    });
    setDrawerOpen(true);
  };

  const openEdit = (p) => {
    setEditing(p);
    setForm({
      name: p.name || '',
      description: p.description || '',
      publicLabel: p.publicLabel || '',
      promotionType: p.promotionType || 'PRODUCT',
      discountType: p.discountType || 'PERCENTAGE',
      discountValue: p.discountValue != null ? String(Number(p.discountValue)) : '',
      maxDiscount: p.maxDiscount != null ? String(Number(p.maxDiscount)) : '',
      startsAt: toLocalDatetime(p.startsAt),
      endsAt: toLocalDatetime(p.endsAt),
      minSpend: p.minSpend != null ? String(Number(p.minSpend)) : '',
      minQuantity: p.minQuantity != null ? String(p.minQuantity) : '',
      usageLimit: p.usageLimit != null ? String(p.usageLimit) : '',
      perCustomerLimit: p.perCustomerLimit != null ? String(p.perCustomerLimit) : '',
      code: p.code || '',
      priority: String(p.priority ?? 0),
      stackPolicy: p.stackPolicy || 'NONE',
      excludeSaleItems: p.excludeSaleItems || false,
      status: p.status || 'DRAFT',
    });
    setDrawerOpen(true);
  };

  const closeDrawer = () => {
    if (!saving) {
      setDrawerOpen(false);
      setEditing(null);
    }
  };

  const setField = (key) => (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm(prev => ({ ...prev, [key]: val }));
  };

  const handleSave = async () => {
    if (!form.name?.trim()) {
      showMessage('warning', 'Name required', 'A promotion needs a name.');
      return;
    }
    if (!form.discountValue || Number(form.discountValue) <= 0) {
      showMessage('warning', 'Invalid discount', 'Discount value must be positive.');
      return;
    }
    if (!form.startsAt) {
      showMessage('warning', 'Start date required', 'A promotion needs a start date.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description || null,
        publicLabel: form.publicLabel || null,
        promotionType: form.promotionType,
        discountType: form.discountType,
        discountValue: Number(form.discountValue),
        maxDiscount: form.maxDiscount ? Number(form.maxDiscount) : null,
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
        minSpend: form.minSpend ? Number(form.minSpend) : null,
        minQuantity: form.minQuantity ? parseInt(form.minQuantity, 10) : null,
        usageLimit: form.usageLimit ? parseInt(form.usageLimit, 10) : null,
        perCustomerLimit: form.perCustomerLimit ? parseInt(form.perCustomerLimit, 10) : null,
        code: form.code?.trim() || null,
        priority: parseInt(form.priority, 10) || 0,
        stackPolicy: form.stackPolicy || 'NONE',
        excludeSaleItems: form.excludeSaleItems || false,
        status: form.status || 'DRAFT',
      };

      if (editing) {
        await promotionsApi.update(editing.id, payload);
        showMessage('success', 'Updated', `${form.name} has been saved.`);
      } else {
        await promotionsApi.create(payload);
        showMessage('success', 'Created', `${form.name} has been created.`);
      }
      setDrawerOpen(false);
      setEditing(null);
      await fetchPromotions();
    } catch (err) {
      showMessage('error', 'Save Failed', err?.response?.data?.error || err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (p) => {
    if (!canWrite) return;
    const newStatus = p.computedStatus === 'active' ? 'PAUSED' : 'ACTIVE';
    try {
      await promotionsApi.update(p.id, { status: newStatus });
      showMessage('success', newStatus === 'PAUSED' ? 'Paused' : 'Activated', `${p.name} is now ${newStatus.toLowerCase()}.`);
      await fetchPromotions();
    } catch (err) {
      showMessage('error', 'Toggle Failed', err.message);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await promotionsApi.delete(deleteTarget.id);
      showMessage('success', 'Deleted', `"${deleteTarget.name}" has been removed.`);
      setDeleteTarget(null);
      await fetchPromotions();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="ws-page promotions-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><Tags size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Marketing</p>
        <h1 className="ws-hero__title">Promotions</h1>
        <p className="ws-hero__sub">
          Create and manage sales, discounts and promotional codes.
          <br />
          <span className="ws-hero__sub--muted">
            Promotions control pricing across the storefront, cart and checkout.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      {canWrite && (
        <div className="ws-list-actions">
          <button className="btn btn--primary btn--sm" onClick={openNew}>
            <Plus size={15} /> New Promotion
          </button>
        </div>
      )}

      <WorkspaceTabs
        tabs={TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={scrollRef}
        ariaLabel="Promotion sections"
        panelIdPrefix="promos-panel"
      />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        onClear={() => setSearch('')}
        placeholder="Search by name, code or status…"
      />

      <div className="ws-stack" role="tabpanel" id={`promos-panel-${activeTab}`}>
        {loading ? (
          <LoadingState label="Loading promotions..." />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Tags size={40} />}
            title={search ? 'No matching promotions' : 'No promotions yet'}
            description={search ? 'Try a different search term.' : 'Create your first sale or discount.'}
          />
        ) : (
          filtered.map((p) => (
            <WorkspaceCard
              key={p.id}
              id={`promo-${p.id}`}
              bodyIdPrefix="promos"
              icon={p.promotionType === 'CODE' ? Hash : p.promotionType === 'CART' ? ShoppingCart : Tags}
              title={p.name}
              subtitle={buildSubtitle(p)}
              collapsed={true}
              onToggle={() => openEdit(p)}
              headerRight={
                <>
                  <StatusBadge tone={STATUS_MAP[p.computedStatus] || 'neutral'} label={p.computedStatus} />
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, marginLeft: 8, whiteSpace: 'nowrap' }}>
                    {discountLabel(p)}
                  </span>
                </>
              }
              footer={
                <>
                  {canWrite && (
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={(e) => { e.stopPropagation(); toggleStatus(p); }}
                    >
                      {p.computedStatus === 'active' ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Activate</>}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={(e) => { e.stopPropagation(); openEdit(p); }}
                  >
                    Edit
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm btn--danger"
                      onClick={(e) => { e.stopPropagation(); setDeleteTarget(p); }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </>
              }
            />
          ))
        )}
      </div>

      {/* ── Create / Edit Drawer ── */}
      <Drawer
        open={drawerOpen}
        onClose={closeDrawer}
        title={editing ? 'Edit Promotion' : 'New Promotion'}
        footer={
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn--ghost btn--sm" onClick={closeDrawer} disabled={saving}>Cancel</button>
            <button className="btn btn--primary btn--sm" onClick={handleSave} disabled={saving}>
              {saving ? <><Loader2 size={14} className="spin" /> Saving…</> : <><Save size={14} /> {editing ? 'Update' : 'Create'}</>}
            </button>
          </div>
        }
      >
        <WorkspaceFields>
          <FormField label="Name" required>
            <input type="text" value={form.name || ''} onChange={setField('name')} placeholder="Summer Sale 2027" />
          </FormField>

          <FormField label="Public label" hint="Shown to customers on badges and pricing">
            <input type="text" value={form.publicLabel || ''} onChange={setField('publicLabel')} placeholder="Summer Sale — 20% Off" />
          </FormField>

          <FormField label="Internal description">
            <textarea value={form.description || ''} onChange={setField('description')} rows={2} placeholder="Notes for the team…" />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="Promotion type" required>
              <select value={form.promotionType || ''} onChange={setField('promotionType')}>
                {PROMO_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </FormField>

            <FormField label="Status">
              <select value={form.status || 'DRAFT'} onChange={setField('status')}>
                {STATUS_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </FormField>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="Discount type" required>
              <select value={form.discountType || ''} onChange={setField('discountType')}>
                {DISCOUNT_TYPES.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </FormField>

            <FormField label="Discount value" required>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.discountValue || ''}
                onChange={setField('discountValue')}
                placeholder={form.discountType === 'PERCENTAGE' ? '20' : '150.00'}
              />
            </FormField>
          </div>

          <FormField label="Max discount (cap)" hint="For percentage discounts, the maximum R amount">
            <input type="number" min="0" step="0.01" value={form.maxDiscount || ''} onChange={setField('maxDiscount')} placeholder="Optional" />
          </FormField>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="Start date & time" required>
              <input type="datetime-local" value={form.startsAt || ''} onChange={setField('startsAt')} />
            </FormField>
            <FormField label="End date & time" hint="Leave empty for open-ended">
              <input type="datetime-local" value={form.endsAt || ''} onChange={setField('endsAt')} />
            </FormField>
          </div>

          {(form.promotionType === 'CODE') && (
            <FormField label="Promotion code" required hint="Customers enter this at checkout">
              <input
                type="text"
                value={form.code || ''}
                onChange={(e) => setForm(prev => ({ ...prev, code: e.target.value.toUpperCase() }))}
                placeholder="SUMMER20"
                style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}
              />
            </FormField>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="Min spend" hint="Minimum cart subtotal">
              <input type="number" min="0" step="0.01" value={form.minSpend || ''} onChange={setField('minSpend')} placeholder="Optional" />
            </FormField>
            <FormField label="Min quantity" hint="Minimum items in cart">
              <input type="number" min="0" value={form.minQuantity || ''} onChange={setField('minQuantity')} placeholder="Optional" />
            </FormField>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="Usage limit" hint="Total uses allowed">
              <input type="number" min="0" value={form.usageLimit || ''} onChange={setField('usageLimit')} placeholder="Unlimited" />
            </FormField>
            <FormField label="Per-customer limit">
              <input type="number" min="0" value={form.perCustomerLimit || ''} onChange={setField('perCustomerLimit')} placeholder="Unlimited" />
            </FormField>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <FormField label="Priority" hint="Higher wins when overlapping">
              <input type="number" value={form.priority || '0'} onChange={setField('priority')} />
            </FormField>
            <FormField label="Stacking policy">
              <select value={form.stackPolicy || 'NONE'} onChange={setField('stackPolicy')}>
                {STACK_POLICIES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </FormField>
          </div>

          {editing && (
            <div style={{ marginTop: 12, padding: '12px 16px', background: 'var(--ws-surface-alt, #f5f5f5)', borderRadius: 8, fontSize: '0.82rem' }}>
              <strong>Targeting</strong>
              <p style={{ margin: '4px 0 0', opacity: 0.7 }}>
                {editing.products?.length > 0
                  ? `${editing.products.length} product(s) targeted`
                  : editing.categories?.length > 0
                  ? `${editing.categories.length} category/ies targeted`
                  : editing.collections?.length > 0
                  ? `${editing.collections.length} collection(s) targeted`
                  : 'No targeting set — applies to all eligible products'}
              </p>
              {editing._count?.usages > 0 && (
                <p style={{ margin: '4px 0 0', opacity: 0.7 }}>
                  Used {editing._count.usages} time(s)
                </p>
              )}
            </div>
          )}
        </WorkspaceFields>
      </Drawer>

      <ConfirmDelete
        open={!!deleteTarget}
        name={deleteTarget?.name || ''}
        onConfirm={confirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
        loading={deleting}
      />
    </div>
  );
}
