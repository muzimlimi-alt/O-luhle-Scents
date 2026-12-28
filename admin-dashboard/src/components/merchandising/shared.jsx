import { useMemo, useState } from 'react';
import { Package, Search } from 'lucide-react';

// Shared pieces for Catalog → Bestsellers & Featured and Catalog → Scent
// Discovery. Styles live in styles/merchandising.css (mx-*).

export const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');

export const FAMILY_ORDER = ['PERFUME', 'CANDLE', 'BATH_SALT', 'HOME_FRAGRANCE', 'ACCESSORY', 'GIFT_SET'];
export const FAMILY_LABELS = {
  PERFUME: 'Perfumes', CANDLE: 'Candles', BATH_SALT: 'Bath salts',
  HOME_FRAGRANCE: 'Home fragrance', ACCESSORY: 'Accessories', GIFT_SET: 'Gift sets',
};
export const FAMILY_SINGULAR = {
  PERFUME: 'Perfume', CANDLE: 'Candle', BATH_SALT: 'Bath salt',
  HOME_FRAGRANCE: 'Home fragrance', ACCESSORY: 'Accessory', GIFT_SET: 'Gift set',
};

export const money = (n) =>
  `R ${Number(n || 0).toLocaleString('en-ZA', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function ProductThumb({ image, small = false }) {
  const cls = `mx-thumb${small ? ' mx-thumb--sm' : ''}`;
  return image
    ? <img className={cls} src={`${API_ORIGIN}/images/products/${image}`} alt="" loading="lazy" />
    : <span className={cls} aria-hidden="true"><Package size={small ? 14 : 16} /></span>;
}

export function ProductCell({ product, meta, small = false }) {
  return (
    <div className="mx-prod">
      <ProductThumb image={product.primaryImage} small={small} />
      <div className="mx-prod__text">
        <span className="mx-prod__name" title={product.name}>{product.name}</span>
        {meta && <span className="mx-prod__meta">{meta}</span>}
      </div>
    </div>
  );
}

const BADGE_STYLE = { bestseller: 'bestseller', popular: 'popular', new: 'new' };
const BADGE_TEXT = { bestseller: 'Bestseller', popular: 'Popular', new: 'New' };
const badgeKey = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** A card badge as the shop shows it. Manual badges are free text. */
export function BadgePill({ badge, hidden = false, title }) {
  if (!badge) return null;
  const key = badgeKey(badge);
  const style = BADGE_STYLE[key];
  return (
    <span className={`mx-badge${style ? ` mx-badge--${style}` : ''}${hidden ? ' mx-badge--hidden' : ''}`} title={title}>
      {BADGE_TEXT[key] || badge}
    </span>
  );
}

/** A whole-number field with words either side ("In the top [15] % of the category"). */
export function RuleNumber({ id, label, value, onChange, min, max, prefix, suffix, disabled = false }) {
  return (
    <div className="mx-num">
      <label className="mx-num__label" htmlFor={id}>{label}</label>
      <span className="mx-num__control">
        {prefix && <span>{prefix}</span>}
        <input
          id={id}
          type="number"
          className="form-input"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        />
        {suffix && <span>{suffix}</span>}
      </span>
    </div>
  );
}

/** One rule: icon, title, explanation, optional on/off switch, then its fields. */
export function RuleBlock({ id, icon: Icon, title, about, enabled, onToggle, canWrite, children }) {
  return (
    <section className={`mx-rule${enabled === false ? ' mx-rule--off' : ''}`} aria-labelledby={`${id}-title`}>
      <div className="mx-rule__head">
        <Icon size={18} className="mx-rule__icon" color="var(--y-base)" aria-hidden="true" />
        <div className="mx-rule__text">
          <span className="mx-rule__title" id={`${id}-title`}>{title}</span>
          <span className="mx-rule__about">{about}</span>
        </div>
        {onToggle && (
          <label className="mx-switch">
            <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} disabled={!canWrite} />
            {enabled ? 'On' : 'Off'}
          </label>
        )}
      </div>
      {children && <div className="mx-rule__fields">{children}</div>}
    </section>
  );
}

/** Products grouped by family, in shop order, then A–Z. */
export function groupByFamily(products) {
  const groups = new Map();
  for (const p of products) {
    if (!groups.has(p.family)) groups.set(p.family, []);
    groups.get(p.family).push(p);
  }
  return [...groups]
    .sort(([a], [b]) => FAMILY_ORDER.indexOf(a) - FAMILY_ORDER.indexOf(b))
    .map(([family, list]) => [family, list.slice().sort((x, y) => x.name.localeCompare(y.name))]);
}

/** Native select of products, grouped by family. */
export function ProductSelect({ id, label, products, value, onChange, placeholder = 'Choose a product…', disabled = false }) {
  const groups = useMemo(() => groupByFamily(products), [products]);
  return (
    <div className="form-field">
      {label && <label htmlFor={id} className="form-field__label">{label}</label>}
      <select id={id} className="form-input" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        <option value="">{placeholder}</option>
        {groups.map(([family, list]) => (
          <optgroup key={family} label={FAMILY_LABELS[family] || family}>
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}{p.status && p.status !== 'ACTIVE' ? ` (${p.status.toLowerCase()})` : ''}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

/** Search the catalogue and act on a product (pin it, pair it…). */
export function ProductPicker({ id, products, onPick, actionLabel, actionIcon: ActionIcon, disabledReason = null, describe }) {
  const [q, setQ] = useState('');
  const term = q.trim().toLowerCase();
  const results = useMemo(() => {
    const list = term
      ? products.filter((p) => [p.name, p.category, FAMILY_SINGULAR[p.family]].some((v) => (v || '').toLowerCase().includes(term)))
      : products;
    return list.slice().sort((a, b) => a.name.localeCompare(b.name));
  }, [products, term]);

  return (
    <div className="mx-picker">
      <label className="vh-mx" htmlFor={id}>Search products</label>
      <div className="mx-search">
        <Search size={15} aria-hidden="true" />
        <input id={id} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, category or type…" autoComplete="off" />
      </div>
      {results.length === 0 ? (
        <p className="mx-small mx-muted">{term ? `No products match "${q.trim()}".` : 'Every product is already here.'}</p>
      ) : (
        <ul className="mx-results" aria-label="Products">
          {results.map((p) => (
            <li key={p.id} className="mx-result">
              <ProductCell product={p} meta={describe ? describe(p) : p.category} small />
              <button
                type="button"
                className="btn btn--sm btn--outline"
                onClick={() => { onPick(p); setQ(''); }}
                disabled={!!disabledReason}
                title={disabledReason || undefined}
                aria-label={`${actionLabel} ${p.name}`}
              >
                {ActionIcon && <ActionIcon size={14} aria-hidden="true" />} {actionLabel}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
