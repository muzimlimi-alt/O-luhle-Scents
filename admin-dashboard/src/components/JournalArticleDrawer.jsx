import { useEffect, useMemo, useState } from 'react';
import {
  BookOpenText, Type, FileText, Globe, Loader2, AlertCircle, Star,
} from 'lucide-react';
import { Drawer } from './Drawer';
import { FormField } from './FormField';
import { WorkspaceCard } from './WorkspaceCard';
import { ImageSlot } from './ImageSlot';
import { journalApi } from '../services/api';
import { useMessaging } from '../context/MessagingContext';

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
 * Props: isOpen, onClose, article (null = new), onSaved(savedArticle)
 */
export function JournalArticleDrawer({ isOpen, onClose, article = null, onSaved }) {
  const { showMessage } = useMessaging();
  const isEdit = !!article;

  const [form, setForm] = useState(EMPTY);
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
      setStatus(article.status || 'DRAFT');
      setImage({ file: null, existing: article.coverImage || null });
      setLoading(true);
      journalApi.get(article.id)
        .then((full) => {
          setForm(fromArticle(full));
          setStatus(full.status || 'DRAFT');
          setImage({ file: null, existing: full.coverImage || null });
        })
        .catch((err) => setError(err?.message || 'Could not load the article.'))
        .finally(() => setLoading(false));
    } else {
      setForm(EMPTY);
      setStatus('DRAFT');
      setImage({ file: null, existing: null });
      setLoading(false);
    }
  }, [isOpen, article]);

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
      if (form.slug.trim()) payload.slug = form.slug.trim();

      let saved = isEdit ? await journalApi.update(article.id, payload) : await journalApi.create(payload);

      // Image: upload a new file, or clear a removed one.
      if (image.file) saved = await journalApi.uploadImage(saved.id, image.file);
      else if (isEdit && !image.existing && article.coverImage) saved = await journalApi.removeImage(saved.id);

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
          <WorkspaceCard id="ja-basics" icon={Type} title="Basics" subtitle="Title, tag and summary"
            nested as="section" collapsed={!!collapsed.basics} onToggle={() => toggle('basics')}>
            <FormField label="Title" required id="ja-title">
              <input id="ja-title" type="text" value={form.title} onChange={set$('title')} maxLength={200} placeholder="e.g. How to Find Your Signature Scent" autoComplete="off" />
            </FormField>
            <div className="ws-row">
              <FormField label="Tag" id="ja-tag" hint="Small label above the title, e.g. Fragrance 101">
                <input id="ja-tag" type="text" value={form.tag} onChange={set$('tag')} maxLength={60} />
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
  .ja-body-text { font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: .85rem; line-height: 1.6; resize: vertical; min-height: 220px; }
`;

export default JournalArticleDrawer;
