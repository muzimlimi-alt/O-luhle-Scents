import { useState, useEffect, useCallback } from 'react';
import { adminOpsApi } from '../services/api';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { LoadingState } from '../components/LoadingState';
import { EmptyState } from '../components/EmptyState';
import { OrderDetailsDrawer } from '../components/OrderDetailsDrawer';
import { useMessaging } from '../context/MessagingContext';
import {
  AlertTriangle, PackageX, Clock, RotateCcw, Mail, Truck, PackageCheck,
  RefreshCw, ChevronRight, ShieldCheck,
} from 'lucide-react';

// Issue type → icon. Keeps the detection vocabulary (server) and the display
// (here) loosely coupled: an unknown type still renders with a sensible default.
const TYPE_ICON = {
  AWAITING_FULFILMENT: PackageCheck,
  SHIPPED_NO_TRACKING: PackageX,
  STALE_IN_TRANSIT: Clock,
  DELIVERY_FAILED: AlertTriangle,
  RETURNED: RotateCcw,
  DISPATCH_EMAIL_FAILED: Mail,
};

const SEV_LABEL = { high: 'High', medium: 'Medium', low: 'Low' };

function sinceLabel(hours) {
  if (hours == null) return '—';
  if (hours < 1) return 'just now';
  if (hours < 24) return `${hours}h ago`;
  const d = Math.floor(hours / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

export function ShipmentExceptions() {
  const { showMessage } = useMessaging();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [viewOrderId, setViewOrderId] = useState(null);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    try {
      const res = await adminOpsApi.shipmentExceptions();
      setData(res);
    } catch (err) {
      showMessage('error', 'Could not load exceptions', err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showMessage]);

  useEffect(() => { load(); }, [load]);

  const summary = data?.summary || { total: 0, high: 0, medium: 0, low: 0 };
  const exceptions = data?.exceptions || [];
  const thresholds = data?.thresholds || { staleDays: 5, fulfilMaxHours: 48 };

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={AlertTriangle}
        eyebrow="Operations"
        title="Shipment Exceptions"
        sub="A live queue of shipments that need attention — fulfilment backlog, stalled deliveries, failures and notification problems."
        note={`Updated continuously. Stale after ${thresholds.staleDays} days without movement; fulfilment flagged after ${Math.round(thresholds.fulfilMaxHours / 24) || 1} day(s).`}
      />

      <div className="se-toolbar">
        <div className="se-chips">
          <span className={`se-chip is-total`}>{summary.total} open</span>
          {summary.high > 0 && <span className="se-chip is-high">{summary.high} high</span>}
          {summary.medium > 0 && <span className="se-chip is-medium">{summary.medium} medium</span>}
          {summary.low > 0 && <span className="se-chip is-low">{summary.low} low</span>}
        </div>
        <button type="button" className="btn btn--sm" onClick={() => load(true)} disabled={refreshing}>
          <RefreshCw size={14} className={refreshing ? 'se-spin' : ''} /> {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {loading ? (
        <LoadingState label="Scanning shipments…" />
      ) : exceptions.length === 0 ? (
        <div className="card se-clear">
          <ShieldCheck size={32} />
          <div>
            <h3>All clear</h3>
            <p className="se-muted">No shipment exceptions right now. New issues appear here automatically.</p>
          </div>
        </div>
      ) : (
        <div className="se-list">
          {exceptions.map((e) => {
            const PrimaryIcon = TYPE_ICON[e.issues[0]?.type] || AlertTriangle;
            return (
              <div
                key={e.orderId}
                className={`card se-row se-sev-${e.worstSeverity}`}
                role="button"
                tabIndex={0}
                onClick={() => setViewOrderId(e.orderId)}
                onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setViewOrderId(e.orderId); } }}
              >
                <div className="se-row-left">
                  <span className={`se-sev-dot se-${e.worstSeverity}`} aria-hidden="true" />
                  <PrimaryIcon size={18} className="se-type-icon" />
                </div>

                <div className="se-row-main">
                  <div className="se-row-head">
                    <span className="se-order">{e.orderNumber}</span>
                    <span className={`se-badge se-${e.worstSeverity}`}>{SEV_LABEL[e.worstSeverity]}</span>
                    {e.customerName && <span className="se-muted">· {e.customerName}</span>}
                  </div>
                  {e.issues.map((i, idx) => (
                    <div key={idx} className="se-issue">
                      <span className="se-issue-label">{i.label}</span>
                      <span className="se-muted"> — {i.detail}</span>
                      <p className="se-action">→ {i.recommendedAction}</p>
                    </div>
                  ))}
                </div>

                <div className="se-row-meta">
                  {e.courierName && (
                    <span className="se-meta-line"><Truck size={13} /> {e.courierName}</span>
                  )}
                  {e.trackingNumber && <span className="se-track">{e.trackingNumber}</span>}
                  <span className="se-meta-line"><Clock size={13} /> {sinceLabel(e.hoursSinceLastUpdate)}</span>
                  <span className="se-open">Open order <ChevronRight size={14} /></span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <OrderDetailsDrawer
        orderId={viewOrderId}
        onClose={() => setViewOrderId(null)}
        onChanged={() => load(true)}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .se-toolbar { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; margin: var(--sp-4) 0 var(--sp-3); }
        .se-chips { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
        .se-chip { font-size: .76rem; font-weight: 600; padding: 4px 10px; border-radius: 999px; border: 1px solid var(--border-default); color: var(--text-secondary); }
        .se-chip.is-total { color: var(--text-primary); }
        .se-chip.is-high { color: var(--error); border-color: var(--error); }
        .se-chip.is-medium { color: var(--warning); border-color: var(--warning); }
        .se-chip.is-low { color: var(--text-muted); }
        .se-muted { color: var(--text-muted); }
        .se-spin { animation: se-spin .8s linear infinite; }
        @keyframes se-spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }

        .se-list { display: flex; flex-direction: column; gap: var(--sp-3); }
        .se-row {
          display: grid; grid-template-columns: auto 1fr auto; gap: var(--sp-4);
          align-items: start; cursor: pointer;
          border-left: 3px solid var(--border-default);
          transition: border-color .15s ease, transform .1s ease, box-shadow .15s ease;
        }
        .se-row:hover { transform: translateY(-1px); box-shadow: var(--shadow-sm, 0 2px 10px rgba(0,0,0,.18)); }
        .se-row:focus-visible { outline: 2px solid var(--y-base); outline-offset: 2px; }
        .se-row.se-sev-high { border-left-color: var(--error); }
        .se-row.se-sev-medium { border-left-color: var(--warning); }
        .se-row.se-sev-low { border-left-color: var(--text-muted); }

        .se-row-left { display: flex; align-items: center; gap: var(--sp-2); padding-top: 2px; }
        .se-type-icon { color: var(--text-secondary); }
        .se-sev-dot { width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }
        .se-sev-dot.se-high { background: var(--error); }
        .se-sev-dot.se-medium { background: var(--warning); }
        .se-sev-dot.se-low { background: var(--text-muted); }

        .se-row-head { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; margin-bottom: 4px; }
        .se-order { font-weight: 700; color: var(--text-primary); font-family: var(--f-mono); }
        .se-badge { font-size: .66rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; padding: 2px 7px; border-radius: 5px; }
        .se-badge.se-high { color: var(--error); background: rgba(248,113,113,.12); }
        .se-badge.se-medium { color: var(--warning); background: rgba(251,191,36,.12); }
        .se-badge.se-low { color: var(--text-muted); background: var(--bg-elevated, rgba(0,0,0,.2)); }
        .se-issue { font-size: .86rem; color: var(--text-primary); margin-top: 4px; }
        .se-issue-label { font-weight: 600; }
        .se-action { font-size: .8rem; color: var(--text-secondary); margin: 2px 0 0; }

        .se-row-meta { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; text-align: right; }
        .se-meta-line { display: inline-flex; align-items: center; gap: 5px; font-size: .78rem; color: var(--text-secondary); }
        .se-track { font-size: .76rem; font-family: var(--f-mono); color: var(--text-muted); }
        .se-open { display: inline-flex; align-items: center; gap: 2px; font-size: .78rem; font-weight: 600; color: var(--y-base); margin-top: 2px; }

        .se-clear { display: flex; align-items: center; gap: var(--sp-4); color: var(--success); }
        .se-clear h3 { margin: 0 0 2px; color: var(--text-primary); }
        .se-clear p { margin: 0; }

        @media (max-width: 768px) {
          .se-row { grid-template-columns: auto 1fr; }
          .se-row-meta { grid-column: 1 / -1; align-items: flex-start; text-align: left; padding-top: var(--sp-2); border-top: 1px solid var(--border-low); }
        }
      `}} />
    </div>
  );
}

export default ShipmentExceptions;
