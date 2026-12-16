import { useState, useEffect, useCallback } from 'react';
import { financeApi } from '../services/api';
import { DataTable } from '../components/DataTable';
import { EmptyState } from '../components/EmptyState';
import { StatusBadge } from '../components/StatusBadge';
import { ExportButtons } from '../components/ExportButtons';
import { ReceiptText, RefreshCw, ShoppingBag, Truck, PenLine } from 'lucide-react';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { useHashTab } from '../hooks/useHashTab';
import { FilterBar } from '../components/FilterBar';
import { LoadingState } from '../components/LoadingState';
import { FormField } from '../components/FormField';
import { useMessaging } from '../context/MessagingContext';

const TABS = [
  { id: 'all', label: 'All journals', icon: ReceiptText },
  { id: 'sales', label: 'Sales', icon: ShoppingBag, types: ['ORDER_SALE', 'ORDER_PAYMENT', 'REFUND'] },
  { id: 'purchasing', label: 'Purchasing', icon: Truck, types: ['PURCHASE_RECEIVE', 'SUPPLIER_PAYMENT'] },
  { id: 'manual', label: 'Manual', icon: PenLine, types: ['MANUAL'] },
];
const SOURCE_TYPES = ['ORDER_SALE', 'ORDER_PAYMENT', 'REFUND', 'PURCHASE_RECEIVE', 'SUPPLIER_PAYMENT', 'MANUAL'];
const SOURCE_TONE = {
  ORDER_SALE: 'info',
  ORDER_PAYMENT: 'success',
  REFUND: 'warning',
  PURCHASE_RECEIVE: 'info',
  SUPPLIER_PAYMENT: 'success',
  MANUAL: 'neutral',
};

const fmt = (n) => `R${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function Journals() {
  const { showMessage } = useMessaging();
  const [sourceType, setSourceType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [journals, setJournals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen(prev => ({ ...prev, [id]: !prev[id] }));

  const fetchJournals = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (sourceType) params.sourceType = sourceType;
      if (from) params.from = from;
      if (to) params.to = to;
      const result = await financeApi.journals(params);
      setJournals(Array.isArray(result) ? result : []);
    } catch (err) {
      console.error('Journals fetch failed:', err.message);
      showMessage('error', 'Load Failed', 'Failed to load journal entries. Please refresh.');
      setJournals([]);
    } finally {
      setLoading(false);
    }
  }, [sourceType, from, to]);

  useEffect(() => { fetchJournals(); }, [fetchJournals]);

  const changeTab = (id) => {
    setActiveTab(id);
    setSourceType('');
  };

  const types = TABS.find(t => t.id === activeTab)?.types;
  const q = search.trim().toLowerCase();
  const visible = journals.filter(j =>
    (!types || types.includes(j.sourceType)) &&
    (!q || j.journalNumber?.toLowerCase().includes(q) || j.description?.toLowerCase().includes(q))
  );
  const exportParams = { ...(sourceType ? { sourceType } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) };

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={ReceiptText}
        eyebrow="Finance"
        title="Journals"
        sub="Every posted double-entry, immutable once created."
        note="Corrections are new reversing journals, never edits."
      />

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={changeTab} scrollRef={scrollRef} ariaLabel="Journal sources" />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by journal number or description…"
        selects={[{
          value: sourceType,
          onChange: setSourceType,
          ariaLabel: 'Source type filter',
          options: [{ value: '', label: 'All source types' }, ...(types || SOURCE_TYPES).map(t => ({ value: t, label: t.replace(/_/g, ' ') }))],
        }]}
        rightSlot={
          <button type="button" className="btn btn--outline" onClick={fetchJournals} aria-label="Refresh"><RefreshCw size={14} /></button>
        }
      />

      <div className="ws-toolbar">
        <FormField label="From"><input type="date" value={from} onChange={e => setFrom(e.target.value)} /></FormField>
        <FormField label="To"><input type="date" value={to} onChange={e => setTo(e.target.value)} /></FormField>
        {activeTab === 'all' && <ExportButtons path="/admin/finance/journals" params={exportParams} filename="journals" />}
      </div>

      <div className="ws-stack">
        {loading && journals.length === 0 ? (
          <LoadingState label="Loading journals…" />
        ) : visible.length === 0 ? (
          <EmptyState icon={<ReceiptText size={40} />} title="No journals found" description="Nothing has posted for this filter yet." />
        ) : visible.map(j => (
          <WorkspaceCard
            key={j.id}
            id={`jnl-${j.id}`}
            icon={ReceiptText}
            title={j.journalNumber}
            subtitle={`${fmt(j.lines?.reduce((sum, l) => sum + Number(l.debit), 0))} · ${new Date(j.date).toLocaleDateString('en-ZA')} · ${j.description}`}
            collapsed={!open[j.id]}
            onToggle={() => toggle(j.id)}
            headerRight={<StatusBadge tone={SOURCE_TONE[j.sourceType] || 'neutral'} label={j.sourceType.replace(/_/g, ' ')} />}
          >
            <p className="ws-card-lede">{j.description}</p>
            <DataTable
              caption={`Lines for ${j.journalNumber}`}
              columns={[
                { key: 'account', label: 'Account', render: (a) => `${a.code} ${a.name}` },
                { key: 'debit', label: 'Debit', render: fmt },
                { key: 'credit', label: 'Credit', render: fmt },
                { key: 'memo', label: 'Memo', render: (v) => v || '—' },
              ]}
              data={j.lines}
            />
          </WorkspaceCard>
        ))}
      </div>
    </div>
  );
}

export default Journals;
