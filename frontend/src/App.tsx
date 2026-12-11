import { useCallback, useEffect, useState } from 'react';
import { component5Api, ROLES, type Session } from './api/component5';
import { AccreditationPage } from './pages/AccreditationPage';
import { DashboardsPage } from './pages/DashboardsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { CurriculumPage } from './pages/CurriculumPage';
import { InnovationPage } from './pages/InnovationPage';
import { MembersPage } from './pages/MembersPage';
import { OfferingsPage } from './pages/OfferingsPage';
import { OverviewPage } from './pages/OverviewPage';
import './App.css';
import './component5.css';

type TabKey = 'overview' | 'members' | 'curriculum' | 'offerings' | 'innovation' | 'notifications' | 'accreditation' | 'dashboards';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'members', label: 'Members & Governance' },
  { key: 'curriculum', label: 'Curriculum & Proposals' },
  { key: 'offerings', label: 'Offerings & Accreditation' },
  { key: 'innovation', label: 'Innovation & Tools' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [session, setSession] = useState<Session | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  const refreshUnread = useCallback(() => {
    component5Api.unreadCount().then((r) => setUnreadCount(r.unreadCount)).catch(() => setUnreadCount(0));
  }, []);

  useEffect(() => {
    component5Api.me().then((me) => { setSession(me); refreshUnread(); }).catch(() => setSession(null));
  }, [refreshUnread]);

  const roles = session?.roles ?? [];
  const tabs = [...TABS];
  if (session) tabs.push({ key: 'notifications', label: unreadCount > 0 ? `Notifications (${unreadCount})` : 'Notifications' });
  if (roles.includes(ROLES.reviewer)) tabs.push({ key: 'accreditation', label: 'Accreditation' });
  if (roles.includes(ROLES.dean) || roles.includes(ROLES.management)) tabs.push({ key: 'dashboards', label: 'Dashboards' });

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">GIU Curriculum &amp; Academic Innovation Management Platform</p>
          <h1>GCAIMP Portal</h1>
        </div>
        <nav className="tab-nav" aria-label="Primary modules">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={activeTab === tab.key ? 'tab-btn active' : 'tab-btn'}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="app-main">
        {activeTab === 'overview' && <OverviewPage />}
        {activeTab === 'members' && <MembersPage />}
        {activeTab === 'curriculum' && <CurriculumPage />}
        {activeTab === 'offerings' && <OfferingsPage />}
        {activeTab === 'innovation' && <InnovationPage />}
        {activeTab === 'notifications' && session && <NotificationsPage session={session} onCountChange={refreshUnread} />}
        {activeTab === 'accreditation' && roles.includes(ROLES.reviewer) && <AccreditationPage />}
        {activeTab === 'dashboards' && session && <DashboardsPage session={session} />}
      </main>
    </div>
  );
}
