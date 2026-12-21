import { useState, useEffect, useRef, useMemo } from 'react';
import { Drawer } from './Drawer';
import { FormField } from './FormField';
import { WorkspaceCard } from './WorkspaceCard';
import { ImageSlot } from './ImageSlot';
import { useMessaging } from '../context/MessagingContext';
import {
  Package, Info, Boxes, DollarSign, ImageIcon, Eye, Sparkles,
  Plus, Trash2, SlidersHorizontal, Loader2, AlertCircle, Settings2,
} from 'lucide-react';

const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');

const PRODUCT_FAMILIES = [
  { value: 'PERFUME', label: 'Perfume' },
  { value: 'CANDLE', label: 'Candle' },
  { value: 'HOME_FRAGRANCE', label: 'Home Fragrance' },
  { value: 'ACCESSORY', label: 'Accessory' },
  { value: 'GIFT_SET', label: 'Gift Set' },
  { value: 'BATH_SALT', label: 'Bath Salts' },
];

const FAMILY_DEFAULT_TYPE = {
  CANDLE: 'Scented Candle', BATH_SALT: 'Bath Salts', HOME_FRAGRANCE: 'Home Fragrance',
  ACCESSORY: 'Accessory', GIFT_SET: 'Gift Set',
};
const PERFUME_TYPES = ['Extrait de Parfum', 'Parfum', 'Eau de Parfum', 'Eau de Toilette', 'Eau de Cologne', 'Eau Fraîche', 'Eau de Senteur', 'Splash & Aftershave'];
const SCENT_FAMILIES = ['Aquatic', 'Chypre', 'Citrus', 'Floral', 'Fresh', 'Fruity', 'Gourmand', 'Herbal', 'Oriental', 'Woody'];
const UOM_OPTIONS = [{ value: 'ml', label: 'ml' }, { value: 'g', label: 'g' }, { value: 'piece', label: 'piece' }];
const STATUS_OPTIONS = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'ARCHIVED', label: 'Archived' },
];
const BADGE_OPTIONS = [
  { value: '', label: 'Auto (based on sales & recency)' },
  { value: 'NEW', label: 'New' },
  { value: 'BESTSELLER', label: 'Bestseller' },
  { value: 'POPULAR', label: 'Popular' },
  { value: 'LIMITED', label: 'Limited' },
  { value: 'EXCLUSIVE', label: 'Exclusive' },
  { value: 'SALE', label: 'Sale' },
  { value: 'BACK IN STOCK', label: 'Back in Stock' },
  { value: '__custom__', label: '+ Add custom badge...' },
];

const EMPTY_FORM = {
  name: '', brand: 'TOCA', categoryId: '', description: '', status: 'DRAFT',
  family: 'PERFUME', cardBadge: '', type: 'Extrait de Parfum',
  oilConcentration: '20–40%', longevity: '10–24 hours',
  scentFamily: '', characteristic: '',
  isFeatured: false, featuredOrder: '0',
};

const EMPTY_VARIANT = {
  size: '', price: '', costPrice: '', quantity: '0',
  sku: '', barcode: '', uom: 'ml', volume: '', lowStockThreshold: '5',
};

/**
 * ProductDrawer — Settings-styled create/edit for products.
 * Uses the shared Drawer chrome, WorkspaceCard sections, and ImageSlot.
 *
 * Covers the quick/common path: general info, classification, pricing
 * variants, primary image, visibility. For scent notes, multi-image
 * gallery, attribute definitions, alt suppliers and pairings — admins
 * click "Open advanced editor" which opens the existing ProductModal
 * with full functionality. Zero functionality lost.
 *
 * Save contract matches ProductModal: calls onSave(FormData, id).
 */
export function ProductDrawer({ isOpen, onClose, product = null, categories = [], onSave, onOpenAdvanced }) {
  const { showMessage } = useMessaging();
  const isEdit = !!product;

  const [formData, setFormData] = useState(EMPTY_FORM);
  const [variants, setVariants] = useState([{ ...EMPTY_VARIANT }]);
  const [primaryImage, setPrimaryImage] = useState({ file: null, existingName: null });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Per-section collapse state. All sections start expanded — collapsed
  // cards keep their React state (CSS `display: none` on the body), so
  // toggling never discards form input.
  const [collapsed, setCollapsed] = useState({});
  const toggle = (id) => setCollapsed((p) => ({ ...p, [id]: !p[id] }));

  // Hydrate from product on open
  useEffect(() => {
    if (!isOpen) return;
    setError(null);

    if (product) {
      setFormData({
        name: product.name || '',
        brand: product.brand || 'TOCA',
        categoryId: product.categoryId || '',
        description: product.description || product.marketingDescription || '',
        status: product.status || 'DRAFT',
        family: product.family || 'PERFUME',
        cardBadge: product.cardBadge || '',
        type: product.type || 'Extrait de Parfum',
        oilConcentration: product.oilConcentration || '',
        longevity: product.longevity || '',
        scentFamily: product.scentFamily || '',
        characteristic: product.characteristic || '',
        isFeatured: !!product.isFeatured,
        featuredOrder: String(product.featuredOrder ?? '0'),
      });

      const vars = (product.variants || []).map((v) => ({
        id: v.id,
        size: v.size || '',
        price: v.price != null ? String(v.price) : '',
        costPrice: v.costPrice != null ? String(v.costPrice) : '',
        quantity: v.inventory?.quantity != null ? String(v.inventory.quantity) : '0',
        sku: v.sku || '',
        barcode: v.barcode || '',
        uom: v.uom || 'ml',
        volume: v.volume != null ? String(v.volume) : '',
        lowStockThreshold: v.inventory?.lowStockThreshold != null ? String(v.inventory.lowStockThreshold) : '5',
      }));
      setVariants(vars.length ? vars : [{ ...EMPTY_VARIANT }]);
      setPrimaryImage({ file: null, existingName: product.primaryImage || null });
    } else {
      setFormData({ ...EMPTY_FORM, categoryId: categories?.[0]?.id || '' });
      setVariants([{ ...EMPTY_VARIANT }]);
      setPrimaryImage({ file: null, existingName: null });
    }
  }, [product, isOpen, categories]);

  const setField = (key) => (e) => {
    const value = e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e;
    setFormData((p) => ({ ...p, [key]: value }));
  };

  const updateVariant = (idx, key, value) => {
    setVariants((p) => p.map((v, i) => (i === idx ? { ...v, [key]: value } : v)));
  };
  const addVariant = () => setVariants((p) => [...p, { ...EMPTY_VARIANT }]);
  const removeVariant = (idx) => {
    if (variants.length <= 1) return;
    setVariants((p) => p.filter((_, i) => i !== idx));
  };

  const previewUrl = useMemo(() => {
    if (primaryImage.file) return URL.createObjectURL(primaryImage.file);
    if (primaryImage.existingName) return `${API_ORIGIN}/images/products/${primaryImage.existingName}`;
    return null;
  }, [primaryImage]);

  // Revoke object URLs when they change or the component unmounts.
  useEffect(() => {
    if (!primaryImage.file || !previewUrl?.startsWith('blob:')) return undefined;
    return () => URL.revokeObjectURL(previewUrl);
  }, [primaryImage.file, previewUrl]);

  const handleImageUpload = (file) => setPrimaryImage({ file, existingName: null });
  const handleImageRemove = () => setPrimaryImage({ file: null, existingName: null });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      showMessage('error', 'Missing Name', 'Please give the product a name.');
      return;
    }
    if (!formData.categoryId) {
      showMessage('error', 'Missing Category', 'Please choose a category.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = new FormData();
      Object.entries(formData).forEach(([k, v]) => {
        data.append(k, Array.isArray(v) ? JSON.stringify(v) : String(v));
      });
      // Scent notes default to empty arrays — advanced editor handles them.
      data.append('topNotes', JSON.stringify([]));
      data.append('heartNotes', JSON.stringify([]));
      data.append('baseNotes', JSON.stringify([]));

      // Image handling: existingImages array (what to keep) + new File uploads.
      const existingNames = primaryImage.existingName ? [primaryImage.existingName] : [];
      data.append('existingImages', JSON.stringify(existingNames));
      if (primaryImage.file) data.append('images', primaryImage.file);

      const sanitized = variants.map((v) => ({
        ...v,
        price: v.price === '' ? '0' : v.price,
        costPrice: v.costPrice === '' ? '0' : v.costPrice,
        packagingCost: '0',
        labellingCost: '0',
        quantity: v.quantity === '' ? '0' : v.quantity,
        lowStockThreshold: v.lowStockThreshold === '' ? '5' : v.lowStockThreshold,
      }));
      data.append('variants', JSON.stringify(sanitized));
      data.append('attributes', JSON.stringify({}));

      await onSave(data, product?.id);
      onClose();
    } catch (err) {
      setError(err?.message || 'Failed to save product');
    } finally {
      setLoading(false);
    }
  };

  const familyChanged = (nextFamily) => {
    const defaultType = FAMILY_DEFAULT_TYPE[nextFamily] || 'Extrait de Parfum';
    setFormData((p) => ({ ...p, family: nextFamily, type: defaultType }));
  };

  const isPerfume = formData.family === 'PERFUME';

  const footer = (
    <>
      <button type="button" className="btn" onClick={onClose} disabled={loading}>
        Cancel
      </button>
      {isEdit && onOpenAdvanced && (
        <button type="button" className="btn" onClick={onOpenAdvanced} disabled={loading} title="Open the full editor to manage notes, attributes, gallery and pairings">
          <Settings2 size={14} /> Advanced editor
        </button>
      )}
      <button
        type="submit"
        form="product-drawer-form"
        className="btn btn--primary"
        disabled={loading}
        style={{ marginLeft: 'auto' }}
      >
        {loading ? (<><Loader2 size={14} className="spin" /> Saving…</>) : (isEdit ? 'Save changes' : 'Create product')}
      </button>
    </>
  );

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={isEdit ? 'Edit product' : 'New product'}
      title={isEdit ? product?.name || 'Edit product' : 'Create product'}
      width={620}
      footer={footer}
    >
      <form id="product-drawer-form" onSubmit={handleSubmit} noValidate>
        {error && (
          <div className="pd-error" role="alert">
            <AlertCircle size={16} /> <span>{error}</span>
          </div>
        )}

        <div className="ws-stack pd-stack">
          {/* General Information */}
          <WorkspaceCard
            id="pd-general"
            icon={Package}
            title="General information"
            subtitle="Identity and classification"
            nested
            as="section"
            collapsed={collapsed['general'] ?? false}
            onToggle={() => toggle('general')}
          >
            <FormField label="Product name" required id="pd-name">
              <input
                id="pd-name"
                type="text"
                value={formData.name}
                onChange={setField('name')}
                required
                placeholder="e.g. Mi Amor"
                autoComplete="off"
              />
            </FormField>

            <div className="ws-row">
              <FormField label="Brand" id="pd-brand">
                <input id="pd-brand" type="text" value={formData.brand} onChange={setField('brand')} />
              </FormField>
              <FormField label="Status" id="pd-status">
                <select id="pd-status" value={formData.status} onChange={setField('status')}>
                  {STATUS_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </FormField>
            </div>

            <div className="ws-row">
              <FormField label="Category" required id="pd-category">
                <select id="pd-category" value={formData.categoryId} onChange={setField('categoryId')} required>
                  <option value="">Choose a category…</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </FormField>
              <FormField label="Product family" id="pd-family">
                <select id="pd-family" value={formData.family} onChange={(e) => familyChanged(e.target.value)}>
                  {PRODUCT_FAMILIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
              </FormField>
            </div>

            <FormField label="Short description" id="pd-desc" hint="Shown on product cards and the storefront.">
              <textarea
                id="pd-desc"
                value={formData.description}
                onChange={setField('description')}
                rows={3}
                placeholder="A passionate love letter written in scent…"
              />
            </FormField>
          </WorkspaceCard>

          {/* Perfume classification */}
          {isPerfume && (
            <WorkspaceCard
              id="pd-classification"
              icon={Sparkles}
              title="Perfume classification"
              subtitle="Type, concentration, scent profile"
              nested
              as="section"
              collapsed={collapsed['classification'] ?? false}
              onToggle={() => toggle('classification')}
            >
              <div className="ws-row">
                <FormField label="Perfume type" id="pd-type">
                  <select id="pd-type" value={formData.type} onChange={setField('type')}>
                    {PERFUME_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </FormField>
                <FormField label="Scent family" id="pd-scent">
                  <select id="pd-scent" value={formData.scentFamily} onChange={setField('scentFamily')}>
                    <option value="">—</option>
                    {SCENT_FAMILIES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </FormField>
              </div>
              <div className="ws-row">
                <FormField label="Oil concentration" id="pd-oil">
                  <input id="pd-oil" type="text" value={formData.oilConcentration} onChange={setField('oilConcentration')} />
                </FormField>
                <FormField label="Longevity" id="pd-long">
                  <input id="pd-long" type="text" value={formData.longevity} onChange={setField('longevity')} />
                </FormField>
              </div>
              <FormField label="Character" id="pd-char" hint="e.g. Romantic, Indulgent, Tender">
                <input id="pd-char" type="text" value={formData.characteristic} onChange={setField('characteristic')} />
              </FormField>
            </WorkspaceCard>
          )}

          {/* Primary image */}
          <WorkspaceCard
            id="pd-image"
            icon={ImageIcon}
            title="Primary image"
            subtitle="Shown on product cards and detail pages"
            nested
            as="section"
            collapsed={collapsed['image'] ?? false}
            onToggle={() => toggle('image')}
          >
            <ImageSlot
              label="Primary image"
              imageUrl={previewUrl}
              onUpload={handleImageUpload}
              onRemove={handleImageRemove}
              aspectRatio="3 / 4"
              maxWidth="240px"
            />
            <p className="pd-hint">
              Square or 3:4 portrait works best — the storefront renders it at 3:4.
            </p>
            {isEdit && onOpenAdvanced && (
              <p className="pd-hint">
                Need multi-image galleries, reordering, or alt text? Use{' '}
                <button type="button" className="pd-link" onClick={onOpenAdvanced}>Advanced editor</button>.
              </p>
            )}
          </WorkspaceCard>

          {/* Pricing & inventory */}
          <WorkspaceCard
            id="pd-variants"
            icon={DollarSign}
            title="Pricing &amp; inventory"
            subtitle={`${variants.length} ${variants.length === 1 ? 'variant' : 'variants'}`}
            nested
            as="section"
            collapsed={collapsed['variants'] ?? false}
            onToggle={() => toggle('variants')}
            footer={
              <button type="button" className="btn btn--sm" onClick={addVariant}>
                <Plus size={14} /> Add variant
              </button>
            }
          >
            <div className="pd-variants">
              {variants.map((v, idx) => (
                <div key={v.id || idx} className="pd-variant">
                  <div className="pd-variant__head">
                    <span className="pd-variant__num">Variant {idx + 1}</span>
                    {variants.length > 1 && (
                      <button
                        type="button"
                        className="pd-icon-btn"
                        onClick={() => removeVariant(idx)}
                        aria-label={`Remove variant ${idx + 1}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                  <div className="ws-row">
                    <FormField label="Size label" id={`pd-v-size-${idx}`} hint="e.g. 50ml, Full Size">
                      <input id={`pd-v-size-${idx}`} type="text" value={v.size} onChange={(e) => updateVariant(idx, 'size', e.target.value)} />
                    </FormField>
                    <FormField label="SKU" id={`pd-v-sku-${idx}`}>
                      <input id={`pd-v-sku-${idx}`} type="text" value={v.sku} onChange={(e) => updateVariant(idx, 'sku', e.target.value)} />
                    </FormField>
                  </div>
                  <div className="ws-row">
                    <FormField label="Retail price" required id={`pd-v-price-${idx}`}>
                      <input id={`pd-v-price-${idx}`} type="number" step="0.01" min="0" value={v.price} onChange={(e) => updateVariant(idx, 'price', e.target.value)} required />
                    </FormField>
                    <FormField label="Cost price" id={`pd-v-cost-${idx}`}>
                      <input id={`pd-v-cost-${idx}`} type="number" step="0.01" min="0" value={v.costPrice} onChange={(e) => updateVariant(idx, 'costPrice', e.target.value)} />
                    </FormField>
                  </div>
                  <div className="ws-row">
                    <FormField label="Volume / size" id={`pd-v-vol-${idx}`}>
                      <input id={`pd-v-vol-${idx}`} type="number" step="0.01" min="0" value={v.volume} onChange={(e) => updateVariant(idx, 'volume', e.target.value)} />
                    </FormField>
                    <FormField label="Unit" id={`pd-v-uom-${idx}`}>
                      <select id={`pd-v-uom-${idx}`} value={v.uom} onChange={(e) => updateVariant(idx, 'uom', e.target.value)}>
                        {UOM_OPTIONS.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                      </select>
                    </FormField>
                  </div>
                  <div className="ws-row">
                    <FormField label="Stock on hand" id={`pd-v-qty-${idx}`}>
                      <input id={`pd-v-qty-${idx}`} type="number" min="0" value={v.quantity} onChange={(e) => updateVariant(idx, 'quantity', e.target.value)} />
                    </FormField>
                    <FormField label="Low-stock alert" id={`pd-v-low-${idx}`} hint="Warn when stock drops to this number">
                      <input id={`pd-v-low-${idx}`} type="number" min="0" value={v.lowStockThreshold} onChange={(e) => updateVariant(idx, 'lowStockThreshold', e.target.value)} />
                    </FormField>
                  </div>
                  <FormField label="Barcode (optional)" id={`pd-v-bar-${idx}`}>
                    <input id={`pd-v-bar-${idx}`} type="text" value={v.barcode} onChange={(e) => updateVariant(idx, 'barcode', e.target.value)} />
                  </FormField>
                </div>
              ))}
            </div>
          </WorkspaceCard>

          {/* Visibility */}
          <WorkspaceCard
            id="pd-visibility"
            icon={Eye}
            title="Visibility"
            subtitle="Featured placement and card badge"
            nested
            as="section"
            collapsed={collapsed['visibility'] ?? false}
            onToggle={() => toggle('visibility')}
          >
            <label className="pd-check">
              <input type="checkbox" checked={formData.isFeatured} onChange={setField('isFeatured')} />
              <span>Feature on homepage &amp; collection pages</span>
            </label>
            {formData.isFeatured && (
              <FormField label="Featured order" id="pd-order" hint="Lower numbers appear first">
                <input id="pd-order" type="number" min="0" value={formData.featuredOrder} onChange={setField('featuredOrder')} />
              </FormField>
            )}
            <FormField label="Card badge" id="pd-badge" hint="Leave on Auto to let sales & recency decide, or pick a manual override">
              <select
                id="pd-badge"
                value={BADGE_OPTIONS.some(o => o.value === formData.cardBadge) ? formData.cardBadge : '__custom__'}
                onChange={e => {
                  const v = e.target.value;
                  if (v === '__custom__') {
                    setFormData(prev => ({ ...prev, cardBadge: prev.cardBadge && !BADGE_OPTIONS.some(o => o.value === prev.cardBadge) ? prev.cardBadge : '' }));
                  } else {
                    setFormData(prev => ({ ...prev, cardBadge: v }));
                  }
                }}
              >
                {BADGE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              {(!BADGE_OPTIONS.some(o => o.value === formData.cardBadge) && formData.cardBadge !== '') && (
                <input
                  type="text"
                  placeholder="Enter custom badge text"
                  value={formData.cardBadge}
                  onChange={e => setFormData(prev => ({ ...prev, cardBadge: e.target.value }))}
                  maxLength={20}
                  style={{ marginTop: '0.5rem' }}
                />
              )}
            </FormField>
          </WorkspaceCard>

          {isEdit && onOpenAdvanced && (
            <div className="pd-advanced-cta">
              <SlidersHorizontal size={16} />
              <div>
                <strong>Need scent notes, attributes, multi-image gallery, or curated pairings?</strong>
                <p>These live in the full editor to keep this drawer focused.</p>
              </div>
              <button type="button" className="btn btn--sm" onClick={onOpenAdvanced}>
                Open advanced editor
              </button>
            </div>
          )}
        </div>
      </form>

      <style dangerouslySetInnerHTML={{ __html: `
        .pd-stack { gap: 18px; }
        .pd-error {
          display: flex; align-items: center; gap: 8px;
          padding: var(--sp-3) var(--sp-4);
          margin-bottom: var(--sp-4);
          background: rgba(201, 60, 44, 0.12);
          border: 1px solid rgba(201, 60, 44, 0.45);
          border-radius: var(--r, 8px);
          color: var(--text-primary); font-size: 0.85rem;
        }
        .pd-variants { display: flex; flex-direction: column; gap: var(--sp-4); }
        .pd-variant {
          padding: var(--sp-4); border: 1px solid var(--border-low, #2a2825);
          border-radius: var(--r, 8px); background: var(--bg-page, rgba(0,0,0,0.12));
        }
        .pd-variant__head {
          display: flex; align-items: center; justify-content: space-between;
          margin-bottom: var(--sp-3);
        }
        .pd-variant__num {
          font-size: 0.65rem; letter-spacing: 0.18em; text-transform: uppercase;
          color: var(--y-base); font-weight: 700;
        }
        .pd-icon-btn {
          width: 32px; height: 32px; display: grid; place-items: center;
          background: none; border: 1px solid var(--border-default); border-radius: var(--r, 8px);
          color: var(--text-muted); cursor: pointer; transition: all 0.15s ease;
        }
        .pd-icon-btn:hover { border-color: #c0392b; color: #c0392b; }
        .pd-check {
          display: flex; align-items: center; gap: var(--sp-3);
          cursor: pointer; padding: var(--sp-2) 0;
          min-height: var(--tap, 44px); user-select: none;
        }
        .pd-check input { width: 18px; height: 18px; accent-color: var(--y-base); cursor: pointer; }
        .pd-hint {
          margin: var(--sp-3) 0 0; font-size: 0.78rem;
          color: var(--text-muted); line-height: 1.5;
        }
        .pd-link {
          background: none; border: none; padding: 0;
          color: var(--y-base); font: inherit; cursor: pointer;
          text-decoration: underline; text-underline-offset: 2px;
        }
        .pd-link:hover { color: var(--text-primary); }
        .pd-advanced-cta {
          display: flex; align-items: flex-start; gap: var(--sp-3);
          padding: var(--sp-4); margin-top: var(--sp-2);
          background: rgba(var(--y-rgb), 0.06);
          border: 1px dashed var(--border-default); border-radius: var(--r, 8px);
          color: var(--text-secondary);
        }
        .pd-advanced-cta > svg { color: var(--y-base); flex-shrink: 0; margin-top: 2px; }
        .pd-advanced-cta > div { flex: 1; min-width: 0; }
        .pd-advanced-cta strong { display: block; color: var(--text-primary); font-size: 0.86rem; font-weight: 600; margin-bottom: 4px; }
        .pd-advanced-cta p { margin: 0; font-size: 0.78rem; color: var(--text-muted); line-height: 1.45; }
        @media (max-width: 640px) {
          .pd-advanced-cta { flex-direction: column; }
          .pd-advanced-cta .btn { width: 100%; }
        }
        .spin { animation: pd-spin 1s linear infinite; }
        @keyframes pd-spin { to { transform: rotate(360deg); } }
      `}} />
    </Drawer>
  );
}

export default ProductDrawer;
