import { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { DateTime } from 'luxon';
import { metricsApi, ordersApi, testimonialsApi } from '../services/api';
import { DataTable } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { StatusBadge } from '../components/StatusBadge';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import { useAppearance } from '../context/AppearanceContext';
import { getChartColors } from '../utils/chartTheme';
import { KpiCard } from '../components/KpiCard';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceFields } from '../components/WorkspaceFields';
import { useHashTab } from '../hooks/useHashTab';
import {
  Wallet,
  ShoppingCart,
  DollarSign,
  Package,
  Zap,
  Mail,
  ListOrdered,
  PieChart,
  Users,
  Plus,
  Download,
  ShoppingBag,
  Star,
  AlertTriangle,
  Ban,
  LayoutDashboard,
  TrendingUp,
  Gauge,
  Activity,
  UserPlus,
  ArrowRight
} from 'lucide-react';
// Phase 5 F5.1 — chart.js + react-chartjs-2 are loaded lazily by
// LazyRevenueChart so they don't ship with the initial Dashboard chunk.
import { LazyRevenueChart, RevenueChartFallback } from '../components/LazyRevenueChart';
// Phase 5 F5.2 — warm the next most-likely routes from Dashboard's
// idle time, so a click on Orders/Products is instant.
import { useRoutePrefetch } from '../hooks/useRoutePrefetch';

const STATUS_TONE = {
  pending: 'neutral',
  paid: 'success',
  shipped: 'info',
  delivered: 'success',
  cancelled: 'error',
};

const PERIOD_OPTIONS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '365', label: 'Last 12 months' },
  { value: 'ytd', label: 'Year to date' },
];

// Workspace tabs — same pattern as Settings: each tab shows its own stack of
// collapsible cards. The active tab is kept in the URL hash (#orders etc.).
const TABS = [
  { id: 'performance', label: 'Performance', icon: TrendingUp },
  { id: 'orders', label: 'Orders & Activity', icon: ShoppingCart },
  { id: 'products', label: 'Products & Stock', icon: Package },
  { id: 'customers', label: 'Customers', icon: Users },
];

function daysForPeriod(period) {
  if (period === 'ytd') {
    const start = new Date(new Date().getFullYear(), 0, 1);
    return Math.max(1, Math.ceil((Date.now() - start.getTime()) / 86400000));
  }
  return Number(period);
}

function greetingWord() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}


// Phase 5 F5.2 — idle-prefetch factories. Staff most-commonly navigate
// from Dashboard → Orders (morning triage) or Dashboard → Products
// (stock edits). Prefetching these during Dashboard's idle time makes
// the first click into either feel instant without delaying anything.
const DASHBOARD_NEXT_ROUTES = [
  () => import('./Orders'),
  () => import('./Products'),
];

export function Dashboard() {
  useRoutePrefetch(DASHBOARD_NEXT_ROUTES);
  const { showMessage } = useMessaging();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS, TABS[0].id);
  const [collapsed, setCollapsed] = useState({});
  const toggle = (id) => setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  const { appearance } = useAppearance();
  // AppearanceProvider applies its <html> classes in a useLayoutEffect, which
  // React guarantees flushes before this component's (passive) useEffect —
  // so by the time this reads getComputedStyle, the tokens are already the
  // ones for the new finish/accent, never a stale prior frame.
  const [chartColors, setChartColors] = useState(getChartColors);
  useEffect(() => {
    setChartColors(getChartColors());
  }, [appearance]);

  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState('30');
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [data, setData] = useState({
    revenue: 0,
    orders: 0,
    customers: 0,
    lowStock: 0,
    outOfStock: 0,
    stockValue: 0,
    predictions: [],
    abandoned: []
  });
  const [recentOrders, setRecentOrders] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [analytics, setAnalytics] = useState(null);

  // Everything except the period-driven analytics call — fetched once.
  useEffect(() => {
    let isMounted = true;

    async function loadCore() {
      try {
        const [metrics, predictions, abandoned, orders, testimonials, analyticsData] = await Promise.all([
          metricsApi.dashboard(),
          metricsApi.predictions(),
          metricsApi.abandoned(),
          ordersApi.list().catch(() => []),
          testimonialsApi.list().catch(() => []),
          metricsApi.analytics(daysForPeriod(period)).catch(() => null),
        ]);

        if (isMounted) {
          setData({
            revenue: metrics.revenue || 0,
            orders: metrics.orders || 0,
            customers: metrics.customers || 0,
            lowStock: metrics.lowStock || 0,
            outOfStock: metrics.outOfStock || 0,
            stockValue: metrics.stockValue || 0,
            predictions: predictions || [],
            abandoned: abandoned || []
          });
          setRecentOrders((orders || []).slice(0, 6));
          setReviews((testimonials || []).slice().sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5));
          setAnalytics(analyticsData);
        }
      } catch {
        showMessage('error', 'Load Failed', 'Dashboard metrics could not be loaded. Please refresh.');
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadCore();
    return () => { isMounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-fetches only the analytics slice when the reporting period changes —
  // the mount effect above already covers the initial period.
  const isFirstPeriodRun = useRef(true);
  useEffect(() => {
    if (isFirstPeriodRun.current) { isFirstPeriodRun.current = false; return undefined; }
    let isMounted = true;
    setAnalyticsLoading(true);
    metricsApi.analytics(daysForPeriod(period))
      .then((d) => { if (isMounted) setAnalytics(d); })
      .catch(() => { if (isMounted) setAnalytics(null); })
      .finally(() => { if (isMounted) setAnalyticsLoading(false); });
    return () => { isMounted = false; };
  }, [period]);

  const handleRecovery = async (orderId) => {
    try {
      await metricsApi.sendRecovery(orderId);
      showMessage('success', 'Recovery Email Sent', 'The customer has been notified about their abandoned cart.');
      setData((prev) => ({ ...prev, abandoned: prev.abandoned.filter((c) => c.id !== orderId) }));
    } catch (err) {
      showMessage('error', 'Send Failed', err.message);
    }
  };

  const handleExport = () => {
    const rows = [['Date', 'Orders', 'Revenue'], ...(analytics?.daily || []).map((d) => [d.date, d.count, d.revenue])];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `toca-overview-${period}.csv`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
  };

  const funnel = analytics?.funnel || [];
  const unfulfilled = funnel.filter((f) => ['pending', 'paid'].includes(f.status)).reduce((s, f) => s + f.count, 0);
  const revenueGrowth = analytics?.revenue?.growth ?? null;
  const daily = analytics?.daily || [];
  const dailyRevenue = daily.map((d) => d.revenue);
  const dailyOrders = daily.map((d) => d.count);
  const dailyAOV = daily.map((d) => (d.count > 0 ? d.revenue / d.count : 0));

  const isAuditor = user?.role?.toLowerCase() === 'auditor';

  const activity = useMemo(() => {
    const orderEvents = recentOrders.map((o) => ({
      id: `order-${o.id}`,
      icon: <ShoppingBag size={14} />,
      time: o.createdAt,
      text: <><b>Order #{o.id.slice(0, 8).toUpperCase()}</b> placed — R{Number(o.totalAmount).toLocaleString()} ({o.customer?.name || o.customer?.email || 'Guest'})</>,
    }));
    const reviewEvents = reviews.map((t) => ({
      id: `review-${t.id}`,
      icon: <Star size={14} />,
      time: t.createdAt,
      text: <><b>New testimonial</b> from {t.name}</>,
    }));
    return [...orderEvents, ...reviewEvents]
      .sort((a, b) => new Date(b.time) - new Date(a.time))
      .slice(0, 8);
  }, [recentOrders, reviews]);

  const revenueChartData = {
    labels: daily.map((d) => d.date),
    datasets: [{
      label: 'Daily Revenue (R)',
      data: dailyRevenue,
      borderColor: chartColors.accent,
      backgroundColor: chartColors.accentMuted,
      fill: true,
      tension: 0.4,
      pointRadius: 4,
      pointHoverRadius: 6,
    }]
  };

  if (loading) return <LoadingState label="Loading dashboard..." />;

  const firstName = (user?.name || 'Administrator').split(' ')[0];
  const periodLabel = (PERIOD_OPTIONS.find((o) => o.value === period)?.label || '').toLowerCase();
  const retention = analytics?.retention;
  const topProducts = analytics?.topProducts || [];

  // Account-conversion funnel — guest shoppers moving from an account prompt
  // through to a created account. Event counts come from customer_events via
  // the analytics endpoint (empty on a pre-migration DB).
  const rf = analytics?.registrationFunnel || {};
  const rfNum = (k) => Number(rf[k] || 0);
  const regShown = rfNum('prompt_shown');
  const regCompleted = rfNum('registration_completed');
  const regStages = [
    { key: 'prompt_shown', label: 'Prompt shown', count: regShown },
    { key: 'cta_clicked', label: 'CTA clicked', count: rfNum('cta_clicked') },
    { key: 'registration_started', label: 'Registration started', count: rfNum('registration_started') },
    { key: 'registration_completed', label: 'Account created', count: regCompleted },
  ];
  const regDenom = Math.max(...regStages.map((s) => s.count), 1);
  const regFunnelStages = regStages.map((s) => ({ ...s, pct: Math.round((s.count / regDenom) * 100) }));
  const regFunnelTotal = regStages.reduce((a, s) => a + s.count, 0)
    + rfNum('account_created_checkout') + rfNum('account_created_post_purchase')
    + rfNum('signed_in') + rfNum('guest_order_claimed') + rfNum('prompt_dismissed');
  const regOverallRate = regShown > 0 ? Math.round((regCompleted / regShown) * 100) : null;

  // Shared collapse wiring for every card on the page — same behaviour as the
  // Settings cards (click the header to fold a card away).
  const cardProps = (id) => ({
    id,
    bodyIdPrefix: 'dash-body',
    collapsed: !!collapsed[id],
    onToggle: () => toggle(id),
  });

  const linkButton = (label, to, primary = true) => (
    <button type="button" className={`btn ${primary ? 'btn--primary' : 'btn--outline'}`} onClick={() => navigate(to)}>
      <span>{label}</span> <ArrowRight size={14} />
    </button>
  );

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={LayoutDashboard}
        eyebrow="Business Overview"
        title="Dashboard"
        sub={`${greetingWord()}, ${firstName}. ${unfulfilled} ${unfulfilled === 1 ? 'order awaits' : 'orders await'} fulfilment.`}
        note={`${DateTime.now().toFormat('cccc, d LLLL yyyy')} · ${data.lowStock > 0
          ? `${data.lowStock} ${data.lowStock === 1 ? 'item is' : 'items are'} below reorder point`
          : 'Stock levels are healthy'}`}
      />

      <div className="ws-list-actions">
        <label className="vh" htmlFor="dash-period">Reporting period</label>
        <select id="dash-period" className="form-input dash-period" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {PERIOD_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
        </select>
        <button type="button" className="btn btn--outline" onClick={handleExport}>
          <Download size={16} /> Export CSV
        </button>
        <button type="button" className="btn btn--primary" onClick={() => navigate('/products')}>
          <Plus size={16} /> New Product
        </button>
      </div>

      <WorkspaceTabs
        tabs={TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Dashboard sections"
        panelIdPrefix="dash-panel"
      />

      <div
        className={`ws-stack${analyticsLoading ? ' dash-loading' : ''}`}
        role="tabpanel"
        id={`dash-panel-${activeTab}`}
        aria-labelledby={`ws-tab-${activeTab}`}
      >
        {/* ── Performance ── */}
        {activeTab === 'performance' && (
          <>
            <WorkspaceCard
              {...cardProps('metrics')}
              icon={Gauge}
              title="Key Metrics"
              subtitle="Revenue, orders, stock and customers at a glance"
            >
              <div className="kpi-grid-responsive">
                <KpiCard
                  label="Net revenue"
                  value={`R ${data.revenue.toLocaleString()}`}
                  icon={<Wallet size={16} />}
                  delta={revenueGrowth === null
                    ? { direction: 'flat', value: '—' }
                    : { direction: revenueGrowth >= 0 ? 'up' : 'down', value: `${Math.abs(revenueGrowth)}%` }
                  }
                  footnote="vs. previous month"
                  sparkline={dailyRevenue}
                />
                <KpiCard
                  label="Orders"
                  value={data.orders.toLocaleString()}
                  icon={<ShoppingCart size={16} />}
                  delta={{ direction: 'flat', value: `${unfulfilled} unfulfilled` }}
                  sparkline={dailyOrders}
                />
                <KpiCard
                  label="Avg. order value"
                  value={`R ${Number(analytics?.revenue?.average || 0).toLocaleString()}`}
                  icon={<DollarSign size={16} />}
                  footnote="Across paid orders"
                  sparkline={dailyAOV}
                  sparkTone="mute"
                />
                <KpiCard
                  label="Stock value"
                  value={`R ${data.stockValue.toLocaleString()}`}
                  icon={<Package size={16} />}
                  delta={{ direction: data.lowStock > 0 ? 'down' : 'flat', value: `${data.lowStock} low · ${data.outOfStock} out` }}
                />
                <KpiCard
                  label="Total customers"
                  value={data.customers.toLocaleString()}
                  icon={<Users size={16} />}
                  footnote="Registered accounts"
                />
                <KpiCard
                  label="Low stock items"
                  value={String(data.lowStock)}
                  icon={<AlertTriangle size={16} />}
                  delta={{ direction: data.lowStock > 0 ? 'down' : 'flat', value: data.lowStock > 0 ? 'At or below reorder level' : 'Inventory healthy' }}
                />
                <KpiCard
                  label="Out of stock"
                  value={String(data.outOfStock)}
                  icon={<Ban size={16} />}
                  delta={{ direction: data.outOfStock > 0 ? 'down' : 'flat', value: 'Available stock at zero' }}
                />
              </div>
            </WorkspaceCard>

            <WorkspaceCard
              {...cardProps('revenue')}
              icon={Wallet}
              title="Revenue Trajectory"
              subtitle="Daily revenue, net of refunds and discounts · ZAR"
              footer={(
                <button type="button" className="btn btn--outline" onClick={handleExport}>
                  <Download size={14} /> Export CSV
                </button>
              )}
            >
              <div className="dash-chart">
                <Suspense fallback={<RevenueChartFallback />}>
                  <LazyRevenueChart
                    key={`${appearance.finish}-${appearance.accent}-${period}`}
                    data={revenueChartData}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      scales: {
                        y: {
                          grid: { color: chartColors.grid },
                          ticks: { color: chartColors.textMuted }
                        },
                        x: {
                          grid: { display: false },
                          ticks: { color: chartColors.textMuted }
                        }
                      },
                      plugins: {
                        legend: {
                          labels: { color: chartColors.heading }
                        }
                      }
                    }}
                  />
                </Suspense>
              </div>
            </WorkspaceCard>

            <WorkspaceCard
              {...cardProps('status')}
              icon={PieChart}
              title="Order Status"
              subtitle="Share of all orders by fulfilment stage"
              headerRight={unfulfilled > 0 ? <StatusBadge tone="warning" label={`${unfulfilled} to fulfil`} /> : null}
              footer={linkButton('View Orders', '/orders')}
            >
              {funnel.length === 0 ? (
                <EmptyState title="No orders yet" description="Order status breakdown will appear here once orders start coming in." />
              ) : (
                <div className="dash-bars">
                  {funnel.map((f) => {
                    const pct = data.orders > 0 ? Math.round((f.count / data.orders) * 100) : 0;
                    return (
                      <div key={f.status} className="dash-bar-row">
                        <span className="dash-bar-label"><StatusBadge tone={STATUS_TONE[f.status] || 'neutral'} label={f.status?.toUpperCase()} /></span>
                        <span className="dash-bar-track"><span className="dash-bar-fill" style={{ width: `${pct}%` }} role="img" aria-label={`${pct} percent`} /></span>
                        <span className="dash-bar-num">{f.count}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </WorkspaceCard>
          </>
        )}

        {/* ── Orders & Activity ── */}
        {activeTab === 'orders' && (
          <>
            <WorkspaceCard
              {...cardProps('recent')}
              icon={ListOrdered}
              title="Recent Orders"
              subtitle="The six most recent orders across all channels"
              footer={linkButton('View All Orders', '/orders')}
            >
              <DataTable
                columns={[
                  { key: 'id', label: 'Order', render: (val) => <span className="dash-mono">#{val.slice(0, 8).toUpperCase()}</span> },
                  { key: 'customer', label: 'Customer', render: (val) => val?.name || val?.email || 'Guest' },
                  { key: 'totalAmount', label: 'Total', render: (val) => `R${Number(val).toLocaleString()}` },
                  { key: 'status', label: 'Status', render: (val) => <StatusBadge tone={STATUS_TONE[val] || 'neutral'} label={val?.toUpperCase()} /> },
                  { key: 'createdAt', label: 'Date', render: (val) => new Date(val).toLocaleDateString() },
                ]}
                data={recentOrders}
                emptyState={<EmptyState title="No orders yet" description="New orders will appear here as they come in." />}
                mobileCardRenderer={(o) => (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--sp-3)', marginBottom: 'var(--sp-3)' }}>
                      <div>
                        <div style={{ fontFamily: 'var(--f-mono)', fontWeight: 600, fontSize: '.9rem', marginBottom: '2px' }}>#{o.id?.slice(0, 8).toUpperCase()}</div>
                        <div style={{ fontSize: '.84rem', color: 'var(--text-primary)' }}>{o.customer?.name || o.customer?.email || 'Guest'}</div>
                      </div>
                      <StatusBadge tone={STATUS_TONE[o.status] || 'neutral'} label={o.status?.toUpperCase()} />
                    </div>
                    <div style={{ display: 'flex', gap: 'var(--sp-5)', fontSize: '.83rem', color: 'var(--text-secondary)' }}>
                      <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>R{Number(o.totalAmount).toLocaleString()}</span>
                      <span style={{ color: 'var(--text-muted)' }}>{new Date(o.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                )}
              />
            </WorkspaceCard>

            {!isAuditor && (
              <WorkspaceCard
                {...cardProps('abandoned')}
                icon={Mail}
                title="Abandoned Cart Recovery"
                subtitle={data.abandoned.length > 0
                  ? `${data.abandoned.length} checkout${data.abandoned.length === 1 ? '' : 's'} you can still recover`
                  : 'Checkouts started but never paid'}
                headerRight={data.abandoned.length > 0 ? <StatusBadge tone="warning" label={`${data.abandoned.length} open`} /> : null}
              >
                <DataTable
                  columns={[
                    { key: 'customer', label: 'Customer', render: (val) => val?.name || val?.email || 'Guest' },
                    { key: 'createdAt', label: 'Abandoned Since', render: (val) => new Date(val).toLocaleString() },
                    { key: 'totalAmount', label: 'Potential Value', render: (val) => `R${Number(val).toLocaleString()}` },
                    { key: 'items', label: 'Items', render: (val) => `${val.length} item${val.length === 1 ? '' : 's'}` },
                  ]}
                  data={data.abandoned}
                  emptyState={<EmptyState title="No abandoned carts" description="Recoverable checkouts will appear here." />}
                  mobileCardRenderer={(order, _cols, actions) => (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--sp-3)', marginBottom: 'var(--sp-3)' }}>
                        <div>
                          <div style={{ fontSize: '.84rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '2px' }}>{order.customer?.name || order.customer?.email || 'Guest'}</div>
                          <div style={{ fontSize: '.72rem', color: 'var(--text-muted)' }}>{new Date(order.createdAt).toLocaleString()}</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 700, fontSize: '.9rem', color: 'var(--text-primary)' }}>R{Number(order.totalAmount).toLocaleString()}</div>
                          <div style={{ fontSize: '.72rem', color: 'var(--text-muted)' }}>{order.items?.length ?? 0} item{order.items?.length === 1 ? '' : 's'}</div>
                        </div>
                      </div>
                      {actions && <div>{actions(order)}</div>}
                    </div>
                  )}
                  actions={(order) => (
                    <button type="button" className="btn btn--primary btn--sm" onClick={() => handleRecovery(order.id)}>
                      <Mail size={14} /> Send Recovery Email
                    </button>
                  )}
                />
              </WorkspaceCard>
            )}

            <WorkspaceCard
              {...cardProps('activity')}
              icon={Activity}
              title="Live Activity"
              subtitle="Latest orders and testimonials, newest first"
              headerRight={<StatusBadge tone="success" label="Live" />}
            >
              {activity.length === 0 ? (
                <EmptyState title="No recent activity" description="Orders and testimonials will appear here as they come in." />
              ) : (
                <ul className="dash-feed">
                  {activity.map((item) => (
                    <li key={item.id}>
                      <span className="dash-feed-icon" aria-hidden="true">{item.icon}</span>
                      <span className="dash-feed-text">{item.text}</span>
                      <time dateTime={item.time}>{DateTime.fromISO(item.time).toRelative()}</time>
                    </li>
                  ))}
                </ul>
              )}
            </WorkspaceCard>
          </>
        )}

        {/* ── Products & Stock ── */}
        {activeTab === 'products' && (
          <>
            <WorkspaceCard
              {...cardProps('bestsellers')}
              icon={ShoppingBag}
              title="Best-Selling Fragrances"
              subtitle="All time, ranked by units sold"
              footer={linkButton('Manage Products', '/products')}
            >
              <DataTable
                columns={[
                  { key: 'name', label: 'Product' },
                  { key: 'sku', label: 'SKU', render: (val) => <span className="dash-mono">{val || '—'}</span> },
                  { key: 'totalUnits', label: 'Units' },
                  { key: 'totalRevenue', label: 'Revenue', render: (val) => `R${Number(val).toLocaleString()}` },
                ]}
                data={topProducts}
                emptyState={<EmptyState title="Not enough sales yet" description="Top products appear once orders start coming in." />}
                mobileCardRenderer={(p) => (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--sp-3)' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '.87rem', color: 'var(--text-primary)' }}>{p.name}</div>
                      <div className="dash-mono" style={{ fontSize: '.74rem', color: 'var(--text-muted)' }}>{p.sku}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontWeight: 700, fontSize: '.9rem', color: 'var(--text-primary)' }}>R{Number(p.totalRevenue).toLocaleString()}</div>
                      <div style={{ fontSize: '.74rem', color: 'var(--text-muted)' }}>{p.totalUnits} units</div>
                    </div>
                  </div>
                )}
              />
            </WorkspaceCard>

            <WorkspaceCard
              {...cardProps('replenish')}
              icon={Zap}
              title="Predictive Replenishment"
              subtitle="Projected stock-outs based on recent sales velocity"
              headerRight={data.predictions.some((p) => p.daysRemaining < 10)
                ? <StatusBadge tone="error" label="Urgent" />
                : null}
              footer={linkButton('Open Inventory', '/inventory')}
            >
              <DataTable
                columns={[
                  { key: 'productName', label: 'Product' },
                  { key: 'size', label: 'Size' },
                  { key: 'daysRemaining', label: 'Stock Left', render: (val) => <StatusBadge tone={val < 10 ? 'error' : 'warning'} label={`${val} days`} /> },
                  { key: 'predictionDate', label: 'Expected Stock-Out', render: (val) => new Date(val).toLocaleDateString() },
                ]}
                data={data.predictions}
                emptyState={<EmptyState title="Not enough data yet" description="Predictions appear once there's enough sales history to model." />}
                mobileCardRenderer={(p) => (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--sp-3)' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '.87rem', color: 'var(--text-primary)' }}>{p.productName} ({p.size})</div>
                      <div style={{ fontSize: '.74rem', color: 'var(--text-muted)' }}>Out of stock around {new Date(p.predictionDate).toLocaleDateString()}</div>
                    </div>
                    <StatusBadge tone={p.daysRemaining < 10 ? 'error' : 'warning'} label={`${p.daysRemaining} days`} />
                  </div>
                )}
              />
            </WorkspaceCard>
          </>
        )}

        {/* ── Customers ── */}
        {activeTab === 'customers' && (
          <>
          <WorkspaceCard
            {...cardProps('retention')}
            icon={Users}
            title="Customer Retention"
            subtitle={`Repeat purchasing over the ${periodLabel}`}
            footer={linkButton('View Customers', '/customers')}
          >
            {retention?.rate == null ? (
              <EmptyState title="Not enough data yet" description="Retention appears once repeat customers start ordering." />
            ) : (
              <>
                <div className="dash-fields-4">
                  <WorkspaceFields items={[
                    { label: 'Repeat purchase rate', value: `${retention.rate}%` },
                    { label: 'Returning customers', value: retention.returning },
                    { label: `Active customers (${period === 'ytd' ? 'YTD' : `${daysForPeriod(period)}d`})`, value: retention.activeCustomers },
                    { label: 'Registered customers', value: data.customers.toLocaleString() },
                  ]} />
                </div>
                <div className="ws-info-box">
                  <Users size={14} />
                  <span>
                    {retention.rate}% of customers who ordered in the {periodLabel} are returning purchasers ({retention.returning} of {retention.activeCustomers}).
                  </span>
                </div>
              </>
            )}
          </WorkspaceCard>

          <WorkspaceCard
            {...cardProps('regfunnel')}
            icon={UserPlus}
            title="Account Conversion"
            subtitle={`Guest to account funnel over the ${periodLabel}`}
            footer={linkButton('View Customers', '/customers')}
          >
            {regFunnelTotal === 0 ? (
              <EmptyState title="No account prompts yet" description="Conversion appears once guests begin seeing the account invitations across the store." />
            ) : (
              <>
                <div className="dash-bars">
                  {regFunnelStages.map((s) => (
                    <div className="dash-bar-row" key={s.key}>
                      <span className="dash-bar-label">{s.label}</span>
                      <span className="dash-bar-track"><span className="dash-bar-fill" style={{ width: `${s.pct}%` }} /></span>
                      <span className="dash-bar-num">{s.count.toLocaleString()}</span>
                    </div>
                  ))}
                </div>
                <div className="dash-fields-4" style={{ marginTop: 'var(--sp-5)' }}>
                  <WorkspaceFields items={[
                    { label: 'Created at checkout', value: rfNum('account_created_checkout').toLocaleString() },
                    { label: 'Created after purchase', value: rfNum('account_created_post_purchase').toLocaleString() },
                    { label: 'Guest orders claimed', value: rfNum('guest_order_claimed').toLocaleString() },
                    { label: 'Sign-ins', value: rfNum('signed_in').toLocaleString() },
                  ]} />
                </div>
                {regOverallRate != null && (
                  <div className="ws-info-box">
                    <UserPlus size={14} />
                    <span>
                      {regOverallRate}% of guests who saw an account invitation went on to create an account
                      ({regCompleted.toLocaleString()} of {regShown.toLocaleString()}).
                    </span>
                  </div>
                )}
              </>
            )}
          </WorkspaceCard>
          </>
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .vh {
          position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
          overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0;
        }

        /* Period picker sits in the page action row beside the buttons. */
        .dash-period { min-height: 44px; }
        @media (min-width: 640px) {
          .dash-period { width: auto; min-width: 180px; min-height: 40px; height: 40px; }
        }

        .dash-loading { opacity: .55; pointer-events: none; transition: opacity var(--t-fast) var(--ease); }

        .dash-chart { position: relative; height: 280px; }
        @media (max-width: 480px) { .dash-chart { height: 220px; } }

        .dash-mono { font-family: var(--f-mono); font-size: .8rem; }

        .dash-bars { display: flex; flex-direction: column; gap: var(--sp-4); }
        .dash-bar-row { display: grid; grid-template-columns: 130px 1fr 50px; align-items: center; gap: var(--sp-4); font-size: .84rem; }
        .dash-bar-track { height: 8px; background: var(--bg-elevated); border-radius: var(--r-pill); overflow: hidden; }
        .dash-bar-fill { display: block; height: 100%; background: linear-gradient(90deg, var(--y-dark), var(--y-base)); border-radius: var(--r-pill); }
        .dash-bar-num { text-align: right; font-family: var(--f-mono); font-size: .8rem; color: var(--text-muted); }
        .dash-bar-label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        @media (max-width: 480px) { .dash-bar-row { grid-template-columns: 100px 1fr 36px; gap: var(--sp-3); } }

        .dash-feed { list-style: none; margin: 0; padding: 0; }
        .dash-feed li { display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-3) 0; border-bottom: 1px solid var(--border-low); }
        .dash-feed li:first-child { padding-top: 0; }
        .dash-feed li:last-child { border-bottom: 0; padding-bottom: 0; }
        .dash-feed-icon { width: 32px; height: 32px; flex: none; display: grid; place-items: center; border-radius: 50%; background: rgba(var(--y-rgb), .08); color: var(--y-base); }
        .dash-feed-text { flex: 1; min-width: 0; font-size: .86rem; color: var(--text-secondary); line-height: 1.45; }
        .dash-feed-text b { color: var(--text-primary); font-weight: 500; }
        .dash-feed time { font-family: var(--f-mono); font-size: .7rem; color: var(--text-muted); white-space: nowrap; }

        @media (min-width: 1024px) {
          .dash-fields-4 .ws-fields { grid-template-columns: repeat(4, minmax(0, 1fr)); }
        }
      `}} />
    </div>
  );
}
