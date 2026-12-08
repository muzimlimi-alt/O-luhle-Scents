import { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { settingsApi } from '../services/api';
import {
  Settings as SettingsIcon,
  Save,
  Phone,
  Server,
  CreditCard,
  AlertCircle,
  Truck,
  RefreshCw,
  Bell,
  Percent,
  Store,
  Loader2,
  Mail,
  Package,
  Briefcase,
  Sliders,
  Palette,
  Monitor,
  Layout,
  Table,
  RotateCcw,
  ChevronDown,
} from 'lucide-react';
import { FormField } from '../components/FormField';
import { LoadingState } from '../components/LoadingState';
import { useMessaging } from '../context/MessagingContext';
import { usePreferences } from '../context/PreferencesContext';
import { AppearancePanel } from '../components/AppearancePanel';

// Each card declares the keys that belong to it, and the default `group` a
// brand-new key should be stored under the first time it's saved. The save
// handler filters the flat `settings` state by these keys, so submitting
// one card doesn't touch unsaved edits anywhere else.
//
// Keep this list in sync with the JSX below — adding a field to a card
// without listing its key here means the field edits never persist.
const SECTIONS = [
  {
    id: 'business',
    title: 'Business Identity',
    icon: Store,
    group: 'tax',
    keys: [
      'company_trading_name',
      'vat_registration_number',
      'business_address',
      'business_whatsapp',
      'business_email',
    ],
  },
  {
    id: 'tax',
    title: 'Tax & SARS Compliance',
    icon: Percent,
    group: 'tax',
    keys: [
      'vat_registered',
      'company_legal_name',
      'company_registration_number',
      'income_tax_reference_number',
      'paye_number',
      'sdl_number',
      'uif_number',
      'financial_year_start_month',
      'financial_year_end_month',
    ],
  },
  {
    id: 'smtp',
    title: 'Email Fulfillment (SMTP)',
    icon: Server,
    group: 'general',
    keys: ['EMAIL_HOST', 'EMAIL_PORT', 'EMAIL_USER', 'EMAIL_PASS'],
  },
  {
    id: 'whatsapp',
    title: 'WhatsApp Fulfillment (Twilio)',
    icon: Phone,
    group: 'general',
    keys: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_WHATSAPP_FROM'],
  },
  {
    id: 'eft',
    title: 'Manual EFT',
    icon: CreditCard,
    group: 'general',
    keys: [
      'order_number_prefix',
      'eft_reservation_hours',
      'eft_proof_max_size_mb',
      'eft_verification_notify_emails',
      'eft_deposit_enabled',
      'eft_deposit_percentage',
      'eft_balance_payment_hours',
    ],
  },
  {
    id: 'reminders',
    title: 'Payment Reminders',
    icon: Bell,
    group: 'general',
    keys: [
      'payment_reminder_enabled',
      'payment_reminder_threshold_hours',
      'payment_reminder_interval_hours',
      'payment_reminder_max_count',
      'payment_reminder_channel',
    ],
  },
  {
    id: 'logistics',
    title: 'Logistics',
    icon: Truck,
    group: 'general',
    keys: ['WAREHOUSE_ADDRESS', 'COURIER_API_KEY'],
  },
  {
    id: 'thresholds',
    title: 'Thresholds & Limits',
    icon: RefreshCw,
    group: 'general',
    keys: ['low_stock_limit', 'free_shipping_min'],
  },
];

// Top-level workspace tabs — each groups one or more cards from SECTIONS by
// functional theme. Ids are kept short because they're also used as the
// URL hash (e.g. /admin/settings#payments) so an admin can bookmark or
// refresh on a specific tab. The brief's "Documents & Store" category has
// no matching cards yet, so it is deliberately omitted — adding it would
// create an empty tab.
const TABS = [
  { id: 'business', label: 'Business Profile', icon: Briefcase, sectionIds: ['business'] },
  { id: 'tax', label: 'Tax & Compliance', icon: Percent, sectionIds: ['tax'] },
  { id: 'payments', label: 'Payments & Finance', icon: CreditCard, sectionIds: ['eft', 'reminders'] },
  { id: 'communications', label: 'Communications', icon: Mail, sectionIds: ['smtp', 'whatsapp'] },
  { id: 'shipping', label: 'Shipping & Fulfilment', icon: Package, sectionIds: ['logistics', 'thresholds'] },
  // Administrative Preferences — pulled in from the standalone /preferences
  // page so admins can find their personal workspace prefs alongside the
  // global settings. Preferences are per-admin (localStorage-backed via
  // PreferencesContext) with instant on-change save, so sectionIds is left
  // empty here and the tab panel renders its own card block (see
  // renderPreferencesTab). sectionDirty/tabDirty naturally return false
  // for this tab since preferences don't participate in baseline tracking.
  { id: 'preferences', label: 'Preferences', icon: Sliders, sectionIds: [] },
];

export function Settings() {
  const { showMessage } = useMessaging();
  const { prefs, updatePrefs, resetPrefs } = usePreferences();
  const [settings, setSettings] = useState({});
  const [loading, setLoading] = useState(true);
  // Per-section saving flags. Keyed by section id so pressing Save on one
  // card only spins that button, not every button on the page.
  const [sectionSaving, setSectionSaving] = useState({});
  // Baseline snapshot of every key's server value at load (or last save)
  // time. Dirty detection = current value differs from baseline. A key the
  // server has never seen (brand-new) is baseline === undefined, treated
  // the same as ''. Stored in state so React re-renders the dirty dots
  // reactively — a ref would stay stale.
  const [baseline, setBaseline] = useState({});
  // Active workspace tab. Defaults to the first tab, but a URL hash like
  // /admin/settings#payments overrides it on mount so admins can share
  // deep links or refresh into a specific category.
  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window === 'undefined') return TABS[0].id;
    const hash = (window.location.hash || '').replace('#', '');
    return TABS.find((t) => t.id === hash)?.id || TABS[0].id;
  });

  // Collapsed cards (set of card ids). Collapsed cards hide their body and
  // footer but keep the header visible with a rotated chevron and — when
  // applicable — the "UNSAVED" dirty badge, so unfinished work still gets
  // surfaced. Landing on Settings now shows every card collapsed so the
  // page opens as a scannable index rather than a wall of forms — admins
  // choose what they want to configure, then open that card.
  const [collapsedCards, setCollapsedCards] = useState(() => new Set([
    ...SECTIONS.map((s) => s.id),
    'pref-appearance',
    'pref-dashboard',
    'pref-display',
    'pref-inventory',
  ]));
  const isCollapsed = (id) => collapsedCards.has(id);
  const toggleCollapsed = (id) =>
    setCollapsedCards((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const data = await settingsApi.list();
      // Flatten the server's group-keyed response into a flat key -> {value, group} map —
      // the merged page defines its own logical grouping for display, independent of
      // whatever "group" string each key happens to be stored under.
      const flat = {};
      Object.keys(data).forEach((group) => {
        data[group].forEach((s) => {
          flat[s.key] = { value: s.value, group: s.group };
        });
      });
      setSettings(flat);
      // Baseline is the authoritative "last known server value" for every
      // key. Re-fetch would reset it; a successful section save bumps only
      // the saved keys (see handleSectionSave).
      const base = {};
      Object.keys(flat).forEach((k) => { base[k] = flat[k].value; });
      setBaseline(base);
    } catch (err) {
      showMessage('error', 'Load Failed', 'Failed to load system configuration.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  // Keep the URL hash in sync with the active tab so a refresh lands on
  // the same category. replaceState (not pushState) — nobody wants a
  // back-button entry per tab switch.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const desired = `#${activeTab}`;
    if (window.location.hash !== desired) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search + desired);
    }
  }, [activeTab]);

  // Pull the selected tab into view when the scroll strip overflows the
  // viewport. Covers the mobile case where "Shipping & Fulfilment" starts
  // off-screen to the right — tapping it (or deep-linking with #shipping)
  // would otherwise leave the active indicator out of frame.
  const tabsScrollRef = useRef(null);
  useEffect(() => {
    const root = tabsScrollRef.current;
    if (!root) return;
    const active = root.querySelector('.settings-tab--active');
    if (!active) return;
    // Prefer scrollIntoView with inline:nearest — the browser shifts
    // horizontally only as much as needed to make the tab fully visible,
    // leaving a tapped mid-strip tab in place.
    if (typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [activeTab]);

  // `group` is only needed the first time a key is ever set — once it's been
  // saved and re-fetched, prev[key].group is already correct and this param
  // is ignored. Without it, a brand-new key (never saved before) would fall
  // through to the handler's `s.group || 'general'` default regardless of
  // which settings card it's actually shown in.
  const handleChange = (key, value, group) => {
    setSettings((prev) => ({
      ...prev,
      [key]: { group: prev[key]?.group || group, value },
    }));
  };

  // Filters the flat `settings` state down to the keys that belong to one
  // section, and POSTs only those. Other cards' in-progress edits stay in
  // React state untouched because they aren't included in the payload — the
  // backend's /admin/settings handler is a per-key upsert, so omitted keys
  // keep their stored value.
  const handleSectionSave = async (section) => {
    setSectionSaving((prev) => ({ ...prev, [section.id]: true }));
    try {
      const payload = section.keys
        .filter((k) => settings[k] !== undefined)
        .map((k) => ({
          key: k,
          value: settings[k].value,
          group: settings[k].group || section.group,
        }));
      await settingsApi.update(payload);
      // Bump baseline only for the keys that actually got written — leaves
      // other sections' dirty indicators accurate.
      setBaseline((prev) => {
        const next = { ...prev };
        for (const { key, value } of payload) next[key] = value;
        return next;
      });
      showMessage('success', `${section.title} saved`, 'Your changes have been synchronized.');
    } catch (err) {
      showMessage('error', `${section.title} — Save Failed`, err.message || 'Please try again.');
    } finally {
      setSectionSaving((prev) => ({ ...prev, [section.id]: false }));
    }
  };

  const val = (key) => settings[key]?.value || '';

  // Dirty detection — recomputed whenever the underlying state changes.
  // Strings are normalised with String(x ?? '') so an undefined baseline
  // and an empty-string current value compare equal (not-yet-saved key
  // that nobody has touched shouldn't light the dirty dot).
  const dirtyKeys = useMemo(() => {
    const dirty = new Set();
    for (const k of Object.keys(settings)) {
      const current = String(settings[k]?.value ?? '');
      const base = String(baseline[k] ?? '');
      if (current !== base) dirty.add(k);
    }
    return dirty;
  }, [settings, baseline]);

  const sectionDirty = (sectionId) =>
    SECTIONS.find((s) => s.id === sectionId)?.keys.some((k) => dirtyKeys.has(k));

  const tabDirty = (tabId) =>
    TABS.find((t) => t.id === tabId)?.sectionIds.some((sid) => sectionDirty(sid));

  const anyDirty = dirtyKeys.size > 0;

  // Prompt before leaving if something is unsaved. Covers close/reload/
  // address-bar nav — SPA navigation within the dashboard is governed by
  // React Router and left as-is for this pass (hash swaps don't trigger
  // beforeunload anyway, which keeps tab switching smooth).
  useEffect(() => {
    if (!anyDirty) return undefined;
    const handler = (e) => {
      e.preventDefault();
      // Chrome requires both of these to show the native dialog.
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [anyDirty]);

  if (loading) return <LoadingState label="Loading settings..." />;

  // Shared footer renderer so every card gets the same Save Changes button
  // treatment (bottom-right alignment, gold styling, loading state, save icon).
  const SectionFooter = ({ section }) => {
    const busy = !!sectionSaving[section.id];
    return (
      <div className="settings-card-footer">
        <button
          type="submit"
          className="btn btn--primary settings-save-btn"
          disabled={busy}
          aria-label={`Save ${section.title}`}
        >
          {busy ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
          <span>{busy ? 'Saving…' : 'Save Changes'}</span>
        </button>
      </div>
    );
  };

  // Section wrapper — each card is its own <form> so the Save button's
  // `type="submit"` only submits that section. Prevents cross-card submission
  // and lets browsers surface per-section validation naturally. The header
  // is a <button> that collapses/expands the card body and footer; a
  // ChevronDown on the right rotates to indicate state. The "UNSAVED" dot
  // stays visible even in the collapsed state so pending work isn't lost.
  const SectionCard = ({ section, children }) => {
    const Icon = section.icon;
    const isDirty = sectionDirty(section.id);
    const collapsed = isCollapsed(section.id);
    const bodyId = `settings-body-${section.id}`;
    return (
      <form
        className={`card settings-card${collapsed ? ' settings-card--collapsed' : ''}`}
        onSubmit={(e) => {
          e.preventDefault();
          handleSectionSave(section);
        }}
      >
        <button
          type="button"
          className="settings-card-header"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          onClick={() => toggleCollapsed(section.id)}
        >
          <Icon size={20} color="var(--y-base)" aria-hidden="true" />
          <h3>{section.title}</h3>
          <span className="settings-card-header-right">
            {isDirty && (
              <span className="settings-card-dirty" title="Unsaved changes">
                <span className="settings-card-dirty__dot" aria-hidden="true" />
                Unsaved
              </span>
            )}
            <ChevronDown
              size={18}
              className="settings-card-chevron"
              aria-hidden="true"
            />
          </span>
        </button>
        <div className="settings-card-body" id={bodyId}>{children}</div>
        <SectionFooter section={section} />
      </form>
    );
  };

  const section = (id) => SECTIONS.find((s) => s.id === id);
  const activeTabCfg = TABS.find((t) => t.id === activeTab) || TABS[0];

  // Shared header renderer so the preferences cards (which aren't driven
  // by SECTIONS) still get the same clickable header + chevron pattern as
  // every settings-backed card. `id` is used for the collapsed-state key
  // and for aria-controls wiring to the body below.
  const CardHeader = ({ id, Icon, title }) => {
    const collapsed = isCollapsed(id);
    return (
      <button
        type="button"
        className="settings-card-header"
        aria-expanded={!collapsed}
        aria-controls={`settings-body-${id}`}
        onClick={() => toggleCollapsed(id)}
      >
        <Icon size={20} color="var(--y-base)" aria-hidden="true" />
        <h3>{title}</h3>
        <span className="settings-card-header-right">
          <ChevronDown
            size={18}
            className="settings-card-chevron"
            aria-hidden="true"
          />
        </span>
      </button>
    );
  };
  // Returns true when the given section id belongs to the currently
  // selected workspace tab. Used to conditionally render cards — note
  // that cards are *unmounted* rather than hidden with display:none.
  // That's fine because every input is controlled by the page-level
  // `settings` state hook, so remounting re-reads the same values and
  // no form state is lost.
  const inActiveTab = (sectionId) => activeTabCfg.sectionIds.includes(sectionId);

  return (
    <div className="settings-page">
      {/* Settings-specific hero — richer than the shared PageHeader. Matches
          the ornament pattern used on the Admin Portal login card so the
          page announces itself as "part of the atelier" rather than a plain
          admin table. Shared PageHeader is deliberately untouched so every
          other admin page keeps its existing header treatment. */}
      <header className="settings-hero">
        <div className="settings-hero__ornament" aria-hidden="true">
          <span className="settings-hero__line" />
          <span className="settings-hero__icon">
            <SettingsIcon size={18} />
          </span>
          <span className="settings-hero__line" />
        </div>
        <p className="settings-hero__eyebrow">System Configuration</p>
        <h1 className="settings-hero__title">Settings</h1>
        <p className="settings-hero__sub">
          Business identity, integrations and fulfillment parameters.
          <br />
          <span className="settings-hero__sub--muted">
            Each section saves independently — your edits in one card won't affect another.
          </span>
        </p>
        <div className="settings-hero__divider" aria-hidden="true" />
      </header>

      {/* Workspace tabs — grouping cards by functional theme so admins can
          pick what they're configuring before scrolling. A small gold dot
          on a tab's label signals that one of its cards has unsaved edits
          elsewhere, so switching away doesn't hide forgotten work. */}
      <nav className="settings-tabs" role="tablist" aria-label="Settings categories">
        <div className="settings-tabs__scroll" ref={tabsScrollRef}>
          {TABS.map((tab) => {
            const TabIcon = tab.icon;
            const isActive = tab.id === activeTab;
            const hasDirty = tabDirty(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`settings-panel-${tab.id}`}
                id={`settings-tab-${tab.id}`}
                tabIndex={isActive ? 0 : -1}
                className={`settings-tab${isActive ? ' settings-tab--active' : ''}${hasDirty ? ' settings-tab--dirty' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                <TabIcon size={14} aria-hidden="true" />
                <span className="settings-tab__label">{tab.label}</span>
                {hasDirty && <span className="settings-tab__dot" aria-label="Unsaved changes" />}
              </button>
            );
          })}
        </div>
      </nav>

      <div
        className="settings-stack"
        role="tabpanel"
        id={`settings-panel-${activeTab}`}
        aria-labelledby={`settings-tab-${activeTab}`}
      >
        {inActiveTab('business') && <SectionCard section={section('business')}>
          <FormField label="Trading Name">
            <input type="text" value={val('company_trading_name')} onChange={(e) => handleChange('company_trading_name', e.target.value, 'tax')} placeholder="TOCA" />
          </FormField>
          <FormField label="VAT Number" hint="10-digit SARS VAT number — only enter once registration is confirmed.">
            <input type="text" value={val('vat_registration_number')} onChange={(e) => handleChange('vat_registration_number', e.target.value, 'tax')} placeholder="e.g. 4123456789" />
          </FormField>
          <FormField label="Currency" hint="TOCA prices in South African rand only — multi-currency isn't supported yet, so this isn't editable.">
            <select disabled value="ZAR" style={{ opacity: 0.6, cursor: 'not-allowed' }}>
              <option value="ZAR">ZAR — South African rand</option>
            </select>
          </FormField>
          <FormField label="Registered Address" hint="Shown on invoices, packing slips and customs documents.">
            <textarea rows={3} value={val('business_address')} onChange={(e) => handleChange('business_address', e.target.value)} />
          </FormField>
          <div className="settings-row">
            <FormField label="WhatsApp Number">
              <input type="text" value={val('business_whatsapp')} onChange={(e) => handleChange('business_whatsapp', e.target.value)} placeholder="+27..." />
            </FormField>
            <FormField label="Support Email">
              <input type="email" value={val('business_email')} onChange={(e) => handleChange('business_email', e.target.value)} placeholder="info@toca.co.za" />
            </FormField>
          </div>
        </SectionCard>}

        {inActiveTab('tax') && <SectionCard section={section('tax')}>
          <FormField label="VAT Vendor Status" hint="Only a business actually registered with SARS as a VAT vendor may legally charge VAT. Leave off until registration is confirmed — checkout charges zero VAT while off, regardless of what rate is configured on the Tax Rates page.">
            <select value={val('vat_registered') || 'false'} onChange={(e) => handleChange('vat_registered', e.target.value, 'tax')}>
              <option value="false">Not registered — charge no VAT</option>
              <option value="true">Registered — apply configured VAT rate</option>
            </select>
          </FormField>
          <div className={`settings-info-box${val('vat_registered') === 'true' ? ' settings-info-box--warn' : ''}`}>
            <AlertCircle size={14} />
            <span>
              {val('vat_registered') === 'true'
                ? 'VAT is being charged at checkout using the active rate on the Tax Rates page.'
                : 'Checkout is currently charging no VAT, regardless of the Tax Rates page.'}
            </span>
          </div>

          <FormField label="Registered Company Name" hint="Legal entity name as registered with CIPC — used on tax invoices once compliant invoicing is enabled. Trading name and VAT number are set on the Store Details card above.">
            <input type="text" value={val('company_legal_name')} onChange={(e) => handleChange('company_legal_name', e.target.value, 'tax')} placeholder="e.g. TOCA (Pty) Ltd" />
          </FormField>
          <FormField label="Company Registration Number" hint="CIPC registration number.">
            <input type="text" value={val('company_registration_number')} onChange={(e) => handleChange('company_registration_number', e.target.value, 'tax')} placeholder="e.g. 2024/123456/07" />
          </FormField>
          <FormField label="Income Tax Reference Number">
            <input type="text" value={val('income_tax_reference_number')} onChange={(e) => handleChange('income_tax_reference_number', e.target.value, 'tax')} placeholder="SARS income tax reference number" />
          </FormField>
          <div className="settings-row settings-row--3">
            <FormField label="PAYE Number" hint="Only relevant once a payroll module exists — safe to leave blank.">
              <input type="text" value={val('paye_number')} onChange={(e) => handleChange('paye_number', e.target.value, 'tax')} />
            </FormField>
            <FormField label="SDL Number" hint="Skills Development Levy — leave blank if not applicable.">
              <input type="text" value={val('sdl_number')} onChange={(e) => handleChange('sdl_number', e.target.value, 'tax')} />
            </FormField>
            <FormField label="UIF Number">
              <input type="text" value={val('uif_number')} onChange={(e) => handleChange('uif_number', e.target.value, 'tax')} />
            </FormField>
          </div>
          <div className="settings-row">
            <FormField label="Financial Year Start" hint="SARS default for most businesses is March; a registered company may elect a different year-end.">
              <select value={val('financial_year_start_month') || ''} onChange={(e) => handleChange('financial_year_start_month', e.target.value, 'tax')}>
                <option value="">Not set</option>
                {['January','February','March','April','May','June','July','August','September','October','November','December'].map((m, i) => (
                  <option key={m} value={i + 1}>{m}</option>
                ))}
              </select>
            </FormField>
            <FormField label="Financial Year End">
              <select value={val('financial_year_end_month') || ''} onChange={(e) => handleChange('financial_year_end_month', e.target.value, 'tax')}>
                <option value="">Not set</option>
                {['January','February','March','April','May','June','July','August','September','October','November','December'].map((m, i) => (
                  <option key={m} value={i + 1}>{m}</option>
                ))}
              </select>
            </FormField>
          </div>
        </SectionCard>}

        {inActiveTab('smtp') && <SectionCard section={section('smtp')}>
          <div className="settings-row">
            <FormField label="SMTP Host">
              <input type="text" value={val('EMAIL_HOST')} onChange={(e) => handleChange('EMAIL_HOST', e.target.value)} placeholder="smtp.gmail.com (leave blank to use Gmail service)" />
            </FormField>
            <FormField label="Port">
              <input type="text" value={val('EMAIL_PORT') || '587'} onChange={(e) => handleChange('EMAIL_PORT', e.target.value)} />
            </FormField>
          </div>
          <div className="settings-row">
            <FormField label="Username">
              <input type="text" value={val('EMAIL_USER')} onChange={(e) => handleChange('EMAIL_USER', e.target.value)} />
            </FormField>
            <FormField label="Password">
              <input type="password" value={val('EMAIL_PASS')} onChange={(e) => handleChange('EMAIL_PASS', e.target.value)} autoComplete="new-password" />
            </FormField>
          </div>
        </SectionCard>}

        {inActiveTab('whatsapp') && <SectionCard section={section('whatsapp')}>
          <div className="settings-row">
            <FormField label="Account SID">
              <input type="text" value={val('TWILIO_ACCOUNT_SID')} onChange={(e) => handleChange('TWILIO_ACCOUNT_SID', e.target.value)} />
            </FormField>
            <FormField label="Auth Token">
              <input type="password" value={val('TWILIO_AUTH_TOKEN')} onChange={(e) => handleChange('TWILIO_AUTH_TOKEN', e.target.value)} autoComplete="new-password" />
            </FormField>
          </div>
          <FormField label="WhatsApp From" hint="e.g. whatsapp:+14155238886">
            <input type="text" value={val('TWILIO_WHATSAPP_FROM')} onChange={(e) => handleChange('TWILIO_WHATSAPP_FROM', e.target.value)} />
          </FormField>
        </SectionCard>}

        {inActiveTab('eft') && <SectionCard section={section('eft')}>
          <div className="settings-row">
            <FormField label="Order Number Prefix" hint="Used for both order references and EFT payment references, e.g. TCA-100548.">
              <input type="text" value={val('order_number_prefix')} onChange={(e) => handleChange('order_number_prefix', e.target.value)} placeholder="TCA" />
            </FormField>
            <FormField label="Stock Reservation Hold (hours)" hint="How long stock is held for an unpaid EFT order before it's auto-cancelled.">
              <input type="number" min="1" value={val('eft_reservation_hours')} onChange={(e) => handleChange('eft_reservation_hours', e.target.value)} placeholder="72" />
            </FormField>
          </div>
          <FormField label="Max Proof-of-Payment File Size (MB)">
            <input type="number" min="1" value={val('eft_proof_max_size_mb')} onChange={(e) => handleChange('eft_proof_max_size_mb', e.target.value)} placeholder="10" />
          </FormField>
          <FormField label="Verification Notification Emails" hint="Comma-separated — notified whenever a customer uploads proof of payment.">
            <input type="text" value={val('eft_verification_notify_emails')} onChange={(e) => handleChange('eft_verification_notify_emails', e.target.value)} placeholder="orders@toca.co.za, finance@toca.co.za" />
          </FormField>
          <div className="settings-info-box">
            Bank account details shown to EFT customers are managed on the <Link to="/finance/banking">Banking</Link> page — add an account there and mark it default.
          </div>
          <FormField label="Deposit Payments" hint="Let customers pay a deposit now and the balance later via a second proof-of-payment upload.">
            <select value={val('eft_deposit_enabled') || 'false'} onChange={(e) => handleChange('eft_deposit_enabled', e.target.value)}>
              <option value="false">Disabled — full payment only</option>
              <option value="true">Enabled</option>
            </select>
          </FormField>
          <div className="settings-row">
            <FormField label="Deposit Percentage" hint="Portion of the order total due upfront.">
              <input type="number" min="1" max="99" value={val('eft_deposit_percentage')} onChange={(e) => handleChange('eft_deposit_percentage', e.target.value)} placeholder="50" />
            </FormField>
            <FormField label="Balance Payment Window (hours)" hint="How long stock stays held after the deposit is verified, for the balance to be paid.">
              <input type="number" min="1" value={val('eft_balance_payment_hours')} onChange={(e) => handleChange('eft_balance_payment_hours', e.target.value)} placeholder="48" />
            </FormField>
          </div>
        </SectionCard>}

        {inActiveTab('reminders') && <SectionCard section={section('reminders')}>
          <FormField label="Automatic Reminders" hint="Off by default — nudges customers whose orders are still unpaid or awaiting a deposit balance, by email and/or WhatsApp.">
            <select value={val('payment_reminder_enabled') || 'false'} onChange={(e) => handleChange('payment_reminder_enabled', e.target.value)}>
              <option value="false">Disabled</option>
              <option value="true">Enabled</option>
            </select>
          </FormField>
          <div className="settings-row">
            <FormField label="First Reminder After (hours)" hint="How long an order can sit unpaid before the first reminder.">
              <input type="number" min="1" value={val('payment_reminder_threshold_hours')} onChange={(e) => handleChange('payment_reminder_threshold_hours', e.target.value)} placeholder="24" />
            </FormField>
            <FormField label="Repeat Every (hours)" hint="Gap between subsequent reminders.">
              <input type="number" min="1" value={val('payment_reminder_interval_hours')} onChange={(e) => handleChange('payment_reminder_interval_hours', e.target.value)} placeholder="24" />
            </FormField>
          </div>
          <div className="settings-row">
            <FormField label="Maximum Reminders" hint="Stop after this many — the order is auto-cancelled anyway once its stock hold expires.">
              <input type="number" min="1" value={val('payment_reminder_max_count')} onChange={(e) => handleChange('payment_reminder_max_count', e.target.value)} placeholder="3" />
            </FormField>
            <FormField label="Channel">
              <select value={val('payment_reminder_channel') || 'email'} onChange={(e) => handleChange('payment_reminder_channel', e.target.value)}>
                <option value="email">Email only</option>
                <option value="whatsapp">WhatsApp only</option>
                <option value="both">Email + WhatsApp</option>
              </select>
            </FormField>
          </div>
        </SectionCard>}

        {inActiveTab('logistics') && <SectionCard section={section('logistics')}>
          <FormField label="Fulfillment Center Address">
            <textarea rows={2} value={val('WAREHOUSE_ADDRESS')} onChange={(e) => handleChange('WAREHOUSE_ADDRESS', e.target.value)} />
          </FormField>
          <FormField label="Default Courier API Key">
            <input type="password" value={val('COURIER_API_KEY')} onChange={(e) => handleChange('COURIER_API_KEY', e.target.value)} autoComplete="new-password" />
          </FormField>
        </SectionCard>}

        {inActiveTab('thresholds') && <SectionCard section={section('thresholds')}>
          <div className="settings-row">
            <FormField label="Low Stock Threshold">
              <input type="number" value={val('low_stock_limit') || '5'} onChange={(e) => handleChange('low_stock_limit', e.target.value)} />
            </FormField>
            <FormField label="Free Shipping Limit (R)">
              <input type="number" value={val('free_shipping_min') || '1500'} onChange={(e) => handleChange('free_shipping_min', e.target.value)} />
            </FormField>
          </div>
          <div className="settings-info-box">
            <AlertCircle size={14} />
            <span>These parameters affect the storefront globally.</span>
          </div>
        </SectionCard>}

        {/* Preferences tab — administrator workspace prefs ported from the
            standalone /preferences page. Underlying persistence is
            PreferencesContext (localStorage, per-admin) and every control
            commits on change. Visually, these cards use exactly the same
            primitives as every other tab:
              - settings-card header / body / footer shell (SectionCard mirror)
              - FormField for every control (auto-applies .form-input)
              - <select> with Enabled/Disabled options for booleans
                (same pattern the Tax and Payments tabs use for
                vat_registered, eft_deposit_enabled, etc.) — no toggle
                switches, no horizontal pref-row layout.
            The Save Changes button is present on every card for symmetry
            with the other tabs; click just surfaces a confirmation toast
            because the underlying prefs context already wrote on change. */}
        {activeTab === 'preferences' && (
          <>
            {/* Appearance keeps its AppearancePanel component (bespoke
                swatches + sliders designed for instant preview), so its
                footer remains the muted autosave hint rather than a
                Save Changes button that would conflict with the panel's
                own apply-on-click interactions. */}
            <section className={`card settings-card${isCollapsed('pref-appearance') ? ' settings-card--collapsed' : ''}`}>
              <CardHeader id="pref-appearance" Icon={Palette} title="Appearance" />
              <div className="settings-card-body" id="settings-body-pref-appearance">
                <p className="settings-card-lede">
                  Finish, house accent, and layout density — applies instantly and is remembered per administrator.
                </p>
                <AppearancePanel />
              </div>
              <div className="settings-card-footer settings-card-footer--info">
                <span className="settings-autosave-hint">Changes apply automatically.</span>
              </div>
            </section>

            <form
              className={`card settings-card${isCollapsed('pref-dashboard') ? ' settings-card--collapsed' : ''}`}
              onSubmit={(e) => {
                e.preventDefault();
                showMessage('success', 'Dashboard Configuration saved', 'Your preferences have been updated.');
              }}
            >
              <CardHeader id="pref-dashboard" Icon={Layout} title="Dashboard Configuration" />
              <div className="settings-card-body" id="settings-body-pref-dashboard">
                <FormField label="Default Landing Module" hint="Which operational sector opens upon administrative authentication.">
                  <select value={prefs.defaultSection} onChange={(e) => updatePrefs({ defaultSection: e.target.value })}>
                    <option value="overview">Overview</option>
                    <option value="orders">Orders</option>
                    <option value="products">Products</option>
                  </select>
                </FormField>
                <FormField label="Auto-Refresh Interval" hint="Automatically synchronize metrics across the global fulfillment engine.">
                  <select value={prefs.autoRefresh} onChange={(e) => updatePrefs({ autoRefresh: e.target.value })}>
                    <option value="off">Deactivated</option>
                    <option value="30">Every 30 seconds</option>
                    <option value="60">Every 1 minute</option>
                    <option value="300">Every 5 minutes</option>
                  </select>
                </FormField>
              </div>
              <div className="settings-card-footer">
                <button type="submit" className="btn btn--primary settings-save-btn" aria-label="Save Dashboard Configuration">
                  <Save size={16} />
                  <span>Save Changes</span>
                </button>
              </div>
            </form>

            <form
              className={`card settings-card${isCollapsed('pref-display') ? ' settings-card--collapsed' : ''}`}
              onSubmit={(e) => {
                e.preventDefault();
                showMessage('success', 'Display & Precision saved', 'Your preferences have been updated.');
              }}
            >
              <CardHeader id="pref-display" Icon={Table} title="Display & Precision" />
              <div className="settings-card-body" id="settings-body-pref-display">
                <FormField label="Compact Administrative Tables" hint="Minimize padding for high-density operational views.">
                  <select
                    value={prefs.compactMode ? 'true' : 'false'}
                    onChange={(e) => updatePrefs({ compactMode: e.target.value === 'true' })}
                  >
                    <option value="false">Comfortable — default padding</option>
                    <option value="true">Compact — tighter row height</option>
                  </select>
                </FormField>
                <FormField label="In-App Privacy Mode" hint="Mask revenue datasets on the overview — hover to reveal sensitive metadata.">
                  <select
                    value={prefs.privacyMode ? 'true' : 'false'}
                    onChange={(e) => updatePrefs({ privacyMode: e.target.value === 'true' })}
                  >
                    <option value="false">Off — values always visible</option>
                    <option value="true">On — masked until hovered</option>
                  </select>
                </FormField>
                <FormField label="Reduce Motion" hint="Disable chart and panel animations, independent of your OS setting.">
                  <select
                    value={prefs.reduceMotion ? 'true' : 'false'}
                    onChange={(e) => updatePrefs({ reduceMotion: e.target.value === 'true' })}
                  >
                    <option value="false">Off — animations enabled</option>
                    <option value="true">On — animations disabled</option>
                  </select>
                </FormField>
              </div>
              <div className="settings-card-footer">
                <button type="submit" className="btn btn--primary settings-save-btn" aria-label="Save Display & Precision">
                  <Save size={16} />
                  <span>Save Changes</span>
                </button>
              </div>
            </form>

            <form
              className={`card settings-card${isCollapsed('pref-inventory') ? ' settings-card--collapsed' : ''}`}
              onSubmit={(e) => {
                e.preventDefault();
                showMessage('success', 'Inventory Thresholds saved', 'Your preferences have been updated.');
              }}
            >
              <CardHeader id="pref-inventory" Icon={Monitor} title="Inventory Thresholds" />
              <div className="settings-card-body" id="settings-body-pref-inventory">
                <div className="settings-row">
                  <FormField label="Low-Stock Alerts" hint="Show low-stock notifications on the Notifications page.">
                    <select
                      value={prefs.lowStockAlertsEnabled ? 'true' : 'false'}
                      onChange={(e) => updatePrefs({ lowStockAlertsEnabled: e.target.value === 'true' })}
                    >
                      <option value="false">Disabled</option>
                      <option value="true">Enabled</option>
                    </select>
                  </FormField>
                  <FormField label="Low Stock Alert Trigger" hint="Trigger replenishment signals when inventory falls below this quantity.">
                    <input
                      type="number"
                      min="1"
                      value={prefs.lowStockThreshold}
                      onChange={(e) => updatePrefs({ lowStockThreshold: parseInt(e.target.value) || 5 })}
                    />
                  </FormField>
                </div>
              </div>
              <div className="settings-card-footer settings-card-footer--split">
                <button
                  type="button"
                  className="btn btn--outline-dark settings-reset-btn"
                  onClick={() => {
                    if (window.confirm('Reset all administrative preferences to default?')) {
                      resetPrefs();
                      showMessage('success', 'Reset to Defaults', 'All preferences have been restored.');
                    }
                  }}
                >
                  <RotateCcw size={16} />
                  <span>Reset to Defaults</span>
                </button>
                <button type="submit" className="btn btn--primary settings-save-btn" aria-label="Save Inventory Thresholds">
                  <Save size={16} />
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </>
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        /* No max-width and no auto side margins — the admin shell's
           .page-container already provides the correct horizontal inset
           (var(--sp-6) on desktop, var(--sp-4) on mobile) and sets this
           .main grid area to width: 100% beside the sidebar. Capping here
           would just carve usable workspace back out on wide monitors;
           the shell is the single source of truth for side gutters, so
           the Settings page keeps only its vertical rhythm. */
        .settings-page { padding: 16px 0 56px; width: 100%; min-height: 100%; }

        /* ── Settings hero ───────────────────────────────────────────────
           Dedicated header for this page only (shared PageHeader untouched).
           Mirrors the Admin Portal login card's ornament pattern: a gold-
           bordered icon flanked by fading rules, eyebrow, serif display
           title, muted subtitle, closing divider. Centred so the single-
           column body below reads as its subject rather than an aside. */
        .settings-hero {
          text-align: center;
          padding: 0;
          margin-bottom: 20px;
          position: relative;
        }
        .settings-hero__ornament {
          display: inline-flex;
          align-items: center;
          gap: 16px;
          margin-bottom: 10px;
        }
        .settings-hero__line {
          display: block;
          width: 56px;
          height: 1px;
          background: linear-gradient(to right, transparent, var(--y-base));
          opacity: 0.6;
        }
        .settings-hero__ornament .settings-hero__line:last-child {
          background: linear-gradient(to left, transparent, var(--y-base));
        }
        .settings-hero__icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 44px;
          height: 44px;
          border-radius: 50%;
          border: 1px solid rgba(var(--y-rgb), 0.5);
          color: var(--y-base);
          background: rgba(var(--y-rgb), 0.03);
          box-shadow: inset 0 1px 0 rgba(var(--y-rgb), 0.08);
        }
        .settings-hero__eyebrow {
          font-size: 0.66rem;
          letter-spacing: 0.26em;
          text-transform: uppercase;
          color: var(--y-base);
          font-weight: 500;
          margin: 0 0 6px;
        }
        .settings-hero__title {
          font-family: var(--f-display);
          font-weight: 400;
          font-size: clamp(2rem, 4vw, 2.8rem);
          color: var(--text-primary);
          letter-spacing: 0.02em;
          line-height: 1.1;
          margin: 0 0 8px;
        }
        .settings-hero__sub {
          font-size: 0.86rem;
          line-height: 1.55;
          color: var(--text-muted);
          max-width: 56ch;
          margin: 0 auto;
        }
        .settings-hero__sub--muted {
          display: inline-block;
          margin-top: 2px;
          font-size: 0.78rem;
          opacity: 0.75;
        }
        .settings-hero__divider {
          margin: 16px auto 0;
          max-width: 320px;
          height: 1px;
          background: linear-gradient(
            to right,
            transparent,
            rgba(var(--y-rgb), 0.35),
            transparent
          );
        }

        /* ── Workspace tabs ──────────────────────────────────────────────
           Horizontal tab bar grouping settings cards by functional theme.
           Lives between the hero and the card stack. On mobile the row
           scrolls horizontally and the scrollbar is hidden so the UX
           reads as a native tab switcher, not a browser scroller. */
        .settings-tabs {
          margin-bottom: 20px;
          border-bottom: 1px solid var(--border-default);
          /* Faint gold wash so the bar feels tied to the atelier palette
             rather than a bolt-on nav strip. */
          background: linear-gradient(
            180deg,
            rgba(var(--y-rgb), 0.015),
            transparent
          );
        }
        .settings-tabs__scroll {
          display: flex;
          gap: 4px;
          overflow-x: auto;
          overflow-y: hidden;
          scroll-behavior: smooth;
          -webkit-overflow-scrolling: touch;
          scrollbar-width: none;
          /* Scroll-snap so a swipe gesture anchors to a tab instead of
             coasting to a half-visible position. proximity (not mandatory)
             still lets admins land between tabs when they want to. */
          scroll-snap-type: x proximity;
          /* Keeps a snapped tab 12px off the edges rather than crowding
             them. Pairs with scroll-snap-align:start on each tab. */
          scroll-padding-inline: 12px;
          /* Tells the browser this container owns horizontal gestures —
             a vertical swipe inside a tab still scrolls the page. */
          touch-action: pan-x;
          padding: 0 12px;
        }
        .settings-tabs__scroll::-webkit-scrollbar { display: none; }
        .settings-tab { scroll-snap-align: start; }

        .settings-tab {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          flex-shrink: 0;
          background: none;
          border: none;
          padding: 14px 18px;
          color: var(--text-muted);
          font-family: var(--f-body);
          font-size: 0.82rem;
          font-weight: 400;
          letter-spacing: 0.04em;
          cursor: pointer;
          position: relative;
          transition: color 0.18s ease, background 0.18s ease;
          border-radius: var(--r) var(--r) 0 0;
        }
        .settings-tab__label { white-space: nowrap; }
        .settings-tab:hover { color: var(--text-primary); background: rgba(var(--y-rgb), 0.04); }
        .settings-tab:focus-visible {
          outline: 2px solid var(--y-base);
          outline-offset: 2px;
        }

        /* Active tab — gold-anchored underline that sits over the
           container's border so the two read as "this is the chosen
           panel's header rail". */
        .settings-tab--active {
          color: var(--text-primary);
          font-weight: 500;
        }
        .settings-tab--active::after {
          content: '';
          position: absolute;
          left: 10px;
          right: 10px;
          bottom: -1px;
          height: 2px;
          background: var(--y-base);
          box-shadow: 0 0 10px rgba(var(--y-rgb), 0.35);
        }

        /* Small gold dot on the tab's label when one of its cards has
           unsaved edits — visible even when the tab isn't active. */
        .settings-tab__dot {
          display: inline-block;
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--y-base);
          box-shadow: 0 0 6px rgba(var(--y-rgb), 0.6);
          flex-shrink: 0;
        }

        /* Dirty badge inside a card's header — ties the per-section
           indicator back to the Atelier Obsidian palette. Lives inside
           .settings-card-header-right, which already handles the
           right-align push, so no margin-left here. */
        .settings-card-dirty {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 0.68rem;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: var(--y-base);
        }
        .settings-card-dirty__dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--y-base);
          box-shadow: 0 0 6px rgba(var(--y-rgb), 0.6);
        }

        /* Single-column vertical stack. Previously a multi-column auto-fit grid;
           full-width stacking lets each card use the available width for its
           own responsive 2- or 3-column field layout, and gives the Save
           Changes action a consistent bottom-right position every time. */
        .settings-stack {
          display: flex;
          flex-direction: column;
          gap: 24px;
        }
        .settings-card {
          padding: 0;
          overflow: hidden;
          width: 100%;
          display: flex;
          flex-direction: column;
        }
        /* Card header is now a <button> for click-to-collapse. Native
           button styling is stripped so it reads as a card chrome, and
           the whole width is the hit target. The chevron on the right
           rotates when the card collapses; the border-bottom collapses
           with it so a closed card reads as a single slim strip. */
        .settings-card-header {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 18px 24px;
          border: none;
          background: none;
          width: 100%;
          text-align: left;
          font-family: inherit;
          color: inherit;
          cursor: pointer;
          border-bottom: 1px solid var(--border-default);
          transition: background 0.18s ease, border-color 0.18s ease;
        }
        .settings-card-header:hover { background: rgba(var(--y-rgb), 0.025); }
        .settings-card-header:focus-visible {
          outline: 2px solid var(--y-base);
          outline-offset: -2px;
        }
        .settings-card-header h3 {
          font-size: 1rem;
          font-weight: 600;
          color: var(--text-primary);
          margin: 0;
          letter-spacing: 0.01em;
        }
        .settings-card-header-right {
          margin-left: auto;
          display: inline-flex;
          align-items: center;
          gap: 10px;
          flex-shrink: 0;
        }
        .settings-card-chevron {
          color: var(--text-muted);
          transition: transform 0.2s ease, color 0.18s ease;
        }
        .settings-card-header:hover .settings-card-chevron { color: var(--y-base); }

        /* Collapsed state — hide body + footer; rotate the chevron so it
           points right (indicates "expand to open"); drop the header's
           border so it reads as a single strip. */
        .settings-card--collapsed .settings-card-header { border-bottom-color: transparent; }
        .settings-card--collapsed .settings-card-body,
        .settings-card--collapsed .settings-card-footer { display: none; }
        .settings-card--collapsed .settings-card-chevron { transform: rotate(-90deg); }
        .settings-card-body {
          padding: 24px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        /* Footer houses the per-card Save Changes action. Border-top keeps it
           visually separated from the form body; justify-content:flex-end puts
           the button bottom-right per spec. The --info variant (Preferences
           cards) replaces the button with a muted hint since those save on
           every change. */
        .settings-card-footer {
          display: flex;
          justify-content: flex-end;
          align-items: center;
          padding: 16px 24px;
          border-top: 1px solid var(--border-default);
          background: rgba(var(--y-rgb), 0.015);
        }
        /* --info variant (Appearance card) swaps the Save button for a
           muted autosave hint, aligned to the left. */
        .settings-card-footer--info { justify-content: flex-start; }
        .settings-autosave-hint {
          font-size: 0.74rem;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--text-muted);
        }
        /* --split variant lets a card put a secondary action on the left
           and the Save Changes on the right (used by the Inventory
           Thresholds card for its Reset button). */
        .settings-card-footer--split { justify-content: space-between; gap: 12px; }
        .settings-reset-btn {
          display: inline-flex;
          align-items: center;
          gap: 8px;
        }

        /* Lede paragraph at the top of a card body — used by the
           Appearance card to explain what AppearancePanel below does. */
        .settings-card-lede {
          font-size: 0.85rem;
          color: var(--text-muted);
          margin: 0 0 16px;
          line-height: 1.6;
        }
        .settings-save-btn {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          min-width: 160px;
          justify-content: center;
        }
        .settings-save-btn .spin { animation: spin 0.8s linear infinite; }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }

        /* Inside-card field rows. Two-column by default on desktop; a
           --3 variant for rows that genuinely fit three (e.g. PAYE/SDL/UIF). */
        .settings-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 16px;
        }
        .settings-row--3 {
          grid-template-columns: 1fr 1fr 1fr;
        }

        .settings-info-box {
          display: flex;
          align-items: center;
          gap: 8px;
          background: rgba(var(--y-rgb),0.08);
          border: 1px solid rgba(var(--y-rgb),0.2);
          padding: 12px 14px;
          border-radius: var(--r);
          font-size: 0.8rem;
          color: var(--text-muted);
          margin: 8px 0;
        }
        .settings-info-box--warn {
          background: rgba(192,57,43,0.08);
          border-color: rgba(192,57,43,0.25);
          color: var(--error-text, #c0392b);
        }

        /* Tablet — keep single column of cards; fields drop to one column
           earlier so they don't crush. Hero rules shrink to stay in rhythm
           with the smaller headline. */
        @media (max-width: 860px) {
          .settings-row,
          .settings-row--3 { grid-template-columns: 1fr; }
          .settings-hero__line { width: 40px; }
          .settings-hero { margin-bottom: 16px; }
          .settings-tab { padding: 12px 14px; font-size: 0.78rem; }
        }
        @media (max-width: 480px) {
          /* Shell's .page-container drops to var(--sp-4) here — don't double
             pad; just tighten the vertical rhythm on the Settings page. */
          .settings-page { padding: 8px 0 40px; }
          .settings-hero__ornament { gap: 12px; margin-bottom: 8px; }
          .settings-hero__line { width: 28px; }
          .settings-hero__icon { width: 38px; height: 38px; }
          .settings-hero__eyebrow { font-size: 0.6rem; letter-spacing: 0.2em; }
          .settings-hero__sub { font-size: 0.8rem; }
          .settings-hero__divider { max-width: 220px; margin-top: 12px; }
          /* Bleed the tab strip to the viewport edges so the full card
             width is available for the labels. The .scroll child picks
             up its own 16px inset so the first and last tab don't kiss
             the edge when the strip is at rest. */
          .settings-tabs {
            margin-left: -16px;
            margin-right: -16px;
          }
          .settings-tabs__scroll {
            padding: 0 16px;
            scroll-padding-inline: 16px;
          }
          .settings-tab { padding: 12px; font-size: 0.76rem; letter-spacing: 0.02em; }
          .settings-card-header { padding: 16px 18px; }
          .settings-card-body { padding: 18px; }
          .settings-card-footer { padding: 14px 18px; }
          .settings-save-btn { min-width: 0; width: 100%; }
        }
      `}} />
    </div>
  );
}

export default Settings;
