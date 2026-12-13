import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { component5Api, ROLES, type Session } from './api/component5';
import { Icon, type IconName } from './components/Icon';
import { Notice, type NoticeState } from './components/Notice';
import { PageBanner } from './components/PageBanner';
import { WelcomeCurtain } from './components/WelcomeCurtain';
import { problemOf } from './api/component5';
import { AuthPage } from './pages/AuthPage';
import { AccreditationPage } from './pages/AccreditationPage';
import { DashboardsPage } from './pages/DashboardsPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { CurriculumPage } from './pages/CurriculumPage';
import { CurriculumRagPage } from './pages/CurriculumRagPage';
import { InnovationPage } from './pages/InnovationPage';
import { MembersPage } from './pages/MembersPage';
import { OfferingsPage } from './pages/OfferingsPage';
import { OutcomesPage } from './pages/OutcomesPage';
import { OverviewPage } from './pages/OverviewPage';
import type { CurriculumViewKey } from './lib/curriculumViews';
import { visibleTabKeys } from './lib/roleAccess';
import './App.css';
import './component5.css';
import './component3.css';
import './general.css';
import './experience.css';

export type TabKey = 'overview' | 'members' | 'curriculum' | 'curriculum-rag' | 'offerings' | 'outcomes' | 'innovation' | 'notifications' | 'accreditation' | 'dashboards';

interface Tab {
  key: TabKey;
  label: string;
  icon: IconName;
}

const TABS: Tab[] = [
  { key: 'overview', label: 'Overview', icon: 'grid' },
  { key: 'members', label: 'Members', icon: 'users' },
  { key: 'curriculum', label: 'Curriculum', icon: 'book' },
  { key: 'curriculum-rag', label: 'AI Evaluation', icon: 'book' },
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
  const [authLoading, setAuthLoading] = useState(true);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [welcome, setWelcome] = useState<string | null>(null);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const endWelcome = useCallback(() => setWelcome(null), []);

  /** Switches tab. A view name also opens that sub-tab of the Curriculum page. */
  function navigate(tab: TabKey, view?: CurriculumViewKey) {
    if (tab !== activeTab) window.scrollTo({ top: 0, behavior: 'instant' });
    setActiveTab(tab);
    setCurriculumView(view);
  }

  const refreshUnread = useCallback(() => {
    component5Api.unreadCount().then((r) => setUnreadCount(r.unreadCount)).catch(() => setUnreadCount(0));
  }, []);

  useEffect(() => {
    let active = true;
    component5Api
      .me()
      .then((me) => {
        if (!active) return;
        setSession(me);
        refreshUnread();
        if (me.roles.includes(ROLES.dean) || me.roles.includes(ROLES.management)) setActiveTab('dashboards');
      })
      .catch(() => {
        if (active) setSession(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshUnread]);

  async function signOut() {
    setNotice(null);
    try {
      await component5Api.logout();
      setSession(null);
      setActiveTab('overview');
      setUnreadCount(0);
    } catch (error) {
      setNotice({ kind: 'error', problem: problemOf(error) });
    }
  }

  const roles = session?.roles ?? [];
  const visibleTabs = visibleTabKeys(roles);
  const canAccessOutcomes = visibleTabs.includes('outcomes');
  const tabs: Tab[] = TABS.filter((tab) => visibleTabs.includes(tab.key));
  if (canAccessOutcomes) tabs.push({ key: 'outcomes', label: 'Outcomes', icon: 'target' });
  if (visibleTabs.includes('dashboards')) tabs.push({ key: 'dashboards', label: 'Dashboard', icon: 'home' });
  if (visibleTabs.includes('notifications')) tabs.push({ key: 'notifications', label: 'Notifications', icon: 'bell' });
  if (visibleTabs.includes('accreditation')) tabs.push({ key: 'accreditation', label: 'Accreditation', icon: 'shield' });

  const activeIndex = Math.max(0, tabs.findIndex((t) => t.key === activeTab));
  const avatarUrl = session?.profilePictureUrl && session.profilePictureUrl !== failedAvatarUrl
    ? session.profilePictureUrl
    : null;

  if (authLoading) {
    return <main className="general-auth-page"><p role="status">Checking your session…</p></main>;
  }

  if (!session) {
    return <AuthPage onAuthenticated={(authenticatedSession) => {
      setSession(authenticatedSession);
      const lands = authenticatedSession.roles.includes(ROLES.dean) || authenticatedSession.roles.includes(ROLES.management);
      setActiveTab(lands ? 'dashboards' : 'overview');
      setWelcome(authenticatedSession.fullName.split(' ')[0] ?? authenticatedSession.fullName);
      refreshUnread();
    }} />;
  }

  if (visibleTabs.length === 0) {
    return (
      <main className="general-auth-page">
        <section className="general-auth-card">
          <h1>Access unavailable</h1>
          <p>Your account has no assigned application roles. Contact a System Admin to review your account.</p>
          <button className="btn btn-secondary" type="button" onClick={signOut}>Sign out</button>
          <Notice notice={notice} onClose={() => setNotice(null)} />
        </section>
      </main>
    );
  }

  return (
    <div className="shell">
      {welcome && <WelcomeCurtain name={welcome} onDone={endWelcome} />}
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

        <button type="button" className="side-item side-bottom" onClick={signOut}>
          <Icon name="logout" />
          Sign out
        </button>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <label className="search">
            <Icon name="search" size={18} />
            <input placeholder="Search programs, proposals, members…" aria-label="Search" />
          </label>

          <div className="topbar-user">
            <button type="button" className="bell" aria-label="Open notifications" onClick={() => navigate('notifications')}>
              <Icon name="bell" />
              {unreadCount > 0 && <span className="bell-dot" />}
            </button>
            <span className="avatar">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={`${session.fullName} profile`}
                  onError={() => setFailedAvatarUrl(avatarUrl)}
                />
              ) : (
                initials(session.fullName)
              )}
            </span>
            <div>
              <strong>{session.fullName}</strong>
              <span>{session.roles[0]}</span>
            </div>
          </div>
        </header>

        <Notice notice={notice} onClose={() => setNotice(null)} />
        <main className="page-enter" key={activeTab}>
          {activeTab !== 'dashboards' && <PageBanner tab={activeTab} fullName={session.fullName} />}
          {activeTab === 'overview' && <OverviewPage shortcuts={tabs} onNavigate={(tab) => navigate(tab)} />}
          {activeTab === 'members' && <MembersPage session={session} onSessionChange={setSession} />}
          {activeTab === 'curriculum' && <CurriculumPage session={session} initialView={curriculumView} />}
          {activeTab === 'curriculum-rag' && <CurriculumRagPage session={session} />}
          {activeTab === 'offerings' && session && <OfferingsPage session={session} />}
          {activeTab === 'outcomes' && session && canAccessOutcomes && <OutcomesPage session={session} />}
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
