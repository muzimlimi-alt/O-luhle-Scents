import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Layers, Compass, Search, Pencil, Link2, Info, Droplets, Sparkles, Users } from 'lucide-react';
import { scentDiscoveryApi } from '../../services/api';
import { WorkspaceCard } from '../WorkspaceCard';
import { KpiCard } from '../KpiCard';
import { useMessaging } from '../../context/MessagingContext';
import { API_ORIGIN, FAMILY_SINGULAR, ProductCell, plural } from './shared';

const noteCount = (p) => p.notes.top.length + p.notes.heart.length + p.notes.base.length;

const FILTERS = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'no-family', label: 'No scent family', test: (p) => p.families.length === 0 },
  { id: 'no-notes', label: 'Perfumes without notes', test: (p) => p.family === 'PERFUME' && noteCount(p) === 0 },
  { id: 'no-pairings', label: 'Nothing to suggest', test: (p) => p.live && p.pairing.shown === 0 },
];

const QUIZ_LABELS = {
  categories: { perfume: 'Perfume', candles: 'Candles', 'bath-salts': 'Bath salts' },
  occasions: { everyday: 'Everyday', evening: 'Evening out', gift: 'A gift', home: 'For the home' },
  budgets: { '0-500': 'Under R500', '500-1000': 'R500 to R1 000', '1000-2000': 'R1 000 to R2 000', any: 'No limit' },
};

function NotesCell({ notes }) {
  const tiers = [['Top', notes.top], ['Heart', notes.heart], ['Base', notes.base]].filter(([, list]) => list.length);
  if (!tiers.length) return <span className="mx-muted mx-small">No notes</span>;
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      {tiers.map(([tier, list]) => (
        <div key={tier} className="mx-notes">
          <span className="mx-tier">{tier}</span>
          {list.slice(0, 3).map((n) => <span key={n} className="mx-note">{n}</span>)}
          {list.length > 3 && <span className="mx-note" title={list.slice(3).join(', ')}>+{list.length - 3}</span>}
        </div>
      ))}
    </div>
  );
}

function Bars({ items, total, labels = {}, extra }) {
  if (!items.length) return <p className="mx-small mx-muted">No answers yet.</p>;
  const max = Math.max(...items.map((i) => i.count), 1);
  return (
    <div className="mx-bars">
      {items.map((i) => (
        <div key={i.value} className="mx-bar-row">
          <span className="mx-bar-row__label" title={labels[i.value] || i.value}>{labels[i.value] || i.value}</span>
          <span className="mx-bar" role="img" aria-label={`${i.count} of ${total}`}><span style={{ width: `${(i.count / max) * 100}%` }} /></span>
          <span className="mx-bar-row__value">{i.count}</span>
          {extra && <span className="mx-small mx-muted" style={{ gridColumn: '1 / -1', marginTop: -6 }}>{extra(i)}</span>}
        </div>
      ))}
    </div>
  );
}

export function ScentProfilesTab({ ov, reload, canWrite, focus, goTo }) {
  const { showMessage } = useMessaging();
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [savingId, setSavingId] = useState(null);

  // Another tab can open this one on a filter ("Set scent family" → No scent family).
  useEffect(() => {
    if (focus?.tab === 'profiles' && focus.filter) setFilter(focus.filter);
  }, [focus]);

  const products = ov.products;
  const live = products.filter((p) => p.live);
  const perfumes = products.filter((p) => p.family === 'PERFUME');
  const familyNames = ov.families.map((f) => f.name);
  const familyByLower = useMemo(() => new Map(ov.families.map((f) => [f.name.toLowerCase(), f])), [ov.families]);

  const term = q.trim().toLowerCase();
  const visible = useMemo(() => {
    const test = (FILTERS.find((f) => f.id === filter) || FILTERS[0]).test;
    return products.filter(test).filter((p) => !term || [
      p.name, p.category, p.scentFamily, p.characteristic, ...p.notes.top, ...p.notes.heart, ...p.notes.base,
    ].some((v) => (v || '').toLowerCase().includes(term)));
  }, [products, filter, term]);

  const setFamily = async (p, value) => {
    setSavingId(p.id);
    try {
      const res = await scentDiscoveryApi.setProductFamily(p.id, value);
      showMessage('success', 'Scent family saved', res.scentFamily ? `${p.name} is now ${res.scentFamily}.` : `${p.name} no longer has a scent family.`);
      await reload();
    } catch (err) {
      showMessage('error', 'Save failed', err.message || 'Please try again.');
    } finally {
      setSavingId(null);
    }
  };

  const quiz = ov.quiz;
  const liveByFamily = new Map(ov.families.map((f) => [f.name.toLowerCase(), f.live]));

  return (
    <div className="mx-body">
      <div className="kpi-grid-responsive">
        <KpiCard label="With a scent family" value={`${products.filter((p) => p.families.length).length} of ${products.length}`} icon={<Layers size={16} />} footnote="Products, drafts included" />
        <KpiCard label="Perfumes with notes" value={`${perfumes.filter((p) => noteCount(p) > 0).length} of ${perfumes.length}`} icon={<Droplets size={16} />} footnote="Top, heart and base notes" />
        <KpiCard label="Pages with suggestions" value={`${live.filter((p) => p.pairing.shown > 0).length} of ${live.length}`} icon={<Sparkles size={16} />} footnote='"Complete the Scent Experience" row' />
        <KpiCard label="Saved quiz profiles" value={String(quiz.profiles)} icon={<Users size={16} />} footnote="Signed-in customers who took the quiz" />
      </div>

      <WorkspaceCard id="mx-profiles" icon={Layers} title="Product scent profiles" subtitle="Each product's family, character line and notes">
        <p className="mx-hint">
          The scent family decides the character line on the product page, which quiz answers find the product, and its automatic
          pairings. Change a family here and it saves straight away. Notes are edited in the product editor.
        </p>
        <div className="mx-toolbar">
          <div className="mx-search">
            <Search size={15} aria-hidden="true" />
            <label className="vh-mx" htmlFor="mx-profile-search">Search products</label>
            <input id="mx-profile-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search names, families or notes…" autoComplete="off" />
          </div>
          <div className="mx-chips" role="group" aria-label="Filter products">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" className="mx-chip" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
                {f.label} <span className="mx-chip__count">{products.filter(f.test).length}</span>
              </button>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <div className="mx-notice"><Info size={16} aria-hidden="true" /><span>No products match this filter.</span></div>
        ) : (
          <div className="mx-table-wrap">
            <table className="modern-table mx-table">
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">Scent family</th>
                  <th scope="col">Character</th>
                  <th scope="col">Notes</th>
                  <th scope="col">On its page</th>
                  <th scope="col"><span className="vh-mx">Edit</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => {
                  const exact = p.scentFamily && familyNames.includes(p.scentFamily);
                  const r = p.pairing.reasons;
                  const why = [r.curated && `${r.curated} curated`, r.scentFamily && `${r.scentFamily} same family`, r.notes && `${r.notes} shared notes`].filter(Boolean).join(', ');
                  return (
                    <tr key={p.id} className={p.live ? undefined : 'mx-row--dim'}>
                      <td>
                        <ProductCell
                          product={p}
                          meta={[p.category || FAMILY_SINGULAR[p.family], p.status !== 'ACTIVE' ? p.status.toLowerCase() : !p.live ? 'not live' : null].filter(Boolean).join(' · ')}
                          small
                        />
                      </td>
                      <td>
                        <label className="vh-mx" htmlFor={`mx-sf-${p.id}`}>Scent family for {p.name}</label>
                        <select
                          id={`mx-sf-${p.id}`}
                          className="form-input"
                          value={p.scentFamily || ''}
                          onChange={(e) => setFamily(p, e.target.value)}
                          disabled={!canWrite || savingId === p.id}
                        >
                          <option value="">None</option>
                          {p.scentFamily && !exact && <option value={p.scentFamily}>{p.scentFamily} (not in the list)</option>}
                          {familyNames.map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                      </td>
                      <td className="mx-small">{p.characteristic || <span className="mx-muted">—</span>}</td>
                      <td><NotesCell notes={p.notes} /></td>
                      <td className="mx-small">
                        {!p.live ? <span className="mx-muted">Not live</span>
                          : p.pairing.shown ? <span title={why}>{plural(p.pairing.shown, 'product')}<br /><span className="mx-muted">{why}</span></span>
                            : (
                              <button type="button" className="btn btn--sm btn--outline" onClick={() => goTo('pairings', { productId: p.id })}>
                                <Link2 size={13} aria-hidden="true" /> Pair it
                              </button>
                            )}
                      </td>
                      <td>
                        <Link className="mx-link mx-small" to={`/products?edit=${p.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
                          <Pencil size={12} aria-hidden="true" /> Edit notes
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </WorkspaceCard>

      <WorkspaceCard id="mx-quiz" icon={Compass} title="What customers ask for" subtitle="Discover quiz answers saved by signed-in customers (counts only)">
        {quiz.profiles === 0 ? (
          <div className="mx-notice" style={{ marginBottom: 0 }}>
            <Info size={16} aria-hidden="true" />
            <span>
              No saved quiz results yet. When a signed-in customer finishes the{' '}
              <a className="mx-link" href={`${API_ORIGIN}/discover.html`} target="_blank" rel="noopener noreferrer">Discover quiz</a>,
              {' '}their answers are counted here, so you can see which families people want and whether you stock enough of them.
            </span>
          </div>
        ) : (
          <div className="mx-split">
            <div>
              <h4 className="mx-subhead">Scent families</h4>
              <Bars
                items={quiz.families}
                total={quiz.profiles}
                extra={(i) => {
                  const liveCount = liveByFamily.get(i.value.toLowerCase());
                  if (liveCount === undefined) return familyByLower.has(i.value.toLowerCase()) ? null : 'Not in your family list';
                  return liveCount === 0 ? 'No live products in this family' : `${plural(liveCount, 'live product')}`;
                }}
              />
            </div>
            <div>
              <h4 className="mx-subhead">Occasions</h4>
              <Bars items={quiz.occasions} total={quiz.profiles} labels={QUIZ_LABELS.occasions} />
            </div>
            <div>
              <h4 className="mx-subhead">Looking for</h4>
              <Bars items={quiz.categories} total={quiz.profiles} labels={QUIZ_LABELS.categories} />
            </div>
            <div>
              <h4 className="mx-subhead">Budget</h4>
              <Bars items={quiz.budgets} total={quiz.profiles} labels={QUIZ_LABELS.budgets} />
            </div>
          </div>
        )}
      </WorkspaceCard>
    </div>
  );
}
