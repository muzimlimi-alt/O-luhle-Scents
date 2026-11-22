import { useState, useEffect, useCallback } from 'react';
import { adminOpsApi } from '../services/api';
import { DataTable } from '../components/DataTable';
import { PageHeader } from '../components/PageHeader';
import { StatusBadge } from '../components/StatusBadge';
import { useMessaging } from '../context/MessagingContext';
import { ScrollText, User, Calendar, Activity, ChevronDown, ChevronRight, Search, Filter } from 'lucide-react';

const ENTITY_OPTIONS = [
  'Product', 'Order', 'Category', 'Collection', 'Customer', 'AdminUser',
  'Budget', 'BankAccount', 'BankTransaction', 'CatalogueImport', 'ExtractedProduct',
  'DataRetentionPolicy', 'DataSubjectRequest', 'Expense', 'Invoice', 'NewsletterCampaign',
  'ProductVariant', 'Purchase', 'Quote', 'ShippingMethod', 'Subscriber',
  'Supplier', 'TaxRate', 'Testimonial',
];

function DetailsCell({ details }) {
  const [open, setOpen] = useState(false);
  if (!details || Object.keys(details).length === 0) return <span style={{ color: 'var(--color-text-muted)', fontSize: '0.75rem' }}>—</span>;
  return (
    <div>
      <button
        onClick={() => setOpen(o => !o)}
        style={{ display: 'flex', alignItems: 'center', gap: '4px', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-primary)', fontSize: '0.78rem', padding: 0 }}
      >
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        {open ? 'Hide' : 'Show'}
      </button>
      {open && (
        <pre style={{ marginTop: '4px', fontSize: '0.7rem', background: 'var(--color-surface)', border: '1px solid var(--color-border)', borderRadius: '4px', padding: '6px', maxWidth: '320px', overflow: 'auto', maxHeight: '200px', color: 'var(--color-text)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
          {JSON.stringify(details, null, 2)}
        </pre>
      )}
    </div>
  );
}

export function AuditLogs() {
  const { showMessage } = useMessaging();
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [limit] = useState(50);

  // Filters
  const [actionFilter, setActionFilter] = useState('');
  const [entityFilter, setEntityFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [appliedFilters, setAppliedFilters] = useState({});

  const fetchLogs = useCallback(async (filters, pageNum) => {
    setLoading(true);
    try {
      const params = { page: pageNum, limit, ...filters };
      Object.keys(params).forEach(k => { if (!params[k]) delete params[k]; });
      const data = await adminOpsApi.auditLogs.list(params);
      setLogs(data.logs);
      setTotal(data.total);
    } catch {
      showMessage('error', 'Load Failed', 'Failed to load audit logs. Please refresh.');
      setLogs([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [limit, showMessage]);

  useEffect(() => {
    fetchLogs(appliedFilters, page);
  }, [fetchLogs, appliedFilters, page]);

  function applyFilters() {
    setPage(1);
    setAppliedFilters({ action: actionFilter, entity: entityFilter, from: fromDate, to: toDate });
  }

  function clearFilters() {
    setActionFilter('');
    setEntityFilter('');
    setFromDate('');
    setToDate('');
    setPage(1);
    setAppliedFilters({});
  }

  const totalPages = Math.ceil(total / limit);

  const columns = [
    {
      key: 'adminUser', label: 'Admin', render: (val) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: 'var(--color-surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <User size={12} color="var(--color-primary)" />
          </div>
          <div>
            <p style={{ fontWeight: 600, fontSize: '0.82rem' }}>{val?.name || 'System'}</p>
            {val?.email && <p style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)' }}>{val.email}</p>}
          </div>
        </div>
      )
    },
    {
      key: 'action', label: 'Action', render: (val) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', fontFamily: 'monospace' }}>
          <Activity size={12} color="var(--color-primary)" style={{ flexShrink: 0 }} />
          {val}
        </div>
      )
    },
    {
      key: 'entity', label: 'Entity', render: (val, row) => (
        <div>
          <StatusBadge tone="neutral" label={val || '—'} />
          {row.entityId && (
            <div style={{ fontSize: '0.65rem', color: 'var(--color-text-muted)', marginTop: '2px', fontFamily: 'monospace' }}>
              {row.entityId.slice(0, 8)}…
            </div>
          )}
        </div>
      )
    },
    { key: 'details', label: 'Details', render: (val) => <DetailsCell details={val} /> },
    {
      key: 'createdAt', label: 'Time', render: (val) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.78rem', color: 'var(--color-text-muted)', whiteSpace: 'nowrap' }}>
          <Calendar size={12} /> {new Date(val).toLocaleString()}
        </div>
      )
    },
  ];

  return (
    <div className="audit-logs-page">
      <PageHeader
        icon={<ScrollText size={22} />}
        title="System Audit Logs"
        subtitle={`Every administrative action — who performed it and when. ${total > 0 ? `${total.toLocaleString()} entries.` : ''}`}
      />

      {/* Filter bar */}
      <div className="card" style={{ marginBottom: '16px', padding: '16px' }}>
        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 180px' }}>
            <label style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', display: 'block', marginBottom: '4px' }}>Action contains</label>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-text-muted)' }} />
              <input
                type="text"
                placeholder="e.g. PRODUCT, ORDER…"
                value={actionFilter}
                onChange={e => setActionFilter(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && applyFilters()}
                style={{ width: '100%', paddingLeft: '30px', paddingRight: '8px', paddingTop: '6px', paddingBottom: '6px', border: '1px solid var(--color-border)', borderRadius: '6px', background: 'var(--color-bg)', color: 'var(--color-text)', fontSize: '0.82rem', boxSizing: 'border-box' }}
              />
            </div>
          </div>
          <div style={{ flex: '1 1 160px' }}>
            <label style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', display: 'block', marginBottom: '4px' }}>Entity type</label>
            <select
              value={entityFilter}
              onChange={e => setEntityFilter(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', border: '1px solid var(--color-border)', borderRadius: '6px', background: 'var(--color-bg)', color: 'var(--color-text)', fontSize: '0.82rem' }}
            >
              <option value="">All entities</option>
              {ENTITY_OPTIONS.map(e => <option key={e} value={e}>{e}</option>)}
            </select>
          </div>
          <div style={{ flex: '1 1 140px' }}>
            <label style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', display: 'block', marginBottom: '4px' }}>From date</label>
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', border: '1px solid var(--color-border)', borderRadius: '6px', background: 'var(--color-bg)', color: 'var(--color-text)', fontSize: '0.82rem', boxSizing: 'border-box' }} />
          </div>
          <div style={{ flex: '1 1 140px' }}>
            <label style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', display: 'block', marginBottom: '4px' }}>To date</label>
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)}
              style={{ width: '100%', padding: '6px 8px', border: '1px solid var(--color-border)', borderRadius: '6px', background: 'var(--color-bg)', color: 'var(--color-text)', fontSize: '0.82rem', boxSizing: 'border-box' }} />
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={applyFilters} style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 14px', background: 'var(--color-primary)', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}>
              <Filter size={13} /> Filter
            </button>
            {Object.values(appliedFilters).some(Boolean) && (
              <button onClick={clearFilters} style={{ padding: '7px 14px', background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-border)', borderRadius: '6px', cursor: 'pointer', fontSize: '0.82rem' }}>
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <DataTable
          columns={columns}
          data={logs}
          loading={loading}
          actions={null}
          mobileCardRenderer={(row) => (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 'var(--sp-2)' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '.87rem' }}>{row.adminUser?.name || 'System'}</div>
                  <div style={{ fontSize: '.72rem', color: 'var(--text-muted)' }}>{row.adminUser?.email}</div>
                </div>
                <StatusBadge tone="neutral" label={row.entity} />
              </div>
              <div style={{ fontSize: '.8rem', fontFamily: 'monospace', color: 'var(--text-secondary)', marginBottom: 'var(--sp-2)' }}>{row.action}</div>
              <div style={{ fontSize: '.72rem', color: 'var(--text-muted)', marginBottom: 'var(--sp-1)' }}>{new Date(row.createdAt).toLocaleString()}</div>
              <DetailsCell details={row.details} />
            </div>
          )}
        />

        {/* Pagination */}
        {totalPages > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', borderTop: '1px solid var(--color-border)', fontSize: '0.82rem' }}>
            <span style={{ color: 'var(--color-text-muted)' }}>
              Page {page} of {totalPages} ({total.toLocaleString()} total)
            </span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                disabled={page <= 1}
                onClick={() => setPage(p => p - 1)}
                style={{ padding: '5px 12px', border: '1px solid var(--color-border)', borderRadius: '6px', background: page <= 1 ? 'var(--color-surface)' : 'var(--color-bg)', cursor: page <= 1 ? 'not-allowed' : 'pointer', opacity: page <= 1 ? 0.5 : 1, color: 'var(--color-text)' }}
              >
                Previous
              </button>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(p => p + 1)}
                style={{ padding: '5px 12px', border: '1px solid var(--color-border)', borderRadius: '6px', background: page >= totalPages ? 'var(--color-surface)' : 'var(--color-bg)', cursor: page >= totalPages ? 'not-allowed' : 'pointer', opacity: page >= totalPages ? 0.5 : 1, color: 'var(--color-text)' }}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
