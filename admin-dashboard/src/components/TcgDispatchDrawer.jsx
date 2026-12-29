import { useState, useEffect } from 'react';
import { Drawer } from './Drawer';
import { FormField } from './FormField';
import { EmptyState } from './EmptyState';
import { LoadingState } from './LoadingState';
import { adminOpsApi } from '../services/api';
import { useMessaging } from '../context/MessagingContext';
import { Truck, Package, MapPin, Zap, Download, AlertTriangle, CheckCircle2, Clock, RefreshCw } from 'lucide-react';

// Friendly labels for TCG's terse service codes; any other provider (Bob Go)
// carries its own human service name, used as-is.
const TCG_SERVICE_LABELS = {
  ECO: 'Economy',
  ONX: 'Overnight Express',
  LOC: 'Local Same Day',
  OVN: 'Overnight',
};

function serviceLabel(rate) {
  if (rate.provider === 'TCG') return TCG_SERVICE_LABELS[rate.serviceLevelCode] || rate.service;
  return rate.service;
}

/**
 * Provider-neutral dispatch drawer. Quotes every configured courier (TCG, Bob
 * Go) through /api/admin/shipping, lets the admin compare and pick a provider +
 * service, and books through the selected adapter. TCG is synchronous; a Bob Go
 * booking may come back PENDING (submitted, awaiting carrier confirmation) —
 * the order is not marked shipped and the customer is not emailed until it
 * confirms, which the admin can poll here.
 */
export function DispatchDrawer({ isOpen, order, onClose, onShipped }) {
  const { showMessage } = useMessaging();
  const [step, setStep] = useState('rates');
  const [rates, setRates] = useState([]);
  const [providerStatuses, setProviderStatuses] = useState([]);
  const [loadingRates, setLoadingRates] = useState(false);
  const [rateError, setRateError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [creating, setCreating] = useState(false);
  const [result, setResult] = useState(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (isOpen && order) {
      setStep('rates');
      setRates([]);
      setProviderStatuses([]);
      setRateError(null);
      setSelectedId(null);
      setSpecialInstructions('');
      setResult(null);
      fetchRates();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, order?.id]);

  const fetchRates = async () => {
    if (!order) return;
    setLoadingRates(true);
    setRateError(null);
    try {
      const addr = order.shippingAddress || order.address;
      if (!addr) throw new Error('Order has no shipping address');
      const data = await adminOpsApi.dispatch.getRates(order.id);
      const list = data.rates || [];
      setRates(list);
      setProviderStatuses(data.providers || []);
      // Default to the cheapest bookable rate (list is already price-ascending).
      const firstBookable = list.find((r) => r.bookable);
      if (firstBookable) setSelectedId(firstBookable.id);
    } catch (err) {
      setRateError(err.response?.data?.error || err.message);
    } finally {
      setLoadingRates(false);
    }
  };

  const selectedRate = rates.find((r) => r.id === selectedId) || null;

  const handleCreateShipment = async () => {
    if (!selectedRate) return;
    setCreating(true);
    try {
      const data = await adminOpsApi.dispatch.createShipment({
        orderId: order.id,
        provider: selectedRate.provider,
        serviceLevelCode: selectedRate.serviceLevelCode || undefined,
        providerSlug: selectedRate.providerSlug || undefined,
        rateId: selectedRate.rateId || undefined,
        specialInstructions: specialInstructions || undefined,
        declaredValue: Number(order.totalAmount) || undefined,
      });
      setResult(data);
      setStep(data.confirmed ? 'success' : data.bookingState === 'FAILED' ? 'failed' : 'pending');
      if (data.confirmed) {
        showMessage('success', 'Shipment Created', `Tracking: ${data.trackingNumber}`);
      } else if (data.bookingState === 'FAILED') {
        showMessage('error', 'Booking Failed', data.message);
      } else {
        showMessage('info', 'Booking Submitted', 'Awaiting carrier confirmation.');
      }
    } catch (err) {
      showMessage('error', 'Shipment Failed', err.response?.data?.error || err.message);
    } finally {
      setCreating(false);
    }
  };

  const handleCheckStatus = async () => {
    setChecking(true);
    try {
      const data = await adminOpsApi.dispatch.refreshStatus(order.id);
      if (data.confirmed) {
        setResult((r) => ({ ...r, confirmed: true, bookingState: 'CONFIRMED' }));
        setStep('success');
        showMessage('success', 'Shipment Confirmed', 'The carrier accepted the booking.');
      } else if (data.failed) {
        setStep('failed');
        showMessage('error', 'Booking Failed', 'The carrier did not accept the shipment.');
      } else {
        showMessage('info', 'Still Pending', 'The carrier has not confirmed yet — check again shortly.');
      }
    } catch (err) {
      showMessage('error', 'Status Check Failed', err.response?.data?.error || err.message);
    } finally {
      setChecking(false);
    }
  };

  const handleDownloadLabel = async () => {
    try {
      const data = await adminOpsApi.dispatch.getLabel(order.id);
      if (data.url) window.open(data.url, '_blank');
      else showMessage('warning', 'No Label', data.queued ? 'Waybill is still being generated — try again shortly.' : 'Waybill PDF is not available yet.');
    } catch (err) {
      showMessage('error', 'Label Failed', err.response?.data?.error || err.message);
    }
  };

  const fmtMoney = (n) => `R${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
  const orderLabel = order ? `#${order.orderNumber || order.id?.slice(0, 8).toUpperCase()}` : '';

  const daysText = (rate) => {
    if (rate.minDays != null && rate.maxDays != null) return `${rate.minDays}–${rate.maxDays} business days`;
    if (rate.maxDays != null) return `up to ${rate.maxDays} days`;
    if (rate.minDays != null) return `from ${rate.minDays} days`;
    return null;
  };

  // Group rates by provider for a labelled comparison.
  const grouped = rates.reduce((acc, r) => {
    (acc[r.provider] = acc[r.provider] || { name: r.providerName, items: [] }).items.push(r);
    return acc;
  }, {});
  const failedProviders = providerStatuses.filter((p) => !p.ok);

  const closeAction = step === 'success' ? onShipped : onClose;

  return (
    <Drawer isOpen={isOpen} onClose={closeAction} title="Ship order" width={540}>
      {!order ? (
        <EmptyState title="No order selected" />
      ) : step === 'success' && result ? (
        <div className="tcg-dispatch">
          <div className="tcg-success-banner">
            <CheckCircle2 size={32} />
            <div>
              <h3>Shipment confirmed</h3>
              <p>Order {orderLabel} dispatched via {result.providerName}.</p>
            </div>
          </div>
          <div className="tcg-result-grid">
            <div className="tcg-result-field">
              <span className="tcg-result-label">Courier</span>
              <span className="tcg-result-value">{result.providerName}</span>
            </div>
            <div className="tcg-result-field">
              <span className="tcg-result-label">Tracking number</span>
              <span className="tcg-result-value tcg-result-value--mono">{result.trackingNumber}</span>
            </div>
            {result.estimatedDeliveryFrom && (
              <div className="tcg-result-field">
                <span className="tcg-result-label">Estimated delivery</span>
                <span className="tcg-result-value">
                  {new Date(result.estimatedDeliveryFrom).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })}
                  {result.estimatedDeliveryTo && ` – ${new Date(result.estimatedDeliveryTo).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })}`}
                </span>
              </div>
            )}
            {result.rate != null && (
              <div className="tcg-result-field">
                <span className="tcg-result-label">Shipping charge</span>
                <span className="tcg-result-value">{fmtMoney(result.rate)}</span>
              </div>
            )}
          </div>
          <div className="tcg-actions">
            <button type="button" className="btn btn--sm" onClick={handleDownloadLabel}>
              <Download size={14} /> Download waybill
            </button>
            <button type="button" className="btn btn--primary ws-save-btn" onClick={onShipped}>Done</button>
          </div>
        </div>
      ) : step === 'pending' && result ? (
        <div className="tcg-dispatch">
          <div className="tcg-pending-banner">
            <Clock size={30} />
            <div>
              <h3>Booking submitted</h3>
              <p>{result.providerName} is confirming with the carrier. The order stays unshipped and the customer is not emailed until it is confirmed.</p>
            </div>
          </div>
          <div className="tcg-result-grid">
            <div className="tcg-result-field">
              <span className="tcg-result-label">Courier</span>
              <span className="tcg-result-value">{result.providerName}</span>
            </div>
            {result.trackingNumber && (
              <div className="tcg-result-field">
                <span className="tcg-result-label">Reference</span>
                <span className="tcg-result-value tcg-result-value--mono">{result.trackingNumber}</span>
              </div>
            )}
          </div>
          <div className="tcg-actions">
            <button type="button" className="btn btn--sm" onClick={onClose}>Close</button>
            <button type="button" className="btn btn--primary ws-save-btn" disabled={checking} onClick={handleCheckStatus}>
              <RefreshCw size={14} /> {checking ? 'Checking…' : 'Check booking status'}
            </button>
          </div>
        </div>
      ) : step === 'failed' && result ? (
        <div className="tcg-dispatch">
          <div className="tcg-error">
            <AlertTriangle size={18} />
            <div>
              <strong>Booking not confirmed</strong>
              <p>{result.message || 'The provider could not confirm the booking. No shipment was created.'}</p>
              <button type="button" className="btn btn--sm" onClick={() => { setResult(null); setStep('rates'); fetchRates(); }}>Try again</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="tcg-dispatch">
          <div className="tcg-order-summary">
            <Package size={16} />
            <div>
              <strong>Order {orderLabel}</strong>
              <span className="tcg-order-meta">
                {order.customer?.name || 'Guest'} · {fmtMoney(order.totalAmount)}
                {order.items && ` · ${order.items.length} item${order.items.length === 1 ? '' : 's'}`}
              </span>
            </div>
          </div>

          {order.shippingAddress && (
            <div className="tcg-address-card">
              <MapPin size={14} />
              <div>
                <span className="tcg-address-label">Ship to</span>
                <span className="tcg-address-value">
                  {[order.shippingAddress.street, order.shippingAddress.city, order.shippingAddress.province, order.shippingAddress.postalCode].filter(Boolean).join(', ')}
                </span>
              </div>
            </div>
          )}

          <div className="tcg-section-header">
            <Zap size={14} />
            <h4>Compare live rates</h4>
            <button type="button" className="btn btn--sm tcg-refresh-btn" onClick={fetchRates} disabled={loadingRates}>Refresh</button>
          </div>

          {loadingRates ? (
            <LoadingState label="Fetching rates from couriers…" />
          ) : rateError ? (
            <div className="tcg-error">
              <AlertTriangle size={16} />
              <div>
                <strong>Rate lookup failed</strong>
                <p>{rateError}</p>
                <button type="button" className="btn btn--sm" onClick={fetchRates}>Retry</button>
              </div>
            </div>
          ) : rates.length === 0 ? (
            <EmptyState title="No rates available" description="No configured courier returned a rate for this address. Check the shipping address, or configure a courier under Shipping → Integrations." />
          ) : (
            <div className="tcg-provider-groups">
              {Object.entries(grouped).map(([code, group]) => (
                <div key={code} className="tcg-provider-group">
                  <div className="tcg-provider-head">
                    <span className="tcg-provider-badge">{group.name}</span>
                  </div>
                  <div className="tcg-rates">
                    {group.items.map((rate) => (
                      <label
                        key={rate.id}
                        className={`tcg-rate-option${selectedId === rate.id ? ' tcg-rate-option--selected' : ''}${rate.bookable ? '' : ' tcg-rate-option--disabled'}`}
                      >
                        <input
                          type="radio"
                          name="dispatch-service"
                          value={rate.id}
                          checked={selectedId === rate.id}
                          disabled={!rate.bookable}
                          onChange={() => setSelectedId(rate.id)}
                        />
                        <div className="tcg-rate-info">
                          <span className="tcg-rate-service">{serviceLabel(rate)}</span>
                          {rate.carrier && rate.carrier !== group.name && (
                            <span className="tcg-rate-carrier">via {rate.carrier}</span>
                          )}
                          {daysText(rate) && <span className="tcg-rate-days">{daysText(rate)}</span>}
                          {rate.warning && <span className="tcg-rate-warning">{rate.warning}</span>}
                        </div>
                        <span className="tcg-rate-price">{rate.bookable ? fmtMoney(rate.price) : '—'}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {failedProviders.length > 0 && !loadingRates && (
            <div className="tcg-provider-notes">
              {failedProviders.map((p) => (
                <div key={p.code} className="tcg-provider-note">
                  <AlertTriangle size={13} />
                  <span><strong>{p.name}:</strong> {p.configured ? p.error : 'not configured'}</span>
                </div>
              ))}
            </div>
          )}

          <FormField label="Special delivery instructions" hint="Optional note for the driver.">
            <textarea
              rows={2}
              value={specialInstructions}
              onChange={(e) => setSpecialInstructions(e.target.value)}
              placeholder="e.g. Ring doorbell, leave at reception…"
            />
          </FormField>

          {selectedRate && (
            <div className="tcg-selected-summary">
              Ship with <strong>{selectedRate.providerName}</strong> · {serviceLabel(selectedRate)} · <strong>{fmtMoney(selectedRate.price)}</strong>
            </div>
          )}

          <div className="tcg-actions">
            <button type="button" className="btn btn--sm" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="btn btn--primary ws-save-btn"
              disabled={creating || !selectedRate || loadingRates}
              onClick={handleCreateShipment}
            >
              <Truck size={14} />
              {creating ? 'Creating shipment…' : 'Create shipment'}
            </button>
          </div>
        </div>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .tcg-dispatch { display: flex; flex-direction: column; gap: var(--sp-4, 16px); }

        .tcg-order-summary {
          display: flex; align-items: flex-start; gap: var(--sp-3, 12px);
          padding: var(--sp-3, 12px) var(--sp-4, 16px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
          border: 1px solid var(--border-default);
          border-radius: var(--r, 10px);
        }
        .tcg-order-summary svg { color: var(--y-base); flex-shrink: 0; margin-top: 2px; }
        .tcg-order-summary strong { display: block; font-size: .88rem; color: var(--text-primary); }
        .tcg-order-meta { display: block; font-size: .78rem; color: var(--text-muted); margin-top: 2px; }

        .tcg-address-card {
          display: flex; align-items: flex-start; gap: var(--sp-3, 12px);
          padding: var(--sp-3, 12px) var(--sp-4, 16px);
          background: var(--bg-surface);
          border: 1px solid var(--border-low);
          border-radius: var(--r, 10px);
        }
        .tcg-address-card svg { color: var(--text-muted); flex-shrink: 0; margin-top: 2px; }
        .tcg-address-label { display: block; font-size: .68rem; letter-spacing: .1em; text-transform: uppercase; color: var(--text-muted); font-weight: 600; }
        .tcg-address-value { display: block; font-size: .84rem; color: var(--text-secondary); margin-top: 2px; }

        .tcg-section-header {
          display: flex; align-items: center; gap: var(--sp-2, 8px);
          padding-top: var(--sp-2, 8px);
        }
        .tcg-section-header svg { color: var(--y-base); }
        .tcg-section-header h4 { margin: 0; font-size: .82rem; color: var(--text-primary); flex: 1; }
        .tcg-refresh-btn { font-size: .72rem; }

        .tcg-provider-groups { display: flex; flex-direction: column; gap: var(--sp-4, 16px); }
        .tcg-provider-group { display: flex; flex-direction: column; gap: var(--sp-2, 8px); }
        .tcg-provider-head { display: flex; align-items: center; }
        .tcg-provider-badge {
          font-size: .66rem; letter-spacing: .12em; text-transform: uppercase; font-weight: 700;
          color: var(--y-base);
          padding: 3px 10px;
          border: 1px solid var(--y-base); border-radius: 999px;
        }

        .tcg-rates { display: flex; flex-direction: column; gap: var(--sp-2, 8px); }
        .tcg-rate-option {
          display: flex; align-items: center; gap: var(--sp-3, 12px);
          padding: var(--sp-3, 12px) var(--sp-4, 16px);
          border: 1px solid var(--border-default);
          border-radius: var(--r, 10px);
          cursor: pointer;
          transition: border-color var(--t-fast, .15s) ease, background var(--t-fast, .15s) ease;
        }
        .tcg-rate-option:hover { border-color: var(--y-base); }
        .tcg-rate-option--selected { border-color: var(--y-base); background: var(--bg-elevated, rgba(0,0,0,.2)); }
        .tcg-rate-option--disabled { opacity: .5; cursor: not-allowed; }
        .tcg-rate-option--disabled:hover { border-color: var(--border-default); }
        .tcg-rate-option input[type="radio"] { accent-color: var(--y-base); width: 16px; height: 16px; flex-shrink: 0; }
        .tcg-rate-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
        .tcg-rate-service { font-size: .86rem; color: var(--text-primary); font-weight: 500; }
        .tcg-rate-carrier { font-size: .72rem; color: var(--text-secondary); }
        .tcg-rate-days { font-size: .74rem; color: var(--text-muted); }
        .tcg-rate-warning { font-size: .72rem; color: var(--warning, #d08700); }
        .tcg-rate-price { font-family: var(--f-mono); font-size: .9rem; color: var(--y-base); font-weight: 600; flex-shrink: 0; }

        .tcg-provider-notes { display: flex; flex-direction: column; gap: 6px; }
        .tcg-provider-note {
          display: flex; align-items: center; gap: 8px;
          font-size: .76rem; color: var(--text-muted);
          padding: 8px 12px; border: 1px dashed var(--border-default); border-radius: 8px;
        }
        .tcg-provider-note svg { color: var(--warning, #d08700); flex-shrink: 0; }
        .tcg-provider-note strong { color: var(--text-secondary); }

        .tcg-selected-summary {
          font-size: .8rem; color: var(--text-secondary);
          padding: var(--sp-3, 12px) var(--sp-4, 16px);
          background: var(--bg-surface); border: 1px solid var(--border-low); border-radius: var(--r, 10px);
        }
        .tcg-selected-summary strong { color: var(--text-primary); }

        .tcg-error {
          display: flex; align-items: flex-start; gap: var(--sp-3, 12px);
          padding: var(--sp-4, 16px);
          border: 1px solid var(--error, #c0392b);
          border-radius: var(--r, 10px);
          background: rgba(192,57,43,.08);
        }
        .tcg-error svg { color: var(--error, #c0392b); flex-shrink: 0; margin-top: 2px; }
        .tcg-error strong { display: block; font-size: .86rem; color: var(--text-primary); }
        .tcg-error p { font-size: .8rem; color: var(--text-muted); margin: 4px 0 8px; }

        .tcg-actions {
          display: flex; gap: var(--sp-3, 12px); justify-content: flex-end;
          padding-top: var(--sp-3, 12px);
          border-top: 1px solid var(--border-low);
        }

        .tcg-success-banner {
          display: flex; align-items: center; gap: var(--sp-4, 16px);
          padding: var(--sp-4, 16px) var(--sp-5, 20px);
          background: rgba(39,174,96,.1); border: 1px solid rgba(39,174,96,.3); border-radius: var(--r, 10px);
        }
        .tcg-success-banner svg { color: var(--success, #27ae60); flex-shrink: 0; }
        .tcg-success-banner h3 { margin: 0; font-size: .95rem; color: var(--text-primary); }
        .tcg-success-banner p { margin: 4px 0 0; font-size: .82rem; color: var(--text-secondary); }

        .tcg-pending-banner {
          display: flex; align-items: center; gap: var(--sp-4, 16px);
          padding: var(--sp-4, 16px) var(--sp-5, 20px);
          background: rgba(208,135,0,.1); border: 1px solid rgba(208,135,0,.3); border-radius: var(--r, 10px);
        }
        .tcg-pending-banner svg { color: var(--warning, #d08700); flex-shrink: 0; }
        .tcg-pending-banner h3 { margin: 0; font-size: .95rem; color: var(--text-primary); }
        .tcg-pending-banner p { margin: 4px 0 0; font-size: .8rem; color: var(--text-secondary); }

        .tcg-result-grid { display: grid; grid-template-columns: 1fr; gap: var(--sp-3, 12px); }
        @media (min-width: 480px) { .tcg-result-grid { grid-template-columns: repeat(2, 1fr); } }
        .tcg-result-field {
          padding: var(--sp-3, 12px) var(--sp-4, 16px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
          border: 1px solid var(--border-default); border-radius: var(--r, 10px);
        }
        .tcg-result-label { display: block; font-size: .68rem; letter-spacing: .1em; text-transform: uppercase; color: var(--text-muted); font-weight: 600; }
        .tcg-result-value { display: block; font-size: .88rem; color: var(--text-primary); margin-top: 4px; font-weight: 500; }
        .tcg-result-value--mono { font-family: var(--f-mono); }
      `}} />
    </Drawer>
  );
}

// Backward-compatible alias — the Orders page imports this name.
export const TcgDispatchDrawer = DispatchDrawer;

export default DispatchDrawer;
