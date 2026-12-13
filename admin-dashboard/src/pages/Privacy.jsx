import { useState, useEffect, useCallback } from 'react';
import { adminPrivacyApi } from '../services/api';
import { DataTable } from '../components/DataTable';
import { StatusBadge } from '../components/StatusBadge';
import { Modal } from '../components/Modal';
import { LoadingState } from '../components/LoadingState';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useHashTab } from '../hooks/useHashTab';
import {
  Lock,
  Inbox,
  ShieldAlert,
  UserX,
  Clock,
  CheckSquare,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useMessaging } from '../context/MessagingContext';

// ─── Partial conversion rationale ───────────────────────────────────────────
// Privacy is three distinct surfaces glued into one page: a read-only
// requests queue, a read-only consent-stats table, and an editable
// retention-policy table. Only the retention table has writeable fields,
// and those changes have POPIA lifecycle consequences, so edits are kept
// behind a confirmation modal (existing design) with an added explicit
// acknowledgement checkbox — not an in-line per-section Save. The workspace
// pattern contributes: hero + three tabs to split the three surfaces so
// admins land on exactly the one they need. KPI tiles stay above the tabs
// as a glance-only dashboard row that applies to every tab.
//
// Preserved verbatim:
//   - adminPrivacyApi.requests.resolve and retentionPolicies.update
//   - isAdminRole permission check on retention Edit button
//   - The retention modal (now gated by an "I understand" checkbox before
//     Save activates)
//   - All table and modal content

const STATUS_TONE = {
  submitted: 'warning',
  in_review: 'info',
  approved: 'success',
  rejected: 'error',
  completed: 'neutral',
};

const TYPE_LABEL = {
  access: 'Access',
  correction: 'Correction',
  deletion: 'Deletion',
  objection: 'Objection',
  portability: 'Portability',
};

const PURPOSE_LABEL = {
  marketing_email: 'Marketing email',
  cookie_analytics: 'Analytics cookies',
  cookie_marketing: 'Marketing cookies',
  cookie_preferences: 'Preference cookies',
  testimonial_display: 'Testimonial display',
};

const TABS = [
  { id: 'requests',  label: 'Requests',  icon: Inbox },
  { id: 'consent',   label: 'Consent',   icon: CheckSquare },
  { id: 'retention', label: 'Retention', icon: Clock },
];

export function Privacy() {
  const { user } = useAuth();
  const { showMessage } = useMessaging();
  const isAdminRole = user?.role?.toLowerCase() === 'admin';

  const [summary, setSummary] = useState(null);
  const [requests, setRequests] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [consentStats, setConsentStats] = useState(null);
  const [retentionPolicies, setRetentionPolicies] = useState([]);
  const [loading, setLoading] = useState(true);

  const [resolveTarget, setResolveTarget] = useState(null);
  const [resolveStatus, setResolveStatus] = useState('in_review');
  const [resolveNotes, setResolveNotes] = useState('');
  const [editPolicy, setEditPolicy] = useState(null);

  const [activeTabId, setActiveTabId, tabsScrollRef] = useHashTab(TABS);

  const loadAll = useCallback(async () => {
    try {
      const [summaryData, requestsData, statsData, policiesData] = await Promise.all([
        adminPrivacyApi.summary(),
        adminPrivacyApi.requests.list(statusFilter ? { status: statusFilter } : {}),
        adminPrivacyApi.consentStats(),
        adminPrivacyApi.retentionPolicies.list(),
      ]);
      setSummary(summaryData);
      setRequests(requestsData);
      setConsentStats(statsData);
      setRetentionPolicies(policiesData);
    } catch (err) {
      console.error('Privacy module failed to load:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load privacy data. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  useEffect(() => { loadAll(); }, [loadAll]);

  function openResolve(request) {
    setResolveTarget(request);
    setResolveStatus(request.status === 'submitted' ? 'in_review' : request.status);
    setResolveNotes(request.resolutionNotes || '');
  }

  async function submitResolve() {
    try {
      await adminPrivacyApi.requests.resolve(resolveTarget.id, {
        status: resolveStatus,
        resolutionNotes: resolveNotes,
      });
      showMessage('success', 'Request Resolved', `DSR marked as ${resolveStatus}.`);
      setResolveTarget(null);
      loadAll();
    } catch (err) {
      showMessage('error', 'Resolve Failed', err.message);
    }
  }

  async function saveRetentionPolicy(policy, retentionDays, autoDelete) {
    try {
      await adminPrivacyApi.retentionPolicies.update(policy.category, { retentionDays, autoDelete });
      showMessage('success', 'Retention Policy Saved', `${policy.category} retention updated to ${retentionDays} days.`);
      setEditPolicy(null);
      loadAll();
    } catch (err) {
      showMessage('error', 'Save Failed', err.message);
    }
  }

  if (loading) return <LoadingState label="Loading Privacy & POPIA module..." />;

  const requestColumns = [
    {
      key: 'customer', label: 'Customer', render: (val) => (
        <div>
          <p style={{ fontWeight: 600 }}>{val?.name || 'Unknown'}</p>
          <p style={{ fontSize: '0.7rem', color: 'var(--color-text-muted)' }}>{val?.email}</p>
        </div>
      ),
    },
    { key: 'type', label: 'Request Type', render: (val) => TYPE_LABEL[val] || val },
    {
      key: 'status', label: 'Status', render: (val) => (
        <StatusBadge tone={STATUS_TONE[val] || 'neutral'} label={val.replace('_', ' ')} />
      ),
    },
    { key: 'requestedAt', label: 'Submitted', render: (val) => new Date(val).toLocaleDateString() },
    {
      key: 'details', label: 'Details', render: (val) => (
        <span style={{ color: 'var(--color-text-muted)', fontSize: '0.8rem' }}>
          {val ? (val.length > 60 ? val.slice(0, 60) + '…' : val) : '—'}
        </span>
      ),
    },
  ];

  // KPI cards sit above the tab strip — they're a dashboard-style roll-up
  // that applies to the module as a whole, not any individual tab.
  const kpis = (
    <div className="privacy-kpi-grid">
      <div className="kpi-card">
        <div className="kpi-header">
          <span className="kpi-label">Open Requests</span>
          <div className="kpi-icon-wrap icon--revenue"><Inbox size={20} /></div>
        </div>
        <h3 className="kpi-value">{summary?.openRequests ?? 0}</h3>
        <p className="kpi-subtext">Submitted or in review</p>
      </div>
      <div className="kpi-card">
        <div className="kpi-header">
          <span className="kpi-label">Deletion Requests Pending</span>
          <div className="kpi-icon-wrap icon--revenue"><UserX size={20} /></div>
        </div>
        <h3 className="kpi-value">{summary?.openRequestsByType?.find((r) => r.type === 'deletion')?.count ?? 0}</h3>
        <p className="kpi-subtext">Awaiting Administrator approval</p>
      </div>
      <div className="kpi-card">
        <div className="kpi-header">
          <span className="kpi-label">Marketing Opt-Outs (30d)</span>
          <div className="kpi-icon-wrap icon--revenue"><ShieldAlert size={20} /></div>
        </div>
        <h3 className="kpi-value">{summary?.recentConsentRevocations ?? 0}</h3>
        <p className="kpi-subtext">Consent revocations, any purpose</p>
      </div>
      <div className="kpi-card">
        <div className="kpi-header">
          <span className="kpi-label">Retention Policies</span>
          <div className="kpi-icon-wrap icon--revenue"><Clock size={20} /></div>
        </div>
        <h3 className="kpi-value">{retentionPolicies.length}</h3>
        <p className="kpi-subtext">{retentionPolicies.filter((p) => p.autoDelete).length} on auto-purge</p>
      </div>
    </div>
  );

  return (
    <div className="ws-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><Lock size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Compliance</p>
        <h1 className="ws-hero__title">Privacy &amp; POPIA Management</h1>
        <p className="ws-hero__sub">
          Data subject requests, consent records, and retention policy for South Africa's Protection of Personal Information Act.
          <br />
          <span className="ws-hero__sub--muted">
            KPIs above apply to the whole module; each tab below is a focused workspace.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      {kpis}

      <WorkspaceTabs
        tabs={TABS}
        activeId={activeTabId}
        onChange={setActiveTabId}
        scrollRef={tabsScrollRef}
        ariaLabel="Privacy module sections"
        panelIdPrefix="privacy-panel"
      />

      <div
        className="ws-stack"
        role="tabpanel"
        id={`privacy-panel-${activeTabId}`}
        aria-labelledby={`ws-tab-${activeTabId}`}
      >
        {activeTabId === 'requests' && (
          <div className="card">
            <div className="privacy-section-head">
              <h3>Data Subject Requests</h3>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="filter-select">
                <option value="">All statuses</option>
                <option value="submitted">Submitted</option>
                <option value="in_review">In Review</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="completed">Completed</option>
              </select>
            </div>
            <DataTable
              columns={requestColumns}
              data={requests}
              mobileCardRenderer={(row, _cols, actions) => (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--sp-3)', marginBottom: 'var(--sp-3)' }}>
                    <div>
                      <div style={{ fontSize: '.84rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '2px' }}>{row.customer?.name || 'Unknown'}</div>
                      <div style={{ fontSize: '.72rem', color: 'var(--text-muted)' }}>{row.customer?.email}</div>
                    </div>
                    <StatusBadge tone={STATUS_TONE[row.status] || 'neutral'} label={row.status?.replace('_', ' ')} />
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--sp-4)', fontSize: '.83rem', color: 'var(--text-secondary)', marginBottom: 'var(--sp-3)', flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 500 }}>{TYPE_LABEL[row.type] || row.type}</span>
                    <span style={{ color: 'var(--text-muted)' }}>{new Date(row.requestedAt).toLocaleDateString()}</span>
                  </div>
                  {row.details && (
                    <div style={{ fontSize: '.78rem', color: 'var(--text-muted)', marginBottom: 'var(--sp-3)' }}>
                      {row.details.length > 80 ? row.details.slice(0, 80) + '…' : row.details}
                    </div>
                  )}
                  {actions && <div>{actions(row)}</div>}
                </div>
              )}
              actions={(row) => (
                <button className="btn-sm" onClick={() => openResolve(row)}>Review</button>
              )}
            />
          </div>
        )}

        {activeTabId === 'consent' && (
          <div className="card">
            <h3 style={{ marginTop: 0, marginBottom: '16px' }}>Consent by Purpose</h3>
            <div className="table-wrapper">
              <div className="table-scroll">
                <table className="modern-table">
                  <thead>
                    <tr>
                      <th>Purpose</th>
                      <th>Subjects with a decision on file</th>
                      <th>Currently granted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(consentStats || {}).map(([purpose, stat]) => (
                      <tr key={purpose}>
                        <td>{PURPOSE_LABEL[purpose] || purpose}</td>
                        <td>{stat.totalSubjects}</td>
                        <td>
                          {stat.currentlyGranted}
                          {' '}({stat.totalSubjects ? Math.round((stat.currentlyGranted / stat.totalSubjects) * 100) : 0}%)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTabId === 'retention' && (
          <div className="card">
            <h3 style={{ marginTop: 0, marginBottom: '6px' }}>Retention Policy</h3>
            <p style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)', marginBottom: '16px' }}>
              How long each category of data is kept. "Auto-purge" categories are cleared by a scheduled job once past their window; the rest are flagged for manual review only. Changes apply to the server-side retention sweep — they don't modify any customer records directly.
            </p>
            <div className="table-wrapper">
              <div className="table-scroll">
                <table className="modern-table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Retention</th>
                      <th>Auto-purge</th>
                      {isAdminRole && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {retentionPolicies.map((policy) => (
                      <tr key={policy.id}>
                        <td>
                          <p style={{ fontWeight: 600 }}>{policy.label}</p>
                          <p style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{policy.description}</p>
                        </td>
                        <td>{policy.retentionDays} days</td>
                        <td>
                          <StatusBadge tone={policy.autoDelete ? 'success' : 'neutral'} label={policy.autoDelete ? 'On' : 'Off'} />
                        </td>
                        {isAdminRole && (
                          <td>
                            <button className="btn-sm" onClick={() => setEditPolicy(policy)}>Edit</button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      <Modal
        isOpen={!!resolveTarget}
        onClose={() => setResolveTarget(null)}
        title={`Review ${resolveTarget ? TYPE_LABEL[resolveTarget.type] : ''} Request`}
      >
        {resolveTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <p style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)' }}>
              {resolveTarget.customer?.name} ({resolveTarget.customer?.email}) — submitted {new Date(resolveTarget.requestedAt).toLocaleString()}
            </p>
            {resolveTarget.details && (
              <p style={{ fontSize: '0.85rem', background: 'var(--color-surface)', padding: '10px 12px', borderRadius: '8px' }}>
                {resolveTarget.details}
              </p>
            )}
            {resolveTarget.type === 'deletion' && (
              <p style={{ fontSize: '0.8rem', color: '#c0392b' }}>
                Approving this anonymises the customer's name, email, and phone. Orders/payments are kept for financial record-keeping.
                {!isAdminRole && ' Only an Administrator account can approve a deletion.'}
              </p>
            )}
            <label>Status
              <select value={resolveStatus} onChange={(e) => setResolveStatus(e.target.value)} style={{ display: 'block', width: '100%', marginTop: '6px' }}>
                <option value="in_review">In Review</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="completed">Completed</option>
              </select>
            </label>
            <label>Resolution Notes
              <textarea value={resolveNotes} onChange={(e) => setResolveNotes(e.target.value)} rows={3} style={{ display: 'block', width: '100%', marginTop: '6px' }} />
            </label>
            <button className="btn-primary" onClick={submitResolve}>Save</button>
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!editPolicy}
        onClose={() => setEditPolicy(null)}
        title={`Edit Retention: ${editPolicy?.label || ''}`}
      >
        {editPolicy && (
          <RetentionEditForm policy={editPolicy} onSave={saveRetentionPolicy} />
        )}
      </Modal>

      <style dangerouslySetInnerHTML={{ __html: `
        /* Mobile-first. KPI grid stacks on mobile, 2 cols at md, 4 cols at lg.
           Section heads stack label + filter on mobile, side-by-side on sm+. */

        .privacy-kpi-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
          margin-bottom: var(--sp-4, 16px);
        }
        .privacy-kpi-grid .kpi-card {
          padding: var(--sp-4, 16px);
          background: var(--bg-elevated);
          border: 1px solid var(--border-default);
          border-radius: var(--r);
        }
        .privacy-kpi-grid .kpi-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 12px;
        }
        .privacy-kpi-grid .kpi-value { margin: 0 0 4px 0; }
        .privacy-kpi-grid .kpi-subtext { margin: 0; color: var(--text-muted); font-size: 0.78rem; }

        .privacy-section-head {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: var(--sp-3, 12px);
          margin-bottom: 16px;
        }
        .privacy-section-head h3 { margin: 0; }
        .privacy-section-head .filter-select { width: 100%; min-height: 44px; }

        @media (min-width: 640px) {
          .privacy-kpi-grid { grid-template-columns: 1fr 1fr; }
          .privacy-section-head {
            flex-direction: row;
            align-items: center;
            justify-content: space-between;
          }
          .privacy-section-head .filter-select { width: auto; min-width: 180px; min-height: 0; }
        }
        @media (min-width: 1024px) {
          .privacy-kpi-grid { grid-template-columns: repeat(4, 1fr); }
        }
      `}} />
    </div>
  );
}

// ─── Retention edit form ────────────────────────────────────────────────────
// POPIA safeguard: the Save button stays disabled until the admin explicitly
// acknowledges that they understand retention changes affect the server-side
// sweep. Server-side validation + audit logging continue to happen on the
// retentionPolicies.update endpoint — this adds a client-side speed bump,
// not a replacement for authoritative checks.
function RetentionEditForm({ policy, onSave }) {
  const [days, setDays] = useState(policy.retentionDays);
  const [autoDelete, setAutoDelete] = useState(policy.autoDelete);
  const [acknowledged, setAcknowledged] = useState(false);

  const dirty = days !== policy.retentionDays || autoDelete !== policy.autoDelete;
  const canSave = dirty && acknowledged && Number.isFinite(Number(days)) && Number(days) >= 1;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <label>Retention (days)
        <input
          type="number"
          min="1"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          style={{ display: 'block', width: '100%', marginTop: '6px' }}
        />
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <input
          type="checkbox"
          checked={autoDelete}
          onChange={(e) => setAutoDelete(e.target.checked)}
        />
        Auto-purge once past retention window
      </label>

      <div style={{
        display: 'flex',
        gap: '10px',
        padding: '10px 12px',
        background: 'rgba(255, 180, 60, 0.08)',
        border: '1px solid rgba(255, 180, 60, 0.35)',
        borderRadius: '8px',
        fontSize: '0.78rem',
        color: 'var(--text-secondary)',
      }}>
        <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '1px', color: '#d49a1f' }} />
        <span>
          Changing retention affects the next scheduled sweep for the
          <strong> {policy.category}</strong> category. Existing customer
          records are not altered by this change — only the point at which
          they become eligible for purge.
        </span>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem' }}>
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
        />
        I understand the POPIA lifecycle impact of this change.
      </label>
      <button
        className="btn-primary"
        onClick={() => onSave(policy, days, autoDelete)}
        disabled={!canSave}
        title={!dirty ? 'No changes to save' : !acknowledged ? 'Acknowledge the impact first' : ''}
      >
        Save
      </button>
    </div>
  );
}

export default Privacy;
