import { useState, type CSSProperties } from 'react';
import { component4Api } from '../api/component4';
import type { Session } from '../api/component5';
import { useLoad } from '../lib/useLoad';
import { INNOVATION_VIEW_LABELS, visibleInnovationViews, type InnovationViewKey } from '../lib/innovationViews';
import { PageHead } from './curriculum/PageHead';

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
        {current === 'my-initiatives' && (
          <Placeholder
            title="My initiatives"
            text="Register innovation initiatives for your course offerings and track their milestones."
          />
        )}
        {current === 'approvals' && (
          <Placeholder
            title="Initiative approvals"
            text="Approve, reject or return initiatives from your faculty, or escalate them to University Management."
          />
        )}
        {current === 'training' && <TrainingToolsPreview />}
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

/** Lists the tools so the Training tab is useful now; step 7 adds sessions and registration. */
function TrainingToolsPreview() {
  const { data: tools, error, loading } = useLoad(() => component4Api.tools(), []);

  return (
    <div className="page-stack">
      <PageHead eyebrow="Innovation" title="Training" text="Tools you can be trained on." />
      {loading && <p className="muted">Loading tools…</p>}
      {error && (
        <p className="error-text">
          {error.message} {error.reason} {error.steps}
        </p>
      )}
      {tools && tools.length === 0 && <p className="empty">No tools have been added yet.</p>}
      {tools && tools.length > 0 && (
        <section className="panel">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Tool</th>
                  <th>Category</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {tools.map((tool) => (
                  <tr key={tool.ToolID}>
                    <td>{tool.Name}</td>
                    <td>{tool.Category ?? '—'}</td>
                    <td>{tool.Status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
