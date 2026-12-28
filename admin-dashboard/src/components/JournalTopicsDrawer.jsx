import { useEffect, useMemo, useState } from 'react';
import { ArrowUp, ArrowDown, X, Plus, Loader2, AlertCircle, Lock, Info } from 'lucide-react';
import { Drawer } from './Drawer';
import { journalApi } from '../services/api';
import { useMessaging } from '../context/MessagingContext';
import '../styles/merchandising.css';

// Matches TOPIC_LIMITS in server/src/routes/journal.js.
const MAX_TOPICS = 20;
const MAX_LENGTH = 40;
// The journal page's two pinned cards (Perfume Guide, Scent Quiz) carry this
// type in journal.html, so it can't be renamed or removed from here.
const PINNED_TOPIC = 'Guides & Quizzes';

let rowSeq = 0;
const toRows = (topics) => topics.map((name) => ({ key: `t${rowSeq++}`, name, original: name }));
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/**
 * Edit the managed list of article types: add, rename, reorder, remove.
 * Renaming moves every article with the old type to the new name (server-side,
 * in one transaction). A type still used by articles can't be removed.
 *
 * Props: isOpen, onClose, topics, articles (for usage counts), onSaved(topics)
 */
export function JournalTopicsDrawer({ isOpen, onClose, topics = [], articles = [], onSaved }) {
  const { showMessage } = useMessaging();
  const [rows, setRows] = useState([]);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setRows(toRows(topics));
    setDraft('');
    setError(null);
  }, [isOpen, topics]);

  // How many articles (any status) use each type, by its saved name.
  const usage = useMemo(() => {
    const m = new Map();
    for (const a of articles) if (a.tag) m.set(a.tag, (m.get(a.tag) || 0) + 1);
    return m;
  }, [articles]);

  const problems = useMemo(() => {
    const out = [];
    const seen = new Set();
    rows.forEach((r) => {
      const name = clean(r.name);
      if (!name) { out.push('A type has no name.'); return; }
      if (name.length > MAX_LENGTH) out.push(`"${name}" is longer than ${MAX_LENGTH} characters.`);
      const k = name.toLowerCase();
      if (seen.has(k)) out.push(`"${name}" is listed twice.`);
      seen.add(k);
    });
    return out;
  }, [rows]);

  const dirty = useMemo(() => {
    if (rows.length !== topics.length) return true;
    return rows.some((r, i) => clean(r.name) !== topics[i]);
  }, [rows, topics]);

  const setName = (key, name) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, name } : r)));
  const remove = (key) => setRows((prev) => prev.filter((r) => r.key !== key));
  const move = (index, delta) => setRows((prev) => {
    const to = index + delta;
    if (to < 0 || to >= prev.length) return prev;
    const next = prev.slice();
    [next[index], next[to]] = [next[to], next[index]];
    return next;
  });
  const add = () => {
    const name = clean(draft);
    if (!name) return;
    if (rows.some((r) => clean(r.name).toLowerCase() === name.toLowerCase())) {
      setError(`"${name}" is already in the list.`);
      return;
    }
    setRows((prev) => [...prev, { key: `t${rowSeq++}`, name, original: null }]);
    setDraft('');
    setError(null);
  };

  const save = async () => {
    if (problems.length) { setError(problems[0]); return; }
    setSaving(true);
    setError(null);
    try {
      const next = rows.map((r) => clean(r.name));
      const renames = rows
        .filter((r) => r.original && clean(r.name) !== r.original)
        .map((r) => ({ from: r.original, to: clean(r.name) }));
      const res = await journalApi.saveTopics(next, renames);
      const moved = res?.articlesMoved || 0;
      showMessage('success', 'Article types saved',
        moved ? `${moved} article${moved === 1 ? '' : 's'} moved to the renamed type${renames.length === 1 ? '' : 's'}.` : 'The journal filter uses the new list.');
      onSaved?.(res?.topics || next);
      onClose();
    } catch (err) {
      setError(err?.message || 'Could not save the article types.');
    } finally {
      setSaving(false);
    }
  };

  const footer = (
    <>
      <button type="button" className="btn" onClick={onClose} disabled={saving}>Cancel</button>
      <button type="button" className="btn btn--primary" onClick={save} disabled={saving || !dirty} style={{ marginLeft: 'auto' }}>
        {saving ? <><Loader2 size={14} className="spin" /> Saving…</> : 'Save types'}
      </button>
    </>
  );

  return (
    <Drawer
      isOpen={isOpen}
      onClose={saving ? () => {} : onClose}
      eyebrow="The Scent Journal"
      title="Article types"
      width={560}
      footer={footer}
    >
      <div className="jt">
        <p className="jt-lede">
          Each article gets one type. Visitors filter the journal by type, in the order below.
          Renaming a type moves its articles with it.
        </p>

        {error && <div className="jt-error" role="alert"><AlertCircle size={16} aria-hidden="true" /> <span>{error}</span></div>}

        <ol className="mx-list" aria-label="Article types, in filter order">
          {rows.map((r, index) => {
            const used = r.original ? (usage.get(r.original) || 0) : 0;
            const pinned = r.original === PINNED_TOPIC;
            const inputId = `jt-name-${r.key}`;
            return (
              <li key={r.key} className="mx-item jt-item">
                <span className="mx-item__num" aria-hidden="true">{index + 1}</span>
                <div className="mx-item__main jt-main">
                  <label className="vh-mx" htmlFor={inputId}>Type {index + 1} name</label>
                  <input
                    id={inputId}
                    className="form-input jt-input"
                    type="text"
                    value={r.name}
                    maxLength={MAX_LENGTH}
                    onChange={(e) => setName(r.key, e.target.value)}
                    readOnly={pinned}
                    aria-describedby={`${inputId}-use`}
                  />
                  <span id={`${inputId}-use`} className="jt-use">
                    {pinned && <><Lock size={11} aria-hidden="true" /> Also the Perfume Guide and Scent Quiz cards · </>}
                    {r.original === null ? 'New' : used ? `${used} article${used === 1 ? '' : 's'}` : 'Not used yet'}
                    {r.original && clean(r.name) && clean(r.name) !== r.original ? ` · renamed from "${r.original}"` : ''}
                  </span>
                </div>
                <div className="mx-item__controls">
                  <button type="button" className="btn btn--sm btn--outline mx-icon-btn" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Move ${r.name || 'this type'} up`}>
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" className="btn btn--sm btn--outline mx-icon-btn" onClick={() => move(index, 1)} disabled={index === rows.length - 1} aria-label={`Move ${r.name || 'this type'} down`}>
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm btn--outline mx-icon-btn"
                    onClick={() => remove(r.key)}
                    disabled={pinned || used > 0}
                    aria-label={`Remove ${r.name || 'this type'}`}
                    title={pinned ? 'The pinned cards use this type' : used > 0 ? `Used by ${used} article${used === 1 ? '' : 's'}: rename it, or move ${used === 1 ? 'it' : 'them'} first` : 'Remove'}
                  >
                    <X size={14} />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>

        {rows.length < MAX_TOPICS ? (
          <form className="jt-add" onSubmit={(e) => { e.preventDefault(); add(); }}>
            <label className="vh-mx" htmlFor="jt-new">New type</label>
            <input id="jt-new" className="form-input" type="text" value={draft} maxLength={MAX_LENGTH}
              onChange={(e) => setDraft(e.target.value)} placeholder="e.g. Behind the Scents" autoComplete="off" />
            <button type="submit" className="btn btn--outline" disabled={!clean(draft)}>
              <Plus size={14} aria-hidden="true" /> Add type
            </button>
          </form>
        ) : (
          <p className="jt-note"><Info size={13} aria-hidden="true" /> That's the maximum of {MAX_TOPICS} types.</p>
        )}

        <p className="jt-note"><Info size={13} aria-hidden="true" /> A type that articles still use can't be removed. Rename it, or give those articles another type first.</p>
      </div>

      <style dangerouslySetInnerHTML={{ __html: JT_CSS }} />
    </Drawer>
  );
}

const JT_CSS = `
  .jt { display: grid; gap: var(--sp-4); }
  .jt-lede { margin: 0; color: var(--text-secondary); font-size: .88rem; line-height: 1.6; }
  .jt-error { display: flex; gap: var(--sp-2); align-items: flex-start; padding: var(--sp-3);
    border: 1px solid rgba(239, 68, 68, .4); background: rgba(239, 68, 68, .08); border-radius: var(--r); color: var(--text-primary); font-size: .86rem; }
  .jt-main { display: grid; gap: 4px; }
  .jt-input { width: 100%; }
  .jt-input[readonly] { opacity: .75; cursor: default; }
  .jt-use { display: block; font-size: .74rem; line-height: 1.5; color: var(--text-muted); }
  .jt-use svg { display: inline-block; vertical-align: -1px; margin-right: 4px; }
  .jt-add { display: grid; gap: var(--sp-2); }
  .jt-add .btn { justify-self: start; }
  .jt-note { display: flex; gap: 6px; align-items: flex-start; margin: 0; font-size: .78rem; color: var(--text-muted); line-height: 1.5; }
  .jt-note svg { flex: 0 0 auto; margin-top: 2px; }
  @media (min-width: 640px) {
    .jt-add { grid-template-columns: 1fr auto; align-items: center; }
  }
`;

export default JournalTopicsDrawer;
