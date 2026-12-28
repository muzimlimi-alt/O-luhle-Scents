import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  TrendingUp, SlidersHorizontal, Trophy, Flame, Sparkles, Save, Undo2, RotateCcw, Info, Eye,
  Coins, AlertTriangle, CalendarClock, Hand, PackageCheck,
} from 'lucide-react';
import { merchandisingApi } from '../../services/api';
import { WorkspaceCard, WorkspaceDirtyBadge } from '../WorkspaceCard';
import { KpiCard } from '../KpiCard';
import { LoadingState } from '../LoadingState';
import { EmptyState } from '../EmptyState';
import { useMessaging } from '../../context/MessagingContext';
import { useAuth } from '../../context/AuthContext';
import { useBeforeUnloadDirty } from '../../hooks/useBeforeUnloadDirty';
import { BadgePill, FAMILY_LABELS, FAMILY_ORDER, FAMILY_SINGULAR, ProductCell, RuleBlock, RuleNumber, money, plural } from './shared';

// Mirrors validateBadgeRules in server/src/lib/merchRules.js, so problems
// show while typing; the server checks again on save.
function ruleProblems(r) {
  const problems = [];
  const whole = (key, label, min, max) => {
    const v = r[key];
    if (v === '' || !Number.isInteger(v) || v < min || v > max) problems.push(`${label} must be a whole number from ${min} to ${max}.`);
  };
  whole('salesWindowDays', 'The sales window', 7, 365);
  whole('bestsellerTopPercent', 'Bestseller top %', 1, 100);
  whole('bestsellerMinUnits', 'Bestseller minimum units', 1, 10000);
  whole('popularTopPercent', 'Popular top %', 1, 100);
  whole('popularMinUnits', 'Popular minimum units', 1, 10000);
  whole('popularMinSaves', 'Popular wishlist saves', 0, 10000);
  whole('newDays', 'New for', 1, 365);
  if (!problems.length && r.popularTopPercent < r.bestsellerTopPercent) {
    problems.push('Popular top % must reach at least as far down the ranking as Bestseller top %.');
  }
  return problems;
}

const sameRules = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const badgeKey = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const sameBadge = (a, b) => badgeKey(a) === badgeKey(b);

export function BestsellersTab() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('products', 'write');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [saved, setSaved] = useState(null);      // { rules, defaults, window, rows, summary }
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState(null);  // the same payload under the draft rules
  const [previewError, setPreviewError] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [family, setFamily] = useState('ALL');
  const previewSeq = useRef(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await merchandisingApi.getBestsellers();
      setSaved(data);
      setDraft(data.rules);
      setLoadError(null);
    } catch (err) {
      setLoadError(err.message || 'Could not load the bestseller data.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const dirty = !!(saved && draft && !sameRules(draft, saved.rules));
  useBeforeUnloadDirty(dirty);
  const problems = useMemo(() => (draft ? ruleProblems(draft) : []), [draft]);

  // Preview unsaved rules against live data, a moment after typing stops.
  useEffect(() => {
    if (!dirty || problems.length || !canWrite) {
      previewSeq.current += 1;
      setPreview(null);
      setPreviewError(null);
      setPreviewing(false);
      return undefined;
    }
    const my = ++previewSeq.current;
    setPreviewing(true);
    const timer = setTimeout(async () => {
      try {
        const data = await merchandisingApi.previewBestsellers(draft);
        if (my === previewSeq.current) { setPreview(data); setPreviewError(null); }
      } catch (err) {
        if (my === previewSeq.current) { setPreview(null); setPreviewError(err.message || 'Preview failed.'); }
      } finally {
        if (my === previewSeq.current) setPreviewing(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [draft, dirty, problems.length, canWrite]);

  const set = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }));

  const save = async () => {
    if (problems.length) return;
    setSaving(true);
    try {
      const data = await merchandisingApi.saveBestsellerRules(draft);
      setSaved(data);
      setDraft(data.rules);
      setPreview(null);
      showMessage('success', 'Badge rules saved', 'Shop badges, the Best-selling sort and New Arrivals follow the new rules now.');
    } catch (err) {
      showMessage('error', 'Save failed', err.message || 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const view = preview || saved;
  const families = useMemo(() => {
    if (!view) return [];
    const present = new Set(view.rows.map((r) => r.family));
    return FAMILY_ORDER.filter((f) => present.has(f));
  }, [view]);
  const rows = useMemo(
    () => (view ? view.rows.filter((r) => family === 'ALL' || r.family === family) : []),
    [view, family],
  );

  if (loading) return <LoadingState label="Loading bestseller data..." />;
  if (loadError) {
    return (
      <EmptyState
        icon={<TrendingUp size={40} />}
        title="Couldn't load the bestseller data"
        description={loadError}
        action={<button type="button" className="btn btn--outline" onClick={load}>Try again</button>}
      />
    );
  }

  const s = view.summary;
  const days = view.window.days;
  const isDefault = sameRules(draft, saved.defaults);

  return (
    <div className="mx-body">
      <div className="kpi-grid-responsive">
        <KpiCard
          label={`Units sold · ${days} days`}
          value={s.unitsSold.toLocaleString('en-ZA')}
          icon={<PackageCheck size={16} />}
          footnote={`${plural(s.sellers, 'product')} sold${preview ? ' · preview' : ''}`}
        />
        <KpiCard
          label={`Revenue · ${days} days`}
          value={money(s.revenue)}
          icon={<Coins size={16} />}
          footnote="Paid, shipped and delivered orders"
        />
        <KpiCard
          label="Automatic badges"
          value={String(s.bestseller + s.popular + s.new)}
          icon={<Sparkles size={16} />}
          footnote={`${s.bestseller} Bestseller · ${s.popular} Popular · ${s.new} New`}
        />
        <KpiCard
          label="Set by hand"
          value={String(s.manual)}
          icon={<Hand size={16} />}
          footnote={s.hiddenByManual ? `Overriding ${plural(s.hiddenByManual, 'automatic badge')}` : 'Hand-set badges always win'}
        />
      </div>

      <WorkspaceCard
        id="mx-badge-rules"
        icon={SlidersHorizontal}
        title="Automatic badge rules"
        subtitle="How a product earns Bestseller, Popular and New on its shop card"
        dirty={dirty}
        headerRight={dirty ? <WorkspaceDirtyBadge /> : null}
        footer={canWrite ? (
          <div className="mx-actions">
            <button type="button" className="btn btn--primary" onClick={save} disabled={!dirty || saving || problems.length > 0}>
              <Save size={16} /> {saving ? 'Saving...' : 'Save rules'}
            </button>
            <button type="button" className="btn btn--outline" onClick={() => setDraft(saved.rules)} disabled={!dirty || saving}>
              <Undo2 size={16} /> Undo changes
            </button>
            <button type="button" className="btn btn--outline" onClick={() => setDraft(saved.defaults)} disabled={isDefault || saving}>
              <RotateCcw size={16} /> Default rules
            </button>
          </div>
        ) : null}
      >
        <p className="mx-hint">
          Products compete within their own category, so a candle is ranked against candles, not perfumes. A badge set by hand
          in the product editor always shows instead of these. Unsaved changes are previewed in the figures above and the
          leaderboard below.
        </p>
        {!canWrite && (
          <div className="mx-notice"><Info size={16} aria-hidden="true" /><span>You can view these rules. Changing them needs permission to edit products.</span></div>
        )}

        <div className="mx-rules">
          <RuleBlock
            id="mx-r-window"
            icon={CalendarClock}
            title="Sales window"
            about="Which sales count. The shop's Best-selling sort and the homepage Favourites row use the same window."
            canWrite={canWrite}
          >
            <RuleNumber id="mx-r-days" label="Count paid orders from the last" value={draft.salesWindowDays} onChange={set('salesWindowDays')} min={7} max={365} suffix="days" disabled={!canWrite} />
          </RuleBlock>

          <RuleBlock
            id="mx-r-best"
            icon={Trophy}
            title={<>Bestseller <BadgePill badge="BESTSELLER" /></>}
            about="The top sellers of each category. The top product always qualifies once it reaches the minimum."
            enabled={draft.bestsellerEnabled}
            onToggle={set('bestsellerEnabled')}
            canWrite={canWrite}
          >
            <RuleNumber id="mx-r-best-pct" label="In the top" value={draft.bestsellerTopPercent} onChange={set('bestsellerTopPercent')} min={1} max={100} suffix="% of its category" disabled={!canWrite || !draft.bestsellerEnabled} />
            <RuleNumber id="mx-r-best-min" label="And sold at least" value={draft.bestsellerMinUnits} onChange={set('bestsellerMinUnits')} min={1} max={10000} suffix="units" disabled={!canWrite || !draft.bestsellerEnabled} />
          </RuleBlock>

          <RuleBlock
            id="mx-r-pop"
            icon={Flame}
            title={<>Popular <BadgePill badge="POPULAR" /></>}
            about="Strong sellers just below the bestsellers, or products customers keep saving to their wishlists."
            enabled={draft.popularEnabled}
            onToggle={set('popularEnabled')}
            canWrite={canWrite}
          >
            <RuleNumber id="mx-r-pop-pct" label="In the top" value={draft.popularTopPercent} onChange={set('popularTopPercent')} min={1} max={100} suffix="% of its category" disabled={!canWrite || !draft.popularEnabled} />
            <RuleNumber id="mx-r-pop-min" label="And sold at least" value={draft.popularMinUnits} onChange={set('popularMinUnits')} min={1} max={10000} suffix="units" disabled={!canWrite || !draft.popularEnabled} />
            <RuleNumber id="mx-r-pop-saves" label="Or saved to at least (0 = ignore)" value={draft.popularMinSaves} onChange={set('popularMinSaves')} min={0} max={10000} suffix="wishlists" disabled={!canWrite || !draft.popularEnabled} />
          </RuleBlock>

          <RuleBlock
            id="mx-r-new"
            icon={Sparkles}
            title={<>New <BadgePill badge="NEW" /></>}
            about="Recently launched products. Replaces Popular, never Bestseller. The same window decides what shows in New Arrivals on the homepage and in the shop."
            enabled={draft.newEnabled}
            onToggle={set('newEnabled')}
            canWrite={canWrite}
          >
            <RuleNumber id="mx-r-new-days" label="Launched in the last" value={draft.newDays} onChange={set('newDays')} min={1} max={365} suffix="days" disabled={!canWrite} />
          </RuleBlock>
        </div>

        {problems.length > 0 && (
          <div className="mx-notice mx-notice--error" role="alert" style={{ marginTop: 'var(--sp-4)', marginBottom: 0 }}>
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{problems.length === 1 ? problems[0] : <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>}</span>
          </div>
        )}
        {dirty && !problems.length && (
          <div className="mx-notice mx-notice--gold" role="status" style={{ marginTop: 'var(--sp-4)', marginBottom: 0 }}>
            <Eye size={16} aria-hidden="true" />
            <span>
              {previewError ? previewError
                : previewing || !preview ? 'Working out what these rules would do…'
                  : (
                    <>
                      <strong>Preview, not saved yet.</strong> With these rules: {preview.summary.bestseller} Bestseller, {preview.summary.popular} Popular, {preview.summary.new} New
                      {' '}(saved rules: {saved.summary.bestseller}, {saved.summary.popular}, {saved.summary.new}).
                    </>
                  )}
            </span>
          </div>
        )}
      </WorkspaceCard>

      <WorkspaceCard
        id="mx-leaderboard"
        icon={TrendingUp}
        title="Leaderboard"
        subtitle={`${preview ? 'Preview · ' : ''}Last ${days} days · ranked by units sold`}
      >
        {s.unitsSold === 0 && (
          <div className="mx-notice">
            <Info size={16} aria-hidden="true" />
            <span>
              No paid orders in the last {days} days, so nothing qualifies on sales yet. Wishlist saves and launch dates still
              earn Popular and New.{canWrite && days < 365 ? ' A longer sales window previews older sales.' : ''}
            </span>
          </div>
        )}
        <div className="mx-toolbar">
          <div className="mx-chips" role="group" aria-label="Filter by category">
            {['ALL', ...families].map((f) => (
              <button key={f} type="button" className="mx-chip" aria-pressed={family === f} onClick={() => setFamily(f)}>
                {f === 'ALL' ? 'All' : FAMILY_LABELS[f] || f}
                <span className="mx-chip__count">{f === 'ALL' ? view.rows.length : view.rows.filter((r) => r.family === f).length}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="mx-table-wrap">
          <table className="modern-table mx-table">
            <thead>
              <tr>
                <th scope="col" className="num">#</th>
                <th scope="col">Product</th>
                <th scope="col" className="num">Units</th>
                <th scope="col" className="num">Revenue</th>
                <th scope="col" className="num">Wishlists</th>
                <th scope="col">In its category</th>
                <th scope="col">Card badge</th>
                <th scope="col">Why</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} className={!r.unitsSold && !r.badge ? 'mx-row--dim' : undefined}>
                  <td className="num mx-rank">{i + 1}</td>
                  <td><ProductCell product={r} meta={r.category || FAMILY_SINGULAR[r.family]} small /></td>
                  <td className="num">{r.unitsSold.toLocaleString('en-ZA')}</td>
                  <td className="num">{r.revenue ? money(r.revenue) : '—'}</td>
                  <td className="num">{r.wishlistSaves || '—'}</td>
                  <td className="mx-small">{r.familyRank ? `#${r.familyRank} of ${r.familySellers}` : <span className="mx-muted">No sales</span>}</td>
                  <td>
                    {r.manualBadge ? (
                      <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <BadgePill badge={r.manualBadge} title="Set by hand in the product editor" />
                        {r.autoBadge && !sameBadge(r.manualBadge, r.autoBadge) && (
                          <BadgePill badge={r.autoBadge} hidden title="Earned automatically, hidden by the hand-set badge" />
                        )}
                      </span>
                    ) : r.autoBadge ? <BadgePill badge={r.autoBadge} /> : <span className="mx-muted">—</span>}
                  </td>
                  <td className="mx-why">
                    {!r.manualBadge ? r.autoReason || ''
                      : !r.autoBadge ? 'Set by hand'
                        : sameBadge(r.manualBadge, r.autoBadge) ? `Set by hand; also earned: ${r.autoReason}`
                          : `Set by hand; would otherwise be ${r.autoBadge.toLowerCase()}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </WorkspaceCard>
    </div>
  );
}
