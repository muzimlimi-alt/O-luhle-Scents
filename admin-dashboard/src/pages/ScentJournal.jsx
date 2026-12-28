import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpenText, Plus, RefreshCw, Pencil, Eye, EyeOff, Send, Archive, ArchiveRestore,
  Star, Clock, User, CalendarClock, Layers, FileEdit, CheckCircle2, AlertTriangle,
  Image as ImageIcon, Tag, Tags, ShoppingBag,
} from 'lucide-react';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { JournalArticleDrawer } from '../components/JournalArticleDrawer';
import { JournalTopicsDrawer } from '../components/JournalTopicsDrawer';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import { journalApi } from '../services/api';

const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');
const coverUrl = (name) => (name ? `${API_ORIGIN}/images/journal/${name}` : null);
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }) : null);
// Featured-product count: the save response carries the list, the article
// list carries a count.
const featuredCount = (a) => (Array.isArray(a.featuredProducts) ? a.featuredProducts.length : (a._count?.products || 0));

function headerStatus(a) {
  if (a.status === 'PUBLISHED') return { tone: 'success', label: 'Published', icon: <Eye size={12} /> };
  if (a.status === 'ARCHIVED') return { tone: 'neutral', label: 'Archived', icon: <Archive size={12} /> };
  return { tone: 'neutral', label: 'Draft', icon: <EyeOff size={12} /> };
}

export function ScentJournal() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission ? hasPermission('journal', 'write') : true;
  const canDelete = hasPermission ? hasPermission('journal', 'delete') : true;

  const [articles, setArticles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [search, setSearch] = useState('');
  const [featured, setFeatured] = useState('all');
  const [type, setType] = useState('all'); // 'all' | '__none' | a type name
  const [topics, setTopics] = useState([]);
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [editing, setEditing] = useState(null); // article object, or 'new'
  const [busyId, setBusyId] = useState(null);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [collapsed, setCollapsed] = useState({});
  const toggle = (id) => setCollapsed((p) => ({ ...p, [id]: !(p[id] ?? true) }));

  const counts = useMemo(() => ({
    all: articles.filter((a) => a.status !== 'ARCHIVED').length,
    published: articles.filter((a) => a.status === 'PUBLISHED').length,
    drafts: articles.filter((a) => a.status === 'DRAFT').length,
    archived: articles.filter((a) => a.status === 'ARCHIVED').length,
  }), [articles]);

  const TABS = useMemo(() => [
    { id: 'all', label: `All (${counts.all})`, icon: Layers },
    { id: 'published', label: `Published (${counts.published})`, icon: CheckCircle2 },
    { id: 'drafts', label: `Drafts (${counts.drafts})`, icon: FileEdit },
    { id: 'archived', label: `Archived (${counts.archived})`, icon: Archive },
  ], [counts]);
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, 'all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, t] = await Promise.all([
        journalApi.list(),
        journalApi.topics().catch(() => null), // the list still works without types
      ]);
      setArticles(Array.isArray(r) ? r : []);
      if (Array.isArray(t?.topics)) setTopics(t.topics);
      setLoadError(null);
    } catch (err) {
      setLoadError(err.message || 'Could not load the journal.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return articles.filter((a) => {
      if (activeTab === 'all' && a.status === 'ARCHIVED') return false;
      if (activeTab === 'published' && a.status !== 'PUBLISHED') return false;
      if (activeTab === 'drafts' && a.status !== 'DRAFT') return false;
      if (activeTab === 'archived' && a.status !== 'ARCHIVED') return false;
      if (featured === 'featured' && !a.featured) return false;
      if (featured === 'not' && a.featured) return false;
      if (type === '__none' && a.tag) return false;
      if (type !== 'all' && type !== '__none' && a.tag !== type) return false;
      if (!term) return true;
      return [a.title, a.tag, a.excerpt, a.authorName].some((t) => t && t.toLowerCase().includes(term));
    });
  }, [articles, activeTab, featured, type, search]);

  // Type filter options: the managed list, then any type an article still
  // carries that has left the list.
  const typeOptions = useMemo(() => {
    const names = [...topics];
    for (const a of articles) if (a.tag && !names.includes(a.tag)) names.push(a.tag);
    return [
      { value: 'all', label: 'All types' },
      ...names.map((n) => ({ value: n, label: n })),
      { value: '__none', label: 'No type' },
    ];
  }, [topics, articles]);

  const replace = (saved) => setArticles((prev) => {
    const at = prev.findIndex((a) => a.id === saved.id);
    return at >= 0 ? prev.map((a) => (a.id === saved.id ? { ...a, ...saved } : a)) : [saved, ...prev];
  });

  const changeStatus = async (article, status) => {
    setBusyId(article.id);
    try {
      const saved = await journalApi.update(article.id, { status });
      replace(saved);
      const words = {
        PUBLISHED: ['Published', 'It is now on the storefront.'],
        DRAFT: ['Unpublished', 'It is hidden from the storefront.'],
        ARCHIVED: ['Archived', 'It is hidden and can be restored any time.'],
      };
      showMessage('success', words[status][0], `"${article.title}": ${words[status][1]}`);
    } catch (err) {
      showMessage('error', 'Could not change status', err.message);
    } finally {
      setBusyId(null);
      setArchiveTarget(null);
    }
  };

  const newButton = canWrite && (
    <button type="button" className="btn btn--primary" onClick={() => setEditing('new')}>
      <Plus size={15} aria-hidden="true" /> New article
    </button>
  );

  return (
    <div className="ws-page ja-page">
      <WorkspaceHero icon={BookOpenText} eyebrow="Content & Marketing" title="The Scent Journal" sub="Editorial stories and fragrance guides for the storefront" />

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Article status" />

      <div className="ja-body">
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          onClear={() => setSearch('')}
          placeholder="Search titles, types or authors…"
          selects={[
            { value: type, onChange: setType, ariaLabel: 'Type filter', options: typeOptions },
            {
              value: featured, onChange: setFeatured, ariaLabel: 'Featured filter',
              options: [{ value: 'all', label: 'Featured and not' }, { value: 'featured', label: 'Featured only' }, { value: 'not', label: 'Not featured' }],
            },
          ]}
          rightSlot={(
            <div className="ja-toolbar">
              <button type="button" className="btn" onClick={load} disabled={loading} aria-label="Refresh articles">
                <RefreshCw size={15} className={loading ? 'spin' : ''} aria-hidden="true" /> <span className="ja-hide-sm">Refresh</span>
              </button>
              {canWrite && (
                <button type="button" className="btn" onClick={() => setTopicsOpen(true)}>
                  <Tags size={15} aria-hidden="true" /> Article types
                </button>
              )}
              {newButton}
            </div>
          )}
        />

        {loading && !articles.length ? (
          <LoadingState label="Loading the journal…" />
        ) : loadError ? (
          <EmptyState
            icon={<AlertTriangle size={36} style={{ color: 'var(--color-warning, #e0a43b)' }} />}
            title="The journal didn't load"
            description={loadError}
            action={<button type="button" className="btn" onClick={load}><RefreshCw size={14} /> Try again</button>}
          />
        ) : !articles.length ? (
          <EmptyState
            icon={<BookOpenText size={40} style={{ color: 'var(--y-base)' }} />}
            title="No articles yet"
            description="Write your first story or fragrance guide. Draft it privately, then publish it to the storefront when it's ready."
            action={newButton || undefined}
          />
        ) : !visible.length ? (
          <EmptyState
            icon={<BookOpenText size={36} style={{ color: 'var(--text-muted)' }} />}
            title="No articles match"
            description="Try another tab, search or filter."
          />
        ) : (
          <div className={`ws-stack ${loading ? 'ja-loading' : ''}`}>
            {visible.map((a) => {
              const st = headerStatus(a);
              const busy = busyId === a.id;
              const meta = [
                a.tag || null,
                a.authorName || null,
                a.readMinutes ? `${a.readMinutes} min read` : null,
                a.status === 'PUBLISHED' && a.publishedAt ? fmtDate(a.publishedAt) : null,
              ].filter(Boolean).join(' · ');
              return (
                <WorkspaceCard
                  key={a.id}
                  id={`journal-${a.id}`}
                  icon={BookOpenText}
                  title={a.title}
                  subtitle={meta || 'No tag yet'}
                  collapsed={collapsed[a.id] ?? true}
                  onToggle={() => toggle(a.id)}
                  headerRight={<StatusBadge tone={st.tone} icon={st.icon} label={st.label} />}
                  footer={
                    <div className="ja-actions">
                      {canWrite && (
                        <button type="button" className="btn btn--sm btn--primary" onClick={() => setEditing(a)} disabled={busy}>
                          <Pencil size={14} aria-hidden="true" /> Edit
                        </button>
                      )}
                      {canWrite && a.status === 'DRAFT' && (
                        <button type="button" className="btn btn--sm" onClick={() => changeStatus(a, 'PUBLISHED')} disabled={busy}>
                          <Send size={14} aria-hidden="true" /> Publish
                        </button>
                      )}
                      {canWrite && a.status === 'PUBLISHED' && (
                        <button type="button" className="btn btn--sm" onClick={() => changeStatus(a, 'DRAFT')} disabled={busy}>
                          <EyeOff size={14} aria-hidden="true" /> Unpublish
                        </button>
                      )}
                      {a.status === 'PUBLISHED' && (
                        <a className="btn btn--sm" href={`/journal-article.html?slug=${encodeURIComponent(a.slug)}`} target="_blank" rel="noopener noreferrer">
                          <Eye size={14} aria-hidden="true" /> View<span className="vh"> "{a.title}" on the storefront (opens in a new tab)</span>
                        </a>
                      )}
                      {canDelete && a.status !== 'ARCHIVED' && (
                        <button type="button" className="btn btn--sm" onClick={() => setArchiveTarget(a)} disabled={busy}>
                          <Archive size={14} aria-hidden="true" /> Archive
                        </button>
                      )}
                      {canWrite && a.status === 'ARCHIVED' && (
                        <button type="button" className="btn btn--sm" onClick={() => changeStatus(a, 'DRAFT')} disabled={busy}>
                          <ArchiveRestore size={14} aria-hidden="true" /> Restore as draft
                        </button>
                      )}
                    </div>
                  }
                >
                  <div className="ja-layout">
                    <div className="ja-visual">
                      <div className="ja-image-frame">
                        {a.coverImage
                          ? <img src={coverUrl(a.coverImage)} alt={a.title} loading="lazy" />
                          : <div className="ja-image-placeholder"><ImageIcon size={30} style={{ opacity: 0.3 }} aria-hidden="true" /></div>}
                      </div>
                    </div>
                    <div className="ja-details">
                      {a.excerpt
                        ? <p className="ja-excerpt">{a.excerpt}</p>
                        : <p className="ja-excerpt ja-excerpt--empty">No excerpt yet — add one so the card and search results read well.</p>}
                      <div className="ja-meta">
                        {a.tag && <span className="ja-meta-item"><Tag size={12} aria-hidden="true" /> {a.tag}</span>}
                        {a.authorName && <span className="ja-meta-item"><User size={12} aria-hidden="true" /> {a.authorName}</span>}
                        {a.readMinutes && <span className="ja-meta-item"><Clock size={12} aria-hidden="true" /> {a.readMinutes} min read</span>}
                        {a.featured && <span className="ja-meta-item ja-meta-item--gold"><Star size={12} aria-hidden="true" /> Featured</span>}
                        {featuredCount(a) > 0 && (
                          <span className="ja-meta-item"><ShoppingBag size={12} aria-hidden="true" /> {featuredCount(a)} featured product{featuredCount(a) === 1 ? '' : 's'}</span>
                        )}
                        {a.status === 'PUBLISHED' && a.publishedAt && <span className="ja-meta-item"><CalendarClock size={12} aria-hidden="true" /> Published {fmtDate(a.publishedAt)}</span>}
                        <span className="ja-meta-item ja-meta-item--muted">/{a.slug}</span>
                      </div>
                    </div>
                  </div>
                </WorkspaceCard>
              );
            })}
          </div>
        )}
      </div>

      <JournalArticleDrawer
        isOpen={!!editing}
        article={editing === 'new' ? null : editing}
        onClose={() => setEditing(null)}
        onSaved={replace}
        topics={topics}
      />

      <JournalTopicsDrawer
        isOpen={topicsOpen}
        onClose={() => setTopicsOpen(false)}
        topics={topics}
        articles={articles}
        onSaved={(next) => { setTopics(next); load(); }}
      />

      <ConfirmDelete
        isOpen={!!archiveTarget}
        title={`Archive "${archiveTarget?.title}"?`}
        body={<p>It comes off the storefront and out of this list. You can restore it from the Archived tab at any time.</p>}
        confirmLabel="Archive"
        destructive={false}
        busy={busyId === archiveTarget?.id}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => changeStatus(archiveTarget, 'ARCHIVED')}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .ja-body { padding: var(--sp-4) 0 var(--sp-6); display: grid; gap: var(--sp-4); }
        .ja-toolbar { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
        .ja-hide-sm { display: none; }
        .ja-loading { opacity: .5; pointer-events: none; }
        .ja-actions { display: flex; gap: var(--sp-3, 12px); flex-wrap: wrap; }

        .ja-layout { display: flex; flex-direction: column; gap: var(--sp-4); }
        .ja-visual { flex-shrink: 0; }
        .ja-image-frame {
          width: 100%; max-width: 320px; aspect-ratio: 16 / 9;
          border-radius: var(--r, 8px); overflow: hidden;
          background: var(--bg-elevated); border: 1px solid var(--border-default);
        }
        .ja-image-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .ja-image-placeholder { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; color: var(--text-muted); }

        .ja-details { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-3); }
        .ja-excerpt { margin: 0; font-size: .88rem; color: var(--text-secondary); line-height: 1.6; }
        .ja-excerpt--empty { color: var(--text-muted); font-style: italic; }
        .ja-meta { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-3); }
        .ja-meta-item { display: inline-flex; align-items: center; gap: 5px; font-size: .74rem; color: var(--text-muted); }
        .ja-meta-item--gold { color: var(--y-base); }
        .ja-meta-item--muted { color: var(--text-muted); opacity: .75; font-family: var(--font-mono, monospace); }

        @media (min-width: 640px) {
          .ja-hide-sm { display: inline; }
          .ja-layout { flex-direction: row; gap: var(--sp-5); align-items: flex-start; }
          .ja-visual { width: 240px; }
        }
      `}} />
    </div>
  );
}

export default ScentJournal;
