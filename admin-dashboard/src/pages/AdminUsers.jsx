import { useState, useEffect, useCallback } from 'react';
import { DateTime } from 'luxon';
import { adminOpsApi } from '../services/api';
import { Drawer } from '../components/Drawer';
import { DataTable } from '../components/DataTable';
import { StatusBadge } from '../components/StatusBadge';
import { FormField } from '../components/FormField';
import { EmptyState } from '../components/EmptyState';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useRowCrud } from '../hooks/useRowCrud';
import { useMessaging } from '../context/MessagingContext';
import {
  UserPlus, Shield, ShieldCheck, Edit2, Trash2, Key, RefreshCw, LogOut, Loader2,
} from 'lucide-react';

// Deliberately a PARTIAL conversion: the bespoke .page-head breadcrumb
// header, server pagination, debounced fetch, and the four-modal surface
// (Create / Edit / Password / Delete) stay as-is. Only three things change:
//   1. .atelier-discovery → FilterBar (search + two role/status filters + refresh).
//   2. The custom delete Modal → ConfirmDelete (busy state + aligned chrome).
//   3. The Edit drawer's state is wrapped in useRowCrud so the editing /
//      form / submitting dance matches every other converted page.
// Create and Password drawers keep their local state closures because
// they have their own validation shapes (password-min and cross-field
// confirm) that don't fit the generic hook.

const ROLE_ACCESS = {
  admin: { label: 'Full access', tone: 'gold' },
  auditor: { label: 'Read-only', tone: 'mute' },
  shop_manager: { label: 'Standard access', tone: 'info' },
  staff: { label: 'Standard access', tone: 'info' },
};

export function AdminUsers() {
  const { showMessage } = useMessaging();
  const [users, setUsers] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);

  // Pagination & Filtering state
  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Create + password modal states (kept local — their shapes don't fit
  // the generic useRowCrud hook).
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isPasswordOpen, setIsPasswordOpen] = useState(false);
  const [passwordTarget, setPasswordTarget] = useState(null);
  const [createData, setCreateData] = useState({ name: '', email: '', role: 'staff', password: '' });
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Edit drawer
  const [isEditOpen, setIsEditOpen] = useState(false);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = { page, limit, search, role: roleFilter, status: statusFilter };
      const response = await adminOpsApi.adminUsers.list(params);
      if (Array.isArray(response)) {
        setUsers(response);
        setTotal(response.length);
      } else {
        setUsers(response.users || []);
        setTotal(response.total || 0);
      }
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

  // Edit flow: useRowCrud owns editing + form + submitting + delete.
  const crud = useRowCrud({
    api: {
      update: (id, payload) => adminOpsApi.adminUsers.update(id, payload),
      delete: (id) => adminOpsApi.adminUsers.delete(id),
    },
    emptyForm: { name: '', email: '', role: 'staff', isActive: true },
    toForm: (row) => ({
      name: row.name || '',
      email: row.email || '',
      role: row.role || 'staff',
      isActive: !!row.isActive,
    }),
    // Server only wants the four editable fields; email change is allowed.
    toPayload: (form) => ({
      name: form.name,
      email: form.email,
      role: form.role,
      isActive: form.isActive,
    }),
    onAfterMutate: async (mode, row) => {
      if (mode === 'update') {
        showMessage('success', 'Administrator Updated', 'Changes have been saved.');
        setIsEditOpen(false);
        crud.reset();
      } else if (mode === 'delete') {
        showMessage('success', 'Administrator Removed', `${row?.name || 'User'}'s access has been revoked.`);
      }
      fetchUsers();
    },
  });

  const openEdit = (row) => { crud.openEdit(row); setIsEditOpen(true); };
  const closeEdit = () => {
    if (crud.submitting) return;
    setIsEditOpen(false);
    crud.reset();
  };

  const handleEditSubmit = async (e) => {
    try {
      await crud.handleSubmit(e);
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    }
  };

  const confirmDeleteRow = async () => {
    try {
      await crud.confirmDelete();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    }
  };

  // Create flow — kept local (password + role selection + fresh validation).
  const handleCreate = async (e) => {
    e.preventDefault();
    if (createData.password.length < 8) {
      showMessage('warning', 'Password Too Short', 'Password must be at least 8 characters.');
      return;
    }
    setActionLoading(true);
    try {
      await adminOpsApi.adminUsers.create(createData);
      showMessage('success', 'Administrator Created', `${createData.name} can now sign in.`);
      setIsCreateOpen(false);
      setCreateData({ name: '', email: '', role: 'staff', password: '' });
      fetchUsers();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Password reset — kept local (cross-field confirmation check).
  const openPasswordReset = (row) => { setPasswordTarget(row); setIsPasswordOpen(true); };
  const closePasswordReset = () => {
    if (actionLoading) return;
    setIsPasswordOpen(false);
    setNewPassword('');
    setConfirmPassword('');
    setPasswordTarget(null);
  };
  const handlePasswordReset = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      showMessage('warning', 'Password Too Short', 'Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showMessage('warning', "Passwords Don't Match", 'Re-enter the new password in both fields.');
      return;
    }
    setActionLoading(true);
    try {
      await adminOpsApi.adminUsers.updatePassword(passwordTarget.id, newPassword);
      showMessage('success', 'Password Updated', 'The administrator can sign in with the new password.');
      closePasswordReset();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    } finally {
      setActionLoading(false);
    }
  };

  // Revoke-sessions is non-destructive (the admin can log back in), so no
  // confirmation modal — same lightweight pattern it had before.
  const handleRevokeSessions = async (row) => {
    try {
      const { sessionsRevoked } = await adminOpsApi.adminUsers.revokeSessions(row.id);
      showMessage(
        'success',
        'Sessions Ended',
        sessionsRevoked > 0
          ? `${row.name} has been signed out of ${sessionsRevoked} active session(s).`
          : `${row.name} had no active sessions.`,
      );
    } catch (err) {
      showMessage('error', 'Failed to End Sessions', err.message);
    }
  };

  const setEditField = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked
      : key === 'isActive' ? (e.target.value === 'true')
      : e.target.value;
    crud.setForm((f) => ({ ...f, [key]: value }));
  };

  return (
    <div className="admin-users-container animate-fade-in">
      <div className="page-head">
        <div>
          <ol className="crumbs"><li>Workspace</li><li aria-current="page">Admin Users</li></ol>
          <h1>Admin Users</h1>
          <p className="sub">{total} administrator{total === 1 ? '' : 's'}</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn-primary btn-sm" onClick={() => setIsCreateOpen(true)}>
            <UserPlus size={14} /> Create Account
          </button>
        </div>
      </div>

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

      <div className="card">
        <DataTable
          loading={loading}
          columns={[
            { key: 'name', label: 'Administrator', render: (val, row) => (
              <div className="user-profile-cell">
                <div className={`avatar-box ${row.role}`}>{val.charAt(0).toUpperCase()}</div>
                <div className="profile-info">
                  <span className="profile-name">{val}</span>
                  <span className="profile-email">{row.email}</span>
                </div>
              </div>
            )},
            { key: 'role', label: 'Role', render: (val) => (
              <StatusBadge tone={val === 'admin' ? 'info' : 'neutral'} icon={val === 'admin' ? <ShieldCheck size={12} /> : <Shield size={12} />} label={val.replace('_', ' ').toUpperCase()} />
            )},
            { key: 'access', label: 'Access', render: (_val, row) => {
              const access = ROLE_ACCESS[row.role] || { label: 'Standard access', tone: 'mute' };
              return <span className={`pill ${access.tone}`}>{access.label}</span>;
            }},
            { key: 'isActive', label: 'Status', render: (val) => (
              <StatusBadge tone={val ? 'success' : 'error'} label={val ? 'Authorized' : 'Denied'} />
            )},
            { key: 'lastLogin', label: 'Last Active', render: (val) => val ? DateTime.fromISO(val).toRelative() : 'Never' },
          ]}
          data={users}
          page={page}
          totalPages={Math.ceil(total / limit) || 1}
          onPageChange={setPage}
          emptyState={<EmptyState icon={<UserPlus size={40} />} title="No admin users found" description="Adjust your search or filters." />}
          actions={(row) => (
            <div className="action-matrix">
              <button className="icon-btn" title="Edit" onClick={() => openEdit(row)}><Edit2 size={14} /></button>
              <button className="icon-btn" title="Reset password" onClick={() => openPasswordReset(row)}><Key size={14} /></button>
              <button className="icon-btn" title="Sign out everywhere" onClick={() => handleRevokeSessions(row)}><LogOut size={14} /></button>
              <button className="icon-btn danger" title="Delete" onClick={() => crud.askDelete(row)}><Trash2 size={14} /></button>
            </div>
          )}
          mobileCardRenderer={(row, _cols, actions) => (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 'var(--sp-3)', marginBottom: 'var(--sp-2)' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '.9rem' }}>{row.name}</div>
                  <div style={{ fontSize: '.75rem', color: 'var(--text-muted)' }}>{row.email}</div>
                </div>
                <StatusBadge tone={row.role === 'admin' ? 'info' : 'neutral'} label={row.role.replace('_', ' ').toUpperCase()} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 'var(--sp-3)', alignItems: 'center', fontSize: '.8rem', color: 'var(--text-secondary)' }}>
                  <StatusBadge tone={row.isActive ? 'success' : 'error'} label={row.isActive ? 'Authorized' : 'Denied'} />
                  <span>{row.lastLogin ? DateTime.fromISO(row.lastLogin).toRelative() : 'Never'}</span>
                </div>
                {actions && <div style={{ display: 'flex', gap: 'var(--sp-2)' }}>{actions(row)}</div>}
              </div>
            </div>
          )}
        />
      </div>

      {/* --- MODALS --- */}
      <Drawer isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} title="New Admin User" width={480}>
        <form className="admin-users-form" onSubmit={handleCreate}>
          <FormField label="Full Name" required>
            <input type="text" required value={createData.name} onChange={(e) => setCreateData({ ...createData, name: e.target.value })} />
          </FormField>
          <FormField label="Email" required>
            <input type="email" required value={createData.email} onChange={(e) => setCreateData({ ...createData, email: e.target.value })} />
          </FormField>
          <FormField label="Role" required>
            <select value={createData.role} onChange={(e) => setCreateData({ ...createData, role: e.target.value })}>
              <option value="staff">Staff</option>
              <option value="shop_manager">Shop Manager</option>
              <option value="admin">Super Admin</option>
              <option value="auditor">Internal Auditor</option>
            </select>
          </FormField>
          <FormField label="Password" required>
            <input type="password" required value={createData.password} onChange={(e) => setCreateData({ ...createData, password: e.target.value })} />
          </FormField>
          <div className="admin-users-form__actions">
            <button type="button" className="btn btn--outline" onClick={() => setIsCreateOpen(false)} disabled={actionLoading}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={actionLoading}>
              {actionLoading ? <Loader2 size={14} className="spin" /> : null}
              <span>{actionLoading ? 'Creating…' : 'Create Account'}</span>
            </button>
          </div>
        </form>
      </Drawer>

      {/* Edit Drawer — now driven by useRowCrud */}
      <Drawer isOpen={isEditOpen && !!crud.editing} onClose={closeEdit} title="Account Settings" width={480}>
        {crud.editing && (
          <form className="admin-users-form" onSubmit={handleEditSubmit}>
            <FormField label="Name">
              <input type="text" value={crud.form.name} onChange={setEditField('name')} />
            </FormField>
            <FormField label="Email" required>
              <input type="email" required value={crud.form.email} onChange={setEditField('email')} />
            </FormField>
            <FormField label="Role">
              <select value={crud.form.role} onChange={setEditField('role')}>
                <option value="staff">Staff</option>
                <option value="shop_manager">Shop Manager</option>
                <option value="admin">Super Admin</option>
                <option value="auditor">Internal Auditor</option>
              </select>
            </FormField>
            <FormField label="Access">
              <select value={crud.form.isActive ? 'true' : 'false'} onChange={setEditField('isActive')}>
                <option value="true">Grant Access</option>
                <option value="false">Revoke Access</option>
              </select>
            </FormField>
            <div className="admin-users-form__actions">
              <button type="button" className="btn btn--outline" onClick={closeEdit} disabled={crud.submitting}>Cancel</button>
              <button type="submit" className="btn btn--primary" disabled={crud.submitting}>
                {crud.submitting ? <Loader2 size={14} className="spin" /> : null}
                <span>{crud.submitting ? 'Saving…' : 'Save Changes'}</span>
              </button>
            </div>
          </form>
        )}
      </Drawer>

      {/* Password Reset Drawer — kept local because of cross-field validation. */}
      <Drawer isOpen={isPasswordOpen && !!passwordTarget} onClose={closePasswordReset} title="Reset Password" width={480}>
        {passwordTarget && (
          <form className="admin-users-form" onSubmit={handlePasswordReset}>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '20px' }}>
              Update credentials for <strong>{passwordTarget.name}</strong>
            </p>
            <FormField label="New Password" required>
              <input type="password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </FormField>
            <FormField label="Confirm Password" required>
              <input type="password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            </FormField>
            <div className="admin-users-form__actions">
              <button type="button" className="btn btn--outline" onClick={closePasswordReset} disabled={actionLoading}>Cancel</button>
              <button type="submit" className="btn btn--primary" disabled={actionLoading}>
                {actionLoading ? <Loader2 size={14} className="spin" /> : null}
                <span>{actionLoading ? 'Updating…' : 'Update Password'}</span>
              </button>
            </div>
          </form>
        )}
      </Drawer>

      {/* Delete confirmation — now via shared ConfirmDelete */}
      <ConfirmDelete
        isOpen={!!crud.deleteTarget}
        title={crud.deleteTarget ? `Revoke ${crud.deleteTarget.name}'s access?` : 'Revoke access?'}
        confirmLabel="Confirm Removal"
        body={
          crud.deleteTarget ? (
            <p>
              You are about to remove <strong>{crud.deleteTarget.name}</strong>.
              This action will permanently revoke all system access and cannot be undone.
            </p>
          ) : null
        }
        onCancel={crud.cancelDelete}
        onConfirm={confirmDeleteRow}
        busy={crud.deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        /* Mobile-first. The .page-head breadcrumb header stays because it's
           deliberately different from the rest of the admin — users need a
           sense of workspace location when managing peers. The filter row
           and delete flow are now shared (FilterBar + ConfirmDelete). */
        .admin-users-container {
          padding: var(--sp-5, 20px);
          max-width: 1400px;
          margin: 0 auto;
          min-height: 100vh;
        }

        .page-head {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: var(--sp-3, 12px);
          padding-bottom: var(--sp-4, 16px);
          margin-bottom: var(--sp-5, 20px);
          border-bottom: 1px solid var(--border-low);
        }
        .page-head h1 { font-size: 1.5rem; margin: 0; }
        .page-head .sub { color: var(--text-muted); font-size: .85rem; margin-top: var(--sp-2, 8px); }
        .crumbs { display: flex; align-items: center; gap: var(--sp-2, 8px); font-size: .72rem; letter-spacing: .18em; text-transform: uppercase; color: var(--text-muted); margin: 0 0 var(--sp-2, 8px); padding: 0; }
        .crumbs li { list-style: none; display: flex; align-items: center; gap: var(--sp-2, 8px); }
        .crumbs li + li::before { content: "/"; color: var(--border-strong); }
        .crumbs [aria-current] { color: var(--y-base); }
        .head-actions { display: flex; align-items: center; gap: var(--sp-3, 12px); }
        .head-actions .btn-primary { width: 100%; }

        .btn-primary {
          display: inline-flex; align-items: center; justify-content: center; gap: var(--sp-2, 8px);
          min-height: 44px; padding: 0 var(--sp-5, 20px);
          border-radius: var(--r, 8px); font-size: .86rem; font-weight: 500;
          letter-spacing: .06em; text-transform: uppercase;
          border: 1px solid transparent; cursor: pointer;
          background: var(--y-base); color: var(--text-inverse);
          transition: all var(--t-fast) var(--ease); white-space: nowrap;
        }
        .btn-primary:hover { background: var(--y-hover); box-shadow: 0 6px 22px rgba(var(--y-rgb), .3); }
        .btn-sm { min-height: 40px; padding: 0 var(--sp-4, 16px); font-size: .74rem; }
        .btn-primary:focus-visible { outline: none; box-shadow: 0 0 0 3px var(--y-glow); }

        .pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 11px; border-radius: var(--r-pill); font-size: .7rem; letter-spacing: .1em; text-transform: uppercase; border: 1px solid; white-space: nowrap; }
        .pill::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: currentColor; flex: none; }
        .pill.gold { color: var(--y-base); border-color: rgba(var(--y-rgb), .45); background: rgba(var(--y-rgb), .12); }
        .pill.info { color: var(--info); border-color: rgba(var(--info-rgb), .4); background: rgba(var(--info-rgb), .09); }
        .pill.mute { color: var(--text-muted); border-color: var(--border-default); }
        .pill.bad { color: var(--error); border-color: rgba(var(--bad-rgb), .4); background: rgba(var(--bad-rgb), .09); }

        .card .modern-table th { font-size: .66rem; letter-spacing: .14em; }
        .card .modern-table td, .card .modern-table th { padding: 12px var(--sp-4); }

        .user-profile-cell { display: flex; align-items: center; gap: 16px; }
        .avatar-box { width: 44px; height: 44px; border-radius: var(--r); display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 1.2rem; color: var(--text-inverse); }
        .avatar-box.admin { background: linear-gradient(135deg, var(--y-base), var(--y-dark)); }
        .avatar-box.staff { background: var(--bg-elevated); color: var(--text-secondary); border: 1px solid var(--border-default); }

        .profile-info { display: flex; flex-direction: column; }
        .profile-name { font-weight: 700; color: var(--text-primary); font-size: 0.95rem; }
        .profile-email { font-size: 0.75rem; color: var(--text-muted); }

        .action-matrix { display: flex; gap: 8px; flex-wrap: wrap; }

        @keyframes spin { to { transform: rotate(360deg); } }
        .spin { animation: spin 1s linear infinite; }

        .admin-users-form { display: flex; flex-direction: column; gap: 20px; }
        .admin-users-form__actions {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
          margin-top: var(--sp-2, 8px);
        }
        .admin-users-form__actions .btn { width: 100%; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; }

        @media (min-width: 640px) {
          .page-head {
            flex-direction: row;
            align-items: flex-end;
            justify-content: space-between;
            gap: var(--sp-5, 20px);
            flex-wrap: wrap;
          }
          .head-actions .btn-primary { width: auto; }
          .page-head h1 { font-size: 2rem; }
          .admin-users-form__actions { flex-direction: row; justify-content: flex-end; }
          .admin-users-form__actions .btn { width: auto; min-height: 40px; }
        }
        @media (min-width: 1024px) {
          .admin-users-container { padding: 40px; }
        }
      `}} />
    </div>
  );
}

export default AdminUsers;
