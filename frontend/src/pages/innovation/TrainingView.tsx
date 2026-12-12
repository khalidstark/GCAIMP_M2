import { useState } from 'react';
import { component4Api } from '../../api/component4';
import { problemOf } from '../../api/component5';
import { Notice, type NoticeState } from '../../components/Notice';
import { StatusChip } from '../../components/StatusChip';
import { formatDate } from '../../lib/format';
import { sessionAction, sessionPlace } from '../../lib/initiatives';
import { useLoad } from '../../lib/useLoad';
import type { TrainingSessionRow } from '../../types/component4';
import { PageHead } from '../curriculum/PageHead';

/** Only real web links become clickable. */
const isWebLink = (value: string | null): value is string => !!value && /^https?:\/\//i.test(value);

/**
 * The "Training" tab, open to every member (spec: Training b and c): pick a tool, see its upcoming
 * sessions, and register. "My training" lists the member's sessions and cancels future ones.
 */
interface Props {
  /** Tool to show first, for example the one a dean just scheduled a session for. */
  initialToolId?: number;
}

export function TrainingView({ initialToolId }: Props) {
  const tools = useLoad(component4Api.tools, []);
  const [chosenTool, setChosenTool] = useState<number | null>(initialToolId ?? null);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [busy, setBusy] = useState<number | null>(null);

  // Until the member picks one (or another tab picks one), show the first approved tool.
  const toolId = chosenTool ?? tools.data?.find((t) => t.Status === 'Approved')?.ToolID ?? tools.data?.[0]?.ToolID ?? null;
  const tool = tools.data?.find((t) => t.ToolID === toolId) ?? null;

  const sessions = useLoad(() => component4Api.toolSessions(toolId ?? 0), [toolId], toolId !== null);
  const mine = useLoad(component4Api.myTraining, []);

  async function act(sessionId: number, call: (id: number) => Promise<{ message: string }>) {
    setBusy(sessionId);
    try {
      const result = await call(sessionId);
      setNotice({ kind: 'success', text: result.message });
      sessions.reload();
      mine.reload();
    } catch (err) {
      setNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(null);
    }
  }

  function actionCell(row: TrainingSessionRow) {
    const action = sessionAction(row);
    if (action === 'registered') return <StatusChip label="Registered" tone="green" />;
    if (action === 'full') return <StatusChip label="Full" tone="grey" />;
    return (
      <button
        type="button"
        className="btn btn-primary"
        disabled={busy !== null}
        onClick={() => act(row.SessionID, component4Api.registerForSession)}
        aria-label={`Register for ${row.Title}`}
      >
        {busy === row.SessionID ? 'Registering…' : 'Register'}
      </button>
    );
  }

  return (
    <div className="page-stack">
      <PageHead
        eyebrow="Innovation · Training"
        title="Training"
        text="Find upcoming training sessions for the university's educational and AI tools, and register for them."
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />
      {tools.error && <Notice notice={{ kind: 'error', problem: tools.error }} onClose={() => undefined} />}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h3>Upcoming sessions</h3>
            {tool?.Description && <p className="muted small">{tool.Description}</p>}
          </div>
          <label className="inline-select">
            Tool
            <select value={toolId ?? ''} onChange={(e) => setChosenTool(Number(e.target.value))} disabled={!tools.data}>
              {tools.data?.map((t) => (
                <option key={t.ToolID} value={t.ToolID}>
                  {t.Name}{t.Status === 'Approved' ? '' : ` (${t.Status})`}
                </option>
              ))}
            </select>
          </label>
        </div>

        {tools.data && tools.data.length === 0 && <p className="empty">No tools have been added yet.</p>}
        {sessions.error && <Notice notice={{ kind: 'error', problem: sessions.error }} onClose={() => undefined} />}
        {sessions.loading && !sessions.data && <p className="muted">Loading sessions…</p>}
        {sessions.data && sessions.data.length === 0 && (
          <p className="empty">No upcoming sessions for {tool?.Name ?? 'this tool'}. Choose another tool, or check again later.</p>
        )}

        {sessions.data && sessions.data.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Date</th>
                  <th>Where</th>
                  <th>Trainer</th>
                  <th>Seats left</th>
                  <th aria-label="Registration" />
                </tr>
              </thead>
              <tbody>
                {sessions.data.map((row) => (
                  <tr key={row.SessionID}>
                    <td>
                      <strong>{row.Title}</strong>
                      {row.Topic && <div className="muted small">{row.Topic}</div>}
                    </td>
                    <td>
                      {formatDate(row.SessionDate)}
                      {row.DurationMinutes && <div className="muted small">{row.DurationMinutes} min</div>}
                    </td>
                    <td>
                      {sessionPlace(row)}
                      {isWebLink(row.MeetingLink) && (
                        <div className="small">
                          <a href={row.MeetingLink} target="_blank" rel="noopener noreferrer">Meeting link</a>
                        </div>
                      )}
                    </td>
                    <td>{row.Trainer ?? '—'}</td>
                    <td>{row.RemainingSeats} of {row.Capacity}</td>
                    <td>{actionCell(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h3>My training</h3>
          <span className="row-count">{mine.data?.length ?? 0} sessions</span>
        </div>

        {mine.error && <Notice notice={{ kind: 'error', problem: mine.error }} onClose={() => undefined} />}
        {mine.data && mine.data.length === 0 && <p className="empty">You have not registered for any training yet.</p>}

        {mine.data && mine.data.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Tool</th>
                  <th>Date</th>
                  <th>Mode</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {mine.data.map((row) => (
                  <tr key={row.SessionID}>
                    <td>{row.Title}</td>
                    <td>{row.ToolName}</td>
                    <td>{formatDate(row.SessionDate)}</td>
                    <td>{row.Mode ?? '—'}</td>
                    <td><StatusChip label={row.Status} tone={row.Status === 'Completed' ? 'green' : 'lav'} /></td>
                    <td>
                      {row.CanCancel === 1 && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={busy !== null}
                          onClick={() => act(row.SessionID, component4Api.cancelRegistration)}
                          aria-label={`Cancel registration for ${row.Title}`}
                        >
                          {busy === row.SessionID ? 'Cancelling…' : 'Cancel'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
