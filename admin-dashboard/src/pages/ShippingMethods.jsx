import { useState, useEffect, useCallback } from 'react'
import {
  Truck, Globe, MapPin, Plus, Zap, Clock, Gauge,
  ShoppingBag, Navigation, Settings, Plug, CheckCircle,
  AlertCircle, Loader2, ExternalLink, Copy,
} from 'lucide-react'
import { adminOpsApi, settingsApi } from '../services/api'
import { WorkspaceCard, WorkspaceDirtyBadge } from '../components/WorkspaceCard'
import { WorkspaceTabs } from '../components/WorkspaceTabs'
import { WorkspaceHero } from '../components/WorkspaceHero'
import { FormField } from '../components/FormField'
import { ConfirmDelete } from '../components/ConfirmDelete'
import { EmptyState } from '../components/EmptyState'
import { LoadingState } from '../components/LoadingState'
import { useHashTab } from '../hooks/useHashTab'
import { useDirtyKeys } from '../hooks/useDirtyKeys'
import { useBeforeUnloadDirty } from '../hooks/useBeforeUnloadDirty'
import { useMessaging } from '../context/MessagingContext'

const TABS = [
  { id: 'methods',  label: 'Service Levels',    icon: Truck },
  { id: 'zones',    label: 'Delivery Zones',    icon: Globe },
  { id: 'collect',  label: 'Collection Points', icon: MapPin },
  { id: 'general',  label: 'General',           icon: Settings },
  { id: 'integrations', label: 'Integrations',  icon: Plug },
]

const SERVICE_LEVELS = [
  { value: 'STANDARD',       label: 'Standard',         icon: Truck },
  { value: 'EXPRESS',        label: 'Express',          icon: Zap },
  { value: 'SAME_DAY',       label: 'Same Day',         icon: Clock },
  { value: 'ECONOMY',        label: 'Economy',          icon: Gauge },
  { value: 'CLICK_COLLECT',  label: 'Click & Collect',  icon: ShoppingBag },
  { value: 'LOCAL_DELIVERY', label: 'Local Delivery',   icon: Navigation },
]

const CARRIERS = [
  'MANUAL', 'TCG', 'ARAMEX', 'PAXI', 'PARGO', 'BOBGO', 'RAM', 'FASTWAY', 'DPD',
]

const PRICING_MODELS = [
  { value: 'FLAT',          label: 'Flat rate' },
  { value: 'FREE',          label: 'Always free' },
  { value: 'THRESHOLD',     label: 'Free above threshold' },
  { value: 'WEIGHT_BASED',  label: 'Weight-based (tiered)' },
  { value: 'WEIGHT_TIERED', label: 'Weight tiered + free threshold' },
]

const SA_PROVINCES = [
  { code: 'GP', name: 'Gauteng' },
  { code: 'WC', name: 'Western Cape' },
  { code: 'KZN', name: 'KwaZulu-Natal' },
  { code: 'EC', name: 'Eastern Cape' },
  { code: 'LP', name: 'Limpopo' },
  { code: 'MP', name: 'Mpumalanga' },
  { code: 'NW', name: 'North West' },
  { code: 'FS', name: 'Free State' },
  { code: 'NC', name: 'Northern Cape' },
]

const EMPTY_METHOD = {
  key: '', name: '', description: '', serviceLevel: 'STANDARD', carrier: 'MANUAL',
  pricingModel: 'FLAT', flatRate: '', freeAbove: '', weightRates: [],
  minDays: '', maxDays: '', cutoffTime: '', provinces: [],
  trackingUrlTemplate: '', sortOrder: '0', active: true,
  scope: 'DOMESTIC', allowsPoBox: true,
  maxWeightGrams: '', maxLengthMm: '', maxWidthMm: '', maxHeightMm: '',
}

const EMPTY_ZONE = {
  name: '', country: 'South Africa', postalPattern: '', provinces: [],
  baseRate: '', freeAbove: '', surcharge: '0',
}

function toForm(m) {
  if (!m) return { ...EMPTY_METHOD }
  return {
    key: m.key || '',
    name: m.name || '',
    description: m.description || '',
    serviceLevel: m.serviceLevel || 'STANDARD',
    carrier: m.carrier || 'MANUAL',
    pricingModel: m.pricingModel || 'FLAT',
    flatRate: m.flatRate != null ? String(m.flatRate) : '',
    freeAbove: m.freeAbove != null ? String(m.freeAbove) : '',
    weightRates: Array.isArray(m.weightRates) ? m.weightRates : [],
    minDays: m.minDays != null ? String(m.minDays) : '',
    maxDays: m.maxDays != null ? String(m.maxDays) : '',
    cutoffTime: m.cutoffTime || '',
    provinces: Array.isArray(m.provinces) ? m.provinces : [],
    trackingUrlTemplate: m.trackingUrlTemplate || '',
    sortOrder: m.sortOrder != null ? String(m.sortOrder) : '0',
    active: m.active !== false,
    scope: m.scope || 'DOMESTIC',
    allowsPoBox: m.allowsPoBox !== false,
    maxWeightGrams: m.maxWeightGrams != null ? String(m.maxWeightGrams) : '',
    maxLengthMm: m.maxLengthMm != null ? String(m.maxLengthMm) : '',
    maxWidthMm: m.maxWidthMm != null ? String(m.maxWidthMm) : '',
    maxHeightMm: m.maxHeightMm != null ? String(m.maxHeightMm) : '',
  }
}

function toZoneForm(z) {
  if (!z) return { ...EMPTY_ZONE }
  return {
    name: z.name || '',
    country: z.country || 'South Africa',
    postalPattern: z.postalPattern || '',
    provinces: Array.isArray(z.provinces) ? z.provinces : [],
    baseRate: z.baseRate != null ? String(z.baseRate) : '',
    freeAbove: z.freeAbove != null ? String(z.freeAbove) : '',
    surcharge: z.surcharge != null ? String(z.surcharge) : '0',
  }
}

// ── Weight tier editor ────────────────────────────────────────────────────────
function WeightTierEditor({ tiers = [], onChange }) {
  function update(i, field, val) {
    const next = tiers.map((t, idx) => idx === i ? { ...t, [field]: val } : t)
    onChange(next)
  }
  function add() { onChange([...tiers, { upToGrams: '', rate: '' }]) }
  function remove(i) { onChange(tiers.filter((_, idx) => idx !== i)) }

  return (
    <div className="weight-tiers">
      <p className="weight-tiers__hint" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: '8px' }}>
        Each tier covers parcels up to that weight. The last tier covers everything above it.
      </p>
      {tiers.map((t, i) => (
        <div key={i} className="ws-row" style={{ alignItems: 'flex-end', gap: '8px', marginBottom: '8px' }}>
          <FormField label={i === 0 ? 'Up to (g)' : null} htmlFor={`tier-g-${i}`}>
            <input
              id={`tier-g-${i}`}
              type="number" min="1" className="form-input"
              placeholder="e.g. 500"
              value={t.upToGrams}
              onChange={e => update(i, 'upToGrams', e.target.value)}
            />
          </FormField>
          <FormField label={i === 0 ? 'Rate (R)' : null} htmlFor={`tier-r-${i}`}>
            <input
              id={`tier-r-${i}`}
              type="number" min="0" step="0.01" className="form-input"
              placeholder="e.g. 80"
              value={t.rate}
              onChange={e => update(i, 'rate', e.target.value)}
            />
          </FormField>
          <button
            type="button"
            className="btn btn--outline btn--sm"
            onClick={() => remove(i)}
            aria-label={`Remove tier ${i + 1}`}
            style={{ marginBottom: '2px' }}
          >
            Remove
          </button>
        </div>
      ))}
      <button type="button" className="btn btn--outline btn--sm" onClick={add} style={{ marginTop: '4px' }}>
        <Plus size={14} /> Add tier
      </button>
    </div>
  )
}

// ── Province multi-checkbox ───────────────────────────────────────────────────
function ProvinceCheckboxes({ value = [], onChange, label = 'Coverage', allLabel = 'All provinces' }) {
  const all = !value || value.length === 0
  function toggle(code) {
    if (value.includes(code)) onChange(value.filter(c => c !== code))
    else onChange([...value, code])
  }
  return (
    <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
      <legend style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '8px' }}>{label}</legend>
      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', fontSize: '0.85rem', cursor: 'pointer' }}>
        <input type="checkbox" checked={all} onChange={() => onChange([])} />
        {allLabel}
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: '6px' }}>
        {SA_PROVINCES.map(p => (
          <label key={p.code} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', cursor: 'pointer', padding: '4px 6px', borderRadius: '4px', background: value.includes(p.code) ? 'var(--color-surface-2, rgba(255,255,255,0.05))' : 'transparent' }}>
            <input type="checkbox" checked={value.includes(p.code)} onChange={() => toggle(p.code)} />
            <span style={{ fontWeight: 600, minWidth: '28px' }}>{p.code}</span>
            <span style={{ color: 'var(--text-muted)' }}>{p.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

// ── Method card ───────────────────────────────────────────────────────────────
function MethodCard({ method, onSaved, onDeleted }) {
  const { showMessage } = useMessaging()
  const [form, setForm] = useState(() => toForm(method))
  const [collapsed, setCollapsed] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const isNew = !method?.id

  const [saved, setSaved] = useState(() => toForm(method))
  const { anyDirty } = useDirtyKeys(form, saved)
  useBeforeUnloadDirty(anyDirty)

  function set(field, val) { setForm(f => ({ ...f, [field]: val })) }

  async function handleSave(e) {
    e.preventDefault()
    if (!form.name) return showMessage('error', 'Validation', 'Name is required')
    setSaving(true)
    try {
      const payload = {
        name: form.name,
        description: form.description || null,
        serviceLevel: form.serviceLevel,
        carrier: form.carrier,
        pricingModel: form.pricingModel,
        flatRate: parseFloat(form.flatRate) || 0,
        freeAbove: form.freeAbove !== '' ? parseFloat(form.freeAbove) : null,
        weightRates: form.weightRates.length
          ? form.weightRates.map(t => ({ upToGrams: parseInt(t.upToGrams), rate: parseFloat(t.rate) }))
          : null,
        minDays: form.minDays !== '' ? parseInt(form.minDays) : null,
        maxDays: form.maxDays !== '' ? parseInt(form.maxDays) : null,
        cutoffTime: form.cutoffTime || null,
        provinces: form.provinces.length ? form.provinces : null,
        trackingUrlTemplate: form.trackingUrlTemplate || null,
        sortOrder: parseInt(form.sortOrder) || 0,
        active: form.active,
        scope: form.scope,
        allowsPoBox: form.allowsPoBox,
        maxWeightGrams: form.maxWeightGrams !== '' ? parseInt(form.maxWeightGrams) : null,
        maxLengthMm: form.maxLengthMm !== '' ? parseInt(form.maxLengthMm) : null,
        maxWidthMm: form.maxWidthMm !== '' ? parseInt(form.maxWidthMm) : null,
        maxHeightMm: form.maxHeightMm !== '' ? parseInt(form.maxHeightMm) : null,
      }
      if (isNew) {
        if (!form.key) return showMessage('error', 'Validation', 'Key is required')
        payload.key = form.key.toLowerCase().replace(/\s+/g, '-')
        await adminOpsApi.shipping.methods.create(payload)
        showMessage('success', 'Created', `"${form.name}" created`)
      } else {
        await adminOpsApi.shipping.methods.update(method.id, payload)
        setSaved(toForm({ ...method, ...payload }))
        showMessage('success', 'Saved', `"${form.name}" saved`)
      }
      onSaved()
    } catch (err) {
      showMessage('error', 'Error', err?.response?.data?.error || 'Save failed')
    } finally { setSaving(false) }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      await adminOpsApi.shipping.methods.delete(method.id)
      showMessage('success', 'Disabled', `"${method.name}" disabled`)
      onDeleted()
    } catch (err) {
      showMessage('error', 'Error', err?.response?.data?.error || 'Delete failed')
    } finally { setDeleting(false); setConfirmOpen(false) }
  }

  // The on/off switch — flips `active` and persists immediately so the toggle
  // is a one-click action, independent of the form's dirty state.
  async function toggleActive() {
    if (isNew) { set('active', !form.active); return }
    const next = !form.active
    setForm(f => ({ ...f, active: next }))
    try {
      await adminOpsApi.shipping.methods.update(method.id, { active: next })
      setSaved(s => ({ ...s, active: next }))
      showMessage('success', next ? 'Enabled' : 'Disabled', `"${form.name}" is now ${next ? 'active' : 'inactive'}`)
      onSaved()
    } catch {
      setForm(f => ({ ...f, active: !next }))
      showMessage('error', 'Error', 'Could not update status')
    }
  }

  const needsWeightRates = ['WEIGHT_BASED', 'WEIGHT_TIERED'].includes(form.pricingModel)

  return (
    <>
      <WorkspaceCard
        as="form"
        onSubmit={handleSave}
        icon={Truck}
        title={isNew ? 'New shipping method' : form.name}
        subtitle={isNew ? null : `${form.serviceLevel} · ${form.carrier} · ${PRICING_MODELS.find(p => p.value === form.pricingModel)?.label || form.pricingModel}`}
        collapsed={collapsed}
        onToggle={() => setCollapsed(c => !c)}
        headerRight={
          <>
            {anyDirty && <WorkspaceDirtyBadge />}
            {!isNew && (
              <button
                type="button"
                role="switch"
                aria-checked={form.active}
                aria-label={`${form.active ? 'Disable' : 'Enable'} ${form.name}`}
                className={`cp-switch ${form.active ? 'cp-switch--on' : ''}`}
                onClick={(e) => { e.stopPropagation(); toggleActive() }}
                title={form.active ? 'Active — click to disable' : 'Inactive — click to enable'}
              >
                <span className="cp-switch__track"><span className="cp-switch__thumb" /></span>
                <span className="cp-switch__label">{form.active ? 'On' : 'Off'}</span>
              </button>
            )}
          </>
        }
        nested
        footerClassName="ws-card-footer"
        footer={
          <>
            {!isNew && (
              <button type="button" className="btn btn--outline" onClick={() => setConfirmOpen(true)}>
                Remove
              </button>
            )}
            {anyDirty && (
              <button type="button" className="btn btn--outline" onClick={() => setForm(toForm(method))}>
                Reset
              </button>
            )}
            <button
              type="submit"
              className="btn btn--primary ws-save-btn"
              disabled={saving || (!anyDirty && !isNew)}
            >
              {saving ? 'Saving…' : isNew ? 'Create method' : 'Save changes'}
            </button>
          </>
        }
      >
        <div className="ws-stack">
          <div className="ws-row">
            <FormField label="Method name" required htmlFor={`mn-${method?.id || 'new'}`}>
              <input
                id={`mn-${method?.id || 'new'}`}
                className="form-input"
                value={form.name}
                onChange={e => set('name', e.target.value)}
                placeholder="e.g. TCG Standard"
              />
            </FormField>
            {isNew && (
              <FormField
                label="Key (URL slug)"
                required
                hint="Lowercase, no spaces. Cannot be changed after creation."
                htmlFor={`mk-new`}
              >
                <input
                  id="mk-new"
                  className="form-input"
                  value={form.key}
                  onChange={e => set('key', e.target.value.toLowerCase().replace(/\s+/g, '-'))}
                  placeholder="e.g. tcg-standard"
                />
              </FormField>
            )}
          </div>

          <FormField
            label="Description"
            htmlFor={`md-${method?.id || 'new'}`}
            hint="Internal note. Customers never see courier details."
          >
            <input
              id={`md-${method?.id || 'new'}`}
              className="form-input"
              value={form.description}
              onChange={e => set('description', e.target.value)}
              placeholder="e.g. Delivered in 3-5 business days nationwide"
            />
          </FormField>

          <div className="ws-row">
            <FormField label="Service level" htmlFor={`msl-${method?.id || 'new'}`}>
              <select
                id={`msl-${method?.id || 'new'}`}
                className="form-input"
                value={form.serviceLevel}
                onChange={e => set('serviceLevel', e.target.value)}
              >
                {SERVICE_LEVELS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </FormField>
            <FormField label="Carrier" htmlFor={`mc-${method?.id || 'new'}`}>
              <select
                id={`mc-${method?.id || 'new'}`}
                className="form-input"
                value={form.carrier}
                onChange={e => set('carrier', e.target.value)}
              >
                {CARRIERS.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </FormField>
          </div>

          <div style={{ borderTop: '1px dashed var(--color-border)', paddingTop: '16px', marginTop: '4px' }}>
            <p style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '4px' }}>Courier cost</p>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
              What this courier costs TOCA. Customers pay their delivery zone's fee; each order is assigned the cheapest courier that serves the address.
            </p>

            <FormField label="Pricing model" htmlFor={`mpm-${method?.id || 'new'}`}>
              <select
                id={`mpm-${method?.id || 'new'}`}
                className="form-input"
                value={form.pricingModel}
                onChange={e => set('pricingModel', e.target.value)}
              >
                {PRICING_MODELS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </FormField>

            {form.pricingModel !== 'FREE' && !needsWeightRates && (
              <div className="ws-row">
                <FormField
                  label="Flat rate (R)"
                  htmlFor={`mfr-${method?.id || 'new'}`}
                  hint="Applies below the free threshold"
                >
                  <input
                    id={`mfr-${method?.id || 'new'}`}
                    type="number" min="0" step="0.01"
                    className="form-input"
                    value={form.flatRate}
                    onChange={e => set('flatRate', e.target.value)}
                    placeholder="0.00"
                  />
                </FormField>
                {['THRESHOLD', 'FLAT'].includes(form.pricingModel) && (
                  <FormField
                    label="Free above (R)"
                    htmlFor={`mfa-${method?.id || 'new'}`}
                    hint="Leave blank for no threshold"
                  >
                    <input
                      id={`mfa-${method?.id || 'new'}`}
                      type="number" min="0" step="0.01"
                      className="form-input"
                      value={form.freeAbove}
                      onChange={e => set('freeAbove', e.target.value)}
                      placeholder="e.g. 1000"
                    />
                  </FormField>
                )}
              </div>
            )}

            {needsWeightRates && (
              <>
                <WeightTierEditor
                  tiers={form.weightRates}
                  onChange={v => set('weightRates', v)}
                />
                {form.pricingModel === 'WEIGHT_TIERED' && (
                  <FormField
                    label="Free above (R)"
                    htmlFor={`mfat-${method?.id || 'new'}`}
                    hint="Overrides all tiers when cart exceeds this amount"
                    style={{ marginTop: '12px' }}
                  >
                    <input
                      id={`mfat-${method?.id || 'new'}`}
                      type="number" min="0" step="0.01"
                      className="form-input"
                      value={form.freeAbove}
                      onChange={e => set('freeAbove', e.target.value)}
                      placeholder="e.g. 1200"
                    />
                  </FormField>
                )}
              </>
            )}
          </div>

          <div style={{ borderTop: '1px dashed var(--color-border)', paddingTop: '16px', marginTop: '4px' }}>
            <p style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '12px' }}>Delivery timing</p>

            <div className="ws-row">
              <FormField label="Min days" htmlFor={`mmin-${method?.id || 'new'}`}>
                <input
                  id={`mmin-${method?.id || 'new'}`}
                  type="number" min="0" className="form-input"
                  value={form.minDays}
                  onChange={e => set('minDays', e.target.value)}
                  placeholder="e.g. 3"
                />
              </FormField>
              <FormField label="Max days" htmlFor={`mmax-${method?.id || 'new'}`}>
                <input
                  id={`mmax-${method?.id || 'new'}`}
                  type="number" min="0" className="form-input"
                  value={form.maxDays}
                  onChange={e => set('maxDays', e.target.value)}
                  placeholder="e.g. 5"
                />
              </FormField>
            </div>

            {form.serviceLevel === 'SAME_DAY' && (
              <FormField
                label="Cutoff time"
                htmlFor={`mct-${method?.id || 'new'}`}
                hint="Orders placed after this time ship next day"
              >
                <input
                  id={`mct-${method?.id || 'new'}`}
                  type="time" className="form-input"
                  value={form.cutoffTime}
                  onChange={e => set('cutoffTime', e.target.value)}
                />
              </FormField>
            )}

            <FormField
              label="Tracking URL template"
              htmlFor={`mtu-${method?.id || 'new'}`}
              hint="Use {tracking_number} as the placeholder"
            >
              <input
                id={`mtu-${method?.id || 'new'}`}
                className="form-input"
                value={form.trackingUrlTemplate}
                onChange={e => set('trackingUrlTemplate', e.target.value)}
                placeholder="https://track.example.com/?id={tracking_number}"
              />
            </FormField>
          </div>

          <div style={{ borderTop: '1px dashed var(--color-border)', paddingTop: '16px', marginTop: '4px' }}>
            <p style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '4px' }}>Eligibility</p>
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
              Orders this courier can't take are skipped when TOCA assigns a courier. Leave a limit blank for no limit.
            </p>

            <div className="ws-row">
              <FormField label="Destinations" htmlFor={`msc-${method?.id || 'new'}`}>
                <select
                  id={`msc-${method?.id || 'new'}`}
                  className="form-input"
                  value={form.scope}
                  onChange={e => set('scope', e.target.value)}
                >
                  <option value="DOMESTIC">Domestic (South Africa)</option>
                  <option value="INTERNATIONAL">International (outside South Africa)</option>
                </select>
              </FormField>
              <FormField label="Max weight (g)" htmlFor={`mmw-${method?.id || 'new'}`}>
                <input
                  id={`mmw-${method?.id || 'new'}`}
                  type="number" min="0" step="1" className="form-input"
                  value={form.maxWeightGrams}
                  onChange={e => set('maxWeightGrams', e.target.value)}
                  placeholder="e.g. 5000"
                />
              </FormField>
            </div>

            <div className="ws-row">
              {[['maxLengthMm', 'Max length (mm)', 'mml'], ['maxWidthMm', 'Max width (mm)', 'mmwd'], ['maxHeightMm', 'Max height (mm)', 'mmh']].map(([field, label, idp]) => (
                <FormField key={field} label={label} htmlFor={`${idp}-${method?.id || 'new'}`}>
                  <input
                    id={`${idp}-${method?.id || 'new'}`}
                    type="number" min="0" step="1" className="form-input"
                    value={form[field]}
                    onChange={e => set(field, e.target.value)}
                  />
                </FormField>
              ))}
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', cursor: 'pointer', minHeight: '44px' }}>
              <input
                type="checkbox"
                checked={form.allowsPoBox}
                onChange={e => set('allowsPoBox', e.target.checked)}
              />
              Delivers to P.O. boxes and private bags
            </label>
          </div>

          <div style={{ borderTop: '1px dashed var(--color-border)', paddingTop: '16px', marginTop: '4px' }}>
            <ProvinceCheckboxes
              label="Province coverage"
              value={form.provinces}
              onChange={v => set('provinces', v)}
            />
          </div>

          <div className="ws-row" style={{ marginTop: '8px' }}>
            <FormField label="Sort order" htmlFor={`mso-${method?.id || 'new'}`} hint="Lower numbers appear first">
              <input
                id={`mso-${method?.id || 'new'}`}
                type="number" min="0" className="form-input"
                value={form.sortOrder}
                onChange={e => set('sortOrder', e.target.value)}
              />
            </FormField>
          </div>
        </div>
      </WorkspaceCard>

      <ConfirmDelete
        isOpen={confirmOpen}
        title={`Remove "${method?.name}"?`}
        body="This method will be disabled and no longer shown at checkout. Existing orders are not affected."
        confirmLabel="Remove"
        busy={deleting}
        destructive
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleDelete}
      />
    </>
  )
}

// ── Zone card ─────────────────────────────────────────────────────────────────
function ZoneCard({ zone, onSaved, onDeleted }) {
  const { showMessage } = useMessaging()
  const [form, setForm] = useState(() => toZoneForm(zone))
  const [collapsed, setCollapsed] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const isNew = !zone?.id

  const [saved, setSaved] = useState(() => toZoneForm(zone))
  const { anyDirty } = useDirtyKeys(form, saved)
  useBeforeUnloadDirty(anyDirty)

  function set(field, val) { setForm(f => ({ ...f, [field]: val })) }

  async function handleSave(e) {
    e.preventDefault()
    if (!form.name) return showMessage('error', 'Validation', 'Zone name is required')
    setSaving(true)
    try {
      const payload = {
        name: form.name,
        country: form.country || null,
        postalPattern: form.postalPattern || null,
        provinces: form.provinces.length ? form.provinces : null,
        baseRate: parseFloat(form.baseRate) || 0,
        freeAbove: form.freeAbove !== '' ? parseFloat(form.freeAbove) : null,
        surcharge: parseFloat(form.surcharge) || 0,
      }
      if (isNew) {
        await adminOpsApi.shipping.zones.create(payload)
        showMessage('success', 'Created', 'Zone created')
      } else {
        await adminOpsApi.shipping.zones.update(zone.id, payload)
        setSaved(toZoneForm({ ...zone, ...payload }))
        showMessage('success', 'Saved', 'Zone saved')
      }
      onSaved()
    } catch (err) {
      showMessage('error', 'Error', err?.response?.data?.error || 'Save failed')
    } finally { setSaving(false) }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      await adminOpsApi.shipping.zones.delete(zone.id)
      showMessage('success', 'Deleted', 'Zone deleted')
      onDeleted()
    } catch {
      showMessage('error', 'Error', 'Delete failed')
    } finally { setDeleting(false); setConfirmOpen(false) }
  }

  return (
    <>
      <WorkspaceCard
        as="form"
        onSubmit={handleSave}
        icon={Globe}
        title={isNew ? 'New delivery zone' : form.name}
        subtitle={isNew ? null : `${form.country || 'All countries'} · R${form.baseRate || 0} base rate${Number(form.surcharge) > 0 ? ` · R${form.surcharge} surcharge` : ''}`}
        collapsed={collapsed}
        onToggle={() => setCollapsed(c => !c)}
        headerRight={anyDirty ? <WorkspaceDirtyBadge /> : null}
        nested
        footerClassName="ws-card-footer"
        footer={
          <>
            {!isNew && (
              <button type="button" className="btn btn--outline" onClick={() => setConfirmOpen(true)}>Delete</button>
            )}
            {anyDirty && (
              <button type="button" className="btn btn--outline" onClick={() => setForm(toZoneForm(zone))}>Reset</button>
            )}
            <button type="submit" className="btn btn--primary ws-save-btn" disabled={saving || (!anyDirty && !isNew)}>
              {saving ? 'Saving…' : isNew ? 'Create zone' : 'Save changes'}
            </button>
          </>
        }
      >
        <div className="ws-stack">
          <div className="ws-row">
            <FormField label="Zone name" required htmlFor={`zn-${zone?.id || 'new'}`}>
              <input id={`zn-${zone?.id || 'new'}`} className="form-input" value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Remote SA" />
            </FormField>
            <FormField label="Country" htmlFor={`zc-${zone?.id || 'new'}`}>
              <input id={`zc-${zone?.id || 'new'}`} className="form-input" value={form.country} onChange={e => set('country', e.target.value)} placeholder="South Africa" />
            </FormField>
          </div>

          <FormField label="Postal code prefix" htmlFor={`zpp-${zone?.id || 'new'}`} hint="Postal codes starting with this prefix match this zone; the longest prefix wins. Leave blank for a country-wide zone.">
            <input id={`zpp-${zone?.id || 'new'}`} className="form-input" value={form.postalPattern} onChange={e => set('postalPattern', e.target.value)} placeholder="e.g. 8" />
          </FormField>

          <ProvinceCheckboxes
            label="Provinces in this zone"
            allLabel="All / not province-based"
            value={form.provinces}
            onChange={v => set('provinces', v)}
          />

          <div className="ws-row">
            <FormField label="Base rate (R)" htmlFor={`zbr-${zone?.id || 'new'}`}>
              <input id={`zbr-${zone?.id || 'new'}`} type="number" min="0" step="0.01" className="form-input" value={form.baseRate} onChange={e => set('baseRate', e.target.value)} placeholder="0.00" />
            </FormField>
            <FormField label="Free above (R)" htmlFor={`zfa-${zone?.id || 'new'}`} hint="Leave blank to disable free shipping in this zone">
              <input id={`zfa-${zone?.id || 'new'}`} type="number" min="0" step="0.01" className="form-input" value={form.freeAbove} onChange={e => set('freeAbove', e.target.value)} placeholder="e.g. 1000" />
            </FormField>
          </div>

          <FormField label="Remote surcharge (R)" htmlFor={`zs-${zone?.id || 'new'}`} hint="Added to this zone's base rate">
            <input id={`zs-${zone?.id || 'new'}`} type="number" min="0" step="0.01" className="form-input" value={form.surcharge} onChange={e => set('surcharge', e.target.value)} placeholder="0.00" />
          </FormField>
        </div>
      </WorkspaceCard>

      <ConfirmDelete
        isOpen={confirmOpen}
        title={`Delete zone "${zone?.name}"?`}
        body="This zone will be removed. Existing orders are not affected."
        confirmLabel="Delete"
        busy={deleting}
        destructive
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleDelete}
      />
    </>
  )
}

// ── Collection point card ─────────────────────────────────────────────────────
const EMPTY_POINT = {
  name: '', addressLine1: '', addressLine2: '', city: '', province: 'GP',
  postalCode: '', phone: '', openingHours: '', instructions: '', active: true,
}

function toPointForm(p) {
  if (!p) return { ...EMPTY_POINT }
  return {
    name: p.name || '',
    addressLine1: p.addressLine1 || '',
    addressLine2: p.addressLine2 || '',
    city: p.city || '',
    province: p.province || 'GP',
    postalCode: p.postalCode || '',
    phone: p.phone || '',
    openingHours: p.openingHours || '',
    instructions: p.instructions || '',
    active: p.active !== false,
  }
}

function CollectionPointCard({ point, onSaved, onDeleted }) {
  const { showMessage } = useMessaging()
  const [form, setForm] = useState(() => toPointForm(point))
  const [collapsed, setCollapsed] = useState(() => !!point?.id)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const isNew = !point?.id

  const [saved, setSaved] = useState(() => toPointForm(point))
  const { anyDirty } = useDirtyKeys(form, saved)
  useBeforeUnloadDirty(anyDirty)

  function set(field, val) { setForm(f => ({ ...f, [field]: val })) }

  async function persist(payload, successMsg) {
    if (isNew) {
      await adminOpsApi.shipping.collectionPoints.create(payload)
    } else {
      await adminOpsApi.shipping.collectionPoints.update(point.id, payload)
    }
    showMessage('success', isNew ? 'Created' : 'Saved', successMsg)
  }

  async function handleSave(e) {
    e.preventDefault()
    if (!form.name) return showMessage('error', 'Validation', 'Name is required')
    if (!form.addressLine1 || !form.city || !form.province || !form.postalCode) {
      return showMessage('error', 'Validation', 'Address, city, province and postal code are required')
    }
    setSaving(true)
    try {
      const payload = {
        name: form.name,
        addressLine1: form.addressLine1,
        addressLine2: form.addressLine2 || null,
        city: form.city,
        province: form.province,
        postalCode: form.postalCode,
        phone: form.phone || null,
        openingHours: form.openingHours || null,
        instructions: form.instructions || null,
        active: form.active,
      }
      await persist(payload, `"${form.name}" ${isNew ? 'created' : 'saved'}`)
      if (!isNew) setSaved(toPointForm({ ...point, ...payload }))
      onSaved()
    } catch (err) {
      showMessage('error', 'Error', err?.response?.data?.error || 'Save failed')
    } finally { setSaving(false) }
  }

  // The on/off switch — flips `active` and persists immediately so the toggle
  // is a one-click action, independent of the form's dirty state.
  async function toggleActive() {
    if (isNew) { set('active', !form.active); return }
    const next = !form.active
    setForm(f => ({ ...f, active: next }))
    try {
      await adminOpsApi.shipping.collectionPoints.update(point.id, { active: next })
      setSaved(s => ({ ...s, active: next }))
      showMessage('success', next ? 'Enabled' : 'Disabled', `"${form.name}" is now ${next ? 'active' : 'inactive'}`)
      onSaved()
    } catch {
      setForm(f => ({ ...f, active: !next }))
      showMessage('error', 'Error', 'Could not update status')
    }
  }

  async function handleDelete() {
    setDeleting(true)
    try {
      await adminOpsApi.shipping.collectionPoints.delete(point.id)
      showMessage('success', 'Removed', `"${point.name}" removed`)
      onDeleted()
    } catch (err) {
      showMessage('error', 'Error', err?.response?.data?.error || 'Delete failed')
    } finally { setDeleting(false); setConfirmOpen(false) }
  }

  const provinceName = SA_PROVINCES.find(p => p.code === form.province)?.name || form.province

  return (
    <>
      <WorkspaceCard
        as="form"
        onSubmit={handleSave}
        icon={MapPin}
        title={isNew ? 'New collection point' : form.name}
        subtitle={isNew ? null : `${form.city}, ${provinceName} · ${form.postalCode}`}
        collapsed={collapsed}
        onToggle={() => setCollapsed(c => !c)}
        headerRight={
          <>
            {anyDirty && <WorkspaceDirtyBadge />}
            {!isNew && (
              <button
                type="button"
                role="switch"
                aria-checked={form.active}
                aria-label={`${form.active ? 'Disable' : 'Enable'} ${form.name}`}
                className={`cp-switch ${form.active ? 'cp-switch--on' : ''}`}
                onClick={(e) => { e.stopPropagation(); toggleActive() }}
                title={form.active ? 'Active — click to disable' : 'Inactive — click to enable'}
              >
                <span className="cp-switch__track"><span className="cp-switch__thumb" /></span>
                <span className="cp-switch__label">{form.active ? 'On' : 'Off'}</span>
              </button>
            )}
          </>
        }
        nested
        footerClassName="ws-card-footer"
        footer={
          <>
            {!isNew && (
              <button type="button" className="btn btn--outline" onClick={() => setConfirmOpen(true)}>
                Remove
              </button>
            )}
            {anyDirty && (
              <button type="button" className="btn btn--outline" onClick={() => setForm(toPointForm(point))}>
                Reset
              </button>
            )}
            <button type="submit" className="btn btn--primary ws-save-btn" disabled={saving || (!anyDirty && !isNew)}>
              {saving ? 'Saving…' : isNew ? 'Create point' : 'Save changes'}
            </button>
          </>
        }
      >
        <div className="ws-stack">
          <FormField label="Location name" required htmlFor={`cpn-${point?.id || 'new'}`} hint="Shown to customers who choose Click & Collect.">
            <input id={`cpn-${point?.id || 'new'}`} className="form-input" value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g. TOCA Midrand" />
          </FormField>

          <FormField label="Address line 1" required htmlFor={`cpa1-${point?.id || 'new'}`}>
            <input id={`cpa1-${point?.id || 'new'}`} className="form-input" value={form.addressLine1} onChange={e => set('addressLine1', e.target.value)} placeholder="e.g. Unit 49 Summit Place, Fifth St" />
          </FormField>

          <FormField label="Address line 2" htmlFor={`cpa2-${point?.id || 'new'}`} hint="Optional — complex, suite, or landmark.">
            <input id={`cpa2-${point?.id || 'new'}`} className="form-input" value={form.addressLine2} onChange={e => set('addressLine2', e.target.value)} placeholder="e.g. Summit Place Office Park" />
          </FormField>

          <div className="ws-row">
            <FormField label="City / Suburb" required htmlFor={`cpc-${point?.id || 'new'}`}>
              <input id={`cpc-${point?.id || 'new'}`} className="form-input" value={form.city} onChange={e => set('city', e.target.value)} placeholder="e.g. Midrand" />
            </FormField>
            <FormField label="Province" required htmlFor={`cpp-${point?.id || 'new'}`}>
              <select id={`cpp-${point?.id || 'new'}`} className="form-input" value={form.province} onChange={e => set('province', e.target.value)}>
                {SA_PROVINCES.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}
              </select>
            </FormField>
            <FormField label="Postal code" required htmlFor={`cppc-${point?.id || 'new'}`}>
              <input id={`cppc-${point?.id || 'new'}`} className="form-input" value={form.postalCode} onChange={e => set('postalCode', e.target.value)} placeholder="e.g. 1686" />
            </FormField>
          </div>

          <div className="ws-row">
            <FormField label="Contact phone" htmlFor={`cpph-${point?.id || 'new'}`} hint="Optional.">
              <input id={`cpph-${point?.id || 'new'}`} className="form-input" value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="e.g. 011 555 0100" />
            </FormField>
            <FormField label="Opening hours" htmlFor={`cpoh-${point?.id || 'new'}`} hint="Optional.">
              <input id={`cpoh-${point?.id || 'new'}`} className="form-input" value={form.openingHours} onChange={e => set('openingHours', e.target.value)} placeholder="e.g. Mon–Fri 9am–5pm" />
            </FormField>
          </div>

          <FormField label="Collection instructions" htmlFor={`cpi-${point?.id || 'new'}`} hint="Optional — shown to customers at checkout and on the order.">
            <textarea id={`cpi-${point?.id || 'new'}`} rows={2} className="form-input" value={form.instructions} onChange={e => set('instructions', e.target.value)} placeholder="e.g. Bring your order number and ID. Parking available at the main entrance." />
          </FormField>
        </div>
      </WorkspaceCard>

      <ConfirmDelete
        isOpen={confirmOpen}
        title={`Remove "${point?.name}"?`}
        body="This collection point will be disabled and hidden from checkout. Existing orders are not affected."
        confirmLabel="Remove"
        busy={deleting}
        destructive
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleDelete}
      />
    </>
  )
}

// ── General settings tab ─────────────────────────────────────────────────────
function GeneralSettingsTab() {
  const { showMessage } = useMessaging()
  const [settings, setSettings] = useState({})
  const [saved, setSaved] = useState({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    settingsApi.list().then(grouped => {
      const map = {}
      Object.values(grouped || {}).flat().forEach(s => { if (s?.key) map[s.key] = s.value })
      setSettings(map)
      setSaved(map)
    }).catch(() => showMessage('error', 'Error', 'Failed to load settings'))
      .finally(() => setLoading(false))
  }, [showMessage])

  const val = (k) => settings[k] ?? ''
  const set = (k, v) => setSettings(s => ({ ...s, [k]: v }))
  const dirty = JSON.stringify(settings) !== JSON.stringify(saved)

  async function handleSave(e) {
    e.preventDefault()
    setSaving(true)
    try {
      const keys = ['WAREHOUSE_ADDRESS', 'free_shipping_min']
      await settingsApi.update(keys.map(k => ({ key: k, value: settings[k] || '', group: 'general' })))
      setSaved({ ...settings })
      showMessage('success', 'Saved', 'Shipping settings updated')
    } catch {
      showMessage('error', 'Error', 'Failed to save settings')
    } finally { setSaving(false) }
  }

  if (loading) return <LoadingState label="Loading settings..." />

  return (
    <div className="ws-stack">
      <WorkspaceCard
        as="form"
        onSubmit={handleSave}
        icon={Settings}
        title="Fulfilment Centre"
        subtitle="Where orders ship from"
        nested
        footerClassName="ws-card-footer"
        footer={
          <button type="submit" className="btn btn--primary ws-save-btn" disabled={saving || !dirty}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        }
      >
        <div className="ws-stack">
          <FormField label="Warehouse / fulfilment address" htmlFor="gen-warehouse" hint="Your physical dispatch location. Used by courier integrations for collection.">
            <textarea
              id="gen-warehouse"
              rows={3}
              className="form-input"
              value={val('WAREHOUSE_ADDRESS')}
              onChange={e => set('WAREHOUSE_ADDRESS', e.target.value)}
              placeholder="e.g. 123 Main Street, Sandton, Gauteng, 2196"
            />
          </FormField>
        </div>
      </WorkspaceCard>

      <WorkspaceCard
        as="form"
        onSubmit={handleSave}
        icon={Truck}
        title="Free Shipping"
        subtitle="Global free-shipping threshold for the storefront"
        nested
        footerClassName="ws-card-footer"
        footer={
          <button type="submit" className="btn btn--primary ws-save-btn" disabled={saving || !dirty}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        }
      >
        <div className="ws-stack">
          <FormField label="Free shipping minimum (R)" htmlFor="gen-free-ship" hint="Orders above this amount qualify for free delivery. Shown as a progress nudge in the cart.">
            <input
              id="gen-free-ship"
              type="number"
              min="0"
              step="0.01"
              className="form-input"
              value={val('free_shipping_min')}
              onChange={e => set('free_shipping_min', e.target.value)}
              placeholder="e.g. 1500"
            />
          </FormField>
          <div className="ws-info-box">
            <AlertCircle size={14} />
            <span>This threshold is displayed to customers in the cart and checkout. Individual delivery zones can also set their own free-shipping limits.</span>
          </div>
        </div>
      </WorkspaceCard>
    </div>
  )
}

// ── Integrations tab ─────────────────────────────────────────────────────────
function IntegrationsTab() {
  const { showMessage } = useMessaging()
  const [settings, setSettings] = useState({})
  const [saved, setSaved] = useState({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState(null)
  const [bobgoSaving, setBobgoSaving] = useState(false)
  const [bobgoTesting, setBobgoTesting] = useState(false)
  const [bobgoResult, setBobgoResult] = useState(null)
  const [aramexSaving, setAramexSaving] = useState(false)
  const [aramexTesting, setAramexTesting] = useState(false)
  const [aramexResult, setAramexResult] = useState(null)

  useEffect(() => {
    settingsApi.list().then(grouped => {
      const map = {}
      Object.values(grouped || {}).flat().forEach(s => { if (s?.key) map[s.key] = s.value })
      setSettings(map)
      setSaved(map)
    }).catch(() => showMessage('error', 'Error', 'Failed to load settings'))
      .finally(() => setLoading(false))
  }, [showMessage])

  const val = (k) => settings[k] ?? ''
  const set = (k, v) => { setSettings(s => ({ ...s, [k]: v })); setTestResult(null) }
  const setBobgo = (k, v) => { setSettings(s => ({ ...s, [k]: v })); setBobgoResult(null) }
  const setAramex = (k, v) => { setSettings(s => ({ ...s, [k]: v })); setAramexResult(null) }
  // Per-card dirty tracking so each courier card saves independently.
  const tcgDirty = ['tcg_api_key', 'tcg_account_number'].some(k => (settings[k] ?? '') !== (saved[k] ?? ''))
  const bobgoDirty = ['bobgo_api_key', 'bobgo_environment', 'bobgo_webhook_secret'].some(k => (settings[k] ?? '') !== (saved[k] ?? ''))
  const aramexDirty = ['aramex_email', 'aramex_password', 'aramex_account_number'].some(k => (settings[k] ?? '') !== (saved[k] ?? ''))

  async function handleSave(e) {
    e.preventDefault()
    setSaving(true)
    try {
      await settingsApi.update([
        { key: 'tcg_api_key', value: settings.tcg_api_key || '', group: 'integrations' },
        { key: 'tcg_account_number', value: settings.tcg_account_number || '', group: 'integrations' },
      ])
      setSaved({ ...settings })
      showMessage('success', 'Saved', 'TCG integration settings saved')
    } catch {
      showMessage('error', 'Error', 'Failed to save integration settings')
    } finally { setSaving(false) }
  }

  async function handleTestConnection() {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await adminOpsApi.tcg.getRates({
        deliveryAddress: {
          streetAddress: '1 Jan Smuts Avenue',
          suburb: 'Braamfontein',
          city: 'Johannesburg',
          province: 'Gauteng',
          postalCode: '2001',
          country: 'South Africa',
        },
        parcels: [{ length: 20, width: 15, height: 10, weight: 0.5 }],
      })
      const rates = res?.rates || (Array.isArray(res) ? res : [])
      if (Array.isArray(rates) && rates.length > 0) {
        setTestResult({ ok: true, msg: `Connected — ${rates.length} service(s) available` })
      } else {
        setTestResult({ ok: true, msg: 'Connected — no rates returned for test address' })
      }
    } catch (err) {
      const msg = err?.response?.data?.error || err.message || 'Connection failed'
      setTestResult({ ok: false, msg })
    } finally { setTesting(false) }
  }

  async function handleSaveBobgo(e) {
    e.preventDefault()
    setBobgoSaving(true)
    try {
      await settingsApi.update([
        { key: 'bobgo_api_key', value: settings.bobgo_api_key || '', group: 'integrations' },
        { key: 'bobgo_environment', value: settings.bobgo_environment || 'sandbox', group: 'integrations' },
        { key: 'bobgo_webhook_secret', value: settings.bobgo_webhook_secret || '', group: 'integrations' },
      ])
      setSaved(s => ({ ...s, bobgo_api_key: settings.bobgo_api_key || '', bobgo_environment: settings.bobgo_environment || 'sandbox', bobgo_webhook_secret: settings.bobgo_webhook_secret || '' }))
      showMessage('success', 'Saved', 'Bob Go integration settings saved')
    } catch {
      showMessage('error', 'Error', 'Failed to save integration settings')
    } finally { setBobgoSaving(false) }
  }

  async function handleTestBobgo() {
    setBobgoTesting(true)
    setBobgoResult(null)
    try {
      const res = await adminOpsApi.bobgo.test()
      if (res?.ok) {
        let msg = res.cheapest
          ? `Connected (${res.environment}) — ${res.rateCount} rate(s); cheapest ${res.cheapest.providerName} R${res.cheapest.price}`
          : `Connected (${res.environment})${res.rateNote ? ` — ${res.rateNote}` : ''}`
        setBobgoResult({ ok: true, msg })
      } else {
        setBobgoResult({ ok: false, msg: res?.message || 'Connection failed' })
      }
    } catch (err) {
      const msg = err?.response?.data?.error || err.message || 'Connection failed'
      setBobgoResult({ ok: false, msg })
    } finally { setBobgoTesting(false) }
  }

  async function handleSaveAramex(e) {
    e.preventDefault()
    setAramexSaving(true)
    try {
      await settingsApi.update([
        { key: 'aramex_email', value: settings.aramex_email || '', group: 'integrations' },
        { key: 'aramex_password', value: settings.aramex_password || '', group: 'integrations' },
        { key: 'aramex_account_number', value: settings.aramex_account_number || '', group: 'integrations' },
      ])
      setSaved(s => ({ ...s, aramex_email: settings.aramex_email || '', aramex_password: settings.aramex_password || '', aramex_account_number: settings.aramex_account_number || '' }))
      showMessage('success', 'Saved', 'Aramex integration settings saved')
    } catch {
      showMessage('error', 'Error', 'Failed to save integration settings')
    } finally { setAramexSaving(false) }
  }

  async function handleTestAramex() {
    setAramexTesting(true)
    setAramexResult(null)
    try {
      const res = await adminOpsApi.aramex.test()
      setAramexResult({ ok: !!res?.ok, msg: res?.message || (res?.ok ? 'Connected' : 'Connection failed') })
    } catch (err) {
      const msg = err?.response?.data?.error || err.message || 'Connection failed'
      setAramexResult({ ok: false, msg })
    } finally { setAramexTesting(false) }
  }

  function copyToClipboard(text) {
    navigator.clipboard.writeText(text).then(
      () => showMessage('success', 'Copied', 'Copied to clipboard'),
      () => showMessage('error', 'Error', 'Failed to copy')
    )
  }

  if (loading) return <LoadingState label="Loading integration settings..." />

  const webhookUrl = `${window.location.origin.replace(/:\d+$/, ':3000')}/api/webhooks/tcg/tracking-event`

  return (
    <div className="ws-stack">
      <WorkspaceCard
        as="form"
        onSubmit={handleSave}
        icon={Plug}
        title="The Courier Guy (TCG)"
        subtitle="Live rates, shipment creation, tracking and waybill downloads"
        nested
        footerClassName="ws-card-footer"
        footer={
          <>
            <button
              type="button"
              className="btn btn--outline"
              onClick={handleTestConnection}
              disabled={testing || !val('tcg_api_key')}
            >
              {testing ? <><Loader2 size={14} className="spin" /> Testing…</> : 'Test connection'}
            </button>
            <button type="submit" className="btn btn--primary ws-save-btn" disabled={saving || !tcgDirty}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      >
        <div className="ws-stack">
          <FormField label="API Key" htmlFor="tcg-api-key" hint="Your TCG Portal API key. Found in your TCG account under API Settings.">
            <input
              id="tcg-api-key"
              type="password"
              className="form-input"
              value={val('tcg_api_key')}
              onChange={e => set('tcg_api_key', e.target.value)}
              placeholder="Enter your TCG API key"
              autoComplete="new-password"
            />
          </FormField>

          <FormField label="Account number (optional)" htmlFor="tcg-account" hint="Your TCG account number. Required for some rate agreements.">
            <input
              id="tcg-account"
              className="form-input"
              value={val('tcg_account_number')}
              onChange={e => set('tcg_account_number', e.target.value)}
              placeholder="e.g. TCG-12345"
            />
          </FormField>

          {testResult && (
            <div className={`ws-info-box ${testResult.ok ? 'ws-info-box--success' : 'ws-info-box--error'}`}>
              {testResult.ok ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
              <span>{testResult.msg}</span>
            </div>
          )}

          <div style={{ borderTop: '1px dashed var(--color-border)', paddingTop: '16px', marginTop: '4px' }}>
            <p style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '12px' }}>Webhook configuration</p>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
              Configure this URL in your TCG Portal to receive live tracking updates automatically.
            </p>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'var(--color-surface-2, rgba(255,255,255,0.03))', borderRadius: '6px', padding: '10px 12px', border: '1px solid var(--color-border)' }}>
              <code style={{ fontSize: '0.82rem', flex: 1, wordBreak: 'break-all', color: 'var(--text-primary)' }}>{webhookUrl}</code>
              <button type="button" className="btn btn--outline btn--sm" onClick={() => copyToClipboard(webhookUrl)} title="Copy webhook URL">
                <Copy size={14} />
              </button>
            </div>
          </div>

          <div style={{ borderTop: '1px dashed var(--color-border)', paddingTop: '16px', marginTop: '4px' }}>
            <p style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '8px' }}>How it works</p>
            <ul style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0, paddingLeft: '20px', lineHeight: 1.7 }}>
              <li><strong>Live rates</strong> — quoted at dispatch time from the order's shipping address</li>
              <li><strong>Shipment creation</strong> — one-click from the order detail drawer</li>
              <li><strong>Tracking</strong> — synced automatically via webhooks, or manually from the order</li>
              <li><strong>Waybill</strong> — PDF download available once a shipment is created</li>
            </ul>
          </div>
        </div>
      </WorkspaceCard>

      <WorkspaceCard
        as="form"
        onSubmit={handleSaveBobgo}
        icon={Truck}
        title="Bob Go (multi-courier aggregator)"
        subtitle="One integration, live rates across several SA courier partners"
        nested
        footerClassName="ws-card-footer"
        footer={
          <>
            <button
              type="button"
              className="btn btn--outline"
              onClick={handleTestBobgo}
              disabled={bobgoTesting || !val('bobgo_api_key')}
            >
              {bobgoTesting ? <><Loader2 size={14} className="spin" /> Testing…</> : 'Test connection'}
            </button>
            <button type="submit" className="btn btn--primary ws-save-btn" disabled={bobgoSaving || !bobgoDirty}>
              {bobgoSaving ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      >
        <div className="ws-stack">
          <FormField label="Environment" htmlFor="bobgo-env" hint="Use Sandbox for testing (no billing, fake shipments). Switch to Production only with a live Bob Go account.">
            <select
              id="bobgo-env"
              className="form-input"
              value={val('bobgo_environment') || 'sandbox'}
              onChange={e => setBobgo('bobgo_environment', e.target.value)}
            >
              <option value="sandbox">Sandbox (testing)</option>
              <option value="production">Production (live)</option>
            </select>
          </FormField>

          <FormField label="API Key" htmlFor="bobgo-api-key" hint="Your Bob Go access key. Found in Bob Go under Settings → API keys.">
            <input
              id="bobgo-api-key"
              type="password"
              className="form-input"
              value={val('bobgo_api_key')}
              onChange={e => setBobgo('bobgo_api_key', e.target.value)}
              placeholder="Enter your Bob Go API key"
              autoComplete="new-password"
            />
          </FormField>

          {bobgoResult && (
            <div className={`ws-info-box ${bobgoResult.ok ? 'ws-info-box--success' : 'ws-info-box--error'}`}>
              {bobgoResult.ok ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
              <span>{bobgoResult.msg}</span>
            </div>
          )}

          <FormField label="Webhook signing secret" htmlFor="bobgo-webhook-secret" hint="Optional but recommended. Set the same secret here and in the Bob Go portal so tracking webhooks can be verified. Leave blank to disable signature checks (events are still re-fetched from Bob Go).">
            <input
              id="bobgo-webhook-secret"
              type="password"
              className="form-input"
              value={val('bobgo_webhook_secret')}
              onChange={e => setBobgo('bobgo_webhook_secret', e.target.value)}
              placeholder="Enter a signing secret"
              autoComplete="new-password"
            />
          </FormField>

          <FormField label="Webhook URL" hint="Add this URL in the Bob Go portal under webhooks to receive live tracking updates.">
            <input
              className="form-input"
              type="text"
              readOnly
              value={`${window.location.origin.replace(/\/admin.*$/, '')}/api/webhooks/bobgo`}
              onFocus={e => e.target.select()}
            />
          </FormField>

          <div style={{ borderTop: '1px dashed var(--color-border)', paddingTop: '16px', marginTop: '4px' }}>
            <p style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '8px' }}>How it works</p>
            <ul style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0, paddingLeft: '20px', lineHeight: 1.7 }}>
              <li><strong>Aggregated rates</strong> — one call returns live rates across every courier partner enabled on your Bob Go plan</li>
              <li><strong>Origin</strong> — quotes collect from your active collection point (Shipping → Collection Points)</li>
              <li><strong>Asynchronous booking</strong> — a shipment is only confirmed once Bob Go’s submission status reports success</li>
              <li><strong>Tracking</strong> — the signed webhook above triggers a re-fetch of Bob Go’s authoritative timeline; a forged event changes nothing</li>
            </ul>
          </div>
        </div>
      </WorkspaceCard>

      <WorkspaceCard
        as="form"
        onSubmit={handleSaveAramex}
        icon={Truck}
        title="Aramex"
        subtitle="Aramex South Africa (nService) — overnight, economy & road express"
        nested
        footerClassName="ws-card-footer"
        footer={
          <>
            <button
              type="button"
              className="btn btn--outline"
              onClick={handleTestAramex}
              disabled={aramexTesting || !val('aramex_email') || !val('aramex_account_number')}
            >
              {aramexTesting ? <><Loader2 size={14} className="spin" /> Testing…</> : 'Test connection'}
            </button>
            <button type="submit" className="btn btn--primary ws-save-btn" disabled={aramexSaving || !aramexDirty}>
              {aramexSaving ? 'Saving…' : 'Save changes'}
            </button>
          </>
        }
      >
        <div className="ws-stack">
          <FormField label="Account email" htmlFor="aramex-email" hint="Your aramex.com login email, used to authenticate API calls.">
            <input
              id="aramex-email"
              type="email"
              className="form-input"
              value={val('aramex_email')}
              onChange={e => setAramex('aramex_email', e.target.value)}
              placeholder="you@company.co.za"
              autoComplete="off"
            />
          </FormField>

          <FormField label="Password" htmlFor="aramex-password" hint="Your aramex.com API password. Stored server-side, never shown back in full.">
            <input
              id="aramex-password"
              type="password"
              className="form-input"
              value={val('aramex_password')}
              onChange={e => setAramex('aramex_password', e.target.value)}
              placeholder="Enter your Aramex password"
              autoComplete="new-password"
            />
          </FormField>

          <FormField label="Account number" htmlFor="aramex-account" hint="Your Aramex account number.">
            <input
              id="aramex-account"
              type="text"
              className="form-input"
              value={val('aramex_account_number')}
              onChange={e => setAramex('aramex_account_number', e.target.value)}
              placeholder="e.g. 1234567"
              autoComplete="off"
            />
          </FormField>

          {aramexResult && (
            <div className={`ws-info-box ${aramexResult.ok ? 'ws-info-box--success' : 'ws-info-box--error'}`}>
              {aramexResult.ok ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
              <span>{aramexResult.msg}</span>
            </div>
          )}

          <div style={{ borderTop: '1px dashed var(--color-border)', paddingTop: '16px', marginTop: '4px' }}>
            <p style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '8px' }}>How it works</p>
            <ul style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0, paddingLeft: '20px', lineHeight: 1.7 }}>
              <li><strong>Rates</strong> — Overnight, Economy and Road Express are quoted alongside TCG and Bob Go in the dispatch drawer</li>
              <li><strong>Origin</strong> — quotes collect from your active collection point (Shipping → Collection Points)</li>
              <li><strong>Booking</strong> — a waybill is created synchronously; the label URL is stored on the order</li>
              <li><strong>Tracking</strong> — pulled from Aramex on demand (Aramex has no push webhook, so there is no signing secret)</li>
            </ul>
          </div>
        </div>
      </WorkspaceCard>

      <WorkspaceCard
        icon={Truck}
        title="Other Couriers"
        subtitle="Paxi, Pargo and more"
        nested
      >
        <EmptyState
          icon={<Plug size={36} />}
          title="More integrations coming soon"
          description="Additional direct courier API integrations will appear here. Manual shipping methods can be configured in the Service Levels tab."
        />
      </WorkspaceCard>
    </div>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────
export function ShippingMethods() {
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, 'methods')
  const [methods, setMethods] = useState([])
  const [zones, setZones] = useState([])
  const [points, setPoints] = useState([])
  const [loading, setLoading] = useState(true)
  const [showNewMethod, setShowNewMethod] = useState(false)
  const [showNewZone, setShowNewZone] = useState(false)
  const [showNewPoint, setShowNewPoint] = useState(false)

  const { showMessage } = useMessaging()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      // The api instance's response interceptor already unwraps to response.data,
      // so each list() resolves to the array itself — not an axios response.
      const [methodsRes, zonesRes, pointsRes] = await Promise.all([
        adminOpsApi.shipping.methods.list(),
        adminOpsApi.shipping.zones.list(),
        adminOpsApi.shipping.collectionPoints.list(),
      ])
      setMethods(Array.isArray(methodsRes) ? methodsRes : [])
      setZones(Array.isArray(zonesRes) ? zonesRes : [])
      setPoints(Array.isArray(pointsRes) ? pointsRes : [])
    } catch {
      showMessage('error', 'Error', 'Failed to load shipping data')
    } finally { setLoading(false) }
  }, [showMessage])

  useEffect(() => { load() }, [load])

  const activeMethods = methods.filter(m => m.active)
  const inactiveMethods = methods.filter(m => !m.active)
  const activePoints = points.filter(p => p.active)
  const inactivePoints = points.filter(p => !p.active)

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={Truck}
        eyebrow="Fulfilment"
        title="Shipping & Delivery"
        sub={`${activeMethods.length} active method${activeMethods.length !== 1 ? 's' : ''} · ${zones.length} delivery zone${zones.length !== 1 ? 's' : ''} · ${activePoints.length} collection point${activePoints.length !== 1 ? 's' : ''}`}
        note="Configure service levels, pricing and coverage rules"
      />

      <div className="ws-page-actions" style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 0 var(--sp-3)' }}>
        {activeTab === 'methods' && (
          <button className="btn btn--primary btn--sm" onClick={() => setShowNewMethod(s => !s)}>
            <Plus size={15} /> New shipping method
          </button>
        )}
        {activeTab === 'zones' && (
          <button className="btn btn--primary btn--sm" onClick={() => setShowNewZone(s => !s)}>
            <Plus size={15} /> New delivery zone
          </button>
        )}
        {activeTab === 'collect' && (
          <button className="btn btn--primary btn--sm" onClick={() => setShowNewPoint(s => !s)}>
            <Plus size={15} /> New collection point
          </button>
        )}
      </div>

      <WorkspaceTabs
        tabs={TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={scrollRef}
        ariaLabel="Shipping configuration"
      />

      {activeTab === 'methods' && (
        <div className="ws-stack">

          {showNewMethod && (
            <MethodCard
              method={null}
              onSaved={() => { setShowNewMethod(false); load() }}
              onDeleted={() => {}}
            />
          )}

          {loading
            ? <LoadingState label="Loading shipping methods..." />
            : methods.length === 0 && !showNewMethod
              ? (
                <EmptyState
                  icon={<Truck size={40} />}
                  title="No shipping methods yet"
                  description="Add the couriers TOCA uses. Each order is assigned the cheapest one that serves the address."
                />
              )
              : (
                <>
                  {activeMethods.map(m => (
                    <MethodCard key={m.id} method={m} onSaved={load} onDeleted={load} />
                  ))}
                  {inactiveMethods.length > 0 && (
                    <>
                      <p className="ws-section-label" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '16px 0 8px' }}>Inactive methods</p>
                      {inactiveMethods.map(m => (
                        <MethodCard key={m.id} method={m} onSaved={load} onDeleted={load} />
                      ))}
                    </>
                  )}
                </>
              )
          }
        </div>
      )}

      {activeTab === 'zones' && (
        <div className="ws-stack">
          {showNewZone && (
            <ZoneCard
              zone={null}
              onSaved={() => { setShowNewZone(false); load() }}
              onDeleted={() => {}}
            />
          )}

          {loading
            ? <LoadingState label="Loading delivery zones..." />
            : zones.length === 0 && !showNewZone
              ? (
                <EmptyState
                  icon={<Globe size={40} />}
                  title="No delivery zones configured"
                  description="Zones set what customers pay for shipping: a base rate, a free-shipping threshold and an optional remote surcharge."
                  action={<button className="btn btn--primary" onClick={() => setShowNewZone(true)}><Plus size={14} /> Add zone</button>}
                />
              )
              : zones.map(z => (
                <ZoneCard key={z.id} zone={z} onSaved={load} onDeleted={load} />
              ))
          }
        </div>
      )}

      {activeTab === 'collect' && (
        <div className="ws-stack">
          {showNewPoint && (
            <CollectionPointCard
              point={null}
              onSaved={() => { setShowNewPoint(false); load() }}
              onDeleted={() => {}}
            />
          )}

          {loading
            ? <LoadingState label="Loading collection points..." />
            : points.length === 0 && !showNewPoint
              ? (
                <EmptyState
                  icon={<MapPin size={40} />}
                  title="No collection points yet"
                  description="Add a physical location where customers can collect their orders. Each point can be switched on or off without deleting it."
                  action={<button className="btn btn--primary" onClick={() => setShowNewPoint(true)}><Plus size={14} /> Add collection point</button>}
                />
              )
              : (
                <>
                  {activePoints.map(p => (
                    <CollectionPointCard key={p.id} point={p} onSaved={load} onDeleted={load} />
                  ))}
                  {inactivePoints.length > 0 && (
                    <>
                      <p className="ws-section-label" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.08em', margin: '16px 0 8px' }}>Inactive points</p>
                      {inactivePoints.map(p => (
                        <CollectionPointCard key={p.id} point={p} onSaved={load} onDeleted={load} />
                      ))}
                    </>
                  )}
                </>
              )
          }
        </div>
      )}

      {activeTab === 'general' && <GeneralSettingsTab />}

      {activeTab === 'integrations' && <IntegrationsTab />}
    </div>
  )
}
