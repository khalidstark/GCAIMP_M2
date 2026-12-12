import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { component5Api, ROLES, type Session } from './api/component5';
import { Icon, type IconName } from './components/Icon';
import { AccreditationPage } from './pages/AccreditationPage';
import { DashboardsPage } from './pages/DashboardsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { CurriculumPage } from './pages/CurriculumPage';
import { InnovationPage } from './pages/InnovationPage';
import { MembersPage } from './pages/MembersPage';
import { OfferingsPage } from './pages/OfferingsPage';
import { OverviewPage } from './pages/OverviewPage';
import type { CurriculumViewKey } from './lib/curriculumViews';
import './App.css';
import './component5.css';
import './component3.css';

export type TabKey = 'overview' | 'members' | 'curriculum' | 'offerings' | 'innovation' | 'notifications' | 'accreditation' | 'dashboards';

interface Tab {
  key: TabKey;
  label: string;
  icon: IconName;
}

const TABS: Tab[] = [
  { key: 'overview', label: 'Overview', icon: 'grid' },
  { key: 'members', label: 'Members', icon: 'users' },
  { key: 'curriculum', label: 'Curriculum', icon: 'book' },
  { key: 'offerings', label: 'Offerings', icon: 'calendar' },
  { key: 'innovation', label: 'Innovation', icon: 'bulb' },
];

function initials(name: string) {
  return name.split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [curriculumView, setCurriculumView] = useState<CurriculumViewKey | undefined>(undefined);
  const [session, setSession] = useState<Session | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  /** Switches tab. A view name also opens that sub-tab of the Curriculum page. */
  function navigate(tab: TabKey, view?: CurriculumViewKey) {
    setActiveTab(tab);
    setCurriculumView(view);
  }

  const refreshUnread = useCallback(() => {
    component5Api.unreadCount().then((r) => setUnreadCount(r.unreadCount)).catch(() => setUnreadCount(0));
  }, []);

  useEffect(() => {
    component5Api
      .me()
      .then((me) => {
        setSession(me);
        refreshUnread();
        if (me.roles.includes(ROLES.dean) || me.roles.includes(ROLES.management)) setActiveTab('dashboards');
      })
      .catch(() => setSession(null));
  }, [refreshUnread]);

  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    window.location.reload();
  }

  const roles = session?.roles ?? [];
  const tabs: Tab[] = [];
  if (roles.includes(ROLES.dean) || roles.includes(ROLES.management)) tabs.push({ key: 'dashboards', label: 'Dashboard', icon: 'home' });
  tabs.push(...TABS);
  if (session) tabs.push({ key: 'notifications', label: 'Notifications', icon: 'bell' });
  if (roles.includes(ROLES.reviewer)) tabs.push({ key: 'accreditation', label: 'Accreditation', icon: 'shield' });

  const activeIndex = Math.max(0, tabs.findIndex((t) => t.key === activeTab));

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><i /><i /></span>
          GCAIMP
        </div>

        <nav className="side-nav" aria-label="Main" style={{ '--active': activeIndex } as CSSProperties}>
          <span className="side-pill" aria-hidden="true" />
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              className={activeTab === tab.key ? 'side-item active' : 'side-item'}
              onClick={() => navigate(tab.key)}
            >
              <Icon name={tab.icon} />
              {tab.label}
              {tab.key === 'notifications' && unreadCount > 0 && <span className="side-count">{unreadCount}</span>}
            </button>
          ))}
        </nav>

        {session && (
          <button type="button" className="side-item side-bottom" onClick={signOut}>
            <Icon name="logout" />
            Sign out
          </button>
        )}
      </aside>

      <div className="workspace">
        <header className="topbar">
          <label className="search">
            <Icon name="search" size={18} />
            <input placeholder="Search programs, proposals, members…" aria-label="Search" />
          </label>

          {session ? (
            <div className="topbar-user">
              <button type="button" className="bell" aria-label="Open notifications" onClick={() => navigate('notifications')}>
                <Icon name="bell" />
                {unreadCount > 0 && <span className="bell-dot" />}
              </button>
              <span className="avatar">{initials(session.fullName)}</span>
              <div>
                <strong>{session.fullName}</strong>
                <span>{session.roles[0]}</span>
              </div>
            </div>
          ) : (
            <span className="muted small">Not signed in</span>
          )}
        </header>

        <main className="page-enter" key={activeTab}>
          {activeTab === 'overview' && <OverviewPage />}
          {activeTab === 'members' && <MembersPage />}
          {activeTab === 'curriculum' && <CurriculumPage session={session} initialView={curriculumView} />}
          {activeTab === 'offerings' && <OfferingsPage />}
          {activeTab === 'innovation' && <InnovationPage session={session} />}
          {activeTab === 'notifications' && session && <NotificationsPage session={session} onCountChange={refreshUnread} />}
          {activeTab === 'accreditation' && roles.includes(ROLES.reviewer) && <AccreditationPage />}
          {activeTab === 'dashboards' && session && (
            <DashboardsPage session={session} onNavigate={navigate} onCountChange={refreshUnread} />
          )}
        </main>
      </div>
    </div>
  );
}
