import { useCallback, useEffect, useState } from 'react';
import { Compass, Palette, Link2, Wand2 } from 'lucide-react';
import { WorkspaceHero } from '../components/WorkspaceHero';
import { WorkspaceTabs } from '../components/WorkspaceTabs';
import { LoadingState } from '../components/LoadingState';
import { EmptyState } from '../components/EmptyState';
import { useHashTab } from '../hooks/useHashTab';
import { useAuth } from '../context/AuthContext';
import { useMessaging } from '../context/MessagingContext';
import { scentDiscoveryApi } from '../services/api';
import { ScentProfilesTab } from '../components/merchandising/ScentProfilesTab';
import { FamiliesTab } from '../components/merchandising/FamiliesTab';
import { PairingsTab } from '../components/merchandising/PairingsTab';
import { EngineTab } from '../components/merchandising/EngineTab';
import '../styles/merchandising.css';

const TABS = [
  { id: 'profiles', label: 'Scent profiles', icon: Compass },
  { id: 'families', label: 'Fragrance families', icon: Palette },
  { id: 'pairings', label: 'Pairings', icon: Link2 },
  { id: 'engine', label: 'Recommendations', icon: Wand2 },
];

export function ScentDiscovery() {
  const [activeTab, setActiveTab, scrollRef] = useHashTab(TABS, TABS[0].id);
  const { hasPermission } = useAuth();
  const { showMessage } = useMessaging();
  const canWrite = hasPermission('products', 'write');

  const [ov, setOv] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  // A hand-off from one tab to another, e.g. "Pair it" → Pairings with that product chosen.
  const [focus, setFocus] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setOv(await scentDiscoveryApi.overview());
      setLoadError(null);
    } catch (err) {
      setLoadError(err.message || 'Could not load scent discovery.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Refresh in place after a change, keeping the page (and unsaved edits in other tabs).
  const reload = useCallback(async () => {
    try {
      setOv(await scentDiscoveryApi.overview());
    } catch (err) {
      showMessage('error', 'Refresh failed', err.message || 'Reload the page to see the latest data.');
    }
  }, [showMessage]);

  const goTo = useCallback((tab, opts = {}) => {
    setFocus({ tab, ...opts, at: Date.now() });
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [setActiveTab]);

  return (
    <div className="ws-page">
      <WorkspaceHero
        icon={Compass}
        eyebrow="Catalogue"
        title="Scent Discovery & Pairings"
        sub="Manage fragrance profiles, scent pairings, and recommendation logic"
      />

      <WorkspaceTabs tabs={TABS} activeId={activeTab} onChange={setActiveTab} scrollRef={scrollRef} ariaLabel="Scent Discovery tabs" />

      {loading ? (
        <LoadingState label="Loading scent discovery..." />
      ) : loadError ? (
        <EmptyState
          icon={<Compass size={40} />}
          title="Couldn't load scent discovery"
          description={loadError}
          action={<button type="button" className="btn btn--outline" onClick={load}>Try again</button>}
        />
      ) : (
        <>
          {/* Every tab stays mounted, so unsaved edits survive a tab switch. */}
          <div hidden={activeTab !== 'profiles'}><ScentProfilesTab ov={ov} reload={reload} canWrite={canWrite} focus={focus} goTo={goTo} /></div>
          <div hidden={activeTab !== 'families'}><FamiliesTab ov={ov} reload={reload} canWrite={canWrite} /></div>
          <div hidden={activeTab !== 'pairings'}><PairingsTab ov={ov} reload={reload} canWrite={canWrite} focus={focus} goTo={goTo} /></div>
          <div hidden={activeTab !== 'engine'}><EngineTab ov={ov} reload={reload} canWrite={canWrite} /></div>
        </>
      )}
    </div>
  );
}
