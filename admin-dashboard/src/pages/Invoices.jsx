import { useState, useEffect, useCallback } from 'react';
import { adminOpsApi } from '../services/api';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceFields } from '../components/WorkspaceFields';
import { useHashTab } from '../hooks/useHashTab';
import { FilterBar } from '../components/FilterBar';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { useMessaging } from '../context/MessagingContext';
import { FileText, Download, Archive, RefreshCw } from 'lucide-react';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

const TABS = [{ id: 'all', label: 'All invoices', icon: FileText }];

export function Invoices() {
  const { showMessage } = useMessaging();
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen(prev => ({ ...prev, [id]: !prev[id] }));

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    try {
      setInvoices(await adminOpsApi.invoices.list());
    } catch (err) {
      console.error('Invoices API failed:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load invoices. Please refresh.');
    } finally {
      setLoading(false);
    }
  }, [showMessage]);

  useEffect(() => { fetchInvoices(); }, [fetchInvoices]);

  const handleSelection = (id) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const handleBulkDownload = async () => {
    if (!selectedIds.length) return;
    try {
      const blob = await adminOpsApi.invoices.bulkDownload(selectedIds);
      const url = window.URL.createObjectURL(new Blob([blob]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `TOCA_Invoices_Archive.zip`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      showMessage('error', 'Bulk Download Failed', err.message);
    }
  };

  const handleDownload = async (invoiceId, invNum) => {
    try {
      const token = localStorage.getItem('toca_admin_token');
      const response = await fetch(`${API_BASE_URL}/admin/ops/invoices/${invoiceId}/pdf`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!response.ok) throw new Error('Failed to generate PDF');
      
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Invoice_${invNum}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      showMessage('error', 'Download Failed', err.message);
    }
  };

  const q = search.trim().toLowerCase();
  const visible = invoices.filter(i => !q || [i.invoiceNumber, i.order?.id, i.order?.customer?.name]
    .some(v => v?.toLowerCase().includes(q)));
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString('en-ZA') : '—';

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={FileText}
        eyebrow="Finance"
        title="Invoices"
        sub={`${invoices.length} invoice${invoices.length === 1 ? '' : 's'} generated from orders`}
        note="Download individually, or tick several and download them as one archive."
      />

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Invoices" />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by invoice, order or customer…"
        rightSlot={
          <button type="button" className="btn btn--outline" onClick={fetchInvoices} aria-label="Refresh"><RefreshCw size={14} /></button>
        }
      />

      {selectedIds.length > 0 && (
        <div className="ws-list-actions">
          <button type="button" className="btn btn--outline" onClick={() => setSelectedIds([])}>Clear selection</button>
          <button type="button" className="btn btn--primary" onClick={handleBulkDownload}>
            <Archive size={16} /> Download Selected ({selectedIds.length})
          </button>
        </div>
      )}

      <div className="ws-stack">
        {loading && invoices.length === 0 ? (
          <LoadingState label="Loading invoices…" />
        ) : visible.length === 0 ? (
          <EmptyState icon={<FileText size={40} />} title={q ? 'No invoices match your search' : 'No invoices yet'} description={q ? 'Try a different search term.' : 'Invoices appear here as orders are placed.'} />
        ) : visible.map(inv => (
          <div className="ws-selectable" key={inv.id}>
            <label className="ws-selectable__check">
              <input type="checkbox" aria-label={`Select invoice ${inv.invoiceNumber}`} checked={selectedIds.includes(inv.id)} onChange={() => handleSelection(inv.id)} />
            </label>
            <WorkspaceCard
              id={`inv-${inv.id}`}
              icon={FileText}
              title={inv.invoiceNumber}
              subtitle={`${inv.order?.customer?.name || 'Guest'} · ${fmtDate(inv.issuedDate)}`}
              collapsed={!open[inv.id]}
              onToggle={() => toggle(inv.id)}
              footer={
                <button type="button" className="btn btn--primary" onClick={() => handleDownload(inv.id, inv.invoiceNumber)}>
                  <Download size={14} /> Download PDF
                </button>
              }
            >
              <WorkspaceFields items={[
                { label: 'Customer', value: inv.order?.customer?.name || 'Guest' },
                { label: 'Order ID', value: inv.order?.id, mono: true },
                { label: 'Issued', value: fmtDate(inv.issuedDate) },
              ]} />
            </WorkspaceCard>
          </div>
        ))}
      </div>
    </div>
  );
}
