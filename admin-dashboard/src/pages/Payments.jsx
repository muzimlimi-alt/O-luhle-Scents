import { useState, useEffect, useCallback } from 'react';
import { paymentsApi } from '../services/api';
import { StatusBadge } from '../components/StatusBadge';
import { EmptyState } from '../components/EmptyState';
import { LoadingState } from '../components/LoadingState';
import { Modal } from '../components/Modal';
import { FormField } from '../components/FormField';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { WorkspaceCard } from '../components/WorkspaceCard';
import { WorkspaceFields } from '../components/WorkspaceFields';
import { useHashTab } from '../hooks/useHashTab';
import { FilterBar } from '../components/FilterBar';
import { ConfirmDelete } from '../components/ConfirmDelete';
import { useMessaging } from '../context/MessagingContext';
import { Wallet, Hourglass, HandCoins, CreditCard, Eye, Check, X, ExternalLink, RefreshCw } from 'lucide-react';
import { DateTime } from 'luxon';

const EFT_QUEUE_STATUSES = 'PENDING_PROOF,PROOF_UPLOADED';

const TABS = [
  { id: 'all', label: 'All payments', icon: Wallet },
  { id: 'verification', label: 'Awaiting verification', icon: Hourglass },
];

const METHOD_LABELS = {
  PayFast: 'PayFast',
  manual_eft: 'Manual EFT',
  manual_cash: 'Cash',
  manual_card: 'Card',
};

const EFT_STATUS_TONE = {
  PENDING_PROOF: 'neutral',
  PROOF_UPLOADED: 'warning',
  VERIFIED: 'success',
  REJECTED: 'error',
};

function statusBadgeFor(payment) {
  if (payment.paymentMethod === 'manual_eft' && payment.eftVerificationStatus) {
    const label = payment.eftVerificationStatus.replace('_', ' ');
    return <StatusBadge tone={EFT_STATUS_TONE[payment.eftVerificationStatus] || 'neutral'} label={label} />;
  }
  return <StatusBadge tone="success" label="Verified" />;
}

export default function Payments() {
  const { showMessage } = useMessaging();
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [verifyTarget, setVerifyTarget] = useState(null);
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);
  const [open, setOpen] = useState({});
  const toggle = (id) => setOpen(prev => ({ ...prev, [id]: !prev[id] }));
  const showQueueOnly = activeTab === 'verification';
  const [proofPayment, setProofPayment] = useState(null);
  const [proofObjectUrl, setProofObjectUrl] = useState(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [rejectPayment, setRejectPaymentTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const fetchPayments = useCallback(async () => {
    setLoading(true);
    try {
      const data = await paymentsApi.list(showQueueOnly ? EFT_QUEUE_STATUSES : undefined);
      setPayments(data);
    } catch (err) {
      console.error('Failed to fetch payments:', err);
      showMessage('error', 'Load Failed', 'Failed to load payments. Please refresh.');
    } finally {
      setLoading(false);
    }
  }, [showQueueOnly]);

  useEffect(() => { fetchPayments(); }, [fetchPayments]);

  const filteredPayments = payments.filter(p =>
    (p.transactionReference?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.order?.customer?.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.order?.orderNumber?.toLowerCase().includes(searchTerm.toLowerCase())) &&
    (!methodFilter || p.paymentMethod === methodFilter)
  );

  const handleViewProof = async (payment) => {
    setProofPayment(payment);
    setProofLoading(true);
    try {
      const token = localStorage.getItem('toca_admin_token');
      const response = await fetch(paymentsApi.proofUrl(payment.id), { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error('Failed to load proof of payment');
      const blob = await response.blob();
      setProofObjectUrl(URL.createObjectURL(blob));
    } catch (err) {
      showMessage('error', 'Load Failed', err.message);
      setProofPayment(null);
    } finally {
      setProofLoading(false);
    }
  };

  const closeProofViewer = () => {
    if (proofObjectUrl) URL.revokeObjectURL(proofObjectUrl);
    setProofObjectUrl(null);
    setProofPayment(null);
  };

  const handleVerify = async () => {
    const payment = verifyTarget;
    setSubmitting(true);
    try {
      await paymentsApi.verify(payment.id);
      showMessage('success', 'Payment Verified', `Order ${payment.order?.orderNumber} has been marked as paid.`);
      setVerifyTarget(null);
      fetchPayments();
    } catch (err) {
      showMessage('error', 'Verification Failed', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReject = async (e) => {
    e.preventDefault();
    if (!rejectReason.trim()) return;
    setSubmitting(true);
    try {
      await paymentsApi.reject(rejectPayment.id, rejectReason.trim());
      showMessage('success', 'Payment Rejected', 'The customer has been notified to upload a new proof of payment.');
      setRejectPaymentTarget(null);
      setRejectReason('');
      fetchPayments();
    } catch (err) {
      showMessage('error', 'Rejection Failed', err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const isPdf = proofPayment?.proofMimeType === 'application/pdf';

  const refOf = (p) => p.order?.orderNumber || p.orderId?.split('-')[0]?.toUpperCase();

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={Wallet}
        eyebrow="Finance"
        title="Payments"
        sub="Every payment across PayFast and Manual EFT, and the EFT verification queue."
        note="Verifying an EFT marks its order as paid."
      />

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Payments" />

      <FilterBar
        search={searchTerm}
        onSearchChange={setSearchTerm}
        placeholder="Search by reference, order or customer…"
        selects={[{
          value: methodFilter,
          onChange: setMethodFilter,
          ariaLabel: 'Payment method filter',
          options: [{ value: '', label: 'All methods' }, ...Object.entries(METHOD_LABELS).map(([value, label]) => ({ value, label }))],
        }]}
        rightSlot={
          <button type="button" className="btn btn--outline" onClick={fetchPayments} aria-label="Refresh"><RefreshCw size={14} /></button>
        }
      />

      <div className="ws-stack">
        {loading ? (
          <LoadingState label="Loading payments…" />
        ) : filteredPayments.length === 0 ? (
          <EmptyState icon={<HandCoins size={40} />} title="No payments found" description={showQueueOnly ? 'No EFT payments are waiting for verification.' : 'Successful transactions will appear here.'} />
        ) : filteredPayments.map(p => {
          const isEft = p.paymentMethod === 'manual_eft';
          const inQueue = isEft && ['PENDING_PROOF', 'PROOF_UPLOADED'].includes(p.eftVerificationStatus);
          const noProof = p.eftVerificationStatus === 'PENDING_PROOF';
          return (
            <WorkspaceCard
              key={p.id}
              id={`pay-${p.id}`}
              icon={CreditCard}
              title={p.transactionReference || p.order?.orderNumber || '—'}
              subtitle={`R${Number(p.amount).toLocaleString()} · ${p.order?.customer?.name || 'Private Client'} · ${METHOD_LABELS[p.paymentMethod] || p.paymentMethod}`}
              collapsed={!open[p.id]}
              onToggle={() => toggle(p.id)}
              headerRight={statusBadgeFor(p)}
              footer={isEft && (p.proofOfPaymentUrl || inQueue) && (
                <>
                  {p.proofOfPaymentUrl && (
                    <button type="button" className="btn btn--outline" onClick={() => handleViewProof(p)}><Eye size={14} /> View proof</button>
                  )}
                  {inQueue && (
                    <>
                      <button type="button" className="btn btn--danger" disabled={submitting} onClick={() => setRejectPaymentTarget(p)}><X size={14} /> Reject</button>
                      <button type="button" className="btn btn--primary" disabled={submitting || noProof} title={noProof ? 'No proof uploaded yet' : undefined} onClick={() => setVerifyTarget(p)}>
                        <Check size={14} /> Verify
                      </button>
                    </>
                  )}
                </>
              )}
            >
              <WorkspaceFields items={[
                { label: 'Customer', value: p.order?.customer?.name || 'Private Client' },
                { label: 'Order', value: `#${refOf(p)}`, mono: true },
                { label: 'Amount', value: `R${Number(p.amount).toLocaleString()}`, mono: true },
                { label: 'Method', value: METHOD_LABELS[p.paymentMethod] || p.paymentMethod },
                { label: 'Paid at', value: p.paidAt ? DateTime.fromISO(p.paidAt).toFormat('dd LLL yyyy, HH:mm') : '—' },
              ]} />
            </WorkspaceCard>
          );
        })}
      </div>

      <ConfirmDelete
        isOpen={!!verifyTarget}
        title="Verify EFT payment?"
        body={verifyTarget && <p>R{Number(verifyTarget.amount).toLocaleString()} for order #{refOf(verifyTarget)}. This marks the order as paid.</p>}
        confirmLabel="Verify payment"
        destructive={false}
        busy={submitting}
        onCancel={() => setVerifyTarget(null)}
        onConfirm={handleVerify}
      />

      <Modal isOpen={!!proofPayment} onClose={closeProofViewer} title="Proof of Payment" maxWidth={640}>
        {proofLoading ? (
          <LoadingState label="Loading proof of payment..." />
        ) : proofObjectUrl ? (
          isPdf ? (
            <div className="proof-pdf-link">
              <a href={proofObjectUrl} target="_blank" rel="noopener noreferrer" className="btn btn--primary">
                <ExternalLink size={16} /> Open PDF in new tab
              </a>
            </div>
          ) : (
            <img src={proofObjectUrl} alt="Proof of payment" className="proof-image" />
          )
        ) : null}
        {!proofLoading && proofPayment?.eftVerificationStatus === 'PROOF_UPLOADED' && (
          <div className="ws-form-actions">
            <button
              className="btn btn--outline btn--sm"
              disabled={submitting}
              onClick={() => { const p = proofPayment; closeProofViewer(); setRejectPaymentTarget(p); }}
            >
              <X size={14} /> Reject
            </button>
            <button
              className="btn btn--primary btn--sm"
              disabled={submitting}
              onClick={() => { const p = proofPayment; closeProofViewer(); setVerifyTarget(p); }}
            >
              <Check size={14} /> Verify Payment
            </button>
          </div>
        )}
      </Modal>

      <Modal isOpen={!!rejectPayment} onClose={() => setRejectPaymentTarget(null)} title="Reject Payment" maxWidth={480}>
        <form onSubmit={handleReject} className="admin-form">
          <p className="reject-context">
            Order #{rejectPayment?.order?.orderNumber} — the customer will be emailed to upload a new proof of payment.
          </p>
          <FormField label="Reason" required>
            <textarea rows={3} value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder="e.g. Amount doesn't match the order total" required />
          </FormField>
          <div className="ws-form-actions">
            <button type="button" className="btn" onClick={() => setRejectPaymentTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={submitting}>
              {submitting ? 'Rejecting...' : 'Reject Payment'}
            </button>
          </div>
        </form>
      </Modal>

      <style dangerouslySetInnerHTML={{ __html: `
        .proof-image { width: 100%; border-radius: var(--r); border: 1px solid var(--border-default); }
        .proof-pdf-link { text-align: center; padding: var(--sp-6) 0; }
        .reject-context { font-size: 0.82rem; color: var(--text-muted); margin: 0 0 var(--sp-4); }
      `}} />
    </div>
  );
}
