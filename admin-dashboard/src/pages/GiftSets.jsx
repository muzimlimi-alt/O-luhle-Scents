import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useHashTab } from '../hooks/useHashTab';
import { EmptyState } from '../components/EmptyState';
import { Gift, Sparkles } from 'lucide-react';

const TABS = [
  { id: 'all', label: 'All gift sets', icon: Gift },
];

export function GiftSets() {
  const { activeTab, setActiveTab, scrollRef } = useHashTab(TABS, TABS[0].id);

  return (
    <div className="ws-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament">
          <span className="ws-hero__line" />
          <Gift size={28} color="var(--y-base)" aria-hidden="true" />
          <span className="ws-hero__line" />
        </div>
        <span className="ws-hero__eyebrow">Catalogue</span>
        <h1 className="ws-hero__title">Gift Sets</h1>
        <p className="ws-hero__subtitle">
          Curate gift bundles from your product catalogue
        </p>
        <div className="ws-hero__divider" />
      </header>

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Gift Sets tabs" />

      <div style={{ padding: 'var(--sp-6, 24px) var(--sp-5, 20px)' }}>
        <EmptyState
          icon={<Sparkles size={40} style={{ color: 'var(--y-base)' }} />}
          title="Coming soon"
          description="Gift set curation is being built. You'll be able to bundle products into themed gift sets with custom pricing and seasonal availability."
        />
      </div>
    </div>
  );
}
