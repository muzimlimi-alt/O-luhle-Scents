import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Gift, Package, Tag, CalendarClock, Globe, Plus, Minus, Trash2, ArrowUp, ArrowDown,
  Search, Loader2, AlertCircle, AlertTriangle,
} from 'lucide-react';
import { Drawer } from './Drawer';
import { FormField } from './FormField';
import { WorkspaceCard } from './WorkspaceCard';
import { ImageSlot } from './ImageSlot';
import { giftSetsApi } from '../services/api';
import { useMessaging } from '../context/MessagingContext';

const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');
const imageUrl = (name) => (name ? `${API_ORIGIN}/images/products/${name}` : null);
export const rand = (n) => `R${Number(n || 0).toLocaleString('en-ZA', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

// <input type="datetime-local"> works in local time without a zone.
const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);

const EMPTY = {
  name: '', theme: '', shortDescription: '', description: '',
  price: '', sku: '', launchDate: '', retirementDate: '',
  isFeatured: false, featuredOrder: '0', giftOrder: '0', metaTitle: '', metaDescription: '',
};

/**
 * Create / edit a gift set: details, contents, price, availability, SEO.
 * Prices shown here are for guidance; the server re-reads every price.
 *
 * Props: isOpen, onClose, set (null = new), onSaved(savedSet)
 */
export function GiftSetDrawer({ isOpen, onClose, set = null, onSaved }) {
  const { showMessage } = useMessaging();
  const isEdit = !!set;

  const [form, setForm] = useState(EMPTY);
  const [items, setItems] = useState([]); // [{ productId, variantId, quantity, name, size, price, available, image, status }]
  const [image, setImage] = useState({ file: null, existing: null });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [collapsed, setCollapsed] = useState({});
  const toggle = (id) => setCollapsed((p) => ({ ...p, [id]: !p[id] }));

  // Hydrate on open.
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setCollapsed({});
    if (set) {
      setForm({
        name: set.name || '',
        theme: set.theme || '',
        shortDescription: set.shortDescription || '',
        description: set.description || '',
        price: set.setPrice != null ? String(set.setPrice) : '',
        sku: set.variants?.[0]?.sku || '',
        launchDate: toLocalInput(set.launchDate),
        retirementDate: toLocalInput(set.retirementDate),
        isFeatured: !!set.isFeatured,
        featuredOrder: String(set.featuredOrder ?? 0),
        giftOrder: String(set.giftOrder ?? 0),
        metaTitle: set.metaTitle || '',
        metaDescription: set.metaDescription || '',
      });
      setItems((set.items || []).map((i) => ({
        productId: i.productId,
        variantId: i.variantId,
        quantity: i.quantity,
        name: i.product?.name,
        size: i.variant?.size,
        price: i.variant?.price ?? 0,
        available: i.variant?.available ?? 0,
        image: i.product?.primaryImage,
        status: i.product?.status,
      })));
      setImage({ file: null, existing: set.primaryImage || null });
    } else {
      setForm(EMPTY);
      setItems([]);
      setImage({ file: null, existing: null });
    }
  }, [isOpen, set]);

  const previewUrl = useMemo(
    () => (image.file ? URL.createObjectURL(image.file) : imageUrl(image.existing)),
    [image],
  );
  useEffect(() => () => { if (previewUrl?.startsWith('blob:')) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const set$ = (key) => (e) => {
    const v = e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e;
    setForm((p) => ({ ...p, [key]: v }));
  };

  // ── Contents ──
  const contentsValue = useMemo(() => items.reduce((s, i) => s + Number(i.price) * i.quantity, 0), [items]);
  const buildable = items.length ? Math.min(...items.map((i) => Math.floor(i.available / i.quantity))) : 0;
  const price = Number(form.price);
  const saving$ = price > 0 && contentsValue > price ? contentsValue - price : 0;

  const addItem = (product, variant) => {
    setItems((prev) => {
      const at = prev.findIndex((i) => i.variantId === variant.id);
      if (at >= 0) return prev.map((i, idx) => (idx === at ? { ...i, quantity: Math.min(99, i.quantity + 1) } : i));
      return [...prev, {
        productId: product.id, variantId: variant.id, quantity: 1,
        name: product.name, size: variant.size, price: variant.price, available: variant.available,
        image: product.primaryImage, status: product.status,
      }];
    });
  };
  const setQty = (idx, q) => setItems((p) => p.map((i, n) => (n === idx ? { ...i, quantity: Math.max(1, Math.min(99, q || 1)) } : i)));
  const move = (idx, dir) => setItems((p) => {
    const next = [...p];
    const to = idx + dir;
    if (to < 0 || to >= next.length) return p;
    [next[idx], next[to]] = [next[to], next[idx]];
    return next;
  });
  const remove = (idx) => setItems((p) => p.filter((_, n) => n !== idx));

  // ── Save ──
  const save = async (publish = false) => {
    if (!form.name.trim()) { setError('Give the gift set a name.'); return; }
    if (!(price > 0)) { setError('Enter a set price greater than R0.'); return; }
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name.trim(),
        theme: form.theme,
        shortDescription: form.shortDescription,
        description: form.description,
        price,
        sku: form.sku || undefined,
        launchDate: fromLocalInput(form.launchDate),
        retirementDate: fromLocalInput(form.retirementDate),
        isFeatured: form.isFeatured,
        featuredOrder: Number(form.featuredOrder) || 0,
        giftOrder: Number(form.giftOrder) || 0,
        metaTitle: form.metaTitle,
        metaDescription: form.metaDescription,
        items: items.map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity })),
      };
      let saved = isEdit ? await giftSetsApi.update(set.id, payload) : await giftSetsApi.create(payload);

      // Image: upload a new one, or clear a removed one.
      if (image.file) saved = await giftSetsApi.uploadImage(saved.id, image.file);
      else if (isEdit && !image.existing && set.primaryImage) saved = await giftSetsApi.uploadImage(saved.id, null);

      if (publish && saved.status !== 'ACTIVE') saved = await giftSetsApi.setStatus(saved.id, 'ACTIVE');

      if (saved.unpublishedReason) {
        showMessage('warning', 'Moved to draft', saved.unpublishedReason);
      } else {
        showMessage('success', isEdit ? 'Gift set saved' : 'Gift set created',
          publish ? 'It is now live on the storefront.' : (saved.status === 'ACTIVE' ? 'Changes are live.' : 'Saved as a draft.'));
      }
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(err?.message || 'Could not save the gift set.');
    } finally {
      setSaving(false);
    }
  };

  const footer = (
    <>
      <button type="button" className="btn" onClick={onClose} disabled={saving}>Cancel</button>
      <button type="button" className={`btn ${set?.status === 'ACTIVE' ? 'btn--primary' : ''}`} onClick={() => save(false)} disabled={saving} style={{ marginLeft: 'auto' }}>
        {saving ? <><Loader2 size={14} className="spin" /> Saving…</> : (set?.status === 'ACTIVE' ? 'Save changes' : 'Save draft')}
      </button>
      {set?.status !== 'ACTIVE' && (
        <button type="button" className="btn btn--primary" onClick={() => save(true)} disabled={saving || !items.length}
          title={!items.length ? 'Add at least one item first' : undefined}>
          Save &amp; publish
        </button>
      )}
    </>
  );

  return (
    <Drawer
      isOpen={isOpen}
      onClose={saving ? () => {} : onClose}
      eyebrow={isEdit ? 'Edit gift set' : 'New gift set'}
      title={isEdit ? set?.name || 'Edit gift set' : 'Create gift set'}
      width={720}
      footer={footer}
    >
      <form id="gift-set-form" onSubmit={(e) => { e.preventDefault(); save(false); }} noValidate>
        {error && (
          <div className="gs-error" role="alert"><AlertCircle size={16} /> <span>{error}</span></div>
        )}

        <div className="ws-stack">
          <WorkspaceCard id="gs-basics" icon={Gift} title="Basics" subtitle="Name, theme and description"
            nested as="section" collapsed={!!collapsed.basics} onToggle={() => toggle('basics')}>
            <FormField label="Name" required id="gs-name">
              <input id="gs-name" type="text" value={form.name} onChange={set$('name')} maxLength={150} placeholder="e.g. The Evening Ritual" autoComplete="off" />
            </FormField>
            <div className="ws-row">
              <FormField label="Theme" id="gs-theme" hint="e.g. Valentine's, Discovery, For Him">
                <input id="gs-theme" type="text" value={form.theme} onChange={set$('theme')} maxLength={150} />
              </FormField>
              <FormField label="SKU" id="gs-sku" hint="Leave empty to create one">
                <input id="gs-sku" type="text" value={form.sku} onChange={set$('sku')} maxLength={100} />
              </FormField>
            </div>
            <FormField label="Short description" id="gs-short" hint="One line for cards and listings">
              <input id="gs-short" type="text" value={form.shortDescription} onChange={set$('shortDescription')} maxLength={300} />
            </FormField>
            <FormField label="Description" id="gs-desc" hint="Shown on the gift set's page">
              <textarea id="gs-desc" rows={4} value={form.description} onChange={set$('description')} maxLength={5000} />
            </FormField>
            <div className="gs-image">
              <span className="form-field__label">Main image</span>
              <ImageSlot
                label="Gift set image"
                imageUrl={previewUrl}
                onUpload={(file) => setImage({ file, existing: null })}
                onRemove={() => setImage({ file: null, existing: null })}
                accept="image/png,image/jpeg,image/webp"
                aspectRatio="4 / 5"
                maxWidth="240px"
                uploading={saving}
              />
            </div>
          </WorkspaceCard>

          <WorkspaceCard id="gs-contents" icon={Package} title="What's inside"
            subtitle={items.length ? `${items.reduce((s, i) => s + i.quantity, 0)} items · bought separately ${rand(contentsValue)}` : 'Add products from the catalogue'}
            nested as="section" collapsed={!!collapsed.contents} onToggle={() => toggle('contents')}>
            <CataloguePicker onPick={addItem} chosen={items} />

            {items.length === 0 ? (
              <p className="gs-muted">Nothing in this set yet. Search above and pick a size to add it.</p>
            ) : (
              <ol className="gs-items" aria-label="Gift set contents">
                {items.map((i, idx) => {
                  const short = i.available < i.quantity;
                  return (
                    <li key={i.variantId} className="gs-item">
                      <div className="gs-item__thumb">{i.image ? <img src={imageUrl(i.image)} alt="" /> : <Package size={18} aria-hidden="true" />}</div>
                      <div className="gs-item__info">
                        <span className="gs-item__name">{i.name}</span>
                        <span className="gs-item__meta">
                          {i.size} · {rand(i.price)} each ·{' '}
                          <span className={short ? 'gs-warn' : ''}>{i.available} in stock</span>
                          {i.status && i.status !== 'ACTIVE' && <span className="gs-warn"> · {i.status.toLowerCase()} product</span>}
                        </span>
                      </div>
                      <div className="gs-qty" role="group" aria-label={`Quantity of ${i.name}`}>
                        <button type="button" className="gs-icon-btn" onClick={() => setQty(idx, i.quantity - 1)} disabled={i.quantity <= 1} aria-label="One fewer"><Minus size={14} /></button>
                        <input type="number" min="1" max="99" value={i.quantity} onChange={(e) => setQty(idx, parseInt(e.target.value, 10))} aria-label="Quantity" />
                        <button type="button" className="gs-icon-btn" onClick={() => setQty(idx, i.quantity + 1)} disabled={i.quantity >= 99} aria-label="One more"><Plus size={14} /></button>
                      </div>
                      <div className="gs-item__actions">
                        <button type="button" className="gs-icon-btn" onClick={() => move(idx, -1)} disabled={idx === 0} aria-label={`Move ${i.name} up`}><ArrowUp size={14} /></button>
                        <button type="button" className="gs-icon-btn" onClick={() => move(idx, 1)} disabled={idx === items.length - 1} aria-label={`Move ${i.name} down`}><ArrowDown size={14} /></button>
                        <button type="button" className="gs-icon-btn gs-icon-btn--danger" onClick={() => remove(idx)} aria-label={`Remove ${i.name}`}><Trash2 size={14} /></button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </WorkspaceCard>

          <WorkspaceCard id="gs-pricing" icon={Tag} title="Price" subtitle="What the customer pays for the whole set"
            nested as="section" collapsed={!!collapsed.pricing} onToggle={() => toggle('pricing')}>
            <div className="ws-row">
              <FormField label="Set price (R)" required id="gs-price">
                <input id="gs-price" type="number" min="1" step="0.01" inputMode="decimal" value={form.price} onChange={set$('price')} />
              </FormField>
              <div className="gs-sum" aria-live="polite">
                <span>Bought separately <b>{rand(contentsValue)}</b></span>
                {saving$ > 0 && <span className="gs-good">Customer saves <b>{rand(saving$)}</b> ({Math.round((saving$ / contentsValue) * 100)}%)</span>}
                {price > 0 && contentsValue > 0 && price >= contentsValue && (
                  <span className="gs-warn"><AlertTriangle size={13} aria-hidden="true" /> The set costs the same or more than buying the items separately.</span>
                )}
              </div>
            </div>
            <p className="gs-muted">
              Storewide promotions and coupons don't apply to gift sets. A promotion only applies if it targets
              this gift set (by product, category or collection).
            </p>
          </WorkspaceCard>

          <WorkspaceCard id="gs-availability" icon={CalendarClock} title="Availability"
            subtitle={items.length ? `Stock for ${buildable} complete set${buildable === 1 ? '' : 's'}` : 'Dates and featuring'}
            nested as="section" collapsed={!!collapsed.availability} onToggle={() => toggle('availability')}>
            <div className="ws-row">
              <FormField label="On sale from" id="gs-start" hint="Empty = as soon as it's published">
                <input id="gs-start" type="datetime-local" value={form.launchDate} onChange={set$('launchDate')} />
              </FormField>
              <FormField label="On sale until" id="gs-end" hint="Empty = no end date">
                <input id="gs-end" type="datetime-local" value={form.retirementDate} onChange={set$('retirementDate')} />
              </FormField>
            </div>
            <FormField label={'Position in “Gifted by TOCA”'} id="gs-gift-order"
              hint="Live gift sets always appear in this homepage section. Lower numbers appear first.">
              <input id="gs-gift-order" type="number" min="0" max="9999" value={form.giftOrder} onChange={set$('giftOrder')} />
            </FormField>
            <label className="gs-check">
              <input type="checkbox" checked={form.isFeatured} onChange={set$('isFeatured')} />
              <span>Featured: show first in the shop and in Favourites</span>
            </label>
            {form.isFeatured && (
              <FormField label="Featured order" id="gs-order" hint="Lower numbers appear first">
                <input id="gs-order" type="number" min="0" max="9999" value={form.featuredOrder} onChange={set$('featuredOrder')} />
              </FormField>
            )}
            <p className="gs-muted">
              Stock comes from the items inside: a set can only be bought while every item is in stock. Buying a set
              reserves and then deducts those items.
            </p>
          </WorkspaceCard>

          <WorkspaceCard id="gs-seo" icon={Globe} title="Search engines" subtitle="Optional title and description"
            nested as="section" collapsed={collapsed.seo ?? true} onToggle={() => setCollapsed((p) => ({ ...p, seo: !(p.seo ?? true) }))}>
            <FormField label={`SEO title (${form.metaTitle.length}/70)`} id="gs-meta-title" hint="Defaults to the name">
              <input id="gs-meta-title" type="text" value={form.metaTitle} onChange={set$('metaTitle')} maxLength={70} />
            </FormField>
            <FormField label={`SEO description (${form.metaDescription.length}/180)`} id="gs-meta-desc" hint="Defaults to the short description">
              <textarea id="gs-meta-desc" rows={2} value={form.metaDescription} onChange={set$('metaDescription')} maxLength={180} />
            </FormField>
          </WorkspaceCard>
        </div>
      </form>

      <style dangerouslySetInnerHTML={{ __html: GS_DRAWER_CSS }} />
    </Drawer>
  );
}

// Search the catalogue and add a size. Debounced; shows price and stock.
function CataloguePicker({ onPick, chosen }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState(null);
  const seq = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); setErr(null); return undefined; }
    const my = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const r = await giftSetsApi.searchCatalogue(term);
        if (my === seq.current) { setResults(r.products || []); setErr(null); }
      } catch (e) {
        if (my === seq.current) setErr(e.message);
      } finally {
        if (my === seq.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const inSet = new Set(chosen.map((i) => i.variantId));

  return (
    <div className="gs-picker">
      <label className="vh" htmlFor="gs-search">Search products to add</label>
      <div className="gs-picker__input">
        <Search size={15} aria-hidden="true" />
        <input id="gs-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products or SKUs to add…" autoComplete="off" />
        {loading && <Loader2 size={14} className="spin" aria-label="Searching" />}
      </div>
      {err && <p className="gs-warn" role="alert">{err}</p>}
      {q.trim().length >= 2 && !loading && !err && results.length === 0 && <p className="gs-muted">No products match "{q.trim()}".</p>}
      {results.length > 0 && (
        <ul className="gs-results" aria-label="Search results">
          {results.map((p) => (
            <li key={p.id} className="gs-result">
              <span className="gs-result__name">{p.name}{p.status !== 'ACTIVE' && <em> · {p.status.toLowerCase()}</em>}</span>
              <span className="gs-result__sizes">
                {p.variants.length === 0 && <span className="gs-muted">No sizes</span>}
                {p.variants.map((v) => (
                  <button key={v.id} type="button" className="gs-size" onClick={() => onPick(p, v)}
                    aria-label={`Add ${p.name} ${v.size}, ${rand(v.price)}, ${v.available} in stock`}>
                    <Plus size={12} aria-hidden="true" /> {v.size} · {rand(v.price)}
                    <span className={v.available > 0 ? 'gs-size__stock' : 'gs-size__stock gs-warn'}>{v.available} in stock</span>
                    {inSet.has(v.id) && <span className="gs-size__in">in set</span>}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const GS_DRAWER_CSS = `
  .gs-error { display: flex; gap: var(--sp-2); align-items: flex-start; padding: var(--sp-3); margin-bottom: var(--sp-4);
    border: 1px solid rgba(239, 68, 68, .4); background: rgba(239, 68, 68, .08); border-radius: var(--r); color: var(--text-primary); font-size: .86rem; }
  .gs-muted { color: var(--text-muted); font-size: .8rem; line-height: 1.5; margin: var(--sp-2) 0 0; }
  .gs-warn { color: var(--color-warning, #e0a43b); }
  .gs-good { color: var(--color-success, #4cb782); }
  .gs-image { display: grid; gap: var(--sp-2); }
  .gs-check { display: flex; align-items: center; gap: var(--sp-3); min-height: 44px; cursor: pointer; font-size: .88rem; color: var(--text-secondary); }
  .gs-check input { width: 18px; height: 18px; accent-color: var(--y-base); }

  .gs-picker { display: grid; gap: var(--sp-2); margin-bottom: var(--sp-4); }
  .gs-picker__input { position: relative; display: flex; align-items: center; gap: var(--sp-2); padding: 0 var(--sp-3);
    min-height: 44px; border: 1px solid var(--border-default); border-radius: var(--r); background: var(--bg-surface); color: var(--text-muted); }
  .gs-picker__input:focus-within { border-color: var(--y-base); }
  .gs-picker__input input { flex: 1; min-width: 0; background: none; border: 0; outline: none; color: var(--text-primary); font: inherit; font-size: .88rem; }
  .gs-results { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; max-height: 280px; overflow-y: auto;
    border: 1px solid var(--border-low); border-radius: var(--r); }
  .gs-result { display: grid; gap: var(--sp-2); padding: var(--sp-3); border-bottom: 1px solid var(--border-low); }
  .gs-result:last-child { border-bottom: 0; }
  .gs-result__name { font-size: .88rem; color: var(--text-primary); }
  .gs-result__name em { color: var(--text-muted); font-style: normal; font-size: .78rem; }
  .gs-result__sizes { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  .gs-size { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 var(--sp-3); border-radius: var(--r-pill);
    border: 1px solid var(--border-default); background: none; color: var(--text-secondary); font-size: .8rem; cursor: pointer; }
  .gs-size:hover, .gs-size:focus-visible { border-color: var(--y-base); color: var(--text-primary); outline: none; }
  .gs-size__stock { color: var(--text-muted); font-size: .72rem; }
  .gs-size__in { font-size: .66rem; letter-spacing: .08em; text-transform: uppercase; color: var(--y-base); }

  .gs-items { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sp-2); }
  .gs-item { display: grid; grid-template-columns: 44px 1fr; grid-template-areas: "thumb info" "qty actions"; gap: var(--sp-2) var(--sp-3);
    align-items: center; padding: var(--sp-3); border: 1px solid var(--border-low); border-radius: var(--r); background: var(--bg-surface); }
  .gs-item__thumb { grid-area: thumb; width: 44px; height: 44px; border-radius: 6px; overflow: hidden; display: grid; place-items: center;
    background: var(--bg-elevated); color: var(--text-muted); }
  .gs-item__thumb img { width: 100%; height: 100%; object-fit: cover; }
  .gs-item__info { grid-area: info; display: grid; gap: 2px; min-width: 0; }
  .gs-item__name { font-size: .88rem; color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gs-item__meta { font-size: .74rem; color: var(--text-muted); }
  .gs-qty { grid-area: qty; display: inline-flex; align-items: center; gap: 4px; }
  .gs-qty input { width: 52px; min-height: 40px; text-align: center; background: var(--bg-elevated); border: 1px solid var(--border-default);
    border-radius: var(--r); color: var(--text-primary); font: inherit; }
  .gs-item__actions { grid-area: actions; display: inline-flex; gap: 4px; justify-self: end; }
  .gs-icon-btn { display: inline-grid; place-items: center; width: 40px; height: 40px; border-radius: var(--r); border: 1px solid var(--border-low);
    background: none; color: var(--text-secondary); cursor: pointer; }
  .gs-icon-btn:hover:not(:disabled), .gs-icon-btn:focus-visible { border-color: var(--y-base); color: var(--y-base); outline: none; }
  .gs-icon-btn:disabled { opacity: .35; cursor: default; }
  .gs-icon-btn--danger:hover:not(:disabled) { border-color: rgba(239, 68, 68, .6); color: #ef4444; }

  .gs-sum { display: grid; gap: 4px; align-content: center; font-size: .84rem; color: var(--text-secondary); }
  .gs-sum b { color: var(--text-primary); font-weight: 500; }
  .gs-sum .gs-warn { display: inline-flex; gap: 6px; align-items: flex-start; font-size: .78rem; }

  @media (min-width: 640px) {
    .gs-item { grid-template-columns: 44px 1fr auto auto; grid-template-areas: "thumb info qty actions"; }
  }
`;

export default GiftSetDrawer;
