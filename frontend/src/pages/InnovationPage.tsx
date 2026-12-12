import { useState, type CSSProperties } from 'react';
import type { Session } from '../api/component5';
import { INNOVATION_VIEW_LABELS, visibleInnovationViews, type InnovationViewKey } from '../lib/innovationViews';
import { PageHead } from './curriculum/PageHead';
import { InitiativeApprovalsView } from './innovation/InitiativeApprovalsView';
import { MyInitiativesView } from './innovation/MyInitiativesView';
import { TrainingView } from './innovation/TrainingView';
import '../component4.css';

interface Props {
  session: Session | null;
}

/**
 * Hosts Component 4 (Innovation Initiatives & Training). Each member sees only the sub-tabs
 * their roles allow, so a page is never reachable just by picking a tab that is not theirs.
 */
export function InnovationPage({ session }: Props) {
  const [choice, setChoice] = useState<InnovationViewKey | undefined>(undefined);

  if (!session) {
    return <p className="empty">Sign in to use innovation initiatives and training.</p>;
  }

  const views = visibleInnovationViews(session.roles);
  const current = choice && views.includes(choice) ? choice : views[0];

  return (
    <div className="page-stack">
      <nav
        className="subtabs"
        role="tablist"
        aria-label="Innovation views"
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
            {INNOVATION_VIEW_LABELS[view]}
          </button>
        ))}
      </nav>

      <div role="tabpanel" key={current}>
        {current === 'my-initiatives' && <MyInitiativesView />}
        {current === 'approvals' && <InitiativeApprovalsView />}
        {current === 'training' && <TrainingView />}
        {current === 'schedule-training' && (
          <Placeholder title="Schedule training" text="Schedule a training session for one of the university's tools." />
        )}
      </div>
    </div>
  );
}

/** Stands in for a view that a later step builds. */
function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <div className="page-stack">
      <PageHead eyebrow="Innovation" title={title} text={text} />
      <p className="empty">This page is not built yet.</p>
    </div>
  );
}
