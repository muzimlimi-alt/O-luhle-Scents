import { useState, useEffect } from 'react';
import { Link2, Unlink, AlertTriangle, Info as InfoIcon, Tags, Megaphone, ExternalLink, Loader2 } from 'lucide-react';

function StatusDot({ status }) {
  const colors = {
    ACTIVE: '#22c55e', active: '#22c55e',
    SCHEDULED: '#3b82f6', scheduled: '#3b82f6',
    DRAFT: '#9ca3af', draft: '#9ca3af',
    PAUSED: '#eab308', paused: '#eab308',
    EXPIRED: '#ef4444', expired: '#ef4444',
    ARCHIVED: '#6b7280', archived: '#6b7280',
    live: '#22c55e', ended: '#ef4444',
  };
  return (
    <span
      style={{
        width: 8, height: 8, borderRadius: '50%', flexShrink: 0,
        background: colors[status] || '#9ca3af',
        display: 'inline-block',
      }}
      aria-label={status}
    />
  );
}

function discountLabel(p) {
  if (p.discountType === 'PERCENTAGE') return `${Number(p.discountValue)}% off`;
  return `R${Number(p.discountValue).toFixed(2)} off`;
}

export function LinkedPromotions({ promotions = [], onUnlink, onNavigate }) {
  if (!promotions.length) return null;
  return (
    <div className="mc-linked">
      <div className="mc-linked__head">
        <Tags size={14} />
        <span>Linked Promotions ({promotions.length})</span>
      </div>
      {promotions.map(p => (
        <div key={p.id} className="mc-linked__item">
          <StatusDot status={p.status} />
          <div className="mc-linked__info">
            <span className="mc-linked__name">{p.name}</span>
            <span className="mc-linked__detail">
              {discountLabel(p)}
              {p.code ? ` · Code: ${p.code}` : ' · Auto-applies'}
            </span>
          </div>
          <div className="mc-linked__actions">
            {onNavigate && (
              <button type="button" className="btn btn--ghost btn--xs" onClick={() => onNavigate(p)} title="Open promotion">
                <ExternalLink size={12} />
              </button>
            )}
            {onUnlink && (
              <button type="button" className="btn btn--ghost btn--xs" onClick={() => onUnlink(p)} title="Unlink promotion">
                <Unlink size={12} />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export function LinkedCampaign({ campaign, onUnlink, onNavigate }) {
  if (!campaign) return null;
  return (
    <div className="mc-linked">
      <div className="mc-linked__head">
        <Megaphone size={14} />
        <span>Linked Campaign</span>
      </div>
      <div className="mc-linked__item">
        <StatusDot status={campaign.isActive ? 'live' : 'draft'} />
        <div className="mc-linked__info">
          <span className="mc-linked__name">{campaign.name}</span>
        </div>
        <div className="mc-linked__actions">
          {onNavigate && (
            <button type="button" className="btn btn--ghost btn--xs" onClick={() => onNavigate(campaign)} title="Open campaign">
              <ExternalLink size={12} />
            </button>
          )}
          {onUnlink && (
            <button type="button" className="btn btn--ghost btn--xs" onClick={() => onUnlink()} title="Unlink campaign">
              <Unlink size={12} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function MarketingWarnings({ warnings = [] }) {
  if (!warnings.length) return null;
  return (
    <div className="mc-warnings">
      {warnings.map((w, i) => (
        <div key={i} className={`mc-warnings__item mc-warnings__item--${w.type}`}>
          {w.type === 'warning' ? <AlertTriangle size={14} /> : <InfoIcon size={14} />}
          <span>{w.message}</span>
        </div>
      ))}
    </div>
  );
}

export function SuggestionsList({ suggestions = [], label = 'Suggested promotions', onLink }) {
  if (!suggestions.length) return null;
  return (
    <div className="mc-suggestions">
      <div className="mc-suggestions__head">{label}</div>
      {suggestions.map(s => (
        <div key={s.id} className="mc-suggestions__item">
          <StatusDot status={s.status || (s.isActive ? 'live' : 'draft')} />
          <span className="mc-suggestions__name">{s.name || s.heading}</span>
          {onLink && (
            <button type="button" className="btn btn--outline btn--xs" onClick={() => onLink(s)}>
              <Link2 size={12} /> Link
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function MarketingContextStyles() {
  return (
    <style dangerouslySetInnerHTML={{ __html: `
      .mc-linked, .mc-warnings, .mc-suggestions {
        margin-top: 12px;
        border-radius: 8px;
        background: var(--ws-surface-alt, rgba(255,255,255,0.03));
        border: 1px solid var(--border-default, rgba(253,248,241,0.1));
        overflow: hidden;
      }
      .mc-linked__head, .mc-suggestions__head {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 8px 12px;
        font-size: 0.75rem;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: var(--text-muted, #888);
        border-bottom: 1px solid var(--border-default, rgba(253,248,241,0.08));
      }
      .mc-linked__item, .mc-suggestions__item {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        font-size: 0.82rem;
      }
      .mc-linked__item + .mc-linked__item,
      .mc-suggestions__item + .mc-suggestions__item {
        border-top: 1px solid var(--border-default, rgba(253,248,241,0.05));
      }
      .mc-linked__info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .mc-linked__name, .mc-suggestions__name {
        font-weight: 500;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .mc-linked__detail {
        font-size: 0.72rem;
        color: var(--text-muted, #888);
      }
      .mc-linked__actions {
        display: flex;
        gap: 4px;
        flex-shrink: 0;
      }
      .mc-suggestions__name {
        flex: 1;
        min-width: 0;
      }
      .mc-warnings__item {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        padding: 10px 12px;
        font-size: 0.78rem;
        line-height: 1.4;
      }
      .mc-warnings__item + .mc-warnings__item {
        border-top: 1px solid var(--border-default, rgba(253,248,241,0.05));
      }
      .mc-warnings__item--warning {
        color: var(--status-warning, #eab308);
      }
      .mc-warnings__item--warning svg {
        flex-shrink: 0;
        margin-top: 1px;
      }
      .mc-warnings__item--info {
        color: var(--text-muted, #888);
      }
      .mc-warnings__item--info svg {
        flex-shrink: 0;
        margin-top: 1px;
        color: var(--status-info, #3b82f6);
      }
      .btn--xs {
        padding: 2px 6px;
        font-size: 0.7rem;
        min-height: 24px;
      }
    `}} />
  );
}
