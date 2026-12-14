import { useState, useEffect, useMemo, useCallback } from 'react';
import { DateTime } from 'luxon';
import { adminOpsApi } from '../services/api';
import { Drawer } from '../components/Drawer';
import { StatusBadge } from '../components/StatusBadge';
import { FormField } from '../components/FormField';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { WorkspaceCard, WorkspaceDirtyBadge } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useDirtyKeys } from '../hooks/useDirtyKeys';
import { useHashTab } from '../hooks/useHashTab';
import { useBeforeUnloadDirty } from '../hooks/useBeforeUnloadDirty';
import { useMessaging } from '../context/MessagingContext';
import {
  Users, UserPlus, Shield, ShieldCheck, Save, Trash2,
  Key, RefreshCw, LogOut, Loader2, X, RotateCcw,
} from 'lucide-react';

const TABS = [
  { id: 'all', label: 'All administrators', icon: Users },
];

const ROLE_LABELS = {
  admin: 'Super Admin',
  shop_manager: 'Shop Manager',
  staff: 'Staff',
  auditor: 'Internal Auditor',
};

const pickFields = (u) => ({
  name: u.name || '',
  email: u.email || '',
  role: u.role || 'staff',
  isActive: u.isActive ?? true,
});

const FORM_KEYS = ['name', 'email', 'role', 'isActive'];

const flatten = (formsById) => {
  const out = {};
  for (const id of Object.keys(formsById || {})) {
    const f = formsById[id] || {};
    for (const k of FORM_KEYS) {
      out[`${id}.${k}`] = typeof f[k] === 'boolean' ? String(f[k]) : (f[k] || '');
    }
  }
  return out;
};

function buildUserSubtitle(u) {
  const parts = [];
  if (u.email) parts.push(u.email);
  parts.push(ROLE_LABELS[u.role] || u.role);
  if (u.lastLogin) parts.push(DateTime.fromISO(u.lastLogin).toRelative());
  else parts.push('Never logged in');
  return parts.join(' · ');
}

export function AdminUsers() {
  const { showMessage } = useMessaging();
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [baselines, setBaselines] = useState({});
  const [forms, setForms] = useState({});
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [saving, setSaving] = useState({});

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [newDraft, setNewDraft] = useState(null);
  const [creating, setCreating] = useState(false);

  // Password reset keeps its own Drawer — it's a one-off action with
  // its own cross-field validation, not an inline edit.
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPasswordVal, setConfirmPasswordVal] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);

  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit, search, role: roleFilter, status: statusFilter };
      const response = await adminOpsApi.adminUsers.list(params);
      let next, nextTotal;
      if (Array.isArray(response)) {
        next = response;
        nextTotal = response.length;
      } else {
        next = response.users || [];
        nextTotal = response.total || 0;
      }
      setUsers(next);
      setTotal(nextTotal);
      setBaselines(() => {
        const b = {};
        for (const u of next) b[u.id] = pickFields(u);
        return b;
      });
      setForms((prev) => {
        const f = {};
        for (const u of next) f[u.id] = prev[u.id] || pickFields(u);
        return f;
      });
      setCollapsed((prev) => (prev.size === 0 ? new Set(next.map((u) => u.id)) : prev));
    } catch (err) {
      showMessage('error', 'Load Failed', 'Failed to load administrative users. ' + err.message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, limit, search, roleFilter, statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => fetchUsers(), 300);
    return () => clearTimeout(timer);
  }, [fetchUsers]);

  const currentFlat = useMemo(() => flatten(forms), [forms]);
  const baselineFlat = useMemo(() => flatten(baselines), [baselines]);
  const { isDirty: isKeyDirty, anyDirty } = useDirtyKeys(currentFlat, baselineFlat);

  const isUserDirty = (id) => FORM_KEYS.some((k) => isKeyDirty(`${id}.${k}`));

  useBeforeUnloadDirty(anyDirty || !!newDraft);

  const toggleCollapsed = (id) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const setField = (id, key) => (e) => {
    let value;
    if (e.target.type === 'checkbox') value = e.target.checked;
    else if (key === 'isActive') value = e.target.value === 'true';
    else value = e.target.value;
    setForms((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [key]: value } }));
  };

  const resetUser = (id) => {
    setForms((prev) => ({ ...prev, [id]: { ...baselines[id] } }));
  };

  const saveUser = async (id) => {
    const form = forms[id];
    if (!form?.email?.trim()) {
      showMessage('warning', 'Email required', 'An administrator needs an email address.');
      return;
    }
    setSaving((prev) => ({ ...prev, [id]: true }));
    const snapshot = { name: form.name, email: form.email, role: form.role, isActive: form.isActive };
    try {
      await adminOpsApi.adminUsers.update(id, snapshot);
      setBaselines((prev) => ({ ...prev, [id]: { ...form } }));
      setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, ...snapshot } : u)));
      showMessage('success', 'Administrator Updated', 'Changes have been saved.');
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    } finally {
      setSaving((prev) => ({ ...prev, [id]: false }));
    }
  };

  // ── Delete ──
  const askDelete = (u) => setDeleteTarget(u);
  const cancelDelete = () => { if (!deleting) setDeleteTarget(null); };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await adminOpsApi.adminUsers.delete(deleteTarget.id);
      showMessage('success', 'Administrator Removed', `${deleteTarget.name}'s access has been revoked.`);
      setDeleteTarget(null);
      await fetchUsers();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  // ── Revoke sessions ──
  const handleRevokeSessions = async (u) => {
    try {
      const { sessionsRevoked } = await adminOpsApi.adminUsers.revokeSessions(u.id);
      showMessage(
        'success',
        'Sessions Ended',
        sessionsRevoked > 0
          ? `${u.name} has been signed out of ${sessionsRevoked} active session(s).`
          : `${u.name} had no active sessions.`,
      );
    } catch (err) {
      showMessage('error', 'Failed to End Sessions', err.message);
    }
  };

  // ── Password reset (kept as Drawer) ──
  const openPasswordReset = (u) => { setPasswordTarget(u); setIsPasswordOpen(true); };
  const closePasswordReset = () => {
    if (passwordSaving) return;
    setIsPasswordOpen(false);
    setNewPassword('');
    setConfirmPasswordVal('');
    setPasswordTarget(null);
  };
  const handlePasswordReset = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      showMessage('warning', 'Password Too Short', 'Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPasswordVal) {
      showMessage('warning', "Passwords Don't Match", 'Re-enter the new password in both fields.');
      return;
    }
    setPasswordSaving(true);
    try {
      await adminOpsApi.adminUsers.updatePassword(passwordTarget.id, newPassword);
      showMessage('success', 'Password Updated', 'The administrator can sign in with the new password.');
      closePasswordReset();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    } finally {
      setPasswordSaving(false);
    }
  };

  // ── Create new user ──
  const openNewDraft = () => setNewDraft({ name: '', email: '', role: 'staff', password: '' });
  const closeNewDraft = () => { if (!creating) setNewDraft(null); };
  const setNewField = (key) => (e) => {
    setNewDraft((prev) => (prev ? { ...prev, [key]: e.target.value } : prev));
  };
  const submitNew = async () => {
    if (!newDraft?.name?.trim()) {
      showMessage('warning', 'Name required', 'Please enter the administrator\'s name.');
      return;
    }
    if (!newDraft?.email?.trim()) {
      showMessage('warning', 'Email required', 'Please enter an email address.');
      return;
    }
    if ((newDraft?.password || '').length < 8) {
      showMessage('warning', 'Password Too Short', 'Password must be at least 8 characters.');
      return;
    }
    setCreating(true);
    try {
      await adminOpsApi.adminUsers.create(newDraft);
      showMessage('success', 'Administrator Created', `${newDraft.name} can now sign in.`);
      setNewDraft(null);
      await fetchUsers();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    } finally {
      setCreating(false);
    }
  };

  const totalPages = Math.ceil(total / limit) || 1;

  return (
    <div className="ws-page admin-users-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><Users size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Workspace</p>
        <h1 className="ws-hero__title">Admin Users</h1>
        <p className="ws-hero__sub">
          {total} administrator{total === 1 ? '' : 's'} with system access.
          <br />
          <span className="ws-hero__sub--muted">
            Manage accounts, roles, passwords and active sessions.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      <div className="ws-list-actions">
        <button className="btn btn--primary btn--sm" onClick={openNewDraft} disabled={!!newDraft}>
          <UserPlus size={15} /> Create Account
        </button>
      </div>

      <WorkspaceTabs
        tabs={TABS.map((t) => ({ ...t, dirty: anyDirty || !!newDraft }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Admin user sections"
        panelIdPrefix="admin-users-panel"
      />

      <FilterBar
        search={search}
        onSearchChange={(v) => { setSearch(v); setPage(1); }}
        onClear={() => { setSearch(''); setPage(1); }}
        placeholder="Search by name or email…"
        selects={[
          {
            value: roleFilter,
            onChange: (v) => { setRoleFilter(v); setPage(1); },
            ariaLabel: 'Filter by role',
            options: [
              { value: '', label: 'Roles: All Tiers' },
              { value: 'admin', label: 'Super Admin' },
              { value: 'shop_manager', label: 'Shop Manager' },
              { value: 'staff', label: 'Operational Staff' },
              { value: 'auditor', label: 'Internal Auditor' },
            ],
          },
          {
            value: statusFilter,
            onChange: (v) => { setStatusFilter(v); setPage(1); },
            ariaLabel: 'Filter by status',
            options: [
              { value: '', label: 'Status: All States' },
              { value: 'true', label: 'State: Authorized' },
              { value: 'false', label: 'State: Denied' },
            ],
          },
        ]}
        rightSlot={
          <button className="icon-btn" title="Refresh" onClick={() => fetchUsers()}>
            <RefreshCw size={16} className={loading ? 'spin' : ''} />
          </button>
        }
      />

      <div className="ws-stack" role="tabpanel" id={`admin-users-panel-${activeTab}`} aria-labelledby={`ws-tab-${activeTab}`}>
        {newDraft && (
          <NewUserCard
            form={newDraft}
            onField={setNewField}
            onCancel={closeNewDraft}
            onSave={submitNew}
            saving={creating}
          />
        )}

        {loading ? (
          <LoadingState label="Loading administrators..." />
        ) : users.length === 0 ? (
          <EmptyState
            icon={<UserPlus size={40} />}
            title="No admin users found"
            description="Adjust your search or filters, or create a new account."
          />
        ) : (
          users.map((u) => {
            const dirty = isUserDirty(u.id);
            const busy = !!saving[u.id];
            const form = forms[u.id] || pickFields(u);
            return (
              <WorkspaceCard
                key={u.id}
                id={`admin-user-${u.id}`}
                bodyIdPrefix="admin-users"
                icon={u.role === 'admin' ? ShieldCheck : Shield}
                title={form.name || u.name || 'Unnamed'}
                subtitle={buildUserSubtitle(u)}
                collapsed={collapsed.has(u.id)}
                onToggle={() => toggleCollapsed(u.id)}
                dirty={dirty}
                headerRight={
                  <>
                    {dirty && <WorkspaceDirtyBadge />}
                    <StatusBadge
                      tone={u.role === 'admin' ? 'info' : 'neutral'}
                      icon={u.role === 'admin' ? <ShieldCheck size={12} /> : <Shield size={12} />}
                      label={ROLE_LABELS[u.role] || u.role}
                    />
                    <StatusBadge tone={u.isActive ? 'success' : 'error'} label={u.isActive ? 'Active' : 'Denied'} />
                  </>
                }
                footer={
                  <>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => openPasswordReset(u)}
                      disabled={busy}
                      title="Reset password"
                    >
                      <Key size={14} /> <span>Password</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => handleRevokeSessions(u)}
                      disabled={busy}
                      title="Sign out everywhere"
                    >
                      <LogOut size={14} /> <span>Sign Out</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => askDelete(u)}
                      disabled={busy}
                    >
                      <Trash2 size={14} /> <span>Remove</span>
                    </button>
                    {dirty && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm ws-reset-btn"
                        onClick={() => resetUser(u.id)}
                        disabled={busy}
                      >
                        <RotateCcw size={14} /> <span>Reset</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn--primary ws-save-btn"
                      disabled={busy || !dirty}
                      onClick={() => saveUser(u.id)}
                      aria-label={`Save ${form.name || u.name}`}
                    >
                      {busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                      <span>{busy ? 'Saving…' : 'Save Changes'}</span>
                    </button>
                  </>
                }
              >
                <div className="au-card-form">
                  <div className="au-card-avatar">
                    <div className={`au-avatar ${u.role}`}>
                      {(form.name || u.name || '?').charAt(0).toUpperCase()}
                    </div>
                    <div className="au-avatar-meta">
                      <span className="au-avatar-label">{ROLE_LABELS[u.role] || u.role}</span>
                      <span className="au-avatar-since">
                        {u.lastLogin
                          ? `Last active ${DateTime.fromISO(u.lastLogin).toRelative()}`
                          : 'Never logged in'}
                      </span>
                    </div>
                  </div>

                  <div className="ws-row">
                    <FormField label="Name">
                      <input type="text" value={form.name} onChange={setField(u.id, 'name')} />
                    </FormField>
                    <FormField label="Email" required>
                      <input type="email" value={form.email} onChange={setField(u.id, 'email')} />
                    </FormField>
                  </div>

                  <div className="ws-row">
                    <FormField label="Role">
                      <select value={form.role} onChange={setField(u.id, 'role')}>
                        <option value="staff">Staff</option>
                        <option value="shop_manager">Shop Manager</option>
                        <option value="admin">Super Admin</option>
                        <option value="auditor">Internal Auditor</option>
                      </select>
                    </FormField>
                    <FormField label="Access">
                      <select value={form.isActive ? 'true' : 'false'} onChange={setField(u.id, 'isActive')}>
                        <option value="true">Grant Access</option>
                        <option value="false">Revoke Access</option>
                      </select>
                    </FormField>
                  </div>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="au-pagination">
          <button
            className="btn btn--outline btn--sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1 || loading}
          >
            Previous
          </button>
          <span className="au-pagination__label">
            Page {page} of {totalPages}
          </span>
          <button
            className="btn btn--outline btn--sm"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages || loading}
          >
            Next
          </button>
        </div>
      )}

      {/* Password Reset Drawer */}
      <Drawer isOpen={isPasswordOpen && !!passwordTarget} onClose={closePasswordReset} title="Reset Password" width={480}>
        {passwordTarget && (
          <form className="au-drawer-form" onSubmit={handlePasswordReset}>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '20px' }}>
              Update credentials for <strong>{passwordTarget.name}</strong>
            </p>
            <FormField label="New Password" required>
              <input type="password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </FormField>
            <FormField label="Confirm Password" required>
              <input type="password" required value={confirmPasswordVal} onChange={(e) => setConfirmPasswordVal(e.target.value)} />
            </FormField>
            <div className="au-drawer-form__actions">
              <button type="button" className="btn btn--outline" onClick={closePasswordReset} disabled={passwordSaving}>Cancel</button>
              <button type="submit" className="btn btn--primary" disabled={passwordSaving}>
                {passwordSaving ? <Loader2 size={14} className="spin" /> : null}
                <span>{passwordSaving ? 'Updating…' : 'Update Password'}</span>
              </button>
            </div>
          </form>
        )}
      </Drawer>

      {/* Delete Confirmation */}
      <ConfirmDelete
        isOpen={!!deleteTarget}
        title={deleteTarget ? `Revoke ${deleteTarget.name}'s access?` : 'Revoke access?'}
        confirmLabel="Confirm Removal"
        body={
          deleteTarget ? (
            <p>
              You are about to remove <strong>{deleteTarget.name}</strong>.
              This action will permanently revoke all system access and cannot be undone.
            </p>
          ) : null
        }
        onCancel={cancelDelete}
        onConfirm={confirmDelete}
        busy={deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .ws-list-actions {
          display: flex;
          justify-content: stretch;
          margin-bottom: var(--sp-2, 8px);
        }
        .ws-list-actions > * { flex: 1; justify-content: center; }

        .au-card-form {
          display: flex;
          flex-direction: column;
          gap: var(--sp-4, 16px);
        }

        .au-card-avatar {
          display: flex;
          align-items: center;
          gap: var(--sp-4, 16px);
          padding-bottom: var(--sp-3, 12px);
          border-bottom: 1px dashed var(--border-low, var(--border-default));
        }
        .au-avatar {
          width: 48px; height: 48px;
          border-radius: var(--r, 8px);
          display: flex; align-items: center; justify-content: center;
          font-weight: 800; font-size: 1.3rem;
          flex-shrink: 0;
        }
        .au-avatar.admin {
          background: linear-gradient(135deg, var(--y-base), var(--y-dark));
          color: var(--text-inverse);
        }
        .au-avatar.staff, .au-avatar.shop_manager, .au-avatar.auditor {
          background: var(--bg-section, var(--bg-elevated));
          color: var(--text-secondary);
          border: 1px solid var(--border-default);
        }
        .au-avatar-meta {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .au-avatar-label {
          font-size: 0.82rem;
          font-weight: 600;
          color: var(--text-primary);
          text-transform: uppercase;
          letter-spacing: 0.08em;
        }
        .au-avatar-since {
          font-size: 0.75rem;
          color: var(--text-muted);
        }

        .au-pagination {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: var(--sp-4, 16px);
          padding: var(--sp-5, 20px) 0;
        }
        .au-pagination__label {
          font-size: 0.82rem;
          color: var(--text-muted);
          white-space: nowrap;
        }

        .au-drawer-form { display: flex; flex-direction: column; gap: 20px; }
        .au-drawer-form__actions {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          margin-top: var(--sp-2, 8px);
        }
        .au-drawer-form__actions .btn {
          width: 100%; min-height: 44px;
          display: inline-flex; align-items: center; justify-content: center; gap: 6px;
        }

        @media (min-width: 640px) {
          .ws-list-actions { justify-content: flex-end; }
          .ws-list-actions > * { flex: 0 0 auto; }
          .au-drawer-form__actions { flex-direction: row; justify-content: flex-end; }
          .au-drawer-form__actions .btn { width: auto; min-height: 40px; }
        }
      `}} />
    </div>
  );
}

function NewUserCard({ form, onField, onCancel, onSave, saving }) {
  const canSave = !!form.name?.trim() && !!form.email?.trim() && (form.password || '').length >= 8 && !saving;
  return (
    <WorkspaceCard
      id="new-admin-user"
      bodyIdPrefix="admin-users"
      icon={UserPlus}
      title="New administrator"
      className="ws-card--new"
      headerRight={
        <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel} disabled={saving} aria-label="Cancel">
          <X size={14} />
        </button>
      }
      footer={
        <>
          <button type="button" className="btn btn--outline btn--sm" onClick={onCancel} disabled={saving}>Cancel</button>
          <button type="button" className="btn btn--primary ws-save-btn" onClick={onSave} disabled={!canSave}>
            {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
            <span>{saving ? 'Creating…' : 'Create Account'}</span>
          </button>
        </>
      }
    >
      <div className="au-card-form">
        <div className="ws-row">
          <FormField label="Full Name" required>
            <input type="text" value={form.name} onChange={onField('name')} placeholder="e.g. Thabo Molefe" autoFocus />
          </FormField>
          <FormField label="Email" required>
            <input type="email" value={form.email} onChange={onField('email')} placeholder="thabo@toca.co.za" />
          </FormField>
        </div>
        <div className="ws-row">
          <FormField label="Role" required>
            <select value={form.role} onChange={onField('role')}>
              <option value="staff">Staff</option>
              <option value="shop_manager">Shop Manager</option>
              <option value="admin">Super Admin</option>
              <option value="auditor">Internal Auditor</option>
            </select>
          </FormField>
          <FormField label="Password" required hint="Minimum 8 characters">
            <input type="password" value={form.password} onChange={onField('password')} />
          </FormField>
        </div>
      </div>
    </WorkspaceCard>
  );
}

export default AdminUsers;
