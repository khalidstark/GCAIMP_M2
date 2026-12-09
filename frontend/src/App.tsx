import { useState } from 'react';
import { CurriculumPage } from './pages/CurriculumPage';
import { InnovationPage } from './pages/InnovationPage';
import { MembersPage } from './pages/MembersPage';
import { OfferingsPage } from './pages/OfferingsPage';
import { OverviewPage } from './pages/OverviewPage';
import './App.css';

type TabKey = 'overview' | 'members' | 'curriculum' | 'offerings' | 'innovation';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'members', label: 'Members & Governance' },
  { key: 'curriculum', label: 'Curriculum & Proposals' },
  { key: 'offerings', label: 'Offerings & Accreditation' },
  { key: 'innovation', label: 'Innovation & Tools' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('overview');

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">GIU Curriculum &amp; Academic Innovation Management Platform</p>
          <h1>GCAIMP Portal</h1>
        </div>
        <nav className="tab-nav" aria-label="Primary modules">
          {TABS.map((tab) => (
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
      </main>
    </div>
  );
}
