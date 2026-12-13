import { useState, type CSSProperties } from 'react';
import type { Session } from '../api/component5';
import { INNOVATION_VIEW_LABELS, visibleInnovationViews, type InnovationViewKey } from '../lib/innovationViews';
import { InitiativeApprovalsView } from './innovation/InitiativeApprovalsView';
import { MyInitiativesView } from './innovation/MyInitiativesView';
import { ScheduleTrainingView } from './innovation/ScheduleTrainingView';
import { TrainingView } from './innovation/TrainingView';
import '../component4.css';

interface Props {
  session: Session | null;
  initialView?: InnovationViewKey;
}

/**
 * Hosts Component 4 (Innovation Initiatives & Training). Each member sees only the sub-tabs
 * their roles allow, so a page is never reachable just by picking a tab that is not theirs.
 */
export function InnovationPage({ session, initialView }: Props) {
  const [choice, setChoice] = useState<InnovationViewKey | undefined>(initialView);
  // Set when "See it in Training" opens the Training tab on a particular tool.
  const [trainingToolId, setTrainingToolId] = useState<number | undefined>(undefined);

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
        {current === 'training' && <TrainingView initialToolId={trainingToolId} />}
        {current === 'schedule-training' && (
          <ScheduleTrainingView
            onOpenTraining={(toolId) => {
              setTrainingToolId(toolId);
              setChoice('training');
            }}
          />
        )}
      </div>
    </div>
  );
}
