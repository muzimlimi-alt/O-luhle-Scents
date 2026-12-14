import { useEffect, useState, useMemo, useCallback } from 'react';
import { adminOpsApi } from '../services/api';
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
  Truck, Plus, Mail, Phone, Save, Loader2, Trash2, X, RotateCcw,
} from 'lucide-react';

// Single-tab setup today for consistency with every other workspace page
// (Settings, LegalPolicies, Content, AttributeDefinitions, Privacy — all
// expose a WorkspaceTabs strip beneath the hero). When Suppliers grows a
// natural grouping (active/archived, by region, etc.), add tab entries
// here and nothing else in the page needs to change — WorkspaceTabs will
// render the strip, useHashTab handles deep-linking, and the stack
// filter already keys off activeTab.
const TABS = [
  { id: 'all', label: 'All suppliers', icon: Truck },
];

// Re-skinned on 2026-12-14 to match the Settings pattern — each supplier
// is now a ws-card you expand to edit inline, with per-card Save + dirty
// tracking. Drawer-based editing is gone. Keeps the Settings mental model:
// pick the row you want, open it, make the edit, save it; the other rows
// are untouched.

const EMPTY_FORM = { name: '', contactEmail: '', phone: '' };

export function Suppliers() {
  const { showMessage } = useMessaging();
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  // Per-supplier state (keyed by supplier id).
  // - baselines: last-saved values per supplier, for dirty-tracking.
  // - forms: current form values per supplier, drives the inputs.
  // - collapsed: which card bodies are hidden.
  // - saving: per-supplier saving flag.
  const [baselines, setBaselines] = useState({});
  const [forms, setForms] = useState({});
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [saving, setSaving] = useState({});

  // Delete-confirmation target.
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // New-supplier card: null when closed; shape { form } when open.
  const [newDraft, setNewDraft] = useState(null);
  const [creating, setCreating] = useState(false);

  // Hash-synced active tab. One tab today; adding more is a matter of
  // extending the TABS constant above.
  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS);

  const fetchSuppliers = useCallback(async () => {
    try {
      setLoading(true);
      const data = await adminOpsApi.suppliers.list();
      const next = Array.isArray(data) ? data : [];
      setSuppliers(next);
      // Rebuild baselines and forms. Preserve any mid-edit form values for
      // cards that still exist so a background refresh doesn't clobber
      // unsaved work.
      setBaselines((prev) => {
        const b = {};
        for (const s of next) b[s.id] = pickFields(s);
        return b;
      });
      setForms((prev) => {
        const f = {};
        for (const s of next) f[s.id] = prev[s.id] || pickFields(s);
        return f;
      });
      // Collapse every supplier by default on first load; preserve what the
      // admin had open on subsequent refreshes.
      setCollapsed((prev) => (prev.size === 0 ? new Set(next.map((s) => s.id)) : prev));
    } catch (err) {
      console.error('Failed to fetch suppliers:', err);
      showMessage('error', 'Load Failed', 'Failed to load suppliers. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchSuppliers(); }, [fetchSuppliers]);

  // Flat current/baseline maps for useDirtyKeys. Keys are `${id}.${field}`
  // so useDirtyKeys' deep-equal operates per field.
  const currentFlat = useMemo(() => flatten(forms), [forms]);
  const baselineFlat = useMemo(() => flatten(baselines), [baselines]);
  const { isDirty: isKeyDirty, anyDirty } = useDirtyKeys(currentFlat, baselineFlat);

  const isSupplierDirty = (id) =>
    isKeyDirty(`${id}.name`) ||
    isKeyDirty(`${id}.contactEmail`) ||
    isKeyDirty(`${id}.phone`);

  // Covers close / reload / address-bar nav.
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

  const resetSupplier = (id) => {
    setForms((prev) => ({ ...prev, [id]: { ...baselines[id] } }));
  };

  const saveSupplier = async (id) => {
    const form = forms[id];
    if (!form?.name?.trim()) {
      showMessage('warning', 'Name required', 'A supplier needs a name.');
      return;
    }
    setSaving((prev) => ({ ...prev, [id]: true }));
    // Snapshot BEFORE the request — concurrency rule: if the admin edits
    // again mid-save, baseline bumps to what we actually sent, not to
    // what's currently in the form.
    const snapshot = { name: form.name.trim(), contactEmail: form.contactEmail || '', phone: form.phone || '' };
    try {
      const updated = await adminOpsApi.suppliers.update(id, snapshot);
      setBaselines((prev) => ({ ...prev, [id]: pickFields(updated) }));
      // Patch the row in the list so the card title updates immediately
      // without a full refetch.
      setSuppliers((prev) => prev.map((s) => (s.id === id ? { ...s, ...updated } : s)));
      showMessage('success', 'Supplier Saved', `${updated.name} has been updated.`);
    } catch (err) {
      showMessage('error', 'Save Failed', err.message);
    } finally {
      setSaving((prev) => ({ ...prev, [id]: false }));
    }
  };

  const askDelete = (supplier) => setDeleteTarget(supplier);
  const cancelDelete = () => { if (!deleting) setDeleteTarget(null); };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await adminOpsApi.suppliers.delete(deleteTarget.id);
      showMessage('success', 'Supplier Removed', `${deleteTarget.name} has been deleted.`);
      setDeleteTarget(null);
      await fetchSuppliers();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  // ── New-supplier card ──
  const openNewDraft = () => setNewDraft({ form: { ...EMPTY_FORM } });
  const closeNewDraft = () => { if (!creating) setNewDraft(null); };
  const setNewField = (key) => (e) => {
    const value = e.target.value;
    setNewDraft((prev) => (prev ? { ...prev, form: { ...prev.form, [key]: value } } : prev));
  };
  const submitNew = async () => {
    if (!newDraft?.form?.name?.trim()) {
      showMessage('warning', 'Name required', 'A supplier needs a name.');
      return;
    }
    setCreating(true);
    try {
      const created = await adminOpsApi.suppliers.create({
        name: newDraft.form.name.trim(),
        contactEmail: newDraft.form.contactEmail || null,
        phone: newDraft.form.phone || null,
      });
      showMessage('success', 'Partner Registered', `${created.name} has been added as a supplier.`);
      setNewDraft(null);
      await fetchSuppliers();
    } catch (err) {
      showMessage('error', 'Registration Failed', err.message);
    } finally {
      setCreating(false);
    }
  };

  // ── Rendering ──
  const filteredSuppliers = useMemo(() => {
    const q = searchTerm.toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter((s) =>
      s.name.toLowerCase().includes(q) ||
      (s.contactEmail || '').toLowerCase().includes(q),
    );
  }, [suppliers, searchTerm]);

  return (
    <div className="ws-page suppliers-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><Truck size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Fulfilment Network</p>
        <h1 className="ws-hero__title">Suppliers</h1>
        <p className="ws-hero__sub">
          Distribution and raw material fulfillment partners.
          <br />
          <span className="ws-hero__sub--muted">
            Each supplier saves independently — your edits in one card won't affect another.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      <div className="suppliers-actions">
        <button
          className="btn btn--primary btn--sm"
          onClick={openNewDraft}
          disabled={!!newDraft}
        >
          <Plus size={15} /> Register Partner
        </button>
      </div>

      <WorkspaceTabs
        tabs={TABS.map((t) => ({ ...t, dirty: anyDirty || !!newDraft }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Supplier sections"
        panelIdPrefix="suppliers-panel"
      />

      <FilterBar
        search={searchTerm}
        onSearchChange={setSearchTerm}
        onClear={() => setSearchTerm('')}
        placeholder="Search by name or email…"
      />

      <div
        className="ws-stack"
        role="tabpanel"
        id={`suppliers-panel-${activeTab}`}
        aria-labelledby={`ws-tab-${activeTab}`}
      >
        {newDraft && (
          <NewSupplierCard
            form={newDraft.form}
            onField={setNewField}
            onCancel={closeNewDraft}
            onSave={submitNew}
            saving={creating}
          />
        )}

        {loading ? (
          <LoadingState label="Loading suppliers..." />
        ) : filteredSuppliers.length === 0 ? (
          <EmptyState
            icon={<Truck size={40} />}
            title={searchTerm ? 'No matching suppliers' : 'No suppliers yet'}
            description={searchTerm ? 'Try a different search term.' : 'Register your first distribution partner to get started.'}
          />
        ) : (
          filteredSuppliers.map((s) => {
            const dirty = isSupplierDirty(s.id);
            const busy = !!saving[s.id];
            const form = forms[s.id] || pickFields(s);
            return (
              <WorkspaceCard
                key={s.id}
                id={`supplier-${s.id}`}
                bodyIdPrefix="suppliers"
                icon={Truck}
                title={form.name || s.name || 'Unnamed supplier'}
                subtitle={buildSupplierSubtitle(s)}
                collapsed={collapsed.has(s.id)}
                onToggle={() => toggleCollapsed(s.id)}
                dirty={dirty}
                headerRight={dirty ? <WorkspaceDirtyBadge /> : null}
                footer={
                  <>
                    <button
                      type="button"
                      className="btn btn--outline btn--sm"
                      onClick={() => askDelete(s)}
                      disabled={busy}
                    >
                      <Trash2 size={14} /> <span>Delete</span>
                    </button>
                    {dirty && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm ws-reset-btn"
                        onClick={() => resetSupplier(s.id)}
                        disabled={busy}
                      >
                        <RotateCcw size={14} /> <span>Reset</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn--primary ws-save-btn"
                      disabled={busy || !dirty}
                      onClick={() => saveSupplier(s.id)}
                      aria-label={`Save ${form.name || s.name}`}
                    >
                      {busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                      <span>{busy ? 'Saving…' : 'Save Changes'}</span>
                    </button>
                  </>
                }
              >
                <div className="suppliers-form">
                  <FormField label="Company Name" required>
                    <input
                      type="text"
                      value={form.name}
                      onChange={setField(s.id, 'name')}
                      placeholder="e.g. Grasse Essence Co."
                    />
                  </FormField>
                  <FormField label="Email">
                    <div className="suppliers-input">
                      <input
                        className="form-input"
                        type="email"
                        value={form.contactEmail}
                        onChange={setField(s.id, 'contactEmail')}
                        placeholder="fulfillment@grasse.com"
                      />
                      {s.contactEmail && (
                        <a
                          className="suppliers-input__adornment"
                          href={`mailto:${s.contactEmail}`}
                          aria-label={`Email ${s.name}`}
                          title="Send email"
                        >
                          <Mail size={14} />
                        </a>
                      )}
                    </div>
                  </FormField>
                  <FormField label="Phone">
                    <div className="suppliers-input">
                      <input
                        className="form-input"
                        type="tel"
                        value={form.phone}
                        onChange={setField(s.id, 'phone')}
                        placeholder="+33 4 00 00 00 00"
                      />
                      {s.phone && (
                        <a
                          className="suppliers-input__adornment"
                          href={`tel:${s.phone.replace(/\s+/g, '')}`}
                          aria-label={`Call ${s.name}`}
                          title="Call"
                        >
                          <Phone size={14} />
                        </a>
                      )}
                    </div>
                  </FormField>
                  <div className="suppliers-meta">
                    {s.createdAt && (
                      <span>
                        <Mail size={12} /> Partner since{' '}
                        {new Date(s.createdAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      <ConfirmDelete
        isOpen={!!deleteTarget}
        title={deleteTarget ? `Delete "${deleteTarget.name}"?` : 'Delete supplier?'}
        body={<p>This removes the supplier record. Products previously linked to this supplier will no longer show them as a source.</p>}
        onCancel={cancelDelete}
        onConfirm={confirmDelete}
        busy={deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        /* Mobile-first. Mirrors the Settings page rhythm: hero on top,
           action row above the card stack, FilterBar, ws-stack of
           WorkspaceCards underneath. */
        .suppliers-actions {
          display: flex;
          justify-content: stretch;
          margin-bottom: var(--sp-2, 8px);
        }
        .suppliers-actions > * { flex: 1; justify-content: center; }

        .suppliers-form { display: flex; flex-direction: column; gap: var(--sp-3, 12px); }
        .suppliers-meta {
          display: flex;
          gap: var(--sp-3, 12px);
          align-items: center;
          flex-wrap: wrap;
          font-size: 0.74rem;
          color: var(--text-muted);
          padding-top: var(--sp-2, 8px);
          margin-top: var(--sp-2, 8px);
          border-top: 1px dashed var(--border-low);
        }
        .suppliers-meta span {
          display: inline-flex; align-items: center; gap: 6px;
        }

        /* Email / Phone fields use an in-input adornment so the mail/tel
           icon sits inside the input's right edge (same visual pattern as
           FilterBar's clear button). Reserves 44px of right-padding on
           the input for the icon on mobile, 40px on sm+. */
        .suppliers-input {
          position: relative;
          width: 100%;
        }
        /* FormField clones its child and injects .form-input — when the
           child is the wrapper div, that gives it a border + height + bg.
           Strip all of that so only the real input inside gets styled. */
        .suppliers-input.form-input {
          height: auto;
          min-height: 0;
          padding: 0;
          border: none;
          background: none;
          border-radius: 0;
          box-shadow: none;
        }
        .suppliers-input > input,
        .suppliers-input > input.form-input {
          width: 100%;
          padding-right: 48px;
        }
        /* Kill the chrome autofill rectangle that fires on type="email"
           and type="tel" fields with saved values — otherwise the browser
           overrides our background/text colours and the input visibly
           drifts from the Company Name field above it. */
        .suppliers-input input:-webkit-autofill,
        .suppliers-input input:-webkit-autofill:hover,
        .suppliers-input input:-webkit-autofill:focus,
        .suppliers-input input:-webkit-autofill:active {
          -webkit-text-fill-color: var(--text-primary);
          -webkit-box-shadow: 0 0 0 1000px var(--bg-elevated) inset;
          box-shadow: 0 0 0 1000px var(--bg-elevated) inset;
          caret-color: var(--text-primary);
          transition: background-color 9999s ease-in-out 0s;
        }
        .suppliers-input__adornment {
          position: absolute;
          top: 50%;
          right: 4px;
          transform: translateY(-50%);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 36px;
          height: 36px;
          border: 0;
          border-radius: calc(var(--r, 8px) - 2px);
          color: var(--text-muted);
          background: transparent;
          text-decoration: none;
          transition: color 0.18s ease, background 0.18s ease;
          cursor: pointer;
          touch-action: manipulation;
        }
        .suppliers-input__adornment:hover {
          color: var(--y-base);
          background: rgba(var(--y-rgb, 212,175,55), 0.08);
        }
        .suppliers-input__adornment:focus-visible {
          outline: none;
          box-shadow: 0 0 0 2px var(--y-glow, rgba(212,175,55,.4));
        }

        @media (min-width: 640px) {
          .suppliers-actions { justify-content: flex-end; }
          .suppliers-actions > * { flex: 0 0 auto; }
          .suppliers-input > input,
          .suppliers-input > input.form-input { padding-right: 44px; }
          .suppliers-input__adornment { width: 32px; height: 32px; }
        }
      `}} />
    </div>
  );
}

// ─── Helpers ─────────────────────────────────────────────────────────────

function pickFields(s) {
  return {
    name: s.name || '',
    contactEmail: s.contactEmail || '',
    phone: s.phone || '',
  };
}

function flatten(formsById) {
  const out = {};
  for (const id of Object.keys(formsById || {})) {
    const f = formsById[id] || {};
    out[`${id}.name`] = f.name || '';
    out[`${id}.contactEmail`] = f.contactEmail || '';
    out[`${id}.phone`] = f.phone || '';
  }
  return out;
}

// Build the one-line glance string shown under the supplier name when
// the card is collapsed — preserves the DataTable's at-a-glance email /
// phone / "partner since" affordance, so admins don't have to expand
// every card to scan their network.
function buildSupplierSubtitle(s) {
  const parts = [];
  if (s.contactEmail) parts.push(s.contactEmail);
  if (s.phone) parts.push(s.phone);
  if (s.createdAt) {
    parts.push(`Partner since ${new Date(s.createdAt).toLocaleDateString()}`);
  }
  return parts.length ? parts.join(' · ') : null;
}

// ─── New-supplier card ───────────────────────────────────────────────────
// Non-collapsible WorkspaceCard that lives at the top of the stack while
// an admin is registering a new partner. Cancel discards, Save creates.
function NewSupplierCard({ form, onField, onCancel, onSave, saving }) {
  // Save button stays disabled until the required name is non-empty,
  // matching the server's validation (400 on empty name).
  const canSave = !!form.name?.trim() && !saving;
  return (
    <WorkspaceCard
      id="new-supplier"
      bodyIdPrefix="suppliers"
      icon={Plus}
      title="Register partner"
      className="ws-card--new"
      headerRight={
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={onCancel}
          disabled={saving}
          aria-label="Cancel registration"
        >
          <X size={14} />
        </button>
      }
      footer={
        <>
          <button type="button" className="btn btn--outline btn--sm" onClick={onCancel} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--primary ws-save-btn"
            onClick={onSave}
            disabled={!canSave}
          >
            {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
            <span>{saving ? 'Registering…' : 'Register Partner'}</span>
          </button>
        </>
      }
    >
      <div className="suppliers-form">
        <FormField label="Company Name" required>
          <input
            type="text"
            value={form.name}
            onChange={onField('name')}
            placeholder="e.g. Grasse Essence Co."
            autoFocus
          />
        </FormField>
        <FormField label="Email">
          <input
            type="email"
            value={form.contactEmail}
            onChange={onField('contactEmail')}
            placeholder="fulfillment@grasse.com"
          />
        </FormField>
        <FormField label="Phone">
          <input
            type="tel"
            value={form.phone}
            onChange={onField('phone')}
            placeholder="+33 4 00 00 00 00"
          />
        </FormField>
      </div>
    </WorkspaceCard>
  );
}

export default Suppliers;
