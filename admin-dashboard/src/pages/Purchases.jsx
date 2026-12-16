import { useState, useEffect, useCallback } from 'react';
import { adminOpsApi, productsApi } from '../services/api';
import { Drawer } from '../components/Drawer';
import { StatusBadge } from '../components/StatusBadge';
import { FormField } from '../components/FormField';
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
import { ShoppingCart, Plus, Trash2, PackageCheck, Sparkles, Wallet, RefreshCw, Clock, Banknote } from 'lucide-react';

const STATUS_TONE = { PENDING: 'warning', RECEIVED: 'success', CANCELLED: 'error' };
const PAYMENT_STATUS_TONE = { unpaid: 'neutral', partially_paid: 'warning', paid: 'success' };

const EMPTY_ITEM = { variantId: '', quantity: '1', costPrice: '' };
const EMPTY_PAY_FORM = { method: 'eft', amount: '', reference: '', notes: '' };

const remainingBalance = (purchase) => {
  const paid = (purchase.payments || []).reduce((sum, p) => sum + Number(p.amount), 0);
  return Math.max(Number(purchase.totalCost || 0) - paid, 0);
};

const TABS = [
  { id: 'all', label: 'All purchases', icon: ShoppingCart },
  { id: 'pending', label: 'Awaiting delivery', icon: Clock },
  { id: 'unpaid', label: 'Awaiting payment', icon: Banknote },
  { id: 'reorders', label: 'Suggested reorders', icon: Sparkles },
];
const poRef = (p) => p.id.split('-')[0].toUpperCase();
const needsPayment = (p) => p.status === 'RECEIVED' && p.paymentStatus !== 'paid';

export function Purchases() {
  const { showMessage } = useMessaging();
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [suppliers, setSuppliers] = useState([]);
  const [variantOptions, setVariantOptions] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receivingId, setReceivingId] = useState(null);
  const [form, setForm] = useState({ supplierId: '', expectedDelivery: '', items: [{ ...EMPTY_ITEM }] });
  const [lowStockBySupplier, setLowStockBySupplier] = useState([]);
  const [payingPurchase, setPayingPurchase] = useState(null);
  const [payForm, setPayForm] = useState(EMPTY_PAY_FORM);
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [receiveTarget, setReceiveTarget] = useState(null);
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen(prev => ({ ...prev, [id]: !prev[id] }));

  const fetchPurchases = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminOpsApi.purchases.list();
      setPurchases(data);
    } catch (err) {
      console.error('Purchases API failed:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load purchase orders. Please refresh.');
      setPurchases([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPurchases();
    adminOpsApi.suppliers.list().then(setSuppliers).catch(() => setSuppliers([]));
    productsApi.list({ limit: 100 }).then(res => {
      const options = (res.products || []).flatMap(p =>
        (p.variants || []).map(v => ({
          id: v.id,
          label: `${p.name} — ${v.size} (${v.sku})`,
          costPrice: v.costPrice || ''
        }))
      );
      setVariantOptions(options);
    }).catch(() => setVariantOptions([]));
    adminOpsApi.inventory.list().then(inv => {
      const lowStock = inv.filter(i => i.quantity <= i.lowStockThreshold && i.variant?.product?.supplierId);
      const groups = {};
      lowStock.forEach(i => {
        const supplierId = i.variant.product.supplierId;
        if (!groups[supplierId]) {
          groups[supplierId] = { supplierId, supplierName: i.variant.product.supplier?.name || 'Unknown Supplier', items: [] };
        }
        // Suggest topping back up to double the reorder level.
        const suggestedQty = Math.max(i.lowStockThreshold * 2 - i.quantity, 1);
        groups[supplierId].items.push({
          variantId: i.variantId,
          label: `${i.variant.product.name} — ${i.variant.size} (${i.variant.sku})`,
          quantity: suggestedQty,
          costPrice: i.variant.costPrice || ''
        });
      });
      setLowStockBySupplier(Object.values(groups));
    }).catch(() => setLowStockBySupplier([]));
  }, [fetchPurchases]);

  const openModal = () => {
    setForm({ supplierId: '', expectedDelivery: '', items: [{ ...EMPTY_ITEM }] });
    setShowModal(true);
  };

  const draftFromSuggestion = (group) => {
    setForm({
      supplierId: group.supplierId,
      expectedDelivery: '',
      items: group.items.map(i => ({ variantId: i.variantId, quantity: String(i.quantity), costPrice: String(i.costPrice) }))
    });
    setShowModal(true);
  };

  const updateItem = (index, field, value) => {
    setForm(prev => {
      const items = [...prev.items];
      items[index] = { ...items[index], [field]: value };
      if (field === 'variantId') {
        const match = variantOptions.find(v => v.id === value);
        if (match?.costPrice) items[index].costPrice = String(match.costPrice);
      }
      return { ...prev, items };
    });
  };

  const addItemRow = () => setForm(prev => ({ ...prev, items: [...prev.items, { ...EMPTY_ITEM }] }));
  const removeItemRow = (index) => setForm(prev => ({ ...prev, items: prev.items.filter((_, i) => i !== index) }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const items = form.items.filter(i => i.variantId && parseInt(i.quantity) > 0);
    if (!items.length) return showMessage('warning', 'Missing Line Items', 'Add at least one line item with a variant and quantity.');

    setSubmitting(true);
    try {
      await adminOpsApi.purchases.create({
        supplierId: form.supplierId || null,
        expectedDelivery: form.expectedDelivery || null,
        items
      });
      showMessage('success', 'Purchase Order Created', `Order with ${items.length} line item(s) has been raised.`);
      setShowModal(false);
      fetchPurchases();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReceive = async (purchase) => {
    setReceivingId(purchase.id);
    try {
      await adminOpsApi.purchases.receive(purchase.id);
      showMessage('success', 'Stock Received', `Purchase Order #${purchase.id.split('-')[0].toUpperCase()} has been received — inventory updated.`);
      setReceiveTarget(null);
      fetchPurchases();
    } catch (err) {
      showMessage('error', 'Receive Failed', err.message);
    } finally {
      setReceivingId(null);
    }
  };

  const openPayDrawer = (purchase) => {
    setPayingPurchase(purchase);
    setPayForm({ ...EMPTY_PAY_FORM, amount: remainingBalance(purchase).toFixed(2) });
  };

  const handlePaySubmit = async (e) => {
    e.preventDefault();
    const amount = parseFloat(payForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return showMessage('warning', 'Invalid Amount', 'Enter a positive payment amount.');
    }
    setPaySubmitting(true);
    try {
      await adminOpsApi.purchases.pay(payingPurchase.id, {
        method: payForm.method,
        amount,
        reference: payForm.reference || null,
        notes: payForm.notes || null,
      });
      showMessage('success', 'Payment Recorded', `R${amount.toLocaleString(undefined, { minimumFractionDigits: 2 })} payment applied to the purchase order.`);
      setPayingPurchase(null);
      fetchPurchases();
    } catch (err) {
      showMessage('error', 'Payment Failed', err.message);
    } finally {
      setPaySubmitting(false);
    }
  };

  const q = search.trim().toLowerCase();
  const visible = purchases.filter(p =>
    (activeTab !== 'pending' || p.status === 'PENDING') &&
    (activeTab !== 'unpaid' || needsPayment(p)) &&
    (!q || p.id.toLowerCase().includes(q) || p.supplier?.name?.toLowerCase().includes(q))
  );
  const tabs = TABS.map(t => t.id === 'reorders' && lowStockBySupplier.length
    ? { ...t, label: `${t.label} (${lowStockBySupplier.length})` } : t);

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={ShoppingCart}
        eyebrow="Finance"
        title="Stock Purchases"
        sub="Purchase orders, goods received and supplier payments."
        note="Receiving an order adds its items to stock."
      />

      <div className="ws-list-actions">
        <button type="button" className="btn btn--primary" onClick={openModal}><Plus size={16} /> New Purchase Order</button>
      </div>

      <WorkspaceTabs tabs={tabs} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Purchases" />

      {activeTab === 'reorders' ? (
        <div className="ws-stack">
          {lowStockBySupplier.length === 0 ? (
            <EmptyState icon={<Sparkles size={40} />} title="Nothing to reorder" description="Low-stock items with a preferred supplier will be grouped here." />
          ) : lowStockBySupplier.map(group => (
            <WorkspaceCard
              key={group.supplierId}
              id={`reorder-${group.supplierId}`}
              icon={Sparkles}
              title={group.supplierName}
              subtitle={`${group.items.length} item${group.items.length === 1 ? '' : 's'} low on stock`}
              collapsed={!open[group.supplierId]}
              onToggle={() => toggle(group.supplierId)}
              footer={<button type="button" className="btn btn--primary" onClick={() => draftFromSuggestion(group)}>Draft purchase order</button>}
            >
              <p className="ws-card-lede">Suggested quantities top each item back up to double its reorder level.</p>
              <WorkspaceFields items={group.items.map(i => ({ label: i.label, value: `Order ${i.quantity}` }))} />
            </WorkspaceCard>
          ))}
        </div>
      ) : (
        <>
          <FilterBar
            search={search}
            onSearchChange={setSearch}
            placeholder="Search by purchase ID or supplier…"
            rightSlot={
              <button type="button" className="btn btn--outline" onClick={fetchPurchases} aria-label="Refresh"><RefreshCw size={14} /></button>
            }
          />
          <div className="ws-stack">
            {loading && purchases.length === 0 ? (
              <LoadingState label="Loading purchases…" />
            ) : visible.length === 0 ? (
              <EmptyState icon={<ShoppingCart size={40} />} title={purchases.length ? 'No purchases in this view' : 'No purchase orders yet'} description={purchases.length ? 'Try another tab or search term.' : 'Raise a purchase order to start tracking supplier stock.'} />
            ) : visible.map(p => (
              <WorkspaceCard
                key={p.id}
                id={`po-${p.id}`}
                icon={ShoppingCart}
                title={`#${poRef(p)}`}
                subtitle={`${p.supplier?.name || 'No supplier'} · R${Number(p.totalCost || 0).toLocaleString()} · ${new Date(p.createdAt).toLocaleDateString('en-ZA')}`}
                collapsed={!open[p.id]}
                onToggle={() => toggle(p.id)}
                headerRight={<StatusBadge tone={STATUS_TONE[p.status] || 'neutral'} label={p.status} />}
                footer={p.status === 'PENDING' ? (
                  <button type="button" className="btn btn--primary" disabled={receivingId === p.id} onClick={() => setReceiveTarget(p)}>
                    <PackageCheck size={14} /> Receive goods
                  </button>
                ) : needsPayment(p) ? (
                  <button type="button" className="btn btn--primary" onClick={() => openPayDrawer(p)}>
                    <Wallet size={14} /> Pay supplier
                  </button>
                ) : null}
              >
                <WorkspaceFields items={[
                  { label: 'Supplier', value: p.supplier?.name || '—' },
                  { label: 'Line items', value: p.items?.length || 0 },
                  { label: 'Total cost', value: `R${Number(p.totalCost || 0).toLocaleString()}`, mono: true },
                  { label: 'VAT', value: p.taxAmount > 0 ? `R${Number(p.taxAmount).toLocaleString()}` : '—', mono: true },
                  { label: 'Supplier payment', value: p.status === 'RECEIVED' ? <StatusBadge tone={PAYMENT_STATUS_TONE[p.paymentStatus] || 'neutral'} label={(p.paymentStatus || 'unpaid').replace('_', ' ')} /> : '—' },
                  { label: 'Raised', value: new Date(p.createdAt).toLocaleDateString('en-ZA') },
                ]} />
              </WorkspaceCard>
            ))}
          </div>
        </>
      )}

      <ConfirmDelete
        isOpen={!!receiveTarget}
        title={receiveTarget ? `Receive purchase order #${poRef(receiveTarget)}?` : 'Receive purchase order?'}
        body={<p>This marks the order as received and adds its items to stock.</p>}
        confirmLabel="Receive goods"
        destructive={false}
        busy={!!receivingId}
        onCancel={() => setReceiveTarget(null)}
        onConfirm={() => handleReceive(receiveTarget)}
      />

      <Drawer isOpen={showModal} onClose={() => setShowModal(false)} title="New Purchase Order" width={560}>
        <form onSubmit={handleSubmit} className="po-form">
          <div className="ws-row">
            <FormField label="Supplier">
              <select value={form.supplierId} onChange={e => setForm(f => ({ ...f, supplierId: e.target.value }))}>
                <option value="">Select supplier...</option>
                {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </FormField>
            <FormField label="Expected Delivery">
              <input type="date" value={form.expectedDelivery} onChange={e => setForm(f => ({ ...f, expectedDelivery: e.target.value }))} />
            </FormField>
          </div>

          <div className="po-items-header">
            <label>Line Items</label>
            <button type="button" className="icon-btn" onClick={addItemRow} aria-label="Add line item"><Plus size={16} /></button>
          </div>

          {form.items.map((item, i) => (
            <div key={i} className="po-item-row">
              <select value={item.variantId} onChange={e => updateItem(i, 'variantId', e.target.value)} required>
                <option value="">Select variant...</option>
                {variantOptions.map(v => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
              <input type="number" min="1" placeholder="Qty" value={item.quantity} onChange={e => updateItem(i, 'quantity', e.target.value)} />
              <input type="number" step="0.01" min="0" placeholder="Cost (R)" value={item.costPrice} onChange={e => updateItem(i, 'costPrice', e.target.value)} />
              <button type="button" className="icon-btn danger" onClick={() => removeItemRow(i)} aria-label="Remove line item" disabled={form.items.length === 1}>
                <Trash2 size={14} />
              </button>
            </div>
          ))}

          <div className="ws-form-actions">
            <button type="button" className="btn" onClick={() => setShowModal(false)}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Purchase Order'}
            </button>
          </div>
        </form>
      </Drawer>

      <Drawer isOpen={!!payingPurchase} onClose={() => setPayingPurchase(null)} title="Pay Supplier" width={440}>
        {payingPurchase && (
          <form onSubmit={handlePaySubmit} className="admin-form">
            <p className="pay-summary">
              Purchase Order #{payingPurchase.id.split('-')[0].toUpperCase()} — {payingPurchase.supplier?.name || 'Unknown Supplier'}
              <br />
              Total: R{Number(payingPurchase.totalCost || 0).toLocaleString()} · Remaining: <strong>R{remainingBalance(payingPurchase).toLocaleString()}</strong>
            </p>
            <FormField label="Method" required>
              <select value={payForm.method} onChange={e => setPayForm(f => ({ ...f, method: e.target.value }))}>
                <option value="eft">EFT</option>
                <option value="cash">Cash</option>
                <option value="card">Card</option>
                <option value="other">Other</option>
              </select>
            </FormField>
            <FormField label="Amount (R)" required>
              <input type="number" step="0.01" min="0.01" value={payForm.amount} onChange={e => setPayForm(f => ({ ...f, amount: e.target.value }))} required />
            </FormField>
            <FormField label="Reference (optional)">
              <input type="text" value={payForm.reference} onChange={e => setPayForm(f => ({ ...f, reference: e.target.value }))} placeholder="EFT reference / receipt number" />
            </FormField>
            <FormField label="Notes (optional)">
              <textarea rows={3} value={payForm.notes} onChange={e => setPayForm(f => ({ ...f, notes: e.target.value }))} />
            </FormField>
            <div className="ws-form-actions">
              <button type="button" className="btn" onClick={() => setPayingPurchase(null)}>Cancel</button>
              <button type="submit" className="btn btn--primary" disabled={paySubmitting}>
                {paySubmitting ? 'Recording...' : 'Record Payment'}
              </button>
            </div>
          </form>
        )}
      </Drawer>

      <style dangerouslySetInnerHTML={{ __html: `
        .pay-summary { font-size: 0.82rem; color: var(--text-muted); margin-bottom: var(--sp-5); line-height: 1.6; }
        .po-form { display: flex; flex-direction: column; }
        .po-item-row select, .po-item-row input {
          background: var(--bg-elevated); border: 1px solid var(--border-default); border-radius: var(--r);
          padding: 10px var(--sp-3); color: var(--text-primary); font-size: 0.85rem; font-family: var(--f-body); font-weight: 300;
        }

        .po-items-header { display: flex; justify-content: space-between; align-items: center; margin-top: var(--sp-2); }
        .po-items-header label { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-muted); }

        .po-item-row { display: grid; grid-template-columns: 2fr 80px 100px 36px; gap: var(--sp-2); align-items: center; }

        .icon-btn.danger { color: var(--error); }

        @media (max-width: 600px) {
            .po-item-row { grid-template-columns: 1fr; gap: 6px; padding: var(--sp-3); border: 1px solid var(--border-default); border-radius: var(--r); }
        }
      `}} />
    </div>
  );
}
