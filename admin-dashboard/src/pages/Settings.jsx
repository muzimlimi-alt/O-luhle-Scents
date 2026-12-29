import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { settingsApi } from '../services/api';
import {
  Settings as SettingsIcon,
  Save,
  Phone,
  Server,
  CreditCard,
  AlertCircle,
  RefreshCw,
  Bell,
  Percent,
  Store,
  Loader2,
  Mail,
  Briefcase,
  Sliders,
  Palette,
  Monitor,
  Layout,
  Table,
  RotateCcw,
  Globe,
  Upload,
  Image,
} from 'lucide-react';
import { FormField } from '../components/FormField';
import { LoadingState } from '../components/LoadingState';
import { WorkspaceCard, WorkspaceDirtyBadge } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useDirtyKeys } from '../hooks/useDirtyKeys';
import { useHashTab } from '../hooks/useHashTab';
import { useBeforeUnloadDirty } from '../hooks/useBeforeUnloadDirty';
import { useMessaging } from '../context/MessagingContext';
import { usePreferences } from '../context/PreferencesContext';
import { AppearancePanel } from '../components/AppearancePanel';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { applySiteIcon } from '../utils/siteIcon';
import { LOGIN_BG_DIM_OPTIONS, LOGIN_BG_DEFAULT_DIM, loginBgOpacity, isVideoLoginBg } from '../utils/loginBackground';

// Each card declares the keys that belong to it, and the default `group` a
// brand-new key should be stored under the first time it's saved. The save
// handler filters the flat `settings` state by these keys, so submitting
// one card doesn't touch unsaved edits anywhere else.
//
// Keep this list in sync with the JSX below — adding a field to a card
// without listing its key here means the field edits never persist.
const SECTIONS = [
  {
    id: 'store_identity',
    title: 'Store Identity',
    icon: Globe,
    group: 'store',
    keys: [
      'site_title',
      'site_tagline',
      'site_meta_description',
      'site_favicon_url',
      'site_og_image_url',
    ],
  },
  {
    // Kept in the public 'store' group on purpose: the sign-in page reads
    // it before anyone is logged in (see utils/loginBackground.js).
    id: 'admin_signin',
    title: 'Admin Sign-in Background',
    icon: Image,
    group: 'store',
    keys: ['admin_login_bg_url', 'admin_login_bg_dim'],
  },
  {
    // Public 'store' group, same as the admin background: the customer auth
    // pages read it before anyone is logged in (see js/auth-background.js).
    id: 'customer_signin',
    title: 'Customer Sign-in Background',
    icon: Image,
    group: 'store',
    keys: ['account_login_bg_url', 'account_login_bg_dim'],
  },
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
    id: 'inventory_thresholds',
    title: 'Inventory Thresholds',
    icon: RefreshCw,
    group: 'general',
    keys: ['low_stock_limit'],
  },
];

// Top-level workspace tabs — each groups one or more cards from SECTIONS by
// functional theme. Ids are kept short because they're also used as the
// URL hash (e.g. /admin/settings#payments) so an admin can bookmark or
// refresh on a specific tab. The brief's "Documents & Store" category has
// no matching cards yet, so it is deliberately omitted — adding it would
// create an empty tab.
const TABS = [
  { id: 'store', label: 'Store Identity', icon: Globe, sectionIds: ['store_identity', 'admin_signin', 'customer_signin', 'inventory_thresholds'] },
  { id: 'business', label: 'Business Profile', icon: Briefcase, sectionIds: ['business'] },
  { id: 'tax', label: 'Tax & Compliance', icon: Percent, sectionIds: ['tax'] },
  { id: 'payments', label: 'Payments & Finance', icon: CreditCard, sectionIds: ['eft', 'reminders'] },
  { id: 'communications', label: 'Communications', icon: Mail, sectionIds: ['smtp', 'whatsapp'] },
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
  // Active workspace tab, URL-hash-synced via the shared useHashTab hook
  // (/admin/settings#payments). The hook returns a scrollRef we hand to
  // WorkspaceTabs so the active tab auto-scrolls into view on narrow
  // viewports, and handles browser back/forward via hashchange.
  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS);

  // Collapsed cards (set of card ids). Collapsed cards hide their body and
  // footer but keep the header visible with a rotated chevron and — when
  // applicable — the "UNSAVED" dirty badge, so unfinished work still gets
  // surfaced. Landing on Settings now shows every card collapsed so the
  // page opens as a scannable index rather than a wall of forms — admins
  // choose what they want to configure, then open that card.
  const [faviconUploading, setFaviconUploading] = useState(false);
  const [ogImageUploading, setOgImageUploading] = useState(false);
  const [loginBgUploading, setLoginBgUploading] = useState(false);
  const [customerBgUploading, setCustomerBgUploading] = useState(false);

  const handleImageUpload = async (file, settingKey, setUploading) => {
    setUploading(true);
    try {
      const { url } = await settingsApi.uploadImage(file);
      handleChange(settingKey, url, 'store');
    } catch (err) {
      showMessage('error', 'Upload Failed', err.message || 'Could not upload the image.');
    } finally {
      setUploading(false);
    }
  };

  const [showResetConfirm, setShowResetConfirm] = useState(false);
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
      // A new favicon shows in this tab straight away; the server writes it
      // into every storefront and admin page from the next load on.
      const favicon = payload.find((p) => p.key === 'site_favicon_url');
      if (favicon) applySiteIcon(favicon.value);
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

  // Flatten the wrapper-shaped `settings` state into a plain {key: value}
  // map so useDirtyKeys sees the same shape as baseline. useMemo keeps
  // reference stability across renders that didn't actually change values.
  const currentFlat = useMemo(() => {
    const flat = {};
    for (const k of Object.keys(settings)) flat[k] = settings[k]?.value;
    return flat;
  }, [settings]);

  const { sectionDirty: sectionDirtyKeys, anyDirty } =
    useDirtyKeys(currentFlat, baseline);

  // Settings' section/tab notion is slightly different from the generic
  // dirtyKeys API — `sectionDirty(sectionId)` resolves the id to that
  // section's key list, and `tabDirty(tabId)` fans out to every section
  // in that tab. Keep these two helpers page-local.
  const sectionDirty = (sectionId) =>
    sectionDirtyKeys(SECTIONS.find((s) => s.id === sectionId)?.keys || []);
  const tabDirty = (tabId) =>
    TABS.find((t) => t.id === tabId)?.sectionIds.some((sid) => sectionDirty(sid));

  // beforeunload warning while any key is dirty. The hook is "any dirty",
  // not "my section dirty" — the Settings page as a whole has unsaved
  // changes if even one card does.
  useBeforeUnloadDirty(anyDirty);

  if (loading) return <LoadingState label="Loading settings..." />;

  // Footer *contents* only — WorkspaceCard already wraps this in
  // .ws-card-footer, so don't re-wrap or the gap doubles.
  const SectionFooterContent = ({ section }) => {
    const busy = !!sectionSaving[section.id];
    return (
      <button
        type="submit"
        className="btn btn--primary ws-save-btn"
        disabled={busy}
        aria-label={`Save ${section.title}`}
      >
        {busy ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
        <span>{busy ? 'Saving…' : 'Save Changes'}</span>
      </button>
    );
  };

  // Section card — thin wrapper over the shared WorkspaceCard that knows
  // how to pull its own dirty/collapsed/footer from Settings state. Still
  // a <form> so the submit button only submits this card's keys.
  const SectionCard = ({ section, children }) => {
    const isDirty = sectionDirty(section.id);
    return (
      <WorkspaceCard
        id={section.id}
        bodyIdPrefix="settings-body"
        icon={section.icon}
        title={section.title}
        collapsed={isCollapsed(section.id)}
        onToggle={() => toggleCollapsed(section.id)}
        headerRight={isDirty ? <WorkspaceDirtyBadge /> : null}
        as="form"
        onSubmit={(e) => { e.preventDefault(); handleSectionSave(section); }}
        footer={<SectionFooterContent section={section} />}
      >
        {children}
      </WorkspaceCard>
    );
  };

  const section = (id) => SECTIONS.find((s) => s.id === id);
  const activeTabCfg = TABS.find((t) => t.id === activeTab) || TABS[0];
  // Returns true when the given section id belongs to the currently
  // selected workspace tab. Used to conditionally render cards — note
  // that cards are *unmounted* rather than hidden with display:none.
  // That's fine because every input is controlled by the page-level
  // `settings` state hook, so remounting re-reads the same values and
  // no form state is lost.
  const inActiveTab = (sectionId) => activeTabCfg.sectionIds.includes(sectionId);

  return (
    <div className="ws-page">
      {/* Settings-specific hero — richer than the shared PageHeader. Matches
          the ornament pattern used on the Admin Portal login card so the
          page announces itself as "part of the atelier" rather than a plain
          admin table. Shared PageHeader is deliberately untouched so every
          other admin page keeps its existing header treatment. */}
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon">
            <SettingsIcon size={18} />
          </span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">System Configuration</p>
        <h1 className="ws-hero__title">Settings</h1>
        <p className="ws-hero__sub">
          Business identity, integrations and fulfillment parameters.
          <br />
          <span className="ws-hero__sub--muted">
            Each section saves independently — your edits in one card won't affect another.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      {/* Workspace tabs — grouping cards by functional theme so admins can
          pick what they're configuring before scrolling. A small gold dot
          on a tab's label signals that one of its cards has unsaved edits
          elsewhere, so switching away doesn't hide forgotten work.
          WorkspaceTabs adds roving-tabindex keyboard nav (arrows, Home/End),
          hashchange back/forward sync (via useHashTab) and ARIA wiring. */}
      <WorkspaceTabs
        tabs={TABS.map((t) => ({ ...t, dirty: tabDirty(t.id) }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Settings categories"
        panelIdPrefix="settings-panel"
      />

      <div
        className="ws-stack"
        role="tabpanel"
        id={`settings-panel-${activeTab}`}
        aria-labelledby={`ws-tab-${activeTab}`}
      >
        {inActiveTab('store_identity') && <SectionCard section={section('store_identity')}>
          <FormField label="Site Title" hint="The brand name shown in browser tabs and search results. Each page prepends its own label, e.g. 'Cart | TOCA'.">
            <input type="text" value={val('site_title')} onChange={(e) => handleChange('site_title', e.target.value, 'store')} placeholder="TOCA" />
          </FormField>
          <FormField label="Tagline" hint="Short brand description shown beside the site title on the homepage tab and in search engine snippets.">
            <input type="text" value={val('site_tagline')} onChange={(e) => handleChange('site_tagline', e.target.value, 'store')} placeholder="Luxury Fragrances" />
          </FormField>
          <FormField label="Meta Description" hint="Default description for search engines when a page doesn't define its own. Keep it under 160 characters.">
            <textarea rows={3} value={val('site_meta_description')} onChange={(e) => handleChange('site_meta_description', e.target.value, 'store')} placeholder="Luxury fragrances, scented candles and bath products crafted in South Africa." maxLength={300} />
          </FormField>
          <FormField label="Favicon" hint="Shown in browser tabs and bookmarks, on the storefront and in this admin. Use a square PNG or ICO between 48×48 and 512×512 pixels.">
            <div className="form-input--media">
              {val('site_favicon_url') && (
                <img src={val('site_favicon_url')} alt="Current favicon" style={{ width: 32, height: 32, borderRadius: 4, border: '1px solid var(--ws-border)' }} />
              )}
              <label className="btn btn--outline-dark btn--sm" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {faviconUploading ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
                <span>{val('site_favicon_url') ? 'Replace' : 'Upload'}</span>
                <input type="file" accept="image/png,image/x-icon,image/vnd.microsoft.icon,.ico,image/jpeg,image/webp" style={{ display: 'none' }} onChange={(e) => {
                  if (e.target.files[0]) handleImageUpload(e.target.files[0], 'site_favicon_url', setFaviconUploading);
                }} />
              </label>
              {val('site_favicon_url') && (
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleChange('site_favicon_url', '', 'store')}>Remove</button>
              )}
            </div>
          </FormField>
          <FormField label="Social Share Image (OG Image)" hint="Default image shown when your site is shared on social media. Recommended: 1200x630px.">
            <div className="form-input--media">
              {val('site_og_image_url') && (
                <img src={val('site_og_image_url')} alt="Current OG image" style={{ width: 120, height: 63, borderRadius: 4, border: '1px solid var(--ws-border)', objectFit: 'cover' }} />
              )}
              <label className="btn btn--outline-dark btn--sm" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {ogImageUploading ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
                <span>{val('site_og_image_url') ? 'Replace' : 'Upload'}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={(e) => {
                  if (e.target.files[0]) handleImageUpload(e.target.files[0], 'site_og_image_url', setOgImageUploading);
                }} />
              </label>
              {val('site_og_image_url') && (
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleChange('site_og_image_url', '', 'store')}>Remove</button>
              )}
            </div>
          </FormField>

          {/* Live preview */}
          {(val('site_title') || val('site_tagline')) && (
            <div className="ws-info-box">
              <Monitor size={14} />
              <div>
                <strong>Browser tab preview:</strong>
                <br />
                <span style={{ fontFamily: 'system-ui', fontSize: '13px' }}>
                  {val('site_title') || 'TOCA'} | {val('site_tagline') || 'Luxury Fragrances'}
                </span>
              </div>
            </div>
          )}
        </SectionCard>}

        {inActiveTab('admin_signin') && <SectionCard section={section('admin_signin')}>
          <FormField label="Background image or video" hint="Shown behind the sign-in form on the admin login page. Upload a landscape photo (JPG/WebP, at least 1920×1080) or a short, muted background video (MP4/WebM, a few seconds, ideally under ~10 MB — it autoplays and loops). With nothing set, the plain dark backdrop is used.">
            <div className="form-input--media">
              <label className="btn btn--outline-dark btn--sm" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {loginBgUploading ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
                <span>{val('admin_login_bg_url') ? 'Replace' : 'Upload'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" style={{ display: 'none' }} onChange={(e) => {
                  if (e.target.files[0]) handleImageUpload(e.target.files[0], 'admin_login_bg_url', setLoginBgUploading);
                  e.target.value = '';
                }} />
              </label>
              {val('admin_login_bg_url') && (
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleChange('admin_login_bg_url', '', 'store')}>Remove</button>
              )}
            </div>
          </FormField>
          <FormField label="Darken the photo" hint="A shade over the photo keeps the sign-in form easy to read. Use Strong for bright or busy photos.">
            <select
              value={val('admin_login_bg_dim') || LOGIN_BG_DEFAULT_DIM}
              onChange={(e) => handleChange('admin_login_bg_dim', e.target.value, 'store')}
            >
              {LOGIN_BG_DIM_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </FormField>

          {/* Live preview — the sign-in page in miniature, using the same
              shade strength as the real page. */}
          {val('admin_login_bg_url') && (
            <figure style={{ margin: 0 }}>
              <div
                style={{ position: 'relative', aspectRatio: '16 / 9', maxWidth: 480, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--ws-border)', background: '#0a0a0a' }}
                role="img"
                aria-label="Preview of the admin sign-in page with this background"
              >
                {isVideoLoginBg(val('admin_login_bg_url'))
                  ? <video src={val('admin_login_bg_url')} autoPlay muted loop playsInline style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                  : <img src={val('admin_login_bg_url')} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
                <span style={{ position: 'absolute', inset: 0, background: '#0a0a0a', opacity: loginBgOpacity(val('admin_login_bg_dim')) }} />
                <span style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: '28%', aspectRatio: '3 / 4', borderRadius: 4, border: '1px solid rgba(var(--y-rgb), 0.35)', background: 'rgba(20, 20, 20, .7)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '9%' }}>
                  <span style={{ width: '55%', height: '7%', borderRadius: 2, background: 'rgba(255,255,255,.75)' }} />
                  <span style={{ width: '75%', height: '9%', borderRadius: 2, background: 'rgba(255,255,255,.12)' }} />
                  <span style={{ width: '75%', height: '9%', borderRadius: 2, background: 'rgba(255,255,255,.12)' }} />
                  <span style={{ width: '75%', height: '9%', borderRadius: 2, background: 'var(--y-base)' }} />
                </span>
              </div>
              <figcaption style={{ marginTop: 8, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Preview. Save, then sign out to see the full page.
              </figcaption>
            </figure>
          )}
        </SectionCard>}

        {inActiveTab('customer_signin') && <SectionCard section={section('customer_signin')}>
          <FormField label="Background image or video" hint="Shown behind the form on the customer sign-in, register and password pages. Upload a landscape photo (JPG/WebP, at least 1920×1080) or a short, muted background video (MP4/WebM, a few seconds, ideally under ~10 MB — it autoplays and loops). With nothing set, the plain backdrop is used.">
            <div className="form-input--media">
              <label className="btn btn--outline-dark btn--sm" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {customerBgUploading ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
                <span>{val('account_login_bg_url') ? 'Replace' : 'Upload'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" style={{ display: 'none' }} onChange={(e) => {
                  if (e.target.files[0]) handleImageUpload(e.target.files[0], 'account_login_bg_url', setCustomerBgUploading);
                  e.target.value = '';
                }} />
              </label>
              {val('account_login_bg_url') && (
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleChange('account_login_bg_url', '', 'store')}>Remove</button>
              )}
            </div>
          </FormField>
          <FormField label="Darken the photo" hint="A shade over the photo keeps the form easy to read. Use Strong for bright or busy photos.">
            <select
              value={val('account_login_bg_dim') || LOGIN_BG_DEFAULT_DIM}
              onChange={(e) => handleChange('account_login_bg_dim', e.target.value, 'store')}
            >
              {LOGIN_BG_DIM_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </FormField>

          {/* Live preview — the customer sign-in page in miniature (white card),
              using the same shade strength as the real page. */}
          {val('account_login_bg_url') && (
            <figure style={{ margin: 0 }}>
              <div
                style={{ position: 'relative', aspectRatio: '16 / 9', maxWidth: 480, borderRadius: 8, overflow: 'hidden', border: '1px solid var(--ws-border)', background: '#0a0a0a' }}
                role="img"
                aria-label="Preview of the customer sign-in page with this background"
              >
                {isVideoLoginBg(val('account_login_bg_url'))
                  ? <video src={val('account_login_bg_url')} autoPlay muted loop playsInline style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                  : <img src={val('account_login_bg_url')} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
                <span style={{ position: 'absolute', inset: 0, background: '#000', opacity: loginBgOpacity(val('account_login_bg_dim')) }} />
                <span style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: '30%', aspectRatio: '3 / 4', borderRadius: 4, background: '#fff', boxShadow: '0 6px 20px rgba(0,0,0,.35)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '9%' }}>
                  <span style={{ width: '55%', height: '7%', borderRadius: 2, background: 'rgba(0,0,0,.55)' }} />
                  <span style={{ width: '75%', height: '9%', borderRadius: 2, background: 'rgba(0,0,0,.10)' }} />
                  <span style={{ width: '75%', height: '9%', borderRadius: 2, background: 'rgba(0,0,0,.10)' }} />
                  <span style={{ width: '75%', height: '9%', borderRadius: 2, background: 'var(--y-base)' }} />
                </span>
              </div>
              <figcaption style={{ marginTop: 8, fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Preview. Save, then open the sign-in page to see it in full.
              </figcaption>
            </figure>
          )}
        </SectionCard>}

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
          <div className="ws-row">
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
          <div className={`ws-info-box${val('vat_registered') === 'true' ? ' ws-info-box--warn' : ''}`}>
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
          <div className="ws-row ws-row--3">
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
          <div className="ws-row">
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
          <div className="ws-row">
            <FormField label="SMTP Host">
              <input type="text" value={val('EMAIL_HOST')} onChange={(e) => handleChange('EMAIL_HOST', e.target.value)} placeholder="smtp.gmail.com (leave blank to use Gmail service)" />
            </FormField>
            <FormField label="Port">
              <input type="text" value={val('EMAIL_PORT') || '587'} onChange={(e) => handleChange('EMAIL_PORT', e.target.value)} />
            </FormField>
          </div>
          <div className="ws-row">
            <FormField label="Username">
              <input type="text" value={val('EMAIL_USER')} onChange={(e) => handleChange('EMAIL_USER', e.target.value)} />
            </FormField>
            <FormField label="Password">
              <input type="password" value={val('EMAIL_PASS')} onChange={(e) => handleChange('EMAIL_PASS', e.target.value)} autoComplete="new-password" />
            </FormField>
          </div>
        </SectionCard>}

        {inActiveTab('whatsapp') && <SectionCard section={section('whatsapp')}>
          <div className="ws-row">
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
          <div className="ws-row">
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
          <div className="ws-info-box">
            Bank account details shown to EFT customers are managed on the <Link to="/finance/banking">Banking</Link> page — add an account there and mark it default.
          </div>
          <FormField label="Deposit Payments" hint="Let customers pay a deposit now and the balance later via a second proof-of-payment upload.">
            <select value={val('eft_deposit_enabled') || 'false'} onChange={(e) => handleChange('eft_deposit_enabled', e.target.value)}>
              <option value="false">Disabled — full payment only</option>
              <option value="true">Enabled</option>
            </select>
          </FormField>
          <div className="ws-row">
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
          <div className="ws-row">
            <FormField label="First Reminder After (hours)" hint="How long an order can sit unpaid before the first reminder.">
              <input type="number" min="1" value={val('payment_reminder_threshold_hours')} onChange={(e) => handleChange('payment_reminder_threshold_hours', e.target.value)} placeholder="24" />
            </FormField>
            <FormField label="Repeat Every (hours)" hint="Gap between subsequent reminders.">
              <input type="number" min="1" value={val('payment_reminder_interval_hours')} onChange={(e) => handleChange('payment_reminder_interval_hours', e.target.value)} placeholder="24" />
            </FormField>
          </div>
          <div className="ws-row">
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

        {inActiveTab('inventory_thresholds') && <SectionCard section={section('inventory_thresholds')}>
          <FormField label="Low Stock Threshold" hint="Products at or below this quantity display a low-stock warning in the admin.">
            <input type="number" value={val('low_stock_limit') || '5'} onChange={(e) => handleChange('low_stock_limit', e.target.value)} />
          </FormField>
        </SectionCard>}

        {/* Preferences tab — administrator workspace prefs ported from the
            standalone /preferences page. Underlying persistence is
            PreferencesContext (localStorage, per-admin) and every control
            commits on change. Visually, these cards use exactly the same
            primitives as every other tab:
              - ws-card header / body / footer shell (SectionCard mirror)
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
            {/* Appearance keeps its AppearancePanel component (bespoke
                swatches + sliders designed for instant preview), so its
                footer remains the muted autosave hint rather than a
                Save Changes button that would conflict with the panel's
                own apply-on-click interactions. Rendered as <section>
                because the card holds no form. */}
            <WorkspaceCard
              id="pref-appearance"
              bodyIdPrefix="settings-body"
              icon={Palette}
              title="Appearance"
              collapsed={isCollapsed('pref-appearance')}
              onToggle={() => toggleCollapsed('pref-appearance')}
              as="section"
              footerClassName="ws-card-footer--info"
              footer={<span className="ws-autosave-hint">Changes apply automatically.</span>}
            >
              <p className="ws-card-lede">
                Finish, house accent, and layout density — applies instantly and is remembered per administrator.
              </p>
              <AppearancePanel />
            </WorkspaceCard>

            <WorkspaceCard
              id="pref-dashboard"
              bodyIdPrefix="settings-body"
              icon={Layout}
              title="Dashboard Configuration"
              collapsed={isCollapsed('pref-dashboard')}
              onToggle={() => toggleCollapsed('pref-dashboard')}
              as="form"
              onSubmit={(e) => {
                e.preventDefault();
                showMessage('success', 'Dashboard Configuration saved', 'Your preferences have been updated.');
              }}
              footer={
                <button type="submit" className="btn btn--primary ws-save-btn" aria-label="Save Dashboard Configuration">
                  <Save size={16} />
                  <span>Save Changes</span>
                </button>
              }
            >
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
            </WorkspaceCard>

            <WorkspaceCard
              id="pref-display"
              bodyIdPrefix="settings-body"
              icon={Table}
              title="Display & Precision"
              collapsed={isCollapsed('pref-display')}
              onToggle={() => toggleCollapsed('pref-display')}
              as="form"
              onSubmit={(e) => {
                e.preventDefault();
                showMessage('success', 'Display & Precision saved', 'Your preferences have been updated.');
              }}
              footer={
                <button type="submit" className="btn btn--primary ws-save-btn" aria-label="Save Display & Precision">
                  <Save size={16} />
                  <span>Save Changes</span>
                </button>
              }
            >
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
            </WorkspaceCard>

            <WorkspaceCard
              id="pref-inventory"
              bodyIdPrefix="settings-body"
              icon={Monitor}
              title="Inventory Thresholds"
              collapsed={isCollapsed('pref-inventory')}
              onToggle={() => toggleCollapsed('pref-inventory')}
              as="form"
              onSubmit={(e) => {
                e.preventDefault();
                showMessage('success', 'Inventory Thresholds saved', 'Your preferences have been updated.');
              }}
              footerClassName="ws-card-footer--split"
              footer={
                <>
                  <button
                    type="button"
                    className="btn btn--outline-dark ws-reset-btn"
                    onClick={() => setShowResetConfirm(true)}
                  >
                    <RotateCcw size={16} />
                    <span>Reset to Defaults</span>
                  </button>
                  <button type="submit" className="btn btn--primary ws-save-btn" aria-label="Save Inventory Thresholds">
                    <Save size={16} />
                    <span>Save Changes</span>
                  </button>
                </>
              }
            >
              <div className="ws-row">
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
            </WorkspaceCard>
          </>
        )}
      </div>

      <ConfirmDelete
        isOpen={showResetConfirm}
        onCancel={() => setShowResetConfirm(false)}
        onConfirm={() => {
          setShowResetConfirm(false);
          resetPrefs();
          showMessage('success', 'Reset to Defaults', 'All preferences have been restored.');
        }}
        title="Reset Preferences"
        body="Reset all administrative preferences to default? This cannot be undone."
        confirmLabel="Reset"
      />
    </div>
  );
}

export default Settings;
