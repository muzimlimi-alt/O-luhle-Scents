import { useEffect, useMemo, useRef, useState } from 'react';
import { Wand2, Shuffle, Droplets, Save, Undo2, RotateCcw, Eye, ExternalLink, Info, Compass, AlertTriangle, Package } from 'lucide-react';
import { productsApi, scentDiscoveryApi } from '../../services/api';
import { WorkspaceCard, WorkspaceDirtyBadge } from '../WorkspaceCard';
import { useMessaging } from '../../context/MessagingContext';
import { useAuth } from '../../context/AuthContext';
import { useBeforeUnloadDirty } from '../../hooks/useBeforeUnloadDirty';
import { API_ORIGIN, FAMILY_SINGULAR, ProductSelect, RuleBlock, RuleNumber, plural } from './shared';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Mirrors validatePairingRules in server/src/lib/merchRules.js.
function ruleProblems(r) {
  const problems = [];
  if (r.limit === '' || !Number.isInteger(r.limit) || r.limit < 1 || r.limit > 8) problems.push('Products shown must be a whole number from 1 to 8.');
  if (r.minSharedNotes === '' || !Number.isInteger(r.minSharedNotes) || r.minSharedNotes < 1 || r.minSharedNotes > 6) problems.push('Notes in common must be a whole number from 1 to 6.');
  return problems;
}

function reasonText(pick) {
  if (pick.reason === 'curated') return 'Curated pairing';
  if (pick.reason === 'scentFamily') return `Same family${pick.scentFamily ? `: ${pick.scentFamily}` : ''}`;
  if (pick.reason === 'notes') return pick.sharedNotes?.length ? `Shares ${pick.sharedNotes.join(', ')}` : 'Shares notes';
  return pick.reason;
}

export function EngineTab({ ov, reload, canWrite }) {
  const { showMessage } = useMessaging();
  const { user } = useAuth();
  const [draft, setDraft] = useState(ov.pairingRules);
  const [saving, setSaving] = useState(false);

  const dirty = !same(draft, ov.pairingRules);
  useBeforeUnloadDirty(dirty);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => { if (!dirtyRef.current) setDraft(ov.pairingRules); }, [ov.pairingRules]);
  const problems = useMemo(() => ruleProblems(draft), [draft]);
  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));

  // Preview: what one product page would suggest.
  const live = useMemo(() => ov.products.filter((p) => p.live), [ov.products]);
  const [previewId, setPreviewId] = useState(() => (live.find((p) => p.family === 'PERFUME' && p.families.length) || live[0])?.id || '');
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const seq = useRef(0);
  // Auditors are read-only (no POST), so they see the saved rules via the
  // same public endpoint the product page uses.
  const canDraftPreview = canWrite && user?.role?.toLowerCase() !== 'auditor';

  useEffect(() => {
    if (!previewId) { setPreview(null); return undefined; }
    if (problems.length) return undefined;
    const my = ++seq.current;
    setPreviewing(true);
    const timer = setTimeout(async () => {
      try {
        let picks;
        if (canDraftPreview) {
          picks = (await scentDiscoveryApi.previewPairings(previewId, draft)).picks;
        } else {
          const res = await productsApi.getPairings(previewId);
          picks = (res.products || []).map((p) => ({ id: p.id, reason: p.pairingReason, name: p.name, family: p.family, category: p.category?.name, primaryImage: p.primaryImage, scentFamily: p.scentFamily }));
        }
        if (my === seq.current) { setPreview(picks); setPreviewError(null); }
      } catch (err) {
        if (my === seq.current) { setPreview(null); setPreviewError(err.message || 'Preview failed.'); }
      } finally {
        if (my === seq.current) setPreviewing(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [previewId, draft, problems.length, canDraftPreview, ov]);

  const save = async () => {
    if (problems.length) return;
    setSaving(true);
    try {
      await scentDiscoveryApi.savePairingRules(draft);
      showMessage('success', 'Recommendation rules saved', 'Product pages use the new rules now.');
      await reload();
    } catch (err) {
      showMessage('error', 'Save failed', err.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const previewProduct = ov.products.find((p) => p.id === previewId);
  const inQuiz = ov.families.filter((f) => f.showInQuiz && f.live > 0);
  const quizSkipped = ov.families.filter((f) => f.showInQuiz && f.live === 0);
  const quizHidden = ov.families.filter((f) => !f.showInQuiz);

  return (
    <div className="mx-body">
      <div className="mx-grid-2">
        <WorkspaceCard
          id="mx-engine"
          icon={Wand2}
          title="Complete the Scent Experience"
          subtitle="How each product page fills its row of suggestions"
          dirty={dirty}
          headerRight={dirty ? <WorkspaceDirtyBadge /> : null}
          footer={canWrite ? (
            <div className="mx-actions">
              <button type="button" className="btn btn--primary" onClick={save} disabled={!dirty || saving || problems.length > 0}>
                <Save size={16} /> {saving ? 'Saving...' : 'Save rules'}
              </button>
              <button type="button" className="btn btn--outline" onClick={() => setDraft(ov.pairingRules)} disabled={!dirty || saving}>
                <Undo2 size={16} /> Undo changes
              </button>
              <button type="button" className="btn btn--outline" onClick={() => setDraft(ov.pairingDefaults)} disabled={same(draft, ov.pairingDefaults) || saving}>
                <RotateCcw size={16} /> Default rules
              </button>
            </div>
          ) : null}
        >
          <p className="mx-hint">
            A product page shows its curated pairings first (Pairings tab), then fills the remaining places with these rules:
            products from the same fragrance family, then, if switched on, products that share notes.
          </p>
          {!canWrite && (
            <div className="mx-notice"><Info size={16} aria-hidden="true" /><span>You can view these rules. Changing them needs permission to edit products.</span></div>
          )}
          <div className="mx-rules">
            <RuleBlock
              id="mx-e-auto"
              icon={Wand2}
              title="Automatic suggestions"
              about="Fill the places curated pairings leave empty. Off: pages show curated pairings only."
              enabled={draft.autoFill}
              onToggle={set('autoFill')}
              canWrite={canWrite}
            >
              <RuleNumber id="mx-e-limit" label="Products shown on a page" value={draft.limit} onChange={set('limit')} min={1} max={8} suffix="including curated" disabled={!canWrite} />
              <div className="mx-num">
                <label className="mx-num__label" htmlFor="mx-e-order">Order automatic suggestions by</label>
                <span className="mx-num__control">
                  <select id="mx-e-order" className="form-input" value={draft.autoOrder} onChange={(e) => set('autoOrder')(e.target.value)} disabled={!canWrite || !draft.autoFill}>
                    <option value="newest">Newest first</option>
                    <option value="bestselling">Best-selling first</option>
                  </select>
                </span>
              </div>
            </RuleBlock>
            <RuleBlock
              id="mx-e-cross"
              icon={Shuffle}
              title="Other categories only"
              about="A perfume suggests candles and bath salts rather than more perfumes, which suits a 'complete the experience' row. Off: products from the same category can be suggested too."
              enabled={draft.crossCategoryOnly}
              onToggle={set('crossCategoryOnly')}
              canWrite={canWrite}
            />
            <RuleBlock
              id="mx-e-notes"
              icon={Droplets}
              title="Match by shared notes"
              about="After same-family matches, suggest products whose top, heart or base notes overlap, such as two scents that both carry vetiver. Only products with notes can match."
              enabled={draft.matchNotes}
              onToggle={set('matchNotes')}
              canWrite={canWrite}
            >
              <RuleNumber id="mx-e-shared" label="Notes in common" value={draft.minSharedNotes} onChange={set('minSharedNotes')} min={1} max={6} suffix="or more" disabled={!canWrite || !draft.matchNotes} />
            </RuleBlock>
          </div>
          {problems.length > 0 && (
            <div className="mx-notice mx-notice--error" role="alert" style={{ marginTop: 'var(--sp-4)', marginBottom: 0 }}>
              <AlertTriangle size={16} aria-hidden="true" /><span>{problems.join(' ')}</span>
            </div>
          )}
        </WorkspaceCard>

        <WorkspaceCard id="mx-engine-preview" icon={Eye} title="Preview a product page" subtitle={dirty ? 'Using your unsaved rules' : 'Using the saved rules'}>
          <ProductSelect id="mx-e-preview" label="Product" products={live} value={previewId} onChange={setPreviewId} />
          <div style={{ marginTop: 'var(--sp-4)' }}>
            {previewError ? (
              <div className="mx-notice mx-notice--error" style={{ marginBottom: 0 }}><AlertTriangle size={16} aria-hidden="true" /><span>{previewError}</span></div>
            ) : previewing && !preview ? (
              <p className="mx-small mx-muted">Working it out…</p>
            ) : preview && preview.length === 0 ? (
              <div className="mx-notice" style={{ marginBottom: 0 }}>
                <Info size={16} aria-hidden="true" />
                <span>This page shows no suggestions with these rules, so the row is hidden. Pair it by hand, or give it a scent family other products share.</span>
              </div>
            ) : preview ? (
              <div className="mx-preview" aria-busy={previewing}>
                {preview.map((pick) => (
                  <div key={pick.id} className="mx-card">
                    {pick.primaryImage
                      ? <img className="mx-card__img" src={`${API_ORIGIN}/images/products/${pick.primaryImage}`} alt="" loading="lazy" />
                      : <span className="mx-card__img mx-card__img--empty" aria-hidden="true"><Package size={22} /></span>}
                    <span className="mx-card__name">{pick.name}</span>
                    <span className="mx-card__why">{pick.category || FAMILY_SINGULAR[pick.family]}</span>
                    <span className={`mx-badge${pick.reason === 'curated' ? ' mx-badge--bestseller' : ''}`} style={{ justifySelf: 'start', textTransform: 'none', letterSpacing: 0, fontWeight: 500, fontSize: '.72rem' }}>
                      {reasonText(pick)}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          {previewProduct && (
            <p className="mx-small" style={{ marginTop: 'var(--sp-4)', marginBottom: 0 }}>
              <a className="mx-link" href={`${API_ORIGIN}/product-detail.html?id=${previewProduct.id}#scent-experience`} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <ExternalLink size={13} aria-hidden="true" /> Open {previewProduct.name} in the shop
              </a>
              {dirty && <span className="mx-muted"> (shows the saved rules)</span>}
            </p>
          )}
        </WorkspaceCard>
      </div>

      <WorkspaceCard id="mx-engine-quiz" icon={Compass} title="Discover quiz" subtitle='The "What mood speaks to you?" step offers your fragrance families'>
        <p className="mx-hint">
          The quiz lists every family switched on under Fragrance families that has a live product, in that tab's order, so no
          answer leads to an empty shop. Its answers filter the shop by family.
        </p>
        <div className="mx-split">
          <div>
            <h4 className="mx-subhead">In the quiz · {inQuiz.length}</h4>
            <div className="mx-notes">{inQuiz.length ? inQuiz.map((f) => <span key={f.name} className="mx-note mx-note--shared" title={plural(f.live, 'live product')}>{f.name} · {f.live}</span>) : <span className="mx-muted mx-small">None</span>}</div>
          </div>
          <div>
            <h4 className="mx-subhead">Left out: no live products · {quizSkipped.length}</h4>
            <div className="mx-notes">{quizSkipped.length ? quizSkipped.map((f) => <span key={f.name} className="mx-note">{f.name}</span>) : <span className="mx-muted mx-small">None</span>}</div>
          </div>
          <div>
            <h4 className="mx-subhead">Switched off · {quizHidden.length}</h4>
            <div className="mx-notes">{quizHidden.length ? quizHidden.map((f) => <span key={f.name} className="mx-note">{f.name}</span>) : <span className="mx-muted mx-small">None</span>}</div>
          </div>
        </div>
      </WorkspaceCard>
    </div>
  );
}
