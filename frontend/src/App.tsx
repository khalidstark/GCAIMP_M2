import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { component5Api, ROLES, type Session } from './api/component5';
import { Icon, type IconName } from './components/Icon';
import { Notice, type NoticeState } from './components/Notice';
import { CardDialog } from './components/objects/CardDialog';
import type { CardMember } from './components/objects/IdCard';
import { Portrait } from './components/personal/Portrait';
import { LevelChip } from './components/personal/LevelChip';
import { RewardDialog } from './components/personal/RewardDialog';
import { ReminderTab } from './components/personal/ReminderTab';
import { TrashDialog } from './components/personal/TrashDialog';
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
import type { InnovationViewKey } from './lib/innovationViews';
import { saveFace } from './lib/facePicture';
import { ProgressContext } from './lib/progress';
import { useProgress } from './lib/useProgress';
import { visibleTabKeys } from './lib/roleAccess';
import { watchPresses } from './lib/press';
import { toggleTheme, useDark } from './lib/theme';
import { useTrash } from './lib/trash';
import './App.css';
import './component5.css';
import './component3.css';
import './general.css';
import './experience.css';
import './objects.css';
import './personal.css';
import './progress.css';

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

const TAB_KEYWORDS: Record<TabKey, string[]> = {
  overview: ['overview', 'status', 'health', 'home'],
  members: ['members', 'profile', 'directory', 'faculty', 'instructor', 'teaching assistant', 'avatar'],
  curriculum: ['curriculum', 'programs', 'courses', 'proposals', 'versions', 'approvals', 'escalations'],
  'curriculum-rag': ['ai evaluation', 'rag', 'materials', 'slides', 'exam readiness', 'evidence'],
  offerings: ['offerings', 'semesters', 'sections', 'programs', 'courses', 'assign ta'],
  outcomes: ['outcomes', 'ilo', 'plo', 'mapping', 'attainment', 'assessment'],
  innovation: ['innovation', 'initiatives', 'milestones', 'training', 'tools', 'evidence'],
  dashboards: ['dashboard', 'analytics', 'tool adoption', 'faculty report', 'university'],
  notifications: ['notifications', 'alerts', 'broadcast', 'inbox', 'announcements'],
  accreditation: ['accreditation', 'reviews', 'abet', 'audit'],
};

/** Dashboards and Overview bring their own heading. */
const PAGE_TITLES: Partial<Record<TabKey, string>> = {
  members: 'Members',
  curriculum: 'Curriculum',
  'curriculum-rag': 'AI Evaluation',
  offerings: 'Offerings',
  innovation: 'Innovation',
  outcomes: 'Learning outcomes',
  notifications: 'Notifications',
  accreditation: 'Accreditation',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [curriculumView, setCurriculumView] = useState<CurriculumViewKey | undefined>(undefined);
  const [innovationView, setInnovationView] = useState<InnovationViewKey | undefined>(undefined);
  const [outcomesView, setOutcomesView] = useState<string | undefined>(undefined);
  const [openMember, setOpenMember] = useState<number | null>(null);
  const [card, setCard] = useState<{ member: CardMember; source: DOMRect } | null>(null);
  const avatarRef = useRef<HTMLSpanElement>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [authLoading, setAuthLoading] = useState(true);
  const [authNotice, setAuthNotice] = useState<NoticeState>(null);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [welcome, setWelcome] = useState<string | null>(null);
  const [openMessage, setOpenMessage] = useState<number | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const dark = useDark();
  const trash = useTrash(session?.memberId);
  const progress = useProgress(session, welcome !== null);
  const [searchQuery, setSearchQuery] = useState('');
  useEffect(watchPresses, []);
  const endWelcome = useCallback(() => setWelcome(null), []);

  /** Switches tab, optionally deep-linking into a sub-tab of Curriculum or Innovation, or a member's details. */
  function navigate(tab: TabKey, view?: string) {
    if (tab !== activeTab) window.scrollTo({ top: 0, behavior: 'instant' });
    setActiveTab(tab);
    setCurriculumView(tab === 'curriculum' ? (view as CurriculumViewKey | undefined) : undefined);
    setOutcomesView(tab === 'outcomes' ? view : undefined);
    setOpenMessage(tab === 'notifications' && view ? Number(view) : null);
    setOpenMember(tab === 'members' && view ? Number(view) : null);
    setInnovationView(tab === 'innovation' ? (view as InnovationViewKey | undefined) : undefined);
  }

  function showProgress() {
    navigate('members');
    window.setTimeout(() => document.getElementById('progress')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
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
      const res = await component5Api.logout();
      setSession(null);
      setActiveTab('overview');
      setUnreadCount(0);
      setSearchQuery('');
      setAuthNotice({ kind: 'success', text: res.message || 'Signed out successfully.' });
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

  if (authLoading) {
    return <main className="general-auth-page"><p role="status">Checking your session…</p></main>;
  }

  if (!session) {
    return (
      <AuthPage
        initialNotice={authNotice}
        onAuthenticated={(authenticatedSession) => {
          setAuthNotice(null);
          setSession(authenticatedSession);
          const lands = authenticatedSession.roles.includes(ROLES.dean) || authenticatedSession.roles.includes(ROLES.management);
          setActiveTab(lands ? 'dashboards' : 'overview');
          setWelcome(authenticatedSession.fullName.split(' ')[0] ?? authenticatedSession.fullName);
          refreshUnread();
        }}
      />
    );
  }

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const searchMatches = trimmedQuery
    ? tabs.filter((tab) =>
        tab.label.toLowerCase().includes(trimmedQuery)
        || TAB_KEYWORDS[tab.key].some((kw) => kw.includes(trimmedQuery)),
      )
    : [];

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

        <button type="button" className="side-item side-bottom trash-btn" aria-haspopup="dialog" onClick={() => setTrashOpen(true)}>
          <Icon name="trash" />
          Trash
          {trash.items.length > 0 && <span className="trash-count">{trash.items.length}</span>}
        </button>
        <button type="button" className="side-item side-out" onClick={signOut}>
          <Icon name="logout" />
          Sign out
        </button>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="search-wrap">
            <label className="search">
              <Icon name="search" size={18} />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchQuery('');
                  } else if (e.key === 'Enter' && searchMatches.length > 0) {
                    e.preventDefault();
                    navigate(searchMatches[0].key);
                    setSearchQuery('');
                  }
                }}
                placeholder="Search sections, programs, proposals, members…"
                aria-label="Search"
              />
            </label>
            {trimmedQuery && (
              <div className="search-results" role="listbox" aria-label="Matching sections">
                {searchMatches.length === 0 ? (
                  <p className="search-empty">No matching section for your role.</p>
                ) : (
                  searchMatches.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      role="option"
                      aria-selected={activeTab === tab.key}
                      className="search-result"
                      onClick={() => {
                        navigate(tab.key);
                        setSearchQuery('');
                      }}
                    >
                      <Icon name={tab.icon} size={16} />
                      <span>{tab.label}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="topbar-user">
            <button
              type="button"
              className="bell theme-btn"
              aria-label={dark ? 'Use the light theme' : 'Use the dark theme'}
              onClick={(event) => toggleTheme(event.currentTarget.getBoundingClientRect())}
            >
              <Icon name={dark ? 'sun' : 'moon'} />
            </button>
            {progress.now && <LevelChip now={progress.now} gained={progress.gained} onOpen={showProgress} />}
            <button type="button" className="bell" aria-label="Open notifications" onClick={() => navigate('notifications')}>
              <Icon name="bell" />
              {unreadCount > 0 && <span className="bell-dot" />}
            </button>
            <ReminderTab
              unread={unreadCount}
              quiet={welcome !== null || activeTab === 'notifications'}
              onOpen={(id) => navigate('notifications', id === undefined ? undefined : String(id))}
            />
            <button
              type="button"
              className="topbar-me"
              aria-haspopup="dialog"
              title="Show my ID card"
              onClick={() => avatarRef.current && setCard({ member: session, source: avatarRef.current.getBoundingClientRect() })}
            >
              <span className="avatar" ref={avatarRef}>
                <Portrait name={session.fullName} idNo={session.universityIdNo} url={session.profilePictureUrl} alt={`${session.fullName} profile`} />
              </span>
              <span className="who">
                <strong>{session.fullName}</strong>
                <span>{session.roles[0] ?? 'Academic Member'}</span>
              </span>
            </button>
          </div>
        </header>

        <Notice notice={notice} onClose={() => setNotice(null)} />
        <ProgressContext.Provider value={progress.now}>
        <main className="page-enter" key={activeTab}>
          {PAGE_TITLES[activeTab] && <div className="page-title"><h1>{PAGE_TITLES[activeTab]}</h1></div>}
          {activeTab === 'overview' && <OverviewPage session={session} shortcuts={tabs} onNavigate={navigate} />}
          {activeTab === 'members' && <MembersPage key={openMember ?? 'me'} session={session} onSessionChange={setSession} initialMember={openMember} onNavigate={navigate} />}
          {activeTab === 'curriculum' && (
            <CurriculumPage
              session={session}
              initialView={curriculumView}
              onOpenInnovationApprovals={() => navigate('innovation', 'approvals')}
            />
          )}
          {activeTab === 'curriculum-rag' && <CurriculumRagPage session={session} />}
          {activeTab === 'offerings' && session && <OfferingsPage session={session} />}
          {activeTab === 'outcomes' && session && canAccessOutcomes && <OutcomesPage key={outcomesView ?? 'default'} session={session} initialView={outcomesView} />}
          {activeTab === 'innovation' && <InnovationPage key={innovationView ?? 'default'} session={session} initialView={innovationView} />}
          {activeTab === 'notifications' && session && <NotificationsPage key={openMessage ?? 'all'} initialOpen={openMessage} session={session} onCountChange={refreshUnread} onNavigate={navigate} />}
          {activeTab === 'accreditation' && roles.includes(ROLES.reviewer) && <AccreditationPage />}
          {activeTab === 'dashboards' && session && (
            <DashboardsPage session={session} onNavigate={navigate} onCountChange={refreshUnread} />
          )}
        </main>
        </ProgressContext.Provider>
      </div>
      {progress.prize && (
        <RewardDialog
          reward={progress.prize}
          onClose={progress.closePrize}
          onUse={async (drawing, face) => {
            try {
              setSession(await saveFace(session, drawing, face));
            } catch (error) {
              setNotice({ kind: 'error', problem: problemOf(error) });
            }
          }}
        />
      )}
      {trashOpen && <TrashDialog member={session.memberId} onClose={() => setTrashOpen(false)} />}
      {card && <CardDialog member={card.member} source={card.source} onClose={() => setCard(null)} />}
    </div>
  );
}
