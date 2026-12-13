import { useState, type CSSProperties } from 'react';
import type { Session } from '../api/component5';
import { CatalogView } from './curriculum/CatalogView';
import { DeanApprovalsView } from './curriculum/DeanApprovalsView';
import { EscalationsView } from './curriculum/EscalationsView';
import { MyProposalsView } from './curriculum/MyProposalsView';
import { ReviewQueueView } from './curriculum/ReviewQueueView';
import { VersionsView } from './curriculum/VersionsView';
import { VIEW_LABELS, visibleViews, type CurriculumViewKey } from '../lib/curriculumViews';

interface Props {
  session: Session | null;
  /** Set when another page deep-links here (for example the Dean's "Pending approvals" card). */
  initialView?: CurriculumViewKey;
  onOpenInnovationApprovals?: () => void;
}

/**
 * Hosts the Curriculum workflow. Each member sees only the sub-tabs their roles allow, so a
 * page is never reachable just by picking a tab that is not theirs.
 */
export function CurriculumPage({ session, initialView, onOpenInnovationApprovals }: Props) {
  const [choice, setChoice] = useState<CurriculumViewKey | undefined>(initialView);

  if (!session) {
    return <p className="empty">Sign in to use the curriculum workflow.</p>;
  }

  const views = visibleViews(session.roles);
  const current = choice && views.includes(choice) ? choice : views[0];

  return (
    <div className="page-stack">
      <nav
        className="subtabs"
        role="tablist"
        aria-label="Curriculum views"
        style={{ '--n': views.length, '--i': views.indexOf(current) } as CSSProperties}
      >
        {views.map((view) => (
          <button
            key={view}
            type="button"
            role="tab"
            aria-selected={view === current}
            className={view === current ? 'active' : undefined}
            onClick={() => setChoice(view)}
          >
            {VIEW_LABELS[view]}
          </button>
        ))}
      </nav>

      <div role="tabpanel" key={current}>
        {current === 'catalog' && <CatalogView />}
        {current === 'my-proposals' && <MyProposalsView />}
        {current === 'review' && <ReviewQueueView />}
        {current === 'approvals' && <DeanApprovalsView onOpenInnovationApprovals={onOpenInnovationApprovals} />}
        {current === 'versions' && <VersionsView />}
        {current === 'escalations' && <EscalationsView />}
      </div>
    </div>
  );
}
