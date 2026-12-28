import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminOpsApi } from '../services/api';
import { DataTable } from '../components/DataTable';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceFields } from '../components/WorkspaceFields';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import {
  FileBarChart, Download, Loader2, Boxes, AlertTriangle, TrendingDown,
  Wallet, Layers, Info, ArrowRight, ListOrdered,
} from 'lucide-react';

const FINANCE_PERIODS = [
  { value: '7d', label: 'Last 7 Days' },
  { value: '30d', label: 'Last 30 Days' },
  { value: '90d', label: 'Last 90 Days' },
  { value: '365d', label: 'Last 12 Months' },
  { value: 'all', label: 'All Time' },
];

// Workspace tabs — same pattern as Settings. Finance and Categories follow
// the reporting period; Inventory is a live snapshot; Monthly Report builds
// the downloadable executive PDF.
const TABS = [
  { id: 'finance', label: 'Finance & Margin', icon: Wallet },
  { id: 'categories', label: 'Categories', icon: Layers },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'monthly', label: 'Monthly Report', icon: FileBarChart },
];

const rand = (v) => `R${Number(v).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

export function Reports() {
  const { showMessage } = useMessaging();
  const navigate = useNavigate();
  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS, TABS[0].id);
  const [collapsed, setCollapsed] = useState({});
  const toggle = (id) => setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));

  const [loading, setLoading] = useState(false);
  const [monthOffset, setMonthOffset] = useState(1);
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [financePeriod, setFinancePeriod] = useState('30d');
  const [finance, setFinance] = useState(null);
  const [financeLoading, setFinanceLoading] = useState(true);
  const [categoryRevenue, setCategoryRevenue] = useState(null);
  const [categoryRevenueLoading, setCategoryRevenueLoading] = useState(true);

  useEffect(() => {
    adminOpsApi.reports.inventorySummary()
      .then(setSummary)
      .catch(() => showMessage('error', 'Load Failed', 'Inventory summary could not be loaded.'))
      .finally(() => setSummaryLoading(false));
  }, []);

  useEffect(() => {
    setFinanceLoading(true);
    adminOpsApi.reports.financeSummary(financePeriod)
      .then(setFinance)
      .catch(() => showMessage('error', 'Load Failed', 'Finance summary could not be loaded.'))
      .finally(() => setFinanceLoading(false));
  }, [financePeriod]);

  useEffect(() => {
    setCategoryRevenueLoading(true);
    adminOpsApi.reports.revenueByCategory(financePeriod)
      .then(setCategoryRevenue)
      .catch(() => showMessage('error', 'Load Failed', 'Category revenue could not be loaded.'))
      .finally(() => setCategoryRevenueLoading(false));
  }, [financePeriod]);

  const handleGenerate = async () => {
    setLoading(true);
    try {
      const response = await adminOpsApi.reports.generate(monthOffset);
      const url = window.URL.createObjectURL(new Blob([response]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `TOCA_Executive_Report_Month_${monthOffset}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      showMessage('error', 'Report Generation Failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  const cardProps = (id) => ({
    id,
    bodyIdPrefix: 'reports-body',
    collapsed: !!collapsed[id],
    onToggle: () => toggle(id),
  });

  const periodLabel = (FINANCE_PERIODS.find((p) => p.value === financePeriod)?.label || '').toLowerCase();
  const lowStockItems = summary?.lowStockItems || [];
  const slowMoving = summary?.slowMoving || [];
  const skus = (n) => `${n} SKU${n === 1 ? '' : 's'}`;

  // Period picker — only on the two tabs it drives (Finance, Categories),
  // right-aligned at the top of the tab panel.
  const periodPicker = (
    <div className="ws-list-actions rep-actions">
      <label className="vh" htmlFor="rep-period">Reporting period</label>
      <select id="rep-period" className="form-input rep-period" value={financePeriod} onChange={(e) => setFinancePeriod(e.target.value)}>
        {FINANCE_PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
      </select>
    </div>
  );

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={FileBarChart}
        eyebrow="Business Overview"
        title="Reports"
        sub="Financial and inventory intelligence for the business."
        note="Finance and category figures follow the reporting period. Inventory is a live snapshot."
      />

      <WorkspaceTabs
        tabs={TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Report categories"
        panelIdPrefix="reports-panel"
      />

      <div
        className="ws-stack"
        role="tabpanel"
        id={`reports-panel-${activeTab}`}
        aria-labelledby={`ws-tab-${activeTab}`}
      >
        {/* ── Finance & Margin ── */}
        {activeTab === 'finance' && (
          <>
            {periodPicker}
            <WorkspaceCard
              {...cardProps('finance')}
              icon={Wallet}
              title="Finance & Margin"
              subtitle={`Revenue, cost of goods and gross margin · ${periodLabel}`}
              headerRight={finance && !financeLoading
                ? <StatusBadge tone={finance.grossProfit >= 0 ? 'success' : 'error'} label={`${finance.marginPercent.toFixed(1)}% margin`} />
                : null}
            >
              {financeLoading ? (
                <LoadingState label="Calculating margin..." />
              ) : finance ? (
                <>
                  <WorkspaceFields items={[
                    { label: 'Revenue', value: rand(finance.revenue) },
                    { label: 'Cost of goods sold', value: rand(finance.cogs) },
                    {
                      label: 'Gross profit',
                      value: <span style={{ color: finance.grossProfit >= 0 ? 'var(--success)' : 'var(--color-error-text)' }}>{rand(finance.grossProfit)}</span>,
                    },
                    { label: 'Gross margin', value: `${finance.marginPercent.toFixed(1)}%` },
                    { label: 'Allocated overhead / unit', value: `R${(finance.allocatedOverheadPerUnit || 0).toFixed(2)}` },
                    { label: 'Cost data coverage', value: `${finance.costCoveragePercent.toFixed(0)}% of line items` },
                  ]} />

                  {finance.costCoveragePercent < 100 && (
                    <div className="ws-info-box ws-info-box--warn">
                      <AlertTriangle size={14} />
                      <span>
                        Cost data covers {finance.costCoveragePercent.toFixed(0)}% of line items in this period ({finance.itemsWithCostData} of {finance.itemsTotal}).
                        Orders placed before cost snapshotting was introduced don't carry a cost record, so margin is calculated only from items that have one — it understates true profit if coverage is well below 100%.
                      </span>
                    </div>
                  )}

                  <div className="ws-info-box">
                    <Info size={14} />
                    <span>
                      "True Cost" adds packaging + labelling to purchase cost (COGS). It does not include Allocated Overhead / Unit (courier + marketing spend), which is a period-wide estimate, not attributed to a specific product.
                    </span>
                  </div>
                </>
              ) : (
                <EmptyState title="Finance summary unavailable" description="The finance figures could not be loaded. Try refreshing the page." />
              )}
            </WorkspaceCard>

            <WorkspaceCard
              {...cardProps('profitability')}
              icon={ListOrdered}
              title="Product Profitability"
              subtitle={`Top-selling products with cost and true-cost margins · ${periodLabel}`}
            >
              {financeLoading ? (
                <LoadingState label="Loading products..." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'productName', label: 'Product' },
                    { key: 'unitsSold', label: 'Units' },
                    { key: 'revenue', label: 'Revenue', render: (val) => rand(val) },
                    { key: 'cogs', label: 'COGS', render: (val) => val != null ? rand(val) : '—' },
                    { key: 'grossProfit', label: 'Gross Profit', render: (val) => val != null ? rand(val) : '—' },
                    { key: 'marginPercent', label: 'Margin', render: (val) => val != null ? `${val.toFixed(1)}%` : '—' },
                    { key: 'trueCost', label: 'True Cost', render: (val) => val != null ? rand(val) : '—' },
                    { key: 'trueCostMarginPercent', label: 'True Margin', render: (val) => val != null ? `${val.toFixed(1)}%` : '—' },
                  ]}
                  data={finance?.topProducts || []}
                  emptyState={<EmptyState title="No sales in this period" description="Products appear here once orders are placed in the selected period." />}
                  mobileCardRenderer={(row) => (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--sp-2)' }}>
                        <span style={{ fontWeight: 600 }}>{row.productName}</span>
                        <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{rand(row.revenue)}</span>
                      </div>
                      <div style={{ fontSize: '.78rem', color: 'var(--text-secondary)', display: 'flex', gap: 'var(--sp-3)', flexWrap: 'wrap' }}>
                        <span>{row.unitsSold} units</span>
                        {row.marginPercent != null && <span>Margin: {row.marginPercent.toFixed(1)}%</span>}
                        {row.grossProfit != null && <span>GP: {rand(row.grossProfit)}</span>}
                      </div>
                    </div>
                  )}
                />
              )}
            </WorkspaceCard>
          </>
        )}

        {/* ── Categories ── */}
        {activeTab === 'categories' && (
          <>
            {periodPicker}
            <WorkspaceCard
              {...cardProps('category')}
              icon={Layers}
              title="Revenue by Category"
              subtitle={`Share of revenue per category · ${periodLabel}`}
            >
              {categoryRevenueLoading ? (
                <LoadingState label="Aggregating by category..." />
              ) : categoryRevenue?.categories?.length > 0 ? (
                <>
                  <div className="rep-bars">
                    {categoryRevenue.categories.map((cat) => (
                      <div key={cat.slug} className="rep-bar-row">
                        <div className="rep-bar-head">
                          <span className="rep-bar-name">{cat.name}</span>
                          <span className="rep-bar-value">
                            {rand(cat.revenue)}
                            <span className="rep-bar-share"> · {cat.revenueShare.toFixed(1)}%</span>
                          </span>
                        </div>
                        <div className="rep-bar-track">
                          <div className="rep-bar-fill" style={{ width: `${Math.max(2, cat.revenueShare)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="ws-info-box">
                    <Info size={14} />
                    <span>Revenue is attributed by each product's current category. Products reclassified after the sale show up under the new category.</span>
                  </div>
                </>
              ) : (
                <EmptyState title="No revenue in this period yet" description="Category totals appear once orders are placed in the selected period." />
              )}
            </WorkspaceCard>

            <WorkspaceCard
              {...cardProps('category-table')}
              icon={ListOrdered}
              title="Category Breakdown"
              subtitle="Products, orders, units and margin for each category"
            >
              {categoryRevenueLoading ? (
                <LoadingState label="Aggregating by category..." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'name', label: 'Category' },
                    { key: 'productCount', label: 'Products' },
                    { key: 'orderCount', label: 'Orders' },
                    { key: 'unitsSold', label: 'Units' },
                    { key: 'revenue', label: 'Revenue', render: (v) => rand(v) },
                    { key: 'cogs', label: 'COGS', render: (v) => v != null ? rand(v) : '—' },
                    { key: 'grossProfit', label: 'Gross Profit', render: (v) => v != null ? rand(v) : '—' },
                    { key: 'marginPercent', label: 'Margin', render: (v) => v != null ? `${v.toFixed(1)}%` : '—' },
                    { key: 'revenueShare', label: 'Share', render: (v) => `${v.toFixed(1)}%` },
                  ]}
                  data={categoryRevenue?.categories || []}
                  emptyState={<EmptyState title="No categories to show" description="Category rows appear once orders are placed in the selected period." />}
                  mobileCardRenderer={(row) => (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--sp-2)' }}>
                        <span style={{ fontWeight: 600 }}>{row.name}</span>
                        <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{rand(row.revenue)}</span>
                      </div>
                      <div style={{ fontSize: '.78rem', color: 'var(--text-secondary)', display: 'flex', gap: 'var(--sp-3)', flexWrap: 'wrap' }}>
                        <span>{row.productCount} products</span>
                        <span>{row.unitsSold} units</span>
                        {row.marginPercent != null && <span>Margin: {row.marginPercent.toFixed(1)}%</span>}
                        <span>{row.revenueShare.toFixed(1)}% share</span>
                      </div>
                    </div>
                  )}
                />
              )}
            </WorkspaceCard>
          </>
        )}

        {/* ── Inventory ── */}
        {activeTab === 'inventory' && (
          <>
            <WorkspaceCard
              {...cardProps('inventory')}
              icon={Boxes}
              title="Inventory Health"
              subtitle="Live snapshot of stock on hand and on order"
              headerRight={summary && (summary.lowStockCount > 0 || summary.outOfStockCount > 0)
                ? <StatusBadge tone="error" label="Needs attention" />
                : summary ? <StatusBadge tone="success" label="Healthy" /> : null}
              footer={(
                <button type="button" className="btn btn--primary" onClick={() => navigate('/inventory')}>
                  <span>Open Inventory</span> <ArrowRight size={14} />
                </button>
              )}
            >
              {summaryLoading ? (
                <LoadingState label="Loading inventory snapshot..." />
              ) : summary ? (
                <WorkspaceFields items={[
                  { label: 'Stock on hand', value: `${summary.stockOnHand.toLocaleString()} units` },
                  { label: 'Stock value', value: `R${summary.stockValue.toLocaleString()}` },
                  {
                    label: 'Incoming',
                    value: <span style={{ color: summary.incomingStock > 0 ? 'var(--success)' : undefined }}>{(summary.incomingStock || 0).toLocaleString()} units</span>,
                  },
                  {
                    label: 'Low stock',
                    value: <span style={{ color: summary.lowStockCount > 0 ? 'var(--color-error-text)' : undefined }}>{skus(summary.lowStockCount)}</span>,
                  },
                  {
                    label: 'Out of stock',
                    value: <span style={{ color: summary.outOfStockCount > 0 ? 'var(--color-error-text)' : undefined }}>{skus(summary.outOfStockCount)}</span>,
                  },
                  { label: 'Slow moving', value: skus(slowMoving.length) },
                ]} />
              ) : (
                <EmptyState title="Inventory snapshot unavailable" description="The inventory figures could not be loaded. Try refreshing the page." />
              )}
            </WorkspaceCard>

            <WorkspaceCard
              {...cardProps('low-stock')}
              icon={AlertTriangle}
              iconColor="var(--color-error-text, #c0392b)"
              title="Low Stock Report"
              subtitle="Variants at or below their reorder level"
              headerRight={lowStockItems.length > 0 ? <StatusBadge tone="error" label={skus(lowStockItems.length)} /> : null}
            >
              {summaryLoading ? (
                <LoadingState label="Loading low stock..." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'productName', label: 'Product', render: (val, row) => `${val} (${row.size})` },
                    { key: 'supplier', label: 'Supplier', render: (val) => val || 'In-House' },
                    { key: 'available', label: 'Available / Reorder', render: (val, row) => <span className="rep-strong">{val} / {row.lowStockThreshold}</span> },
                    { key: 'incoming', label: 'Incoming', render: (val) => (val > 0 ? `+${val}` : '—') },
                  ]}
                  data={lowStockItems}
                  emptyState={<EmptyState title="No low stock" description="Every variant is above its reorder level." />}
                  mobileCardRenderer={(item) => (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--sp-3)' }}>
                      <div>
                        <div style={{ fontWeight: 600, fontSize: '.87rem', color: 'var(--text-primary)' }}>{item.productName} ({item.size})</div>
                        <div style={{ fontSize: '.74rem', color: 'var(--text-muted)' }}>{item.supplier || 'In-House'}{item.incoming > 0 ? ` · +${item.incoming} incoming` : ''}</div>
                      </div>
                      <span className="rep-strong">{item.available} / {item.lowStockThreshold}</span>
                    </div>
                  )}
                />
              )}
            </WorkspaceCard>

            <WorkspaceCard
              {...cardProps('slow-moving')}
              icon={TrendingDown}
              title="Slow Moving Products"
              subtitle="In-stock variants with zero sales in the last 60 days"
              headerRight={slowMoving.length > 0 ? <StatusBadge tone="neutral" label={skus(slowMoving.length)} /> : null}
            >
              {summaryLoading ? (
                <LoadingState label="Loading slow movers..." />
              ) : (
                <DataTable
                  columns={[
                    { key: 'productName', label: 'Product', render: (val, row) => `${val} (${row.size})` },
                    { key: 'quantity', label: 'On Hand', render: (val) => <span className="rep-strong">{val} units</span> },
                  ]}
                  data={slowMoving}
                  emptyState={<EmptyState title="Nothing slow moving" description="Every in-stock variant has sold in the last 60 days." />}
                  mobileCardRenderer={(item) => (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--sp-3)' }}>
                      <span style={{ fontWeight: 600, fontSize: '.87rem', color: 'var(--text-primary)' }}>{item.productName} ({item.size})</span>
                      <span className="rep-strong">{item.quantity} on hand</span>
                    </div>
                  )}
                />
              )}
            </WorkspaceCard>
          </>
        )}

        {/* ── Monthly Report ── */}
        {activeTab === 'monthly' && (
          <WorkspaceCard
            {...cardProps('monthly')}
            icon={FileBarChart}
            title="Monthly Performance Report"
            subtitle="Downloadable executive PDF for a previous month"
            footer={(
              <button
                type="button"
                className="btn btn--primary ws-save-btn"
                disabled={loading}
                onClick={handleGenerate}
              >
                {loading ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
                <span>{loading ? 'Generating…' : 'Download PDF Report'}</span>
              </button>
            )}
          >
            <p className="ws-card-lede">
              Generate a high-fidelity executive report containing revenue analytics, best-selling fragrance variants, and customer acquisition metrics for any previous month.
            </p>
            <FormField label="Report month" hint="The report covers the whole calendar month you pick.">
              <select value={monthOffset} onChange={(e) => setMonthOffset(parseInt(e.target.value, 10))}>
                <option value={1}>Last Month</option>
                <option value={2}>2 Months Ago</option>
                <option value={3}>3 Months Ago</option>
              </select>
            </FormField>
          </WorkspaceCard>
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .vh {
          position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
          overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0;
        }
        .rep-actions { margin-bottom: 0; }
        .rep-period { min-height: 44px; }
        @media (min-width: 640px) {
          .rep-period { width: auto; min-width: 180px; min-height: 40px; height: 40px; }
        }
        .rep-strong { font-weight: 700; color: var(--y-base); font-variant-numeric: tabular-nums; white-space: nowrap; }

        .rep-bars { display: flex; flex-direction: column; gap: 12px; margin-bottom: var(--sp-2); }
        .rep-bar-row { display: flex; flex-direction: column; gap: 6px; }
        .rep-bar-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
        .rep-bar-name { font-size: 0.85rem; font-weight: 500; color: var(--text-primary); }
        .rep-bar-value { font-size: 0.8rem; font-variant-numeric: tabular-nums; font-weight: 700; color: var(--y-base); white-space: nowrap; }
        .rep-bar-share { font-weight: 400; color: var(--text-muted); font-size: 0.72rem; }
        .rep-bar-track { height: 8px; background: var(--bg-elevated); border-radius: 4px; overflow: hidden; }
        .rep-bar-fill { height: 100%; background: linear-gradient(90deg, var(--y-dark, var(--y-base)), var(--y-base)); border-radius: 4px; transition: width 240ms ease; }

        @media (max-width: 480px) {
          .rep-bar-head { flex-wrap: wrap; }
        }
      `}} />
    </div>
  );
}
