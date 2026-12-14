import { useState, useEffect, useMemo, useCallback } from 'react';
import { adminOpsApi } from '../services/api';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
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
  Truck, Plus, Save, Loader2, Trash2, X, RotateCcw, Power,
} from 'lucide-react';

// Settings-style re-skin — same card stack treatment as Suppliers.
// Each courier is a WorkspaceCard; per-card Save + dirty tracking +
// inline Enable/Disable action. key is immutable after creation (server
// rejects attempts to change it), so the key field disables on edit.

const EMPTY_FORM = { key: '', name: '', trackingUrlTemplate: '', estimatedDays: '' };

const TABS = [
  { id: 'all', label: 'All couriers', icon: Truck },
];

const slugifyKey = (s) =>
  (s || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');

const pickFields = (m) => ({
  key: m.key || '',
  name: m.name || '',
  trackingUrlTemplate: m.trackingUrlTemplate || '',
  estimatedDays: m.estimatedDays?.toString() || '',
});

const flatten = (formsById) => {
  const out = {};
  for (const id of Object.keys(formsById || {})) {
    const f = formsById[id] || {};
    for (const k of ['key', 'name', 'trackingUrlTemplate', 'estimatedDays']) {
      out[`${id}.${k}`] = f[k] || '';
    }
  }
  return out;
};

export function ShippingMethods() {
  const { showMessage } = useMessaging();
  const [methods, setMethods] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  const [baselines, setBaselines] = useState({});
  const [forms, setForms] = useState({});
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [saving, setSaving] = useState({});
  const [togglingId, setTogglingId] = useState(null);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [newDraft, setNewDraft] = useState(null);
  const [creating, setCreating] = useState(false);

  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS);

  const fetchMethods = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminOpsApi.shippingMethods.list();
      const next = Array.isArray(data) ? data : [];
      setMethods(next);
      setBaselines(() => {
        const b = {};
        for (const m of next) b[m.id] = pickFields(m);
        return b;
      });
      setForms((prev) => {
        const f = {};
        for (const m of next) f[m.id] = prev[m.id] || pickFields(m);
        return f;
      });
      setCollapsed((prev) => (prev.size === 0 ? new Set(next.map((m) => m.id)) : prev));
    } catch (err) {
      console.error('Failed to fetch shipping methods:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load shipping methods. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchMethods(); }, [fetchMethods]);

  const currentFlat = useMemo(() => flatten(forms), [forms]);
  const baselineFlat = useMemo(() => flatten(baselines), [baselines]);
  const { isDirty: isKeyDirty, anyDirty } = useDirtyKeys(currentFlat, baselineFlat);

  const isMethodDirty = (id) =>
    ['key', 'name', 'trackingUrlTemplate', 'estimatedDays']
      .some((k) => isKeyDirty(`${id}.${k}`));

  useBeforeUnloadDirty(anyDirty || !!newDraft);

  const toggleCollapsed = (id) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const setField = (id, key) => (e) => {
    const value = e.target.value;
    setForms((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [key]: value } }));
  };

  const resetMethod = (id) => {
    setForms((prev) => ({ ...prev, [id]: { ...baselines[id] } }));
  };

  const saveMethod = async (id) => {
    const form = forms[id];
    if (!form?.name?.trim()) {
      showMessage('warning', 'Name required', 'A courier needs a name.');
      return;
    }
    setSaving((prev) => ({ ...prev, [id]: true }));
    // Edit mode omits `key` — immutable server-side.
    const snapshot = {
      name: form.name.trim(),
      trackingUrlTemplate: form.trackingUrlTemplate || null,
      estimatedDays: form.estimatedDays || null,
    };
    try {
      const updated = await adminOpsApi.shippingMethods.update(id, snapshot);
      setBaselines((prev) => ({ ...prev, [id]: pickFields(updated || { ...form, ...snapshot }) }));
      setMethods((prev) => prev.map((m) => (m.id === id ? { ...m, ...(updated || snapshot) } : m)));
      showMessage('success', 'Courier Updated', `${form.name.trim()} has been saved.`);
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    } finally {
      setSaving((prev) => ({ ...prev, [id]: false }));
    }
  };

  const toggleActive = async (method) => {
    setTogglingId(method.id);
    try {
      await adminOpsApi.shippingMethods.update(method.id, { active: !method.active });
      showMessage(
        'success',
        method.active ? 'Courier Disabled' : 'Courier Enabled',
        `${method.name} is now ${method.active ? 'hidden from' : 'available for'} future dispatches.`,
      );
      await fetchMethods();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    } finally {
      setTogglingId(null);
    }
  };

  const askDelete = (m) => setDeleteTarget(m);
  const cancelDelete = () => { if (!deleting) setDeleteTarget(null); };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await adminOpsApi.shippingMethods.delete(deleteTarget.id);
      showMessage('success', 'Courier Removed', `${deleteTarget.name} has been deleted.`);
      setDeleteTarget(null);
      await fetchMethods();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  // ── New courier ──
  const openNewDraft = () => setNewDraft({ form: { ...EMPTY_FORM } });
  const closeNewDraft = () => { if (!creating) setNewDraft(null); };

  const setNewField = (key) => (e) => {
    const value = e.target.value;
    setNewDraft((prev) => {
      if (!prev) return prev;
      // Auto-derive key from name while the admin is still typing — stops
      // as soon as they touch the key field.
      if (key === 'name') {
        return {
          ...prev,
          form: {
            ...prev.form,
            name: value,
            key: prev.form.key || slugifyKey(value),
          },
        };
      }
      return { ...prev, form: { ...prev.form, [key]: value } };
    });
  };

  const submitNew = async () => {
    if (!newDraft?.form?.name?.trim()) {
      showMessage('warning', 'Name required', 'A courier needs a name.');
      return;
    }
    if (!newDraft.form.key?.trim()) {
      showMessage('warning', 'Key required', 'A courier needs an internal key.');
      return;
    }
    setCreating(true);
    try {
      await adminOpsApi.shippingMethods.create({
        key: newDraft.form.key,
        name: newDraft.form.name,
        trackingUrlTemplate: newDraft.form.trackingUrlTemplate || undefined,
        estimatedDays: newDraft.form.estimatedDays || undefined,
      });
      showMessage('success', 'Courier Added', `${newDraft.form.name} has been saved.`);
      setNewDraft(null);
      await fetchMethods();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    } finally {
      setCreating(false);
    }
  };

  const filteredMethods = useMemo(() => {
    const q = searchTerm.toLowerCase();
    if (!q) return methods;
    return methods.filter((m) =>
      m.name.toLowerCase().includes(q) || m.key.toLowerCase().includes(q),
    );
  }, [methods, searchTerm]);

  return (
    <div className="ws-page shipping-methods-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><Truck size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Fulfilment Network</p>
        <h1 className="ws-hero__title">Shipping Methods</h1>
        <p className="ws-hero__sub">
          Couriers available for order dispatch and fulfillment tracking.
          <br />
          <span className="ws-hero__sub--muted">
            Each courier saves independently — your edits in one card won't affect another.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      <div className="ws-list-actions">
        <button
          className="btn btn--primary btn--sm"
          onClick={openNewDraft}
          disabled={!!newDraft}
        >
          <Plus size={15} /> Add Courier
        </button>
      </div>

      <WorkspaceTabs
        tabs={TABS.map((t) => ({ ...t, dirty: anyDirty || !!newDraft }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Shipping method sections"
        panelIdPrefix="shipping-panel"
      />

      <FilterBar
        search={searchTerm}
        onSearchChange={setSearchTerm}
        onClear={() => setSearchTerm('')}
        placeholder="Search by name or key…"
      />

      <div
        className="ws-stack"
        role="tabpanel"
        id={`shipping-panel-${activeTab}`}
        aria-labelledby={`ws-tab-${activeTab}`}
      >
        {newDraft && (
          <NewCourierCard
            form={newDraft.form}
            onField={setNewField}
            onCancel={closeNewDraft}
            onSave={submitNew}
            saving={creating}
          />
        )}

        {loading ? (
          <LoadingState label="Loading shipping methods..." />
        ) : filteredMethods.length === 0 ? (
          <EmptyState
            icon={<Truck size={40} />}
            title={searchTerm ? 'No matching couriers' : 'No couriers configured'}
            description={searchTerm ? 'Try a different search term.' : 'Add a courier to enable order dispatch.'}
          />
        ) : (
          filteredMethods.map((m) => {
            const dirty = isMethodDirty(m.id);
            const busy = !!saving[m.id];
            const toggling = togglingId === m.id;
            const form = forms[m.id] || pickFields(m);
            return (
              <WorkspaceCard
                key={m.id}
                id={`courier-${m.id}`}
                bodyIdPrefix="shipping"
                icon={Truck}
                title={form.name || m.name || 'Unnamed courier'}
                subtitle={buildCourierSubtitle(m, form)}
                collapsed={collapsed.has(m.id)}
                onToggle={() => toggleCollapsed(m.id)}
                dirty={dirty}
                headerRight={
                  <>
                    {dirty && <WorkspaceDirtyBadge />}
                    <StatusBadge tone={m.active ? 'success' : 'neutral'} label={m.active ? 'Active' : 'Disabled'} />
                  </>
                }
                footer={
                  <>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => toggleActive(m)}
                      disabled={busy || toggling || dirty}
                      title={dirty ? 'Save or reset your changes first' : ''}
                    >
                      {toggling ? <Loader2 size={14} className="spin" /> : <Power size={14} />}
                      <span>{m.active ? 'Disable' : 'Enable'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => askDelete(m)}
                      disabled={busy}
                    >
                      <Trash2 size={14} /> <span>Delete</span>
                    </button>
                    {dirty && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm ws-reset-btn"
                        onClick={() => resetMethod(m.id)}
                        disabled={busy}
                      >
                        <RotateCcw size={14} /> <span>Reset</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn--primary ws-save-btn"
                      disabled={busy || !dirty}
                      onClick={() => saveMethod(m.id)}
                      aria-label={`Save ${form.name || m.name}`}
                    >
                      {busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                      <span>{busy ? 'Saving…' : 'Save Changes'}</span>
                    </button>
                  </>
                }
              >
                <div className="courier-form">
                  <FormField label="Courier Name" required>
                    <input type="text" value={form.name} onChange={setField(m.id, 'name')} />
                  </FormField>
                  <FormField label="Key (used internally)" hint="Key cannot be changed after creation.">
                    <input type="text" value={form.key} disabled />
                  </FormField>
                  <FormField label="Tracking URL Template" hint="Use {trackingNumber} as a placeholder.">
                    <input
                      type="text"
                      value={form.trackingUrlTemplate}
                      onChange={setField(m.id, 'trackingUrlTemplate')}
                      placeholder="https://example.com/track/{trackingNumber}"
                    />
                  </FormField>
                  <FormField label="Estimated Delivery Days">
                    <input
                      type="number"
                      min="1"
                      value={form.estimatedDays}
                      onChange={setField(m.id, 'estimatedDays')}
                      placeholder="3"
                    />
                  </FormField>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      <ConfirmDelete
        isOpen={!!deleteTarget}
        title={deleteTarget ? `Delete "${deleteTarget.name}"?` : 'Delete courier?'}
        body={<p>Historical orders keep their courier name; this only removes it from future dispatches.</p>}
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

        .courier-form { display: flex; flex-direction: column; gap: var(--sp-3, 12px); }

        @media (min-width: 640px) {
          .ws-list-actions { justify-content: flex-end; }
          .ws-list-actions > * { flex: 0 0 auto; }
        }
      `}} />
    </div>
  );
}

function buildCourierSubtitle(m, form) {
  const parts = [];
  parts.push(form.key || m.key);
  if (form.estimatedDays || m.estimatedDays) parts.push(`Est. ${form.estimatedDays || m.estimatedDays} days`);
  return parts.join(' · ');
}

// ── New courier card ──
function NewCourierCard({ form, onField, onCancel, onSave, saving }) {
  const canSave = !!form.name?.trim() && !!form.key?.trim() && !saving;
  return (
    <WorkspaceCard
      id="new-courier"
      bodyIdPrefix="shipping"
      icon={Plus}
      title="Add courier"
      className="ws-card--new"
      headerRight={
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={onCancel}
          disabled={saving}
          aria-label="Cancel"
        >
          <X size={14} />
        </button>
      }
      footer={
        <>
          <button type="button" className="btn btn--outline btn--sm" onClick={onCancel} disabled={saving}>Cancel</button>
          <button type="button" className="btn btn--primary ws-save-btn" onClick={onSave} disabled={!canSave}>
            {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
            <span>{saving ? 'Saving…' : 'Add Courier'}</span>
          </button>
        </>
      }
    >
      <div className="courier-form">
        <FormField label="Courier Name" required>
          <input type="text" value={form.name} onChange={onField('name')} placeholder="e.g. The Courier Guy" autoFocus />
        </FormField>
        <FormField label="Key (used internally, no spaces)" required hint="Auto-derived from the name; edit to customise.">
          <input type="text" value={form.key} onChange={onField('key')} placeholder="THE_COURIER_GUY" />
        </FormField>
        <FormField label="Tracking URL Template" hint="Use {trackingNumber} as a placeholder.">
          <input type="text" value={form.trackingUrlTemplate} onChange={onField('trackingUrlTemplate')} placeholder="https://example.com/track/{trackingNumber}" />
        </FormField>
        <FormField label="Estimated Delivery Days">
          <input type="number" min="1" value={form.estimatedDays} onChange={onField('estimatedDays')} placeholder="3" />
        </FormField>
      </div>
    </WorkspaceCard>
  );
}

export default ShippingMethods;
