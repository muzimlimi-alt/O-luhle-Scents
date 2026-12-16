import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useHashTab } from '../hooks/useHashTab';
import { EmptyState } from '../components/EmptyState';
import { Gift, Sparkles } from 'lucide-react';

const TABS = [
  { id: 'all', label: 'All gift sets', icon: Gift },
];

export function GiftSets() {
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, TABS[0].id);

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={Gift}
        eyebrow="Catalogue"
        title="Gift Sets"
        sub="Curate gift bundles from your product catalogue"
      />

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
