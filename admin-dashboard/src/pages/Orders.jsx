import { useState, useEffect, useCallback, useMemo } from 'react';
import { DateTime } from 'luxon';
import { ordersApi, adminOpsApi, productsApi } from '../services/api';
import { TcgDispatchDrawer } from '../components/TcgDispatchDrawer';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { Drawer } from '../components/Drawer';
import { StatusBadge } from '../components/StatusBadge';
import { FormField } from '../components/FormField';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { OrderDetailsDrawer } from '../components/OrderDetailsDrawer';
import { CreateOrderDrawer } from '../components/CreateOrderDrawer';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { KpiCard } from '../components/KpiCard';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import {
  ShoppingBag, Truck, Hash, RotateCcw, Eye, Plus, Download,
  PackageOpen, Timer, Printer, RefreshCw, Clock, CheckCircle2, XCircle,
  CreditCard, LayoutGrid,
} from 'lucide-react';

const STATUS_ACTIONS = ['processing', 'shipped', 'delivered', 'cancelled'];

const COURIERS = [
  { key: 'THE_COURIER_GUY', name: 'The Courier Guy' },
  { key: 'ARAMEX', name: 'Aramex' },
  { key: 'FEDEX', name: 'FedEx' },
  { key: 'POST_OFFICE', name: 'SAPO' },
];

const STATUS_TONE = {
  pending: 'neutral',
  paid: 'success',
  shipped: 'info',
  delivered: 'success',
  cancelled: 'error',
};

const TABS = [
  { id: 'all', label: 'All orders', icon: ShoppingBag },
  { id: 'unfulfilled', label: 'Unfulfilled', icon: PackageOpen },
  { id: 'intransit', label: 'In transit', icon: Truck },
  { id: 'delivered', label: 'Delivered', icon: CheckCircle2 },
  { id: 'cancelled', label: 'Cancelled', icon: XCircle },
  { id: 'returns', label: 'Returns', icon: RotateCcw },
  { id: 'board', label: 'Fulfilment board', icon: LayoutGrid },
];

export function Orders() {
  const { showMessage } = useMessaging();
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [showFulfillDrawer, setShowFulfillDrawer] = useState(false);
  const [showTcgDispatch, setShowTcgDispatch] = useState(false);
  const [fulfillData, setFulfillData] = useState({ trackingNumber: '', courierKey: 'THE_COURIER_GUY', estimatedDelivery: '' });
  const [submitting, setSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [returnOrder, setReturnOrder] = useState(null);
  const [returnLines, setReturnLines] = useState({});
  const [returnSubmitting, setReturnSubmitting] = useState(false);
  const [exchangeVariants, setExchangeVariants] = useState([]);
  const [viewOrderId, setViewOrderId] = useState(null);
  const [showCreateOrder, setShowCreateOrder] = useState(false);
  const [statusUpdating, setStatusUpdating] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const [collapsed, setCollapsed] = useState({});

  const [allOrders, setAllOrders] = useState([]);
  const [returnsList, setReturnsList] = useState([]);

  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, 'all');

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const items = await ordersApi.list({
        status: statusFilter || undefined,
        paymentStatus: paymentFilter || undefined,
      });
      setOrders(items);
    } catch {
      showMessage('error', 'Load Failed', 'Failed to load orders. Please refresh.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, paymentFilter, showMessage]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  useEffect(() => {
    ordersApi.list().then(setAllOrders).catch(() => setAllOrders([]));
    adminOpsApi.returns.list().then(setReturnsList).catch(() => setReturnsList([]));
  }, []);

  // Fulfilment board columns derived from allOrders
  const board = useMemo(() => {
    const cols = { pending: [], paid: [], shipped: [], delivered: [] };
    allOrders.forEach((o) => { if (cols[o.status]) cols[o.status].push(o); });
    return cols;
  }, [allOrders]);

  const unfulfilledOrders = useMemo(() => allOrders.filter(o => ['pending', 'paid'].includes(o.status)), [allOrders]);
  const inTransitOrders = useMemo(() => allOrders.filter(o => o.status === 'shipped'), [allOrders]);

  const oldestUnfulfilledHours = useMemo(() => {
    if (unfulfilledOrders.length === 0) return null;
    const hours = unfulfilledOrders.map(o => DateTime.now().diff(DateTime.fromISO(o.createdAt), 'hours').hours);
    return Math.round(Math.max(...hours));
  }, [unfulfilledOrders]);

  const avgFulfilmentDays = useMemo(() => {
    const shipped = allOrders.filter(o => o.shippedAt && o.createdAt);
    if (shipped.length === 0) return null;
    const totalDays = shipped.reduce((s, o) => s + DateTime.fromISO(o.shippedAt).diff(DateTime.fromISO(o.createdAt), 'days').days, 0);
    return totalDays / shipped.length;
  }, [allOrders]);

  const openReturns = useMemo(() => returnsList.filter(r => !r.restocked), [returnsList]);
  const returnsGoodCount = useMemo(() => returnsList.filter(r => r.condition === 'GOOD').length, [returnsList]);
  const returnsDamagedCount = useMemo(() => returnsList.filter(r => r.condition === 'DAMAGED').length, [returnsList]);
  const refundValueIssued = useMemo(() => returnsList.reduce((s, r) => s + (r.refunds || []).reduce((s2, rf) => s2 + Number(rf.amount || 0), 0), 0), [returnsList]);
  const returnOrderIds = useMemo(() => new Set(returnsList.map(r => r.orderItem?.order?.id).filter(Boolean)), [returnsList]);

  const handleOpenFulfill = (order) => {
    setSelectedOrder(order);
    setFulfillData({ trackingNumber: '', courierKey: 'THE_COURIER_GUY', estimatedDelivery: '' });
    setShowFulfillDrawer(true);
  };

  const handleFulfill = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await ordersApi.fulfill(selectedOrder.id, fulfillData);
      showMessage('success', 'Order Shipped', `Order ${selectedOrder.orderNumber || selectedOrder.id.slice(0,8).toUpperCase()} marked as shipped.`);
      setShowFulfillDrawer(false);
      fetchOrders();
    } catch (err) {
      showMessage('error', 'Fulfillment Failed', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const remainingReturnable = (item) => {
    const alreadyReturned = (item.returnItems || []).reduce((sum, r) => sum + r.quantity, 0);
    return item.quantity - alreadyReturned;
  };

  const handleOpenReturn = async (order) => {
    try {
      const detail = await ordersApi.getDetail(order.id);
      setReturnOrder(detail);
      const initialLines = {};
      (detail.items || []).forEach(item => {
        initialLines[item.id] = { quantity: 0, condition: 'GOOD', note: '', action: 'none', refundAmount: '', refundMethod: 'eft', exchangeVariantId: '' };
      });
      setReturnLines(initialLines);
      productsApi.list({ limit: 200 }).then(res => {
        const flattened = (res.products || []).flatMap(p =>
          (p.variants || []).map(v => ({
            variantId: v.id,
            label: `${p.name}${v.size ? ` (${v.size})` : ''}`,
            stock: (v.inventory?.quantity || 0) - (v.inventory?.reserved || 0),
          }))
        );
        setExchangeVariants(flattened);
      }).catch(() => setExchangeVariants([]));
    } catch (err) {
      showMessage('error', 'Load Failed', err.message);
    }
  };

  const updateReturnLine = (itemId, field, value) => {
    setReturnLines(prev => ({ ...prev, [itemId]: { ...prev[itemId], [field]: value } }));
  };

  const handleSubmitReturns = async (e) => {
    e.preventDefault();
    const toProcess = Object.entries(returnLines).filter(([, line]) => parseInt(line.quantity) > 0);
    if (!toProcess.length) return showMessage('warning', 'No Items Selected', 'Enter a quantity for at least one item to return.');

    setReturnSubmitting(true);
    try {
      for (const [orderItemId, line] of toProcess) {
        const returnItem = await adminOpsApi.returns.create({
          orderItemId,
          quantity: parseInt(line.quantity),
          condition: line.condition,
          note: line.note || undefined,
        });
        if (line.action === 'refund' && line.refundAmount) {
          await adminOpsApi.orders.issueRefund(returnOrder.id, {
            amount: parseFloat(line.refundAmount),
            method: line.refundMethod,
            returnItemId: returnItem.id,
          });
        } else if (line.action === 'exchange' && line.exchangeVariantId) {
          await adminOpsApi.exchanges.create({
            returnItemId: returnItem.id,
            replacementVariantId: line.exchangeVariantId,
          });
        }
      }
      showMessage('success', 'Return Processed', `${toProcess.length} item(s) processed. Any refunds or exchanges have been queued.`);
      setReturnOrder(null);
      fetchOrders();
    } catch (err) {
      showMessage('error', 'Return Failed', err.message);
    } finally {
      setReturnSubmitting(false);
    }
  };

  const handleStatusChange = async (order, status) => {
    if (status === 'cancelled') {
      setCancelTarget(order);
      return;
    }
    await performStatusChange(order, status);
  };

  const performStatusChange = async (order, status) => {
    setStatusUpdating(order.id);
    try {
      await ordersApi.updateStatus(order.id, status);
      showMessage('success', 'Status Updated', `Order ${order.orderNumber || order.id.slice(0,8).toUpperCase()} is now ${status}.`);
      fetchOrders();
    } catch (err) {
      showMessage('error', 'Status Update Failed', err.message);
    } finally {
      setStatusUpdating(null);
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await ordersApi.updateStatus(cancelTarget.id, 'cancelled');
      showMessage('success', 'Order Cancelled', `Order ${cancelTarget.orderNumber || cancelTarget.id.slice(0,8).toUpperCase()} has been voided.`);
      setCancelTarget(null);
      fetchOrders();
    } catch (err) {
      showMessage('error', 'Cancel Failed', err.message);
    } finally {
      setCancelling(false);
    }
  };

  const handlePrintPickingList = () => {
    setActiveTab('unfulfilled');
    setTimeout(() => window.print(), 100);
  };

  const filteredOrders = orders.filter(o =>
    !searchTerm ||
    o.orderNumber?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    o.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
    o.customer?.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    o.trackingNumber?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const visibleOrders = filteredOrders.filter((o) => {
    if (activeTab === 'unfulfilled') return ['pending', 'paid'].includes(o.status);
    if (activeTab === 'intransit') return o.status === 'shipped';
    if (activeTab === 'delivered') return o.status === 'delivered';
    if (activeTab === 'cancelled') return o.status === 'cancelled';
    if (activeTab === 'returns') return returnOrderIds.has(o.id);
    return true;
  });

  const handleExportCsv = () => {
    const headers = ['Order ID', 'Customer', 'Email', 'Total', 'Status', 'Payment Status', 'Tracking', 'Date'];
    const rows = visibleOrders.map(o => [
      o.id, o.customer?.name || 'Guest', o.customer?.email || '', Number(o.totalAmount).toFixed(2),
      o.status, o.paymentStatus, o.trackingNumber || '', new Date(o.createdAt).toISOString(),
    ]);
    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orders_export_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const toggle = (id) => setCollapsed(prev => ({ ...prev, [id]: prev[id] === false ? true : false }));

  const fmtDate = (d) => new Date(d).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' });
  const fmtMoney = (n) => `R ${Number(n || 0).toLocaleString()}`;

  const tabsWithDirty = TABS.map(t => ({
    ...t,
    dirty: (t.id === 'unfulfilled' && unfulfilledOrders.length > 0),
  }));

  return (
    <div className="ws-page">
      {/* ── Hero ── */}
      <WorkspaceHero
        icon={ShoppingBag}
        eyebrow="Commerce"
        title="Orders"
        sub={<>
          {unfulfilledOrders.length} order{unfulfilledOrders.length === 1 ? '' : 's'} awaiting fulfilment
          {oldestUnfulfilledHours != null && ` · oldest waiting ${oldestUnfulfilledHours}h`}
        </>}
        note="Fulfil, track and return orders across the TOCA storefront"
      />

      {/* ── KPI strip ── */}
      <div className="or-kpi-strip">
        <KpiCard
          label="Unfulfilled"
          value={String(unfulfilledOrders.length)}
          icon={<PackageOpen size={16} />}
          footnote={oldestUnfulfilledHours != null ? `Oldest waiting ${oldestUnfulfilledHours} hours` : 'All caught up'}
        />
        <KpiCard
          label="In transit"
          value={String(inTransitOrders.length)}
          icon={<Truck size={16} />}
          footnote="Currently with couriers"
        />
        <KpiCard
          label="Returns open"
          value={String(openReturns.length)}
          icon={<RotateCcw size={16} />}
          delta={{ direction: 'flat', value: allOrders.length > 0 ? `${((openReturns.length / allOrders.length) * 100).toFixed(1)}% of orders` : '—' }}
        />
        <KpiCard
          label="Avg. fulfilment"
          value={avgFulfilmentDays != null ? `${avgFulfilmentDays.toFixed(1)} days` : '—'}
          icon={<Timer size={16} />}
          footnote="Placed to shipped"
        />
      </div>

      {/* ── Primary actions ── */}
      <div className="ws-list-actions ws-list-actions--split">
        <button type="button" className="btn btn--sm" onClick={handlePrintPickingList}>
          <Printer size={14} /> Print picking list
        </button>
        <button type="button" className="btn btn--sm" onClick={handleExportCsv}>
          <Download size={14} /> Export CSV
        </button>
        <button type="button" className="btn btn--primary btn--sm" onClick={() => setShowCreateOrder(true)}>
          <Plus size={14} /> Create order
        </button>
      </div>

      {/* ── Tabs ── */}
      <WorkspaceTabs
        tabs={tabsWithDirty}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={scrollRef}
        ariaLabel="Orders tabs"
      />

      {activeTab === 'board' ? (
        /* ── Fulfilment board ── */
        <div className="ws-stack">
          <WorkspaceCard
            id="or-board"
            icon={LayoutGrid}
            title="Fulfilment board"
            subtitle="Orders grouped by status — tap a tile to open its detail panel"
          >
            <div className="or-board">
              {[
                { key: 'pending', label: 'New' },
                { key: 'paid', label: 'Paid' },
                { key: 'shipped', label: 'Shipped' },
                { key: 'delivered', label: 'Delivered' },
              ].map((col) => (
                <section className="or-board__col" key={col.key}>
                  <div className="or-board__col-head">
                    <h4>{col.label}</h4>
                    <span className="or-board__n">{board[col.key].length}</span>
                  </div>
                  <div className="or-board__col-body">
                    {board[col.key].slice(0, 8).map((o) => (
                      <button type="button" className="or-board__tile" key={o.id} onClick={() => setViewOrderId(o.id)}>
                        <span className="or-board__id">#{o.orderNumber}</span>
                        <span className="or-board__name">{o.customer?.name || 'Guest'}</span>
                        <span className="or-board__meta">
                          {(o.items || []).length} item{(o.items || []).length === 1 ? '' : 's'} · {fmtMoney(o.totalAmount)}
                        </span>
                      </button>
                    ))}
                    {board[col.key].length === 0 && <p className="or-board__empty">None</p>}
                    {board[col.key].length > 8 && <p className="or-board__more">+{board[col.key].length - 8} more</p>}
                  </div>
                </section>
              ))}
            </div>
          </WorkspaceCard>
        </div>
      ) : (
        /* ── Orders list ── */
        <>
          <FilterBar
            search={searchTerm}
            onSearchChange={setSearchTerm}
            placeholder="Search by order number, ID, customer, or tracking…"
            selects={[
              {
                value: statusFilter,
                onChange: setStatusFilter,
                ariaLabel: 'Order status filter',
                options: [
                  { value: '', label: 'All statuses' },
                  { value: 'pending', label: 'Pending' },
                  { value: 'paid', label: 'Paid' },
                  { value: 'processing', label: 'Processing' },
                  { value: 'shipped', label: 'Shipped' },
                  { value: 'delivered', label: 'Delivered' },
                  { value: 'cancelled', label: 'Cancelled' },
                ],
              },
              {
                value: paymentFilter,
                onChange: setPaymentFilter,
                ariaLabel: 'Payment status filter',
                options: [
                  { value: '', label: 'All payments' },
                  { value: 'unpaid', label: 'Awaiting funds' },
                  { value: 'paid', label: 'Verified funds' },
                ],
              },
            ]}
            rightSlot={
              <button type="button" className="btn btn--sm" onClick={fetchOrders} title="Refresh">
                <RefreshCw size={14} />
              </button>
            }
          />

          <div className="ws-stack">
            {activeTab === 'returns' && (
              <WorkspaceCard
                id="or-returns-summary"
                icon={RotateCcw}
                title="Returns & refunds"
                subtitle={openReturns.length > 0 ? `${openReturns.length} open` : 'No open returns'}
                headerRight={openReturns.length > 0 ? <StatusBadge tone="warning" label={`${openReturns.length} open`} /> : null}
              >
                {returnsList.length === 0 ? (
                  <EmptyState title="No returns yet" description="Processed returns will appear here." />
                ) : (
                  <ul className="or-stat-list">
                    <li>Good condition (restockable) <span className="v">{returnsGoodCount}</span></li>
                    <li>Damaged (write-off) <span className="v">{returnsDamagedCount}</span></li>
                    <li>Awaiting restock <span className="v">{openReturns.length}</span></li>
                    <li>Refund value issued <span className="v">{fmtMoney(refundValueIssued)}</span></li>
                  </ul>
                )}
              </WorkspaceCard>
            )}
            {loading && orders.length === 0 ? (
              <LoadingState label="Loading orders…" />
            ) : visibleOrders.length === 0 ? (
              <EmptyState
                icon={<ShoppingBag size={40} />}
                title={searchTerm ? 'No orders match your search' : 'No orders in this view'}
                description={searchTerm ? 'Try a different search term or clear the filters.' : 'Orders will appear here as customers check out.'}
              />
            ) : (
              visibleOrders.map(o => {
                const id = o.id;
                const hasReturn = returnOrderIds.has(id);
                return (
                  <WorkspaceCard
                    key={id}
                    id={`or-${id}`}
                    icon={Hash}
                    title={`#${o.orderNumber || id.slice(0, 8).toUpperCase()}`}
                    subtitle={[
                      o.customer?.name || 'Private Client',
                      o.customer?.email || 'Guest checkout',
                      fmtMoney(o.totalAmount),
                      fmtDate(o.createdAt),
                      hasReturn && 'has return',
                    ].filter(Boolean).join(' · ')}
                    collapsed={collapsed[id] !== false}
                    onToggle={() => toggle(id)}
                    headerRight={<StatusBadge tone={STATUS_TONE[o.status?.toLowerCase()] || 'neutral'} label={o.status?.toUpperCase()} />}
                    footer={
                      <>
                        <button type="button" className="btn btn--sm" onClick={() => setViewOrderId(id)}>
                          <Eye size={14} /> Details
                        </button>
                        {['paid', 'shipped', 'delivered'].includes(o.status) && (
                          <button type="button" className="btn btn--sm" onClick={() => handleOpenReturn(o)}>
                            <RotateCcw size={14} /> Return
                          </button>
                        )}
                        <select
                          className="or-status-select"
                          value=""
                          disabled={statusUpdating === id}
                          onChange={(e) => { if (e.target.value) handleStatusChange(o, e.target.value); }}
                          aria-label="Change order status"
                        >
                          <option value="">Change status…</option>
                          {STATUS_ACTIONS.filter(s => s !== o.status).map(s => (
                            <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>
                          ))}
                        </select>
                        {o.status === 'paid' && !o.trackingNumber && (
                          <>
                            <button type="button" className="btn btn--primary ws-save-btn" onClick={() => { setSelectedOrder(o); setShowTcgDispatch(true); }}>
                              <Truck size={14} /> Ship with TCG
                            </button>
                            <button type="button" className="btn btn--sm" onClick={() => handleOpenFulfill(o)}>
                              <Truck size={14} /> Manual dispatch
                            </button>
                          </>
                        )}
                      </>
                    }
                  >
                    <div className="or-detail">
                      <div className="or-detail__field">
                        <span className="or-detail__label">CUSTOMER</span>
                        <span className="or-detail__value">{o.customer?.name || 'Private Client'}</span>
                        {o.customer?.email && <span className="or-detail__sub">{o.customer.email}</span>}
                      </div>
                      <div className="or-detail__field">
                        <span className="or-detail__label">TOTAL</span>
                        <span className="or-detail__value or-detail__value--mono">{fmtMoney(o.totalAmount)}</span>
                      </div>
                      <div className="or-detail__field">
                        <span className="or-detail__label">ITEMS</span>
                        <span className="or-detail__value">{(o.items || []).length}</span>
                      </div>
                      <div className="or-detail__field">
                        <span className="or-detail__label">PAYMENT</span>
                        <span className="or-detail__value">
                          <CreditCard size={12} style={{ marginRight: 4 }} />
                          {o.paymentStatus || '—'}
                        </span>
                      </div>
                      <div className="or-detail__field">
                        <span className="or-detail__label">TRACKING</span>
                        <span className="or-detail__value or-detail__value--mono">
                          {o.trackingNumber || 'Awaiting fulfilment'}
                        </span>
                      </div>
                      <div className="or-detail__field">
                        <span className="or-detail__label">PLACED</span>
                        <span className="or-detail__value">
                          <Clock size={12} style={{ marginRight: 4 }} />
                          {fmtDate(o.createdAt)}
                        </span>
                      </div>
                    </div>
                  </WorkspaceCard>
                );
              })
            )}
          </div>
        </>
      )}

      {/* ── Fulfill drawer (preserved) ── */}
      <Drawer isOpen={showFulfillDrawer} onClose={() => setShowFulfillDrawer(false)} title="Logistics Dispatch" width={440}>
        <form onSubmit={handleFulfill} className="or-form">
          <FormField label="Courier" required>
            <select
              value={fulfillData.courierKey}
              onChange={e => setFulfillData({ ...fulfillData, courierKey: e.target.value })}
              required
            >
              {COURIERS.map(c => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
          </FormField>
          <FormField label="Tracking Number" required>
            <input
              type="text"
              value={fulfillData.trackingNumber}
              onChange={e => setFulfillData({ ...fulfillData, trackingNumber: e.target.value })}
              required
              placeholder="e.g. TCG-TOCA-8849"
            />
          </FormField>
          <div className="or-drawer-actions">
            <button type="button" className="btn btn--sm" onClick={() => setShowFulfillDrawer(false)}>Cancel</button>
            <button type="submit" className="btn btn--primary ws-save-btn" disabled={submitting}>
              {submitting ? 'Dispatching…' : 'Confirm Shipment'}
            </button>
          </div>
        </form>
      </Drawer>

      {/* ── Returns drawer (preserved) ── */}
      <Drawer isOpen={!!returnOrder} onClose={() => setReturnOrder(null)} title="Process Return" width={560}>
        <p className="or-return-subtitle">
          {returnOrder && `Order #${returnOrder.orderNumber || returnOrder.id.substring(0, 8).toUpperCase()} — ${returnOrder.customer?.name || 'Guest'}`}
        </p>
        <form onSubmit={handleSubmitReturns} className="or-form">
          {returnOrder?.items?.map(item => {
            const remaining = remainingReturnable(item);
            const line = returnLines[item.id] || { quantity: 0, condition: 'GOOD', note: '', action: 'none', refundAmount: '', refundMethod: 'eft', exchangeVariantId: '' };
            return (
              <div key={item.id} className="or-return-line">
                <div className="or-return-line__header">
                  <span>{item.variant?.product?.name} ({item.variant?.size})</span>
                  <span className="or-return-line__remaining">{remaining} of {item.quantity} returnable</span>
                </div>
                {remaining > 0 ? (
                  <>
                    <div className="or-return-line__fields">
                      <input
                        type="number" min="0" max={remaining}
                        value={line.quantity}
                        onChange={e => updateReturnLine(item.id, 'quantity', e.target.value)}
                        placeholder="Qty"
                      />
                      <select value={line.condition} onChange={e => updateReturnLine(item.id, 'condition', e.target.value)}>
                        <option value="GOOD">Good — Restock</option>
                        <option value="DAMAGED">Damaged — Write off</option>
                      </select>
                      <input
                        type="text"
                        value={line.note}
                        onChange={e => updateReturnLine(item.id, 'note', e.target.value)}
                        placeholder="Note (optional)"
                      />
                    </div>
                    {parseInt(line.quantity) > 0 && (
                      <div className="or-return-line__action-row">
                        <select value={line.action} onChange={e => updateReturnLine(item.id, 'action', e.target.value)}>
                          <option value="none">No refund/exchange</option>
                          <option value="refund">Issue refund</option>
                          <option value="exchange">Exchange for different item</option>
                        </select>
                        {line.action === 'refund' && (
                          <>
                            <input
                              type="number" step="0.01" min="0.01"
                              placeholder="Refund amount"
                              value={line.refundAmount}
                              onChange={e => updateReturnLine(item.id, 'refundAmount', e.target.value)}
                            />
                            <select value={line.refundMethod} onChange={e => updateReturnLine(item.id, 'refundMethod', e.target.value)}>
                              <option value="eft">EFT</option>
                              <option value="cash">Cash</option>
                              <option value="store_credit">Store Credit</option>
                            </select>
                          </>
                        )}
                        {line.action === 'exchange' && (
                          <select value={line.exchangeVariantId} onChange={e => updateReturnLine(item.id, 'exchangeVariantId', e.target.value)}>
                            <option value="">Select replacement item…</option>
                            {exchangeVariants.map(v => (
                              <option key={v.variantId} value={v.variantId}>{v.label} ({v.stock} in stock)</option>
                            ))}
                          </select>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="or-return-line__fulfilled">Fully returned already.</p>
                )}
              </div>
            );
          })}
          <div className="or-drawer-actions">
            <button type="button" className="btn btn--sm" onClick={() => setReturnOrder(null)}>Cancel</button>
            <button type="submit" className="btn btn--primary ws-save-btn" disabled={returnSubmitting}>
              {returnSubmitting ? 'Processing…' : 'Record Return'}
            </button>
          </div>
        </form>
      </Drawer>

      <OrderDetailsDrawer
        orderId={viewOrderId}
        onClose={() => setViewOrderId(null)}
        onChanged={fetchOrders}
      />

      <CreateOrderDrawer
        isOpen={showCreateOrder}
        onClose={() => setShowCreateOrder(false)}
        onCreated={fetchOrders}
      />

      <TcgDispatchDrawer
        isOpen={showTcgDispatch}
        order={selectedOrder}
        onClose={() => setShowTcgDispatch(false)}
        onShipped={() => { setShowTcgDispatch(false); fetchOrders(); }}
      />

      <ConfirmDelete
        isOpen={!!cancelTarget}
        title={cancelTarget ? `Cancel order #${cancelTarget.orderNumber || cancelTarget.id.slice(0,8).toUpperCase()}?` : 'Cancel order?'}
        body={<p>This voids the order. Any payment already received will need to be refunded manually.</p>}
        confirmLabel="Cancel order"
        onCancel={() => setCancelTarget(null)}
        onConfirm={confirmCancel}
        busy={cancelling}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .or-kpi-strip {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
          margin-bottom: var(--sp-4, 16px);
        }
        @media (min-width: 640px) {
          .or-kpi-strip { grid-template-columns: repeat(2, 1fr); }
        }
        @media (min-width: 1024px) {
          .or-kpi-strip { grid-template-columns: repeat(4, 1fr); }
        }
        .ws-list-actions--split {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          margin-bottom: var(--sp-3, 12px);
        }
        .ws-list-actions--split > * { flex: 1; justify-content: center; }
        @media (min-width: 640px) {
          .ws-list-actions--split { flex-direction: row; justify-content: flex-end; }
          .ws-list-actions--split > * { flex: 0 0 auto; }
        }

        .or-detail {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
        }
        @media (min-width: 640px) {
          .or-detail { grid-template-columns: repeat(2, 1fr); }
        }
        @media (min-width: 1024px) {
          .or-detail { grid-template-columns: repeat(3, 1fr); }
        }
        .or-detail__field {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 10px 12px;
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          border-radius: var(--r, 10px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
        }
        .or-detail__label {
          font-size: 0.68rem;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: var(--text-muted);
          font-weight: 600;
        }
        .or-detail__value {
          font-size: 0.86rem;
          color: var(--text-primary);
          font-weight: 500;
          display: inline-flex;
          align-items: center;
        }
        .or-detail__value--mono { font-family: var(--f-mono); }
        .or-detail__sub {
          font-size: 0.74rem;
          color: var(--text-muted);
        }

        .or-status-select {
          height: 36px;
          padding: 0 12px;
          background: var(--bg-elevated);
          border: 1px solid var(--border-default);
          border-radius: var(--r);
          color: var(--text-primary);
          font-size: 0.78rem;
          font-family: var(--f-body);
          cursor: pointer;
        }
        @media (min-width: 640px) {
          .or-status-select { max-width: 160px; }
        }

        .or-board {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-4, 16px);
        }
        @media (min-width: 640px) {
          .or-board { grid-template-columns: repeat(2, 1fr); }
        }
        @media (min-width: 1024px) {
          .or-board { grid-template-columns: repeat(4, 1fr); }
        }
        .or-board__col {
          background: var(--bg-elevated, rgba(0,0,0,.2));
          border: 1px solid var(--border-default);
          border-radius: var(--r, 10px);
          display: flex;
          flex-direction: column;
          min-width: 0;
        }
        .or-board__col-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: var(--sp-3, 12px) var(--sp-4, 16px);
          border-bottom: 1px solid var(--border-low);
        }
        .or-board__col-head h4 {
          margin: 0;
          font-size: .78rem;
          text-transform: uppercase;
          letter-spacing: .1em;
          color: var(--text-secondary);
        }
        .or-board__n {
          font-family: var(--f-mono);
          font-size: .72rem;
          color: var(--text-muted);
          background: var(--bg-surface);
          border-radius: var(--r-pill);
          padding: 1px 8px;
        }
        .or-board__col-body {
          padding: var(--sp-3, 12px);
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
        }
        .or-board__tile {
          display: flex;
          flex-direction: column;
          gap: 4px;
          text-align: left;
          padding: var(--sp-3, 12px);
          background: var(--bg-surface);
          border: 1px solid var(--border-low);
          border-radius: var(--r);
          cursor: pointer;
          transition: border-color var(--t-fast, .15s) ease;
        }
        .or-board__tile:hover { border-color: var(--y-base); }
        .or-board__id {
          font-family: var(--f-mono);
          font-size: .72rem;
          color: var(--y-base);
        }
        .or-board__name {
          font-size: .84rem;
          color: var(--text-primary);
        }
        .or-board__meta {
          font-size: .74rem;
          color: var(--text-muted);
        }
        .or-board__empty,
        .or-board__more {
          font-size: .76rem;
          color: var(--text-muted);
          text-align: center;
          padding: var(--sp-2, 8px);
          margin: 0;
        }

        .or-stat-list {
          list-style: none;
          margin: 0;
          padding: 0;
        }
        .or-stat-list li {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: var(--sp-4, 16px);
          padding: var(--sp-3, 12px) 0;
          border-bottom: 1px solid var(--border-low, rgba(253,248,241,.05));
          font-size: .86rem;
          color: var(--text-secondary);
        }
        .or-stat-list li:last-child { border-bottom: 0; }
        .or-stat-list .v {
          font-family: var(--f-mono);
          color: var(--text-primary);
          font-size: .88rem;
        }

        .or-form {
          display: flex;
          flex-direction: column;
          gap: var(--sp-4, 16px);
        }
        .or-drawer-actions {
          display: flex;
          gap: var(--sp-3, 12px);
          justify-content: flex-end;
          flex-wrap: wrap;
          margin-top: var(--sp-3, 12px);
        }

        .or-return-subtitle {
          font-size: 0.82rem;
          color: var(--text-muted);
          margin: 0 0 var(--sp-4, 16px);
        }
        .or-return-line {
          border: 1px solid var(--border-default);
          border-radius: var(--r, 10px);
          padding: 16px;
          margin-bottom: 16px;
          background: var(--bg-elevated, rgba(0,0,0,.2));
        }
        .or-return-line__header {
          display: flex;
          justify-content: space-between;
          font-size: 0.85rem;
          font-weight: 600;
          margin-bottom: 10px;
        }
        .or-return-line__remaining {
          color: var(--text-muted);
          font-weight: 500;
          font-size: 0.75rem;
        }
        .or-return-line__fields {
          display: grid;
          grid-template-columns: 80px 1fr 1fr;
          gap: 10px;
        }
        .or-return-line__action-row {
          display: grid;
          grid-template-columns: 1fr 1fr 1fr;
          gap: 10px;
          margin-top: 10px;
        }
        .or-return-line__fields input,
        .or-return-line__fields select,
        .or-return-line__action-row input,
        .or-return-line__action-row select {
          background: var(--bg-surface);
          border: 1px solid var(--border-default);
          border-radius: var(--r);
          padding: 8px 10px;
          color: var(--text-primary);
          font-size: 0.8rem;
          min-width: 0;
          width: 100%;
        }
        @media (max-width: 480px) {
          .or-return-line__fields { grid-template-columns: 1fr; }
          .or-return-line__action-row { grid-template-columns: 1fr; }
          .or-return-line__header { flex-direction: column; align-items: flex-start; gap: 4px; }
        }
        .or-return-line__fulfilled {
          font-size: 0.75rem;
          color: var(--text-muted);
          font-style: italic;
          margin: 0;
        }
      ` }} />
    </div>
  );
}

export default Orders;
