import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { DateTime } from 'luxon';
import { productsApi, categoriesApi, testimonialsApi } from '../services/api';
import {
  Plus, Package, ImageIcon, Tag, Truck, Layers, Eye, EyeOff,
  AlertCircle, Fingerprint, Star, Edit2, Trash2, Loader2,
} from 'lucide-react';
import ProductModal from '../components/ProductModal';
import { ProductDrawer } from '../components/ProductDrawer';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';

const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace('/api', '');
const STATUS_TONE = { ACTIVE: 'success', DRAFT: 'warning', ARCHIVED: 'neutral' };

const isGiftSet = (product) => product.family === 'GIFT_SET';

// A gift set holds no stock of its own: it can be sold as many times as the
// stock of the items inside allows (worked out by the server).
const setsAvailable = (product) => product.giftSet?.buildable ?? 0;

function stockSummary(product) {
  if (isGiftSet(product)) {
    const totalStock = setsAvailable(product);
    return { totalStock, anyLow: totalStock <= 5 };
  }
  const variants = product.variants || [];
  const totalStock = variants.reduce((s, v) => s + (v.inventory?.quantity || 0), 0);
  const anyLow = variants.some((v) => (v.inventory?.quantity ?? 0) <= (v.inventory?.lowStockThreshold ?? 5));
  return { totalStock, anyLow };
}

function priceRange(product) {
  const prices = (product.variants || []).map((v) => Number(v.price)).filter((n) => !Number.isNaN(n));
  if (prices.length === 0) return null;
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return { min, max };
}

const TABS = [
  { id: 'catalogue', label: 'Catalogue', icon: Package },
  { id: 'reviews', label: 'Reviews', icon: Star },
];

export function Products() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canWrite = hasPermission('products', 'write');
  const canDelete = hasPermission('products', 'delete');

  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, TABS[0].id);

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);   // Advanced editor (ProductModal)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false); // Quick editor (ProductDrawer)
  const [editingProduct, setEditingProduct] = useState(null);
  const [draftCount, setDraftCount] = useState(null);
  const [pendingReviews, setPendingReviews] = useState([]);

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalProducts, setTotalProducts] = useState(0);
  const [sortBy, setSortBy] = useState('newest');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');

  const [collapsed, setCollapsed] = useState({});
  // Cards start collapsed (undefined = collapsed), so the first click must open.
  const toggle = (id) => setCollapsed((p) => ({ ...p, [id]: !(p[id] ?? true) }));

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const orderedCategories = (() => {
    const byParent = {};
    categories.forEach(c => {
      const key = c.parentId || 'root';
      (byParent[key] = byParent[key] || []).push(c);
    });
    const rows = [];
    const walk = (parentKey, depth) => {
      (byParent[parentKey] || []).forEach(c => {
        rows.push({ ...c, depth });
        walk(c.id, depth + 1);
      });
    };
    walk('root', 0);
    return rows;
  })();
  const topLevelCategories = orderedCategories.filter((c) => c.depth === 0);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    try {
      const response = await productsApi.list({
        page, limit: 12, sort: sortBy,
        category: selectedCategory, status: selectedStatus, search: searchTerm,
      });
      setProducts(response.products || []);
      setTotalPages(response.totalPages || 1);
      setTotalProducts(response.total || 0);
    } catch (err) {
      showMessage('error', 'Load Failed', 'Failed to load products. Please refresh.');
    } finally {
      setLoading(false);
    }
  }, [page, sortBy, selectedCategory, selectedStatus, searchTerm]);

  const fetchCategories = useCallback(async () => {
    try {
      const data = await categoriesApi.list();
      setCategories(Array.isArray(data) ? data : []);
    } catch (err) {
      showMessage('error', 'Load Failed', 'Failed to load category list.');
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => { setPage(1); fetchProducts(); }, 500);
    return () => clearTimeout(timer);
  }, [searchTerm, fetchProducts]);

  useEffect(() => { fetchProducts(); }, [page, sortBy, selectedCategory, selectedStatus, fetchProducts]);
  useEffect(() => { fetchCategories(); }, [fetchCategories]);

  useEffect(() => {
    let mounted = true;
    productsApi.list({ page: 1, limit: 1, status: 'draft' })
      .then((r) => { if (mounted) setDraftCount(r.total || 0); })
      .catch(() => { if (mounted) setDraftCount(null); });
    testimonialsApi.list('pending')
      .then((r) => { if (mounted) setPendingReviews((Array.isArray(r) ? r : []).slice(0, 5)); })
      .catch(() => { if (mounted) setPendingReviews([]); });
    return () => { mounted = false; };
  }, []);

  // ?edit=<id> (from Catalog → Scent Discovery) opens that product's advanced
  // editor, wherever it sits in the paged list.
  const [searchParams, setSearchParams] = useSearchParams();
  const editId = searchParams.get('edit');
  useEffect(() => {
    if (!editId) return undefined;
    let cancelled = false;
    productsApi.get(editId)
      .then((product) => {
        if (cancelled || !product?.id) return;
        setEditingProduct(product);
        setIsModalOpen(true);
      })
      .catch(() => { if (!cancelled) showMessage('error', 'Product not found', 'That product could not be opened.'); })
      .finally(() => {
        if (!cancelled) setSearchParams((params) => { params.delete('edit'); return params; }, { replace: true });
      });
    return () => { cancelled = true; };
  }, [editId, setSearchParams, showMessage]);

  const handleCreate = () => { setEditingProduct(null); setIsDrawerOpen(true); };
  const handleEdit = (product) => { setEditingProduct(product); setIsDrawerOpen(true); };
  const handleOpenAdvanced = () => { setIsDrawerOpen(false); setIsModalOpen(true); };

  const handleSave = async (formData, id) => {
    try {
      if (id) {
        await productsApi.update(id, formData);
        showMessage('success', 'Product Updated', 'Changes have been saved.');
      } else {
        await productsApi.create(formData);
        showMessage('success', 'Product Created', 'The new product is now in your catalog.');
      }
      await fetchProducts();
    } catch (err) {
      showMessage('error', 'Save Failed', err.message);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await productsApi.delete(deleteTarget.id);
      showMessage('success', 'Product Deleted', 'The product has been removed from your catalog.');
      setDeleteTarget(null);
      fetchProducts();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  const statusChips = [
    { value: 'all', label: 'All' },
    { value: 'active', label: 'Active' },
    { value: 'draft', label: 'Draft' },
    { value: 'archived', label: 'Archived' },
  ];

  return (
    <div className="ws-page">
      {/* ── Hero ── */}
      <WorkspaceHero
        icon={Package}
        eyebrow="Catalogue"
        title="Products"
        sub={<>
          {totalProducts} product{totalProducts === 1 ? '' : 's'} across {topLevelCategories.length} categor{topLevelCategories.length === 1 ? 'y' : 'ies'}
          {draftCount > 0 && <> · {draftCount} draft{draftCount === 1 ? '' : 's'} awaiting copy</>}
        </>}
      />

      {/* ── Action button ── */}
      {canWrite && (
        <div className="ws-hero__actions">
          <button className="btn btn--primary btn--sm" onClick={handleCreate}>
            <Plus size={14} /> New product
          </button>
        </div>
      )}

      {/* ── Tabs ── */}
      <WorkspaceTabs
        tabs={TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={scrollRef}
        ariaLabel="Product management tabs"
      />

      {activeTab === 'catalogue' && (
        <>

          {/* ── Filters ── */}
          <FilterBar
            search={searchTerm}
            onSearchChange={setSearchTerm}
            placeholder="Search by name, brand, or SKU…"
            selects={[
              {
                value: selectedCategory,
                onChange: (v) => { setSelectedCategory(v); setPage(1); },
                ariaLabel: 'Category filter',
                options: [
                  { value: 'all', label: 'All categories' },
                  ...orderedCategories.map((c) => ({ value: c.id, label: `${'—'.repeat(c.depth)} ${c.name}` })),
                ],
              },
              {
                value: sortBy,
                onChange: (v) => { setSortBy(v); setPage(1); },
                ariaLabel: 'Sort order',
                options: [
                  { value: 'newest', label: 'Newest first' },
                  { value: 'oldest', label: 'Oldest first' },
                  { value: 'name-asc', label: 'Name A–Z' },
                  { value: 'name-desc', label: 'Name Z–A' },
                ],
              },
            ]}
            rightSlot={
              <div className="products-status-chips" role="group" aria-label="Status filter">
                {statusChips.map((chip) => (
                  <button
                    key={chip.value}
                    type="button"
                    className={`products-chip ${selectedStatus === chip.value ? 'products-chip--active' : ''}`}
                    aria-pressed={selectedStatus === chip.value}
                    onClick={() => { setSelectedStatus(chip.value); setPage(1); }}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            }
          />

          {/* ── Product cards ── */}
          {loading && products.length === 0 ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--sp-6)' }}>
              <Loader2 size={24} className="spin" style={{ color: 'var(--y-base)' }} />
            </div>
          ) : products.length === 0 ? (
            <EmptyState icon={<Package size={40} />} title="No products found" description="Adjust your search or filters, or create your first product." />
          ) : (
            <div className={`ws-stack ${loading ? 'products-loading' : ''}`}>
              {products.map((product) => {
                const { totalStock, anyLow } = stockSummary(product);
                const range = priceRange(product);
                const statusLabel = product.status === 'ACTIVE' ? (totalStock === 0 ? 'Sold out' : anyLow ? 'Low stock' : 'Active') : product.status === 'DRAFT' ? 'Draft' : 'Archived';
                const statusTone = product.status === 'ACTIVE' ? (totalStock === 0 ? 'error' : anyLow ? 'warning' : 'success') : STATUS_TONE[product.status] || 'neutral';

                return (
                  <WorkspaceCard
                    key={product.id}
                    id={`product-${product.id}`}
                    icon={Package}
                    title={product.name}
                    subtitle={`${product.brand || 'TOCA'} · ${product.category?.name || 'Uncategorized'} · ${range ? (range.min === range.max ? `R ${range.min.toLocaleString()}` : `R ${range.min.toLocaleString()} – R ${range.max.toLocaleString()}`) : '—'} · ${totalStock} in stock`}
                    collapsed={collapsed[product.id] ?? true}
                    onToggle={() => toggle(product.id)}
                    headerRight={
                      <StatusBadge
                        tone={statusTone}
                        icon={product.status === 'ACTIVE' ? <Eye size={12} /> : <EyeOff size={12} />}
                        label={statusLabel}
                      />
                    }
                    footer={
                      <div style={{ display: 'flex', gap: 'var(--sp-3, 12px)', flexWrap: 'wrap' }}>
                        {canWrite && (
                          <button className="btn btn--sm btn--primary" onClick={() => handleEdit(product)}>
                            <Edit2 size={14} /> Edit
                          </button>
                        )}
                        {canDelete && (
                          <button className="btn btn--sm btn--danger" onClick={() => setDeleteTarget(product)}>
                            <Trash2 size={14} /> Delete
                          </button>
                        )}
                      </div>
                    }
                  >
                    <div className="products-card-layout">
                      {/* Image + meta */}
                      <div className="products-card-visual">
                        <div className="products-image-frame">
                          {product.primaryImage ? (
                            <img src={`${API_ORIGIN}/images/products/${product.primaryImage}`} alt={product.name} loading="lazy" />
                          ) : (
                            <div className="products-image-placeholder">
                              <ImageIcon size={32} style={{ opacity: 0.3 }} />
                            </div>
                          )}
                        </div>
                        <div className="products-sidebar-meta">
                          <div className="products-meta-item">
                            <Tag size={12} />
                            <span>{product.category?.name || 'Uncategorized'}</span>
                          </div>
                          <div className="products-meta-item">
                            <Truck size={12} />
                            <span>{product.supplier?.name || 'In-House'}</span>
                          </div>
                        </div>
                      </div>

                      {/* Details */}
                      <div className="products-card-details">
                        <div className="products-identity">
                          <span className="products-brand-eyebrow">{product.brand || 'TOCA'}</span>
                          {product.tags?.length > 0 && (
                            <div className="products-tag-cloud">
                              {product.tags.map((tag, idx) => (
                                <span key={idx} className="products-tag">{tag}</span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Variant matrix */}
                        <div className="products-variant-box">
                          <div className="products-variant-header">
                            <Layers size={14} />
                            <span>Variants</span>
                          </div>
                          <div className="products-variant-scroll">
                            <table className="products-variant-table">
                              <thead>
                                <tr><th>Size</th><th>Retail</th><th>Cost</th><th>Stock</th><th>SKU</th></tr>
                              </thead>
                              <tbody>
                                {product.variants?.map((v) => {
                                  const stock = isGiftSet(product) ? setsAvailable(product) : (v.inventory?.quantity || 0);
                                  const low = stock <= (isGiftSet(product) ? 5 : (v.inventory?.lowStockThreshold || 5));
                                  return (
                                  <tr key={v.id}>
                                    <td>{v.size}</td>
                                    <td style={{ color: 'var(--text-primary)', fontWeight: 600 }}>R{v.price}</td>
                                    <td style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>R{v.costPrice || '--'}</td>
                                    <td>
                                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }} title={isGiftSet(product) ? 'Sets the stock of the items inside can make' : undefined}>
                                        <span className={low ? 'products-stock-low' : ''} style={{ fontWeight: 700 }}>
                                          {stock}
                                        </span>
                                        {low && <AlertCircle size={12} style={{ color: 'var(--warning)' }} />}
                                        {isGiftSet(product) && <span className="products-stock-note">from items</span>}
                                      </span>
                                    </td>
                                    <td>
                                      <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                        <span style={{ fontFamily: 'monospace', fontSize: '0.7rem', color: 'var(--text-muted)' }}>{v.sku}</span>
                                        {v.barcode && <Fingerprint size={10} style={{ color: 'var(--y-base)', opacity: 0.6 }} />}
                                      </span>
                                    </td>
                                  </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    </div>
                  </WorkspaceCard>
                );
              })}
            </div>
          )}

          {/* ── Pagination ── */}
          {products.length > 0 && (
            <div className="products-pagination">
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Showing {products.length} of {totalProducts} products
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <button className="btn btn--sm" disabled={page === 1 || loading} onClick={() => setPage((p) => p - 1)}>Previous</button>
                <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>Page {page} of {totalPages}</span>
                <button className="btn btn--sm" disabled={page === totalPages || loading} onClick={() => setPage((p) => p + 1)}>Next</button>
              </div>
            </div>
          )}
        </>
      )}

      {activeTab === 'reviews' && (
        <div className="ws-stack">
          <WorkspaceCard
            id="reviews-pending"
            icon={Star}
            title="Reviews pending"
            subtitle="Awaiting moderation"
            headerRight={pendingReviews.length > 0 ? <StatusBadge tone="warning" label={`${pendingReviews.length} new`} /> : null}
          >
            {pendingReviews.length === 0 ? (
              <EmptyState title="Nothing to moderate" description="New testimonials awaiting approval will appear here." />
            ) : (
              <ul className="products-feed">
                {pendingReviews.map((t) => (
                  <li key={t.id}>
                    <span className="products-feed-icon"><Star size={14} /></span>
                    <span className="products-feed-text"><b>{t.name}</b> — "{t.quote}"</span>
                    <time dateTime={t.createdAt}>{DateTime.fromISO(t.createdAt).toRelative()}</time>
                  </li>
                ))}
              </ul>
            )}
          </WorkspaceCard>
        </div>
      )}

      {/* ── Delete confirmation ── */}
      <ConfirmDelete
        isOpen={!!deleteTarget}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Delete "${deleteTarget?.name}"?`}
        body={<p>This product and all its variants will be permanently removed.</p>}
        busy={deleting}
      />

      {/* ── ProductDrawer (primary editor) ── */}
      <ProductDrawer
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        product={editingProduct}
        categories={categories}
        onSave={handleSave}
        onOpenAdvanced={handleOpenAdvanced}
      />

      {/* ── ProductModal (advanced editor for scent notes, attributes, multi-image, pairings) ── */}
      <ProductModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        product={editingProduct}
        categories={categories}
        onSave={handleSave}
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .ws-hero__actions {
          display: flex; gap: var(--sp-3, 12px); flex-wrap: wrap;
          padding: 0 var(--sp-5, 20px) var(--sp-4, 16px);
        }
        .products-status-chips { display: flex; gap: var(--sp-2); flex-wrap: wrap; }
        .products-chip {
          display: inline-flex; align-items: center; min-height: 36px; padding: 0 var(--sp-4, 16px);
          border: 1px solid var(--border-default, #3a3630); border-radius: 999px;
          font-size: 0.76rem; color: var(--text-secondary); background: none; cursor: pointer;
          transition: all 0.15s ease;
        }
        .products-chip:hover { border-color: var(--y-base); color: var(--text-primary); }
        .products-chip--active {
          background: rgba(var(--y-rgb), 0.14); border-color: var(--y-base); color: var(--y-base);
        }
        .products-loading { opacity: 0.5; pointer-events: none; }

        .products-card-layout { display: flex; flex-direction: column; gap: var(--sp-4); }
        @media (min-width: 640px) {
          .products-card-layout { flex-direction: row; gap: var(--sp-5); }
        }

        .products-card-visual { flex-shrink: 0; }
        @media (min-width: 640px) { .products-card-visual { width: 160px; } }
        .products-image-frame {
          width: 100%; max-width: 240px; aspect-ratio: 3 / 4;
          border-radius: var(--r, 8px); overflow: hidden;
          background: var(--bg-elevated); border: 1px solid var(--border-default);
          margin-bottom: var(--sp-3);
        }
        @media (min-width: 640px) { .products-image-frame { max-width: none; } }
        .products-image-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .products-image-placeholder {
          width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;
          color: var(--text-muted);
        }
        .products-sidebar-meta { display: flex; flex-direction: column; gap: 6px; }
        .products-meta-item {
          display: flex; align-items: center; gap: 6px;
          font-size: 0.75rem; color: var(--text-muted);
        }
        .products-meta-item span { color: var(--y-base); font-weight: 500; }

        .products-card-details { flex: 1; min-width: 0; }
        .products-identity { margin-bottom: var(--sp-3); }
        .products-brand-eyebrow {
          font-size: 0.7rem; font-weight: 700; letter-spacing: 0.15em;
          color: var(--y-base); text-transform: uppercase; display: block; margin-bottom: 4px;
        }
        .products-tag-cloud { display: flex; flex-wrap: wrap; gap: 6px; }
        .products-tag {
          font-size: 0.65rem; padding: 3px 10px; border-radius: var(--r, 8px);
          background: var(--bg-elevated); border: 1px solid var(--border-default);
          color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em;
        }

        .products-variant-box {
          background: var(--bg-page, #1a1917); border-radius: var(--r, 8px);
          border: 1px solid var(--border-default); overflow: hidden;
        }
        .products-variant-header {
          padding: 8px 14px; border-bottom: 1px solid var(--border-default);
          display: flex; align-items: center; gap: 8px;
          font-size: 0.65rem; font-weight: 700; color: var(--y-base);
          letter-spacing: 0.1em; text-transform: uppercase;
        }
        .products-variant-scroll { overflow-x: auto; }
        .products-variant-table { width: 100%; border-collapse: collapse; }
        .products-variant-table th {
          text-align: left; padding: 8px 14px; font-size: 0.65rem;
          color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.08em;
        }
        .products-variant-table td {
          padding: 8px 14px; font-size: 0.8rem;
          border-bottom: 1px solid var(--border-low, #2a2825);
        }
        .products-variant-table tr:last-child td { border-bottom: none; }
        .products-stock-low { color: var(--warning); }
        .products-stock-note { font-size: 0.7rem; color: var(--text-muted); font-weight: 400; white-space: nowrap; }

        .products-pagination {
          display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center;
          gap: var(--sp-4); padding: var(--sp-4) var(--sp-5, 20px);
          border-top: 1px solid var(--border-low, #2a2825);
        }

        .products-feed { list-style: none; margin: 0; padding: 0; }
        .products-feed li {
          display: flex; align-items: center; gap: var(--sp-4);
          padding: var(--sp-4) 0;
          border-bottom: 1px solid var(--border-low, #2a2825);
        }
        .products-feed li:last-child { border-bottom: 0; }
        .products-feed-icon {
          width: 32px; height: 32px; flex: none; display: grid; place-items: center;
          border: 1px solid var(--border-low, #2a2825); border-radius: var(--r, 8px);
          color: var(--y-base);
        }
        .products-feed-text {
          flex: 1; min-width: 0; font-size: 0.86rem; color: var(--text-secondary);
          line-height: 1.45;
        }
        .products-feed-text b { color: var(--text-primary); font-weight: 400; }
        .products-feed time {
          font-family: var(--f-mono); font-size: 0.7rem; color: var(--text-muted); white-space: nowrap;
        }

        .btn--danger { background: #c0392b; color: #fff; border: 1px solid #c0392b; }
        .btn--danger:hover:not(:disabled) { background: #a63224; border-color: #a63224; }

        @media (max-width: 480px) {
          .products-pagination { flex-direction: column; text-align: center; }
        }
      `}} />
    </div>
  );
}
