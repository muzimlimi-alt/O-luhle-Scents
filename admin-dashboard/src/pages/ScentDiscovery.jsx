import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useHashTab } from '../hooks/useHashTab';
import { EmptyState } from '../components/EmptyState';
import { Compass, Sparkles } from 'lucide-react';

const TABS = [
  { id: 'profiles', label: 'Scent profiles', icon: Compass },
];

export function ScentDiscovery() {
  const { activeTab, setActiveTab, scrollRef } = useHashTab(TABS, TABS[0].id);

  return (
    <div className="ws-page">
      <header className="ws-hero">
        <div className="ws-hero__ornament">
          <span className="ws-hero__line" />
          <Compass size={28} color="var(--y-base)" aria-hidden="true" />
          <span className="ws-hero__line" />
        </div>
        <span className="ws-hero__eyebrow">Catalogue</span>
        <h1 className="ws-hero__title">Scent Discovery & Pairings</h1>
        <p className="ws-hero__subtitle">
          Manage fragrance profiles, scent pairings, and recommendation logic
        </p>
        <div className="ws-hero__divider" />
      </header>

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Scent Discovery tabs" />

      <div style={{ padding: 'var(--sp-6, 24px) var(--sp-5, 20px)' }}>
        <EmptyState
          icon={<Sparkles size={40} style={{ color: 'var(--y-base)' }} />}
          title="Coming soon"
          description="Scent discovery tools are being built. You'll be able to define fragrance families, map note pairings, and configure the recommendation engine for your storefront."
        />
      </div>
    </div>
  );
}
