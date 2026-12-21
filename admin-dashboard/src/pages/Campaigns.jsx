import { useState, useEffect, useMemo, useCallback } from 'react';
import { campaignsApi, promotionsApi } from '../services/api';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { ImageSlot } from '../components/ImageSlot';
import { WorkspaceCard, WorkspaceDirtyBadge } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useDirtyKeys } from '../hooks/useDirtyKeys';
import { useHashTab } from '../hooks/useHashTab';
import { useBeforeUnloadDirty } from '../hooks/useBeforeUnloadDirty';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import {
  Megaphone, Plus, Save, Loader2, Trash2, X, RotateCcw, Power, Eye, ExternalLink, Tags,
} from 'lucide-react';
import { InfoTip } from '../components/InfoTip';
import { LinkedPromotions, MarketingWarnings, SuggestionsList, MarketingContextStyles } from '../components/MarketingContext';

const TABS = [
  { id: 'all', label: 'All campaigns', icon: Megaphone },
];

const STATUS_MAP = {
  live: 'success',
  scheduled: 'info',
  draft: 'neutral',
  ended: 'warning',
};

function toLocalDatetime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const EMPTY_FORM = {
  name: '', eyebrow: '', heading: '', subheading: '',
  ctaLabel: '', ctaHref: '', startsAt: '', endsAt: '',
  isActive: false, priority: '0',
};

const FORM_KEYS = Object.keys(EMPTY_FORM);

const pickFields = (row) => ({
  name: row.name || '',
  eyebrow: row.eyebrow || '',
  heading: row.heading || '',
  subheading: row.subheading || '',
  ctaLabel: row.ctaLabel || '',
  ctaHref: row.ctaHref || '',
  startsAt: toLocalDatetime(row.startsAt),
  endsAt: toLocalDatetime(row.endsAt),
  isActive: row.isActive ?? false,
  priority: String(row.priority ?? 0),
});

const toPayload = (form) => ({
  name: form.name,
  eyebrow: form.eyebrow,
  heading: form.heading,
  subheading: form.subheading,
  ctaLabel: form.ctaLabel,
  ctaHref: form.ctaHref,
  startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : undefined,
  endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
  isActive: form.isActive,
  priority: parseInt(form.priority, 10) || 0,
});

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

function buildCampaignSubtitle(c) {
  const parts = [];
  if (c.status) parts.push(c.status);
  if (c.heading) parts.push(c.heading);
  if (c.startsAt) {
    parts.push('from ' + new Date(c.startsAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' }));
  }
  return parts.join(' · ');
}

export function Campaigns() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('campaigns', 'write');
  const canDelete = hasPermission('campaigns', 'delete');

  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  const [baselines, setBaselines] = useState({});
  const [forms, setForms] = useState({});
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [saving, setSaving] = useState({});
  const [uploadingSlot, setUploadingSlot] = useState(null); // { id, slot }

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [newDraft, setNewDraft] = useState(null);
  const [creating, setCreating] = useState(false);
  const [contexts, setContexts] = useState({});

  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS);

  const fetchCampaigns = useCallback(async () => {
    setLoading(true);
    try {
      const data = await campaignsApi.list();
      const next = Array.isArray(data) ? data : [];
      setCampaigns(next);
      setBaselines(() => {
        const b = {};
        for (const c of next) b[c.id] = pickFields(c);
        return b;
      });
      setForms((prev) => {
        const f = {};
        for (const c of next) f[c.id] = prev[c.id] || pickFields(c);
        return f;
      });
      setCollapsed((prev) => (prev.size === 0 ? new Set(next.map((c) => c.id)) : prev));
    } catch (err) {
      console.error('Failed to fetch campaigns:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load campaigns. Please refresh.');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { fetchCampaigns(); }, [fetchCampaigns]);

  const currentFlat = useMemo(() => flatten(forms), [forms]);
  const baselineFlat = useMemo(() => flatten(baselines), [baselines]);
  const { isDirty: isKeyDirty, anyDirty } = useDirtyKeys(currentFlat, baselineFlat);

  const isCampaignDirty = (id) =>
    FORM_KEYS.some((k) => isKeyDirty(`${id}.${k}`));

  useBeforeUnloadDirty(anyDirty || !!newDraft);

  const loadContext = async (id) => {
    try {
      const ctx = await campaignsApi.getContext(id);
      setContexts(prev => ({ ...prev, [id]: ctx }));
    } catch (err) { /* silent */ }
  };

  const handleUnlinkPromotion = async (campaignId, promo) => {
    try {
      await promotionsApi.update(promo.id, { campaignId: null });
      showMessage('success', 'Unlinked', `"${promo.name}" is no longer linked to this campaign.`);
      await loadContext(campaignId);
      await fetchCampaigns();
    } catch (err) {
      showMessage('error', 'Unlink Failed', err.message);
    }
  };

  const handleLinkPromotion = async (campaignId, promo) => {
    try {
      await promotionsApi.update(promo.id, { campaignId });
      showMessage('success', 'Linked', `"${promo.name}" is now linked to this campaign.`);
      await loadContext(campaignId);
      await fetchCampaigns();
    } catch (err) {
      showMessage('error', 'Link Failed', err.message);
    }
  };

  const toggleCollapsed = (id) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); loadContext(id); } else next.add(id);
      return next;
    });
  };

  const setField = (id, key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForms((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), [key]: value } }));
  };

  const resetCampaign = (id) => {
    setForms((prev) => ({ ...prev, [id]: { ...baselines[id] } }));
  };

  const saveCampaign = async (id) => {
    const form = forms[id];
    if (!form?.name?.trim()) {
      showMessage('warning', 'Name required', 'A campaign needs a name.');
      return;
    }
    setSaving((prev) => ({ ...prev, [id]: true }));
    const snapshot = toPayload(form);
    try {
      const updated = await campaignsApi.update(id, snapshot);
      setBaselines((prev) => ({ ...prev, [id]: pickFields(updated || { ...form, ...snapshot }) }));
      setCampaigns((prev) => prev.map((c) => (c.id === id ? { ...c, ...(updated || snapshot) } : c)));
      showMessage('success', 'Campaign Updated', `${form.name} has been saved.`);
    } catch (err) {
      showMessage('error', 'Save Failed', err.message);
    } finally {
      setSaving((prev) => ({ ...prev, [id]: false }));
    }
  };

  const toggleActive = async (c) => {
    if (!canWrite) return;
    const id = c.id;
    const form = forms[id] || pickFields(c);
    setSaving((prev) => ({ ...prev, [id]: true }));
    try {
      const updated = await campaignsApi.update(id, { isActive: !c.isActive });
      setCampaigns((prev) => prev.map((x) => (x.id === id ? updated : x)));
      setBaselines((prev) => ({ ...prev, [id]: pickFields(updated) }));
      setForms((prev) => ({ ...prev, [id]: { ...form, isActive: updated.isActive } }));
      showMessage('success', updated.isActive ? 'Campaign Activated' : 'Campaign Deactivated', `${c.name} is now ${updated.isActive ? 'live' : 'paused'}.`);
    } catch (err) {
      showMessage('error', 'Toggle Failed', err.message);
    } finally {
      setSaving((prev) => ({ ...prev, [id]: false }));
    }
  };

  const askDelete = (c) => setDeleteTarget(c);
  const cancelDelete = () => { if (!deleting) setDeleteTarget(null); };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await campaignsApi.delete(deleteTarget.id);
      showMessage('success', 'Campaign Deleted', `"${deleteTarget.name}" has been removed.`);
      setDeleteTarget(null);
      await fetchCampaigns();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  // ── Image upload/remove ──
  const handleImageUpload = async (id, file, slot) => {
    if (!canWrite) return;
    setUploadingSlot({ id, slot });
    try {
      const updated = await campaignsApi.uploadImage(id, file, slot);
      setCampaigns((prev) => prev.map((c) => (c.id === id ? updated : c)));
      showMessage('success', 'Uploaded', `${slot === 'mobile' ? 'Mobile' : 'Desktop'} image uploaded.`);
    } catch (err) {
      showMessage('error', 'Upload Failed', err.message);
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleImageRemove = async (id, slot) => {
    if (!canWrite) return;
    try {
      const updated = await campaignsApi.removeImage(id, slot);
      setCampaigns((prev) => prev.map((c) => (c.id === id ? updated : c)));
      showMessage('success', 'Image Removed', `${slot === 'mobile' ? 'Mobile' : 'Desktop'} image cleared.`);
    } catch (err) {
      showMessage('error', 'Remove Failed', err.message);
    }
  };

  const previewCampaign = (c) => {
    window.open(`/?campaignPreview=${c.id}`, '_blank');
  };

  // ── New campaign ──
  const openNewDraft = () => setNewDraft({ form: { ...EMPTY_FORM } });
  const closeNewDraft = () => { if (!creating) setNewDraft(null); };
  const setNewField = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setNewDraft((prev) => (prev ? { ...prev, form: { ...prev.form, [key]: value } } : prev));
  };
  const submitNew = async () => {
    if (!newDraft?.form?.name?.trim()) {
      showMessage('warning', 'Name required', 'A campaign needs a name.');
      return;
    }
    setCreating(true);
    try {
      await campaignsApi.create(toPayload(newDraft.form));
      showMessage('success', 'Campaign Created', `${newDraft.form.name} is now available.`);
      setNewDraft(null);
      await fetchCampaigns();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    } finally {
      setCreating(false);
    }
  };

  const filteredCampaigns = useMemo(() => {
    const q = searchTerm.toLowerCase();
    if (!q) return campaigns;
    return campaigns.filter((c) =>
      c.name.toLowerCase().includes(q) ||
      (c.heading || '').toLowerCase().includes(q) ||
      (c.status || '').toLowerCase().includes(q),
    );
  }, [campaigns, searchTerm]);

  return (
    <div className="ws-page campaigns-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><Megaphone size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Marketing</p>
        <h1 className="ws-hero__title">Campaigns</h1>
        <p className="ws-hero__sub">
          Schedule hero banners for the homepage. Each campaign controls its headline, images and date range.
          <InfoTip label="What is a Campaign?">
            <p><strong>Campaigns</strong> control marketing content — banners, hero images, headlines and landing pages.</p>
            <p>A Campaign does not change product prices. Discounts must be configured through <strong>Promotions</strong>.</p>
            <p>Link a Promotion to connect marketing content with a real pricing offer.</p>
          </InfoTip>
          <br />
          <span className="ws-hero__sub--muted">
            Desktop and mobile images can be uploaded after first save.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      {canWrite && (
        <div className="ws-list-actions">
          <button className="btn btn--primary btn--sm" onClick={openNewDraft} disabled={!!newDraft}>
            <Plus size={15} /> New Campaign
          </button>
        </div>
      )}

      <WorkspaceTabs
        tabs={TABS.map((t) => ({ ...t, dirty: anyDirty || !!newDraft }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Campaign sections"
        panelIdPrefix="campaigns-panel"
      />

      <FilterBar
        search={searchTerm}
        onSearchChange={setSearchTerm}
        onClear={() => setSearchTerm('')}
        placeholder="Search by name, heading or status…"
      />

      <div className="ws-stack" role="tabpanel" id={`campaigns-panel-${activeTab}`} aria-labelledby={`ws-tab-${activeTab}`}>
        {newDraft && canWrite && (
          <NewCampaignCard
            form={newDraft.form}
            onField={setNewField}
            onCancel={closeNewDraft}
            onSave={submitNew}
            saving={creating}
          />
        )}

        {loading ? (
          <LoadingState label="Loading campaigns..." />
        ) : filteredCampaigns.length === 0 ? (
          <EmptyState
            icon={<Megaphone size={40} />}
            title={searchTerm ? 'No matching campaigns' : 'No campaigns yet'}
            description={searchTerm ? 'Try a different search term.' : 'Create your first homepage banner campaign.'}
          />
        ) : (
          filteredCampaigns.map((c) => {
            const dirty = isCampaignDirty(c.id);
            const busy = !!saving[c.id];
            const isUploading = uploadingSlot?.id === c.id;
            const form = forms[c.id] || pickFields(c);
            return (
              <WorkspaceCard
                key={c.id}
                id={`campaign-${c.id}`}
                bodyIdPrefix="campaigns"
                icon={Megaphone}
                title={form.name || c.name || 'Unnamed campaign'}
                subtitle={buildCampaignSubtitle(c)}
                collapsed={collapsed.has(c.id)}
                onToggle={() => toggleCollapsed(c.id)}
                dirty={dirty}
                headerRight={
                  <>
                    {dirty && <WorkspaceDirtyBadge />}
                    <StatusBadge tone={STATUS_MAP[c.status] || 'neutral'} label={c.status} />
                  </>
                }
                footer={
                  <>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => previewCampaign(c)}
                      title="Preview on storefront"
                    >
                      <ExternalLink size={14} /> <span>Preview</span>
                    </button>
                    {canWrite && (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => toggleActive(c)}
                        disabled={busy || dirty}
                        title={dirty ? 'Save changes first' : c.isActive ? 'Deactivate campaign' : 'Activate campaign'}
                      >
                        <Power size={14} /> <span>{c.isActive ? 'Deactivate' : 'Activate'}</span>
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        className="btn btn--outline btn--sm"
                        onClick={() => askDelete(c)}
                        disabled={busy || isUploading}
                      >
                        <Trash2 size={14} /> <span>Delete</span>
                      </button>
                    )}
                    {dirty && canWrite && (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm ws-reset-btn"
                        onClick={() => resetCampaign(c.id)}
                        disabled={busy}
                      >
                        <RotateCcw size={14} /> <span>Reset</span>
                      </button>
                    )}
                    {canWrite && (
                      <button
                        type="button"
                        className="btn btn--primary ws-save-btn"
                        disabled={busy || isUploading || !dirty}
                        onClick={() => saveCampaign(c.id)}
                        aria-label={`Save ${form.name || c.name}`}
                      >
                        {busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                        <span>{busy ? 'Saving…' : 'Save Changes'}</span>
                      </button>
                    )}
                  </>
                }
              >
                <div className="campaign-form">
                  <FormField label="Campaign Name" required>
                    <input type="text" value={form.name} onChange={setField(c.id, 'name')} disabled={!canWrite} placeholder="e.g. Summer Sale 2027" />
                  </FormField>

                  <FormField label="Eyebrow Text" hint="Small text above the heading">
                    <input type="text" value={form.eyebrow} onChange={setField(c.id, 'eyebrow')} disabled={!canWrite} placeholder="e.g. Limited Time" />
                  </FormField>

                  <FormField label="Heading" required>
                    <input type="text" value={form.heading} onChange={setField(c.id, 'heading')} disabled={!canWrite} placeholder="e.g. The Summer Collection" />
                  </FormField>

                  <FormField label="Subheading">
                    <textarea rows={2} value={form.subheading} onChange={setField(c.id, 'subheading')} disabled={!canWrite} placeholder="e.g. Discover fragrances inspired by warm summer evenings" />
                  </FormField>

                  <div className="ws-row">
                    <FormField label="CTA Label">
                      <input type="text" value={form.ctaLabel} onChange={setField(c.id, 'ctaLabel')} disabled={!canWrite} placeholder="e.g. Shop Now" />
                    </FormField>
                    <FormField label="CTA Link">
                      <input type="text" value={form.ctaHref} onChange={setField(c.id, 'ctaHref')} disabled={!canWrite} placeholder="e.g. shop.html?collection=summer" />
                    </FormField>
                  </div>

                  <div className="ws-row">
                    <FormField label="Starts At" required>
                      <input type="datetime-local" value={form.startsAt} onChange={setField(c.id, 'startsAt')} disabled={!canWrite} />
                    </FormField>
                    <FormField label="Ends At" hint="Leave empty for no end date">
                      <input type="datetime-local" value={form.endsAt} onChange={setField(c.id, 'endsAt')} disabled={!canWrite} />
                    </FormField>
                  </div>

                  <div className="ws-row">
                    <FormField label="Priority" hint="Higher = shown first">
                      <input type="number" value={form.priority} onChange={setField(c.id, 'priority')} disabled={!canWrite} />
                    </FormField>
                    <FormField label="Published">
                      <label className="campaign-active-check">
                        <input type="checkbox" checked={!!form.isActive} onChange={setField(c.id, 'isActive')} disabled={!canWrite} />
                        Active (visible when within date range)
                      </label>
                    </FormField>
                  </div>

                  <div className="campaign-media" role="group" aria-label="Hero images">
                    <div className="campaign-media__head">
                      <span className="campaign-media__title">
                        Hero Images
                        <InfoTip label="About hero images">
                          <p>Hero images appear on the homepage when the campaign is active and within its date range.</p>
                          <p>Upload separate desktop (16:9) and mobile (4:5) images for optimal display on all devices.</p>
                        </InfoTip>
                      </span>
                      <span className="campaign-media__sub">Upload a desktop and mobile banner for the campaign hero</span>
                    </div>
                    <div className="campaign-media__grid">
                      <div className="campaign-media__cell">
                        <span className="campaign-media__label">Desktop · 16 : 9</span>
                        <ImageSlot
                          label="Desktop image"
                          imageUrl={c.desktopImage}
                          onUpload={canWrite ? (file) => handleImageUpload(c.id, file, 'desktop') : undefined}
                          onRemove={canWrite ? () => handleImageRemove(c.id, 'desktop') : undefined}
                          uploading={uploadingSlot?.id === c.id && uploadingSlot?.slot === 'desktop'}
                          aspectRatio="16 / 9"
                          maxWidth="300px"
                          disabled={!canWrite}
                          accept="image/*"
                        />
                      </div>
                      <div className="campaign-media__cell">
                        <span className="campaign-media__label">Mobile · 4 : 5</span>
                        <ImageSlot
                          label="Mobile image"
                          imageUrl={c.mobileImage}
                          onUpload={canWrite ? (file) => handleImageUpload(c.id, file, 'mobile') : undefined}
                          onRemove={canWrite ? () => handleImageRemove(c.id, 'mobile') : undefined}
                          uploading={uploadingSlot?.id === c.id && uploadingSlot?.slot === 'mobile'}
                          aspectRatio="4 / 5"
                          maxWidth="180px"
                          disabled={!canWrite}
                          accept="image/*"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </WorkspaceCard>
            );
          })
        )}
      </div>

      <ConfirmDelete
        isOpen={!!deleteTarget}
        title={deleteTarget ? `Delete "${deleteTarget.name}"?` : 'Delete campaign?'}
        body={<p>This cannot be undone. The campaign is removed from the homepage immediately.</p>}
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

        .campaign-form { display: flex; flex-direction: column; gap: var(--sp-3, 12px); }
        .campaign-active-check {
          display: flex;
          align-items: center;
          gap: var(--sp-2, 8px);
          font-size: 0.85rem;
          color: var(--text-muted);
          min-height: 44px;
          cursor: pointer;
        }
        .campaign-active-check input[type="checkbox"] {
          width: 20px; height: 20px;
          accent-color: var(--y-base);
          cursor: pointer;
        }

        .campaign-media {
          margin-top: var(--sp-4, 16px);
          padding-top: var(--sp-4, 16px);
          border-top: 1px dashed var(--border-default, rgba(253,248,241,.15));
        }
        .campaign-media__head {
          display: flex;
          flex-direction: column;
          gap: 2px;
          margin-bottom: var(--sp-4, 16px);
        }
        .campaign-media__title {
          font-size: 0.82rem;
          font-weight: 600;
          color: var(--text-primary);
        }
        .campaign-media__sub {
          font-size: 0.72rem;
          color: var(--text-muted);
        }
        .campaign-media__grid {
          display: flex;
          flex-direction: column;
          gap: var(--sp-5, 20px);
          align-items: center;
        }
        .campaign-media__cell {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--sp-2, 8px);
          width: 100%;
        }
        .campaign-media__label {
          font-size: 0.7rem;
          font-weight: 500;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--text-muted);
        }

        @media (min-width: 640px) {
          .ws-list-actions { justify-content: flex-end; }
          .ws-list-actions > * { flex: 0 0 auto; }
          .campaign-active-check { min-height: 0; }
          .campaign-active-check input[type="checkbox"] { width: 16px; height: 16px; }
          .campaign-media__grid {
            flex-direction: row;
            justify-content: center;
            align-items: flex-start;
          }
          .campaign-media__cell { max-width: 340px; }
        }
      `}} />
    </div>
  );
}

function NewCampaignCard({ form, onField, onCancel, onSave, saving }) {
  const canSave = !!form.name?.trim() && !saving;
  return (
    <WorkspaceCard
      id="new-campaign"
      bodyIdPrefix="campaigns"
      icon={Plus}
      title="New campaign"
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
            <span>{saving ? 'Saving…' : 'Create Campaign'}</span>
          </button>
        </>
      }
    >
      <div className="campaign-form">
        <FormField label="Campaign Name" required>
          <input type="text" value={form.name} onChange={onField('name')} placeholder="e.g. Summer Sale 2027" autoFocus />
        </FormField>
        <FormField label="Eyebrow Text" hint="Small text above the heading">
          <input type="text" value={form.eyebrow} onChange={onField('eyebrow')} placeholder="e.g. Limited Time" />
        </FormField>
        <FormField label="Heading" required>
          <input type="text" value={form.heading} onChange={onField('heading')} placeholder="e.g. The Summer Collection" />
        </FormField>
        <FormField label="Subheading">
          <textarea rows={2} value={form.subheading} onChange={onField('subheading')} placeholder="e.g. Discover fragrances inspired by warm summer evenings" />
        </FormField>
        <div className="ws-row">
          <FormField label="CTA Label">
            <input type="text" value={form.ctaLabel} onChange={onField('ctaLabel')} placeholder="e.g. Shop Now" />
          </FormField>
          <FormField label="CTA Link">
            <input type="text" value={form.ctaHref} onChange={onField('ctaHref')} placeholder="e.g. shop.html?collection=summer" />
          </FormField>
        </div>
        <div className="ws-row">
          <FormField label="Starts At" required>
            <input type="datetime-local" value={form.startsAt} onChange={onField('startsAt')} />
          </FormField>
          <FormField label="Ends At" hint="Leave empty for no end date">
            <input type="datetime-local" value={form.endsAt} onChange={onField('endsAt')} />
          </FormField>
        </div>
        <div className="ws-row">
          <FormField label="Priority" hint="Higher = shown first">
            <input type="number" value={form.priority} onChange={onField('priority')} />
          </FormField>
          <FormField label="Published">
            <label className="campaign-active-check">
              <input type="checkbox" checked={!!form.isActive} onChange={onField('isActive')} />
              Active (visible when within date range)
            </label>
          </FormField>
        </div>
        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
          Hero images can be uploaded after creation — save first, then open the card.
        </p>
      </div>
    </WorkspaceCard>
  );
}

export default Campaigns;
