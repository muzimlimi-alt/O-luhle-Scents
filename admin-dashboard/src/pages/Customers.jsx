import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { DateTime } from 'luxon';
import { adminOpsApi } from '../services/api';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { KpiCard } from '../components/KpiCard';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import {
  Users, Mail, ShoppingBag, Gem, Crown, UserX, Download, User, RefreshCw, MapPin,
} from 'lucide-react';

// Tiers derived from lifetime spend — never stored.
const ATELIER_THRESHOLD = 8000;
const MAISON_THRESHOLD = 2000;
const AT_RISK_DAYS = 180;

function tierFor(spend) {
  if (spend >= ATELIER_THRESHOLD) return 'Atelier';
  if (spend >= MAISON_THRESHOLD) return 'Maison';
  return 'Découverte';
}

const TIER_PILL = { Atelier: 'gold', Maison: 'info', 'Découverte': 'mute' };

const TABS = [
  { id: 'all', label: 'All customers', icon: Users },
  { id: 'atelier', label: 'Atelier', icon: Crown },
  { id: 'maison', label: 'Maison', icon: Gem },
  { id: 'atrisk', label: 'At risk', icon: UserX },
];

export default function Customers() {
  const navigate = useNavigate();
  const { showMessage } = useMessaging();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [collapsed, setCollapsed] = useState({});

  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, 'all');

  const load = async () => {
    setLoading(true);
    try {
      const data = await adminOpsApi.customers.list();
      setCustomers(data);
    } catch (err) {
      console.error('Failed to fetch customers:', err);
      showMessage('error', 'Load Failed', 'Could not load customer list. Please refresh.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const enriched = useMemo(() => customers.map((c) => {
    const spend = c.lifetimeSpend || 0;
    const daysSinceOrder = c.lastOrderAt ? DateTime.now().diff(DateTime.fromISO(c.lastOrderAt), 'days').days : null;
    return {
      ...c,
      tier: tierFor(spend),
      atRisk: daysSinceOrder != null && daysSinceOrder > AT_RISK_DAYS,
      daysSinceOrder,
    };
  }), [customers]);

  const totalCustomers = enriched.length;
  const withOrders = enriched.filter((c) => c.orderCount > 0);
  const repeatRate = withOrders.length > 0 ? (withOrders.filter((c) => c.orderCount >= 2).length / withOrders.length) * 100 : null;
  const avgLifetimeValue = totalCustomers > 0 ? enriched.reduce((s, c) => s + (c.lifetimeSpend || 0), 0) / totalCustomers : 0;
  const atelierCount = enriched.filter((c) => c.tier === 'Atelier').length;
  const maisonCount = enriched.filter((c) => c.tier === 'Maison').length;
  const decouverteCount = enriched.filter((c) => c.tier === 'Découverte').length;
  const atRiskCount = enriched.filter((c) => c.atRisk).length;
  const newThisMonth = enriched.filter((c) => c.createdAt && DateTime.fromISO(c.createdAt) >= DateTime.now().startOf('month')).length;

  const segmentFiltered = enriched.filter((c) => {
    if (activeTab === 'atelier') return c.tier === 'Atelier';
    if (activeTab === 'maison') return c.tier === 'Maison';
    if (activeTab === 'atrisk') return c.atRisk;
    return true;
  });

  const filteredCustomers = segmentFiltered.filter(c =>
    !searchTerm ||
    c.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    c.email?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleExportSegment = () => {
    const headers = ['Name', 'Email', 'City', 'Orders', 'Lifetime Spend', 'Tier', 'Customer Since'];
    const rows = filteredCustomers.map(c => [
      c.name || '', c.email || '', c.city || '', c.orderCount || 0, (c.lifetimeSpend || 0).toFixed(2), c.tier,
      c.createdAt ? new Date(c.createdAt).toISOString() : ''
    ]);
    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `customers_${activeTab}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  const toggle = (id) => setCollapsed(prev => ({ ...prev, [id]: prev[id] === false ? true : false }));

  const fmtDate = (d) => d ? new Date(d).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
  const fmtMoney = (n) => `R ${Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

  const tabsWithDirty = TABS.map(t => ({
    ...t,
    dirty: t.id === 'atrisk' && atRiskCount > 0,
  }));

  return (
    <div className="ws-page">
      {/* ── Hero ── */}
      <div className="ws-hero">
        <div className="ws-hero__ornament">
          <span className="ws-hero__line" />
          <Users size={20} className="ws-hero__icon" />
          <span className="ws-hero__line" />
        </div>
        <span className="ws-hero__eyebrow">Revenue</span>
        <h1 className="ws-hero__title">Customers</h1>
        <p className="ws-hero__subtitle">
          {totalCustomers.toLocaleString()} account{totalCustomers === 1 ? '' : 's'}
          {repeatRate != null && ` · ${repeatRate.toFixed(1)}% return`}
        </p>
        <p className="ws-hero__subtitle ws-hero__subtitle--muted">
          Patrons across the Atelier, Maison and Découverte tiers
        </p>
        <div className="ws-hero__divider" />
      </div>

      {/* ── KPI strip ── */}
      <div className="cu-kpi-strip">
        <KpiCard
          label="Total customers"
          value={totalCustomers.toLocaleString()}
          icon={<Users size={16} />}
          delta={{ direction: 'up', value: `+${newThisMonth} this month` }}
        />
        <KpiCard
          label="Lifetime value"
          value={fmtMoney(avgLifetimeValue)}
          icon={<Gem size={16} />}
          footnote="Average across all accounts"
        />
        <KpiCard
          label="Atelier tier"
          value={`${atelierCount}`}
          icon={<Crown size={16} />}
          footnote={`Spend above ${fmtMoney(ATELIER_THRESHOLD)}`}
        />
        <KpiCard
          label="At risk"
          value={String(atRiskCount)}
          icon={<UserX size={16} />}
          delta={{ direction: atRiskCount > 0 ? 'down' : 'flat', value: `No order in ${AT_RISK_DAYS} days` }}
        />
      </div>

      {/* ── Primary actions ── */}
      <div className="ws-list-actions ws-list-actions--split">
        <button type="button" className="btn btn--sm" onClick={handleExportSegment}>
          <Download size={14} /> Export segment
        </button>
        <button type="button" className="btn btn--primary btn--sm" onClick={() => navigate('/newsletters')}>
          <Mail size={14} /> New campaign
        </button>
      </div>

      {/* ── Tabs ── */}
      <WorkspaceTabs
        tabs={tabsWithDirty}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={scrollRef}
        ariaLabel="Customer segments"
      />

      {/* ── Filter bar ── */}
      <FilterBar
        search={searchTerm}
        onSearchChange={setSearchTerm}
        placeholder="Search by name or email…"
        rightSlot={
          <>
            <span className="cu-count">{filteredCustomers.length} result{filteredCustomers.length === 1 ? '' : 's'}</span>
            <button type="button" className="btn btn--sm" onClick={load} title="Refresh">
              <RefreshCw size={14} />
            </button>
          </>
        }
      />

      {/* ── Card stack ── */}
      <div className="ws-stack">
        {loading && customers.length === 0 ? (
          <LoadingState label="Loading customers…" />
        ) : filteredCustomers.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag size={40} />}
            title={searchTerm ? 'No customers match your search' : 'No customers in this segment'}
            description={searchTerm ? 'Try a different name or email.' : 'Registered storefront accounts will appear here.'}
          />
        ) : (
          filteredCustomers.map(c => {
            const id = c.id;
            return (
              <WorkspaceCard
                key={id}
                id={`cu-${id}`}
                icon={User}
                title={c.name || c.email || 'Unknown'}
                subtitle={[
                  c.email,
                  c.city,
                  `${c.orderCount || 0} order${(c.orderCount || 0) === 1 ? '' : 's'}`,
                  fmtMoney(c.lifetimeSpend),
                ].filter(Boolean).join(' · ')}
                collapsed={collapsed[id] !== false}
                onToggle={() => toggle(id)}
                headerRight={
                  <span className={`cu-pill cu-pill--${TIER_PILL[c.tier]}`}>{c.tier}</span>
                }
              >
                <div className="cu-detail">
                  <div className="cu-detail__avatar" aria-hidden="true">
                    {(c.name || c.email || 'C').charAt(0).toUpperCase()}
                  </div>
                  <div className="cu-meta">
                    <div className="cu-meta__field">
                      <span className="cu-meta__label">EMAIL</span>
                      <span className="cu-meta__value">
                        <Mail size={12} style={{ marginRight: 4 }} />{c.email || '—'}
                      </span>
                    </div>
                    <div className="cu-meta__field">
                      <span className="cu-meta__label">LOCATION</span>
                      <span className="cu-meta__value">
                        <MapPin size={12} style={{ marginRight: 4 }} />{c.city || '—'}
                      </span>
                    </div>
                    <div className="cu-meta__field">
                      <span className="cu-meta__label">ORDERS</span>
                      <span className="cu-meta__value">{c.orderCount || 0}</span>
                    </div>
                    <div className="cu-meta__field">
                      <span className="cu-meta__label">LIFETIME SPEND</span>
                      <span className="cu-meta__value cu-meta__value--mono">{fmtMoney(c.lifetimeSpend)}</span>
                    </div>
                    <div className="cu-meta__field">
                      <span className="cu-meta__label">LAST ORDER</span>
                      <span className="cu-meta__value">
                        {fmtDate(c.lastOrderAt)}
                        {c.atRisk && <span className="cu-meta__flag"> · at risk</span>}
                      </span>
                    </div>
                    <div className="cu-meta__field">
                      <span className="cu-meta__label">CUSTOMER SINCE</span>
                      <span className="cu-meta__value">{fmtDate(c.createdAt)}</span>
                    </div>
                  </div>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      {/* ── Loyalty tier card ── */}
      {totalCustomers > 0 && (
        <div className="ws-stack" style={{ marginTop: 'var(--sp-5, 20px)' }}>
          <WorkspaceCard
            id="cu-loyalty"
            icon={Crown}
            title="Loyalty tiers"
            subtitle="Distribution across lifetime-spend bands"
          >
            <div className="cu-bars">
              {[
                { label: 'Atelier', count: atelierCount },
                { label: 'Maison', count: maisonCount },
                { label: 'Découverte', count: decouverteCount },
              ].map(t => {
                const pct = totalCustomers > 0 ? Math.round((t.count / totalCustomers) * 100) : 0;
                return (
                  <div key={t.label} className="cu-bar-row">
                    <span className="cu-bar-row__lbl">{t.label}</span>
                    <span className="cu-bar-row__track">
                      <span className="cu-bar-row__fill" style={{ width: `${pct}%` }} aria-label={`${pct} percent`} />
                    </span>
                    <span className="cu-bar-row__num">{t.count.toLocaleString()}</span>
                  </div>
                );
              })}
            </div>
            <ul className="cu-stat-list">
              <li>Repeat customers <span className="v">{withOrders.filter((c) => c.orderCount >= 2).length.toLocaleString()}</span></li>
              <li>New this month <span className="v">{newThisMonth.toLocaleString()}</span></li>
              <li>Average lifetime value <span className="v">{fmtMoney(avgLifetimeValue)}</span></li>
            </ul>
          </WorkspaceCard>
        </div>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .cu-kpi-strip {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
          margin-bottom: var(--sp-4, 16px);
        }
        @media (min-width: 640px) {
          .cu-kpi-strip { grid-template-columns: repeat(2, 1fr); }
        }
        @media (min-width: 1024px) {
          .cu-kpi-strip { grid-template-columns: repeat(4, 1fr); }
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
        .cu-count {
          font-family: var(--f-mono);
          font-size: 0.74rem;
          color: var(--text-muted);
          padding: 0 var(--sp-2, 8px);
        }
        .cu-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 11px;
          border-radius: var(--r-pill, 999px);
          font-size: 0.7rem;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          border: 1px solid;
          white-space: nowrap;
          font-weight: 500;
        }
        .cu-pill::before {
          content: "";
          width: 5px; height: 5px; border-radius: 50%;
          background: currentColor;
          flex: none;
        }
        .cu-pill--gold { color: var(--y-base); border-color: rgba(var(--y-rgb, 184,155,106), .45); background: rgba(var(--y-rgb, 184,155,106), .12); }
        .cu-pill--info { color: var(--info, #6ca0b8); border-color: rgba(var(--info-rgb, 108,160,184), .4); background: rgba(var(--info-rgb, 108,160,184), .09); }
        .cu-pill--mute { color: var(--text-muted); border-color: var(--border-default); }

        .cu-detail {
          display: flex;
          gap: var(--sp-4, 16px);
          align-items: flex-start;
        }
        .cu-detail__avatar {
          width: 48px; height: 48px;
          flex: none;
          background: linear-gradient(135deg, var(--y-base), var(--y-dark, #8a6f3a));
          color: #1a1611;
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: 800;
          font-size: 1.1rem;
          font-family: var(--f-display, inherit);
        }
        .cu-meta {
          flex: 1;
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
        }
        @media (min-width: 640px) {
          .cu-meta { grid-template-columns: repeat(2, 1fr); }
        }
        @media (min-width: 1024px) {
          .cu-meta { grid-template-columns: repeat(3, 1fr); }
        }
        .cu-meta__field {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 10px 12px;
          border: 1px solid var(--border-default, rgba(253,248,241,.12));
          border-radius: var(--r, 10px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
        }
        .cu-meta__label {
          font-size: 0.68rem;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: var(--text-muted);
          font-weight: 600;
        }
        .cu-meta__value {
          font-size: 0.86rem;
          color: var(--text-primary);
          font-weight: 500;
          display: inline-flex;
          align-items: center;
        }
        .cu-meta__value--mono { font-family: var(--f-mono); }
        .cu-meta__flag {
          color: var(--danger, #c87564);
          font-weight: 500;
          font-size: 0.78rem;
          margin-left: 4px;
        }

        .cu-bars { display: flex; flex-direction: column; gap: var(--sp-4, 16px); }
        .cu-bar-row {
          display: grid;
          grid-template-columns: 90px 1fr 60px;
          align-items: center;
          gap: var(--sp-4, 16px);
          font-size: .84rem;
        }
        .cu-bar-row__track { height: 8px; background: var(--bg-elevated); border-radius: var(--r-pill); overflow: hidden; }
        .cu-bar-row__fill { display: block; height: 100%; background: linear-gradient(90deg, var(--y-dark), var(--y-base)); border-radius: var(--r-pill); }
        .cu-bar-row__num { text-align: right; font-family: var(--f-mono); font-size: .8rem; color: var(--text-muted); }
        .cu-bar-row__lbl { color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

        .cu-stat-list {
          list-style: none;
          margin: var(--sp-5, 20px) 0 0;
          padding: 0;
        }
        .cu-stat-list li {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: var(--sp-4, 16px);
          padding: var(--sp-3, 12px) 0;
          border-bottom: 1px solid var(--border-low, rgba(253,248,241,.05));
          font-size: .86rem;
          color: var(--text-secondary);
        }
        .cu-stat-list li:last-child { border-bottom: 0; }
        .cu-stat-list .v { font-family: var(--f-mono); color: var(--text-primary); font-size: .88rem; }
      ` }} />
    </div>
  );
}
