import { useEffect, useMemo, useState } from 'react';
import {
  BookOpenText, Type, FileText, Globe, Loader2, AlertCircle, Star,
  ShoppingBag, ArrowUp, ArrowDown, X, Plus, Link2, AlertTriangle,
} from 'lucide-react';
import { Drawer } from './Drawer';
import { FormField } from './FormField';
import { WorkspaceCard } from './WorkspaceCard';
import { ImageSlot } from './ImageSlot';
import { ProductCell, ProductPicker, FAMILY_SINGULAR } from './merchandising/shared';
import { journalApi } from '../services/api';
import { useMessaging } from '../context/MessagingContext';
import '../styles/merchandising.css';

// Matches the server's cap (MAX_FEATURED_PRODUCTS in routes/journal.js).
const MAX_FEATURED = 12;
const PRODUCT_LINK_RE = /product-detail\.html\?id=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

const describeProduct = (p) => FAMILY_SINGULAR[p.family] || p.category || '';
const notLive = (p) => (p.status && p.status !== 'ACTIVE' ? 'Not live: hidden on the storefront' : null);

const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');
const coverUrl = (name) => (name ? `${API_ORIGIN}/images/journal/${name}` : null);

const EMPTY = {
  title: '', tag: '', excerpt: '', bodyMarkdown: '', authorName: '',
  readMinutes: '', featured: false, displayOrder: '0', slug: '',
  metaTitle: '', metaDescription: '',
};

const fromArticle = (a) => ({
  title: a.title || '',
  tag: a.tag || '',
  excerpt: a.excerpt || '',
  bodyMarkdown: a.bodyMarkdown || '',
  authorName: a.authorName || '',
  readMinutes: a.readMinutes != null ? String(a.readMinutes) : '',
  featured: !!a.featured,
  displayOrder: String(a.displayOrder ?? 0),
  slug: a.slug || '',
  metaTitle: a.metaTitle || '',
  metaDescription: a.metaDescription || '',
});

/**
 * Create / edit a Scent Journal article. The body is authored in a small
 * Markdown subset; the server renders + sanitises it. The list only carries a
 * light projection, so on edit we fetch the full record (incl. body) here.
 *
 * Props: isOpen, onClose, article (null = new), onSaved(savedArticle),
 *        topics (the managed list of article types, in order)
 */
export function JournalArticleDrawer({ isOpen, onClose, article = null, onSaved, topics = [] }) {
  const { showMessage } = useMessaging();
  const isEdit = !!article;

  const [form, setForm] = useState(EMPTY);
  // Featured products, in order: [{ id, name, primaryImage, family, status }]
  const [featured, setFeatured] = useState([]);
  // False until an edited article's real list has loaded, so a failed load
  // can't save an empty list over it.
  const [featuredReady, setFeaturedReady] = useState(false);
  // Every product the editor can pick from (loaded once, on first open).
  const [options, setOptions] = useState(null);
  const [optionsError, setOptionsError] = useState(null);
  const [image, setImage] = useState({ file: null, existing: null });
  const [status, setStatus] = useState('DRAFT');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [collapsed, setCollapsed] = useState({});
  const toggle = (id) => setCollapsed((p) => ({ ...p, [id]: !p[id] }));

  // Hydrate on open. For edit, fetch the full article (body isn't in the list).
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setCollapsed({});
    if (article) {
      setForm(fromArticle(article));
      setFeatured([]);
      setFeaturedReady(false);
      setStatus(article.status || 'DRAFT');
      setImage({ file: null, existing: article.coverImage || null });
      setLoading(true);
      journalApi.get(article.id)
        .then((full) => {
          setForm(fromArticle(full));
          setFeatured(Array.isArray(full.featuredProducts) ? full.featuredProducts : []);
          setFeaturedReady(true);
          setStatus(full.status || 'DRAFT');
          setImage({ file: null, existing: full.coverImage || null });
        })
        .catch((err) => setError(err?.message || 'Could not load the article.'))
        .finally(() => setLoading(false));
    } else {
      setForm(EMPTY);
      setFeatured([]);
      setFeaturedReady(true);
      setStatus('DRAFT');
      setImage({ file: null, existing: null });
      setLoading(false);
    }
  }, [isOpen, article]);

  // Product options for the picker — fetched the first time the drawer opens.
  useEffect(() => {
    if (!isOpen || options) return;
    setOptionsError(null);
    journalApi.productOptions()
      .then((list) => setOptions(Array.isArray(list) ? list : []))
      .catch((err) => setOptionsError(err?.message || 'Could not load products.'));
  }, [isOpen, options]);

  const featuredIds = useMemo(() => new Set(featured.map((p) => p.id)), [featured]);
  const available = useMemo(
    () => (options || []).filter((p) => !featuredIds.has(p.id)),
    [options, featuredIds],
  );
  // Products the body links to (/product-detail.html?id=…) that aren't featured yet.
  const linkedToAdd = useMemo(() => {
    if (!options) return [];
    const byId = new Map(options.map((p) => [p.id, p]));
    const seen = new Set();
    const out = [];
    for (const m of form.bodyMarkdown.matchAll(PRODUCT_LINK_RE)) {
      const id = m[1].toLowerCase();
      if (seen.has(id) || featuredIds.has(id) || !byId.has(id)) continue;
      seen.add(id);
      out.push(byId.get(id));
    }
    return out;
  }, [form.bodyMarkdown, options, featuredIds]);

  const atMax = featured.length >= MAX_FEATURED;
  const addProduct = (p) => setFeatured((prev) => (prev.length >= MAX_FEATURED || prev.some((x) => x.id === p.id) ? prev : [...prev, p]));
  const addLinked = () => setFeatured((prev) => [...prev, ...linkedToAdd].slice(0, MAX_FEATURED));
  const removeProduct = (id) => setFeatured((prev) => prev.filter((p) => p.id !== id));
  const moveProduct = (index, delta) => setFeatured((prev) => {
    const to = index + delta;
    if (to < 0 || to >= prev.length) return prev;
    const next = prev.slice();
    [next[index], next[to]] = [next[to], next[index]];
    return next;
  });

  // The type dropdown: the managed list, plus the article's current type if it
  // has since left the list (so opening an old article never silently clears it).
  const typeOptions = useMemo(() => {
    const list = topics.map((t) => ({ value: t, label: t }));
    if (form.tag && !topics.includes(form.tag)) list.push({ value: form.tag, label: `${form.tag} (no longer in the list)` });
    return list;
  }, [topics, form.tag]);

  const previewUrl = useMemo(
    () => (image.file ? URL.createObjectURL(image.file) : coverUrl(image.existing)),
    [image],
  );
  useEffect(() => () => { if (previewUrl?.startsWith('blob:')) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const set$ = (key) => (e) => {
    const v = e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e;
    setForm((p) => ({ ...p, [key]: v }));
  };

  const wordCount = useMemo(
    () => form.bodyMarkdown.trim().split(/\s+/).filter(Boolean).length,
    [form.bodyMarkdown],
  );
  const estReadMins = Math.max(1, Math.round(wordCount / 200));

  const save = async (publish) => {
    if (!form.title.trim()) { setError('Give the article a title.'); return; }
    setSaving(true);
    setError(null);
    try {
      // publish === true  → PUBLISHED; publish === false → DRAFT;
      // publish === undefined → keep the current status (plain "Save changes").
      const nextStatus = publish === true ? 'PUBLISHED' : publish === false ? 'DRAFT' : status;
      const payload = {
        title: form.title.trim(),
        tag: form.tag,
        excerpt: form.excerpt,
        bodyMarkdown: form.bodyMarkdown,
        authorName: form.authorName,
        readMinutes: form.readMinutes === '' ? null : Number(form.readMinutes),
        featured: form.featured,
        displayOrder: Number(form.displayOrder) || 0,
        metaTitle: form.metaTitle,
        metaDescription: form.metaDescription,
        status: nextStatus,
      };
      if (featuredReady) payload.productIds = featured.map((p) => p.id);
      if (form.slug.trim()) payload.slug = form.slug.trim();

      let saved = isEdit ? await journalApi.update(article.id, payload) : await journalApi.create(payload);

      // Image: upload a new file, or clear a removed one. Those responses don't
      // carry the featured products, so keep them from the save above.
      if (image.file) saved = { ...saved, ...(await journalApi.uploadImage(saved.id, image.file)) };
      else if (isEdit && !image.existing && article.coverImage) saved = { ...saved, ...(await journalApi.removeImage(saved.id)) };

      const verb = saved.status === 'PUBLISHED' ? 'is live on the storefront' : 'is saved as a draft';
      showMessage('success', isEdit ? 'Article saved' : 'Article created', `"${saved.title}" ${verb}.`);
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(err?.message || 'Could not save the article.');
    } finally {
      setSaving(false);
    }
  };

  const isPublished = status === 'PUBLISHED';
  const footer = (
    <>
      <button type="button" className="btn" onClick={onClose} disabled={saving}>Cancel</button>
      <button
        type="button"
        className={`btn ${isPublished ? 'btn--primary' : ''}`}
        onClick={() => save(isPublished ? undefined : false)}
        disabled={saving || loading}
        style={{ marginLeft: 'auto' }}
      >
        {saving ? <><Loader2 size={14} className="spin" /> Saving…</> : (isPublished ? 'Save changes' : 'Save draft')}
      </button>
      {!isPublished && (
        <button type="button" className="btn btn--primary" onClick={() => save(true)} disabled={saving || loading}>
          Save &amp; publish
        </button>
      )}
    </>
  );

  return (
    <Drawer
      isOpen={isOpen}
      onClose={saving ? () => {} : onClose}
      eyebrow={isEdit ? 'Edit article' : 'New article'}
      title={isEdit ? (form.title || 'Edit article') : 'Write an article'}
      width={720}
      footer={footer}
    >
      <form id="journal-article-form" onSubmit={(e) => { e.preventDefault(); save(isPublished ? undefined : false); }} noValidate>
        {error && (
          <div className="ja-error" role="alert"><AlertCircle size={16} /> <span>{error}</span></div>
        )}
        {loading && (
          <p className="ja-muted" aria-live="polite"><Loader2 size={13} className="spin" aria-hidden="true" /> Loading the full article…</p>
        )}

        <div className="ws-stack">
          <WorkspaceCard id="ja-basics" icon={Type} title="Basics" subtitle="Title, type and summary"
            nested as="section" collapsed={!!collapsed.basics} onToggle={() => toggle('basics')}>
            <FormField label="Title" required id="ja-title">
              <input id="ja-title" type="text" value={form.title} onChange={set$('title')} maxLength={200} placeholder="e.g. How to Find Your Signature Scent" autoComplete="off" />
            </FormField>
            <div className="ws-row">
              <FormField label="Type" id="ja-tag" hint="Shown above the title and used by the journal's type filter. Edit the list with Article types on the journal page.">
                <select id="ja-tag" value={form.tag} onChange={set$('tag')}>
                  <option value="">No type</option>
                  {typeOptions.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </FormField>
              <FormField label="Author" id="ja-author" hint="Shown as the byline. Optional.">
                <input id="ja-author" type="text" value={form.authorName} onChange={set$('authorName')} maxLength={120} placeholder="The TOCA Atelier" />
              </FormField>
            </div>
            <FormField label="Excerpt" id="ja-excerpt" hint="One or two lines shown on the journal cards and in search results.">
              <textarea id="ja-excerpt" rows={2} value={form.excerpt} onChange={set$('excerpt')} maxLength={400} />
            </FormField>
            <div className="ja-image">
              <span className="form-field__label">Cover image</span>
              <ImageSlot
                label="Cover image"
                imageUrl={previewUrl}
                onUpload={(file) => setImage({ file, existing: null })}
                onRemove={() => setImage({ file: null, existing: null })}
                accept="image/png,image/jpeg,image/webp"
                aspectRatio="16 / 9"
                maxWidth="320px"
                uploading={saving}
              />
              <p className="ja-muted">Shown on the journal card and at the top of the article. Landscape (16:9) works best.</p>
            </div>
          </WorkspaceCard>

          <WorkspaceCard id="ja-body" icon={FileText} title="Article"
            subtitle={wordCount ? `${wordCount} word${wordCount === 1 ? '' : 's'} · about ${estReadMins} min read` : 'The body of the article'}
            nested as="section" collapsed={!!collapsed.body} onToggle={() => toggle('body')}>
            <FormField label="Body" id="ja-body-text"
              hint="Markdown: ## Heading · **bold** · *italic* · - bullet lists · > quote · [link](https://…) · ![caption](image-url). Leave a blank line between paragraphs.">
              <textarea id="ja-body-text" className="ja-body-text" rows={16} value={form.bodyMarkdown} onChange={set$('bodyMarkdown')}
                placeholder={'Write the article here.\n\n## A section heading\n\nA paragraph of the story. Make a word **stand out**, or add a [link](https://www.toca.co.za/shop.html).\n\n- A point\n- Another point'} />
            </FormField>
            <FormField label="Read time (minutes)" id="ja-read" hint="Leave blank to estimate from the length automatically.">
              <input id="ja-read" type="number" min="1" max="120" value={form.readMinutes} onChange={set$('readMinutes')} placeholder={String(estReadMins)} />
            </FormField>
          </WorkspaceCard>

          <WorkspaceCard id="ja-products" icon={ShoppingBag} title="Featured products"
            subtitle={featured.length
              ? `${featured.length} product${featured.length === 1 ? '' : 's'} · shown under the article and on each product's page`
              : "Shown under the article and on each product's page"}
            nested as="section" collapsed={!!collapsed.products} onToggle={() => toggle('products')}>
            {featured.length > 0 ? (
              <ol className="mx-list" aria-label="Featured products, in order">
                {featured.map((p, index) => {
                  const warning = notLive(p);
                  return (
                    <li key={p.id} className="mx-item">
                      <span className="mx-item__num" aria-hidden="true">{index + 1}</span>
                      <div className="mx-item__main">
                        <ProductCell product={p} meta={describeProduct(p)} />
                        {warning && (
                          <span className="mx-badge mx-badge--warn" style={{ marginTop: 6 }}>
                            <AlertTriangle size={11} aria-hidden="true" /> {warning}
                          </span>
                        )}
                      </div>
                      <div className="mx-item__controls">
                        <button type="button" className="btn btn--sm btn--outline mx-icon-btn" onClick={() => moveProduct(index, -1)} disabled={index === 0} aria-label={`Move ${p.name} up`}>
                          <ArrowUp size={14} />
                        </button>
                        <button type="button" className="btn btn--sm btn--outline mx-icon-btn" onClick={() => moveProduct(index, 1)} disabled={index === featured.length - 1} aria-label={`Move ${p.name} down`}>
                          <ArrowDown size={14} />
                        </button>
                        <button type="button" className="btn btn--sm btn--outline mx-icon-btn" onClick={() => removeProduct(p.id)} aria-label={`Remove ${p.name}`} title="Remove">
                          <X size={14} />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="ja-muted">No products yet. Featured products appear as "Featured in this story" under the article, and the article appears under "From the Journal" on each product's page.</p>
            )}

            {linkedToAdd.length > 0 && (
              <button type="button" className="btn btn--sm ja-linked" onClick={addLinked} disabled={atMax}>
                <Link2 size={14} aria-hidden="true" />
                {linkedToAdd.length === 1
                  ? `Add ${linkedToAdd[0].name}, linked in the article`
                  : MAX_FEATURED - featured.length < linkedToAdd.length
                    ? `Add ${MAX_FEATURED - featured.length} of the ${linkedToAdd.length} products linked in the article (limit ${MAX_FEATURED})`
                    : `Add the ${linkedToAdd.length} products linked in the article`}
              </button>
            )}

            <h4 className="mx-subhead ja-subhead">Add a product</h4>
            {optionsError ? (
              <p className="ja-muted" role="alert"><AlertCircle size={13} aria-hidden="true" /> {optionsError}</p>
            ) : !options ? (
              <p className="ja-muted"><Loader2 size={13} className="spin" aria-hidden="true" /> Loading products…</p>
            ) : (
              <ProductPicker
                id="ja-product-search"
                products={available}
                onPick={addProduct}
                actionLabel="Add"
                actionIcon={Plus}
                disabledReason={atMax ? `An article can feature up to ${MAX_FEATURED} products.` : null}
                describe={(p) => [describeProduct(p), notLive(p)].filter(Boolean).join(' · ')}
              />
            )}
          </WorkspaceCard>

          <WorkspaceCard id="ja-publishing" icon={BookOpenText} title="Placement"
            subtitle="Featuring and order in the journal"
            nested as="section" collapsed={!!collapsed.publishing} onToggle={() => toggle('publishing')}>
            <label className="ja-check">
              <input type="checkbox" checked={form.featured} onChange={set$('featured')} />
              <span><Star size={13} aria-hidden="true" /> Featured — shown first in the journal</span>
            </label>
            <FormField label="Display order" id="ja-order" hint="Lower numbers appear first (within featured, then the rest).">
              <input id="ja-order" type="number" min="0" max="9999" value={form.displayOrder} onChange={set$('displayOrder')} />
            </FormField>
            <p className="ja-muted">Use the Publish button to put a draft on the storefront. You can unpublish or archive from the article list.</p>
          </WorkspaceCard>

          <WorkspaceCard id="ja-seo" icon={Globe} title="Search engines & link"
            subtitle="Optional title, description and web address"
            nested as="section" collapsed={collapsed.seo ?? true} onToggle={() => setCollapsed((p) => ({ ...p, seo: !(p.seo ?? true) }))}>
            <FormField label={`SEO title (${form.metaTitle.length}/70)`} id="ja-meta-title" hint="Defaults to the article title.">
              <input id="ja-meta-title" type="text" value={form.metaTitle} onChange={set$('metaTitle')} maxLength={70} />
            </FormField>
            <FormField label={`SEO description (${form.metaDescription.length}/180)`} id="ja-meta-desc" hint="Defaults to the excerpt.">
              <textarea id="ja-meta-desc" rows={2} value={form.metaDescription} onChange={set$('metaDescription')} maxLength={180} />
            </FormField>
            <FormField label="Web address (slug)" id="ja-slug"
              hint={isEdit ? 'Changing this changes the article’s link. Leave as-is to keep existing links working.' : 'Leave blank to create one from the title.'}>
              <input id="ja-slug" type="text" value={form.slug} onChange={set$('slug')} maxLength={220} placeholder="find-your-signature-scent" />
            </FormField>
          </WorkspaceCard>
        </div>
      </form>

      <style dangerouslySetInnerHTML={{ __html: JA_DRAWER_CSS }} />
    </Drawer>
  );
}

const JA_DRAWER_CSS = `
  .ja-error { display: flex; gap: var(--sp-2); align-items: flex-start; padding: var(--sp-3); margin-bottom: var(--sp-4);
    border: 1px solid rgba(239, 68, 68, .4); background: rgba(239, 68, 68, .08); border-radius: var(--r); color: var(--text-primary); font-size: .86rem; }
  .ja-muted { color: var(--text-muted); font-size: .8rem; line-height: 1.5; margin: var(--sp-2) 0 0; display: flex; align-items: center; gap: 6px; }
  .ja-image { display: grid; gap: var(--sp-2); }
  .ja-check { display: flex; align-items: center; gap: var(--sp-3); min-height: 44px; cursor: pointer; font-size: .88rem; color: var(--text-secondary); }
  .ja-check span { display: inline-flex; align-items: center; gap: 6px; }
  .ja-check input { width: 18px; height: 18px; accent-color: var(--y-base); }
  .ja-linked { display: inline-flex; width: auto; max-width: 100%; margin-top: var(--sp-3); white-space: normal; text-align: left; }
  .ja-subhead { margin: var(--sp-4) 0 var(--sp-2); }
  .ja-body-text { font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: .85rem; line-height: 1.6; resize: vertical; min-height: 220px; }
`;

export default JournalArticleDrawer;
