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
  {
    id: 'features',
    title: 'Features Strip',
    icon: Layers,
    keys: [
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
    keys: [
      'collections_label', 'collections_heading',
      'collection_1_name', 'collection_1_price_hint', 'collection_1_image_url',
      'collection_2_name', 'collection_2_price_hint', 'collection_2_image_url',
      'collection_3_name', 'collection_3_price_hint', 'collection_3_image_url',
    ],
  },
  {
    id: 'featured',
    title: 'Homepage Products',
    icon: Star,
    keys: ['gifts_heading', 'featured_heading', 'new_arrivals_heading'],
  },
  {
    id: 'story',
    title: 'Brand Story',
    icon: BookOpen,
    keys: [
      'story_label', 'story_heading', 'story_body',
      'story_cta_1_label', 'story_cta_1_href',
      'story_cta_2_label', 'story_cta_2_href',
    ],
  },
  {
    id: 'newsletter',
    title: 'Newsletter',
    icon: Mail,
    keys: [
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
    title: 'Contact — Side Panel Cards',
    icon: MessageCircle,
    keys: ['contact_quote_text', 'contact_quote_author', 'contact_reach_heading'],
  },
  {
    id: 'footer',
    title: 'Footer',
    icon: AlignCenter,
    keys: ['footer_note'],
  },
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
  { id: 'storefront', label: 'Storefront', icon: Home,        sectionIds: ['hero', 'features', 'collections', 'featured', 'story'] },
  { id: 'growth',     label: 'Growth',     icon: TrendingUp,  sectionIds: ['newsletter', 'announcement'] },
  { id: 'footprint',  label: 'Footprint',  icon: MapPin,      sectionIds: ['contact', 'footer'] },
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

  const CharCountField = ({ label, k, max, warning }) => (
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
      <textarea rows="3" value={val(k)} onChange={(e) => handleChange(k, e.target.value)} />
    </FormField>
  );

  const isVideoUrl = (url) => /\.(mp4|webm|mov)(\?.*)?$/i.test(url || '');

  const MediaField = ({ label, k, hint, ratio = 'hero' }) => {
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
            <span>{isUploading ? 'Uploading…' : current ? 'Replace' : 'Upload image or video'}</span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,video/mp4,video/webm,video/quicktime"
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
    return (
      <WorkspaceCard
        id={section.id}
        bodyIdPrefix="content-body"
        icon={section.icon}
        title={section.title}
        collapsed={isCollapsed(section.id)}
        onToggle={() => toggleCollapsed(section.id)}
        headerRight={isDirty ? <WorkspaceDirtyBadge /> : null}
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

        {inActiveTab('featured') && (
          <SectionCard section={section('featured')}>
            <Field label="Gifts heading" k="gifts_heading" placeholder="Gifted by TOCA" />
            <Field label="Favourites heading (shown instead while fewer than 3 gifts are live)" k="featured_heading" placeholder="Discover Our Favourites" />
            <Field label="New Arrivals heading (section only shows while something is new)" k="new_arrivals_heading" placeholder="New Arrivals" />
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
            <CharCountField label="Quote Text" k="contact_quote_text" max={200} />
            <Field label="Quote Author" k="contact_quote_author" />
            <Field label="“Reach Us” Card Heading" k="contact_reach_heading" />
          </SectionCard>
        )}

        {inActiveTab('footer') && (
          <SectionCard section={section('footer')}>
            <CharCountField label="Footer Note" k="footer_note" max={300} />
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
