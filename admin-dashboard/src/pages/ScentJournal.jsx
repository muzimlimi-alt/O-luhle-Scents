import { Link } from 'react-router-dom';
import { BookOpenText } from 'lucide-react';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { EmptyState } from '../components/EmptyState';
import { useHashTab } from '../hooks/useHashTab';

const TABS = [{ id: 'all', label: 'Articles', icon: BookOpenText }];

export function ScentJournal() {
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS);

  return (
    <div className="ws-page">
      <WorkspaceHero icon={BookOpenText} eyebrow="Marketing" title="The Scent Journal" sub="Editorial stories and fragrance guides for the storefront" />
      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="The Scent Journal" />
      <EmptyState
        icon={<BookOpenText size={40} />}
        title="Coming soon"
        description="Article writing and publishing has not been built yet."
        action={<Link to="/newsletters" className="btn btn--outline">Open Newsletters</Link>}
      />
    </div>
  );
}
