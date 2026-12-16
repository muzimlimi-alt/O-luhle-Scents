import { Link } from 'react-router-dom';
import { LayoutTemplate } from 'lucide-react';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { EmptyState } from '../components/EmptyState';
import { useHashTab } from '../hooks/useHashTab';

const TABS = [{ id: 'all', label: 'Sections', icon: LayoutTemplate }];

export function HomepageBuilder() {
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);

  return (
    <div className="ws-page">
      <WorkspaceHero icon={LayoutTemplate} eyebrow="Marketing" title="Homepage Builder" sub="Arrange and schedule homepage sections" />
      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Homepage Builder" />
      <EmptyState
        icon={<LayoutTemplate size={40} />}
        title="Coming soon"
        description="Until this is built, homepage text and images are edited in Site Content."
        action={<Link to="/content" className="btn btn--outline">Open Site Content</Link>}
      />
    </div>
  );
}
