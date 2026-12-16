import { useEffect, useState } from 'react';
import { quotesApi } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';
import { LoadingState } from '../components/LoadingState';
import { EmptyState } from '../components/EmptyState';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceFields } from '../components/WorkspaceFields';
import { useHashTab } from '../hooks/useHashTab';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useMessaging } from '../context/MessagingContext';
import { FileText, CheckCircle, ArrowRight, Download, RefreshCw, X, Clock, Archive } from 'lucide-react';

const STATUS_TONE = {
  approved: 'success',
  converted: 'success',
  rejected: 'error',
  expired: 'warning',
  sent: 'info',
  draft: 'neutral',
};

const TABS = [
  { id: 'all', label: 'All quotes', icon: FileText },
  { id: 'open', label: 'Open', icon: Clock, statuses: ['draft', 'sent'] },
  { id: 'approved', label: 'Approved', icon: CheckCircle, statuses: ['approved'] },
  { id: 'closed', label: 'Closed', icon: Archive, statuses: ['converted', 'rejected', 'expired'] },
];

const titleCase = (v) => v.charAt(0).toUpperCase() + v.slice(1);

export function Quotes() {
  const { showMessage } = useMessaging();
  const [quotes, setQuotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');
  const [convertTarget, setConvertTarget] = useState(null);
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen(prev => ({ ...prev, [id]: !prev[id] }));

  useEffect(() => {
    fetchQuotes();
  }, []);

  async function fetchQuotes() {
    try {
      const data = await quotesApi.list();
      setQuotes(data);
    } catch (err) {
      console.error('Failed to fetch quotes:', err);
      showMessage('error', 'Load Failed', 'Failed to load quotes. Please refresh.');
    } finally {
      setLoading(false);
    }
  }

  const handleStatusUpdate = async (id, status) => {
     setSubmitting(true);
     try {
       await quotesApi.updateStatus(id, status);
       showMessage('success', 'Quote Updated', `Status set to ${status}.`);
       fetchQuotes();
     } catch (err) {
       showMessage('error', 'Status Update Failed', err.message);
     } finally {
       setSubmitting(false);
     }
  };

  const handleConvert = async (id) => {
     setSubmitting(true);
     try {
       await quotesApi.convert(id);
       showMessage('success', 'Quote Converted', 'The quote is now a paid order.');
       setConvertTarget(null);
       fetchQuotes();
     } catch (err) {
       showMessage('error', 'Conversion Failed', err.message);
     } finally {
       setSubmitting(false);
     }
  };

  const q = search.trim().toLowerCase();
  const statuses = TABS.find(t => t.id === activeTab)?.statuses;
  const visible = quotes.filter(quote =>
    (!statuses || statuses.includes(quote.status)) &&
    (!q || [quote.quoteNumber, quote.customer?.name, quote.customer?.email].some(v => v?.toLowerCase().includes(q)))
  );

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={FileText}
        eyebrow="Finance"
        title="Quotes"
        sub="Manage B2B fragrance negotiations and professional fulfilment pipelines."
        note="Approve a draft, then convert it into a paid order."
      />

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Quotes" />

      <FilterBar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search by quote number or customer…"
        rightSlot={
          <button type="button" className="btn btn--outline" onClick={fetchQuotes} aria-label="Refresh"><RefreshCw size={14} /></button>
        }
      />

      <div className="ws-stack">
        {loading ? (
          <LoadingState label="Loading quotes…" />
        ) : visible.length === 0 ? (
          <EmptyState icon={<FileText size={40} />} title={quotes.length ? 'No quotes in this view' : 'No professional quotes yet'} description={quotes.length ? 'Try another tab or search term.' : 'B2B fragrance negotiations will appear here.'} />
        ) : visible.map(quote => {
          const past = new Date(quote.expiryDate) < new Date();
          const closed = ['converted', 'rejected'].includes(quote.status);
          return (
            <WorkspaceCard
              key={quote.id}
              id={`quote-${quote.id}`}
              icon={FileText}
              title={quote.quoteNumber}
              subtitle={`${quote.customer?.name || 'Valued Partner'} · R${Number(quote.totalAmount).toLocaleString()}`}
              collapsed={!open[quote.id]}
              onToggle={() => toggle(quote.id)}
              headerRight={<StatusBadge tone={STATUS_TONE[quote.status] || 'neutral'} label={titleCase(quote.status)} />}
              footer={(!closed || quote.pdfUrl) && (
                <>
                  {!closed && (
                    <button type="button" className="btn btn--danger" onClick={() => handleStatusUpdate(quote.id, 'rejected')} disabled={submitting}>
                      <X size={14} /> Reject
                    </button>
                  )}
                  {quote.pdfUrl && (
                    <a href={`/quotes/${quote.pdfUrl}`} target="_blank" rel="noreferrer" className="btn btn--outline">
                      <Download size={14} /> Download PDF
                    </a>
                  )}
                  {quote.status === 'draft' && (
                    <button type="button" className="btn btn--primary" onClick={() => handleStatusUpdate(quote.id, 'approved')} disabled={submitting}>
                      <CheckCircle size={14} /> Approve
                    </button>
                  )}
                  {quote.status === 'approved' && (
                    <button type="button" className="btn btn--primary" onClick={() => setConvertTarget(quote)} disabled={submitting}>
                      <ArrowRight size={14} /> Convert to order
                    </button>
                  )}
                </>
              )}
            >
              <WorkspaceFields items={[
                { label: 'Customer', value: quote.customer?.name || 'Valued Partner' },
                { label: 'Email', value: quote.customer?.email || '—' },
                { label: 'Value', value: `R${Number(quote.totalAmount).toLocaleString()}`, mono: true },
                { label: 'Expires', value: `${new Date(quote.expiryDate).toLocaleDateString('en-ZA')}${past ? ' (past)' : ''}` },
              ]} />
            </WorkspaceCard>
          );
        })}
      </div>

      <ConfirmDelete
        isOpen={!!convertTarget}
        title={`Convert ${convertTarget?.quoteNumber || 'quote'}?`}
        body={<p>This turns the approved quote into a paid order, syncs inventory and generates fulfilment signals.</p>}
        confirmLabel="Convert to order"
        destructive={false}
        busy={submitting}
        onCancel={() => setConvertTarget(null)}
        onConfirm={() => handleConvert(convertTarget.id)}
      />
    </div>
  );
}
