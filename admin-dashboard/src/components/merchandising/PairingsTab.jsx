import { useEffect, useMemo, useState } from 'react';
import { Link2, Plus, X, Search, Info, Layers, CircleSlash } from 'lucide-react';
import { scentDiscoveryApi } from '../../services/api';
import { WorkspaceCard } from '../WorkspaceCard';
import { useMessaging } from '../../context/MessagingContext';
import { FAMILY_SINGULAR, ProductCell, ProductSelect, plural } from './shared';

export function PairingsTab({ ov, reload, canWrite, focus, goTo }) {
  const { showMessage } = useMessaging();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [q, setQ] = useState('');

  // "Pair it" elsewhere on the page lands here with that product chosen.
  useEffect(() => {
    if (focus?.tab === 'pairings' && focus.productId) { setA(focus.productId); setB(''); }
  }, [focus]);

  const products = ov.products;
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const partnersOf = (id) => new Set(ov.pairings.flatMap((l) => (l.a.id === id ? [l.b.id] : l.b.id === id ? [l.a.id] : [])));
  const bChoices = useMemo(() => {
    if (!a) return products;
    const taken = partnersOf(a);
    return products.filter((p) => p.id !== a && !taken.has(p.id));
  }, [products, a, ov.pairings]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    if (!a || !b) return;
    setBusy(true);
    try {
      await scentDiscoveryApi.addPairing(a, b);
      showMessage('success', 'Pairing added', `${byId.get(a)?.name} and ${byId.get(b)?.name} now suggest each other.`);
      setB('');
      await reload();
    } catch (err) {
      showMessage('error', 'Could not pair them', err.message || 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (pair) => {
    setRemoving(pair.id);
    try {
      await scentDiscoveryApi.removePairing(pair.id);
      showMessage('success', 'Pairing removed', `${pair.a.name} and ${pair.b.name} are no longer paired.`);
      await reload();
    } catch (err) {
      showMessage('error', 'Could not remove it', err.message || 'Please try again.');
    } finally {
      setRemoving(null);
    }
  };

  const term = q.trim().toLowerCase();
  const pairs = ov.pairings.filter((l) => !term || [l.a.name, l.b.name].some((n) => n.toLowerCase().includes(term)));
  const empty = products.filter((p) => p.live && p.pairing.shown === 0);
  const rules = ov.pairingRules;
  const meta = (p) => [p.category || FAMILY_SINGULAR[p.family], p.status !== 'ACTIVE' ? p.status.toLowerCase() : null].filter(Boolean).join(' · ');

  return (
    <div className="mx-body">
      {canWrite && (
        <WorkspaceCard id="mx-pair-new" icon={Link2} title="Pair two products" subtitle="Each pairing shows on both product pages, ahead of automatic suggestions">
          <p className="mx-hint">
            Pair across categories for the strongest "Complete the Scent Experience" row: a perfume with the candle or bath salt
            that shares its mood. A product can have up to 12 pairings; its page shows the first {rules.limit}.
          </p>
          <div className="mx-pair-form">
            <ProductSelect id="mx-pair-a" label="This product" products={products} value={a} onChange={(v) => { setA(v); setB(''); }} />
            <span className="mx-pair-form__link" aria-hidden="true"><Link2 size={18} /></span>
            <ProductSelect id="mx-pair-b" label="Pairs with" products={bChoices} value={b} onChange={setB} disabled={!a} placeholder={a ? 'Choose a product…' : 'Choose the first product'} />
            <button type="button" className="btn btn--primary" onClick={add} disabled={!a || !b || busy}>
              <Plus size={16} /> {busy ? 'Pairing...' : 'Pair them'}
            </button>
          </div>
        </WorkspaceCard>
      )}

      <div className="mx-grid-2">
        <WorkspaceCard id="mx-pairs" icon={Link2} title="Curated pairings" subtitle={plural(ov.pairings.length, 'pairing')}>
          {ov.pairings.length > 4 && (
            <div className="mx-toolbar">
              <div className="mx-search">
                <Search size={15} aria-hidden="true" />
                <label className="vh-mx" htmlFor="mx-pair-search">Search pairings</label>
                <input id="mx-pair-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pairings…" autoComplete="off" />
              </div>
            </div>
          )}
          {ov.pairings.length === 0 ? (
            <div className="mx-notice" style={{ marginBottom: 0 }}><Info size={16} aria-hidden="true" /><span>No curated pairings yet. Product pages fill their row automatically, under the Recommendations rules.</span></div>
          ) : pairs.length === 0 ? (
            <div className="mx-notice" style={{ marginBottom: 0 }}><Info size={16} aria-hidden="true" /><span>No pairings match "{q.trim()}".</span></div>
          ) : (
            <ul className="mx-list">
              {pairs.map((l) => (
                <li key={l.id} className="mx-item">
                  <div className="mx-item__main mx-pair">
                    <ProductCell product={l.a} meta={meta(l.a)} small />
                    <Link2 size={16} className="mx-pair__link" aria-label="paired with" />
                    <ProductCell product={l.b} meta={meta(l.b)} small />
                    {canWrite && (
                      <button
                        type="button"
                        className="btn btn--sm btn--outline mx-icon-btn"
                        onClick={() => remove(l)}
                        disabled={removing === l.id}
                        aria-label={`Unpair ${l.a.name} and ${l.b.name}`}
                        title="Unpair"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </WorkspaceCard>

        <WorkspaceCard id="mx-pair-gaps" icon={CircleSlash} title="Nothing to suggest" subtitle={`${plural(empty.length, 'live product page')} without a "Complete the Scent Experience" row`}>
          {empty.length === 0 ? (
            <div className="mx-notice" style={{ marginBottom: 0 }}><Info size={16} aria-hidden="true" /><span>Every live product page has suggestions.</span></div>
          ) : (
            <>
              <p className="mx-hint">
                These pages hide the row. Give the product a scent family that other {rules.crossCategoryOnly ? 'categories' : 'products'} share,
                or pair it by hand.
              </p>
              <ul className="mx-list">
                {empty.map((p) => (
                  <li key={p.id} className="mx-item">
                    <div className="mx-item__main">
                      <ProductCell
                        product={p}
                        meta={p.families.length
                          ? `${p.scentFamily}: no ${rules.crossCategoryOnly ? 'other-category ' : ''}matches`
                          : `${FAMILY_SINGULAR[p.family] || ''} · no scent family`}
                        small
                      />
                    </div>
                    <div className="mx-item__controls">
                      {!p.families.length && (
                        <button type="button" className="btn btn--sm btn--outline" onClick={() => goTo('profiles', { filter: 'no-family' })}>
                          <Layers size={13} aria-hidden="true" /> Set family
                        </button>
                      )}
                      {canWrite && (
                        <button type="button" className="btn btn--sm btn--outline" onClick={() => { setA(p.id); setB(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                          <Link2 size={13} aria-hidden="true" /> Pair it
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </WorkspaceCard>
      </div>
    </div>
  );
}
