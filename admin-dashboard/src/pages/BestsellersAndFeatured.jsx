import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { useHashTab } from '../hooks/useHashTab';
import { BestsellersTab } from '../components/merchandising/BestsellersTab';
import { FeaturedTab } from '../components/merchandising/FeaturedTab';
import { TrendingUp, Star } from 'lucide-react';
import '../styles/merchandising.css';

const TABS = [
  { id: 'bestsellers', label: 'Bestsellers', icon: TrendingUp },
  { id: 'featured', label: 'Featured', icon: Star },
];

export function BestsellersAndFeatured() {
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, TABS[0].id);

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={TrendingUp}
        eyebrow="Catalogue"
        title="Bestsellers & Featured"
        sub="Pin products to featured slots and manage auto-bestseller rules"
      />

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Bestsellers & Featured tabs" />

      {/* Both tabs stay mounted, so unsaved edits survive a tab switch. */}
      <div hidden={activeTab !== 'bestsellers'}><BestsellersTab /></div>
      <div hidden={activeTab !== 'featured'}><FeaturedTab /></div>
    </div>
  );
}
