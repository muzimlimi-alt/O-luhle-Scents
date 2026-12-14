import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminOpsApi, metricsApi } from '../services/api';
import { KpiCard } from '../components/KpiCard';
import { Drawer } from '../components/Drawer';
import { DataTable } from '../components/DataTable';
import { StatusBadge } from '../components/StatusBadge';
import { FormField } from '../components/FormField';
import { EmptyState } from '../components/EmptyState';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import {
  Boxes, History, TrendingUp, TrendingDown, Layers, Landmark,
  PlusCircle, ArrowLeft, TriangleAlert, Ban, Truck, ShoppingBag,
  Loader2,
} from 'lucide-react';
import { DateTime } from 'luxon';

const ADJUSTMENT_TYPES = [
  { value: 'ADJUSTMENT_ADD', label: 'Stock Correction (Add)' },
  { value: 'ADJUSTMENT_REMOVE', label: 'Stock Correction (Remove)' },
  { value: 'DAMAGED', label: 'Damaged / Write-off' },
  { value: 'CORRECTION', label: 'Other Correction' },
];

const TABS = [
  { id: 'levels', label: 'Reserve Levels', icon: Layers },
  { id: 'history', label: 'Movement Archive', icon: History },
];

export function Inventory() {
  const { showMessage } = useMessaging();
  const navigate = useNavigate();
  const { activeTab, setActiveTab, scrollRef } = useHashTab(TABS, TABS[0].id);

  const [items, setItems] = useState([]);
  const [logs, setLogs] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [auditFilter, setAuditFilter] = useState(null);
  const [editingThreshold, setEditingThreshold] = useState(null);
  const [thresholdValue, setThresholdValue] = useState('');
  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustForm, setAdjustForm] = useState({ direction: 'add', quantity: '', changeType: 'ADJUSTMENT_ADD', reason: '' });
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);

  const [stockValue, setStockValue] = useState(0);
  const [predictions, setPredictions] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [purchases, setPurchases] = useState([]);

  const [collapsed, setCollapsed] = useState({});
  const toggle = (id) => setCollapsed((p) => ({ ...p, [id]: !p[id] }));

  async function fetchData() {
    setLoading(true);
    try {
      const [invData, logData] = await Promise.all([
        adminOpsApi.inventory.list(),
        adminOpsApi.inventory.logs(auditFilter?.variantId),
      ]);
      setItems(invData);
      setLogs(logData);
    } catch (err) {
      showMessage('error', 'Load Failed', 'Failed to load inventory. Please refresh.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { fetchData(); }, [auditFilter]);

  useEffect(() => {
    metricsApi.dashboard().then((m) => setStockValue(m.stockValue || 0)).catch(() => {});
    metricsApi.predictions().then((p) => setPredictions(Array.isArray(p) ? p : [])).catch(() => {});
    adminOpsApi.suppliers.list().then((s) => setSuppliers(Array.isArray(s) ? s : [])).catch(() => {});
    adminOpsApi.purchases.list().then((p) => setPurchases(Array.isArray(p) ? p : [])).catch(() => {});
  }, []);

  const filteredItems = items.filter((item) =>
    item.variant?.product?.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    item.variant?.size?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const openAudit = (item) => {
    setAuditFilter({ variantId: item.variantId, label: `${item.variant?.product?.name} (${item.variant?.size})` });
    setActiveTab('history');
  };

  const startThresholdEdit = (item) => {
    setEditingThreshold(item.variantId);
    setThresholdValue(String(item.lowStockThreshold));
  };

  const saveThreshold = async (variantId) => {
    const value = parseInt(thresholdValue);
    if (!Number.isFinite(value) || value < 0) return;
    try {
      await adminOpsApi.inventory.updateThreshold(variantId, value);
      showMessage('success', 'Threshold Updated', `Reorder level set to ${value} units.`);
      setEditingThreshold(null);
      fetchData();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    }
  };

  const openAdjust = (item) => {
    setAdjustTarget(item);
    setAdjustForm({ direction: 'add', quantity: '', changeType: 'ADJUSTMENT_ADD', reason: '' });
  };

  const submitAdjust = async (e) => {
    e.preventDefault();
    const qty = parseInt(adjustForm.quantity);
    if (!Number.isFinite(qty) || qty <= 0) return;
    setSubmitting(true);
    try {
      const quantityChange = adjustForm.direction === 'remove' ? -qty : qty;
      await adminOpsApi.inventory.adjust(adjustTarget.variantId, {
        quantityChange,
        changeType: adjustForm.changeType,
        reason: adjustForm.reason || undefined,
      });
      showMessage('success', 'Stock Adjusted', `${adjustTarget.variant?.product?.name} (${adjustTarget.variant?.size}): ${quantityChange > 0 ? '+' : ''}${quantityChange} units recorded.`);
      setAdjustTarget(null);
      fetchData();
    } catch (err) {
      showMessage('error', 'Adjustment Failed', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const totalUnits = items.reduce((s, i) => s + (i.quantity || 0), 0);
  const belowReorder = items.filter((i) => i.quantity <= i.lowStockThreshold);
  const outOfStock = items.filter((i) => (i.quantity - i.reserved) <= 0);
  const incomingUnits = items.reduce((s, i) => s + (i.incoming || 0), 0);
  const predictionsByVariant = Object.fromEntries(predictions.map((p) => [p.variantId, p]));
  const openPurchases = purchases.filter((p) => p.status === 'PENDING');
  const supplierPoCounts = purchases.reduce((acc, p) => {
    if (p.supplierId) acc[p.supplierId] = (acc[p.supplierId] || 0) + 1;
    return acc;
  }, {});

  return (
    <div className="ws-page">
      {/* ── Hero ── */}
      <header className="ws-hero">
        <div className="ws-hero__ornament">
          <span className="ws-hero__line" />
          <Boxes size={28} color="var(--y-base)" aria-hidden="true" />
          <span className="ws-hero__line" />
        </div>
        <span className="ws-hero__eyebrow">Commerce</span>
        <h1 className="ws-hero__title">Inventory</h1>
        <p className="ws-hero__subtitle">
          {items.length} SKUs tracked · {belowReorder.length} below reorder point
        </p>
        <div className="ws-hero__divider" />
      </header>

      {/* ── Action ── */}
      <div className="ws-hero__actions">
        <button className="btn btn--primary btn--sm" onClick={() => navigate('/purchases')}>
          <ShoppingBag size={14} /> New purchase order
        </button>
      </div>

      {/* ── KPIs ── */}
      <div className="inv-kpis">
        <KpiCard label="Stock on hand" value={`${totalUnits.toLocaleString()} units`} icon={<Boxes size={16} />} footnote={`Valued at R ${stockValue.toLocaleString()} at cost`} />
        <KpiCard label="Below reorder" value={`${belowReorder.length} SKUs`} icon={<TriangleAlert size={16} />} delta={{ direction: belowReorder.length > 0 ? 'down' : 'flat', value: belowReorder.length > 0 ? 'Action needed' : 'All healthy' }} />
        <KpiCard label="Out of stock" value={`${outOfStock.length} SKUs`} icon={<Ban size={16} />} delta={{ direction: outOfStock.length > 0 ? 'down' : 'flat', value: 'Available stock at zero' }} />
        <KpiCard label="Incoming stock" value={`${incomingUnits.toLocaleString()} units`} icon={<Truck size={16} />} footnote={`On ${openPurchases.length} open PO${openPurchases.length === 1 ? '' : 's'}`} />
      </div>

      {/* ── Tabs ── */}
      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Inventory tabs" />

      {activeTab === 'levels' && (
        <>
          {/* ── Needs attention ── */}
          {belowReorder.length > 0 && (
            <WorkspaceCard
              id="inv-attention"
              icon={TriangleAlert}
              title="Needs attention"
              subtitle={`${belowReorder.length} SKU${belowReorder.length !== 1 ? 's' : ''} at or below reorder point`}
              iconColor="var(--warning, #d49a1f)"
              collapsed={collapsed['attention'] ?? false}
              onToggle={() => toggle('attention')}
            >
              <div className="inv-table-scroll">
                <table className="inv-table">
                  <thead>
                    <tr><th>Product</th><th>Supplier</th><th className="inv-num">On hand</th><th className="inv-num">Reorder at</th><th className="inv-num">Days cover</th><th>Status</th></tr>
                  </thead>
                  <tbody>
                    {belowReorder.map((item) => {
                      const pred = predictionsByVariant[item.variantId];
                      const soldOut = (item.quantity - item.reserved) <= 0;
                      return (
                        <tr key={item.id}>
                          <td>
                            <button type="button" className="inv-row-link" onClick={() => openAdjust(item)}>
                              <span className="inv-cell-stack">{item.variant?.product?.name}<span className="inv-sub">{item.variant?.sku}</span></span>
                            </button>
                          </td>
                          <td>{item.variant?.product?.supplier?.name || 'In-house'}</td>
                          <td className="inv-num">{item.quantity}</td>
                          <td className="inv-num">{item.lowStockThreshold}</td>
                          <td className="inv-num">{pred ? (pred.daysRemaining >= 999 ? '—' : pred.daysRemaining) : '—'}</td>
                          <td>{soldOut ? <StatusBadge tone="danger" label="Sold out" /> : <StatusBadge tone="warning" label="Low" />}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </WorkspaceCard>
          )}

          {/* ── Filter ── */}
          <FilterBar search={searchTerm} onSearchChange={setSearchTerm} placeholder="Search by product or size…" />

          {/* ── Inventory cards ── */}
          {loading && items.length === 0 ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--sp-6)' }}>
              <Loader2 size={24} className="spin" style={{ color: 'var(--y-base)' }} />
            </div>
          ) : filteredItems.length === 0 ? (
            <EmptyState title="No inventory found" description="Adjust your search to see more items." />
          ) : (
            <div className="ws-stack">
              {filteredItems.map((item) => {
                const available = item.available ?? (item.quantity - item.reserved);
                const isLow = item.quantity <= item.lowStockThreshold;
                return (
                  <WorkspaceCard
                    key={item.id}
                    id={`inv-${item.id}`}
                    icon={Boxes}
                    title={item.variant?.product?.name}
                    subtitle={`${item.variant?.size} · ${item.variant?.sku} · ${available} available`}
                    collapsed={collapsed[item.id] ?? true}
                    onToggle={() => toggle(item.id)}
                    headerRight={<StatusBadge tone={isLow ? 'danger' : 'success'} label={isLow ? 'Low' : 'Optimal'} />}
                    footer={
                      <div style={{ display: 'flex', gap: 'var(--sp-3, 12px)', flexWrap: 'wrap' }}>
                        <button className="btn btn--sm btn--primary" onClick={() => openAdjust(item)}>
                          <PlusCircle size={14} /> Adjust
                        </button>
                        <button className="btn btn--sm" onClick={() => openAudit(item)}>
                          <History size={14} /> Audit
                        </button>
                      </div>
                    }
                  >
                    <div className="inv-metrics">
                      <div className="inv-metric inv-metric--headline">
                        <span className="inv-metric-label">Available</span>
                        <span className="inv-metric-value">{available} Units</span>
                      </div>
                      <div className="inv-metric">
                        <span className="inv-metric-label">On Hand</span>
                        <span className="inv-metric-value">{item.quantity} Units</span>
                      </div>
                      <div className="inv-metric">
                        <span className="inv-metric-label">Reserved</span>
                        <span className="inv-metric-value">{item.reserved} Units</span>
                      </div>
                      {item.incoming > 0 && (
                        <div className="inv-metric">
                          <span className="inv-metric-label">Incoming</span>
                          <span className="inv-metric-value" style={{ color: 'var(--success)' }}>+{item.incoming} Units</span>
                        </div>
                      )}
                      <div className="inv-metric">
                        <span className="inv-metric-label">Reorder Level</span>
                        {editingThreshold === item.variantId ? (
                          <span className="inv-threshold-edit">
                            <input
                              type="number"
                              autoFocus
                              value={thresholdValue}
                              onChange={(e) => setThresholdValue(e.target.value)}
                              onKeyDown={(e) => e.key === 'Enter' && saveThreshold(item.variantId)}
                            />
                            <button type="button" onClick={() => saveThreshold(item.variantId)}>Save</button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="inv-threshold-btn"
                            onClick={() => startThresholdEdit(item)}
                            title="Click to edit reorder level"
                          >
                            {item.lowStockThreshold} Units
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="inv-supplier-row">
                      <Landmark size={12} />
                      <span>{item.variant?.product?.supplier?.name || 'In-House'}</span>
                    </div>
                  </WorkspaceCard>
                );
              })}
            </div>
          )}
        </>
      )}

      {activeTab === 'history' && (
        <>
          {auditFilter && (
            <div className="inv-audit-banner">
              <button className="btn btn--sm" onClick={() => setAuditFilter(null)}>
                <ArrowLeft size={14} /> Clear Filter
              </button>
              <span>Showing movements for <strong>{auditFilter.label}</strong></span>
            </div>
          )}
          <div className="ws-stack">
            <WorkspaceCard id="movement-log" icon={History} title="Movement Archive" subtitle="Stock changes across all SKUs">
              <DataTable
                columns={[
                  { key: 'quantityChanged', label: 'Change', render: (val) => (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: val > 0 ? 'var(--success)' : 'var(--error)' }}>
                      {val > 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                      {val > 0 ? '+' : ''}{val} Units
                    </span>
                  )},
                  { key: 'variant', label: 'Variant', render: (val) => (
                    <div>
                      <div style={{ fontWeight: 600 }}>{val?.product?.name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{val?.size}</div>
                    </div>
                  )},
                  { key: 'changeType', label: 'Reason', render: (val, row) => (
                    <div>
                      <div style={{ fontSize: '0.8rem' }}>{row.reason || '—'}</div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{val}</div>
                    </div>
                  )},
                  { key: 'referenceId', label: 'Reference', render: (val) => (
                    <span style={{ fontFamily: 'monospace', fontSize: '0.8rem', color: 'var(--y-base)' }}>
                      {val ? `#${val.split('-')[0].toUpperCase()}` : 'SYSTEM'}
                    </span>
                  )},
                  { key: 'createdAt', label: 'Date', render: (val) => DateTime.fromISO(val).toFormat('dd LLL yyyy, HH:mm') },
                ]}
                data={logs}
                emptyState={<EmptyState icon={<History size={40} />} title="No movements recorded yet" description="Stock changes will be logged here." />}
                mobileCardRenderer={(row) => (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--sp-2)' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '.87rem' }}>{row.variant?.product?.name}</div>
                        <div style={{ fontSize: '.75rem', color: 'var(--text-muted)' }}>{row.variant?.size}</div>
                      </div>
                      <span style={{ fontWeight: 700, color: row.quantityChanged > 0 ? 'var(--success)' : 'var(--error)' }}>
                        {row.quantityChanged > 0 ? '+' : ''}{row.quantityChanged} units
                      </span>
                    </div>
                    <div style={{ fontSize: '.78rem', color: 'var(--text-secondary)', display: 'flex', gap: 'var(--sp-4)', marginBottom: 'var(--sp-1)' }}>
                      <span>{row.reason || row.changeType}</span>
                      <span style={{ fontFamily: 'monospace', color: 'var(--y-base)' }}>{row.referenceId ? `#${row.referenceId.split('-')[0].toUpperCase()}` : 'SYSTEM'}</span>
                    </div>
                    <div style={{ fontSize: '.72rem', color: 'var(--text-muted)' }}>{row.createdAt ? new Date(row.createdAt).toLocaleString() : ''}</div>
                  </div>
                )}
              />
            </WorkspaceCard>
          </div>
        </>
      )}

      {/* ── Reference cards (Suppliers + Open POs) ── */}
      <div className="inv-ref-grid">
        <WorkspaceCard
          id="inv-suppliers"
          icon={Landmark}
          title="Suppliers"
          subtitle="Raw materials & components"
          collapsed={collapsed['suppliers'] ?? true}
          onToggle={() => toggle('suppliers')}
        >
          <div className="inv-table-scroll">
            <table className="inv-table">
              <thead><tr><th>Supplier</th><th>Contact</th><th className="inv-num">POs</th></tr></thead>
              <tbody>
                {suppliers.map((s) => (
                  <tr key={s.id}>
                    <td style={{ fontWeight: 600 }}>{s.name}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: '0.76rem', color: 'var(--text-muted)' }}>{s.contactEmail || s.phone || '—'}</td>
                    <td className="inv-num">{supplierPoCounts[s.id] || 0}</td>
                  </tr>
                ))}
                {suppliers.length === 0 && (
                  <tr><td colSpan={3}><EmptyState title="No suppliers yet" description="Suppliers you add will appear here." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </WorkspaceCard>

        <WorkspaceCard
          id="inv-purchases"
          icon={ShoppingBag}
          title="Open purchase orders"
          subtitle={openPurchases.length > 0 ? `${openPurchases.length} pending` : 'No open orders'}
          collapsed={collapsed['purchases'] ?? true}
          onToggle={() => toggle('purchases')}
          headerRight={openPurchases.length > 0 ? <StatusBadge tone="info" label={`${openPurchases.length} pending`} /> : null}
        >
          <div className="inv-table-scroll">
            <table className="inv-table">
              <thead><tr><th>PO</th><th>Supplier</th><th className="inv-num">Value</th><th>Due</th></tr></thead>
              <tbody>
                {openPurchases.map((p) => (
                  <tr key={p.id}>
                    <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>#{p.id.slice(0, 8).toUpperCase()}</td>
                    <td>{p.supplier?.name || '—'}</td>
                    <td className="inv-num">R {Number(p.totalCost || 0).toLocaleString()}</td>
                    <td>{p.expectedDelivery ? DateTime.fromISO(p.expectedDelivery).toFormat('dd LLL') : '—'}</td>
                  </tr>
                ))}
                {openPurchases.length === 0 && (
                  <tr><td colSpan={4}><EmptyState title="No open purchase orders" description="Purchase orders awaiting delivery will appear here." /></td></tr>
                )}
              </tbody>
            </table>
          </div>
        </WorkspaceCard>
      </div>

      {/* ── Adjust stock drawer ── */}
      <Drawer isOpen={!!adjustTarget} onClose={() => setAdjustTarget(null)} title="Adjust Stock" width={440}>
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: 24 }}>
          {adjustTarget?.variant?.product?.name} ({adjustTarget?.variant?.size}) — currently {adjustTarget?.quantity} on hand
        </p>
        <form onSubmit={submitAdjust} style={{ display: 'flex', flexDirection: 'column' }}>
          <FormField label="Direction">
            <div className="inv-direction-toggle">
              <button type="button" className={adjustForm.direction === 'add' ? 'inv-dir-active' : ''} onClick={() => setAdjustForm((f) => ({ ...f, direction: 'add', changeType: 'ADJUSTMENT_ADD' }))}>Add</button>
              <button type="button" className={adjustForm.direction === 'remove' ? 'inv-dir-active' : ''} onClick={() => setAdjustForm((f) => ({ ...f, direction: 'remove', changeType: 'ADJUSTMENT_REMOVE' }))}>Remove</button>
            </div>
          </FormField>
          <FormField label="Quantity" required>
            <input type="number" min="1" required value={adjustForm.quantity} onChange={(e) => setAdjustForm((f) => ({ ...f, quantity: e.target.value }))} />
          </FormField>
          <FormField label="Reason">
            <select value={adjustForm.changeType} onChange={(e) => setAdjustForm((f) => ({ ...f, changeType: e.target.value }))}>
              {ADJUSTMENT_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </FormField>
          <FormField label="Note (optional)">
            <input type="text" value={adjustForm.reason} onChange={(e) => setAdjustForm((f) => ({ ...f, reason: e.target.value }))} placeholder="e.g. Bottle cracked in transit" />
          </FormField>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 8 }}>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting ? 'Recording...' : 'Record Adjustment'}
            </button>
            <button type="button" className="btn" onClick={() => setAdjustTarget(null)}>Cancel</button>
          </div>
        </form>
      </Drawer>

      <style dangerouslySetInnerHTML={{ __html: `
        .ws-hero__actions {
          display: flex; gap: var(--sp-3, 12px); flex-wrap: wrap;
          padding: 0 var(--sp-5, 20px) var(--sp-4, 16px);
        }
        .inv-kpis {
          display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
          gap: var(--sp-4); padding: var(--sp-4) var(--sp-5, 20px);
        }
        .inv-ref-grid { display: grid; grid-template-columns: 1fr; gap: var(--sp-4); padding: var(--sp-4) 0; }
        @media (min-width: 1024px) { .inv-ref-grid { grid-template-columns: 1fr 1fr; } }

        .inv-table-scroll { overflow-x: auto; }
        .inv-table { width: 100%; border-collapse: collapse; }
        .inv-table th {
          text-align: left; font-weight: 400; font-size: 0.66rem; letter-spacing: 0.18em;
          text-transform: uppercase; color: var(--text-muted);
          padding: var(--sp-3, 12px) var(--sp-4, 16px);
          border-bottom: 1px solid var(--border-default, #3a3630);
          white-space: nowrap; background: var(--bg-elevated, transparent);
        }
        .inv-table td {
          padding: var(--sp-3, 12px) var(--sp-4, 16px);
          border-bottom: 1px solid var(--border-low, #2a2825);
          color: var(--text-secondary); vertical-align: middle; font-size: 0.83rem;
        }
        .inv-table tbody tr:last-child td { border-bottom: 0; }
        .inv-table tbody tr:hover { background: rgba(255,255,255,0.028); }
        .inv-num { text-align: right; font-family: var(--f-mono); font-variant-numeric: tabular-nums; }

        .inv-row-link {
          display: inline-flex; align-items: center; gap: var(--sp-3);
          background: none; border: none; cursor: pointer; color: inherit; padding: 0; text-align: left;
        }
        .inv-row-link:hover .inv-cell-stack { color: var(--y-base); }
        .inv-cell-stack { display: flex; flex-direction: column; line-height: 1.35; color: var(--text-primary); transition: color 0.15s; }
        .inv-sub { font-size: 0.74rem; color: var(--text-muted); font-family: var(--f-mono); }

        .inv-metrics { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-3, 12px); margin-bottom: var(--sp-3); }
        .inv-metric {
          padding: var(--sp-3, 12px); background: var(--bg-elevated, transparent);
          border: 1px solid var(--border-low, #2a2825); border-radius: var(--r, 8px);
        }
        .inv-metric--headline { grid-column: 1 / -1; border-color: var(--y-base); background: rgba(var(--y-rgb), 0.08); }
        .inv-metric-label {
          display: block; font-size: 0.65rem; text-transform: uppercase;
          color: var(--text-muted); margin-bottom: 4px; font-weight: 800; letter-spacing: 0.5px;
        }
        .inv-metric-value { font-weight: 700; font-size: 1rem; color: var(--text-primary); }

        .inv-threshold-btn {
          cursor: pointer; border: none; border-bottom: 1px dashed var(--y-base);
          background: none; font-weight: 700; font-size: 1rem; color: var(--text-primary);
          font-family: inherit; padding: 0;
        }
        .inv-threshold-edit { display: inline-flex; gap: 6px; align-items: center; }
        .inv-threshold-edit input {
          width: 56px; padding: 4px 6px; border: 1px solid var(--border-default);
          border-radius: var(--r, 8px); background: var(--bg-elevated);
          color: var(--text-primary); font-family: var(--f-mono);
        }
        .inv-threshold-edit button {
          background: var(--y-base); color: var(--text-inverse); border: none;
          padding: 4px 8px; border-radius: var(--r, 8px); font-size: 0.7rem;
          font-weight: 700; cursor: pointer;
        }

        .inv-supplier-row {
          display: flex; align-items: center; gap: 6px;
          font-size: 0.75rem; color: var(--text-muted);
          padding-top: var(--sp-3); border-top: 1px solid var(--border-low, #2a2825);
        }

        .inv-audit-banner {
          display: flex; align-items: center; gap: var(--sp-4);
          margin: var(--sp-4) 0; padding: var(--sp-3) var(--sp-4);
          background: var(--bg-elevated); border: 1px solid var(--border-default);
          border-radius: var(--r, 8px); font-size: 0.85rem;
        }

        .inv-direction-toggle { display: flex; gap: 8px; }
        .inv-direction-toggle button {
          flex: 1; padding: 10px; border: 1.5px solid var(--border-default);
          background: var(--bg-elevated); color: var(--text-muted);
          border-radius: var(--r, 8px); cursor: pointer; font-weight: 700; font-size: 0.8rem;
        }
        .inv-dir-active {
          border-color: var(--y-base) !important; color: var(--y-base) !important;
          background: rgba(var(--y-rgb), 0.08) !important;
        }
      `}} />
    </div>
  );
}
