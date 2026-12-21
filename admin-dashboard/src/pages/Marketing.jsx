import { useState, useEffect, useMemo, useCallback } from 'react';
import { campaignsApi, promotionsApi, adminOpsApi } from '../services/api';
import { FormField } from '../components/FormField';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { Drawer } from '../components/Drawer';
import { ImageSlot } from '../components/ImageSlot';
import { WorkspaceCard, WorkspaceDirtyBadge } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceFields } from '../components/WorkspaceFields';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { useDirtyKeys } from '../hooks/useDirtyKeys';
import { useHashTab } from '../hooks/useHashTab';
import { useBeforeUnloadDirty } from '../hooks/useBeforeUnloadDirty';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import { InfoTip } from '../components/InfoTip';
import {
  LinkedPromotions, LinkedCampaign, MarketingWarnings,
  SuggestionsList, MarketingContextStyles,
} from '../components/MarketingContext';
import {
  Megaphone, Plus, Save, Loader2, Trash2, X, RotateCcw, Power, ExternalLink,
  Tags, Ticket, Hash, ShoppingCart, Pause, Play, Archive, Clock, CheckCircle,
  Calendar, Percent, DollarSign, Package, Grid3X3, AlertCircle, RefreshCw, Link2,
} from 'lucide-react';

// ══════════════════════════════════════════════════════════════════════════════
// TOP-LEVEL TABS
// ══════════════════════════════════════════════════════════════════════════════

const TOP_TABS = [
  { id: 'campaigns', label: 'Campaigns', icon: Megaphone },
  { id: 'promotions', label: 'Promotions', icon: Tags },
  { id: 'coupons', label: 'Coupons', icon: Ticket },
];

// ══════════════════════════════════════════════════════════════════════════════
// HELPERS
// ══════════════════════════════════════════════════════════════════════════════

function toLocalDatetime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ══════════════════════════════════════════════════════════════════════════════
// PROMOTIONS HELPERS
// ══════════════════════════════════════════════════════════════════════════════

const PROMO_TYPES = [
  { value: 'PRODUCT', label: 'Product-specific' },
  { value: 'CATEGORY', label: 'Category-wide' },
  { value: 'COLLECTION', label: 'Collection' },
  { value: 'CART', label: 'Cart-wide' },
  { value: 'CODE', label: 'Promo code' },
];

const DISCOUNT_TYPES = [
  { value: 'PERCENTAGE', label: 'Percentage (%)' },
  { value: 'FIXED_AMOUNT', label: 'Fixed amount (R)' },
];

const PROMO_STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PAUSED', label: 'Paused' },
  { value: 'ARCHIVED', label: 'Archived' },
];

const STACK_POLICIES = [
  { value: 'NONE', label: 'Non-stackable' },
  { value: 'SAME_TYPE', label: 'Stack with same type' },
  { value: 'ANY', label: 'Stack with any' },
];

const STATUS_MAP = {
  active: 'success', live: 'success',
  scheduled: 'info',
  draft: 'neutral',
  paused: 'warning',
  expired: 'warning', ended: 'warning',
  archived: 'neutral',
};

function promoDiscountLabel(p) {
  if (!p) return '';
  if (p.discountType === 'PERCENTAGE') return `${Number(p.discountValue)}% off`;
  return `R${Number(p.discountValue).toFixed(2)} off`;
}

function promoSubtitle(p) {
  const parts = [];
  parts.push(PROMO_TYPES.find(t => t.value === p.promotionType)?.label || p.promotionType);
  parts.push(promoDiscountLabel(p));
  if (p.code) parts.push(`Code: ${p.code}`);
  if (p.startsAt) {
    parts.push('from ' + new Date(p.startsAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' }));
  }
  return parts.join(' · ');
}

// ══════════════════════════════════════════════════════════════════════════════
// CAMPAIGNS HELPERS
// ══════════════════════════════════════════════════════════════════════════════

const EMPTY_CAMPAIGN = {
  name: '', eyebrow: '', heading: '', subheading: '',
  ctaLabel: '', ctaHref: '', startsAt: '', endsAt: '',
  isActive: false, priority: '0',
};
const CAMPAIGN_KEYS = Object.keys(EMPTY_CAMPAIGN);

const pickCampaignFields = (row) => ({
  name: row.name || '', eyebrow: row.eyebrow || '',
  heading: row.heading || '', subheading: row.subheading || '',
  ctaLabel: row.ctaLabel || '', ctaHref: row.ctaHref || '',
  startsAt: toLocalDatetime(row.startsAt), endsAt: toLocalDatetime(row.endsAt),
  isActive: row.isActive ?? false, priority: String(row.priority ?? 0),
});

const toCampaignPayload = (form) => ({
  name: form.name, eyebrow: form.eyebrow, heading: form.heading,
  subheading: form.subheading, ctaLabel: form.ctaLabel, ctaHref: form.ctaHref,
  startsAt: form.startsAt ? new Date(form.startsAt).toISOString() : undefined,
  endsAt: form.endsAt ? new Date(form.endsAt).toISOString() : null,
  isActive: form.isActive, priority: parseInt(form.priority, 10) || 0,
});

function campaignStatus(c) {
  if (!c.isActive) return 'draft';
  const now = new Date();
  if (new Date(c.startsAt) > now) return 'scheduled';
  if (c.endsAt && new Date(c.endsAt) <= now) return 'ended';
  return 'live';
}

function campaignSubtitle(c) {
  const parts = [];
  const st = campaignStatus(c);
  parts.push(st);
  if (c.heading) parts.push(c.heading);
  if (c.startsAt) parts.push('from ' + new Date(c.startsAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' }));
  return parts.join(' · ');
}

// ══════════════════════════════════════════════════════════════════════════════
// COUPON HELPERS
// ══════════════════════════════════════════════════════════════════════════════

const isPercent = (c) => c.discountType === 'PERCENT' || c.discountType === 'PERCENTAGE';
const couponDiscount = (c) => isPercent(c) ? `${c.value}%` : `R${c.value}`;
const isEnded = (c) =>
  (c.expiryDate && new Date(c.expiryDate) < new Date()) ||
  (c.usageLimit && (c.usedCount || 0) >= c.usageLimit);

// ══════════════════════════════════════════════════════════════════════════════
// FLAT DIRTY-TRACKING FOR CAMPAIGNS
// ══════════════════════════════════════════════════════════════════════════════

const flattenCampaigns = (formsById) => {
  const out = {};
  for (const id of Object.keys(formsById || {})) {
    const f = formsById[id] || {};
    for (const k of CAMPAIGN_KEYS) {
      out[`${id}.${k}`] = typeof f[k] === 'boolean' ? String(f[k]) : (f[k] || '');
    }
  }
  return out;
};

// ══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ══════════════════════════════════════════════════════════════════════════════

export function Marketing() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('campaigns', 'write');
  const canDelete = hasPermission('campaigns', 'delete');

  const [topTab, setTopTab, topScrollRef] = useHashTab(TOP_TABS);

  // ── CAMPAIGNS STATE ──
  const [campaigns, setCampaigns] = useState([]);
  const [campaignsLoading, setCampaignsLoading] = useState(true);
  const [campaignSearch, setCampaignSearch] = useState('');
  const [cBaselines, setCBaselines] = useState({});
  const [cForms, setCForms] = useState({});
  const [cCollapsed, setCCollapsed] = useState(() => new Set());
  const [cSaving, setCSaving] = useState({});
  const [uploadingSlot, setUploadingSlot] = useState(null);
  const [cDeleteTarget, setCDeleteTarget] = useState(null);
  const [cDeleting, setCDeleting] = useState(false);
  const [newCampaign, setNewCampaign] = useState(null);
  const [cCreating, setCCreating] = useState(false);
  const [cContexts, setCContexts] = useState({});

  // ── PROMOTIONS STATE ──
  const [promotions, setPromotions] = useState([]);
  const [promosLoading, setPromosLoading] = useState(true);
  const [promoSearch, setPromoSearch] = useState('');
  const [promoFilter, setPromoFilter] = useState('all');
  const [promoDrawer, setPromoDrawer] = useState(false);
  const [promoEditing, setPromoEditing] = useState(null);
  const [promoForm, setPromoForm] = useState({});
  const [promoSaving, setPromoSaving] = useState(false);
  const [promoDeleteTarget, setPromoDeleteTarget] = useState(null);
  const [promoDeleting, setPromoDeleting] = useState(false);
  const [campaignOptions, setCampaignOptions] = useState([]);

  // ── COUPONS STATE ──
  const [coupons, setCoupons] = useState([]);
  const [couponsLoading, setCouponsLoading] = useState(true);
  const [couponSearch, setCouponSearch] = useState('');
  const [couponFilter, setCouponFilter] = useState('all');
  const [couponDrawer, setCouponDrawer] = useState(false);
  const [couponSubmitting, setCouponSubmitting] = useState(false);
  const [couponDeleteTarget, setCouponDeleteTarget] = useState(null);
  const [couponDeleting, setCouponDeleting] = useState(false);
  const [couponOpen, setCouponOpen] = useState({});
  const [couponForm, setCouponForm] = useState({
    code: '', discountType: 'PERCENT', value: '', expiryDate: '', usageLimit: '',
  });

  // ── FETCH DATA ──
  const fetchCampaigns = useCallback(async () => {
    setCampaignsLoading(true);
    try {
      const data = await campaignsApi.list();
      const list = Array.isArray(data) ? data : [];
      setCampaigns(list);
      setCBaselines(() => {
        const b = {};
        for (const c of list) b[c.id] = pickCampaignFields(c);
        return b;
      });
      setCForms(prev => {
        const f = {};
        for (const c of list) f[c.id] = prev[c.id] || pickCampaignFields(c);
        return f;
      });
      setCCollapsed(prev => prev.size === 0 ? new Set(list.map(c => c.id)) : prev);
    } catch (err) {
      showMessage('error', 'Load Failed', 'Failed to load campaigns.');
    } finally { setCampaignsLoading(false); }
  }, []);

  const fetchPromotions = useCallback(async () => {
    setPromosLoading(true);
    try {
      const data = await promotionsApi.list();
      setPromotions(Array.isArray(data) ? data : []);
    } catch (err) {
      showMessage('error', 'Load Failed', 'Could not load promotions.');
    } finally { setPromosLoading(false); }
  }, []);

  const fetchCoupons = useCallback(async () => {
    setCouponsLoading(true);
    try {
      const data = await adminOpsApi.coupons.list();
      setCoupons(Array.isArray(data) ? data : []);
    } catch (err) {
      showMessage('error', 'Load Failed', 'Could not load coupons.');
    } finally { setCouponsLoading(false); }
  }, []);

  const fetchCampaignOptions = useCallback(async () => {
    try {
      const data = await promotionsApi.listCampaigns();
      setCampaignOptions(Array.isArray(data) ? data : []);
    } catch { /* silent */ }
  }, []);

  useEffect(() => {
    fetchCampaigns();
    fetchPromotions();
    fetchCoupons();
    fetchCampaignOptions();
  }, [fetchCampaigns, fetchPromotions, fetchCoupons, fetchCampaignOptions]);

  // ── CAMPAIGN DIRTY TRACKING ──
  const currentFlat = useMemo(() => flattenCampaigns(cForms), [cForms]);
  const baselineFlat = useMemo(() => flattenCampaigns(cBaselines), [cBaselines]);
  const { isDirty: isKeyDirty, anyDirty } = useDirtyKeys(currentFlat, baselineFlat);
  const isCampaignDirty = (id) => CAMPAIGN_KEYS.some(k => isKeyDirty(`${id}.${k}`));
  useBeforeUnloadDirty(anyDirty || !!newCampaign);

  // ══════════════════════════════════════════════════════════════════════════
  // CAMPAIGN HANDLERS
  // ══════════════════════════════════════════════════════════════════════════

  const loadCampaignContext = async (id) => {
    try {
      const ctx = await campaignsApi.getContext(id);
      setCContexts(prev => ({ ...prev, [id]: ctx }));
    } catch { /* silent */ }
  };

  const toggleCCollapsed = (id) => {
    setCCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); loadCampaignContext(id); } else next.add(id);
      return next;
    });
  };

  const setCField = (id, key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setCForms(prev => ({ ...prev, [id]: { ...(prev[id] || {}), [key]: value } }));
  };

  const resetCampaign = (id) => setCForms(prev => ({ ...prev, [id]: { ...cBaselines[id] } }));

  const saveCampaign = async (id) => {
    const form = cForms[id];
    if (!form?.name?.trim()) { showMessage('warning', 'Name required', 'A campaign needs a name.'); return; }
    setCSaving(prev => ({ ...prev, [id]: true }));
    try {
      const updated = await campaignsApi.update(id, toCampaignPayload(form));
      setCBaselines(prev => ({ ...prev, [id]: pickCampaignFields(updated || { ...form }) }));
      setCampaigns(prev => prev.map(c => c.id === id ? { ...c, ...(updated || {}) } : c));
      showMessage('success', 'Saved', `${form.name} has been saved.`);
    } catch (err) { showMessage('error', 'Save Failed', err.message); }
    finally { setCSaving(prev => ({ ...prev, [id]: false })); }
  };

  const toggleCampaignActive = async (c) => {
    if (!canWrite) return;
    setCSaving(prev => ({ ...prev, [c.id]: true }));
    try {
      const updated = await campaignsApi.update(c.id, { isActive: !c.isActive });
      setCampaigns(prev => prev.map(x => x.id === c.id ? updated : x));
      setCBaselines(prev => ({ ...prev, [c.id]: pickCampaignFields(updated) }));
      setCForms(prev => ({ ...prev, [c.id]: { ...(prev[c.id] || {}), isActive: updated.isActive } }));
      showMessage('success', updated.isActive ? 'Activated' : 'Deactivated', `${c.name} is now ${updated.isActive ? 'live' : 'paused'}.`);
    } catch (err) { showMessage('error', 'Toggle Failed', err.message); }
    finally { setCSaving(prev => ({ ...prev, [c.id]: false })); }
  };

  const deleteCampaignConfirm = async () => {
    if (!cDeleteTarget) return;
    setCDeleting(true);
    try {
      await campaignsApi.delete(cDeleteTarget.id);
      showMessage('success', 'Deleted', `"${cDeleteTarget.name}" removed.`);
      setCDeleteTarget(null); await fetchCampaigns();
    } catch (err) { showMessage('error', 'Delete Failed', err.message); }
    finally { setCDeleting(false); }
  };

  const handleCampaignImageUpload = async (id, file, slot) => {
    if (!canWrite) return;
    setUploadingSlot({ id, slot });
    try {
      const updated = await campaignsApi.uploadImage(id, file, slot);
      setCampaigns(prev => prev.map(c => c.id === id ? updated : c));
      showMessage('success', 'Uploaded', `${slot === 'mobile' ? 'Mobile' : 'Desktop'} image uploaded.`);
    } catch (err) { showMessage('error', 'Upload Failed', err.message); }
    finally { setUploadingSlot(null); }
  };

  const handleCampaignImageRemove = async (id, slot) => {
    if (!canWrite) return;
    try {
      const updated = await campaignsApi.removeImage(id, slot);
      setCampaigns(prev => prev.map(c => c.id === id ? updated : c));
      showMessage('success', 'Removed', `${slot === 'mobile' ? 'Mobile' : 'Desktop'} image cleared.`);
    } catch (err) { showMessage('error', 'Remove Failed', err.message); }
  };

  const submitNewCampaign = async () => {
    if (!newCampaign?.form?.name?.trim()) { showMessage('warning', 'Name required', 'A campaign needs a name.'); return; }
    setCCreating(true);
    try {
      await campaignsApi.create(toCampaignPayload(newCampaign.form));
      showMessage('success', 'Created', `${newCampaign.form.name} is now available.`);
      setNewCampaign(null); await fetchCampaigns();
    } catch (err) { showMessage('error', 'Create Failed', err.message); }
    finally { setCCreating(false); }
  };

  const handleUnlinkPromotion = async (campaignId, promo) => {
    try {
      await promotionsApi.update(promo.id, { campaignId: null });
      showMessage('success', 'Unlinked', `"${promo.name}" unlinked.`);
      await loadCampaignContext(campaignId); await fetchCampaigns(); await fetchPromotions();
    } catch (err) { showMessage('error', 'Unlink Failed', err.message); }
  };

  const handleLinkPromotion = async (campaignId, promo) => {
    try {
      await promotionsApi.update(promo.id, { campaignId });
      showMessage('success', 'Linked', `"${promo.name}" linked to campaign.`);
      await loadCampaignContext(campaignId); await fetchCampaigns(); await fetchPromotions();
    } catch (err) { showMessage('error', 'Link Failed', err.message); }
  };

  const filteredCampaigns = useMemo(() => {
    const q = campaignSearch.toLowerCase();
    if (!q) return campaigns;
    return campaigns.filter(c =>
      c.name.toLowerCase().includes(q) ||
      (c.heading || '').toLowerCase().includes(q)
    );
  }, [campaigns, campaignSearch]);

  // ══════════════════════════════════════════════════════════════════════════
  // PROMOTION HANDLERS
  // ══════════════════════════════════════════════════════════════════════════

  const openNewPromo = () => {
    setPromoEditing(null);
    setPromoForm({
      name: '', description: '', publicLabel: '',
      promotionType: 'PRODUCT', discountType: 'PERCENTAGE', discountValue: '',
      maxDiscount: '', startsAt: '', endsAt: '',
      minSpend: '', minQuantity: '', usageLimit: '', perCustomerLimit: '',
      code: '', priority: '0', stackPolicy: 'NONE', excludeSaleItems: false,
      status: 'DRAFT', campaignId: '',
    });
    setPromoDrawer(true);
  };

  const openEditPromo = (p) => {
    setPromoEditing(p);
    setPromoForm({
      name: p.name || '', description: p.description || '', publicLabel: p.publicLabel || '',
      promotionType: p.promotionType || 'PRODUCT', discountType: p.discountType || 'PERCENTAGE',
      discountValue: p.discountValue != null ? String(Number(p.discountValue)) : '',
      maxDiscount: p.maxDiscount != null ? String(Number(p.maxDiscount)) : '',
      startsAt: toLocalDatetime(p.startsAt), endsAt: toLocalDatetime(p.endsAt),
      minSpend: p.minSpend != null ? String(Number(p.minSpend)) : '',
      minQuantity: p.minQuantity != null ? String(p.minQuantity) : '',
      usageLimit: p.usageLimit != null ? String(p.usageLimit) : '',
      perCustomerLimit: p.perCustomerLimit != null ? String(p.perCustomerLimit) : '',
      code: p.code || '', priority: String(p.priority ?? 0),
      stackPolicy: p.stackPolicy || 'NONE', excludeSaleItems: p.excludeSaleItems || false,
      status: p.status || 'DRAFT', campaignId: p.campaignId || '',
    });
    setPromoDrawer(true);
  };

  const setPromoField = (key) => (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setPromoForm(prev => ({ ...prev, [key]: val }));
  };

  const handleSavePromo = async () => {
    if (!promoForm.name?.trim()) { showMessage('warning', 'Name required', ''); return; }
    if (!promoForm.discountValue || Number(promoForm.discountValue) <= 0) { showMessage('warning', 'Invalid discount', 'Must be positive.'); return; }
    if (!promoForm.startsAt) { showMessage('warning', 'Start date required', ''); return; }

    setPromoSaving(true);
    try {
      const payload = {
        name: promoForm.name.trim(),
        description: promoForm.description || null,
        publicLabel: promoForm.publicLabel || null,
        promotionType: promoForm.promotionType,
        discountType: promoForm.discountType,
        discountValue: Number(promoForm.discountValue),
        maxDiscount: promoForm.maxDiscount ? Number(promoForm.maxDiscount) : null,
        startsAt: new Date(promoForm.startsAt).toISOString(),
        endsAt: promoForm.endsAt ? new Date(promoForm.endsAt).toISOString() : null,
        minSpend: promoForm.minSpend ? Number(promoForm.minSpend) : null,
        minQuantity: promoForm.minQuantity ? parseInt(promoForm.minQuantity, 10) : null,
        usageLimit: promoForm.usageLimit ? parseInt(promoForm.usageLimit, 10) : null,
        perCustomerLimit: promoForm.perCustomerLimit ? parseInt(promoForm.perCustomerLimit, 10) : null,
        code: promoForm.code?.trim() || null,
        priority: parseInt(promoForm.priority, 10) || 0,
        stackPolicy: promoForm.stackPolicy || 'NONE',
        excludeSaleItems: promoForm.excludeSaleItems || false,
        status: promoForm.status || 'DRAFT',
        campaignId: promoForm.campaignId || null,
      };

      if (promoEditing) {
        await promotionsApi.update(promoEditing.id, payload);
        showMessage('success', 'Updated', `${promoForm.name} saved.`);
      } else {
        await promotionsApi.create(payload);
        showMessage('success', 'Created', `${promoForm.name} created.`);
      }
      setPromoDrawer(false); setPromoEditing(null);
      await fetchPromotions(); await fetchCampaigns();
    } catch (err) {
      showMessage('error', 'Save Failed', err?.response?.data?.error || err.message);
    } finally { setPromoSaving(false); }
  };

  const togglePromoStatus = async (p) => {
    if (!canWrite) return;
    const newStatus = p.computedStatus === 'active' ? 'PAUSED' : 'ACTIVE';
    try {
      await promotionsApi.update(p.id, { status: newStatus });
      showMessage('success', newStatus === 'PAUSED' ? 'Paused' : 'Activated', `${p.name} is now ${newStatus.toLowerCase()}.`);
      await fetchPromotions();
    } catch (err) { showMessage('error', 'Toggle Failed', err.message); }
  };

  const confirmDeletePromo = async () => {
    if (!promoDeleteTarget) return;
    setPromoDeleting(true);
    try {
      await promotionsApi.delete(promoDeleteTarget.id);
      showMessage('success', 'Deleted', `"${promoDeleteTarget.name}" removed.`);
      setPromoDeleteTarget(null); await fetchPromotions();
    } catch (err) { showMessage('error', 'Delete Failed', err.message); }
    finally { setPromoDeleting(false); }
  };

  const filteredPromos = useMemo(() => {
    let list = promotions;
    if (promoFilter === 'active') list = list.filter(p => p.computedStatus === 'active');
    else if (promoFilter === 'scheduled') list = list.filter(p => ['scheduled', 'draft'].includes(p.computedStatus));
    else if (promoFilter === 'ended') list = list.filter(p => ['expired', 'archived', 'paused'].includes(p.computedStatus));

    if (promoSearch) {
      const q = promoSearch.toLowerCase();
      list = list.filter(p =>
        p.name.toLowerCase().includes(q) ||
        (p.code || '').toLowerCase().includes(q) ||
        (p.computedStatus || '').includes(q)
      );
    }
    return list;
  }, [promotions, promoFilter, promoSearch]);

  // ══════════════════════════════════════════════════════════════════════════
  // COUPON HANDLERS
  // ══════════════════════════════════════════════════════════════════════════

  const handleCouponSubmit = async (e) => {
    e.preventDefault();
    if (!couponForm.code.trim()) { showMessage('warning', 'Missing Field', 'Coupon code is required.'); return; }
    if (!couponForm.value || parseFloat(couponForm.value) <= 0) { showMessage('warning', 'Invalid Value', 'Valid discount value required.'); return; }
    if (isPercent(couponForm) && parseFloat(couponForm.value) > 100) { showMessage('warning', 'Invalid Value', 'Cannot exceed 100%.'); return; }

    setCouponSubmitting(true);
    try {
      const payload = {
        code: couponForm.code.trim().toUpperCase(),
        discountType: couponForm.discountType,
        value: parseFloat(couponForm.value),
        expiryDate: couponForm.expiryDate || null,
        usageLimit: couponForm.usageLimit ? parseInt(couponForm.usageLimit) : null,
      };
      const newCoupon = await adminOpsApi.coupons.create(payload);
      showMessage('success', 'Created', `Coupon "${newCoupon.code}" is active.`);
      setCoupons(prev => [newCoupon, ...prev]);
      setCouponDrawer(false);
      setCouponForm({ code: '', discountType: 'PERCENT', value: '', expiryDate: '', usageLimit: '' });
    } catch (err) { showMessage('error', 'Create Failed', err.message || 'Failed to create coupon.'); }
    finally { setCouponSubmitting(false); }
  };

  const confirmDeleteCoupon = async () => {
    if (!couponDeleteTarget) return;
    setCouponDeleting(true);
    try {
      await adminOpsApi.coupons.delete(couponDeleteTarget.id);
      showMessage('success', 'Deleted', `"${couponDeleteTarget.code}" removed.`);
      setCoupons(prev => prev.filter(c => c.id !== couponDeleteTarget.id));
      setCouponDeleteTarget(null);
    } catch (err) { showMessage('error', 'Delete Failed', err.message); }
    finally { setCouponDeleting(false); }
  };

  const filteredCoupons = useMemo(() => {
    const q = couponSearch.trim().toLowerCase();
    return coupons.filter(c =>
      (couponFilter === 'all' || (couponFilter === 'ended') === !!isEnded(c)) &&
      (!q || c.code.toLowerCase().includes(q))
    );
  }, [coupons, couponFilter, couponSearch]);

  // ══════════════════════════════════════════════════════════════════════════
  // RENDER
  // ══════════════════════════════════════════════════════════════════════════

  return (
    <div className="ws-page marketing-page">
      <MarketingContextStyles />

      <header className="ws-hero">
        <div className="ws-hero__ornament" aria-hidden="true">
          <span className="ws-hero__line" />
          <span className="ws-hero__icon"><Megaphone size={18} /></span>
          <span className="ws-hero__line" />
        </div>
        <p className="ws-hero__eyebrow">Marketing</p>
        <h1 className="ws-hero__title">Campaigns, Promotions & Coupons</h1>
        <p className="ws-hero__sub">
          Manage your marketing campaigns, pricing promotions and discount codes in one place.
        </p>
        <div className="ws-hero__divider" aria-hidden="true" />
      </header>

      <div className="marketing-tabs-row">
        <WorkspaceTabs
          tabs={TOP_TABS}
          activeId={topTab}
          onChange={setTopTab}
          scrollRef={topScrollRef}
          ariaLabel="Marketing sections"
          panelIdPrefix="marketing-panel"
        />
        {topTab === 'campaigns' && (
          <InfoTip label="About Campaigns">
            <p><strong>What it does</strong></p>
            <p>Campaigns control what customers <strong>see</strong> on the storefront — hero banners, promotional headlines, CTAs and landing page content. A campaign never changes product prices.</p>
            <p style={{ marginTop: 8 }}><strong>Available functionality</strong></p>
            <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
              <li>Create, edit and schedule campaigns</li>
              <li>Upload desktop and mobile hero images</li>
              <li>Set eyebrow text, heading, subheading and CTA</li>
              <li>Activate or deactivate campaigns</li>
              <li>Link promotions to connect marketing with pricing</li>
              <li>Preview the campaign on the storefront</li>
            </ul>
          </InfoTip>
        )}
        {topTab === 'promotions' && (
          <InfoTip label="About Promotions">
            <p><strong>What it does</strong></p>
            <p>Promotions control what customers <strong>pay</strong> — the Promotion Engine calculates discounts and is the authoritative source for checkout pricing.</p>
            <p style={{ marginTop: 8 }}><strong>Available functionality</strong></p>
            <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
              <li>Percentage or fixed-amount discounts</li>
              <li>Target products, categories or collections</li>
              <li>Set min spend, min quantity, max discount cap</li>
              <li>Schedule start and end dates</li>
              <li>Usage limits (total and per customer)</li>
              <li>Stacking rules and priority</li>
              <li>Code-based promotions (customer enters a code)</li>
              <li>Link to a campaign for marketing visibility</li>
            </ul>
          </InfoTip>
        )}
        {topTab === 'coupons' && (
          <InfoTip label="About Coupons">
            <p><strong>What it does</strong></p>
            <p><strong>Legacy coupons</strong> are standalone discount codes with their own expiry and usage limits, independent of the Promotion Engine.</p>
            <p style={{ marginTop: 8 }}><strong>Available functionality</strong></p>
            <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
              <li>Create discount codes (percentage or fixed)</li>
              <li>Set expiry date and usage limit</li>
              <li>Track usage count</li>
              <li>Delete expired or unused coupons</li>
            </ul>
            <p style={{ marginTop: 8, fontSize: '0.78rem', opacity: 0.8 }}>For advanced code-based discounts with product targeting, min spend or stacking, use the <strong>Promotions</strong> tab with type "Promo code".</p>
          </InfoTip>
        )}
      </div>

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* CAMPAIGNS TAB                                                     */}
      {/* ══════════════════════════════════════════════════════════════════ */}

      {topTab === 'campaigns' && (
        <div role="tabpanel" id="marketing-panel-campaigns">
          <FilterBar
            search={campaignSearch}
            onSearchChange={setCampaignSearch}
            onClear={() => setCampaignSearch('')}
            placeholder="Search campaigns…"
            rightSlot={canWrite && (
              <button className="btn btn--primary btn--sm" onClick={() => setNewCampaign({ form: { ...EMPTY_CAMPAIGN } })} disabled={!!newCampaign} style={{ whiteSpace: 'nowrap' }}>
                <Plus size={15} /> New Campaign
              </button>
            )}
          />

          <div className="ws-stack">
            {newCampaign && canWrite && (
              <WorkspaceCard
                id="new-campaign" bodyIdPrefix="campaigns" icon={Plus}
                title="New campaign" className="ws-card--new"
                headerRight={<button type="button" className="btn btn--ghost btn--sm" onClick={() => !cCreating && setNewCampaign(null)} aria-label="Cancel"><X size={14} /></button>}
                footer={<>
                  <button type="button" className="btn btn--outline btn--sm" onClick={() => !cCreating && setNewCampaign(null)} disabled={cCreating}>Cancel</button>
                  <button type="button" className="btn btn--primary ws-save-btn" onClick={submitNewCampaign} disabled={!newCampaign.form.name?.trim() || cCreating}>
                    {cCreating ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                    <span>{cCreating ? 'Saving…' : 'Create Campaign'}</span>
                  </button>
                </>}
              >
                <div className="campaign-form">
                  <FormField label="Campaign Name" required>
                    <input type="text" value={newCampaign.form.name} onChange={e => setNewCampaign(prev => prev ? { ...prev, form: { ...prev.form, name: e.target.value } } : prev)} placeholder="e.g. Summer Sale 2027" autoFocus />
                  </FormField>
                  <FormField label="Heading" required>
                    <input type="text" value={newCampaign.form.heading} onChange={e => setNewCampaign(prev => prev ? { ...prev, form: { ...prev.form, heading: e.target.value } } : prev)} placeholder="e.g. The Summer Collection" />
                  </FormField>
                  <div className="ws-row">
                    <FormField label="Starts At" required>
                      <input type="datetime-local" value={newCampaign.form.startsAt} onChange={e => setNewCampaign(prev => prev ? { ...prev, form: { ...prev.form, startsAt: e.target.value } } : prev)} />
                    </FormField>
                    <FormField label="Ends At">
                      <input type="datetime-local" value={newCampaign.form.endsAt} onChange={e => setNewCampaign(prev => prev ? { ...prev, form: { ...prev.form, endsAt: e.target.value } } : prev)} />
                    </FormField>
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
                    Hero images, copy and promotions can be configured after creation.
                  </p>
                </div>
              </WorkspaceCard>
            )}

            {campaignsLoading ? (
              <LoadingState label="Loading campaigns…" />
            ) : filteredCampaigns.length === 0 ? (
              <EmptyState icon={<Megaphone size={40} />} title={campaignSearch ? 'No matching campaigns' : 'No campaigns yet'} description={campaignSearch ? 'Try a different search.' : 'Create your first homepage banner campaign.'} />
            ) : filteredCampaigns.map(c => {
              const dirty = isCampaignDirty(c.id);
              const busy = !!cSaving[c.id];
              const isUploading = uploadingSlot?.id === c.id;
              const form = cForms[c.id] || pickCampaignFields(c);
              const ctx = cContexts[c.id];
              const st = campaignStatus(c);
              return (
                <WorkspaceCard
                  key={c.id} id={`campaign-${c.id}`} bodyIdPrefix="campaigns"
                  icon={Megaphone} title={form.name || c.name || 'Unnamed'}
                  subtitle={campaignSubtitle(c)}
                  collapsed={cCollapsed.has(c.id)} onToggle={() => toggleCCollapsed(c.id)}
                  dirty={dirty}
                  headerRight={<>
                    {dirty && <WorkspaceDirtyBadge />}
                    {c.promotions?.length > 0 && <span style={{ fontSize: '0.7rem', color: 'var(--y-base)', marginRight: 4 }}><Tags size={12} /> {c.promotions.length}</span>}
                    <StatusBadge tone={STATUS_MAP[st] || 'neutral'} label={st} />
                  </>}
                  footer={<>
                    <button type="button" className="btn btn--ghost btn--sm" onClick={() => window.open(`/?campaignPreview=${c.id}`, '_blank')} title="Preview"><ExternalLink size={14} /> Preview</button>
                    {canWrite && <button type="button" className="btn btn--outline btn--sm" onClick={() => toggleCampaignActive(c)} disabled={busy || dirty} title={dirty ? 'Save first' : ''}><Power size={14} /> {c.isActive ? 'Deactivate' : 'Activate'}</button>}
                    {canDelete && <button type="button" className="btn btn--outline btn--sm" onClick={() => setCDeleteTarget(c)} disabled={busy}><Trash2 size={14} /> Delete</button>}
                    {dirty && canWrite && <button type="button" className="btn btn--ghost btn--sm ws-reset-btn" onClick={() => resetCampaign(c.id)} disabled={busy}><RotateCcw size={14} /> Reset</button>}
                    {canWrite && <button type="button" className="btn btn--primary ws-save-btn" disabled={busy || isUploading || !dirty} onClick={() => saveCampaign(c.id)}>
                      {busy ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                      <span>{busy ? 'Saving…' : 'Save'}</span>
                    </button>}
                  </>}
                >
                  <div className="campaign-form">
                    <FormField label="Campaign Name" required>
                      <input type="text" value={form.name} onChange={setCField(c.id, 'name')} disabled={!canWrite} />
                    </FormField>
                    <FormField label={<>Eyebrow Text <InfoTip label="Eyebrow"><p>Small text displayed above the heading on the hero banner.</p></InfoTip></>}>
                      <input type="text" value={form.eyebrow} onChange={setCField(c.id, 'eyebrow')} disabled={!canWrite} placeholder="e.g. Limited Time" />
                    </FormField>
                    <FormField label="Heading" required>
                      <input type="text" value={form.heading} onChange={setCField(c.id, 'heading')} disabled={!canWrite} />
                    </FormField>
                    <FormField label="Subheading">
                      <textarea rows={2} value={form.subheading} onChange={setCField(c.id, 'subheading')} disabled={!canWrite} />
                    </FormField>
                    <div className="ws-row">
                      <FormField label="CTA Label">
                        <input type="text" value={form.ctaLabel} onChange={setCField(c.id, 'ctaLabel')} disabled={!canWrite} placeholder="e.g. Shop Now" />
                      </FormField>
                      <FormField label="CTA Link">
                        <input type="text" value={form.ctaHref} onChange={setCField(c.id, 'ctaHref')} disabled={!canWrite} placeholder="e.g. sale.html" />
                      </FormField>
                    </div>
                    <div className="ws-row">
                      <FormField label={<>Starts At <InfoTip><p>When the campaign becomes visible. The campaign banner appears on the homepage from this date.</p><p><strong>Note:</strong> This does not activate any linked promotion — promotions have their own schedule.</p></InfoTip></>} required>
                        <input type="datetime-local" value={form.startsAt} onChange={setCField(c.id, 'startsAt')} disabled={!canWrite} />
                      </FormField>
                      <FormField label="Ends At">
                        <input type="datetime-local" value={form.endsAt} onChange={setCField(c.id, 'endsAt')} disabled={!canWrite} />
                      </FormField>
                    </div>
                    <div className="ws-row">
                      <FormField label={<>Priority <InfoTip><p>When multiple campaigns are active simultaneously, the one with the highest priority is shown on the homepage.</p></InfoTip></>}>
                        <input type="number" value={form.priority} onChange={setCField(c.id, 'priority')} disabled={!canWrite} />
                      </FormField>
                      <FormField label={<>Published <InfoTip><p>Publishing makes the campaign visible on the storefront when within its date range.</p><p>It does <strong>not</strong> activate or modify any linked promotion's pricing.</p></InfoTip></>}>
                        <label className="campaign-active-check">
                          <input type="checkbox" checked={!!form.isActive} onChange={setCField(c.id, 'isActive')} disabled={!canWrite} />
                          Active (visible when within date range)
                        </label>
                      </FormField>
                    </div>

                    {/* Hero Images */}
                    <div className="campaign-media" role="group" aria-label="Hero images">
                      <div className="campaign-media__head">
                        <span className="campaign-media__title">
                          Hero Images
                          <InfoTip><p>Hero images appear on the homepage when the campaign is active. Upload separate desktop (16:9) and mobile (4:5) images.</p></InfoTip>
                        </span>
                        <span className="campaign-media__sub">Upload a desktop and mobile banner</span>
                      </div>
                      <div className="campaign-media__grid">
                        <div className="campaign-media__cell">
                          <span className="campaign-media__label">Desktop · 16:9</span>
                          <ImageSlot label="Desktop" imageUrl={c.desktopImage} onUpload={canWrite ? f => handleCampaignImageUpload(c.id, f, 'desktop') : undefined} onRemove={canWrite ? () => handleCampaignImageRemove(c.id, 'desktop') : undefined} uploading={uploadingSlot?.id === c.id && uploadingSlot?.slot === 'desktop'} aspectRatio="16 / 9" maxWidth="300px" disabled={!canWrite} accept="image/*" />
                        </div>
                        <div className="campaign-media__cell">
                          <span className="campaign-media__label">Mobile · 4:5</span>
                          <ImageSlot label="Mobile" imageUrl={c.mobileImage} onUpload={canWrite ? f => handleCampaignImageUpload(c.id, f, 'mobile') : undefined} onRemove={canWrite ? () => handleCampaignImageRemove(c.id, 'mobile') : undefined} uploading={uploadingSlot?.id === c.id && uploadingSlot?.slot === 'mobile'} aspectRatio="4 / 5" maxWidth="180px" disabled={!canWrite} accept="image/*" />
                        </div>
                      </div>
                    </div>

                    {/* Marketing Context — linked promotions, warnings, suggestions */}
                    <div className="campaign-marketing-ctx" style={{ marginTop: 16, paddingTop: 16, borderTop: '1px dashed var(--border-default, rgba(253,248,241,.15))' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, fontSize: '0.82rem', fontWeight: 600 }}>
                        <Tags size={14} />
                        Linked Promotions
                        <InfoTip>
                          <p><strong>Linking</strong> connects this campaign's marketing content with a real pricing offer.</p>
                          <p>Linking does not activate the promotion or change its discount rules — it just creates the association so the two can share context.</p>
                          <p><strong>Unlinking</strong> removes the relationship without deleting either entity.</p>
                        </InfoTip>
                      </div>
                      {c.promotions?.length > 0 ? (
                        <LinkedPromotions
                          promotions={c.promotions}
                          onUnlink={canWrite ? (promo) => handleUnlinkPromotion(c.id, promo) : undefined}
                          onNavigate={(promo) => { openEditPromo(promo); setTopTab('promotions'); }}
                        />
                      ) : (
                        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
                          No promotions linked. Promotions can be linked from the Promotions tab.
                        </p>
                      )}
                      {ctx?.warnings?.length > 0 && <MarketingWarnings warnings={ctx.warnings} />}
                      {ctx?.suggestions?.length > 0 && canWrite && (
                        <SuggestionsList
                          suggestions={ctx.suggestions}
                          label="Promotions with overlapping dates"
                          onLink={(promo) => handleLinkPromotion(c.id, promo)}
                        />
                      )}
                    </div>
                  </div>
                </WorkspaceCard>
              );
            })}
          </div>
          <ConfirmDelete isOpen={!!cDeleteTarget} title={`Delete "${cDeleteTarget?.name}"?`} body={<p>This cannot be undone.</p>} onCancel={() => !cDeleting && setCDeleteTarget(null)} onConfirm={deleteCampaignConfirm} busy={cDeleting} />
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* PROMOTIONS TAB                                                    */}
      {/* ══════════════════════════════════════════════════════════════════ */}

      {topTab === 'promotions' && (
        <div role="tabpanel" id="marketing-panel-promotions">
          <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
            {['all', 'active', 'scheduled', 'ended'].map(f => (
              <button key={f} type="button" className={`btn btn--sm ${promoFilter === f ? 'btn--primary' : 'btn--outline'}`} onClick={() => setPromoFilter(f)} style={{ textTransform: 'capitalize' }}>{f}</button>
            ))}
          </div>

          <FilterBar search={promoSearch} onSearchChange={setPromoSearch} onClear={() => setPromoSearch('')} placeholder="Search by name, code or status…"
            rightSlot={canWrite && (
              <button className="btn btn--primary btn--sm" onClick={openNewPromo} style={{ whiteSpace: 'nowrap' }}>
                <Plus size={15} /> New Promotion
              </button>
            )}
          />

          <div className="ws-stack">
            {promosLoading ? (
              <LoadingState label="Loading promotions…" />
            ) : filteredPromos.length === 0 ? (
              <EmptyState icon={<Tags size={40} />} title={promoSearch ? 'No matches' : 'No promotions yet'} description={promoSearch ? 'Try another term.' : 'Create your first sale or discount.'} />
            ) : filteredPromos.map(p => (
              <WorkspaceCard
                key={p.id} id={`promo-${p.id}`} bodyIdPrefix="promos"
                icon={p.promotionType === 'CODE' ? Hash : p.promotionType === 'CART' ? ShoppingCart : Tags}
                title={p.name} subtitle={promoSubtitle(p)}
                collapsed={true} onToggle={() => openEditPromo(p)}
                headerRight={<>
                  <StatusBadge tone={STATUS_MAP[p.computedStatus] || 'neutral'} label={p.computedStatus} />
                  <span style={{ fontSize: '0.8rem', fontWeight: 600, marginLeft: 8, whiteSpace: 'nowrap' }}>{promoDiscountLabel(p)}</span>
                  {p.campaign && <span style={{ fontSize: '0.7rem', color: 'var(--y-base)', marginLeft: 6 }}><Megaphone size={12} /></span>}
                </>}
                footer={<>
                  {canWrite && <button type="button" className="btn btn--outline btn--sm" onClick={e => { e.stopPropagation(); togglePromoStatus(p); }}>
                    {p.computedStatus === 'active' ? <><Pause size={14} /> Pause</> : <><Play size={14} /> Activate</>}
                  </button>}
                  <button type="button" className="btn btn--ghost btn--sm" onClick={e => { e.stopPropagation(); openEditPromo(p); }}>Edit</button>
                  {canDelete && <button type="button" className="btn btn--ghost btn--sm btn--danger" onClick={e => { e.stopPropagation(); setPromoDeleteTarget(p); }}><Trash2 size={14} /></button>}
                </>}
              />
            ))}
          </div>

          {/* Promotions Drawer */}
          <Drawer
            isOpen={promoDrawer}
            onClose={() => !promoSaving && (setPromoDrawer(false), setPromoEditing(null))}
            title={promoEditing ? 'Edit Promotion' : 'New Promotion'}
            footer={<div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn--ghost btn--sm" onClick={() => !promoSaving && (setPromoDrawer(false), setPromoEditing(null))} disabled={promoSaving}>Cancel</button>
              <button className="btn btn--primary btn--sm" onClick={handleSavePromo} disabled={promoSaving}>
                {promoSaving ? <><Loader2 size={14} className="spin" /> Saving…</> : <><Save size={14} /> {promoEditing ? 'Update' : 'Create'}</>}
              </button>
            </div>}
          >
            <div className="campaign-form">
              <FormField label="Name" required>
                <input type="text" value={promoForm.name || ''} onChange={setPromoField('name')} placeholder="Summer Sale 2027" />
              </FormField>
              <FormField label={<>Public label <InfoTip><p>Shown to customers on sale badges and pricing. Keep it short and descriptive.</p></InfoTip></>}>
                <input type="text" value={promoForm.publicLabel || ''} onChange={setPromoField('publicLabel')} placeholder="Summer Sale — 20% Off" />
              </FormField>
              <FormField label="Internal description">
                <textarea value={promoForm.description || ''} onChange={setPromoField('description')} rows={2} placeholder="Notes for the team…" />
              </FormField>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <FormField label={<>Type <InfoTip><p><strong>Product-specific:</strong> target individual products. <strong>Category-wide:</strong> all products in selected categories. <strong>Collection:</strong> products in a collection. <strong>Cart-wide:</strong> discount on the whole cart (e.g. free delivery threshold). <strong>Promo code:</strong> requires the customer to enter a code.</p></InfoTip></>} required>
                  <select value={promoForm.promotionType || ''} onChange={setPromoField('promotionType')}>
                    {PROMO_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </FormField>
                <FormField label="Status">
                  <select value={promoForm.status || 'DRAFT'} onChange={setPromoField('status')}>
                    {PROMO_STATUS_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </FormField>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <FormField label={<>Discount type <InfoTip><p><strong>Percentage:</strong> e.g. 20% off. <strong>Fixed amount:</strong> e.g. R150 off.</p></InfoTip></>} required>
                  <select value={promoForm.discountType || ''} onChange={setPromoField('discountType')}>
                    {DISCOUNT_TYPES.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
                  </select>
                </FormField>
                <FormField label="Discount value" required>
                  <input type="number" min="0" step="0.01" value={promoForm.discountValue || ''} onChange={setPromoField('discountValue')} placeholder={promoForm.discountType === 'PERCENTAGE' ? '20' : '150.00'} />
                </FormField>
              </div>

              <FormField label={<>Max discount (cap) <InfoTip><p>For percentage discounts, limits the maximum Rand amount. e.g. "20% off, up to R200".</p></InfoTip></>}>
                <input type="number" min="0" step="0.01" value={promoForm.maxDiscount || ''} onChange={setPromoField('maxDiscount')} placeholder="Optional" />
              </FormField>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <FormField label={<>Start date <InfoTip><p>The promotion can apply from this date. This is independent of any linked campaign's schedule.</p></InfoTip></>} required>
                  <input type="datetime-local" value={promoForm.startsAt || ''} onChange={setPromoField('startsAt')} />
                </FormField>
                <FormField label="End date">
                  <input type="datetime-local" value={promoForm.endsAt || ''} onChange={setPromoField('endsAt')} />
                </FormField>
              </div>

              {promoForm.promotionType === 'CODE' && (
                <FormField label={<>Promotion code <InfoTip><p>Customers must enter this code at checkout to activate the discount. The code is not publicly visible unless you advertise it in a campaign or email.</p></InfoTip></>} required>
                  <input type="text" value={promoForm.code || ''} onChange={e => setPromoForm(prev => ({ ...prev, code: e.target.value.toUpperCase() }))} placeholder="SUMMER20" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }} />
                </FormField>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <FormField label="Min spend">
                  <input type="number" min="0" step="0.01" value={promoForm.minSpend || ''} onChange={setPromoField('minSpend')} placeholder="Optional" />
                </FormField>
                <FormField label="Min quantity">
                  <input type="number" min="0" value={promoForm.minQuantity || ''} onChange={setPromoField('minQuantity')} placeholder="Optional" />
                </FormField>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <FormField label="Usage limit">
                  <input type="number" min="0" value={promoForm.usageLimit || ''} onChange={setPromoField('usageLimit')} placeholder="Unlimited" />
                </FormField>
                <FormField label="Per-customer limit">
                  <input type="number" min="0" value={promoForm.perCustomerLimit || ''} onChange={setPromoField('perCustomerLimit')} placeholder="Unlimited" />
                </FormField>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <FormField label={<>Priority <InfoTip><p>When multiple promotions overlap, the one with the highest priority wins. If equal, the largest discount applies.</p></InfoTip></>}>
                  <input type="number" value={promoForm.priority || '0'} onChange={setPromoField('priority')} />
                </FormField>
                <FormField label={<>Stacking <InfoTip><p><strong>Non-stackable:</strong> this promotion cannot combine with others. <strong>Stack with same type:</strong> combines with other promotions of the same type. <strong>Stack with any:</strong> combines with all eligible promotions.</p></InfoTip></>}>
                  <select value={promoForm.stackPolicy || 'NONE'} onChange={setPromoField('stackPolicy')}>
                    {STACK_POLICIES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                  </select>
                </FormField>
              </div>

              {/* Campaign association */}
              <FormField label={<>Link to Campaign <InfoTip><p>Linking connects this promotion's pricing offer to a marketing campaign's banners and content.</p><p>Linking does not independently activate the promotion or change its discount rules.</p></InfoTip></>}>
                <select value={promoForm.campaignId || ''} onChange={setPromoField('campaignId')}>
                  <option value="">No campaign</option>
                  {campaignOptions.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </FormField>

              {promoEditing && (
                <div style={{ marginTop: 12, padding: '12px 16px', background: 'var(--ws-surface-alt, #f5f5f5)', borderRadius: 8, fontSize: '0.82rem' }}>
                  <strong>Targeting</strong>
                  <p style={{ margin: '4px 0 0', opacity: 0.7 }}>
                    {promoEditing.products?.length > 0 ? `${promoEditing.products.length} product(s)` :
                     promoEditing.categories?.length > 0 ? `${promoEditing.categories.length} category/ies` :
                     promoEditing.collections?.length > 0 ? `${promoEditing.collections.length} collection(s)` :
                     'No targeting — applies to all eligible products'}
                  </p>
                  {promoEditing._count?.usages > 0 && (
                    <p style={{ margin: '4px 0 0', opacity: 0.7 }}>Used {promoEditing._count.usages} time(s)</p>
                  )}
                </div>
              )}
            </div>
          </Drawer>

          <ConfirmDelete isOpen={!!promoDeleteTarget} title={`Delete "${promoDeleteTarget?.name || ''}"?`} body={<p>This promotion and its rules will be permanently removed.</p>} onConfirm={confirmDeletePromo} onCancel={() => !promoDeleting && setPromoDeleteTarget(null)} busy={promoDeleting} />
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════ */}
      {/* COUPONS TAB                                                       */}
      {/* ══════════════════════════════════════════════════════════════════ */}

      {topTab === 'coupons' && (
        <div role="tabpanel" id="marketing-panel-coupons">
          <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
            {['all', 'active', 'ended'].map(f => (
              <button key={f} type="button" className={`btn btn--sm ${couponFilter === f ? 'btn--primary' : 'btn--outline'}`} onClick={() => setCouponFilter(f === 'active' ? 'all' : f)} style={{ textTransform: 'capitalize' }}>
                {f === 'all' ? 'All' : f === 'active' ? 'Active' : 'Expired'}
              </button>
            ))}
          </div>

          <FilterBar search={couponSearch} onSearchChange={setCouponSearch} placeholder="Search by code…"
            rightSlot={<div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn--outline btn--sm" onClick={fetchCoupons} aria-label="Refresh"><RefreshCw size={14} /></button>
              <button type="button" className="btn btn--primary btn--sm" onClick={() => setCouponDrawer(true)} style={{ whiteSpace: 'nowrap' }}><Plus size={15} /> Create Coupon</button>
            </div>}
          />

          <div className="ws-stack">
            {couponsLoading && coupons.length === 0 ? (
              <LoadingState label="Loading coupons…" />
            ) : filteredCoupons.length === 0 ? (
              <EmptyState icon={<Ticket size={40} />} title={coupons.length ? 'No coupons in this view' : 'No coupons yet'} description={coupons.length ? 'Try another filter.' : 'Create a code for checkout discounts.'} />
            ) : filteredCoupons.map(c => (
              <WorkspaceCard
                key={c.id} id={`coupon-${c.id}`} icon={Ticket}
                title={c.code} subtitle={`${couponDiscount(c)} off · ${c.usedCount || 0} of ${c.usageLimit || 'unlimited'} used`}
                collapsed={!couponOpen[c.id]} onToggle={() => setCouponOpen(prev => ({ ...prev, [c.id]: !prev[c.id] }))}
                headerRight={<StatusBadge tone={isEnded(c) ? 'neutral' : 'success'} label={isEnded(c) ? 'Ended' : 'Active'} />}
                footer={<button type="button" className="btn btn--danger" onClick={() => setCouponDeleteTarget(c)}><Trash2 size={14} /> Delete</button>}
              >
                <WorkspaceFields items={[
                  { label: 'Type', value: isPercent(c) ? 'Percentage' : 'Fixed amount' },
                  { label: 'Discount', value: couponDiscount(c), mono: true },
                  { label: 'Expires', value: c.expiryDate ? new Date(c.expiryDate).toLocaleDateString('en-ZA') : 'Never' },
                  { label: 'Usage', value: `${c.usedCount || 0} / ${c.usageLimit || '∞'}`, mono: true },
                ]} />
              </WorkspaceCard>
            ))}
          </div>

          <ConfirmDelete isOpen={!!couponDeleteTarget} title={`Delete coupon "${couponDeleteTarget?.code || ''}"?`} busy={couponDeleting} onCancel={() => setCouponDeleteTarget(null)} onConfirm={confirmDeleteCoupon} />

          <Drawer isOpen={couponDrawer} onClose={() => setCouponDrawer(false)} title="Create New Coupon" width={480}>
            <form className="admin-form" onSubmit={handleCouponSubmit}>
              <FormField label={<>Coupon Code <InfoTip><p>The code customers enter at checkout. It is automatically uppercased.</p></InfoTip></>} required>
                <input type="text" placeholder="e.g. SUMMER2026" value={couponForm.code} onChange={e => setCouponForm(prev => ({ ...prev, code: e.target.value }))} required />
              </FormField>
              <div className="ws-row">
                <FormField label="Type">
                  <select value={couponForm.discountType} onChange={e => setCouponForm(prev => ({ ...prev, discountType: e.target.value }))}>
                    <option value="PERCENT">Percentage (%)</option>
                    <option value="FIXED">Fixed Amount (R)</option>
                  </select>
                </FormField>
                <FormField label="Value" required>
                  <input type="number" step="0.01" min="0.01" placeholder="20" value={couponForm.value} onChange={e => setCouponForm(prev => ({ ...prev, value: e.target.value }))} required />
                </FormField>
              </div>
              <div className="ws-row">
                <FormField label={<>Expiry Date <InfoTip><p>After this date the coupon will no longer be accepted at checkout.</p></InfoTip></>}>
                  <input type="date" value={couponForm.expiryDate} onChange={e => setCouponForm(prev => ({ ...prev, expiryDate: e.target.value }))} />
                </FormField>
                <FormField label={<>Usage Limit <InfoTip><p>Total number of times the coupon can be used across all customers. Leave empty for unlimited.</p></InfoTip></>}>
                  <input type="number" min="1" placeholder="100" value={couponForm.usageLimit} onChange={e => setCouponForm(prev => ({ ...prev, usageLimit: e.target.value }))} />
                </FormField>
              </div>
              <div className="ws-form-actions">
                <button type="button" className="btn btn--outline" onClick={() => setCouponDrawer(false)} disabled={couponSubmitting}>Cancel</button>
                <button type="submit" className="btn btn--primary" disabled={couponSubmitting}>{couponSubmitting ? 'Saving…' : 'Save Coupon'}</button>
              </div>
            </form>
          </Drawer>
        </div>
      )}

      {/* Shared styles */}
      <style dangerouslySetInnerHTML={{ __html: `
        .ws-list-actions {
          display: flex;
          justify-content: stretch;
          margin-bottom: var(--sp-2, 8px);
        }
        .ws-list-actions > * { flex: 1; justify-content: center; }
        .marketing-tabs-row {
          display: flex; align-items: center; gap: 6px;
        }
        .marketing-tabs-row .ws-tabs { flex: 1; min-width: 0; }
        .marketing-tabs-row > .infotip-wrap { flex-shrink: 0; }
        .campaign-form { display: flex; flex-direction: column; gap: var(--sp-3, 12px); }
        .campaign-active-check {
          display: flex; align-items: center; gap: var(--sp-2, 8px);
          font-size: 0.85rem; color: var(--text-muted); min-height: 44px; cursor: pointer;
        }
        .campaign-active-check input[type="checkbox"] { width: 20px; height: 20px; accent-color: var(--y-base); cursor: pointer; }
        .campaign-media {
          margin-top: var(--sp-4, 16px); padding-top: var(--sp-4, 16px);
          border-top: 1px dashed var(--border-default, rgba(253,248,241,.15));
        }
        .campaign-media__head { display: flex; flex-direction: column; gap: 2px; margin-bottom: var(--sp-4, 16px); }
        .campaign-media__title { font-size: 0.82rem; font-weight: 600; color: var(--text-primary); display: flex; align-items: center; gap: 4px; }
        .campaign-media__sub { font-size: 0.72rem; color: var(--text-muted); }
        .campaign-media__grid { display: flex; flex-direction: column; gap: var(--sp-5, 20px); align-items: center; }
        .campaign-media__cell { display: flex; flex-direction: column; align-items: center; gap: var(--sp-2, 8px); width: 100%; }
        .campaign-media__label { font-size: 0.7rem; font-weight: 500; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); }
        @media (min-width: 640px) {
          .ws-list-actions { justify-content: flex-end; }
          .ws-list-actions > * { flex: 0 0 auto; }
          .campaign-active-check { min-height: 0; }
          .campaign-active-check input[type="checkbox"] { width: 16px; height: 16px; }
          .campaign-media__grid { flex-direction: row; justify-content: center; align-items: flex-start; }
          .campaign-media__cell { max-width: 340px; }
        }
      `}} />
    </div>
  );
}

export default Marketing;
