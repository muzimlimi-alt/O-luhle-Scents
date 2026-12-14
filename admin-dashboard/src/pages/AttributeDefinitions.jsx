import { useState, useEffect, useCallback } from 'react';
import { adminOpsApi } from '../services/api';
import { Drawer } from '../components/Drawer';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { FilterBar } from '../components/FilterBar';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import {
  SlidersHorizontal,
  Plus,
  Trash2,
  Droplet,
  Flame,
  Home as HomeIcon,
  Sparkles,
  Gift,
} from 'lucide-react';

// ─── Partial conversion rationale ────────────────────────────────────────────
// This page is a CRUD surface, not a themed configuration form. It manages
// a list of AttributeDefinition records (one per attribute × family). The
// conversion keeps the existing filter → list → create-modal → row-delete
// workflow verbatim; the workspace pattern contributes only the hero + tab
// shell to group definitions by product family. Deliberately NO:
//   - per-section Save buttons (there are no form keys to save)
//   - baseline / dirty tracking (records change on create / delete only)
//   - WorkspaceCard with onSubmit (the create modal is the write surface)
// If future requirements add bulk editable per-family config, those would
// belong inside a WorkspaceCard above the list.

const FAMILIES = ['PERFUME', 'CANDLE', 'HOME_FRAGRANCE', 'ACCESSORY', 'GIFT_SET'];
const DATA_TYPES = ['TEXT', 'NUMBER', 'ENUM', 'BOOLEAN'];

const FAMILY_CONFIG = {
  PERFUME:        { label: 'Perfume',        icon: Droplet },
  CANDLE:         { label: 'Candle',         icon: Flame },
  HOME_FRAGRANCE: { label: 'Home Fragrance', icon: HomeIcon },
  ACCESSORY:      { label: 'Accessory',      icon: Sparkles },
  GIFT_SET:       { label: 'Gift Set',       icon: Gift },
};

const TABS = FAMILIES.map((f) => ({
  id: f.toLowerCase(),
  family: f,
  label: FAMILY_CONFIG[f].label,
  icon: FAMILY_CONFIG[f].icon,
}));

const EMPTY_FORM = {
  key: '', label: '', family: 'CANDLE', dataType: 'TEXT', unit: '',
  optionsCsv: '', isFilterable: false, displayOrder: '0',
};

export function AttributeDefinitions() {
  const { showMessage } = useMessaging();
  const [definitions, setDefinitions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // URL-hash-synced active tab: /admin/attribute-definitions#candle, etc.
  const [activeTabId, setActiveTabId, tabsScrollRef] = useHashTab(TABS);
  const activeFamily = TABS.find((t) => t.id === activeTabId)?.family || FAMILIES[0];

  const fetchDefinitions = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminOpsApi.attributeDefinitions.list();
      setDefinitions(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to fetch attribute definitions:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load attribute definitions. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchDefinitions(); }, [fetchDefinitions]);

  // "New Attribute" pre-selects the currently viewed family so the admin
  // doesn't have to pick it again. Family can still be changed in the modal.
  const openCreate = (family) => {
    setForm({ ...EMPTY_FORM, family: family || activeFamily || 'CANDLE' });
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await adminOpsApi.attributeDefinitions.create({
        key: form.key,
        label: form.label,
        family: form.family,
        dataType: form.dataType,
        unit: form.unit || undefined,
        options: form.dataType === 'ENUM'
          ? form.optionsCsv.split(',').map((s) => s.trim()).filter(Boolean)
          : undefined,
        isFilterable: form.isFilterable,
        displayOrder: form.displayOrder,
      });
      showMessage('success', 'Attribute Created', `${form.label} is now available in the product editor.`);
      // If the admin created an attribute in a different family than the
      // one being viewed, jump to that family's tab so they can see the
      // new record.
      if (form.family !== activeFamily) {
        const targetTabId = TABS.find((t) => t.family === form.family)?.id;
        if (targetTabId) setActiveTabId(targetTabId);
      }
      setShowModal(false);
      fetchDefinitions();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await adminOpsApi.attributeDefinitions.delete(deleteTarget.id);
      showMessage('success', 'Attribute Deleted', `${deleteTarget.label} has been removed.`);
      setDeleteTarget(null);
      fetchDefinitions();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  // Count definitions per tab for a small count badge in the label area.
  // Not using tab.dirty because this isn't dirty-tracked config — recast
  // as a plain count tag.
  const countsByFamily = FAMILIES.reduce((acc, f) => {
    acc[f] = definitions.filter((d) => d.family === f).length;
    return acc;
  }, {});

  const activeItems = definitions.filter((d) => d.family === activeFamily && (
    !search || d.label.toLowerCase().includes(search.toLowerCase()) || d.key.toLowerCase().includes(search.toLowerCase())
  ));

  return (
    <div className="ws-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><SlidersHorizontal size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Product Configuration</p>
        <h1 className="ws-hero__title">Attribute Definitions</h1>
        <p className="ws-hero__sub">
          Extra fields each product family can carry — e.g. a Candle's Wax Type or Burn Time.
          <br />
          <span className="ws-hero__sub--muted">
            Defined here, rendered automatically in the product editor — no developer or database change needed.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      <div className="attr-tab-actions">
        <button className="btn btn--primary btn--sm" onClick={() => openCreate(activeFamily)}>
          <Plus size={15} /> New Attribute
        </button>
      </div>

      <WorkspaceTabs
        tabs={TABS.map((t) => ({
          ...t,
          // Count badge in the label. No dirty indicator — this isn't
          // config, it's a record list.
          label: countsByFamily[t.family]
            ? `${t.label} (${countsByFamily[t.family]})`
            : t.label,
        }))}
        activeId={activeTabId}
        onChange={setActiveTabId}
        scrollRef={tabsScrollRef}
        ariaLabel="Attribute definition families"
        panelIdPrefix="attr-panel"
      />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search attributes…"
      />

      <div
        className="ws-stack"
        role="tabpanel"
        id={`attr-panel-${activeTabId}`}
        aria-labelledby={`ws-tab-${activeTabId}`}
      >
        {loading ? (
          <LoadingState label="Loading attribute definitions..." />
        ) : activeItems.length === 0 ? (
          <EmptyState
            title="No attributes defined yet"
            description={`Add the first attribute for ${FAMILY_CONFIG[activeFamily].label.toLowerCase()}.`}
            action={(
              <button className="btn btn--primary btn--sm" onClick={() => openCreate(activeFamily)}>
                <Plus size={15} /> New Attribute
              </button>
            )}
          />
        ) : (
          <div className="attr-list">
            {activeItems.map((def) => (
              <div key={def.id} className="attr-row">
                <div className="attr-row__main">
                  <span className="attr-label">{def.label}</span>
                  <span className="attr-key"> · {def.key}</span>
                </div>
                <div className="attr-meta">
                  <span className="attr-type">{def.dataType}{def.unit ? ` (${def.unit})` : ''}</span>
                  {def.isFilterable && <StatusBadge tone="info" label="Filterable" />}
                </div>
                <button
                  className="icon-btn danger"
                  onClick={() => setDeleteTarget(def)}
                  aria-label={`Delete ${def.label}`}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <Drawer isOpen={showModal} onClose={() => setShowModal(false)} title="New Attribute" width={480}>
        <form onSubmit={handleSubmit} className="attr-form">
          <FormField label="Family">
            <select value={form.family} onChange={(e) => setForm((f) => ({ ...f, family: e.target.value }))}>
              {FAMILIES.map((f) => <option key={f} value={f}>{FAMILY_CONFIG[f].label}</option>)}
            </select>
          </FormField>
          <FormField label="Label (shown to admins)" required>
            <input
              type="text"
              value={form.label}
              onChange={(e) => setForm((f) => ({
                ...f,
                label: e.target.value,
                key: f.key || e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
              }))}
              required
              placeholder="e.g. Wax Type"
            />
          </FormField>
          <FormField label="Key (used internally, no spaces)" required>
            <input
              type="text"
              value={form.key}
              onChange={(e) => setForm((f) => ({ ...f, key: e.target.value }))}
              required
              placeholder="wax_type"
            />
          </FormField>
          <div className="form-grid-2">
            <FormField label="Data Type">
              <select value={form.dataType} onChange={(e) => setForm((f) => ({ ...f, dataType: e.target.value }))}>
                {DATA_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </FormField>
            <FormField label="Unit (optional)">
              <input
                type="text"
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                placeholder="hours, g, ml..."
              />
            </FormField>
          </div>
          {form.dataType === 'ENUM' && (
            <FormField label="Options (comma-separated)">
              <input
                type="text"
                value={form.optionsCsv}
                onChange={(e) => setForm((f) => ({ ...f, optionsCsv: e.target.value }))}
                placeholder="Soy, Coconut, Beeswax"
              />
            </FormField>
          )}
          <div className="attr-checkboxes">
            <label>
              <input
                type="checkbox"
                checked={form.isFilterable}
                onChange={(e) => setForm((f) => ({ ...f, isFilterable: e.target.checked }))}
              />
              Show as a storefront filter
            </label>
          </div>
          <div className="attr-actions">
            <button type="button" className="btn" onClick={() => setShowModal(false)}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting ? 'Saving...' : 'Create Attribute'}
            </button>
          </div>
        </form>
      </Drawer>

      <ConfirmDelete
        isOpen={!!deleteTarget}
        title={deleteTarget ? `Delete "${deleteTarget.label}"?` : 'Delete attribute?'}
        body={<p>Any product/variant values already using this attribute will be removed too.</p>}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        /* Mobile-first. "New Attribute" is full-width on mobile, right-aligned
           on sm+. Row actions gain touch-friendly targets on mobile. */

        .attr-tab-actions {
          display: flex;
          justify-content: stretch;
          margin-bottom: var(--sp-2, 8px);
        }
        .attr-tab-actions > * { flex: 1; justify-content: center; }

        .attr-list { display: flex; flex-direction: column; gap: var(--sp-2); }
        .attr-row {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: var(--sp-2);
          padding: var(--sp-3) var(--sp-4);
          background: var(--bg-section);
          border: 1px solid var(--border-default);
          border-radius: var(--r);
        }
        .attr-row__main {
          display: flex;
          align-items: baseline;
          flex-wrap: wrap;
          gap: 4px;
        }
        .attr-label { font-weight: 500; font-size: 0.88rem; }
        .attr-key {
          color: var(--text-muted);
          font-size: 0.75rem;
          font-family: var(--f-mono, monospace);
          word-break: break-all;
        }
        .attr-meta {
          display: flex;
          gap: var(--sp-2);
          align-items: center;
          flex-wrap: wrap;
        }
        .attr-type {
          font-size: 0.72rem;
          color: var(--text-muted);
          background: var(--bg-surface);
          padding: 2px var(--sp-2);
          border-radius: var(--r-pill);
          border: 1px solid var(--border-default);
        }
        .icon-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 40px;
          height: 40px;
          padding: 0;
          border: 1px solid transparent;
          background: transparent;
          border-radius: var(--r);
          cursor: pointer;
          align-self: flex-end;
          touch-action: manipulation;
        }
        .icon-btn:hover { background: rgba(255,255,255,0.04); }
        .icon-btn.danger { color: var(--error); }
        .icon-btn.danger:hover { background: rgba(255,0,0,0.08); }

        .attr-form { display: flex; flex-direction: column; }
        .attr-checkboxes {
          display: flex;
          flex-direction: column;
          gap: var(--sp-3);
          font-size: 0.85rem;
          color: var(--text-muted);
          margin-bottom: var(--sp-5);
        }
        .attr-checkboxes label {
          display: flex;
          align-items: center;
          gap: var(--sp-2);
          min-height: 44px;
        }
        .attr-checkboxes input[type="checkbox"] {
          width: 20px;
          height: 20px;
          accent-color: var(--y-base);
        }
        .attr-actions {
          display: flex;
          flex-direction: column;
          gap: var(--sp-3);
          margin-top: var(--sp-2);
        }
        .attr-actions button { width: 100%; }
        .form-grid-2 { display: grid; grid-template-columns: 1fr; gap: var(--sp-3); }

        @media (min-width: 640px) {
          .attr-tab-actions { justify-content: flex-end; }
          .attr-tab-actions > * { flex: 0 0 auto; }

          .attr-row {
            flex-direction: row;
            align-items: center;
            gap: var(--sp-4);
          }
          .attr-row__main { flex: 1; align-items: baseline; flex-wrap: nowrap; }
          .icon-btn {
            width: 28px;
            height: 28px;
            align-self: center;
          }
          .attr-checkboxes input[type="checkbox"] { width: 16px; height: 16px; }
          .attr-checkboxes label { min-height: 0; }

          .attr-actions {
            flex-direction: row;
            justify-content: flex-end;
          }
          .attr-actions button { width: auto; }

          .form-grid-2 { grid-template-columns: 1fr 1fr; }
        }
      `}} />
    </div>
  );
}

export default AttributeDefinitions;
