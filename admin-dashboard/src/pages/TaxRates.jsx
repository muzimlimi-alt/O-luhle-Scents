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
  Percent, Plus, Save, Loader2, Trash2, X, RotateCcw, Power,
} from 'lucide-react';

// Settings-style re-skin. Rate × 100 conversion happens at the pickFields
// / snapshot boundary so the form shows "15" while the server stores
// 0.15. Default-rate checkbox lives inline inside the card body.

const EMPTY_FORM = { name: '', rate: '', region: '', isDefault: false };

const TABS = [
  { id: 'all', label: 'All rates', icon: Percent },
];

const pickFields = (r) => ({
  name: r.name || '',
  rate: r.rate != null ? (Number(r.rate) * 100).toString() : '',
  region: r.region || '',
  isDefault: !!r.isDefault,
});

const flatten = (formsById) => {
  const out = {};
  for (const id of Object.keys(formsById || {})) {
    const f = formsById[id] || {};
    for (const k of ['name', 'rate', 'region', 'isDefault']) {
      out[`${id}.${k}`] = typeof f[k] === 'boolean' ? String(f[k]) : (f[k] || '');
    }
  }
  return out;
};

export function TaxRates() {
  const { showMessage } = useMessaging();
  const [rates, setRates] = useState([]);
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

  const fetchRates = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminOpsApi.taxRates.list();
      const next = Array.isArray(data) ? data : [];
      setRates(next);
      setBaselines(() => {
        const b = {};
        for (const r of next) b[r.id] = pickFields(r);
        return b;
      });
      setForms((prev) => {
        const f = {};
        for (const r of next) f[r.id] = prev[r.id] || pickFields(r);
        return f;
      });
      setCollapsed((prev) => (prev.size === 0 ? new Set(next.map((r) => r.id)) : prev));
    } catch (err) {
      console.error('Failed to fetch tax rates:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load tax rates. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchRates(); }, [fetchRates]);

  const currentFlat = useMemo(() => flatten(forms), [forms]);
  const baselineFlat = useMemo(() => flatten(baselines), [baselines]);
  const { isDirty: isKeyDirty, anyDirty } = useDirtyKeys(currentFlat, baselineFlat);

  const isRateDirty = (id) =>
    ['name', 'rate', 'region', 'isDefault'].some((k) => isKeyDirty(`${id}.${k}`));

  useBeforeUnloadDirty(anyDirty || !!newDraft);

  const toggleCollapsed = (id) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const setField = (id, key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForms((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [key]: value } }));
  };

  const resetRate = (id) => {
    setForms((prev) => ({ ...prev, [id]: { ...baselines[id] } }));
  };

  const saveRate = async (id) => {
    const form = forms[id];
    if (!form?.name?.trim()) {
      showMessage('warning', 'Name required', 'A tax rate needs a name.');
      return;
    }
    setSaving((prev) => ({ ...prev, [id]: true }));
    const snapshot = {
      name: form.name.trim(),
      rate: parseFloat(form.rate) / 100,
      region: form.region || null,
      isDefault: form.isDefault,
    };
    try {
      const updated = await adminOpsApi.taxRates.update(id, snapshot);
      setBaselines((prev) => ({ ...prev, [id]: pickFields(updated || { ...form, ...snapshot }) }));
      setRates((prev) => prev.map((r) => (r.id === id ? { ...r, ...(updated || snapshot) } : r)));
      showMessage('success', 'Tax Rate Saved', `${form.name.trim()} has been saved.`);
    } catch (err) {
      showMessage('error', 'Save Failed', err.message);
    } finally {
      setSaving((prev) => ({ ...prev, [id]: false }));
    }
  };

  const toggleActive = async (rate) => {
    setTogglingId(rate.id);
    try {
      await adminOpsApi.taxRates.update(rate.id, { active: !rate.active });
      showMessage(
        'success',
        rate.active ? 'Tax Rate Disabled' : 'Tax Rate Enabled',
        `${rate.name} is now ${rate.active ? 'disabled' : 'active'}.`,
      );
      await fetchRates();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    } finally {
      setTogglingId(null);
    }
  };

  const askDelete = (r) => setDeleteTarget(r);
  const cancelDelete = () => { if (!deleting) setDeleteTarget(null); };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await adminOpsApi.taxRates.delete(deleteTarget.id);
      showMessage('success', 'Tax Rate Deleted', `${deleteTarget.name} has been removed.`);
      setDeleteTarget(null);
      await fetchRates();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  // ── New rate ──
  const openNewDraft = () => setNewDraft({ form: { ...EMPTY_FORM } });
  const closeNewDraft = () => { if (!creating) setNewDraft(null); };
  const setNewField = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setNewDraft((prev) => (prev ? { ...prev, form: { ...prev.form, [key]: value } } : prev));
  };
  const submitNew = async () => {
    if (!newDraft?.form?.name?.trim()) {
      showMessage('warning', 'Name required', 'A tax rate needs a name.');
      return;
    }
    setCreating(true);
    try {
      await adminOpsApi.taxRates.create({
        name: newDraft.form.name.trim(),
        rate: parseFloat(newDraft.form.rate) / 100,
        region: newDraft.form.region || null,
        isDefault: newDraft.form.isDefault,
      });
      showMessage('success', 'Tax Rate Added', `${newDraft.form.name} is now active.`);
      setNewDraft(null);
      await fetchRates();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    } finally {
      setCreating(false);
    }
  };

  const filteredRates = useMemo(() => {
    const q = searchTerm.toLowerCase();
    if (!q) return rates;
    return rates.filter((r) =>
      r.name.toLowerCase().includes(q) || (r.region || '').toLowerCase().includes(q),
    );
  }, [rates, searchTerm]);

  return (
    <div className="ws-page tax-rates-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><Percent size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Compliance</p>
        <h1 className="ws-hero__title">Tax Rates</h1>
        <p className="ws-hero__sub">
          Applied automatically to checkout and admin-created orders based on region.
          <br />
          <span className="ws-hero__sub--muted">
            Each rate saves independently — your edits in one card won't affect another.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      <div className="ws-list-actions">
        <button className="btn btn--primary btn--sm" onClick={openNewDraft} disabled={!!newDraft}>
          <Plus size={15} /> Add Tax Rate
        </button>
      </div>

      <WorkspaceTabs
        tabs={TABS.map((t) => ({ ...t, dirty: anyDirty || !!newDraft }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Tax rate sections"
        panelIdPrefix="tax-rates-panel"
      />

      <FilterBar
        search={searchTerm}
        onSearchChange={setSearchTerm}
        onClear={() => setSearchTerm('')}
        placeholder="Search by name or region…"
      />

      <div className="ws-stack" role="tabpanel" id={`tax-rates-panel-${activeTab}`} aria-labelledby={`ws-tab-${activeTab}`}>
        {newDraft && (
          <NewRateCard
            form={newDraft.form}
            onField={setNewField}
            onCancel={closeNewDraft}
            onSave={submitNew}
            saving={creating}
          />
        )}

        {loading ? (
          <LoadingState label="Loading tax rates..." />
        ) : filteredRates.length === 0 ? (
          <EmptyState
            icon={<Percent size={40} />}
            title={searchTerm ? 'No matching rates' : 'No tax rates configured'}
            description={searchTerm ? 'Try a different search term.' : 'Orders will be created with no tax applied until a rate is added.'}
          />
        ) : (
          filteredRates.map((r) => {
            const dirty = isRateDirty(r.id);
            const busy = !!saving[r.id];
            const toggling = togglingId === r.id;
            const form = forms[r.id] || pickFields(r);
            return (
              <WorkspaceCard
                key={r.id}
                id={`rate-${r.id}`}
                bodyIdPrefix="tax-rates"
                icon={Percent}
                title={form.name || r.name || 'Unnamed rate'}
                subtitle={buildRateSubtitle(r, form)}
                collapsed={collapsed.has(r.id)}
                onToggle={() => toggleCollapsed(r.id)}
                dirty={dirty}
                headerRight={
                  <>
                    {dirty && <WorkspaceDirtyBadge />}
                    {r.isDefault && <StatusBadge tone="info" label="Default" />}
                    <StatusBadge tone={r.active ? 'success' : 'neutral'} label={r.active ? 'Active' : 'Disabled'} />
                  </>
                }
                footer={
                  <>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => toggleActive(r)}
                      disabled={busy || toggling || dirty}
                      title={dirty ? 'Save or reset your changes first' : ''}
                    >
                      {toggling ? <Loader2 size={14} className="spin" /> : <Power size={14} />}
                      <span>{r.active ? 'Disable' : 'Enable'}</span>
                    </button>
                    <button type="button" className="btn btn--outline btn--sm" onClick={() => askDelete(r)} disabled={busy}>
                      <Trash2 size={14} /> <span>Delete</span>
                    </button>
                    {dirty && (
                      <button type="button" className="btn btn--ghost btn--sm ws-reset-btn" onClick={() => resetRate(r.id)} disabled={busy}>
                        <RotateCcw size={14} /> <span>Reset</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn--primary ws-save-btn"
                      disabled={busy || !dirty}
                      onClick={() => saveRate(r.id)}
                      aria-label={`Save ${form.name || r.name}`}
                    >
                      {busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                      <span>{busy ? 'Saving…' : 'Save Changes'}</span>
                    </button>
                  </>
                }
              >
                <div className="tax-rate-form">
                  <FormField label="Name" required>
                    <input type="text" value={form.name} onChange={setField(r.id, 'name')} placeholder="e.g. VAT" />
                  </FormField>
                  <FormField label="Rate (%)" required>
                    <input type="number" step="0.01" min="0" max="100" value={form.rate} onChange={setField(r.id, 'rate')} placeholder="15" />
                  </FormField>
                  <FormField label="Region" hint="Leave blank to apply everywhere, or set as the default below.">
                    <input type="text" value={form.region} onChange={setField(r.id, 'region')} placeholder="Western Cape" />
                  </FormField>
                  <label className="tax-default-check">
                    <input type="checkbox" checked={!!form.isDefault} onChange={setField(r.id, 'isDefault')} />
                    Use as the default rate when no region matches
                  </label>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      <ConfirmDelete
        isOpen={!!deleteTarget}
        title={deleteTarget ? `Delete "${deleteTarget.name}"?` : 'Delete tax rate?'}
        body={<p>This cannot be undone. Existing orders keep their already-applied rate.</p>}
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

        .tax-rate-form { display: flex; flex-direction: column; gap: var(--sp-3, 12px); }
        .tax-default-check {
          display: flex;
          align-items: center;
          gap: var(--sp-2, 8px);
          font-size: 0.85rem;
          color: var(--text-muted);
          min-height: 44px;
          cursor: pointer;
        }
        .tax-default-check input[type="checkbox"] {
          width: 20px; height: 20px;
          accent-color: var(--y-base);
          cursor: pointer;
        }

        @media (min-width: 640px) {
          .ws-list-actions { justify-content: flex-end; }
          .ws-list-actions > * { flex: 0 0 auto; }
          .tax-default-check { min-height: 0; }
          .tax-default-check input[type="checkbox"] { width: 16px; height: 16px; }
        }
      `}} />
    </div>
  );
}

function buildRateSubtitle(r, form) {
  const parts = [];
  const rate = form.rate || (r.rate != null ? (Number(r.rate) * 100).toString() : '');
  if (rate) parts.push(`${parseFloat(rate).toFixed(2)}%`);
  if (form.region || r.region) parts.push(form.region || r.region);
  else parts.push('All regions');
  return parts.join(' · ');
}

function NewRateCard({ form, onField, onCancel, onSave, saving }) {
  const canSave = !!form.name?.trim() && !saving;
  return (
    <WorkspaceCard
      id="new-rate"
      bodyIdPrefix="tax-rates"
      icon={Plus}
      title="Add tax rate"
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
            <span>{saving ? 'Saving…' : 'Add Tax Rate'}</span>
          </button>
        </>
      }
    >
      <div className="tax-rate-form">
        <FormField label="Name" required>
          <input type="text" value={form.name} onChange={onField('name')} placeholder="e.g. VAT" autoFocus />
        </FormField>
        <FormField label="Rate (%)" required>
          <input type="number" step="0.01" min="0" max="100" value={form.rate} onChange={onField('rate')} placeholder="15" />
        </FormField>
        <FormField label="Region" hint="Leave blank to apply everywhere, or set as the default below.">
          <input type="text" value={form.region} onChange={onField('region')} placeholder="Western Cape" />
        </FormField>
        <label className="tax-default-check">
          <input type="checkbox" checked={!!form.isDefault} onChange={onField('isDefault')} />
          Use as the default rate when no region matches
        </label>
      </div>
    </WorkspaceCard>
  );
}

export default TaxRates;
