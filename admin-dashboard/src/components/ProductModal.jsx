import { useState, useEffect, useRef } from 'react';
import {
  Plus, Trash2, GripVertical, AlertCircle, Loader2,
  Sparkles, ImagePlus, Package, Info, Boxes, Truck, Star,
  UploadCloud, Layers, Gift,
} from 'lucide-react';
import { ReactSortable } from 'react-sortablejs';
import { adminOpsApi, productsApi, scentDiscoveryApi } from '../services/api';
import { Drawer } from './Drawer';
import { FormField } from './FormField';
import { BadgeField } from './BadgeField';
import { GiftSetStockNote } from './GiftSetStockNote';
import { WorkspaceCard } from './WorkspaceCard';
import { WorkspaceTabs } from './WorkspaceTabs';
import { useMessaging } from '../context/MessagingContext';

const PRODUCT_FAMILIES = [
  { value: 'PERFUME', label: 'Perfume' },
  { value: 'CANDLE', label: 'Candle' },
  { value: 'HOME_FRAGRANCE', label: 'Home Fragrance' },
  { value: 'ACCESSORY', label: 'Accessory' },
  { value: 'GIFT_SET', label: 'Gift Set' },
  { value: 'BATH_SALT', label: 'Bath Salts' },
];

// Default product type per family (perfumes pick theirs from the type list).
const FAMILY_TYPES = {
  CANDLE: 'Scented Candle',
  BATH_SALT: 'Bath Salts',
  HOME_FRAGRANCE: 'Home Fragrance',
  ACCESSORY: 'Accessory',
  GIFT_SET: 'Gift Set',
};
const PERFUME_TYPES = ['Extrait de Parfum', 'Parfum', 'Eau de Parfum', 'Eau de Toilette', 'Eau de Cologne', 'Eau Fraîche', 'Eau de Senteur', 'Splash & Aftershave'];

// TYPE_PROFILES is kept in step with server/src/routes/products.js. Scent
// families and their character lines are managed under Catalog → Scent
// Discovery; SCENT_FAMILIES / SCENT_CHARACTERISTICS are only the fallback
// if that list can't be loaded.
const TYPE_PROFILES = {
  'Extrait de Parfum': ['20–40%', '10–24 hours'],
  'Parfum': ['20–40%', '10–24 hours'],
  'Eau de Parfum': ['15–20%', '6–10 hours'],
  'Eau de Toilette': ['5–15%', '3–6 hours'],
  'Eau de Cologne': ['2–4%', '1–2 hours'],
  'Eau Fraîche': ['1–3%', '1–2 hours'],
  'Eau de Senteur': ['', 'Short, depends on solvents'],
  'Splash & Aftershave': ['', '1–3 hours'],
};
const SCENT_FAMILIES = ['Aquatic', 'Chypre', 'Citrus', 'Floral', 'Fresh', 'Fruity', 'Gourmand', 'Herbal', 'Oriental', 'Woody'];
const SCENT_CHARACTERISTICS = {
  Floral: 'Sweet, Soft, Feminine',
  Citrus: 'Fresh, Bright, Uplifting',
  Fresh: 'Fresh, Bright, Uplifting',
  Fruity: 'Sweet, Juicy, Fun',
  Woody: 'Warm, Masculine, Deep',
  Oriental: 'Warm, Exotic, Sensual',
  Aquatic: 'Clean, Fresh, Airy',
  Herbal: 'Fresh, Herbal, Clean',
  Chypre: 'Complex, Structured, Timeless',
};

const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');

const EMPTY_FORM = {
  name: '',
  brand: "TOCA",
  categoryId: '',
  supplierId: '',
  description: '',
  status: 'ACTIVE',
  family: 'PERFUME',
  cardBadge: '',
  type: 'Extrait de Parfum',
  oilConcentration: '20–40%',
  longevity: '10–24 hours',
  scentFamily: '',
  characteristic: '',
  topNotes: [],
  heartNotes: [],
  baseNotes: [],
  isFeatured: false,
  featuredOrder: '0',
  isGiftPick: false,
  giftOrder: '0'
};

const AROMATIC_NOTES = [
  "Absinthe", "Aged Cedarwood", "Aged Oak", "Amber", "Ambrette Seed", "Aromatic Thyme", "Artemisia", "Benzoin", "Benzoin Resin",
  "Bitter Orange Blossom", "Black Musk", "Blackcurrant Bud", "Blonde Woods", "Blue Chamomile", "Caramelised Amber", "Cashmere Musk",
  "Cedarwood", "Clary Sage", "Clean Amber", "Clove Bud", "Cocoa", "Cold Metal", "Cool Stone", "Crushed Sea Salt", "Dark Patchouli",
  "Dark Vetiver", "Delicate Mimosa", "Dewy Peony", "Dried Fruits", "Driftwood", "Elemi Resin", "Geranium", "Ginger", "Grapefruit Zest",
  "Green Tea", "Honeyed Heliotrope", "Incense", "Iris", "Japanese Cypress", "Labdanum", "Lavender", "Leather", "Lily Of The Valley",
  "Magnolia", "Mandarin", "Musk", "Night-Scented Stock", "Nutmeg", "Pale Musks", "Passion Fruit", "Patchouli", "Peony", "Pink Champagne Accord",
  "Pink Pepper", "Powdered Violet", "Praline", "Raspberry", "Rosewood", "Saffron", "Saffron Threads", "Shiso Leaf", "Silver Birch",
  "Smoky Birch Tar", "Smoky Labdanum", "Smoky Vetiver", "Soft Musk", "Suede", "Taif Rose", "Tobacco Leaf", "Tonka Bean", "Vanilla Absolute",
  "Vanilla Orchid", "Vetiver", "Violet Leaf", "White Amber", "White Musk", "White Peach", "White Woods", "Ylang-Ylang", "Aged Oud",
  "Ambergris", "Black Cardamom", "Black Pepper", "Bulgarian Rose Absolute", "Cashmeran", "Cinnamon Bark", "Cool Moonflower",
  "Creamy Sandalwood", "Crisp Bergamot", "Damask Rose Absolute", "Dark Violet", "Deep Sandalwood", "Golden Amber", "Grey Amber",
  "Gunpowder Accord", "Hinoki Wood", "Iris Butter", "Iris Pallida", "Italian Bergamot", "Juicy Peach", "Juniper Berry",
  "Night-Blooming Jasmine", "Oakmoss", "Oceanic Ozone", "Orris Root", "Oud Wood", "Pear Blossom", "Powdery Orris Root",
  "Ripe Red Berries", "Sage", "Sandalwood", "Smoky Oud", "Sparkling Bergamot", "Sun-Warmed Neroli", "Tuberose", "Turkish Rose",
  "Violet", "Warm Vanilla", "White Jasmine", "White Lotus"
].sort();

const EMPTY_VARIANT = {
  size: '50ml',
  price: '',
  costPrice: '',
  packagingCost: '',
  labellingCost: '',
  quantity: '0',
  sku: '',
  barcode: '',
  uom: 'ml',
  volume: '50',
  weightGrams: '',
  lowStockThreshold: '5'
};

// Tab manifest for WorkspaceTabs.
const TABS = [
  { id: 'details',       label: 'Details',       icon: Info },
  { id: 'classification', label: 'Classification', icon: Sparkles },
  { id: 'images',        label: 'Gallery',       icon: ImagePlus },
  { id: 'inventory',     label: 'Variants',      icon: Package },
  { id: 'merchandising', label: 'Merchandising', icon: Star },
];

const ProductModal = ({ isOpen, onClose, product = null, categories = [], suppliers = [], onSave }) => {
  const { showMessage } = useMessaging();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('details');
  const [formData, setFormData] = useState(EMPTY_FORM);
  const [images, setImages] = useState([]);
  const [variants, setVariants] = useState([{ ...EMPTY_VARIANT }]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);

  // PIM: family-driven attributes (e.g. Candle -> Wax Type) and alternative suppliers
  const [attributeDefs, setAttributeDefs] = useState([]);
  const [attributeValues, setAttributeValues] = useState({});
  const [altSuppliers, setAltSuppliers] = useState([]);
  const [newAltSupplier, setNewAltSupplier] = useState({ supplierId: '', supplierSku: '', leadTimeDays: '', minOrderQty: '' });

  // Merchandising: curated "Complete the Scent Experience" pairings
  const [pairingIds, setPairingIds] = useState([]);
  const [pairingsDirty, setPairingsDirty] = useState(false);
  const [catalogue, setCatalogue] = useState([]);
  const [pairingSearch, setPairingSearch] = useState('');
  // Managed fragrance families (Catalog → Scent Discovery); null = use the fallback.
  const [scentFamilies, setScentFamilies] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setPairingSearch('');
    setPairingsDirty(false);
    if (product?.id) {
      productsApi.getCuratedPairings(product.id)
        .then(r => setPairingIds(r.productIds || []))
        .catch(() => setPairingIds([]));
    } else {
      setPairingIds([]);
    }
    productsApi.list({ limit: 200 })
      .then(r => setCatalogue(r.products || []))
      .catch(() => setCatalogue([]));
    scentDiscoveryApi.families()
      .then(r => setScentFamilies(Array.isArray(r.families) ? r.families : null))
      .catch(() => setScentFamilies(null));
  }, [isOpen, product]);

  const characterFor = (name) => {
    const hit = scentFamilies?.find(f => f.name.toLowerCase() === String(name || '').toLowerCase());
    return hit ? (hit.character || '') : (SCENT_CHARACTERISTICS[name] || '');
  };
  // The managed list, plus this product's current family if it isn't on it,
  // so opening and saving a product never silently drops its family.
  const familyOptions = (() => {
    const names = scentFamilies ? scentFamilies.map(f => f.name) : SCENT_FAMILIES;
    return formData.scentFamily && !names.includes(formData.scentFamily) ? [formData.scentFamily, ...names] : names;
  })();

  const togglePairing = (id) => {
    setPairingIds(prev => prev.includes(id)
      ? prev.filter(x => x !== id)
      : prev.length >= 12 ? prev : [...prev, id]);
    setPairingsDirty(true);
  };

  useEffect(() => {
    if (!isOpen) return;

    if (product) {
      setFormData({
        name: product.name || '',
        brand: product.brand || "TOCA",
        categoryId: (product.category && typeof product.category === 'object') ? product.category.id : (product.categoryId || ''),
        supplierId: product.supplierId || '',
        description: product.description || '',
        status: product.status || 'ACTIVE',
        family: product.family || 'PERFUME',
        cardBadge: product.cardBadge || '',
        type: product.type || FAMILY_TYPES[product.family] || 'Extrait de Parfum',
        oilConcentration: product.oilConcentration || '',
        longevity: product.longevity || '',
        scentFamily: product.scentFamily || '',
        characteristic: product.characteristic || '',
        topNotes: safeParseNotes(product.topNotes),
        heartNotes: safeParseNotes(product.heartNotes),
        baseNotes: safeParseNotes(product.baseNotes),
        isFeatured: !!product.isFeatured,
        featuredOrder: String(product.featuredOrder ?? 0),
        isGiftPick: !!product.isGiftPick,
        giftOrder: String(product.giftOrder ?? 0)
      });

      const mediaByFilename = {};
      (product.media || []).forEach(pm => {
        mediaByFilename[pm.media.storageKey] = { mediaId: pm.mediaId, altText: pm.media.altText || '' };
      });

      let existing = [];
      try {
        if (product.images) {
          const filenames = typeof product.images === 'string'
            ? JSON.parse(product.images)
            : product.images;
          if (Array.isArray(filenames)) {
            existing = filenames.map(name => ({
              id: name,
              url: `${API_ORIGIN}/images/products/${name}`,
              existing: true,
              name,
              mediaId: mediaByFilename[name]?.mediaId || null,
              altText: mediaByFilename[name]?.altText || ''
            }));
          }
        }
      } catch (e) {
        console.error('Image parse error:', e);
      }
      setImages(existing);

      const vars = product.variants?.map(v => ({
        id: v.id,
        size: v.size || '',
        price: v.price?.toString() || '',
        costPrice: v.costPrice?.toString() || '',
        packagingCost: v.packagingCost?.toString() || '',
        labellingCost: v.labellingCost?.toString() || '',
        quantity: v.inventory?.quantity?.toString() ?? v.quantity?.toString() ?? '0',
        sku: v.sku || '',
        barcode: v.barcode || '',
        uom: v.uom || 'ml',
        volume: v.volume?.toString() || '',
        weightGrams: v.weightGrams?.toString() || '',
        lowStockThreshold: v.inventory?.lowStockThreshold?.toString() ?? '5'
      })) || [];
      setVariants(vars.length > 0 ? vars : [{ ...EMPTY_VARIANT }]);

      const existingAttrs = {};
      (product.attributeValues || []).forEach(av => { existingAttrs[av.definitionId] = av.value; });
      setAttributeValues(existingAttrs);

      adminOpsApi.productSuppliers.list(product.id).then(setAltSuppliers).catch(() => setAltSuppliers([]));
    } else {
      setFormData({
        ...EMPTY_FORM,
        categoryId: categories?.[0]?.id || ''
      });
      setImages([]);
      setVariants([{ ...EMPTY_VARIANT }]);
      setAttributeValues({});
      setAltSuppliers([]);
    }

    setError(null);
    setActiveTab('details');
  }, [product, isOpen, categories]);

  useEffect(() => {
    if (!isOpen) return;
    adminOpsApi.attributeDefinitions.list(formData.family)
      .then(setAttributeDefs)
      .catch(() => setAttributeDefs([]));
  }, [isOpen, formData.family]);

  const setAttributeValue = (definitionId, value) => {
    setAttributeValues(prev => ({ ...prev, [definitionId]: value }));
  };

  const addAltSupplier = async () => {
    if (!newAltSupplier.supplierId || !product?.id) return;
    try {
      const created = await adminOpsApi.productSuppliers.create(product.id, newAltSupplier);
      setAltSuppliers(prev => [...prev, created]);
      setNewAltSupplier({ supplierId: '', supplierSku: '', leadTimeDays: '', minOrderQty: '' });
    } catch (err) {
      showMessage('error', 'Add Supplier Failed', err.message);
    }
  };

  const removeAltSupplier = async (id) => {
    try {
      await adminOpsApi.productSuppliers.delete(id);
      setAltSuppliers(prev => prev.filter(s => s.id !== id));
    } catch (err) {
      showMessage('error', 'Remove Supplier Failed', err.message);
    }
  };

  const addFiles = (files) => {
    const newImages = Array.from(files).map(file => ({
      id: Math.random().toString(36).slice(2, 11),
      file,
      url: URL.createObjectURL(file),
      existing: false,
      name: file.name
    }));
    setImages(prev => [...prev, ...newImages]);
  };

  const handleImageUpload = (e) => addFiles(e.target.files);

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
    if (files.length) addFiles(files);
  };

  const removeImage = (id) => {
    setImages(prev => prev.filter(img => img.id !== id));
  };

  const updateAltText = (img, value) => {
    setImages(prev => prev.map(i => i.id === img.id ? { ...i, altText: value } : i));
  };

  const saveAltText = async (img) => {
    if (!img.mediaId) return;
    try {
      await adminOpsApi.media.updateAltText(img.mediaId, img.altText);
    } catch (err) {
      console.warn('Failed to save alt text:', err.message);
    }
  };

  const addVariant = () => setVariants(prev => [...prev, { ...EMPTY_VARIANT }]);

  const removeVariant = (index) => {
    if (variants.length === 1) return;
    setVariants(prev => prev.filter((_, idx) => idx !== index));
  };

  const updateVariant = (index, field, value) => {
    setVariants(prev => {
      const updated = [...prev];
      updated[index] = { ...updated[index], [field]: value };
      return updated;
    });
  };

  function safeParseNotes(val) {
    if (!val) return [];
    if (Array.isArray(val)) return val;
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return typeof val === 'string' ? val.split(',').filter(Boolean).map(s => s.trim()) : [];
    }
  }

  const toggleNote = (group, note) => {
    setFormData(prev => {
      const current = prev[group] || [];
      const updated = current.includes(note)
        ? current.filter(n => n !== note)
        : [...current, note];
      return { ...prev, [group]: updated };
    });
  };

  const [noteSearch, setNoteSearch] = useState('');

  // Per-section collapse state. All sections start expanded on open;
  // the CSS hides collapsed bodies without unmounting React children,
  // so form state is preserved across toggles.
  const [collapsed, setCollapsed] = useState({});
  const toggle = (id) => setCollapsed((p) => ({ ...p, [id]: !p[id] }));

  const filteredNotes = AROMATIC_NOTES.filter(n =>
    n.toLowerCase().includes(noteSearch.toLowerCase())
  );

  const set = (field, value) => {
    setFormData(prev => {
      const updated = { ...prev, [field]: value };

      if (field === 'type') {
        const [oil, longevity] = TYPE_PROFILES[value] || ['', ''];
        updated.oilConcentration = oil;
        updated.longevity = longevity;
      }

      if (field === 'scentFamily') {
        updated.characteristic = characterFor(value);
      }

      if (field === 'family') {
        if (value === 'PERFUME') {
          if (!PERFUME_TYPES.includes(updated.type)) updated.type = 'Extrait de Parfum';
        } else {
          updated.type = FAMILY_TYPES[value] || updated.type;
        }
      }

      return updated;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const data = new FormData();
      Object.entries(formData).forEach(([k, v]) => {
        if (Array.isArray(v)) {
          data.append(k, JSON.stringify(v));
        } else {
          data.append(k, v);
        }
      });

      const existingNames = images.filter(img => img.existing).map(img => img.name);
      data.append('existingImages', JSON.stringify(existingNames));
      images.filter(img => !img.existing && img.file).forEach(img => data.append('images', img.file));

      const sanitizedVariants = variants.map(v => ({
        ...v,
        price: v.price === '' ? '0' : v.price,
        costPrice: v.costPrice === '' ? '0' : v.costPrice,
        packagingCost: v.packagingCost === '' ? '0' : v.packagingCost,
        labellingCost: v.labellingCost === '' ? '0' : v.labellingCost,
        quantity: v.quantity === '' ? '0' : v.quantity,
        lowStockThreshold: v.lowStockThreshold === '' ? '5' : v.lowStockThreshold
      }));

      data.append('variants', JSON.stringify(sanitizedVariants));
      data.append('attributes', JSON.stringify(attributeValues));

      await onSave(data, product?.id);
      if (product?.id && pairingsDirty) {
        await productsApi.setPairings(product.id, pairingIds);
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Failed to save product');
    } finally {
      setLoading(false);
    }
  };

  const isEdit = !!product;
  const isPerfume = formData.family === 'PERFUME';
  const familyLabel = PRODUCT_FAMILIES.find(f => f.value === formData.family)?.label || formData.family;

  const footer = (
    <>
      <button type="button" className="btn" onClick={onClose} disabled={loading}>
        Cancel
      </button>
      <button
        type="submit"
        form="product-modal-form"
        className="btn btn--primary"
        disabled={loading}
        style={{ marginLeft: 'auto' }}
      >
        {loading ? (<><Loader2 size={14} className="pm-spin" /> Saving…</>) : (isEdit ? 'Save changes' : 'Create product')}
      </button>
    </>
  );

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      eyebrow={isEdit ? 'Advanced editor' : 'New product'}
      title={isEdit ? (formData.name || product?.name || 'Edit product') : 'Create product'}
      width={720}
      footer={footer}
    >
      <WorkspaceTabs
        tabs={TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        ariaLabel="Product editor sections"
        panelIdPrefix="pm-panel"
      />

      <form id="product-modal-form" onSubmit={handleSubmit} noValidate className="pm-form">
        {error && (
          <div className="pm-error" role="alert">
            <AlertCircle size={16} /> <span>{error}</span>
          </div>
        )}

        {/* ── DETAILS ───────────────────────────────────────── */}
        {activeTab === 'details' && (
          <div className="ws-stack pm-stack">
            <WorkspaceCard id="pm-identity" icon={Info} title="Identity &amp; status" subtitle="Core product identification" nested as="section" collapsed={collapsed['identity'] ?? false} onToggle={() => toggle('identity')}>
              <FormField label="Fragrance name" required id="pm-name">
                <input
                  id="pm-name"
                  type="text"
                  value={formData.name}
                  onChange={e => set('name', e.target.value.slice(0, 150))}
                  placeholder="e.g. Midnight Silk Oud"
                  required
                  maxLength={150}
                />
              </FormField>
              <div className="ws-row">
                <FormField label="House / brand" id="pm-brand">
                  <input
                    id="pm-brand"
                    type="text"
                    value={formData.brand}
                    onChange={e => set('brand', e.target.value.slice(0, 100))}
                    placeholder="TOCA"
                    maxLength={100}
                  />
                </FormField>
                <FormField label="Status" id="pm-status">
                  <select id="pm-status" value={formData.status} onChange={e => set('status', e.target.value)}>
                    <option value="ACTIVE">Active — public display</option>
                    <option value="DRAFT">Draft — not yet published</option>
                    <option value="ARCHIVED">Archived — hidden</option>
                  </select>
                </FormField>
              </div>
              <div className="ws-row">
                <FormField label="Product family" id="pm-family">
                  <select id="pm-family" value={formData.family} onChange={e => set('family', e.target.value)}>
                    {PRODUCT_FAMILIES.map(f => <option key={f.value} value={f.value}>{f.label}</option>)}
                  </select>
                </FormField>
                <BadgeField
                  idPrefix="pm"
                  resetKey={product?.id}
                  hint="Auto = driven by sales & recency"
                  value={formData.cardBadge}
                  onChange={v => set('cardBadge', v)}
                />
              </div>
              <FormField label="Description" id="pm-desc" hint="Shown on the storefront below the product title.">
                <textarea
                  id="pm-desc"
                  rows={3}
                  value={formData.description}
                  onChange={e => set('description', e.target.value)}
                  placeholder="Describe the sensory notes and inspiration behind this creation…"
                />
              </FormField>
            </WorkspaceCard>

            <WorkspaceCard id="pm-supply" icon={Truck} title="Supply" subtitle={isEdit ? `Primary & ${altSuppliers.length} alternative${altSuppliers.length === 1 ? '' : 's'}` : 'Primary supplier'} nested as="section" collapsed={collapsed['supply'] ?? false} onToggle={() => toggle('supply')}>
              <FormField label="Primary supplier" id="pm-supplier">
                <select id="pm-supplier" value={formData.supplierId} onChange={e => set('supplierId', e.target.value)}>
                  <option value="">Select supplier…</option>
                  {suppliers.map(sup => <option key={sup.id} value={sup.id}>{sup.name}</option>)}
                </select>
              </FormField>

              {isEdit && (
                <>
                  <div className="pm-subheading">Alternative suppliers</div>
                  <div className="pm-alt-list">
                    {altSuppliers.map(s => (
                      <div key={s.id} className="pm-alt-row">
                        <span className="pm-alt-name">{s.supplier?.name}</span>
                        <span className="pm-alt-meta">
                          {s.supplierSku && <span>SKU: {s.supplierSku}</span>}
                          {s.leadTimeDays != null && <span>{s.leadTimeDays}d lead</span>}
                          {s.minOrderQty != null && <span>MOQ {s.minOrderQty}</span>}
                        </span>
                        <button type="button" className="pm-icon-btn" onClick={() => removeAltSupplier(s.id)} aria-label={`Remove ${s.supplier?.name}`}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                    {altSuppliers.length === 0 && <p className="pm-empty">No alternative suppliers linked yet.</p>}
                  </div>
                  <div className="pm-alt-add">
                    <select aria-label="Add alternative supplier" value={newAltSupplier.supplierId} onChange={e => setNewAltSupplier(s => ({ ...s, supplierId: e.target.value }))} className="form-input">
                      <option value="">Add supplier…</option>
                      {suppliers.filter(sup => sup.id !== formData.supplierId).map(sup => (
                        <option key={sup.id} value={sup.id}>{sup.name}</option>
                      ))}
                    </select>
                    <input aria-label="Supplier SKU" type="text" placeholder="Supplier SKU" value={newAltSupplier.supplierSku} onChange={e => setNewAltSupplier(s => ({ ...s, supplierSku: e.target.value }))} className="form-input" />
                    <input aria-label="Lead time (days)" type="number" placeholder="Lead days" value={newAltSupplier.leadTimeDays} onChange={e => setNewAltSupplier(s => ({ ...s, leadTimeDays: e.target.value }))} className="form-input" />
                    <input aria-label="MOQ" type="number" placeholder="MOQ" value={newAltSupplier.minOrderQty} onChange={e => setNewAltSupplier(s => ({ ...s, minOrderQty: e.target.value }))} className="form-input" />
                    <button type="button" className="btn btn--sm" onClick={addAltSupplier} aria-label="Add supplier">
                      <Plus size={14} /> Add
                    </button>
                  </div>
                </>
              )}
            </WorkspaceCard>
          </div>
        )}

        {/* ── CLASSIFICATION ───────────────────────────────── */}
        {activeTab === 'classification' && (
          <div className="ws-stack pm-stack">
            {isPerfume ? (
              <>
                <WorkspaceCard id="pm-type" icon={Sparkles} title="Artisan classification" subtitle="Type, concentration, longevity" nested as="section" collapsed={collapsed['type'] ?? false} onToggle={() => toggle('type')}>
                  <FormField label="Product type" id="pm-ptype">
                    <select id="pm-ptype" value={formData.type} onChange={e => set('type', e.target.value)}>
                      {PERFUME_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </FormField>
                  <div className="ws-row">
                    <FormField label="Oil concentration" hint="Auto-set from product type" id="pm-oil">
                      <input id="pm-oil" type="text" value={formData.oilConcentration} readOnly className="pm-readonly" />
                    </FormField>
                    <FormField label="Longevity profile" hint="Auto-set from product type" id="pm-long">
                      <input id="pm-long" type="text" value={formData.longevity} readOnly className="pm-readonly" />
                    </FormField>
                  </div>
                </WorkspaceCard>

                <WorkspaceCard id="pm-sensory" icon={Layers} title="Sensory architecture" subtitle="Category, scent family, character" nested as="section" collapsed={collapsed['sensory'] ?? false} onToggle={() => toggle('sensory')}>
                  <div className="ws-row">
                    <FormField label="Category" required id="pm-cat">
                      <select id="pm-cat" value={formData.categoryId} onChange={e => set('categoryId', e.target.value)} required>
                        <option value="">Select category…</option>
                        {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
                      </select>
                    </FormField>
                    <FormField label="Scent family" id="pm-sf">
                      <select id="pm-sf" value={formData.scentFamily} onChange={e => set('scentFamily', e.target.value)}>
                        <option value="">None</option>
                        {familyOptions.map(f => <option key={f} value={f}>{f}</option>)}
                      </select>
                    </FormField>
                  </div>
                  <FormField label="Classification character" hint="Auto-set from scent family" id="pm-char">
                    <input id="pm-char" type="text" value={formData.characteristic} readOnly className="pm-readonly" />
                  </FormField>
                </WorkspaceCard>

                <WorkspaceCard id="pm-notes" icon={Sparkles} title="Scent architecture" subtitle="Top, heart, and base notes" nested as="section" collapsed={collapsed['notes'] ?? false} onToggle={() => toggle('notes')}>
                  <div className="pm-note-search">
                    <input
                      type="search"
                      placeholder="Search a scent note…"
                      value={noteSearch}
                      onChange={e => setNoteSearch(e.target.value)}
                      className="form-input"
                    />
                  </div>
                  <div className="pm-notes-grid">
                    {[
                      { key: 'topNotes', label: 'Top notes' },
                      { key: 'heartNotes', label: 'Heart notes' },
                      { key: 'baseNotes', label: 'Base notes' },
                    ].map(({ key, label }) => (
                      <div key={key} className="pm-note-col">
                        <div className="pm-note-col__head">
                          <span>{label}</span>
                          <span className="pm-note-count">{(formData[key] || []).length}</span>
                        </div>
                        <div className="pm-note-chips">
                          {filteredNotes.map(note => {
                            const checked = formData[key]?.includes(note);
                            return (
                              <label key={note} className={`pm-chip ${checked ? 'pm-chip--on' : ''}`}>
                                <input type="checkbox" checked={!!checked} onChange={() => toggleNote(key, note)} />
                                <span>{note}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </WorkspaceCard>
              </>
            ) : (
              <WorkspaceCard id="pm-attrs" icon={Boxes} title={`${familyLabel} attributes`} subtitle="Family-driven properties" nested as="section" collapsed={collapsed['attrs'] ?? false} onToggle={() => toggle('attrs')}>
                <div className="ws-row">
                  <FormField label="Category" required id="pm-ncat">
                    <select id="pm-ncat" value={formData.categoryId} onChange={e => set('categoryId', e.target.value)} required>
                      <option value="">Select category…</option>
                      {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
                    </select>
                  </FormField>
                  <FormField label="Scent family" id="pm-nsf" hint="Groups this product with related scents in &quot;Complete the Scent Experience&quot;.">
                    <select id="pm-nsf" value={formData.scentFamily} onChange={e => set('scentFamily', e.target.value)}>
                      <option value="">None</option>
                      {familyOptions.map(f => <option key={f} value={f}>{f}</option>)}
                    </select>
                  </FormField>
                </div>

                {attributeDefs.filter(d => !d.appliesToVariant).map(def => {
                  const fid = `pm-attr-${def.id}`;
                  return (
                    <FormField label={`${def.label}${def.unit ? ` (${def.unit})` : ''}`} key={def.id} id={fid}>
                      {def.dataType === 'ENUM' ? (
                        <select id={fid} value={attributeValues[def.id] || ''} onChange={e => setAttributeValue(def.id, e.target.value)}>
                          <option value="">Select…</option>
                          {(def.options || []).map(opt => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                      ) : def.dataType === 'BOOLEAN' ? (
                        <select id={fid} value={attributeValues[def.id] || 'false'} onChange={e => setAttributeValue(def.id, e.target.value)}>
                          <option value="false">No</option>
                          <option value="true">Yes</option>
                        </select>
                      ) : (
                        <input
                          id={fid}
                          type={def.dataType === 'NUMBER' ? 'number' : 'text'}
                          value={attributeValues[def.id] || ''}
                          onChange={e => setAttributeValue(def.id, e.target.value)}
                        />
                      )}
                    </FormField>
                  );
                })}

                {attributeDefs.filter(d => !d.appliesToVariant).length === 0 && (
                  <p className="pm-empty">No attributes defined for this family yet. Add some under Admin → Attributes.</p>
                )}
              </WorkspaceCard>
            )}
          </div>
        )}

        {/* ── GALLERY ──────────────────────────────────────── */}
        {activeTab === 'images' && (
          <div className="ws-stack pm-stack">
            <WorkspaceCard id="pm-gallery" icon={ImagePlus} title="Visual assets" subtitle="Drag to reorder — first image is the primary thumbnail" nested as="section" collapsed={collapsed['gallery'] ?? false} onToggle={() => toggle('gallery')}>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*"
                onChange={handleImageUpload}
                style={{ display: 'none' }}
              />
              <div
                className={`pm-uploader ${dragOver ? 'pm-uploader--drag' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}
              >
                <UploadCloud size={28} />
                <div>
                  <strong>Drop images here, or click to browse</strong>
                  <p>PNG, JPG, WebP. The first image is used as the primary thumbnail.</p>
                </div>
              </div>

              {images.length > 0 && (
                <ReactSortable
                  list={images}
                  setList={setImages}
                  className="pm-img-grid"
                  animation={250}
                  handle=".pm-img-drag"
                >
                  {images.map((img, i) => (
                    <div key={img.id} className="pm-img">
                      <div className="pm-img__frame">
                        {i === 0 && <span className="pm-img__primary">PRIMARY</span>}
                        <img src={img.url} alt={img.altText || `Product image ${i + 1}`} />
                        <button type="button" className="pm-img__drag" aria-label="Drag to reorder" title="Drag to reorder">
                          <GripVertical size={14} />
                        </button>
                        <button type="button" className="pm-img__del" onClick={() => removeImage(img.id)} aria-label="Remove image">
                          <Trash2 size={14} />
                        </button>
                      </div>
                      {img.mediaId ? (
                        <input
                          type="text"
                          className="pm-img__alt form-input"
                          placeholder="Alt text (accessibility & SEO)"
                          value={img.altText || ''}
                          onChange={e => updateAltText(img, e.target.value)}
                          onBlur={() => saveAltText(img)}
                        />
                      ) : (
                        <span className="pm-img__alt-pending">Save the product to add alt text</span>
                      )}
                    </div>
                  ))}
                </ReactSortable>
              )}
            </WorkspaceCard>
          </div>
        )}

        {/* ── VARIANTS ─────────────────────────────────────── */}
        {activeTab === 'inventory' && (
          <div className="ws-stack pm-stack">
            <WorkspaceCard
              id="pm-vars"
              icon={Package}
              title="Variants"
              subtitle={`${variants.length} ${variants.length === 1 ? 'variant' : 'variants'}`}
              nested
              as="section"
              collapsed={collapsed['vars'] ?? false}
              onToggle={() => toggle('vars')}
              footer={
                <button type="button" className="btn btn--sm" onClick={addVariant}>
                  <Plus size={14} /> New variant
                </button>
              }
            >
              <div className="pm-variants">
                {variants.map((v, i) => (
                  <div key={v.id || i} className="pm-variant">
                    <div className="pm-variant__head">
                      <span className="pm-variant__num">Variant {i + 1}</span>
                      <button type="button" className="pm-icon-btn" onClick={() => removeVariant(i)} disabled={variants.length === 1} aria-label={`Remove variant ${i + 1}`}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <div className="ws-row">
                      <FormField label="Designation / size" id={`pm-v-size-${i}`}>
                        <select
                          id={`pm-v-size-${i}`}
                          value={v.size}
                          onChange={e => {
                            const val = e.target.value;
                            updateVariant(i, 'size', val);
                            if (val === 'Full Size') updateVariant(i, 'volume', '100');
                            else if (val === 'Travel Size') updateVariant(i, 'volume', '50');
                          }}
                        >
                          <option value="Full Size">Full Size</option>
                          <option value="Travel Size">Travel Size</option>
                          <option value="Other">Other</option>
                        </select>
                      </FormField>
                      <FormField label="SKU registry" id={`pm-v-sku-${i}`}>
                        <input id={`pm-v-sku-${i}`} type="text" value={v.sku} onChange={e => updateVariant(i, 'sku', e.target.value)} placeholder="PRD-50-UD" />
                      </FormField>
                    </div>
                    <div className="ws-row">
                      <FormField label="Volume" id={`pm-v-vol-${i}`}>
                        <input id={`pm-v-vol-${i}`} type="number" value={v.volume} onChange={e => updateVariant(i, 'volume', e.target.value)} readOnly={v.size !== 'Other'} className={v.size !== 'Other' ? 'pm-readonly' : ''} />
                      </FormField>
                      <FormField label="UOM" id={`pm-v-uom-${i}`} hint="ml, g, ea…">
                        <input id={`pm-v-uom-${i}`} type="text" value={v.uom} onChange={e => updateVariant(i, 'uom', e.target.value)} placeholder="ml" maxLength={20} />
                      </FormField>
                    </div>
                    <div className="ws-row">
                      <FormField label="Retail price (R)" id={`pm-v-price-${i}`}>
                        <input id={`pm-v-price-${i}`} type="number" step="0.01" value={v.price} onChange={e => updateVariant(i, 'price', e.target.value)} placeholder="1250" />
                      </FormField>
                      <FormField label="Cost price (R)" id={`pm-v-cost-${i}`}>
                        <input id={`pm-v-cost-${i}`} type="number" step="0.01" value={v.costPrice} onChange={e => updateVariant(i, 'costPrice', e.target.value)} placeholder="450" />
                      </FormField>
                    </div>
                    <div className="ws-row">
                      <FormField label="Packaging cost (R)" id={`pm-v-pack-${i}`}>
                        <input id={`pm-v-pack-${i}`} type="number" step="0.01" value={v.packagingCost} onChange={e => updateVariant(i, 'packagingCost', e.target.value)} placeholder="15" />
                      </FormField>
                      <FormField label="Labelling cost (R)" id={`pm-v-lab-${i}`}>
                        <input id={`pm-v-lab-${i}`} type="number" step="0.01" value={v.labellingCost} onChange={e => updateVariant(i, 'labellingCost', e.target.value)} placeholder="5" />
                      </FormField>
                    </div>
                    {formData.family === 'GIFT_SET' ? (
                      <GiftSetStockNote product={product} />
                    ) : (
                    <div className="ws-row">
                      <FormField label="Stock on hand" id={`pm-v-qty-${i}`}>
                        <input id={`pm-v-qty-${i}`} type="number" value={v.quantity} onChange={e => updateVariant(i, 'quantity', e.target.value)} placeholder="10" />
                      </FormField>
                      <FormField label="Low-stock alert" id={`pm-v-low-${i}`}>
                        <input id={`pm-v-low-${i}`} type="number" value={v.lowStockThreshold} onChange={e => updateVariant(i, 'lowStockThreshold', e.target.value)} placeholder="5" />
                      </FormField>
                    </div>
                    )}
                    <div className="ws-row">
                      <FormField label="Weight (g)" id={`pm-v-wt-${i}`}>
                        <input id={`pm-v-wt-${i}`} type="number" value={v.weightGrams} onChange={e => updateVariant(i, 'weightGrams', e.target.value)} placeholder="150" />
                      </FormField>
                      <FormField label="Barcode" id={`pm-v-bar-${i}`}>
                        <input id={`pm-v-bar-${i}`} type="text" value={v.barcode} onChange={e => updateVariant(i, 'barcode', e.target.value)} />
                      </FormField>
                    </div>
                  </div>
                ))}
              </div>
            </WorkspaceCard>
          </div>
        )}

        {/* ── MERCHANDISING ────────────────────────────────── */}
        {activeTab === 'merchandising' && (
          <div className="ws-stack pm-stack">
            <WorkspaceCard id="pm-feat" icon={Star} title="Featured placement" subtitle="Promote on homepage and shop" nested as="section" collapsed={collapsed['feat'] ?? false} onToggle={() => toggle('feat')}>
              <label className="pm-check">
                <input
                  type="checkbox"
                  checked={formData.isFeatured}
                  onChange={e => set('isFeatured', e.target.checked)}
                />
                <span>Feature this product at the top of the shop and in Favourites</span>
              </label>
              <FormField label="Featured position" hint="Lower numbers appear first among featured products." id="pm-feat-order">
                <input
                  id="pm-feat-order"
                  type="number"
                  min="0"
                  value={formData.featuredOrder}
                  disabled={!formData.isFeatured}
                  onChange={e => set('featuredOrder', e.target.value)}
                />
              </FormField>
            </WorkspaceCard>

            <WorkspaceCard id="pm-gift" icon={Gift} title="Gifted by TOCA" subtitle="Homepage gift selection" nested as="section" collapsed={collapsed['gift'] ?? false} onToggle={() => toggle('gift')}>
              <label className="pm-check">
                <input
                  type="checkbox"
                  checked={formData.isGiftPick}
                  onChange={e => set('isGiftPick', e.target.checked)}
                />
                <span>Show this product in &ldquo;Gifted by TOCA&rdquo; on the homepage</span>
              </label>
              <FormField label="Gift position" hint="Lower numbers appear first. Live gift sets are included automatically." id="pm-gift-order">
                <input
                  id="pm-gift-order"
                  type="number"
                  min="0"
                  value={formData.giftOrder}
                  disabled={!formData.isGiftPick}
                  onChange={e => set('giftOrder', e.target.value)}
                />
              </FormField>
            </WorkspaceCard>

            <WorkspaceCard id="pm-pair" icon={Sparkles} title="Complete the scent experience" subtitle={isEdit ? `${pairingIds.length} selected` : 'Available after save'} nested as="section" collapsed={collapsed['pair'] ?? false} onToggle={() => toggle('pair')}>
              {isEdit ? (
                <>
                  <p className="pm-hint">
                    Choose products to recommend with this one — they appear on both products' pages. After your picks, products in other categories with the same scent family are suggested automatically.
                  </p>
                  <input
                    type="search"
                    className="form-input pm-pair-search"
                    placeholder="Filter by name, category or scent family…"
                    value={pairingSearch}
                    onChange={e => setPairingSearch(e.target.value)}
                  />
                  <div className="pm-pair-list">
                    {catalogue
                      .filter(p => p.id !== product.id)
                      .filter(p => {
                        const q = pairingSearch.trim().toLowerCase();
                        if (!q) return true;
                        return [p.name, p.category?.name, p.scentFamily].some(v => (v || '').toLowerCase().includes(q));
                      })
                      .sort((a, b) => Number(pairingIds.includes(b.id)) - Number(pairingIds.includes(a.id))
                        || (a.category?.name || '').localeCompare(b.category?.name || '')
                        || a.name.localeCompare(b.name))
                      .map(p => (
                        <label key={p.id} className={`pm-pair-item ${pairingIds.includes(p.id) ? 'pm-pair-item--on' : ''}`}>
                          <input type="checkbox" checked={pairingIds.includes(p.id)} onChange={() => togglePairing(p.id)} />
                          <span className="pm-pair-item__name">{p.name}</span>
                          <span className="pm-pair-item__meta">
                            {p.category?.name || 'Uncategorised'}
                            {p.scentFamily ? ` · ${p.scentFamily}` : ''}
                            {p.status !== 'ACTIVE' ? ` · ${p.status.toLowerCase()}` : ''}
                          </span>
                        </label>
                      ))}
                  </div>
                  <p className="pm-hint">{pairingIds.length} selected (up to 12; the first 4 show on the site)</p>
                </>
              ) : (
                <p className="pm-hint">Save the product first, then return here to choose pairings.</p>
              )}
            </WorkspaceCard>
          </div>
        )}
      </form>

      <style dangerouslySetInnerHTML={{ __html: `
        .pm-form { padding-top: var(--sp-4, 16px); }
        .pm-stack { gap: 18px; }

        .pm-error {
          display: flex; align-items: center; gap: 8px;
          padding: var(--sp-3) var(--sp-4);
          margin-bottom: var(--sp-4);
          background: rgba(201, 60, 44, 0.12);
          border: 1px solid rgba(201, 60, 44, 0.45);
          border-radius: var(--r, 8px);
          color: var(--text-primary); font-size: 0.85rem;
        }

        .pm-readonly { background: var(--bg-page, #1a1917) !important; color: var(--text-muted) !important; cursor: not-allowed !important; }

        .pm-subheading {
          font-size: 0.65rem; letter-spacing: 0.18em; text-transform: uppercase;
          color: var(--y-base); font-weight: 700;
          padding-top: var(--sp-3); margin-top: var(--sp-3);
          border-top: 1px dashed var(--border-low, rgba(255,255,255,0.08));
        }
        .pm-empty { font-size: 0.78rem; color: var(--text-muted); font-style: italic; margin: var(--sp-3) 0; }
        .pm-hint { font-size: 0.78rem; color: var(--text-muted); line-height: 1.5; margin: 0 0 var(--sp-3); }

        .pm-icon-btn {
          width: 32px; height: 32px; display: grid; place-items: center;
          background: none; border: 1px solid var(--border-default); border-radius: var(--r, 8px);
          color: var(--text-muted); cursor: pointer; transition: all 0.15s ease; flex-shrink: 0;
        }
        .pm-icon-btn:hover:not(:disabled) { border-color: #c0392b; color: #c0392b; }
        .pm-icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }

        .pm-check {
          display: flex; align-items: center; gap: var(--sp-3);
          cursor: pointer; padding: var(--sp-2) 0;
          min-height: var(--tap, 44px); user-select: none;
        }
        .pm-check input { width: 18px; height: 18px; accent-color: var(--y-base); cursor: pointer; }

        /* ── Alt suppliers ── */
        .pm-alt-list { display: flex; flex-direction: column; gap: var(--sp-2); margin: var(--sp-3) 0; }
        .pm-alt-row {
          display: flex; align-items: center; gap: var(--sp-3);
          padding: var(--sp-2) var(--sp-3);
          background: var(--bg-page, rgba(0,0,0,0.12)); border: 1px solid var(--border-low, rgba(255,255,255,0.06));
          border-radius: var(--r, 8px); font-size: 0.78rem;
        }
        .pm-alt-name { color: var(--text-primary); font-weight: 600; flex-shrink: 0; }
        .pm-alt-meta { color: var(--text-muted); font-size: 0.72rem; display: flex; gap: var(--sp-3); flex-wrap: wrap; }
        .pm-alt-add {
          display: grid; grid-template-columns: 1fr; gap: var(--sp-2);
          margin-top: var(--sp-2);
        }
        @media (min-width: 640px) {
          .pm-alt-add { grid-template-columns: 2fr 1fr 1fr 1fr auto; }
        }

        /* ── Scent notes ── */
        .pm-note-search { margin-bottom: var(--sp-3); }
        .pm-notes-grid { display: flex; flex-direction: column; gap: var(--sp-4); }
        @media (min-width: 768px) {
          .pm-notes-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: var(--sp-4); }
        }
        .pm-note-col__head {
          display: flex; align-items: center; justify-content: space-between;
          font-size: 0.65rem; letter-spacing: 0.18em; text-transform: uppercase;
          color: var(--y-base); font-weight: 700;
          padding-bottom: var(--sp-2); margin-bottom: var(--sp-2);
          border-bottom: 1px solid var(--border-low, rgba(255,255,255,0.06));
        }
        .pm-note-count {
          background: var(--bg-page, rgba(0,0,0,0.15)); color: var(--text-muted);
          padding: 2px 8px; border-radius: 999px; font-size: 0.65rem;
        }
        .pm-note-chips {
          display: flex; flex-wrap: wrap; gap: 4px;
          max-height: 240px; overflow-y: auto;
          padding: 2px;
        }
        .pm-chip {
          display: inline-flex; align-items: center; gap: 4px;
          padding: 4px 10px; border-radius: 999px;
          background: var(--bg-page, rgba(0,0,0,0.15));
          border: 1px solid var(--border-low, rgba(255,255,255,0.08));
          color: var(--text-secondary); font-size: 0.72rem; cursor: pointer;
          transition: all 0.12s ease; user-select: none;
        }
        .pm-chip input { display: none; }
        .pm-chip:hover { border-color: var(--y-base); color: var(--text-primary); }
        .pm-chip--on {
          background: rgba(var(--y-rgb), 0.14);
          border-color: var(--y-base);
          color: var(--y-base);
          font-weight: 600;
        }

        /* ── Image uploader & grid ── */
        .pm-uploader {
          display: flex; align-items: center; gap: var(--sp-4);
          padding: var(--sp-5); margin-bottom: var(--sp-4);
          background: var(--bg-page, rgba(0,0,0,0.12));
          border: 1.5px dashed var(--border-default);
          border-radius: var(--r, 8px);
          color: var(--text-secondary); cursor: pointer;
          transition: all 0.15s ease;
        }
        .pm-uploader:hover, .pm-uploader--drag { border-color: var(--y-base); background: rgba(var(--y-rgb), 0.06); }
        .pm-uploader > svg { color: var(--y-base); flex-shrink: 0; }
        .pm-uploader strong { display: block; font-size: 0.88rem; color: var(--text-primary); font-weight: 600; margin-bottom: 4px; }
        .pm-uploader p { margin: 0; font-size: 0.76rem; color: var(--text-muted); }

        .pm-img-grid {
          display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
          gap: var(--sp-3);
        }
        .pm-img { display: flex; flex-direction: column; gap: 6px; }
        .pm-img__frame {
          position: relative; aspect-ratio: 1 / 1;
          border-radius: var(--r, 8px); overflow: hidden;
          border: 1px solid var(--border-default);
          background: var(--bg-page, rgba(0,0,0,0.15));
        }
        .pm-img__frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .pm-img__primary {
          position: absolute; top: 6px; left: 6px; z-index: 2;
          padding: 2px 6px; background: var(--y-base); color: var(--text-inverse, #1a1917);
          font-size: 0.55rem; font-weight: 700; letter-spacing: 0.1em; border-radius: 4px;
        }
        .pm-img__drag, .pm-img__del {
          position: absolute; width: 28px; height: 28px;
          display: grid; place-items: center;
          background: rgba(0, 0, 0, 0.6);
          border: 1px solid rgba(255, 255, 255, 0.15);
          color: #fff; border-radius: var(--r, 8px);
          cursor: pointer; opacity: 0; transition: opacity 0.15s ease;
        }
        .pm-img__drag { top: 6px; right: 6px; cursor: grab; }
        .pm-img__del { bottom: 6px; right: 6px; }
        .pm-img__del:hover { background: #c0392b; border-color: #c0392b; }
        .pm-img__frame:hover .pm-img__drag,
        .pm-img__frame:hover .pm-img__del,
        .pm-img__frame:focus-within .pm-img__drag,
        .pm-img__frame:focus-within .pm-img__del { opacity: 1; }
        @media (hover: none) {
          .pm-img__drag, .pm-img__del { opacity: 1; }
        }
        .pm-img__alt { font-size: 0.72rem; padding: 6px 8px; }
        .pm-img__alt-pending { font-size: 0.68rem; color: var(--text-muted); font-style: italic; text-align: center; padding: 4px 0; }

        /* ── Variants ── */
        .pm-variants { display: flex; flex-direction: column; gap: var(--sp-4); }
        .pm-variant {
          padding: var(--sp-4);
          border: 1px solid var(--border-low, rgba(255,255,255,0.06));
          border-radius: var(--r, 8px);
          background: var(--bg-page, rgba(0,0,0,0.12));
        }
        .pm-variant__head {
          display: flex; align-items: center; justify-content: space-between;
          margin-bottom: var(--sp-3);
        }
        .pm-variant__num {
          font-size: 0.65rem; letter-spacing: 0.18em; text-transform: uppercase;
          color: var(--y-base); font-weight: 700;
        }

        /* ── Pairings ── */
        .pm-pair-search { margin-bottom: var(--sp-3); }
        .pm-pair-list {
          display: flex; flex-direction: column; gap: 4px;
          max-height: 420px; overflow-y: auto;
          padding: 2px; margin-bottom: var(--sp-3);
        }
        .pm-pair-item {
          display: grid; grid-template-columns: auto 1fr auto;
          align-items: center; gap: var(--sp-3);
          padding: var(--sp-3);
          border: 1px solid var(--border-low, rgba(255,255,255,0.06));
          border-radius: var(--r, 8px);
          background: var(--bg-page, rgba(0,0,0,0.12));
          cursor: pointer; transition: all 0.12s ease;
        }
        .pm-pair-item:hover { border-color: var(--border-default); }
        .pm-pair-item input { width: 16px; height: 16px; accent-color: var(--y-base); cursor: pointer; }
        .pm-pair-item__name { font-size: 0.84rem; color: var(--text-primary); font-weight: 500; }
        .pm-pair-item__meta { font-size: 0.72rem; color: var(--text-muted); white-space: nowrap; }
        .pm-pair-item--on {
          background: rgba(var(--y-rgb), 0.08);
          border-color: var(--y-base);
        }
        @media (max-width: 640px) {
          .pm-pair-item { grid-template-columns: auto 1fr; }
          .pm-pair-item__meta { grid-column: 2 / 3; }
        }

        .pm-spin { animation: pm-spin 1s linear infinite; }
        @keyframes pm-spin { to { transform: rotate(360deg); } }
      `}} />
    </Drawer>
  );
};

export default ProductModal;
