import { useLayoutEffect, useRef, useState } from 'react';
import { component4Api } from '../../api/component4';
import { problemOf } from '../../api/component5';
import { Notice, type NoticeState } from '../../components/Notice';
import { formatDate } from '../../lib/format';
import { sessionAction, sessionPlace } from '../../lib/initiatives';
import { play, sendStub } from '../../lib/motion';
import { useLoad } from '../../lib/useLoad';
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
  const tray = useRef<HTMLDivElement>(null);
  const torn = useRef<{ id: number; from: DOMRect } | null>(null);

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

  // The part torn off the ticket travels to its place under "My training".
  useLayoutEffect(() => {
    const flight = torn.current;
    const stub = flight && tray.current?.querySelector<HTMLElement>(`[data-stub="${flight.id}"]`);
    if (!flight || !stub || !tray.current) return;
    torn.current = null;
    void play(stub, [{ opacity: 0 }, { opacity: 1 }], { delay: 600, duration: 220 });
    void sendStub(tray.current, flight.from, stub.getBoundingClientRect(), ['#fff4cc', '#f5c93b']);
  }, [mine.data]);

  return (
    <div className="page-stack">
      <PageHead
        title="Training"
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />
      {tools.error && <Notice notice={{ kind: 'error', problem: tools.error }} />}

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
        {sessions.error && <Notice notice={{ kind: 'error', problem: sessions.error }} />}
        {sessions.loading && !sessions.data && <p className="muted">Loading sessions…</p>}
        {sessions.data && sessions.data.length === 0 && (
          <p className="empty">No upcoming sessions for {tool?.Name ?? 'this tool'}. Choose another tool, or check again later.</p>
        )}

        {sessions.data && sessions.data.length > 0 && (
          <div className="gx">
            <div className="tickets" role="table" aria-label="Upcoming sessions">
              {sessions.data.map((row) => {
                const action = sessionAction(row);
                const booked = action === 'registered';
                return (
                  <article key={row.SessionID} className={booked ? 'ticket torn' : 'ticket'} role="row" data-ticket={row.SessionID}>
                    <div className="tmain" role="cell">
                      <h4>{row.Title}</h4>
                      <p className="meta">
                        {formatDate(row.SessionDate)}{row.DurationMinutes && `, ${row.DurationMinutes} minutes`}<br />
                        <span>{sessionPlace(row)}</span>
                        {isWebLink(row.MeetingLink) && <>{' '}<a href={row.MeetingLink} target="_blank" rel="noopener noreferrer">Meeting link</a></>}
                      </p>
                      <div className="foot">
                        <span>{row.Topic}{row.Topic && row.Trainer && <br />}{row.Trainer && `with ${row.Trainer}`}</span>
                        {booked && <span className="chip green">Registered</span>}
                      </div>
                    </div>
                    <div className={action === 'full' ? 'tstub full' : 'tstub'} role="cell">
                      <div><small>Seats left</small><strong>{row.RemainingSeats} of {row.Capacity}</strong></div>
                      {action === 'full' && <small>Full</small>}
                      {action !== 'full' && !booked && (
                        <button
                          type="button"
                          className="btn btn-primary sm"
                          disabled={busy !== null}
                          onClick={(event) => {
                            const stub = event.currentTarget.closest('.tstub');
                            if (stub) torn.current = { id: row.SessionID, from: stub.getBoundingClientRect() };
                            void act(row.SessionID, component4Api.registerForSession);
                          }}
                          aria-label={`Register for ${row.Title}`}
                        >
                          {busy === row.SessionID ? 'Saving…' : 'Register'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h3>My training</h3>
          <span className="row-count">{mine.data?.length ?? 0} sessions</span>
        </div>

        {mine.error && <Notice notice={{ kind: 'error', problem: mine.error }} />}
        {mine.data && mine.data.length === 0 && <p className="empty">You have not registered for any training yet.</p>}

        {mine.data && mine.data.length > 0 && (
          <div className="gx" ref={tray}>
            <div className="stubs" role="table" aria-label="My training">
              {mine.data.map((row) => (
                <div key={row.SessionID} className={row.CanCancel === 1 ? 'stub' : 'stub over'} role="row" data-stub={row.SessionID}>
                  <div role="cell">{row.Title}<span>{formatDate(row.SessionDate)}, {row.ToolName}, {row.Status}</span></div>
                  {row.CanCancel === 1 && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => act(row.SessionID, component4Api.cancelRegistration)}
                      aria-label={`Cancel registration for ${row.Title}`}
                    >
                      {busy === row.SessionID ? 'Cancelling…' : 'Cancel'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
