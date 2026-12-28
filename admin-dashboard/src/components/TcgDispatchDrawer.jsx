import { useState, useEffect } from 'react';
import { Drawer } from './Drawer';
import { FormField } from './FormField';
import { StatusBadge } from './StatusBadge';
import { EmptyState } from './EmptyState';
import { LoadingState } from './LoadingState';
import { adminOpsApi } from '../services/api';
import { useMessaging } from '../context/MessagingContext';
import { Truck, Package, MapPin, Zap, Download, AlertTriangle, CheckCircle2 } from 'lucide-react';

const SERVICE_LABELS = {
  ECO: 'Economy',
  ONX: 'Overnight Express',
  LOC: 'Local Same Day',
  OVN: 'Overnight',
};

export function TcgDispatchDrawer({ isOpen, order, onClose, onShipped }) {
  const { showMessage } = useMessaging();
  const [step, setStep] = useState('rates');
  const [rates, setRates] = useState([]);
  const [loadingRates, setLoadingRates] = useState(false);
  const [rateError, setRateError] = useState(null);
  const [selectedRate, setSelectedRate] = useState(null);
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [creating, setCreating] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (isOpen && order) {
      setStep('rates');
      setRates([]);
      setRateError(null);
      setSelectedRate(null);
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

      const payload = {
        deliveryAddress: {
          street_address: addr.street || addr.streetAddress || '',
          local_area: addr.suburb || addr.localArea || addr.city || '',
          city: addr.city || '',
          zone: addr.province || '',
          code: addr.postalCode || '',
          country: addr.country || 'ZA',
        },
      };
      const { data } = await adminOpsApi.tcg.getRates(payload);
      setRates(data.rates || []);
      if (data.rates?.length > 0) setSelectedRate(data.rates[0].serviceLevelCode);
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      setRateError(msg);
    } finally {
      setLoadingRates(false);
    }
  };

  const handleCreateShipment = async () => {
    setCreating(true);
    try {
      const { data } = await adminOpsApi.tcg.createShipment({
        orderId: order.id,
        serviceLevelCode: selectedRate || 'ECO',
        specialInstructions: specialInstructions || undefined,
        declaredValue: Number(order.totalAmount) || undefined,
      });
      setResult(data);
      setStep('success');
      showMessage('success', 'Shipment Created', `Tracking: ${data.trackingNumber}`);
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      showMessage('error', 'Shipment Failed', msg);
    } finally {
      setCreating(false);
    }
  };

  const handleDownloadLabel = async () => {
    if (!result?.shipmentId) return;
    try {
      const { data } = await adminOpsApi.tcg.getLabel(result.shipmentId);
      if (data.url) window.open(data.url, '_blank');
      else showMessage('warning', 'No Label', 'Waybill PDF is not available yet.');
    } catch (err) {
      showMessage('error', 'Label Failed', err.response?.data?.error || err.message);
    }
  };

  const fmtMoney = (n) => `R${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
  const orderLabel = order ? `#${order.orderNumber || order.id?.slice(0, 8).toUpperCase()}` : '';

  return (
    <Drawer isOpen={isOpen} onClose={step === 'success' ? onShipped : onClose} title="Ship with The Courier Guy" width={520}>
      {!order ? (
        <EmptyState title="No order selected" />
      ) : step === 'success' && result ? (
        <div className="tcg-dispatch">
          <div className="tcg-success-banner">
            <CheckCircle2 size={32} />
            <div>
              <h3>Shipment created</h3>
              <p>Order {orderLabel} has been dispatched via The Courier Guy.</p>
            </div>
          </div>

          <div className="tcg-result-grid">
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
            {result.rate && (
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
            <button type="button" className="btn btn--primary ws-save-btn" onClick={onShipped}>
              Done
            </button>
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
            <h4>Live shipping rates</h4>
            <button type="button" className="btn btn--sm tcg-refresh-btn" onClick={fetchRates} disabled={loadingRates}>
              Refresh
            </button>
          </div>

          {loadingRates ? (
            <LoadingState label="Fetching rates from The Courier Guy..." />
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
            <EmptyState title="No rates available" description="The Courier Guy returned no rates for this address. Check the shipping address or try again." />
          ) : (
            <div className="tcg-rates">
              {rates.map((rate) => (
                <label
                  key={rate.serviceLevelCode}
                  className={`tcg-rate-option${selectedRate === rate.serviceLevelCode ? ' tcg-rate-option--selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="tcg-service"
                    value={rate.serviceLevelCode}
                    checked={selectedRate === rate.serviceLevelCode}
                    onChange={() => setSelectedRate(rate.serviceLevelCode)}
                  />
                  <div className="tcg-rate-info">
                    <span className="tcg-rate-service">
                      {SERVICE_LABELS[rate.serviceLevelCode] || rate.service}
                    </span>
                    {(rate.minDays != null || rate.maxDays != null) && (
                      <span className="tcg-rate-days">
                        {rate.minDays != null && rate.maxDays != null
                          ? `${rate.minDays}–${rate.maxDays} business days`
                          : rate.maxDays != null
                            ? `up to ${rate.maxDays} days`
                            : `from ${rate.minDays} days`}
                      </span>
                    )}
                  </div>
                  <span className="tcg-rate-price">{fmtMoney(rate.price)}</span>
                </label>
              ))}
            </div>
          )}

          <FormField label="Special delivery instructions" hint="Optional note for the driver.">
            <textarea
              rows={2}
              value={specialInstructions}
              onChange={(e) => setSpecialInstructions(e.target.value)}
              placeholder="e.g. Ring doorbell, leave at reception..."
            />
          </FormField>

          <div className="tcg-actions">
            <button type="button" className="btn btn--sm" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="btn btn--primary ws-save-btn"
              disabled={creating || !selectedRate || loadingRates}
              onClick={handleCreateShipment}
            >
              <Truck size={14} />
              {creating ? 'Creating shipment...' : 'Create shipment'}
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
        .tcg-rate-option--selected {
          border-color: var(--y-base);
          background: var(--bg-elevated, rgba(0,0,0,.2));
        }
        .tcg-rate-option input[type="radio"] {
          accent-color: var(--y-base);
          width: 16px; height: 16px;
          flex-shrink: 0;
        }
        .tcg-rate-info { flex: 1; min-width: 0; }
        .tcg-rate-service { display: block; font-size: .86rem; color: var(--text-primary); font-weight: 500; }
        .tcg-rate-days { display: block; font-size: .74rem; color: var(--text-muted); margin-top: 2px; }
        .tcg-rate-price {
          font-family: var(--f-mono);
          font-size: .9rem;
          color: var(--y-base);
          font-weight: 600;
          flex-shrink: 0;
        }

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
          background: rgba(39,174,96,.1);
          border: 1px solid rgba(39,174,96,.3);
          border-radius: var(--r, 10px);
        }
        .tcg-success-banner svg { color: var(--success, #27ae60); flex-shrink: 0; }
        .tcg-success-banner h3 { margin: 0; font-size: .95rem; color: var(--text-primary); }
        .tcg-success-banner p { margin: 4px 0 0; font-size: .82rem; color: var(--text-secondary); }

        .tcg-result-grid {
          display: grid; grid-template-columns: 1fr; gap: var(--sp-3, 12px);
        }
        @media (min-width: 480px) {
          .tcg-result-grid { grid-template-columns: repeat(2, 1fr); }
        }
        .tcg-result-field {
          padding: var(--sp-3, 12px) var(--sp-4, 16px);
          background: var(--bg-elevated, rgba(0,0,0,.2));
          border: 1px solid var(--border-default);
          border-radius: var(--r, 10px);
        }
        .tcg-result-label { display: block; font-size: .68rem; letter-spacing: .1em; text-transform: uppercase; color: var(--text-muted); font-weight: 600; }
        .tcg-result-value { display: block; font-size: .88rem; color: var(--text-primary); margin-top: 4px; font-weight: 500; }
        .tcg-result-value--mono { font-family: var(--f-mono); }
      `}} />
    </Drawer>
  );
}

export default TcgDispatchDrawer;
