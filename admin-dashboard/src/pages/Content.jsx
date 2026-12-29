import { useState, useEffect, useMemo } from 'react';
import { settingsApi } from '../services/api';
import {
  FileText,
  Save,
  Loader2,
  ExternalLink,
  Upload,
  X,
  Image as ImageIcon,
  Layers,
  Grid3x3,
  Star,
  BookOpen,
  Mail,
  Megaphone,
  MessageCircle,
  AlignCenter,
  Home,
  TrendingUp,
  MapPin,
  Compass,
  Quote,
  Sparkles,
  Gift,
  ShoppingBag,
  Percent,
  Truck,
  Files,
  Share2,
  Film,
} from 'lucide-react';
import { FormField } from '../components/FormField';
import { LoadingState } from '../components/LoadingState';
import { RichTextEditor } from '../components/RichTextEditor';
import { WorkspaceCard, WorkspaceDirtyBadge } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useDirtyKeys } from '../hooks/useDirtyKeys';
import { useHashTab } from '../hooks/useHashTab';
import { useBeforeUnloadDirty } from '../hooks/useBeforeUnloadDirty';
import { useMessaging } from '../context/MessagingContext';

// ─── Social media profiles ───────────────────────────────────────────────────
// Shown in the storefront footer and its Follow Us panel (js/footer.js) and
// given to search engines (server/src/seo/social.js), all from
// social_<id>_url / social_<id>_handle. A blank link hides that network.
// Until the card is first saved the site uses SOCIAL_DEFAULTS, so they're
// filled in here to start with. Keep the defaults in step with footer.js.
const SOCIAL_NETWORKS = [
  { id: 'instagram', label: 'Instagram', example: 'https://www.instagram.com/yourpage', handleExample: '@yourpage' },
  { id: 'facebook', label: 'Facebook', example: 'https://www.facebook.com/yourpage', handleExample: 'Your Page Name' },
  { id: 'tiktok', label: 'TikTok', example: 'https://www.tiktok.com/@yourpage', handleExample: '@yourpage' },
  { id: 'x', label: 'X (Twitter)', example: 'https://x.com/yourpage', handleExample: '@yourpage' },
  { id: 'youtube', label: 'YouTube', example: 'https://www.youtube.com/@yourchannel', handleExample: '@yourchannel' },
  { id: 'pinterest', label: 'Pinterest', example: 'https://www.pinterest.com/yourpage', handleExample: '@yourpage' },
  { id: 'linkedin', label: 'LinkedIn', example: 'https://www.linkedin.com/company/yourcompany', handleExample: 'Your Company' },
];
const SOCIAL_DEFAULTS = {
  instagram: { url: 'https://www.instagram.com/tocascents', handle: '@tocascents' },
  facebook: { url: 'https://www.facebook.com/tocascents', handle: 'TOCA Scents' },
  tiktok: { url: 'https://www.tiktok.com/@tocascents', handle: '@tocascents' },
};
const SOCIAL_KEYS = SOCIAL_NETWORKS.flatMap((n) => [`social_${n.id}_url`, `social_${n.id}_handle`]);

// ─── Per-card key ownership ──────────────────────────────────────────────────
// Every section declares the exact keys it owns. The save handler filters
// the flat `settings` state by these keys so submitting one card never
// touches another card's unsaved edits — same architecture as Settings.jsx.
// Zero key overlap between sections — verified in Phase B1 audit.
const SECTIONS = [
  {
    id: 'hero',
    title: 'Hero',
    icon: ImageIcon,
    keys: [
      'hero_media_url',
      'hero_tagline',
      'hero_title',
      'hero_title_em',
      'hero_subtitle',
      'hero_cta_primary_label',
      'hero_cta_primary_href',
      'hero_cta_secondary_label',
      'hero_cta_secondary_href',
    ],
  },
  // `showKey` adds a "Show this section" switch to the card. The storefront
  // hides the section (data-section="<id>") when it's set to 'false'.
  {
    id: 'features',
    title: 'Features Strip',
    icon: Layers,
    showKey: 'show_features',
    keys: [
      'show_features',
      'feature_1_title', 'feature_1_text',
      'feature_2_title', 'feature_2_text',
      'feature_3_title', 'feature_3_text',
      'feature_4_title', 'feature_4_text',
    ],
  },
  {
    id: 'collections',
    title: 'Collections',
    icon: Grid3x3,
    showKey: 'show_collections',
    keys: [
      'show_collections',
      'collections_label', 'collections_heading', 'collections_text',
      'collection_1_name', 'collection_1_price_hint', 'collection_1_image_url',
      'collection_2_name', 'collection_2_price_hint', 'collection_2_image_url',
      'collection_3_name', 'collection_3_price_hint', 'collection_3_image_url',
    ],
  },
  {
    id: 'new_arrivals',
    title: 'New Arrivals',
    icon: Sparkles,
    showKey: 'show_new_arrivals',
    keys: [
      'show_new_arrivals',
      'new_arrivals_label', 'new_arrivals_heading', 'new_arrivals_text',
      'new_arrivals_cta_label', 'new_arrivals_cta_href',
    ],
  },
  {
    id: 'featured',
    title: 'Gifted by TOCA',
    icon: Gift,
    showKey: 'show_gifts',
    keys: [
      'show_gifts', 'featured_label',
      'gifts_heading', 'gifts_text', 'gifts_cta_label', 'gifts_cta_href',
      'featured_heading', 'featured_text', 'featured_cta_label', 'featured_cta_href',
    ],
  },
  {
    id: 'mood',
    title: 'Shop by Mood',
    icon: Compass,
    showKey: 'show_mood',
    keys: ['show_mood', 'mood_label', 'mood_heading', 'mood_text'],
  },
  {
    id: 'video_showcase',
    title: 'In Motion video',
    icon: Film,
    showKey: 'show_video_showcase',
    keys: [
      'show_video_showcase',
      'video_band_media_url',
      'video_band_label', 'video_band_heading', 'video_band_text',
      'video_band_cta_label', 'video_band_cta_href',
    ],
  },
  {
    id: 'testimonials',
    title: 'Testimonials',
    icon: Quote,
    showKey: 'show_testimonials',
    keys: ['show_testimonials', 'testimonials_label', 'testimonials_heading', 'testimonials_text', 'testimonials_cta_label'],
  },
  {
    id: 'story',
    title: 'Brand Story',
    icon: BookOpen,
    showKey: 'show_story',
    keys: [
      'show_story',
      'story_label', 'story_heading', 'story_body',
      'story_cta_1_label', 'story_cta_1_href',
      'story_cta_2_label', 'story_cta_2_href',
    ],
  },
  {
    id: 'newsletter',
    title: 'Newsletter',
    icon: Mail,
    showKey: 'show_newsletter',
    keys: [
      'show_newsletter',
      'newsletter_label', 'newsletter_heading', 'newsletter_text', 'newsletter_button',
    ],
  },
  {
    id: 'announcement',
    title: 'Announcement Bar',
    icon: Megaphone,
    keys: ['announcement_active', 'announcement_message', 'announcement_href'],
  },
  {
    id: 'contact',
    title: 'Contact',
    icon: MessageCircle,
    showKey: 'show_contact',
    keys: [
      'show_contact',
      'contact_label', 'contact_heading', 'contact_text', 'contact_submit_label',
      'contact_quote_text', 'contact_quote_author', 'contact_reach_heading',
    ],
  },
  {
    id: 'social',
    title: 'Social media',
    icon: Share2,
    keys: SOCIAL_KEYS,
  },
  {
    id: 'footer',
    title: 'Footer',
    icon: AlignCenter,
    keys: ['footer_note'],
  },
  // ── Other storefront pages: banner heading, intro and buttons ──
  { id: 'page_shop', title: 'Shop', icon: ShoppingBag, keys: ['shop_heading', 'shop_text'] },
  { id: 'page_sale', title: 'Sale', icon: Percent, keys: ['sale_heading', 'sale_text'] },
  { id: 'page_discover', title: 'Scent Discovery quiz', icon: Compass, keys: ['discover_label', 'discover_heading', 'discover_text'] },
  {
    id: 'page_guide',
    title: 'Fragrance Guide',
    icon: BookOpen,
    keys: ['guide_eyebrow', 'guide_title', 'guide_title_em', 'guide_subtitle', 'guide_intro', 'guide_cta_1_label', 'guide_cta_2_label'],
  },
  {
    id: 'page_journal', title: 'The Scent Journal', icon: FileText,
    keys: ['journal_label', 'journal_heading', 'journal_text', 'journal_guide_image_url', 'journal_quiz_image_url'],
  },
  { id: 'page_track', title: 'Track Order', icon: Truck, keys: ['track_heading', 'track_text'] },
];

// Dev-only safety net: assert no section secretly shares a key with another
// (would break per-section save by letting one card overwrite another).
if (import.meta.env?.DEV) {
  const all = SECTIONS.flatMap((s) => s.keys);
  console.assert(
    new Set(all).size === all.length,
    '[Content] SECTIONS has duplicate keys — per-section save will overwrite',
  );
}

const TABS = [
  // Storefront = homepage sections, in the order they appear on the page.
  { id: 'storefront', label: 'Homepage',   icon: Home,        sectionIds: ['hero', 'features', 'collections', 'new_arrivals', 'featured', 'mood', 'video_showcase', 'story', 'testimonials'] },
  { id: 'growth',     label: 'Growth',     icon: TrendingUp,  sectionIds: ['newsletter', 'announcement'] },
  { id: 'footprint',  label: 'Footprint',  icon: MapPin,      sectionIds: ['contact', 'social', 'footer'] },
  { id: 'pages',      label: 'Pages',      icon: Files,       sectionIds: ['page_shop', 'page_sale', 'page_discover', 'page_guide', 'page_journal', 'page_track'] },
];

// Restricted to the three inline formats that won't break the site's
// typography — no headings, fonts, or colors reach marketing copy.
const STORY_TOOLBAR = [['bold', 'italic'], ['link']];
const STORY_FORMATS = ['bold', 'italic', 'link'];

export function Content() {
  const { showMessage } = useMessaging();
  const [settings, setSettings] = useState({});
  const [baseline, setBaseline] = useState({});
  const [loading, setLoading] = useState(true);
  const [sectionSaving, setSectionSaving] = useState({});
  const [uploadingKey, setUploadingKey] = useState(null);

  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS);

  // All sections collapsed by default so the page opens as a scannable
  // index of titles — admin picks the card to edit, same as Settings.
  const [collapsedCards, setCollapsedCards] = useState(
    () => new Set(SECTIONS.map((s) => s.id)),
  );
  const isCollapsed = (id) => collapsedCards.has(id);
  const toggleCollapsed = (id) => setCollapsedCards((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const fetchSettings = async () => {
    setLoading(true);
    try {
      const data = await settingsApi.list();
      // Only interested in the content group.
      const flat = {};
      Object.keys(data).forEach((group) => {
        if (group !== 'content') return;
        data[group].forEach((s) => {
          flat[s.key] = { value: s.value, group: s.group };
        });
      });
      // Social media never saved: show the profiles the site is using now,
      // so the first save keeps them (a blank link would hide the network).
      if (!SOCIAL_KEYS.some((k) => k in flat)) {
        for (const n of SOCIAL_NETWORKS) {
          const d = SOCIAL_DEFAULTS[n.id] || {};
          flat[`social_${n.id}_url`] = { value: d.url || '', group: 'content' };
          flat[`social_${n.id}_handle`] = { value: d.handle || '', group: 'content' };
        }
      }
      setSettings(flat);
      const base = {};
      Object.keys(flat).forEach((k) => { base[k] = flat[k].value; });
      setBaseline(base);
    } catch {
      showMessage('error', 'Load Failed', 'Failed to load site content.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchSettings(); }, []);

  const handleChange = (key, value) => {
    setSettings((prev) => ({
      ...prev,
      [key]: { value, group: 'content' },
    }));
  };

  // Flatten `settings` ({key: {value, group}}) into {key: value} for the
  // shared dirty-tracking hook. useMemo for reference stability.
  const currentFlat = useMemo(() => {
    const flat = {};
    for (const k of Object.keys(settings)) flat[k] = settings[k]?.value;
    return flat;
  }, [settings]);

  const { sectionDirty: sectionDirtyKeys, anyDirty } =
    useDirtyKeys(currentFlat, baseline);

  const sectionDirty = (sectionId) =>
    sectionDirtyKeys(SECTIONS.find((s) => s.id === sectionId)?.keys || []);
  const tabDirty = (tabId) =>
    TABS.find((t) => t.id === tabId)?.sectionIds.some((sid) => sectionDirty(sid));

  useBeforeUnloadDirty(anyDirty);

  // Filters the flat settings state to one section's keys and POSTs only
  // those. The backend route (server/src/routes/settings.js) is a per-key
  // upsert in a transaction with audit-log write per key — any key not in
  // the payload is left untouched. Verified in B1.
  const handleSectionSave = async (sectionId) => {
    const section = SECTIONS.find((s) => s.id === sectionId);
    if (!section) return;
    setSectionSaving((prev) => ({ ...prev, [sectionId]: true }));
    try {
      // Snapshot the submitted values BEFORE the request — so if the user
      // keeps typing mid-save, the baseline bumps to what we actually sent,
      // not what's currently in the form. Concurrency rule from the plan.
      const snapshot = section.keys
        .filter((k) => settings[k] !== undefined)
        .map((k) => ({ key: k, value: settings[k].value, group: 'content' }));
      await settingsApi.update(snapshot);
      setBaseline((prev) => {
        const next = { ...prev };
        for (const { key, value } of snapshot) next[key] = value;
        return next;
      });
      showMessage('success', `${section.title} saved`, 'Your changes have been published.');
    } catch (err) {
      // Baseline NOT bumped on failure — card stays dirty, admin's values preserved.
      showMessage('error', `${section.title} — Save Failed`, err.message || 'Please try again.');
    } finally {
      setSectionSaving((prev) => ({ ...prev, [sectionId]: false }));
    }
  };

  const handleImageUpload = async (key, file) => {
    if (!file) return;
    setUploadingKey(key);
    try {
      const { url } = await settingsApi.uploadImage(file);
      handleChange(key, url);
    } catch (err) {
      showMessage('error', 'Upload Failed', err.message);
    } finally {
      setUploadingKey(null);
    }
  };

  const val = (key) => settings[key]?.value || '';

  // ─── Field renderers (unchanged from the original) ──────────────────────
  const Field = ({ label, k, placeholder, warning }) => (
    <FormField label={label} hint={warning}>
      <input
        type="text"
        value={val(k)}
        placeholder={placeholder}
        onChange={(e) => handleChange(k, e.target.value)}
      />
    </FormField>
  );

  const CharCountField = ({ label, k, max, warning, placeholder }) => (
    <FormField
      label={(
        <>
          {label}{' '}
          <span className={`char-count${val(k).length > max ? ' char-count--over' : ''}`}>
            {val(k).length}/{max}
          </span>
        </>
      )}
      hint={warning}
    >
      <textarea rows="3" value={val(k)} placeholder={placeholder} onChange={(e) => handleChange(k, e.target.value)} />
    </FormField>
  );

  const isVideoUrl = (url) => /\.(mp4|webm|mov)(\?.*)?$/i.test(url || '');

  // imageOnly: for slots the storefront renders as an <img> (journal cards),
  // so a video upload can't be picked and then silently not shown.
  const MediaField = ({ label, k, hint, ratio = 'hero', imageOnly = false }) => {
    const isUploading = uploadingKey === k;
    const current = val(k);
    return (
      <FormField label={label} hint={hint}>
        <div className="media-tile" data-ratio={ratio}>
          <div className="media-tile__preview">
            {current ? (
              <>
                {isVideoUrl(current)
                  ? <video src={current} muted loop autoPlay playsInline />
                  : <img src={current} alt="" />}
                <button
                  type="button"
                  className="media-tile__remove"
                  onClick={() => handleChange(k, '')}
                  aria-label={`Remove ${label}`}
                >
                  <X size={14} />
                </button>
              </>
            ) : (
              <div className="media-tile__empty" aria-hidden="true">
                <ImageIcon size={28} />
                <span>No media</span>
              </div>
            )}
          </div>
          <label className={`media-tile__upload${isUploading ? ' is-busy' : ''}`}>
            {isUploading ? <Loader2 size={16} className="spin" /> : <Upload size={16} />}
            <span>{isUploading ? 'Uploading…' : current ? 'Replace' : imageOnly ? 'Upload image' : 'Upload image or video'}</span>
            <input
              type="file"
              accept={imageOnly
                ? 'image/png,image/jpeg,image/webp'
                : 'image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime'}
              onChange={(e) => handleImageUpload(k, e.target.files[0])}
              disabled={isUploading}
            />
          </label>
        </div>
      </FormField>
    );
  };

  if (loading) return <LoadingState label="Loading site content..." />;

  // ─── Per-section card renderer ─────────────────────────────────────────
  // Thin wrapper over WorkspaceCard that pulls its own dirty/collapsed/
  // footer from page state. Same pattern as Settings' SectionCard.
  const SectionCard = ({ section, children }) => {
    const isDirty = sectionDirty(section.id);
    const busy = !!sectionSaving[section.id];
    // Missing = shown; only an explicit 'false' hides the section.
    const shown = !section.showKey || val(section.showKey) !== 'false';
    return (
      <WorkspaceCard
        id={section.id}
        bodyIdPrefix="content-body"
        icon={section.icon}
        title={section.title}
        collapsed={isCollapsed(section.id)}
        onToggle={() => toggleCollapsed(section.id)}
        headerRight={(!shown || isDirty) ? (
          <>
            {!shown && <span className="content-hidden-pill">Hidden</span>}
            {isDirty && <WorkspaceDirtyBadge />}
          </>
        ) : null}
        as="form"
        onSubmit={(e) => { e.preventDefault(); handleSectionSave(section.id); }}
        footer={
          <button
            type="submit"
            className="btn btn--primary ws-save-btn"
            disabled={busy || !isDirty}
            aria-label={`Save ${section.title}`}
          >
            {busy ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            <span>{busy ? 'Saving…' : 'Save Changes'}</span>
          </button>
        }
      >
        {section.showKey && (
          <label className="announcement-toggle">
            <input
              type="checkbox"
              checked={shown}
              onChange={(e) => handleChange(section.showKey, e.target.checked ? 'true' : 'false')}
            />
            Show this section on the homepage
          </label>
        )}
        {children}
      </WorkspaceCard>
    );
  };

  const section = (id) => SECTIONS.find((s) => s.id === id);
  const activeTabCfg = TABS.find((t) => t.id === activeTab) || TABS[0];
  const inActiveTab = (sid) => activeTabCfg.sectionIds.includes(sid);

  return (
    <div className="ws-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><FileText size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Marketing Surface</p>
        <h1 className="ws-hero__title">Site Content</h1>
        <p className="ws-hero__sub">
          Edit the marketing copy shown on the public storefront.
          <br />
          <span className="ws-hero__sub--muted">
            Each section publishes independently — your edits in one card won't affect another.
          </span>
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      <div className="content-preview-action">
        <a href="/" target="_blank" rel="noopener noreferrer" className="btn btn--outline btn--sm">
          <ExternalLink size={14} /> Preview Site
        </a>
      </div>

      <WorkspaceTabs
        tabs={TABS.map((t) => ({ ...t, dirty: tabDirty(t.id) }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Site content themes"
        panelIdPrefix="content-panel"
      />

      <div
        className="ws-stack"
        role="tabpanel"
        id={`content-panel-${activeTab}`}
        aria-labelledby={`ws-tab-${activeTab}`}
      >
        {inActiveTab('hero') && (
          <SectionCard section={section('hero')}>
            <MediaField
              label="Hero Background Media"
              k="hero_media_url"
              hint="Image or short video (a wide, moody shot works best — 2400×1350px or larger for photos, under ~15s for video). A dark gradient overlay is applied automatically so the hero text stays readable. Video autoplays muted and loops; visitors with reduced-motion enabled see a static frame instead. Leave empty to use the default dark gradient background."
            />
            <Field label="Tagline" k="hero_tagline" />
            <Field label="Title" k="hero_title" />
            <Field label="Title (emphasis)" k="hero_title_em" />
            <CharCountField label="Subtitle" k="hero_subtitle" max={160} />
            <Field label="Primary CTA Label" k="hero_cta_primary_label" />
            <Field label="Primary CTA Link" k="hero_cta_primary_href" />
            <Field label="Secondary CTA Label" k="hero_cta_secondary_label" />
            <Field label="Secondary CTA Link" k="hero_cta_secondary_href" />
          </SectionCard>
        )}

        {inActiveTab('features') && (
          <SectionCard section={section('features')}>
            <Field label="Feature 1 Title" k="feature_1_title" />
            <Field label="Feature 1 Text" k="feature_1_text" />
            <Field label="Feature 2 Title" k="feature_2_title" />
            <Field
              label="Feature 2 Text"
              k="feature_2_text"
              warning="Display copy only — changing this text does not change the actual free-shipping threshold. Update that under Settings → Free Shipping Limit."
            />
            <Field label="Feature 3 Title" k="feature_3_title" />
            <Field label="Feature 3 Text" k="feature_3_text" />
            <Field label="Feature 4 Title" k="feature_4_title" />
            <Field label="Feature 4 Text" k="feature_4_text" />
          </SectionCard>
        )}

        {inActiveTab('collections') && (
          <SectionCard section={section('collections')}>
            <Field label="Section Label" k="collections_label" />
            <Field label="Section Heading" k="collections_heading" />
            <CharCountField label="Intro line" k="collections_text" max={200} placeholder={'Extrait de parfum, scented candles and bath salts. Start with the collection that suits your ritual.'} />
            <Field label="Collection 1 Name" k="collection_1_name" />
            <Field
              label="Collection 1 Price Hint"
              k="collection_1_price_hint"
              warning="Marketing copy only — not derived from actual product prices. Keep in sync manually."
            />
            <MediaField
              label="Collection 1 Image"
              k="collection_1_image_url"
              ratio="collection"
              hint="Portrait photo — card is 3:4 on mobile, 2:3 on desktop; 1000×1500px or larger works well. Leave empty to keep the default gradient background."
            />
            <Field label="Collection 2 Name" k="collection_2_name" />
            <Field label="Collection 2 Price Hint" k="collection_2_price_hint" />
            <MediaField
              label="Collection 2 Image"
              k="collection_2_image_url"
              ratio="collection"
              hint="Portrait photo — card is 3:4 on mobile, 2:3 on desktop; 1000×1500px or larger works well. Leave empty to keep the default gradient background."
            />
            <Field label="Collection 3 Name" k="collection_3_name" />
            <Field label="Collection 3 Price Hint" k="collection_3_price_hint" />
            <MediaField
              label="Collection 3 Image"
              k="collection_3_image_url"
              ratio="collection"
              hint="Portrait photo — card is 3:4 on mobile, 2:3 on desktop; 1000×1500px or larger works well. Leave empty to keep the default gradient background."
            />
          </SectionCard>
        )}

        {inActiveTab('new_arrivals') && (
          <SectionCard section={section('new_arrivals')}>
            <p className="content-note">Even when switched on, this section only appears while something is new: launched within the New window set under Catalog → Bestsellers &amp; Featured (30 days unless you change it).</p>
            <Field label="Section Label" k="new_arrivals_label" placeholder="Recently Discovered" />
            <Field label="Section Heading" k="new_arrivals_heading" placeholder="New Arrivals" />
            <CharCountField label="Intro line" k="new_arrivals_text" max={200} placeholder={'The newest additions to the TOCA collection. Be among the first to discover them.'} />
            <Field label="Button Label" k="new_arrivals_cta_label" placeholder="Shop New Arrivals" />
            <Field label="Button Link" k="new_arrivals_cta_href" placeholder="shop.html?family=new" />
          </SectionCard>
        )}

        {inActiveTab('featured') && (
          <SectionCard section={section('featured')}>
            <p className="content-note">Shows gift sets plus products ticked for &ldquo;Gifted by TOCA&rdquo;. While fewer than 3 are live, the Favourites version shows instead.</p>
            <Field label="Section Label" k="featured_label" placeholder="Curated for You" />
            <Field label="Gifts heading" k="gifts_heading" placeholder="Gifted by TOCA" />
            <CharCountField label="Gifts intro line" k="gifts_text" max={200} placeholder={'Gift sets and hand-picked pieces, beautifully presented and ready to give.'} />
            <Field label="Gifts button label" k="gifts_cta_label" placeholder="Shop All Gifts" />
            <Field label="Gifts button link" k="gifts_cta_href" placeholder="shop.html?family=gifts" />
            <Field label="Favourites heading" k="featured_heading" placeholder="Discover Our Favourites" />
            <CharCountField label="Favourites intro line" k="featured_text" max={200} placeholder={'The fragrances our customers return to, again and again.'} />
            <Field label="Favourites button label" k="featured_cta_label" placeholder="Explore the Collection" />
            <Field label="Favourites button link" k="featured_cta_href" placeholder="shop.html" />
          </SectionCard>
        )}

        {inActiveTab('mood') && (
          <SectionCard section={section('mood')}>
            <Field label="Section Label" k="mood_label" placeholder="Shop by Mood" />
            <Field label="Section Heading" k="mood_heading" placeholder="Find Your Moment" />
            <CharCountField label="Intro line" k="mood_text" max={200} placeholder={'Not sure where to begin? Choose a feeling or an occasion and let the scent follow.'} />
          </SectionCard>
        )}

        {inActiveTab('video_showcase') && (
          <SectionCard section={section('video_showcase')}>
            <MediaField
              label="Background video (or image)"
              k="video_band_media_url"
              hint="Short, muted, looping. Leave empty to use the default clip."
            />
            <Field label="Section Label" k="video_band_label" placeholder="In Motion" />
            <Field label="Section Heading" k="video_band_heading" placeholder="Crafted to be felt" />
            <CharCountField label="Intro line" k="video_band_text" max={240} placeholder={'A closer look at the detail in every bottle — the art of extrait de parfum, captured.'} />
            <Field label="Button Label" k="video_band_cta_label" placeholder="Explore the Collection" />
            <Field label="Button Link" k="video_band_cta_href" placeholder="shop.html" />
          </SectionCard>
        )}

        {inActiveTab('testimonials') && (
          <SectionCard section={section('testimonials')}>
            <Field label="Section Label" k="testimonials_label" placeholder="Testimonials" />
            <Field label="Section Heading" k="testimonials_heading" placeholder="What Our Customers Say" />
            <CharCountField label="Intro line" k="testimonials_text" max={200} placeholder={'In their own words: how TOCA fits into the lives of the people who wear it.'} />
            <Field label="Button Label" k="testimonials_cta_label" placeholder="Share Your Experience" />
          </SectionCard>
        )}

        {inActiveTab('story') && (
          <SectionCard section={section('story')}>
            <Field label="Section Label" k="story_label" />
            <Field label="Section Heading" k="story_heading" />
            <FormField label="Story Body">
              <RichTextEditor
                value={val('story_body')}
                onChange={(value) => handleChange('story_body', value)}
                toolbar={STORY_TOOLBAR}
                formats={STORY_FORMATS}
              />
            </FormField>
            <Field label="CTA 1 Label" k="story_cta_1_label" />
            <Field label="CTA 1 Link" k="story_cta_1_href" />
            <Field label="CTA 2 Label" k="story_cta_2_label" />
            <Field label="CTA 2 Link" k="story_cta_2_href" />
          </SectionCard>
        )}

        {inActiveTab('newsletter') && (
          <SectionCard section={section('newsletter')}>
            <Field label="Section Label" k="newsletter_label" />
            <Field label="Section Heading" k="newsletter_heading" />
            <CharCountField label="Text" k="newsletter_text" max={500} />
            <Field label="Button Label" k="newsletter_button" />
          </SectionCard>
        )}

        {inActiveTab('announcement') && (
          <SectionCard section={section('announcement')}>
            <label className="announcement-toggle">
              <input
                type="checkbox"
                checked={val('announcement_active') === 'true'}
                onChange={(e) => handleChange('announcement_active', e.target.checked ? 'true' : 'false')}
              />
              Show announcement bar
            </label>
            <CharCountField label="Message" k="announcement_message" max={120} />
            <Field label="Link (optional)" k="announcement_href" />
          </SectionCard>
        )}

        {inActiveTab('contact') && (
          <SectionCard section={section('contact')}>
            <Field label="Section Label" k="contact_label" placeholder="Get in Touch" />
            <Field label="Section Heading" k="contact_heading" placeholder="We'd Love to Hear From You" />
            <CharCountField label="Intro line" k="contact_text" max={200} placeholder={'Questions about an order, a fragrance, or a bulk enquiry — leave us a message and our team will get back to you.'} />
            <Field label="Form Button Label" k="contact_submit_label" placeholder="Send Message" />
            <CharCountField label="Quote Text" k="contact_quote_text" max={200} />
            <Field label="Quote Author" k="contact_quote_author" />
            <Field label="“Reach Us” Card Heading" k="contact_reach_heading" />
          </SectionCard>
        )}

        {inActiveTab('social') && (
          <SectionCard section={section('social')}>
            <p className="content-note">
              Shown as icons in the footer of every page and in its Follow Us panel, and given to search engines.
              Add a link to show a network; clear its link to hide it. The name under each link is shown in the Follow Us panel.
            </p>
            {SOCIAL_NETWORKS.map((n) => {
              const url = val(`social_${n.id}_url`).trim();
              const badUrl = url && !/^https?:\/\/\S+$/i.test(url);
              return (
                <div className="ws-row" key={n.id}>
                  <Field
                    label={`${n.label} link`}
                    k={`social_${n.id}_url`}
                    placeholder={n.example}
                    warning={badUrl ? 'Use the full address, starting with https:// — until then it stays hidden.' : undefined}
                  />
                  <Field label={`${n.label} name shown`} k={`social_${n.id}_handle`} placeholder={n.handleExample} />
                </div>
              );
            })}
          </SectionCard>
        )}

        {inActiveTab('footer') && (
          <SectionCard section={section('footer')}>
            <CharCountField label="Footer Note" k="footer_note" max={300} />
          </SectionCard>
        )}

        {/* ── Pages: the banner at the top of each storefront page ── */}
        {inActiveTab('page_shop') && (
          <SectionCard section={section('page_shop')}>
            <p className="content-note">Shown on the shop when no category or collection is picked. Categories and collections use their own name and description.</p>
            <Field label="Heading" k="shop_heading" placeholder="Discover the Art of Scent" />
            <CharCountField label="Intro line (optional)" k="shop_text" max={200} />
          </SectionCard>
        )}

        {inActiveTab('page_sale') && (
          <SectionCard section={section('page_sale')}>
            <Field label="Heading" k="sale_heading" placeholder="The TOCA Sale" />
            <CharCountField label="Intro line" k="sale_text" max={200} placeholder={'Exceptional fragrances at exceptional prices. Limited availability.'} />
          </SectionCard>
        )}

        {inActiveTab('page_discover') && (
          <SectionCard section={section('page_discover')}>
            <Field label="Label" k="discover_label" placeholder="Scent Discovery" />
            <Field label="Heading" k="discover_heading" placeholder="Find Your Signature Scent" />
            <CharCountField label="Intro line" k="discover_text" max={250} placeholder={"Answer four quick questions and we'll match you with the TOCA fragrances, candles and rituals that suit your taste."} />
          </SectionCard>
        )}

        {inActiveTab('page_guide') && (
          <SectionCard section={section('page_guide')}>
            <Field label="Eyebrow" k="guide_eyebrow" placeholder="The TOCA" />
            <Field label="Title" k="guide_title" placeholder="The Language of" />
            <Field label="Title (emphasis, in gold)" k="guide_title_em" placeholder="Scent" />
            <Field label="Subtitle" k="guide_subtitle" placeholder="A connoisseur's guide to choosing your signature fragrance" />
            <CharCountField label="Intro" k="guide_intro" max={400} placeholder={'Fragrance is the most intimate luxury. But with dozens of concentrations, scent families, and application rituals, it can be overwhelming. This guide distils everything you need to know — from the structure of a perfume to finding the one that becomes unmistakably yours.'} />
            <Field label="Button 1 Label (jumps to Concentrations)" k="guide_cta_1_label" placeholder="The Concentrations" />
            <Field label="Button 2 Label (jumps to Scent Families)" k="guide_cta_2_label" placeholder="Scent Families" />
          </SectionCard>
        )}

        {inActiveTab('page_journal') && (
          <SectionCard section={section('page_journal')}>
            <Field label="Label" k="journal_label" placeholder="The Scent Journal" />
            <Field label="Heading" k="journal_heading" placeholder="Stories, Guides & Discoveries" />
            <CharCountField label="Intro line" k="journal_text" max={300} placeholder={'Explore the art and science of fragrance with TOCA. From beginner guides to deep dives into scent families, this is your companion on the olfactory journey.'} />
            <MediaField
              label="Perfume Guide card image"
              k="journal_guide_image_url"
              imageOnly
              hint="Shown on the “The Ultimate Perfume Guide” card. Landscape photo, cropped to 16:9; 1600×900px or larger works well. Leave empty for the plain TOCA placeholder."
            />
            <MediaField
              label="Scent Quiz card image"
              k="journal_quiz_image_url"
              imageOnly
              hint="Shown on the “Find Your Signature Scent” card. Landscape photo, cropped to 16:9; 1600×900px or larger works well. Leave empty for the plain TOCA placeholder."
            />
          </SectionCard>
        )}

        {inActiveTab('page_track') && (
          <SectionCard section={section('page_track')}>
            <Field label="Heading" k="track_heading" placeholder="Track Your Shipment" />
            <CharCountField label="Intro line" k="track_text" max={200} placeholder={'Enter your tracking number to follow your luxury package from our hands to yours.'} />
          </SectionCard>
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        /* Mobile-first. Base styles target a narrow viewport; min-width
           queries promote to larger screens. The ws-* classes already carry
           the workspace chrome (hero, tabs, card, footer) from workspace.css. */

        .content-preview-action {
          display: flex;
          justify-content: stretch;
          margin-bottom: var(--sp-2, 8px);
        }
        .content-preview-action > * { flex: 1; justify-content: center; }

        .char-count {
          float: right;
          font-weight: 400;
          opacity: 0.7;
          text-transform: none;
          letter-spacing: normal;
        }
        .char-count--over { opacity: 1; color: var(--error); font-weight: 500; }

        /* Media tile — centered thumbnail + Replace button underneath.
           Preview aspect comes from the data-ratio attribute on the tile so
           each field matches the crop it fills on the storefront:
             data-ratio="hero"       -> 16:9 landscape (hero background)
             data-ratio="collection" -> 3:4 portrait  (collection card)
           object-fit: cover shows the admin exactly how the storefront
           will crop the uploaded media.

           FormField clones its single child and injects form-input, which
           has height: var(--tap) and padding — those would crush the tile
           to a 40px pill. .media-tile.form-input nulls them out. */
        .media-tile,
        .media-tile.form-input {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: var(--sp-2);
          width: 100%;
          max-width: 320px;
          margin: 0 auto;
          height: auto;
          padding: 0;
          border: 0;
          background: transparent;
          border-radius: 0;
        }
        .media-tile__preview {
          position: relative;
          width: 100%;
          aspect-ratio: 16 / 9;
          border: 1px solid var(--border-default);
          border-radius: var(--r);
          overflow: hidden;
          background: var(--bg-section);
        }
        .media-tile[data-ratio="collection"] .media-tile__preview { aspect-ratio: 3 / 4; }
        .media-tile[data-ratio="collection"] { max-width: 260px; }
        .media-tile__preview img,
        .media-tile__preview video {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .media-tile__empty {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 6px;
          color: var(--text-muted);
          font-size: 0.74rem;
          text-transform: uppercase;
          letter-spacing: 0.1em;
          opacity: 0.55;
        }
        .media-tile__remove {
          position: absolute;
          top: 8px;
          right: 8px;
          width: 32px;
          height: 32px;
          border-radius: 50%;
          background: rgba(0,0,0,0.65);
          color: #fff;
          border: 1px solid rgba(255,255,255,0.4);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background var(--t-fast, .18s) var(--ease, ease),
                      transform var(--t-fast, .18s) var(--ease, ease);
          z-index: 2;
          touch-action: manipulation;
        }
        .media-tile__remove:hover { background: var(--error); transform: scale(1.06); }
        .media-tile__remove:focus-visible {
          outline: none;
          box-shadow: 0 0 0 3px var(--y-glow, var(--color-border-focus));
        }
        .media-tile__upload {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: var(--sp-2);
          padding: 10px var(--sp-3);
          border: 1px dashed var(--border-default);
          border-radius: var(--r);
          font-size: 0.82rem;
          color: var(--text-muted);
          cursor: pointer;
          transition: border-color var(--t-fast, .18s), color var(--t-fast, .18s);
          min-height: 40px;
          box-sizing: border-box;
          background: transparent;
          text-align: center;
        }
        .media-tile__upload:hover { border-color: var(--y-base); color: var(--y-base); }
        .media-tile__upload.is-busy { opacity: 0.7; cursor: not-allowed; pointer-events: none; }
        .media-tile__upload input[type="file"] { display: none; }
        .media-tile__upload:has(input:focus-visible) {
          outline: none;
          box-shadow: 0 0 0 3px var(--y-glow, var(--color-border-focus));
        }

        .announcement-toggle {
          display: flex;
          align-items: center;
          gap: var(--sp-2);
          font-size: 0.9rem;
          color: var(--text-secondary);
          cursor: pointer;
          margin-bottom: var(--sp-4);
          min-height: 44px;
        }
        .announcement-toggle input {
          width: 20px;
          height: 20px;
          accent-color: var(--y-base);
          cursor: pointer;
        }

        /* Header tag for a section switched off on the storefront. */
        .content-hidden-pill {
          display: inline-flex; align-items: center;
          padding: 2px 10px; border-radius: 999px;
          border: 1px solid var(--border-default);
          font-size: 0.68rem; letter-spacing: 0.06em; text-transform: uppercase;
          color: var(--text-muted);
        }
        .content-note {
          margin: 0 0 var(--sp-4); font-size: 0.8rem; line-height: 1.5;
          color: var(--text-muted);
        }

        @keyframes spin { to { transform: rotate(360deg); } }
        .spin { animation: spin 1s linear infinite; }

        @media (min-width: 640px) {
          .content-preview-action { justify-content: flex-end; }
          .content-preview-action > * { flex: 0 0 auto; }
          .media-tile__remove { width: 28px; height: 28px; }
          .announcement-toggle input { width: 16px; height: 16px; }
        }

        /* On very wide cards (desktop with sidebar collapsed), the tile can
           grow slightly so collection images are legible without dominating. */
        @media (min-width: 1024px) {
          .media-tile { max-width: 360px; }
        }
      `}} />
    </div>
  );
}

export default Content;
