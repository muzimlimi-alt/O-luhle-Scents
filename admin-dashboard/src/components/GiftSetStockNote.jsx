import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';

/**
 * Shown in the product editors in place of "Stock on hand" for a gift set.
 * A set has no stock of its own: it can be sold as many times as the stock
 * of the items inside allows, so the place to change it is those items.
 */
export function GiftSetStockNote({ product }) {
  const sets = product?.giftSet?.buildable;
  return (
    <div className="ws-info-box" role="note" style={{ alignItems: 'flex-start' }}>
      <Info size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
      <div>
        <strong>A gift set's stock comes from the items inside it.</strong>{' '}
        {sets != null && <>There's enough stock to make {sets} {sets === 1 ? 'set' : 'sets'}. </>}
        To sell more, add stock to those items on the <Link to="/inventory">Inventory</Link> page.{' '}
        {product?.id
          ? <Link to={`/gift-sets?edit=${product.id}`}>Change what's in this set</Link>
          : <>Build gift sets on the <Link to="/gift-sets">Gift Sets</Link> page.</>}
      </div>
    </div>
  );
}
