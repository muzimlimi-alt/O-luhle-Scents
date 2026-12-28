import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  FileText,
  Plus,
  Eye,
  ChevronRight,
  History,
  Save,
  Loader2,
  ShieldCheck,
  ShoppingBag,
  Scale,
  FileWarning,
  Trash2,
  ArrowUp,
  ArrowDown,
  CornerDownRight,
  RotateCcw,
  Search,
} from 'lucide-react';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { RichTextEditor } from '../components/RichTextEditor';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useHashTab } from '../hooks/useHashTab';
import { policiesApi } from '../services/api';
import { useMessaging } from '../context/MessagingContext';
import { ConfirmDelete } from '../components/ConfirmDelete';

// ── Constants ─────────────────────────────────────────────────────────────────

const STATUS_FLOW = {
  DRAFT: ['PENDING_REVIEW', 'ARCHIVED'],
  PENDING_REVIEW: ['APPROVED', 'DRAFT', 'ARCHIVED'],
  APPROVED: ['PUBLISHED', 'DRAFT', 'ARCHIVED'],
  PUBLISHED: ['ARCHIVED'],
  ARCHIVED: ['DRAFT'],
};
const STATUS_LABELS = {
  DRAFT: 'Draft',
  PENDING_REVIEW: 'Pending Review',
  APPROVED: 'Approved',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
};
const STATUS_COLORS = {
  DRAFT: 'neutral',
  PENDING_REVIEW: 'warning',
  APPROVED: 'info',
  PUBLISHED: 'success',
  ARCHIVED: 'neutral',
};

// Tabs mirror the Settings page shape: id, label, icon, hash-synced.
const TABS = [
  { id: 'customer', label: 'Customer Rights', icon: ShieldCheck },
  { id: 'commerce', label: 'Commerce', icon: ShoppingBag },
  { id: 'legal', label: 'Legal', icon: Scale },
  { id: 'compliance', label: 'POPIA & Compliance', icon: FileWarning },
  { id: 'history', label: 'Version History', icon: History },
];

// Slug → category mapping. New policies default to 'legal' until the admin
// gives them a slug that matches one of the keyword rules below. A persistent
// category column on LegalPolicy is a later follow-up — v1 stays schema-free.
function categoryForSlug(slug) {
  const s = (slug || '').toLowerCase();
  if (/popia|compliance|consent/.test(s)) return 'compliance';
  if (/privacy|cookie/.test(s)) return 'customer';
  if (/return|refund|shipping|delivery|exchange/.test(s)) return 'commerce';
  return 'legal';
}

// Section toolbar — intentionally minimal. Headings are structure (the
// Section.heading field), so no h* button. No fonts/sizes/colors so pasted
// Word content can't skew the uniform look of policy bodies.
const SECTION_TOOLBAR = [
  ['bold', 'italic', 'underline'],
  [{ list: 'ordered' }, { list: 'bullet' }],
  ['link', 'blockquote'],
];
const SECTION_FORMATS = ['bold', 'italic', 'underline', 'list', 'bullet', 'link', 'blockquote'];

const MAX_DEPTH = 3;
const MAX_CHILDREN = 10;

// ── Section tree helpers ──────────────────────────────────────────────────────

const genId = () => 'sec_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

function cloneSections(sections) {
  return JSON.parse(JSON.stringify(sections || []));
}

function emptySection(heading = '') {
  return { id: genId(), heading, bodyHtml: '', children: [] };
}

// Walks the tree and emits a flat [{ id, number, depth, heading, childCount }]
// list for the outline. The dotted number is the admin's north star — it's
// how they refer to sections when discussing changes and is the anchor id on
// the public page.
function computeNumbering(sections, depth = 1, prefix = '') {
  const out = [];
  sections.forEach((s, i) => {
    const number = prefix ? `${prefix}.${i + 1}` : `${i + 1}`;
    out.push({ id: s.id, number, depth, heading: s.heading, childCount: s.children?.length || 0 });
    if (s.children?.length) out.push(...computeNumbering(s.children, depth + 1, number));
  });
  return out;
}

function findSection(sections, id) {
  for (const s of sections) {
    if (s.id === id) return s;
    const inChild = findSection(s.children || [], id);
    if (inChild) return inChild;
  }
  return null;
}

function updateSectionById(sections, id, mutator) {
  return sections.map((s) => {
    if (s.id === id) return mutator({ ...s, children: s.children || [] });
    return { ...s, children: updateSectionById(s.children || [], id, mutator) };
  });
}

function removeSectionById(sections, id) {
  return sections
    .filter((s) => s.id !== id)
    .map((s) => ({ ...s, children: removeSectionById(s.children || [], id) }));
}

// Finds the direct parent array that holds the section with the given id, plus
// the index within it. Returns { parentArray, index } or null. Used by move
// operations so we can swap siblings in place.
function findParentArrayAndIndex(sections, id, parentArray = null) {
  for (let i = 0; i < sections.length; i++) {
    if (sections[i].id === id) return { parentArray: parentArray ?? sections, index: i };
    const found = findParentArrayAndIndex(sections[i].children || [], id, sections[i].children);
    if (found) return found;
  }
  return null;
}

function depthOf(sections, id, currentDepth = 1) {
  for (const s of sections) {
    if (s.id === id) return currentDepth;
    const d = depthOf(s.children || [], id, currentDepth + 1);
    if (d !== -1) return d;
  }
  return -1;
}

// One-shot migration: when a legacy policy (only `content` HTML, no sectionsJson)
// is opened in the new editor, split its HTML on <h2>/<h3> boundaries so the
// admin sees a reasonable starting outline instead of an empty tree. H3s
// become children of the preceding H2; anything before the first H2 goes into
// a "Preamble" root section.
function parseHtmlToSections(html) {
  if (!html || typeof html !== 'string') return [emptySection('Introduction')];
  if (typeof window === 'undefined' || !window.DOMParser) return [emptySection('Introduction')];
  const doc = new window.DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstChild;
  if (!root) return [emptySection('Introduction')];

  const sections = [];
  let current = null;
  let preamble = [];

  Array.from(root.childNodes).forEach((node) => {
    if (node.nodeType !== 1) return;
    const tag = node.tagName?.toLowerCase();
    if (tag === 'h2') {
      current = { id: genId(), heading: node.textContent.trim() || 'Untitled', bodyHtml: '', children: [] };
      sections.push(current);
    } else if (tag === 'h3' && current) {
      current.children.push({
        id: genId(),
        heading: node.textContent.trim() || 'Untitled',
        bodyHtml: '',
        children: [],
      });
    } else {
      const target = current
        ? (current.children.length ? current.children[current.children.length - 1] : current)
        : null;
      if (target) target.bodyHtml += node.outerHTML || '';
      else preamble.push(node.outerHTML || '');
    }
  });

  if (preamble.length) {
    sections.unshift({
      id: genId(),
      heading: 'Introduction',
      bodyHtml: preamble.join(''),
      children: [],
    });
  }
  return sections.length ? sections : [emptySection('Introduction')];
}

// ── Reusable nested ws-card wrapper ───────────────────────────────────────────

// Thin shim around WorkspaceCard: WsCard is the LegalPolicies-local
// name for a nested sub-card (SEO / Publishing / Version history inside
// a policy card). Delegates everything to the shared primitive so the
// nested cards share behaviour with Settings' top-level cards.
function WsCard({ id, icon, title, collapsed, onToggle, badge, footer, children, variant = '' }) {
  return (
    <WorkspaceCard
      id={id}
      bodyIdPrefix="lp-body"
      icon={icon}
      title={title}
      collapsed={collapsed}
      onToggle={onToggle}
      headerRight={badge}
      footer={footer}
      nested
      className={variant}
    >
      {children}
    </WorkspaceCard>
  );
}

// ── Sections editor ───────────────────────────────────────────────────────────

function PolicySectionsEditor({ sections, onChange }) {
  const outline = useMemo(() => computeNumbering(sections), [sections]);
  const [selectedId, setSelectedId] = useState(() => outline[0]?.id || null);

  // Keep selectedId valid when sections change beneath us (delete, restore).
  useEffect(() => {
    if (!outline.find((o) => o.id === selectedId)) {
      setSelectedId(outline[0]?.id || null);
    }
  }, [outline, selectedId]);

  const selected = selectedId ? findSection(sections, selectedId) : null;
  const selectedMeta = selectedId ? outline.find((o) => o.id === selectedId) : null;
  const [error, setError] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const clearErrorSoon = () => {
    if (!error) return;
    setTimeout(() => setError(null), 3000);
  };

  const addRootSection = () => {
    if (sections.length >= MAX_CHILDREN) {
      setError(`Maximum ${MAX_CHILDREN} top-level sections.`);
      clearErrorSoon();
      return;
    }
    const s = emptySection('New section');
    onChange([...sections, s]);
    setSelectedId(s.id);
  };

  const addChildSection = (parentId) => {
    const parentDepth = depthOf(sections, parentId);
    if (parentDepth >= MAX_DEPTH) {
      setError(`Maximum nesting depth is ${MAX_DEPTH} levels.`);
      clearErrorSoon();
      return;
    }
    const parent = findSection(sections, parentId);
    if ((parent?.children?.length || 0) >= MAX_CHILDREN) {
      setError(`Maximum ${MAX_CHILDREN} subsections per section.`);
      clearErrorSoon();
      return;
    }
    const child = emptySection('New subsection');
    onChange(updateSectionById(sections, parentId, (s) => ({ ...s, children: [...s.children, child] })));
    setSelectedId(child.id);
  };

  const deleteSection = (id) => {
    const target = findSection(sections, id);
    if (target?.children?.length) {
      setConfirmDeleteId(id);
      return;
    }
    onChange(removeSectionById(sections, id));
  };
  const doDeleteSection = () => {
    if (confirmDeleteId) {
      onChange(removeSectionById(sections, confirmDeleteId));
      setConfirmDeleteId(null);
    }
  };

  const moveSection = (id, direction) => {
    const loc = findParentArrayAndIndex(sections, id);
    if (!loc) return;
    const { parentArray, index } = loc;
    const swap = direction === 'up' ? index - 1 : index + 1;
    if (swap < 0 || swap >= parentArray.length) return;
    const next = cloneSections(sections);
    const nextLoc = findParentArrayAndIndex(next, id);
    const arr = nextLoc.parentArray;
    [arr[index], arr[swap]] = [arr[swap], arr[index]];
    onChange(next);
  };

  const updateSelected = (patch) => {
    if (!selectedId) return;
    onChange(updateSectionById(sections, selectedId, (s) => ({ ...s, ...patch })));
  };

  if (!outline.length) {
    return (
      <div className="lp-sections">
        <EmptyState
          icon={<FileText size={28} />}
          title="No sections yet"
          description="Add your first section to begin writing this policy."
          action={<button className="btn btn--primary btn--sm" onClick={addRootSection} type="button"><Plus size={14} /> Add section</button>}
        />
      </div>
    );
  }

  return (
    <div className="lp-sections">
      <aside className="lp-sections__outline" aria-label="Section outline">
        <div className="lp-sections__outline-head">
          <span>Outline</span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={addRootSection} title="Add top-level section">
            <Plus size={14} />
          </button>
        </div>
        <ol className="lp-sections__list">
          {outline.map((o) => (
            <li
              key={o.id}
              className={`lp-sections__row lp-sections__row--d${o.depth}${o.id === selectedId ? ' lp-sections__row--active' : ''}`}
            >
              <button
                type="button"
                className="lp-sections__row-main"
                onClick={() => setSelectedId(o.id)}
                title={o.heading}
              >
                <span className="lp-sections__num">{o.number}</span>
                <span className="lp-sections__heading">{o.heading || 'Untitled'}</span>
              </button>
              <span className="lp-sections__row-actions">
                <button type="button" className="icon-btn" onClick={() => moveSection(o.id, 'up')} title="Move up" aria-label="Move up">
                  <ArrowUp size={12} />
                </button>
                <button type="button" className="icon-btn" onClick={() => moveSection(o.id, 'down')} title="Move down" aria-label="Move down">
                  <ArrowDown size={12} />
                </button>
                {o.depth < MAX_DEPTH && (
                  <button type="button" className="icon-btn" onClick={() => addChildSection(o.id)} title="Add subsection" aria-label="Add subsection">
                    <CornerDownRight size={12} />
                  </button>
                )}
                <button type="button" className="icon-btn icon-btn--danger" onClick={() => deleteSection(o.id)} title="Delete section" aria-label="Delete section">
                  <Trash2 size={12} />
                </button>
              </span>
            </li>
          ))}
        </ol>
        {error && <p className="lp-sections__error" role="alert">{error}</p>}
      </aside>
      <div className="lp-sections__detail">
        {selected ? (
          <>
            <div className="lp-sections__crumbs" aria-live="polite">
              <span className="lp-sections__crumb-num">{selectedMeta?.number}</span>
              <span className="lp-sections__crumb-title">{selected.heading || 'Untitled'}</span>
            </div>
            <FormField label="Section heading" hint="Plain text, up to 200 characters. The number is added automatically.">
              <input
                type="text"
                className="form-input"
                value={selected.heading}
                maxLength={200}
                onChange={(e) => updateSelected({ heading: e.target.value })}
                placeholder="e.g. What information we collect"
              />
            </FormField>
            <FormField label="Section body" hint="Use the toolbar for emphasis, lists, and links. No fonts, sizes, or headings — those are standardised.">
              <RichTextEditor
                value={selected.bodyHtml}
                onChange={(html) => updateSelected({ bodyHtml: html })}
                toolbar={SECTION_TOOLBAR}
                formats={SECTION_FORMATS}
                placeholder="Write the content for this section…"
                minHeight={120}
              />
            </FormField>
          </>
        ) : (
          <p className="lp-sections__empty">Select a section from the outline to edit it.</p>
        )}
      </div>

      <ConfirmDelete
        isOpen={!!confirmDeleteId}
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={doDeleteSection}
        title="Delete Section"
        body="This section has subsections. Delete it and all its subsections?"
        confirmLabel="Delete All"
      />
    </div>
  );
}

// ── Status transition row ─────────────────────────────────────────────────────

function StatusTransitionRow({ currentStatus, onApply, saving }) {
  const [next, setNext] = useState('');
  const options = STATUS_FLOW[currentStatus] || [];
  return (
    <div className="lp-status">
      <span className="lp-status__label">Transition status</span>
      <div className="lp-status__controls">
        <select
          className="form-input"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          disabled={!options.length || saving}
        >
          <option value="">{options.length ? 'Change status to…' : 'No transitions available'}</option>
          {options.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <button
          type="button"
          className="btn btn--primary btn--sm"
          disabled={!next || saving}
          onClick={async () => {
            await onApply(next);
            setNext('');
          }}
        >
          {saving ? <Loader2 size={14} className="spin" /> : 'Apply'}
        </button>
      </div>
    </div>
  );
}

// ── Version history (per-policy, nested in PolicyCard) ───────────────────────

function PerPolicyVersionHistory({ policyId, currentVersion, onRestored }) {
  const { showMessage } = useMessaging();
  const [versions, setVersions] = useState(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(null);
  const [confirmRestore, setConfirmRestore] = useState(null);

  const fetchVersions = useCallback(async () => {
    setLoading(true);
    try {
      const data = await policiesApi.getVersions(policyId);
      setVersions(data);
    } catch {
      showMessage('error', 'Could not load version history.');
    } finally {
      setLoading(false);
    }
  }, [policyId, showMessage]);

  useEffect(() => { fetchVersions(); }, [fetchVersions]);

  const restore = (versionId, versionNumber) => {
    setConfirmRestore({ versionId, versionNumber });
  };
  const doRestore = async () => {
    if (!confirmRestore) return;
    const { versionId, versionNumber } = confirmRestore;
    setConfirmRestore(null);
    setRestoring(versionId);
    try {
      await policiesApi.restoreVersion(policyId, versionId);
      showMessage('success', `Restored from version ${versionNumber}.`);
      await fetchVersions();
      onRestored?.();
    } catch {
      showMessage('error', 'Restore failed.');
    } finally {
      setRestoring(null);
    }
  };

  if (loading && !versions) return <LoadingState message="Loading versions…" />;
  if (!versions?.length) return <p className="lp-muted">No earlier versions.</p>;

  return (
    <ul className="lp-versions">
      {versions.map((v) => (
        <li key={v.id} className="lp-versions__row">
          <div className="lp-versions__meta">
            <strong>v{v.version}</strong>
            <span className="lp-versions__date">{new Date(v.createdAt).toLocaleString('en-ZA')}</span>
            {v.changeNotes && <span className="lp-versions__notes">— {v.changeNotes}</span>}
          </div>
          {v.version !== currentVersion && (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={restoring === v.id}
              onClick={() => restore(v.id, v.version)}
            >
              {restoring === v.id ? <Loader2 size={14} className="spin" /> : <RotateCcw size={14} />}
              <span>Restore</span>
            </button>
          )}
        </li>
      ))}

      <ConfirmDelete
        isOpen={!!confirmRestore}
        onCancel={() => setConfirmRestore(null)}
        onConfirm={doRestore}
        title="Restore Version"
        body={confirmRestore ? `Restore from version ${confirmRestore.versionNumber}? A new version will be created.` : ''}
        confirmLabel="Restore"
        destructive={false}
      />
    </ul>
  );
}

// ── Policy card (expandable, inline editor) ───────────────────────────────────

function emptyForm() {
  return {
    title: '',
    slug: '',
    summary: '',
    effectiveDate: '',
    metaTitle: '',
    metaDescription: '',
    changeNotes: '',
  };
}

function snapshotForBaseline(form, sections) {
  return JSON.stringify({ form, sections });
}

function PolicyCard({ policy, collapsed, onToggle, onPolicyChanged, onDirtyChange }) {
  const { showMessage } = useMessaging();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [sections, setSections] = useState([]);
  const [baseline, setBaseline] = useState('');
  const [subs, setSubs] = useState(() => new Set(['seo', 'publishing', 'history']));

  const currentSnapshot = useMemo(() => snapshotForBaseline(form, sections), [form, sections]);
  const dirty = loaded && currentSnapshot !== baseline;

  useEffect(() => { onDirtyChange?.(policy.id, dirty); }, [dirty, policy.id, onDirtyChange]);

  // Lazy-load full policy details on first expand so the list screen stays
  // fast when there are many policies. Uses sectionsJson when available;
  // otherwise parses the legacy HTML blob into sections for editing.
  // Deps are intentionally minimal — `loading` would trigger the cleanup to
  // cancel the in-flight fetch; `showMessage` isn't memoised in context so
  // would thrash the effect on every re-render.
  const showMessageRef = useRef(showMessage);
  useEffect(() => { showMessageRef.current = showMessage; }, [showMessage]);
  useEffect(() => {
    if (collapsed || loaded) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const full = await policiesApi.get(policy.id);
        if (cancelled) return;
        const parsedSections = full.sectionsJson
          ? JSON.parse(full.sectionsJson)
          : parseHtmlToSections(full.content);
        const nextForm = {
          title: full.title || '',
          slug: full.slug || '',
          summary: full.summary || '',
          effectiveDate: full.effectiveDate ? full.effectiveDate.slice(0, 10) : '',
          metaTitle: full.metaTitle || '',
          metaDescription: full.metaDescription || '',
          changeNotes: '',
        };
        setForm(nextForm);
        setSections(parsedSections);
        setBaseline(snapshotForBaseline(nextForm, parsedSections));
        setLoaded(true);
      } catch {
        showMessageRef.current('error', 'Could not load policy details.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [collapsed, loaded, policy.id]);

  const toggleSub = (id) => setSubs((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        title: form.title,
        summary: form.summary || null,
        effectiveDate: form.effectiveDate || null,
        metaTitle: form.metaTitle || null,
        metaDescription: form.metaDescription || null,
        changeNotes: form.changeNotes || null,
        sectionsJson: JSON.stringify(sections),
      };
      const updated = await policiesApi.update(policy.id, payload);
      setBaseline(snapshotForBaseline(form, sections));
      showMessage('success', 'Policy saved.');
      onPolicyChanged?.(updated);
    } catch (err) {
      showMessage('error', err?.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    const { form: f, sections: s } = JSON.parse(baseline);
    setForm(f);
    setSections(s);
  };

  const handleStatusChange = async (next) => {
    setStatusSaving(true);
    try {
      const updated = await policiesApi.updateStatus(policy.id, next);
      showMessage('success', `Status changed to ${STATUS_LABELS[next]}.`);
      onPolicyChanged?.(updated);
    } catch {
      showMessage('error', 'Status change failed.');
    } finally {
      setStatusSaving(false);
    }
  };

  const dirtyBadge = dirty ? <span className="ws-card-dirty">UNSAVED</span> : null;

  return (
    <WorkspaceCard
      id={`policy-${policy.id}`}
      bodyIdPrefix="lp"
      icon={FileText}
      title={policy.title}
      collapsed={collapsed}
      onToggle={onToggle}
      dirty={dirty}
      headerRight={
        <>
          {dirtyBadge}
          <StatusBadge tone={STATUS_COLORS[policy.status]} label={STATUS_LABELS[policy.status]} />
        </>
      }
      footer={
        <>
          {policy.status === 'PUBLISHED' && (
            <a
              href={`/${policy.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn--ghost btn--sm"
            >
              <Eye size={14} /> <span>View Live</span>
            </a>
          )}
          {dirty && (
            <button type="button" className="btn btn--ghost btn--sm ws-reset-btn" onClick={handleReset} disabled={saving}>
              <RotateCcw size={14} /> <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn--primary ws-save-btn"
            disabled={!dirty || saving}
            onClick={handleSave}
          >
            {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
            <span>Save changes</span>
          </button>
        </>
      }
    >
      {loading && !loaded ? (
        <LoadingState message="Loading policy…" />
      ) : loaded ? (
        <>
            <section className="lp-region">
              <header className="lp-region__head">
                <span className="lp-region__title">Policy info</span>
              </header>
              <div className="lp-meta-grid">
                <FormField label="Title" required>
                  <input type="text" className="form-input" value={form.title} onChange={setField('title')} />
                </FormField>
                <FormField label="Slug" hint="Slug cannot be changed after creation.">
                  <input type="text" className="form-input" value={form.slug} readOnly />
                </FormField>
                <FormField label="Summary" hint="Shown below the title on the live page.">
                  <textarea className="form-input" rows={2} value={form.summary} onChange={setField('summary')} />
                </FormField>
              </div>
              <StatusTransitionRow currentStatus={policy.status} onApply={handleStatusChange} saving={statusSaving} />
            </section>

            <section className="lp-region lp-region--primary">
              <header className="lp-region__head">
                <span className="lp-region__title">Content</span>
                <span className="lp-region__sub">Headings, numbering, and layout are standardised — focus on writing.</span>
              </header>
              <PolicySectionsEditor sections={sections} onChange={setSections} />
            </section>

            <section className="lp-region">
              <div className="lp-subs">
                <WsCard
                  id={`${policy.id}-seo`}
                  icon={Search}
                  title="SEO"
                  collapsed={subs.has('seo')}
                  onToggle={() => toggleSub('seo')}
                >
                  <FormField label="Meta title" hint="Browser tab + search-result title. Keep under 70 characters.">
                    <input type="text" className="form-input" maxLength={70} value={form.metaTitle} onChange={setField('metaTitle')} />
                  </FormField>
                  <FormField label="Meta description" hint="Search-result snippet. Keep under 180 characters.">
                    <textarea className="form-input" rows={3} maxLength={180} value={form.metaDescription} onChange={setField('metaDescription')} />
                  </FormField>
                </WsCard>

                <WsCard
                  id={`${policy.id}-publishing`}
                  icon={History}
                  title="Publishing"
                  collapsed={subs.has('publishing')}
                  onToggle={() => toggleSub('publishing')}
                >
                  <FormField label="Effective date" hint="Date this policy takes effect (optional).">
                    <input type="date" className="form-input" value={form.effectiveDate} onChange={setField('effectiveDate')} />
                  </FormField>
                  <FormField label="Change notes" hint="Shown in version history. Written to the next version on save.">
                    <textarea className="form-input" rows={2} value={form.changeNotes} onChange={setField('changeNotes')} placeholder="What changed in this version?" />
                  </FormField>
                </WsCard>

                <WsCard
                  id={`${policy.id}-history`}
                  icon={History}
                  title="Version history"
                  collapsed={subs.has('history')}
                  onToggle={() => toggleSub('history')}
                >
                  {!subs.has('history') && (
                    <PerPolicyVersionHistory
                      policyId={policy.id}
                      currentVersion={policy.version}
                      onRestored={() => {
                        setLoaded(false);
                        onPolicyChanged?.();
                      }}
                    />
                  )}
                </WsCard>
              </div>
          </section>
        </>
      ) : null}
    </WorkspaceCard>
  );
}

// ── New policy card ───────────────────────────────────────────────────────────

function NewPolicyCard({ onCreated, onCancel }) {
  const { showMessage } = useMessaging();
  const [form, setForm] = useState({ title: '', slug: '', summary: '' });
  const [sections, setSections] = useState(() => [emptySection('Introduction')]);
  const [saving, setSaving] = useState(false);
  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const autoSlug = useMemo(() => form.slug || form.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, ''), [form.slug, form.title]);

  const handleCreate = async () => {
    if (!form.title.trim() || !autoSlug) {
      showMessage('error', 'Title and slug are required.');
      return;
    }
    setSaving(true);
    try {
      const created = await policiesApi.create({
        title: form.title.trim(),
        slug: autoSlug,
        summary: form.summary || null,
        sectionsJson: JSON.stringify(sections),
      });
      showMessage('success', 'Policy created.');
      onCreated?.(created);
    } catch (err) {
      showMessage('error', err?.message || 'Could not create policy.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <WorkspaceCard
      id="new-policy"
      bodyIdPrefix="lp"
      icon={Plus}
      title="New policy"
      className="ws-card--new"
      footer={
        <>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel} disabled={saving}>Cancel</button>
          <button type="button" className="btn btn--primary ws-save-btn" onClick={handleCreate} disabled={saving}>
            {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
            <span>Create policy</span>
          </button>
        </>
      }
    >
      <div className="lp-meta-grid">
        <FormField label="Title" required>
          <input type="text" className="form-input" value={form.title} onChange={setField('title')} placeholder="e.g. Cookie Policy" />
        </FormField>
        <FormField label="Slug" hint="Lowercase letters, numbers, hyphens. Auto-derived from title.">
          <input type="text" className="form-input" value={autoSlug} onChange={setField('slug')} placeholder="cookies" />
        </FormField>
        <FormField label="Summary">
          <textarea className="form-input" rows={2} value={form.summary} onChange={setField('summary')} />
        </FormField>
      </div>
      <h4 className="lp-section-title">Content</h4>
      <PolicySectionsEditor sections={sections} onChange={setSections} />
    </WorkspaceCard>
  );
}

// ── All-versions tab ──────────────────────────────────────────────────────────

function AllVersionsPanel({ policies, refreshKey }) {
  const [openPolicyId, setOpenPolicyId] = useState(null);
  const { showMessage } = useMessaging();

  if (!policies.length) {
    return <EmptyState icon={<History size={32} />} title="No policies yet" description="Create a policy first to see its version history here." />;
  }

  return (
    <div className="ws-stack">
      {policies.map((p) => {
        const isOpen = openPolicyId === p.id;
        return (
          <WorkspaceCard
            key={p.id}
            id={`history-${p.id}`}
            bodyIdPrefix="lp-history"
            icon={FileText}
            title={p.title}
            collapsed={!isOpen}
            onToggle={() => setOpenPolicyId(isOpen ? null : p.id)}
            headerRight={
              <>
                <StatusBadge tone={STATUS_COLORS[p.status]} label={STATUS_LABELS[p.status]} />
                <span className="lp-muted lp-muted--small">v{p.version}</span>
              </>
            }
          >
            {isOpen && (
              <PerPolicyVersionHistory
                policyId={p.id}
                currentVersion={p.version}
                onRestored={() => showMessage('success', 'Reload the policy to see the restored content.')}
              />
            )}
          </WorkspaceCard>
        );
      })}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export function LegalPolicies() {
  const [policies, setPolicies] = useState([]);
  const [loading, setLoading] = useState(true);
  // URL hash ↔ active tab sync, auto-scroll into view on narrow screens,
  // browser back/forward + invalid-hash fallback — all handled by useHashTab.
  const [activeTab, setActiveTab, tabsScrollRef] = useHashTab(TABS);
  const [collapsed, setCollapsed] = useState(() => new Set()); // policy ids that are collapsed
  const [dirtyIds, setDirtyIds] = useState(() => new Set());
  const [creatingInTab, setCreatingInTab] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    setLoading(true);
    policiesApi.list()
      .then((data) => {
        setPolicies(data);
        setCollapsed(new Set(data.map((p) => p.id)));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [refreshKey]);

  const toggleCollapsed = (id) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const handleDirtyChange = useCallback((id, isDirty) => {
    setDirtyIds((prev) => {
      const has = prev.has(id);
      if (has === isDirty) return prev;
      const next = new Set(prev);
      if (isDirty) next.add(id); else next.delete(id);
      return next;
    });
  }, []);

  const policiesByTab = useMemo(() => {
    const groups = Object.fromEntries(TABS.map((t) => [t.id, []]));
    policies.forEach((p) => {
      const cat = categoryForSlug(p.slug);
      if (groups[cat]) groups[cat].push(p);
    });
    return groups;
  }, [policies]);

  const tabDirty = (tabId) => (policiesByTab[tabId] || []).some((p) => dirtyIds.has(p.id));

  const handlePolicyChanged = (updated) => {
    if (updated?.id) {
      setPolicies((prev) => prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)));
    } else {
      setRefreshKey((k) => k + 1);
    }
  };

  const activePolicies = policiesByTab[activeTab] || [];

  return (
    <div className="ws-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><FileText size={22} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Legal &amp; Compliance</p>
        <h1 className="ws-hero__title">Legal Policies</h1>
        <p className="ws-hero__sub">
          Manage TOCA's published customer-facing legal policies with version history and approval workflow.
        </p>
        <p className="ws-hero__sub ws-hero__sub--sm">
          Privacy, terms, cookies, refunds — each follows a draft → review → publish lifecycle.
        </p>
        <span className="ws-hero__divider" aria-hidden="true" />
      </header>

      {activeTab !== 'history' && (
        <div className="lp-tabs-actions">
          {creatingInTab === activeTab ? null : (
            <button className="btn btn--primary btn--sm" onClick={() => setCreatingInTab(activeTab)} type="button">
              <Plus size={15} /> New Policy
            </button>
          )}
        </div>
      )}

      <WorkspaceTabs
        tabs={TABS.map((t) => ({ ...t, dirty: tabDirty(t.id) }))}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={tabsScrollRef}
        ariaLabel="Legal policy categories"
        panelIdPrefix="lp-panel"
        idPrefix="lp-tab"
      />

      <div className="ws-stack" role="tabpanel" id={`lp-panel-${activeTab}`} aria-labelledby={`lp-tab-${activeTab}`}>
        {loading ? (
          <LoadingState message="Loading policies…" />
        ) : activeTab === 'history' ? (
          <AllVersionsPanel policies={policies} refreshKey={refreshKey} />
        ) : (
          <>
            {creatingInTab === activeTab && (
              <NewPolicyCard
                onCreated={() => { setCreatingInTab(null); setRefreshKey((k) => k + 1); }}
                onCancel={() => setCreatingInTab(null)}
              />
            )}
            {activePolicies.length === 0 && creatingInTab !== activeTab ? (
              <EmptyState
                icon={<FileText size={32} />}
                title="No policies in this category yet"
                description="Create a new policy or move an existing one by renaming its slug."
                action={<button className="btn btn--primary btn--sm" onClick={() => setCreatingInTab(activeTab)} type="button"><Plus size={15} /> New Policy</button>}
              />
            ) : (
              activePolicies.map((p) => (
                <PolicyCard
                  key={p.id}
                  policy={p}
                  collapsed={collapsed.has(p.id)}
                  onToggle={() => toggleCollapsed(p.id)}
                  onPolicyChanged={handlePolicyChanged}
                  onDirtyChange={handleDirtyChange}
                />
              ))
            )}
          </>
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        /* ─────────────────────────────────────────────────────────────────
           MOBILE-FIRST: every base style targets a narrow viewport. The
           min-width queries at the bottom promote the layout to larger
           screens. Nothing below assumes >= 640px unless inside a media
           query.
           ────────────────────────────────────────────────────────────── */

        /* ── Global actions row (sits above the tabs) ──────────────────── */
        .lp-tabs-actions {
          display: flex;
          justify-content: stretch;
          margin-bottom: var(--sp-2, 8px);
        }
        .lp-tabs-actions > * { flex: 1; justify-content: center; }

        /* ── Region (bands inside the policy card body) ────────────────── */
        .lp-region {
          padding: var(--sp-3, 12px) 0;
          border-top: 1px solid var(--border-low);
        }
        .lp-region:first-child { padding-top: 0; border-top: none; }
        .lp-region--primary {
          background: linear-gradient(180deg, rgba(var(--y-rgb, 212,175,55), 0.025), transparent 70%);
          margin: 0 calc(var(--sp-3, 12px) * -1);
          padding: var(--sp-3, 12px);
          border-radius: var(--r-md, 8px);
          border-top: 1px solid var(--border-low);
          border-bottom: 1px solid var(--border-low);
        }
        .lp-region__head {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 6px;
          margin-bottom: var(--sp-3, 12px);
        }
        .lp-region__title {
          font-size: 0.72rem;
          text-transform: uppercase;
          letter-spacing: 0.1em;
          color: var(--text-muted);
          font-weight: 600;
        }
        .lp-region__sub {
          font-size: 0.76rem;
          color: var(--text-muted);
          font-style: italic;
        }

        /* ── Status transition row ──────────────────────────────────────
           Sits as the last row of the Policy info region. Reads as a
           labelled field, not a floating pill. Mobile-first: label on top,
           full-width controls underneath. Promotes to inline label +
           controls on sm. */
        .lp-status {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
          margin-top: var(--sp-3, 12px);
          padding-top: var(--sp-3, 12px);
          border-top: 1px dashed var(--border-low);
          width: 100%;
        }
        .lp-status__label {
          font-size: 0.72rem;
          text-transform: uppercase;
          letter-spacing: 0.08em;
          color: var(--text-muted);
          font-weight: 600;
        }
        .lp-status__controls {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .lp-status__controls .form-input {
          flex: 1 1 200px;
          min-width: 0;
          height: var(--tap, 40px);
          font-size: 0.86rem;
        }
        .lp-status__controls .btn { flex: 0 0 auto; height: var(--tap, 40px); }

        /* ── Section editor layout (mobile-first: stacked) ─────────────── */
        .lp-sections {
          display: grid;
          grid-template-columns: 1fr;
          gap: var(--sp-3, 12px);
          align-items: start;
        }
        .lp-sections__outline {
          background: var(--bg-surface);
          border: 1px solid var(--border-low);
          border-radius: var(--r-md, 8px);
          padding: var(--sp-3, 12px);
          max-height: 50vh;
          overflow-y: auto;
        }
        .lp-sections__outline-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 0.72rem;
          font-weight: 600;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--text-muted);
          padding-bottom: 8px;
          margin-bottom: 8px;
          border-bottom: 1px solid var(--border-color, rgba(255,255,255,0.08));
        }
        .lp-sections__list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 2px; }
        .lp-sections__row {
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 4px 6px;
          border-radius: 6px;
          transition: background 0.12s;
        }
        .lp-sections__row:hover { background: rgba(255,255,255,0.04); }
        .lp-sections__row--active { background: rgba(var(--y-base-rgb, 212,175,55), 0.12); }
        .lp-sections__row--d2 { padding-left: 18px; }
        .lp-sections__row--d3 { padding-left: 34px; }
        .lp-sections__row-main {
          flex: 1;
          display: flex;
          gap: 8px;
          align-items: baseline;
          background: transparent;
          border: 0;
          color: inherit;
          font: inherit;
          text-align: left;
          padding: 2px 0;
          cursor: pointer;
          min-width: 0;
        }
        .lp-sections__num {
          font-family: var(--f-mono, monospace);
          font-size: 0.72rem;
          color: var(--text-muted);
          flex-shrink: 0;
        }
        .lp-sections__heading {
          font-size: 0.82rem;
          color: var(--text-primary);
          line-height: 1.35;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
          word-break: break-word;
        }
        /* Row actions: always visible on mobile (no hover affordance on touch);
           fade-on-hover only kicks in on devices that support hover (desktop). */
        .lp-sections__row-actions { display: inline-flex; gap: 2px; opacity: 1; transition: opacity 0.12s; }
        @media (hover: hover) {
          .lp-sections__row-actions { opacity: 0; }
          .lp-sections__row:hover .lp-sections__row-actions,
          .lp-sections__row--active .lp-sections__row-actions { opacity: 1; }
        }
        .icon-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          padding: 0;
          border: 0;
          background: transparent;
          color: var(--text-muted);
          border-radius: 4px;
          cursor: pointer;
          transition: color 0.12s, background 0.12s;
          touch-action: manipulation;
        }
        .icon-btn:hover,
        .icon-btn:focus-visible { color: var(--y-base); background: rgba(255,255,255,0.06); outline: none; }
        .icon-btn--danger:hover,
        .icon-btn--danger:focus-visible { color: #e35d6a; }
        @media (min-width: 640px) {
          .icon-btn { width: 22px; height: 22px; }
        }
        .lp-sections__detail { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-3, 12px); }
        .lp-sections__crumbs {
          display: inline-flex;
          align-items: baseline;
          gap: 8px;
          font-size: 0.78rem;
          color: var(--text-muted);
          padding: 6px 10px;
          background: rgba(255,255,255,0.03);
          border-radius: 6px;
          align-self: flex-start;
        }
        .lp-sections__crumb-num { font-family: var(--f-mono, monospace); color: var(--y-base); font-weight: 600; }
        .lp-sections__crumb-title { color: var(--text-primary); }
        .lp-sections__empty { color: var(--text-muted); font-size: 0.85rem; padding: 20px; text-align: center; }
        .lp-sections__error {
          margin-top: 8px;
          font-size: 0.74rem;
          color: #e35d6a;
          background: rgba(227,93,106,0.08);
          padding: 6px 8px;
          border-radius: 6px;
        }

        /* ── Policy card body (mobile-first: single column) ────────────── */
        .lp-meta-grid { display: grid; grid-template-columns: 1fr; gap: var(--sp-3, 12px); }
        .lp-subs { display: flex; flex-direction: column; gap: var(--sp-3, 12px); }

        /* ── Version list (mobile-first: stacks) ──────────────────────── */
        .lp-versions { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
        .lp-versions__row {
          display: flex;
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
          padding: 10px;
          background: rgba(255,255,255,0.03);
          border-radius: 6px;
        }
        .lp-versions__meta { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; font-size: 0.82rem; }
        .lp-versions__date { color: var(--text-muted); font-size: 0.76rem; }
        .lp-versions__notes { color: var(--text-muted); font-style: italic; }
        .lp-versions__row .btn { align-self: flex-start; }
        .lp-muted { color: var(--text-muted); font-size: 0.85rem; }
        .lp-muted--small { font-size: 0.74rem; font-family: var(--f-mono, monospace); word-break: break-all; }
        .spin { animation: lp-spin 1s linear infinite; }
        @keyframes lp-spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }

        /* ── sm ≥ 640px: tabs-actions becomes right-aligned ────────────── */
        @media (min-width: 640px) {
          .lp-tabs-actions { justify-content: flex-end; }
          .lp-tabs-actions > * { flex: 0 0 auto; }
          .lp-region__head {
            flex-direction: row;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            flex-wrap: wrap;
          }
          .lp-status {
            flex-direction: row;
            align-items: center;
            gap: 12px;
            justify-content: flex-end;
          }
          .lp-status__label { flex: 0 0 auto; margin-right: auto; }
          .lp-status__controls { flex: 0 0 auto; justify-content: flex-end; }
          .lp-status__controls .form-input { flex: 0 0 220px; }
          .lp-versions__row {
            flex-direction: row;
            align-items: center;
            justify-content: space-between;
          }
          .lp-versions__row .btn { align-self: center; }
        }

        /* ── md ≥ 768px: metadata splits into two columns ─────────────── */
        @media (min-width: 768px) {
          .lp-meta-grid { grid-template-columns: 1fr 1fr; }
          .lp-meta-grid > :last-child { grid-column: 1 / -1; }
        }

        /* ── lg ≥ 1024px: sections editor becomes outline + detail.
              Sub-cards (SEO / Publishing / Version history) stay stacked
              full-width at every breakpoint so each reads as its own row,
              matching the Version history card's original full-width look. */
        @media (min-width: 1024px) {
          .lp-sections {
            grid-template-columns: 280px 1fr;
            gap: var(--sp-4, 16px);
          }
          .lp-sections__outline {
            position: sticky;
            top: 12px;
            max-height: 70vh;
          }
          .lp-region--primary {
            margin: 0 calc(var(--sp-4, 16px) * -1);
            padding: var(--sp-4, 16px);
          }
        }

        /* ── xl ≥ 1280px: a touch more breathing room on the outline ──── */
        @media (min-width: 1280px) {
          .lp-sections { grid-template-columns: 320px 1fr; gap: var(--sp-5, 20px); }
        }
      `}} />
    </div>
  );
}

export default LegalPolicies;
