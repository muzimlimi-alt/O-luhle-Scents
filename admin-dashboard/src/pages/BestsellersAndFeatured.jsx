import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useHashTab } from '../hooks/useHashTab';
import { EmptyState } from '../components/EmptyState';
import { TrendingUp, Star, Sparkles } from 'lucide-react';

const TABS = [
  { id: 'bestsellers', label: 'Bestsellers', icon: TrendingUp },
  { id: 'featured', label: 'Featured', icon: Star },
];

export function BestsellersAndFeatured() {
  const { activeTab, setActiveTab, scrollRef } = useHashTab(TABS, TABS[0].id);

  return (
    <div className="ws-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament">
          <span className="ws-hero__line" />
          <TrendingUp size={28} color="var(--y-base)" aria-hidden="true" />
          <span className="ws-hero__line" />
        </div>
        <span className="ws-hero__eyebrow">Catalogue</span>
        <h1 className="ws-hero__title">Bestsellers & Featured</h1>
        <p className="ws-hero__subtitle">
          Pin products to featured slots and manage auto-bestseller rules
        </p>
        <div className="ws-hero__divider" />
      </header>

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Bestsellers & Featured tabs" />

      {activeTab === 'bestsellers' && (
        <div style={{ padding: 'var(--sp-6, 24px) var(--sp-5, 20px)' }}>
          <EmptyState
            icon={<Sparkles size={40} style={{ color: 'var(--y-base)' }} />}
            title="Coming soon"
            description="Bestseller tracking and auto-ranking rules are being built. Products that meet your sales thresholds will be automatically promoted."
          />
        </div>
      )}

      {activeTab === 'featured' && (
        <div style={{ padding: 'var(--sp-6, 24px) var(--sp-5, 20px)' }}>
          <EmptyState
            icon={<Sparkles size={40} style={{ color: 'var(--y-base)' }} />}
            title="Coming soon"
            description="Featured product pinning is being built. You'll be able to manually select which products appear in featured sections on the storefront."
          />
        </div>
      )}
    </div>
  );
}
