import { useState, useEffect, useCallback } from 'react';
import { adminOpsApi } from '../services/api';
import { usePreferences } from '../context/PreferencesContext';
import { useMessaging } from '../context/MessagingContext';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useHashTab } from '../hooks/useHashTab';
import {
  Bell, CheckCircle, AlertTriangle, Info, Trash2,
} from 'lucide-react';
import { DateTime } from 'luxon';

const humanizeType = (type) => (type || '')
  .toLowerCase()
  .replace(/_/g, ' ')
  .replace(/\b\w/g, c => c.toUpperCase());

const SEVERITY = {
  PAYMENT_MISMATCH: 'critical',
  LOW_STOCK: 'warning',
  STOCK_UNAVAILABLE_AFTER_PAYMENT: 'critical',
  PAYFAST_ITN_NOT_RECEIVED: 'critical',
};

const severityIcon = (type) => {
  const s = SEVERITY[type];
  if (s === 'critical') return <AlertTriangle size={18} />;
  if (s === 'warning') return <Info size={18} />;
  return <CheckCircle size={18} />;
};

const severityTone = (type) => {
  const s = SEVERITY[type];
  if (s === 'critical') return 'error';
  if (s === 'warning') return 'warning';
  return 'info';
};

const TABS = [
  { id: 'all', label: 'All alerts', icon: Bell },
];

export default function Notifications() {
  const { prefs } = usePreferences();
  const { showMessage } = useMessaging();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [collapsed, setCollapsed] = useState(() => new Set());

  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS);

  const fetchNotifications = useCallback(async () => {
    try {
      const data = await adminOpsApi.notifications.list();
      const next = data || [];
      setNotifications(next);
      setCollapsed((prev) => (prev.size === 0 ? new Set(next.map((n) => n.id)) : prev));
    } catch (err) {
      showMessage('error', 'Load Failed', 'Could not load notifications.');
      console.error('Failed to fetch notifications:', err);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchNotifications(); }, [fetchNotifications]);

  const toggleCollapsed = (id) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const markAsRead = async (id) => {
    try {
      await adminOpsApi.notifications.markRead(id);
      fetchNotifications();
    } catch (err) {
      showMessage('error', 'Failed', 'Could not mark notification as read.');
      console.error('Mark read failed:', err);
    }
  };

  const askDelete = (n) => setPendingDelete(n);
  const cancelDelete = () => { if (!deleting) setPendingDelete(null); };
  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await adminOpsApi.notifications.delete(pendingDelete.id);
      showMessage('success', 'Notification Deleted', 'The entry has been removed.');
      setPendingDelete(null);
      fetchNotifications();
    } catch (err) {
      showMessage('error', 'Delete Failed', 'Could not delete this notification.');
      console.error('Delete failed:', err);
    } finally {
      setDeleting(false);
    }
  };

  const visibleNotifications = prefs.lowStockAlertsEnabled
    ? notifications
    : notifications.filter(n => n.type !== 'LOW_STOCK');

  const filtered = visibleNotifications.filter(n => {
    const matchesSearch = humanizeType(n.type).toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (n.message || '').toLowerCase().includes(searchTerm.toLowerCase());
    const matchesType = typeFilter === '' || n.type === typeFilter;
    return matchesSearch && matchesType;
  });

  const availableTypes = [...new Set(visibleNotifications.map(n => n.type))];

  const unreadCount = filtered.filter((n) => !n.isRead).length;

  return (
    <div className="ws-page notifications-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><Bell size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Operations</p>
        <h1 className="ws-hero__title">Notifications</h1>
        <p className="ws-hero__sub">
          Operational alerts that need attention — payment mismatches, low stock, failed ITN callbacks.
          <br />
          <span className="ws-hero__sub--muted">
            {unreadCount > 0 ? `${unreadCount} unresolved alert${unreadCount === 1 ? '' : 's'}` : 'All clear — no unresolved alerts'}
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      <WorkspaceTabs
        tabs={TABS.map((t) => ({ ...t, dirty: unreadCount > 0 }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Notification sections"
        panelIdPrefix="notifications-panel"
      />

      <FilterBar
        search={searchTerm}
        onSearchChange={setSearchTerm}
        onClear={() => setSearchTerm('')}
        placeholder="Search by alert title or content…"
        selects={[
          {
            value: typeFilter,
            onChange: setTypeFilter,
            ariaLabel: 'Filter by alert type',
            options: [
              { value: '', label: 'Alerts: All Types' },
              ...availableTypes.map((type) => ({ value: type, label: humanizeType(type) })),
            ],
          },
        ]}
      />

      <div className="ws-stack" role="tabpanel" id={`notifications-panel-${activeTab}`} aria-labelledby={`ws-tab-${activeTab}`}>
        {loading ? (
          <LoadingState label="Loading notifications..." />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Bell size={40} />}
            title="All clear"
            description="No notifications match your current filters."
          />
        ) : (
          filtered.map((n) => {
            const tone = severityTone(n.type);
            return (
              <WorkspaceCard
                key={n.id}
                id={`notification-${n.id}`}
                bodyIdPrefix="notifications"
                icon={tone === 'error' ? AlertTriangle : tone === 'warning' ? Info : CheckCircle}
                title={humanizeType(n.type)}
                subtitle={DateTime.fromISO(n.createdAt).toRelative()}
                collapsed={collapsed.has(n.id)}
                onToggle={() => toggleCollapsed(n.id)}
                className={!n.isRead ? 'notif-card--unread' : 'notif-card--read'}
                headerRight={
                  <>
                    {!n.isRead && <span className="notif-unread-dot" aria-label="Unread" />}
                    <span className={`notif-severity notif-severity--${tone}`}>{n.type}</span>
                  </>
                }
                footer={
                  <>
                    {!n.isRead && (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => markAsRead(n.id)}
                      >
                        <CheckCircle size={14} /> <span>Resolve</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn--outline btn--sm btn--danger-outline"
                      onClick={() => askDelete(n)}
                    >
                      <Trash2 size={14} /> <span>Purge</span>
                    </button>
                  </>
                }
              >
                <div className="notif-body">
                  <div className="notif-icon-box" data-tone={tone}>
                    {severityIcon(n.type)}
                  </div>
                  <p className="notif-message">{n.message}</p>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      <ConfirmDelete
        isOpen={!!pendingDelete}
        title="Permanently delete this notification?"
        body={
          pendingDelete ? (
            <p>
              <strong>{humanizeType(pendingDelete.type)}</strong> — {pendingDelete.message}
            </p>
          ) : null
        }
        onCancel={cancelDelete}
        onConfirm={confirmDelete}
        busy={deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .notif-card--unread .ws-card-header { border-left: 3px solid var(--y-base); }
        .notif-card--read { opacity: 0.75; }

        .notif-unread-dot {
          width: 8px; height: 8px;
          border-radius: 50%;
          background: var(--y-base);
          box-shadow: 0 0 8px var(--y-base);
          flex-shrink: 0;
        }

        .notif-severity {
          font-size: 0.6rem;
          font-weight: 500;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          color: var(--text-muted);
          white-space: nowrap;
        }
        .notif-severity--error { color: var(--error); }
        .notif-severity--warning { color: var(--y-base); }
        .notif-severity--info { color: var(--info); }

        .notif-body {
          display: flex;
          align-items: flex-start;
          gap: var(--sp-4, 16px);
        }
        .notif-icon-box {
          width: 44px; height: 44px;
          border-radius: var(--r, 8px);
          display: flex; align-items: center; justify-content: center;
          background: var(--bg-section, var(--bg-elevated));
          border: 1px solid var(--border-default);
          flex-shrink: 0;
        }
        .notif-icon-box[data-tone="error"] { color: var(--error); }
        .notif-icon-box[data-tone="warning"] { color: var(--y-base); }
        .notif-icon-box[data-tone="info"] { color: var(--info); }

        .notif-message {
          font-size: 0.9rem;
          color: var(--text-secondary);
          line-height: 1.6;
          margin: 0;
          flex: 1;
          min-width: 0;
        }

        .btn--danger-outline {
          color: var(--text-secondary);
        }
        .btn--danger-outline:hover {
          color: var(--error);
          border-color: var(--error);
        }

        @media (max-width: 639px) {
          .notif-body { gap: var(--sp-3, 12px); }
        }
      `}} />
    </div>
  );
}
