import { useEffect, useMemo, useRef, useState } from 'react';
import { ReactSortable } from 'react-sortablejs';
import { Palette, GripVertical, Plus, Trash2, Save, Undo2, Info, AlertTriangle, ExternalLink } from 'lucide-react';
import { scentDiscoveryApi } from '../../services/api';
import { WorkspaceCard, WorkspaceDirtyBadge } from '../WorkspaceCard';
import { useMessaging } from '../../context/MessagingContext';
import { useBeforeUnloadDirty } from '../../hooks/useBeforeUnloadDirty';
import { API_ORIGIN, plural } from './shared';

// Mirrors validateFamilies in server/src/lib/merchRules.js.
const NAME_RULE = /^[\p{L}\p{N}][\p{L}\p{N} '&-]*$/u;
const LIMITS = { name: 40, character: 150, description: 200 };

let keySeq = 0;
const toRows = (families) => families.map((f) => ({
  id: `fam-${++keySeq}`,
  originalName: f.name,
  name: f.name,
  character: f.character || '',
  description: f.description || '',
  showInQuiz: f.showInQuiz !== false,
}));
const comparable = (rows) => JSON.stringify(rows.map(({ id, ...r }) => r));

function problemsFor(rows) {
  const problems = [];
  const seen = new Map();
  rows.forEach((r, i) => {
    const name = r.name.trim();
    const where = name || `Family ${i + 1}`;
    if (!name) problems.push(`Family ${i + 1} needs a name.`);
    else {
      if (name.length > LIMITS.name) problems.push(`${where}: keep the name to ${LIMITS.name} characters.`);
      if (!NAME_RULE.test(name)) problems.push(`${where}: use letters, numbers, spaces, apostrophes, & or - in the name.`);
      const key = name.toLowerCase();
      if (seen.has(key)) problems.push(`"${name}" is listed twice.`);
      seen.set(key, true);
    }
    if (r.character.length > LIMITS.character) problems.push(`${where}: keep the character line to ${LIMITS.character} characters.`);
    if (r.description.length > LIMITS.description) problems.push(`${where}: keep the description to ${LIMITS.description} characters.`);
  });
  return problems;
}

export function FamiliesTab({ ov, reload, canWrite }) {
  const { showMessage } = useMessaging();
  const [rows, setRows] = useState(() => toRows(ov.families));
  const [baseline, setBaseline] = useState(() => comparable(toRows(ov.families)));
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState(null);
  const newNameRef = useRef(null);

  const dirty = comparable(rows) !== baseline;
  useBeforeUnloadDirty(dirty);

  // Fresh data (after any save on this page) resets the list unless it has unsaved edits.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    if (dirtyRef.current) return;
    const next = toRows(ov.families);
    setRows(next);
    setBaseline(comparable(next));
  }, [ov.families]);

  const stats = useMemo(() => new Map(ov.families.map((f) => [f.name.toLowerCase(), f])), [ov.families]);
  const countsFor = (row) => stats.get((row.originalName || '').toLowerCase()) || { products: 0, live: 0 };
  const problems = useMemo(() => problemsFor(rows), [rows]);

  const update = (id, key, value) => setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [key]: value } : r)));
  const addRow = (name = '') => {
    setRows((prev) => [...prev, { id: `fam-${++keySeq}`, originalName: null, name, character: '', description: '', showInQuiz: true }]);
    setTimeout(() => newNameRef.current?.focus(), 0);
  };

  const save = async () => {
    if (problems.length) return;
    setSaving(true);
    setServerError(null);
    try {
      const payload = rows.map(({ id, ...r }) => ({ ...r, name: r.name.trim(), character: r.character.trim(), description: r.description.trim() }));
      const res = await scentDiscoveryApi.saveFamilies(payload);
      const next = toRows(res.families);
      setRows(next);
      setBaseline(comparable(next));
      showMessage('success', 'Fragrance families saved', res.productsUpdated
        ? `${plural(res.productsUpdated, 'product')} updated to match.`
        : 'The quiz and product editor use the new list now.');
      await reload();
    } catch (err) {
      setServerError(err.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const undo = () => {
    const next = toRows(ov.families);
    setRows(next);
    setBaseline(comparable(next));
    setServerError(null);
  };

  const listed = new Set(rows.map((r) => r.name.trim().toLowerCase()));
  const unlisted = ov.unlistedFamilies.filter((u) => !listed.has(u.name.toLowerCase()));
  const lastId = rows[rows.length - 1]?.id;

  return (
    <div className="mx-body">
      <WorkspaceCard
        id="mx-families"
        icon={Palette}
        title="Fragrance families"
        subtitle={`${plural(rows.length, 'family', 'families')}${canWrite && rows.length > 1 ? ' · drag to set the order the quiz and product editor use' : ''}`}
        dirty={dirty}
        headerRight={dirty ? <WorkspaceDirtyBadge /> : null}
        footer={canWrite ? (
          <div className="mx-actions">
            <button type="button" className="btn btn--primary" onClick={save} disabled={!dirty || saving || problems.length > 0}>
              <Save size={16} /> {saving ? 'Saving...' : 'Save families'}
            </button>
            <button type="button" className="btn btn--outline" onClick={undo} disabled={!dirty || saving}>
              <Undo2 size={16} /> Undo changes
            </button>
            <button type="button" className="btn btn--outline" onClick={() => addRow()} disabled={saving}>
              <Plus size={16} /> Add family
            </button>
            <a className="btn btn--outline mx-actions__end" href={`${API_ORIGIN}/discover.html`} target="_blank" rel="noopener noreferrer">
              <ExternalLink size={16} /> Open the quiz
            </a>
          </div>
        ) : null}
      >
        <p className="mx-hint">
          Every product is filed under one of these. A family's character line is the default for its products (shown on the
          product page); changing it updates the products still using the old line, and lines written for one product stay.
          The Discover quiz offers each family that is switched on and has live products, using its description. Renaming a
          family renames it on every product that uses it.
        </p>
        {!ov.familiesCustomised && (
          <div className="mx-notice"><Info size={16} aria-hidden="true" /><span>These are the built-in families the shop started with. Save to make the list your own.</span></div>
        )}
        {unlisted.length > 0 && (
          <div className="mx-notice mx-notice--warn">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>
              Products use {unlisted.length === 1 ? 'a family' : 'families'} not on this list:{' '}
              {unlisted.map((u, i) => (
                <span key={u.name}>
                  {i > 0 && ', '}<strong>{u.name}</strong> ({plural(u.products, 'product')})
                  {canWrite && <> <button type="button" className="btn btn--sm btn--outline" onClick={() => addRow(u.name)} style={{ marginLeft: 4 }}>Add</button></>}
                </span>
              ))}
            </span>
          </div>
        )}
        {serverError && (
          <div className="mx-notice mx-notice--error" role="alert"><AlertTriangle size={16} aria-hidden="true" /><span>{serverError}</span></div>
        )}
        {problems.length > 0 && (
          <div className="mx-notice mx-notice--error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{problems.length === 1 ? problems[0] : <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>}</span>
          </div>
        )}

        <ReactSortable
          tag="ol"
          list={rows}
          setList={setRows}
          className="mx-list"
          animation={200}
          handle=".mx-item__drag"
          ghostClass="mx-item--ghost"
          disabled={!canWrite}
        >
          {rows.map((r) => {
            const counts = countsFor(r);
            const renamed = r.originalName && r.originalName !== r.name.trim();
            const quizState = !r.showInQuiz ? 'Hidden from the quiz'
              : counts.live > 0 ? 'Shown in the quiz' : 'Left out of the quiz until it has a live product';
            return (
              <li key={r.id} className="mx-item mx-family">
                {canWrite && <span className="mx-item__drag" title="Drag to move" aria-hidden="true"><GripVertical size={18} /></span>}
                <div className="mx-family__fields">
                  <div>
                    <label className="mx-field-label" htmlFor={`${r.id}-name`}>Name</label>
                    <input
                      id={`${r.id}-name`}
                      ref={r.id === lastId && !r.originalName ? newNameRef : undefined}
                      className="form-input"
                      value={r.name}
                      maxLength={LIMITS.name}
                      onChange={(e) => update(r.id, 'name', e.target.value)}
                      disabled={!canWrite}
                      placeholder="e.g. Gourmand"
                    />
                  </div>
                  <div>
                    <label className="mx-field-label" htmlFor={`${r.id}-char`}>Character line</label>
                    <input
                      id={`${r.id}-char`}
                      className="form-input"
                      value={r.character}
                      maxLength={LIMITS.character}
                      onChange={(e) => update(r.id, 'character', e.target.value)}
                      disabled={!canWrite}
                      placeholder="e.g. Warm, Sweet, Comforting"
                    />
                  </div>
                  <div>
                    <label className="mx-field-label" htmlFor={`${r.id}-desc`}>Quiz description</label>
                    <input
                      id={`${r.id}-desc`}
                      className="form-input"
                      value={r.description}
                      maxLength={LIMITS.description}
                      onChange={(e) => update(r.id, 'description', e.target.value)}
                      disabled={!canWrite}
                      placeholder="e.g. Vanilla, caramel, cocoa — sweet and comforting"
                    />
                  </div>
                  <div className="mx-family__meta">
                    <label className="mx-switch">
                      <input type="checkbox" checked={r.showInQuiz} onChange={(e) => update(r.id, 'showInQuiz', e.target.checked)} disabled={!canWrite} />
                      In the Discover quiz
                    </label>
                    <span>{r.originalName ? `${plural(counts.products, 'product')} · ${counts.live} live` : 'New'}</span>
                    <span>{quizState}</span>
                    {renamed && <span style={{ color: 'var(--y-base)' }}>Renamed from {r.originalName}: its products follow when you save</span>}
                  </div>
                </div>
                {canWrite && (
                  <div className="mx-item__controls">
                    <button
                      type="button"
                      className="btn btn--sm btn--outline mx-icon-btn"
                      onClick={() => setRows((prev) => prev.filter((x) => x.id !== r.id))}
                      disabled={counts.products > 0}
                      title={counts.products > 0 ? `${plural(counts.products, 'product')} still use ${r.originalName}. Move them to another family under Scent profiles first.` : 'Remove'}
                      aria-label={`Remove ${r.name || 'this family'}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ReactSortable>
      </WorkspaceCard>
    </div>
  );
}
