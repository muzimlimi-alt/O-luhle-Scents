import { useState, useEffect, useCallback } from 'react';
import { catalogueApi, categoriesApi, collectionsApi } from '../services/api';
import { Drawer } from '../components/Drawer';
import { StatusBadge } from '../components/StatusBadge';
import { FormField } from '../components/FormField';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useHashTab } from '../hooks/useHashTab';
import { useMessaging } from '../context/MessagingContext';
import { useAuth } from '../context/AuthContext';
import {
  FileText, Plus, UploadCloud, Play, CheckCircle2, XCircle, Trash2, Check, X,
  ArrowRight, Image as ImageIcon, Database, Eye, Loader2,
} from 'lucide-react';

const IMPORT_STATUS_TONE = {
  UPLOADED: 'neutral', PROCESSING: 'warning', EXTRACTED: 'info',
  AWAITING_REVIEW: 'warning', APPROVED: 'success', IMPORTED: 'success',
  REJECTED: 'danger', FAILED: 'danger',
};
const EXTRACTED_STATUS_TONE = {
  PENDING: 'neutral', APPROVED: 'success', REJECTED: 'danger', IMPORTED: 'success',
};
const PRODUCT_FAMILIES = ['PERFUME', 'CANDLE', 'HOME_FRAGRANCE', 'ACCESSORY', 'GIFT_SET', 'BATH_SALT'];

const TABS = [
  { id: 'pipeline', label: 'Import Pipeline', icon: Database },
];

export function CatalogueImports() {
  const { showMessage } = useMessaging();
  const { hasPermission } = useAuth();
  const canSourceWrite = hasPermission('catalogue', 'source:write');
  const canUpload = hasPermission('catalogue', 'upload');
  const canProcess = hasPermission('catalogue', 'process');
  const canReview = hasPermission('catalogue', 'review');
  const canImport = hasPermission('catalogue', 'import');

  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, TABS[0].id);

  const [sources, setSources] = useState([]);
  const [imports, setImports] = useState([]);
  const [categories, setCategories] = useState([]);
  const [collections, setCollections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [showSourceModal, setShowSourceModal] = useState(false);
  const [sourceForm, setSourceForm] = useState({ name: '', description: '' });

  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadForm, setUploadForm] = useState({ sourceId: '', file: null, familyHint: '' });

  const [selectedImport, setSelectedImport] = useState(null);
  const [extracted, setExtracted] = useState([]);
  const [extractedLoading, setExtractedLoading] = useState(false);

  const [collapsed, setCollapsed] = useState({});
  const toggle = (id) => setCollapsed((p) => ({ ...p, [id]: !p[id] }));

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [importAllTarget, setImportAllTarget] = useState(null);
  const [importingAll, setImportingAll] = useState(false);

  const [processTarget, setProcessTarget] = useState(null);
  const [processHint, setProcessHint] = useState('PERFUME');

  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, i, c, cc] = await Promise.all([
        catalogueApi.listSources(),
        catalogueApi.listImports(),
        categoriesApi.list(),
        collectionsApi.list(),
      ]);
      setSources(Array.isArray(s) ? s : []);
      setImports(Array.isArray(i) ? i : []);
      setCategories(Array.isArray(c) ? c : []);
      setCollections(Array.isArray(cc) ? cc : []);
    } catch (err) {
      showMessage('error', 'Load Failed', err.message);
    } finally {
      setLoading(false);
    }
  }, [showMessage]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const openReview = async (imp) => {
    setSelectedImport(imp);
    setExtractedLoading(true);
    try {
      const rows = await catalogueApi.listExtracted(imp.id);
      setExtracted(Array.isArray(rows) ? rows : []);
    } catch (err) {
      showMessage('error', 'Failed to load extracted products', err.message);
    } finally {
      setExtractedLoading(false);
    }
  };

  const refreshExtracted = async () => {
    if (!selectedImport) return;
    const rows = await catalogueApi.listExtracted(selectedImport.id);
    setExtracted(Array.isArray(rows) ? rows : []);
  };

  const handleCreateSource = async (e) => {
    e.preventDefault();
    try {
      await catalogueApi.createSource(sourceForm);
      setShowSourceModal(false);
      setSourceForm({ name: '', description: '' });
      fetchAll();
    } catch (err) {
      showMessage('error', 'Create Failed', err.message);
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!uploadForm.sourceId || !uploadForm.file) {
      showMessage('error', 'Missing fields', 'Pick a source and a PDF file.');
      return;
    }
    try {
      const imp = await catalogueApi.uploadImport(uploadForm.sourceId, uploadForm.file);
      setShowUploadModal(false);
      setUploadForm({ sourceId: '', file: null, familyHint: '' });
      if (uploadForm.familyHint) {
        try {
          await catalogueApi.processImport(imp.id, uploadForm.familyHint);
        } catch (err) {
          showMessage('warning', 'Uploaded, but extraction failed', err.message);
        }
      }
      fetchAll();
    } catch (err) {
      showMessage('error', 'Upload Failed', err.message);
    }
  };

  const handleProcess = async () => {
    if (!processTarget) return;
    try {
      await catalogueApi.processImport(processTarget.id, processHint || null);
      setProcessTarget(null);
      fetchAll();
      if (selectedImport?.id === processTarget.id) refreshExtracted();
    } catch (err) {
      showMessage('error', 'Process Failed', err.message);
    }
  };

  const handleDeleteImport = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await catalogueApi.deleteImport(deleteTarget.id);
      if (selectedImport?.id === deleteTarget.id) {
        setSelectedImport(null);
        setExtracted([]);
      }
      setDeleteTarget(null);
      fetchAll();
    } catch (err) {
      showMessage('error', 'Delete Failed', err.message);
    } finally {
      setDeleting(false);
    }
  };

  const handleImportAll = async () => {
    if (!importAllTarget) return;
    setImportingAll(true);
    try {
      const res = await catalogueApi.importAll(importAllTarget.id);
      showMessage('success', 'Import complete', `${res.imported} product(s) created as draft, ${res.failed} failed.`);
      setImportAllTarget(null);
      fetchAll();
      if (selectedImport?.id === importAllTarget.id) refreshExtracted();
    } catch (err) {
      showMessage('error', 'Import Failed', err.message);
    } finally {
      setImportingAll(false);
    }
  };

  const handleApprove = async (row) => {
    try {
      await catalogueApi.approveExtracted(row.id);
      refreshExtracted();
    } catch (err) {
      showMessage('error', 'Approve Failed', err.message);
    }
  };

  const handleReject = async () => {
    if (!rejectTarget) return;
    try {
      await catalogueApi.rejectExtracted(rejectTarget.id, rejectReason);
      setRejectTarget(null);
      setRejectReason('');
      refreshExtracted();
    } catch (err) {
      showMessage('error', 'Reject Failed', err.message);
    }
  };

  const handleImportOne = async (row) => {
    try {
      await catalogueApi.importExtracted(row.id);
      showMessage('success', 'Product created', `${row.name} is now a DRAFT product.`);
      refreshExtracted();
      fetchAll();
    } catch (err) {
      showMessage('error', 'Import Failed', err.message);
    }
  };

  const handleEditField = async (row, field, value) => {
    try {
      await catalogueApi.updateExtracted(row.id, { [field]: value });
      refreshExtracted();
    } catch (err) {
      showMessage('error', 'Update Failed', err.message);
    }
  };

  const handleImageUpload = async (row, file) => {
    try {
      await catalogueApi.uploadExtractedImage(row.id, file);
      refreshExtracted();
    } catch (err) {
      showMessage('error', 'Image Upload Failed', err.message);
    }
  };

  const handleImageRemove = async (row, filename) => {
    try {
      await catalogueApi.removeExtractedImage(row.id, filename);
      refreshExtracted();
    } catch (err) {
      showMessage('error', 'Image Remove Failed', err.message);
    }
  };

  const extractedCategoriesForFamily = (family) => {
    if (!family) return categories;
    const wanted = { PERFUME: 'perfume', CANDLE: 'candles', BATH_SALT: 'bath-salts' }[family];
    if (!wanted) return categories;
    const match = categories.find((c) => c.slug === wanted);
    return match ? [match, ...categories.filter((c) => c.id !== match.id)] : categories;
  };

  const filteredImports = search
    ? imports.filter((i) =>
        i.originalFilename?.toLowerCase().includes(search.toLowerCase()) ||
        i.source?.name?.toLowerCase().includes(search.toLowerCase()))
    : imports;

  return (
    <div className="ws-page">
      {/* ── Hero ── */}
      <header className="ws-hero">
        <div className="ws-hero__ornament">
          <span className="ws-hero__line" />
          <FileText size={28} color="var(--y-base)" aria-hidden="true" />
          <span className="ws-hero__line" />
        </div>
        <span className="ws-hero__eyebrow">Catalogue</span>
        <h1 className="ws-hero__title">Catalogue Imports</h1>
        <p className="ws-hero__subtitle">
          Upload supplier catalogues, extract products, review, approve and import as DRAFT records.
        </p>
        <p className="ws-hero__subtitle" style={{ color: 'var(--text-muted)' }}>
          {sources.length} source{sources.length !== 1 ? 's' : ''} · {imports.length} import{imports.length !== 1 ? 's' : ''}
        </p>
        <div className="ws-hero__divider" />
      </header>

      {/* ── Action buttons ── */}
      <div className="ws-hero__actions">
        {canSourceWrite && (
          <button className="btn btn--primary btn--sm" onClick={() => setShowSourceModal(true)}>
            <Plus size={14} /> New Source
          </button>
        )}
        {canUpload && (
          <button
            className="btn btn--primary btn--sm"
            onClick={() => setShowUploadModal(true)}
            disabled={sources.length === 0}
          >
            <UploadCloud size={14} /> Upload PDF
          </button>
        )}
      </div>

      {/* ── Tabs ── */}
      <WorkspaceTabs
        tabs={TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        scrollRef={scrollRef}
        ariaLabel="Catalogue import tabs"
      />

      {/* ── Sources section ── */}
      <WorkspaceCard
        id="sources"
        icon={Database}
        title="Catalogue Sources"
        subtitle={`${sources.length} source${sources.length !== 1 ? 's' : ''} registered`}
        collapsed={collapsed.sources ?? true}
        onToggle={() => toggle('sources')}
      >
        {sources.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>
            No catalogue sources yet. Create one, then upload a PDF under it.
          </p>
        ) : (
          <div className="ci-source-grid">
            {sources.map((s) => (
              <div key={s.id} className="ci-source-chip">
                <div>
                  <div style={{ fontWeight: 600 }}>{s.name}</div>
                  {s.description && <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{s.description}</div>}
                </div>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{s._count?.imports ?? 0} import(s)</span>
              </div>
            ))}
          </div>
        )}
      </WorkspaceCard>

      {/* ── Filter bar ── */}
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search imports by filename or source…"
      />

      {/* ── Import cards ── */}
      {loading && imports.length === 0 ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--sp-6)' }}>
          <Loader2 size={24} className="spin" style={{ color: 'var(--y-base)' }} />
        </div>
      ) : filteredImports.length === 0 ? (
        <div className="ws-stack" style={{ padding: 'var(--sp-5)' }}>
          <p style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
            {search ? 'No imports match your search.' : 'No imports yet. Upload a PDF to get started.'}
          </p>
        </div>
      ) : (
        <div className="ws-stack">
          {filteredImports.map((imp) => (
            <WorkspaceCard
              key={imp.id}
              id={`import-${imp.id}`}
              icon={FileText}
              title={imp.originalFilename}
              subtitle={`${imp.source?.name || '—'} · ${imp._count?.extractedProducts ?? 0} extracted · ${new Date(imp.createdAt).toLocaleDateString()}`}
              collapsed={collapsed[imp.id] ?? true}
              onToggle={() => toggle(imp.id)}
              headerRight={
                <StatusBadge tone={IMPORT_STATUS_TONE[imp.status] || 'neutral'} label={imp.status} />
              }
              footer={
                <div style={{ display: 'flex', gap: 'var(--sp-3, 12px)', flexWrap: 'wrap' }}>
                  <button className="btn btn--sm" onClick={() => openReview({ ...imp, sourceName: imp.source?.name })}>
                    <Eye size={14} /> Review
                  </button>
                  {canProcess && (
                    <button className="btn btn--sm" onClick={() => { setProcessTarget(imp); setProcessHint(imp.source?.name?.toLowerCase().includes('candle') ? 'CANDLE' : 'PERFUME'); }}>
                      <Play size={14} /> Process
                    </button>
                  )}
                  {canImport && imp.status !== 'IMPORTED' && (
                    <button className="btn btn--sm btn--primary" onClick={() => setImportAllTarget(imp)}>
                      <CheckCircle2 size={14} /> Import All
                    </button>
                  )}
                  {canProcess && (
                    <button className="btn btn--sm btn--danger" onClick={() => setDeleteTarget(imp)}>
                      <Trash2 size={14} /> Delete
                    </button>
                  )}
                </div>
              }
            >
              <div className="ws-row">
                <div className="ci-meta-field">
                  <span className="ci-meta-label">Source</span>
                  <span className="ci-meta-value">{imp.source?.name || '—'}</span>
                </div>
                <div className="ci-meta-field">
                  <span className="ci-meta-label">Status</span>
                  <StatusBadge tone={IMPORT_STATUS_TONE[imp.status] || 'neutral'} label={imp.status} />
                </div>
              </div>
              <div className="ws-row">
                <div className="ci-meta-field">
                  <span className="ci-meta-label">Extracted products</span>
                  <span className="ci-meta-value">{imp._count?.extractedProducts ?? 0}</span>
                </div>
                <div className="ci-meta-field">
                  <span className="ci-meta-label">Uploaded</span>
                  <span className="ci-meta-value">{new Date(imp.createdAt).toLocaleString()}</span>
                </div>
              </div>
            </WorkspaceCard>
          ))}
        </div>
      )}

      {/* ── Review drawer (kept as drawer — it's a workflow panel, not config) ── */}
      <Drawer
        isOpen={!!selectedImport}
        onClose={() => { setSelectedImport(null); setExtracted([]); }}
        title={selectedImport ? `Review: ${selectedImport.originalFilename}` : ''}
        width={720}
      >
        {extractedLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 'var(--sp-6)' }}>
            <Loader2 size={24} className="spin" style={{ color: 'var(--y-base)' }} />
          </div>
        ) : extracted.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>
            No extracted rows yet. Click Process on the import first, or the PDF layout wasn't recognised by the parser.
          </p>
        ) : (
          <div className="ci-extracted-list">
            {extracted.map((row) => (
              <div key={row.id} className="ci-extracted-row">
                <div className="ci-extracted-head">
                  <input
                    type="text"
                    className="form-input ci-name-input"
                    defaultValue={row.name}
                    onBlur={(e) => { if (e.target.value !== row.name) handleEditField(row, 'name', e.target.value); }}
                  />
                  <StatusBadge tone={EXTRACTED_STATUS_TONE[row.status]} label={row.status} />
                </div>

                <div className="ci-extracted-meta">
                  <FormField label="Family">
                    <select value={row.family || ''} onChange={(e) => handleEditField(row, 'family', e.target.value || null)}>
                      <option value="">—</option>
                      {PRODUCT_FAMILIES.map((f) => <option key={f}>{f}</option>)}
                    </select>
                  </FormField>
                  <FormField label="Category">
                    <select value={row.suggestedCategoryId || ''} onChange={(e) => handleEditField(row, 'suggestedCategoryId', e.target.value || null)}>
                      <option value="">—</option>
                      {extractedCategoriesForFamily(row.family).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </FormField>
                  <FormField label="Collection">
                    <select value={row.suggestedCollectionId || ''} onChange={(e) => handleEditField(row, 'suggestedCollectionId', e.target.value || null)}>
                      <option value="">—</option>
                      {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </FormField>
                  <FormField label="Price hint (R)">
                    <input
                      type="number"
                      step="0.01"
                      defaultValue={row.priceHint ?? ''}
                      onBlur={(e) => {
                        const val = e.target.value === '' ? null : parseFloat(e.target.value);
                        if (val !== row.priceHint) handleEditField(row, 'priceHint', val);
                      }}
                    />
                  </FormField>
                </div>

                {row.description && (
                  <p className="ci-extracted-desc">{row.description}</p>
                )}

                <div className="ci-extracted-variants">
                  <strong style={{ fontSize: '0.75rem' }}>Variants:</strong>{' '}
                  {Array.isArray(row.variantsJson) && row.variantsJson.length > 0 ? (
                    row.variantsJson.map((v, idx) => (
                      <span key={idx} className="ci-chip">{v.size} — R{Number(v.price).toFixed(2)}</span>
                    ))
                  ) : (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>none extracted</span>
                  )}
                </div>

                <div className="ci-extracted-images">
                  <strong style={{ fontSize: '0.75rem' }}>Images:</strong>
                  {Array.isArray(row.imagesJson) && row.imagesJson.length > 0 ? (
                    row.imagesJson.map((filename) => (
                      <div key={filename} className="ci-image-thumb">
                        <img src={`/images/products/${filename}`} alt="" />
                        {canReview && (
                          <button className="ci-image-remove" title="Remove" onClick={() => handleImageRemove(row, filename)}>
                            <X size={11} />
                          </button>
                        )}
                      </div>
                    ))
                  ) : (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>none attached</span>
                  )}
                  {canReview && (
                    <label className="ci-image-add" title="Add image">
                      <ImageIcon size={14} />
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        hidden
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleImageUpload(row, file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>

                <div className="ci-extracted-actions">
                  {row.status === 'PENDING' && canReview && (
                    <>
                      <button className="btn btn--sm btn--primary" onClick={() => handleApprove(row)}>
                        <Check size={14} /> Approve
                      </button>
                      <button className="btn btn--sm" onClick={() => { setRejectTarget(row); setRejectReason(''); }}>
                        <X size={14} /> Reject
                      </button>
                    </>
                  )}
                  {row.status === 'APPROVED' && (
                    <>
                      {canImport && (
                        <button className="btn btn--sm btn--primary" onClick={() => handleImportOne(row)}>
                          <ArrowRight size={14} /> Import → DRAFT
                        </button>
                      )}
                      {canReview && (
                        <button className="btn btn--sm" onClick={() => { setRejectTarget(row); setRejectReason(''); }}>
                          <X size={14} /> Change to Reject
                        </button>
                      )}
                    </>
                  )}
                  {row.status === 'REJECTED' && canReview && (
                    <button className="btn btn--sm" onClick={() => handleApprove(row)}>
                      <Check size={14} /> Reinstate (Approve)
                    </button>
                  )}
                  {row.status === 'IMPORTED' && (
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      Live product id: <code>{row.importedProductId}</code>
                    </span>
                  )}
                </div>

                {row.rejectReason && (
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: 6, display: 'flex', alignItems: 'center', gap: 4 }}>
                    <XCircle size={12} /> {row.rejectReason}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </Drawer>

      {/* ── New source drawer ── */}
      <Drawer isOpen={showSourceModal} onClose={() => setShowSourceModal(false)} title="New Catalogue Source" width={480}>
        <form onSubmit={handleCreateSource} style={{ display: 'flex', flexDirection: 'column' }}>
          <FormField label="Name" required>
            <input
              type="text"
              value={sourceForm.name}
              onChange={(e) => setSourceForm({ ...sourceForm, name: e.target.value })}
              required
              placeholder="e.g. Officina Del Toca — Perfumes 2026"
            />
          </FormField>
          <FormField label="Description">
            <textarea
              rows={3}
              value={sourceForm.description}
              onChange={(e) => setSourceForm({ ...sourceForm, description: e.target.value })}
              placeholder="Who supplied it, what range, which year."
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--sp-3)', marginTop: 'var(--sp-2)' }}>
            <button type="button" className="btn" onClick={() => setShowSourceModal(false)}>Cancel</button>
            <button type="submit" className="btn btn--primary">Create Source</button>
          </div>
        </form>
      </Drawer>

      {/* ── Upload drawer ── */}
      <Drawer isOpen={showUploadModal} onClose={() => setShowUploadModal(false)} title="Upload Catalogue PDF" width={480}>
        <form onSubmit={handleUpload} style={{ display: 'flex', flexDirection: 'column' }}>
          <FormField label="Source" required>
            <select value={uploadForm.sourceId} onChange={(e) => setUploadForm({ ...uploadForm, sourceId: e.target.value })} required>
              <option value="">Select…</option>
              {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </FormField>
          <FormField label="PDF file" required>
            <input type="file" accept="application/pdf" onChange={(e) => setUploadForm({ ...uploadForm, file: e.target.files?.[0] || null })} required />
          </FormField>
          <FormField label="Extract now? Pick the product family">
            <select value={uploadForm.familyHint} onChange={(e) => setUploadForm({ ...uploadForm, familyHint: e.target.value })}>
              <option value="">Just upload; I'll process later</option>
              <option value="PERFUME">Extract as Perfumes</option>
              <option value="CANDLE">Extract as Candles</option>
              <option value="BATH_SALT">Extract as Bath Salts</option>
            </select>
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--sp-3)', marginTop: 'var(--sp-2)' }}>
            <button type="button" className="btn" onClick={() => setShowUploadModal(false)}>Cancel</button>
            <button type="submit" className="btn btn--primary"><UploadCloud size={14} /> Upload</button>
          </div>
        </form>
      </Drawer>

      {/* ── Process modal (replaces window.prompt) ── */}
      <ConfirmDelete
        isOpen={!!processTarget}
        onCancel={() => setProcessTarget(null)}
        onConfirm={handleProcess}
        title="Process Import"
        body={
          <div>
            <p style={{ margin: '0 0 12px' }}>
              Family hint for extraction — the parser will try to match products to this type:
            </p>
            <select
              className="form-input"
              value={processHint}
              onChange={(e) => setProcessHint(e.target.value)}
              style={{ width: '100%' }}
            >
              <option value="">Auto-detect</option>
              {PRODUCT_FAMILIES.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </div>
        }
        confirmLabel="Process"
        destructive={false}
      />

      {/* ── Delete import modal ── */}
      <ConfirmDelete
        isOpen={!!deleteTarget}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteImport}
        title={`Delete "${deleteTarget?.originalFilename}"?`}
        body={<p>Extracted rows will also be deleted. This cannot be undone.</p>}
        busy={deleting}
      />

      {/* ── Import all modal ── */}
      <ConfirmDelete
        isOpen={!!importAllTarget}
        onCancel={() => setImportAllTarget(null)}
        onConfirm={handleImportAll}
        title="Import All Approved?"
        body={<p>Every APPROVED row from this catalogue will be imported as a DRAFT product.</p>}
        confirmLabel="Import All"
        destructive={false}
        busy={importingAll}
      />

      {/* ── Reject reason modal (replaces window.prompt) ── */}
      <ConfirmDelete
        isOpen={!!rejectTarget}
        onCancel={() => { setRejectTarget(null); setRejectReason(''); }}
        onConfirm={handleReject}
        title={`Reject "${rejectTarget?.name}"?`}
        body={
          <div>
            <p style={{ margin: '0 0 12px' }}>Rejection reason (optional):</p>
            <input
              type="text"
              className="form-input"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Duplicate entry"
              style={{ width: '100%' }}
            />
          </div>
        }
        confirmLabel="Reject"
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .ws-hero__actions {
          display: flex; gap: var(--sp-3, 12px); flex-wrap: wrap;
          padding: 0 var(--sp-5, 20px) var(--sp-4, 16px);
        }
        .ci-meta-field { display: flex; flex-direction: column; gap: 4px; }
        .ci-meta-label {
          font-size: 0.68rem; letter-spacing: 0.1em; text-transform: uppercase;
          color: var(--text-muted);
        }
        .ci-meta-value {
          font-size: 0.86rem; color: var(--text-primary); font-weight: 500;
        }
        .ci-source-grid { display: flex; flex-wrap: wrap; gap: 10px; }
        .ci-source-chip {
          display: flex; justify-content: space-between; align-items: center; gap: 12px;
          padding: 10px 14px; border: 1px solid var(--border-default, #3a3630);
          border-radius: var(--r, 8px); min-width: 260px; flex: 1;
          background: var(--bg-elevated, transparent);
        }
        .ci-extracted-list { display: flex; flex-direction: column; gap: 12px; }
        .ci-extracted-row {
          border: 1px solid var(--border-default, #3a3630); border-radius: var(--r, 8px);
          padding: 12px; background: var(--bg-elevated, transparent);
        }
        .ci-extracted-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 10px; }
        .ci-name-input { flex: 1; font-weight: 600; font-size: 0.95rem; }
        .ci-extracted-meta { display: grid; grid-template-columns: 1fr; gap: 8px; margin-bottom: 8px; }
        @media (min-width: 480px) { .ci-extracted-meta { grid-template-columns: repeat(2, 1fr); } }
        .ci-extracted-desc { font-size: 0.85rem; color: var(--text-muted); margin: 6px 0; }
        .ci-extracted-variants { font-size: 0.8rem; margin: 6px 0; }
        .ci-chip {
          display: inline-block; padding: 2px 8px; margin-right: 6px;
          background: var(--bg-elevated, #eee); border-radius: 12px;
          font-size: 0.72rem;
        }
        .ci-extracted-images { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 10px 0; font-size: 0.8rem; }
        .ci-image-thumb {
          position: relative; width: 56px; height: 56px; border-radius: 6px; overflow: hidden;
          border: 1px solid var(--border-default, #3a3630);
        }
        .ci-image-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .ci-image-remove {
          position: absolute; top: 2px; right: 2px; width: 22px; height: 22px; border-radius: 50%;
          background: rgba(0,0,0,0.6); color: #fff; border: none; cursor: pointer;
          display: flex; align-items: center; justify-content: center;
        }
        .ci-image-add {
          width: 56px; height: 56px; border-radius: 6px; border: 1px dashed var(--border-default, #3a3630);
          display: flex; align-items: center; justify-content: center; cursor: pointer;
          color: var(--text-muted);
        }
        .ci-image-add:hover { border-color: var(--y-base); color: var(--y-base); }
        .ci-extracted-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 6px; }
        .btn--danger { background: #c0392b; color: #fff; border: 1px solid #c0392b; }
        .btn--danger:hover:not(:disabled) { background: #a63224; border-color: #a63224; }
      `}} />
    </div>
  );
}
