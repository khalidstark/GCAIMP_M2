import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { component5Api, problemOf, ROLES, type Session } from '../api/component5';
import type { TabKey } from '../App';
import { Icon } from '../components/Icon';
import { Kpi } from '../components/Kpi';
import { Notice, type NoticeState } from '../components/Notice';
import type { CurriculumViewKey } from '../lib/curriculumViews';
import type { SqlRow } from '../types/gcaimp';

type Navigate = (tab: TabKey, view?: CurriculumViewKey) => void;

interface Props {
  session: Session;
  onNavigate: Navigate;
  onCountChange: () => void;
}

const num = (value: unknown) => Number(value ?? 0);

export function DashboardsPage({ session, onNavigate, onCountChange }: Props) {
  const [semesters, setSemesters] = useState<SqlRow[]>([]);
  const [semesterId, setSemesterId] = useState<number | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [replay, setReplay] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    component5Api
      .semesters()
      .then((rows) => {
        setSemesters(rows);
        const current = rows.find((r) => r.IsCurrent) ?? rows[0];
        if (current) setSemesterId(Number(current.SemesterID));
      })
      .catch((err) => setNotice({ kind: 'error', problem: problemOf(err) }));
  }, []);

  const isDean = session.roles.includes(ROLES.dean);
  const isManagement = session.roles.includes(ROLES.management);
  const [scope, setScope] = useState<'university' | 'faculty'>('university');
  const activeIsManagement = isManagement && (!isDean || scope === 'university');
  const semesterLabel = String(semesters.find((s) => Number(s.SemesterID) === semesterId)?.Label ?? '');

  return (
    <div className="dash">
      <div className="dash-main">
        <Notice notice={notice} onClose={() => setNotice(null)} />

        <ReportHero
          eyebrow={semesterLabel || 'Dashboard'}
          light={activeIsManagement ? 'See every faculty' : 'Your faculty,'}
          bold={activeIsManagement ? 'at a glance' : 'this semester'}
          text={activeIsManagement ? 'Initiatives, approvals and tool adoption this semester.' : `${session.facultyName ?? 'Faculty'}: initiatives, approvals and outcomes.`}
          open={reportOpen}
          onReady={() => { setReplay((r) => r + 1); setReportOpen(true); }}
          onClose={() => setReportOpen(false)}
        />

        {semesterId !== null && (
          <FullReport
            open={reportOpen}
            semesterId={semesterId}
            semesterLabel={semesterLabel}
            isManagement={activeIsManagement}
            onClose={() => setReportOpen(false)}
          />
        )}

        <div className="section-head">
          <h3>This semester</h3>
          <div className="row-actions">
            {isDean && isManagement && (
              <div className="general-tab-list" role="tablist" aria-label="Dashboard scope">
                <button type="button" role="tab" aria-selected={scope === 'university'} onClick={() => setScope('university')}>University</button>
                <button type="button" role="tab" aria-selected={scope === 'faculty'} onClick={() => setScope('faculty')}>My faculty</button>
              </div>
            )}
            <label className="pill-select">
              <Icon name="calendar" size={16} />
              <select value={semesterId ?? ''} onChange={(e) => setSemesterId(Number(e.target.value))} aria-label="Semester">
                {semesters.map((s) => (
                  <option key={String(s.SemesterID)} value={String(s.SemesterID)}>{s.Label}</option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {semesterId !== null && activeIsManagement && <UniversityDashboard semesterId={semesterId} replay={replay} onNavigate={onNavigate} />}
        {semesterId !== null && !activeIsManagement && <FacultyDashboard semesterId={semesterId} replay={replay} onNavigate={onNavigate} />}
      </div>

      <aside className="dash-side">
        <NotificationsPreview onNavigate={onNavigate} onCountChange={onCountChange} />
        {activeIsManagement ? <TopToolCard /> : null}
        <button type="button" className="amber-card" onClick={() => onNavigate('notifications')}>
          <span className="amber-head">
            {activeIsManagement ? 'Broadcast an announcement' : 'Open your inbox'}
            <Icon name="arrow" size={18} />
          </span>
          <span className="amber-body">
            <span className="amber-tile"><Icon name="megaphone" size={24} /></span>
            <span>
              <strong>{activeIsManagement ? 'Reach every member of a role' : 'Decisions on your items'}</strong>
              <small>{activeIsManagement ? 'Deans, reviewers, instructors…' : 'Approvals, returns and escalations'}</small>
            </span>
          </span>
        </button>
      </aside>
    </div>
  );
}

/* ---------- Hero with the "build report" animation ---------- */

const BAR_HEIGHTS = [26, 43, 60, 79, 100];

function ReportHero({ eyebrow, light, bold, text, open, onReady, onClose }: {
  eyebrow: string; light: string; bold: string; text: string; open: boolean; onReady: () => void; onClose: () => void;
}) {
  const [building, setBuilding] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const phase = building ? 'building' : open ? 'ready' : 'idle';

  function press() {
    if (building) return;
    if (open) {
      onClose();
      return;
    }
    setBuilding(true);
    timer.current = window.setTimeout(() => {
      setBuilding(false);
      onReady();
    }, 1100);
  }

  const label = phase === 'idle' ? 'Open full report' : phase === 'building' ? 'Building report…' : 'Hide report';

  return (
    <section className={`hero hero-${phase}`}>
      <div className="hero-copy">
        <p className="hero-eyebrow">{eyebrow}</p>
        <h2><span>{light}</span><strong>{bold}</strong></h2>
        <p className="hero-text">{text}</p>
        <button type="button" className="hero-btn" onClick={press} aria-expanded={open}>
          <span className="hero-btn-label" key={phase}>{label}</span>
          <span className="hero-btn-icon" key={`icon-${phase}`}>
            {phase === 'ready' ? <Icon name="check" size={18} stroke={3} /> : <Icon name="arrow" size={18} />}
          </span>
          <span className="hero-btn-progress" />
        </button>
      </div>

      <div className="hero-art" aria-hidden="true">
        <span className="hero-scan" />
        <span className="hero-sun" />
        <span className="hero-badge"><i />+18% approvals</span>
        <span className="hero-spark s1" /><span className="hero-spark s2" /><span className="hero-spark s3" />
        {BAR_HEIGHTS.map((h, i) => (
          <span key={i} className="hero-bar" style={{ '--h': h, '--i': i } as CSSProperties} />
        ))}
      </div>
    </section>
  );
}

/* ---------- Full report: slides open under the hero ---------- */

const humanize = (key: string) =>
  key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/Pct/g, '%').replace(/Avg/g, 'Average');

const showValue = (value: unknown) => {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'number' && !Number.isInteger(value)) return value.toFixed(1);
  return String(value);
};

function FullReport({ open, semesterId, semesterLabel, isManagement, onClose }: {
  open: boolean; semesterId: number; semesterLabel: string; isManagement: boolean; onClose: () => void;
}) {
  const [rows, setRows] = useState<SqlRow[]>([]);
  const [notice, setNotice] = useState<NoticeState>(null);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const request = isManagement
      ? component5Api.universityDashboard(semesterId)
      : component5Api.facultyDashboard(semesterId).then((row) => (row ? [row] : []));
    request
      .then((data) => { setRows(data); setNotice(null); })
      .catch((err) => { setRows([]); setNotice({ kind: 'error', problem: problemOf(err) }); });
    const scroll = window.setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 1500);
    return () => window.clearTimeout(scroll);
  }, [open, semesterId, isManagement]);

  const columns = rows.length > 0 ? Object.keys(rows[0]).filter((k) => !k.endsWith('ID')) : [];

  return (
    <section ref={ref} className={open ? 'report open' : 'report'} aria-hidden={!open}>
      <div>
        <div className="report-inner">
          <div className="panel-header">
            <div>
              <p className="eyebrow">Full report · {semesterLabel}</p>
              <h3>{isManagement ? 'Every faculty, every status' : 'Your faculty in numbers'}</h3>
            </div>
            <button type="button" className="btn btn-ghost" onClick={onClose} tabIndex={open ? 0 : -1}>Close</button>
          </div>
          <Notice notice={notice} onClose={() => setNotice(null)} />
          {rows.length === 0 && !notice && <p className="empty">No data for this semester.</p>}

          {isManagement && rows.length > 0 && (
            <div className="table-scroll">
              <table className="report-table">
                <thead>
                  <tr>{columns.map((c) => <th key={c} className={c === 'Faculty' ? '' : 'num'}>{humanize(c)}</th>)}</tr>
                </thead>
                <tbody key={String(open)}>
                  {rows.map((r, i) => (
                    <tr key={String(r.FacultyID ?? i)} style={{ '--i': i } as CSSProperties}>
                      {columns.map((c) => <td key={c} className={c === 'Faculty' ? '' : 'num'}>{showValue(r[c])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!isManagement && rows.length > 0 && (
            <dl className="report-facts" key={String(open)}>
              {columns.map((c, i) => (
                <div key={c} style={{ '--i': i } as CSSProperties}>
                  <dt>{humanize(c)}</dt>
                  <dd>{showValue(rows[0][c])}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </div>
    </section>
  );
}

/* ---------- University Management ---------- */

function UniversityDashboard({ semesterId, replay, onNavigate }: { semesterId: number; replay: number; onNavigate: Navigate }) {
  const [rows, setRows] = useState<SqlRow[]>([]);
  const [notice, setNotice] = useState<NoticeState>(null);

  useEffect(() => {
    component5Api
      .universityDashboard(semesterId)
      .then((data) => { setRows(data); setNotice(null); })
      .catch((err) => { setRows([]); setNotice({ kind: 'error', problem: problemOf(err) }); });
  }, [semesterId]);

  const sum = (key: string) => rows.reduce((total, r) => total + num(r[key]), 0);
  const total = sum('TotalInitiatives');
  const share = (n: number) => (total === 0 ? 0 : (n / total) * 100);

  return (
    <>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="kpi-row" key={`${semesterId}-${replay}`}>
        <Kpi index={0} label="Initiatives" value={total} icon="layers" tone="amber" fill={100} hint="Across all faculties" />
        <Kpi index={1} label="Waiting for approval" value={sum('PendingApproval')} icon="clock" tone="lav" fill={share(sum('PendingApproval'))} hint="Pending a dean's decision" />
        <Kpi index={2} label="Escalated to you" value={sum('Escalated')} icon="alert" tone="red" fill={share(sum('Escalated'))} hint="Need a university decision" onSelect={() => onNavigate('curriculum', 'escalations')} />
      </div>

      <div className="section-head"><h3>Initiatives by faculty</h3></div>
      <div className="faculty-list">
        {rows.map((r, i) => <FacultyRow key={String(r.FacultyID)} row={r} index={i} />)}
      </div>

      <ToolAdoption />
    </>
  );
}

const STATUS_KEYS: [string, string][] = [
  ['Draft', 'Draft'], ['PendingApproval', 'Pending'], ['Returned', 'Returned'], ['Escalated', 'Escalated'],
  ['Approved', 'Approved'], ['InProgress', 'In progress'], ['Completed', 'Completed'], ['Rejected', 'Rejected'],
];

function FacultyRow({ row, index }: { row: SqlRow; index: number }) {
  const [open, setOpen] = useState(false);
  const total = num(row.TotalInitiatives);
  const rate = row.ApprovalRate === null ? null : num(row.ApprovalRate);
  const facts = [`${total} initiative${total === 1 ? '' : 's'}`];
  if (num(row.Escalated) > 0) facts.push(`${row.Escalated} escalated`);
  if (row.AvgFeedbackRating !== null) facts.push(`feedback ${num(row.AvgFeedbackRating).toFixed(1)} / 5`);

  return (
    <div className={open ? 'faculty-row open' : 'faculty-row'} style={{ '--i': index } as CSSProperties}>
      <button type="button" className="faculty-main" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`thumb thumb-${index % 3}`}><i /><i /></span>
        <span className="faculty-text">
          <small>Faculty</small>
          <strong>{row.Faculty}</strong>
          <span>{facts.join(' · ')}</span>
        </span>
        <span className="faculty-rate">
          <small>{rate === null ? 'No decisions yet' : `${Math.round(rate)}% approved`}</small>
          <span className="meter"><span style={{ '--w': `${rate ?? 3}%` } as CSSProperties} /></span>
        </span>
        <span className="round-btn"><Icon name="chevron" size={18} stroke={2.4} /></span>
      </button>
      <div className="faculty-more">
        <div>
          <div className="status-chips">
            {STATUS_KEYS.map(([key, label]) => (
              <span key={key} className={num(row[key]) > 0 ? 'chip-count on' : 'chip-count'}>
                <b>{num(row[key])}</b>{label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ToolAdoption() {
  const [rows, setRows] = useState<SqlRow[]>([]);
  const [notice, setNotice] = useState<NoticeState>(null);

  useEffect(() => {
    component5Api.toolAdoption().then(setRows).catch((err) => setNotice({ kind: 'error', problem: problemOf(err) }));
  }, []);

  const most = Math.max(1, ...rows.map((r) => num(r.NumberOfInitiatives)));

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h3>Tool adoption</h3>
          <p className="muted small">Initiatives using each tool, the faculties they span, and members trained.</p>
        </div>
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="tool-list">
        {rows.map((r, i) => (
          <div key={String(r.ToolID)} className="tool-row" style={{ '--i': i } as CSSProperties}>
            <span className="tool-name">{r.ToolName}<span className={`status status-${String(r.Status).toLowerCase().replace(/\s+/g, '-')}`}>{r.Status}</span></span>
            <span className="tool-bar"><span style={{ '--w': `${(num(r.NumberOfInitiatives) / most) * 100}%` } as CSSProperties} /></span>
            <span className="tool-stat"><b>{r.NumberOfInitiatives}</b> initiatives</span>
            <span className="tool-stat"><b>{r.NumberOfFaculties}</b> faculties</span>
            <span className="tool-stat"><b>{r.NumberOfTrainedMembers}</b> trained</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function TopToolCard() {
  const [top, setTop] = useState<SqlRow | null>(null);

  useEffect(() => {
    component5Api.toolAdoption().then((rows) => setTop(rows[0] ?? null)).catch(() => setTop(null));
  }, []);

  if (!top) return null;

  return (
    <div className="insight-card">
      <span className="quote-mark">“</span>
      <p>{String(top.ToolName)} leads tool adoption.</p>
      <small>{top.NumberOfInitiatives} initiatives · {top.NumberOfFaculties} faculties · {top.NumberOfTrainedMembers} trained</small>
    </div>
  );
}

/* ---------- Dean ---------- */

function FacultyDashboard({ semesterId, replay, onNavigate }: { semesterId: number; replay: number; onNavigate: Navigate }) {
  const [data, setData] = useState<SqlRow | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);

  useEffect(() => {
    component5Api
      .facultyDashboard(semesterId)
      .then((row) => { setData(row); setNotice(null); })
      .catch((err) => { setData(null); setNotice({ kind: 'error', problem: problemOf(err) }); });
  }, [semesterId]);

  const met = data?.PctAssessmentsMetTarget === null || data === null ? null : num(data.PctAssessmentsMetTarget);

  return (
    <>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {data && (
        <div className="kpi-row four" key={`${semesterId}-${replay}`}>
          <Kpi index={0} label="Active initiatives" value={num(data.ActiveInitiatives)} icon="layers" tone="amber" fill={num(data.ActiveInitiatives) * 20} hint="Approved or in progress" />
          <Kpi index={1} label="Pending approvals" value={num(data.PendingApprovals)} icon="clock" tone="lav" fill={num(data.PendingApprovals) * 15} hint="Waiting for your decision" onSelect={() => onNavigate('curriculum', 'approvals')} />
          <Kpi index={2} label="Overdue milestones" value={num(data.OverdueMilestones)} icon="alert" tone="red" fill={num(data.OverdueMilestones) * 20} hint="Past due, not completed" />
          <Kpi index={3} label="Met target" value={met} suffix="%" icon="target" tone="green" fill={met ?? 0} hint="ILO assessments on target" />
        </div>
      )}
    </>
  );
}

/* ---------- Right column: live notifications ---------- */

function NotificationsPreview({ onNavigate, onCountChange }: { onNavigate: (tab: TabKey) => void; onCountChange: () => void }) {
  const [rows, setRows] = useState<SqlRow[]>([]);
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [popping, setPopping] = useState<number | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);

  useEffect(() => {
    Promise.all([component5Api.notifications(false), component5Api.unreadCount()])
      .then(([list, count]) => {
        setRows(list.slice(0, 4));
        setUnreadCount(count.unreadCount);
      })
      .catch((err) => {
        setRows([]);
        setNotice({ kind: 'error', problem: problemOf(err) });
      });
  }, []);

  async function markRead(id: number) {
    setPopping(id);
    setNotice(null);
    try {
      await component5Api.markRead(id);
      setRows((current) => current.map((r) => (Number(r.NotificationID) === id ? { ...r, ReadStatus: true } : r)));
      setUnreadCount((current) => (current !== null ? Math.max(0, current - 1) : null));
      setNotice({ kind: 'success', text: 'Marked as read.' });
      onCountChange();
    } catch (err) {
      setNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      window.setTimeout(() => setPopping(null), 600);
    }
  }

  const unread = unreadCount ?? rows.filter((r) => !r.ReadStatus).length;

  return (
    <div className="side-card">
      <div className="side-card-head">
        <h3>Notifications</h3>
        <span className="muted small">{unread} unread</span>
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {rows.length === 0 && !notice && <p className="muted small">Nothing yet.</p>}
      <ul className="mini-inbox">
        {rows.map((r) => {
          const id = Number(r.NotificationID);
          const read = Boolean(r.ReadStatus);
          return (
            <li key={id} className={read ? 'read' : ''}>
              <button
                type="button"
                className={`tick ${read ? 'done' : ''} ${popping === id ? 'pop' : ''}`}
                disabled={read}
                onClick={() => !read && markRead(id)}
                aria-label={read ? 'Read' : 'Mark as read'}
              >
                <Icon name="check" size={14} stroke={3.2} />
              </button>
              <span>{String(r.MessageContent)}</span>
            </li>
          );
        })}
      </ul>
      <button type="button" className="link-btn" onClick={() => onNavigate('notifications')}>
        <Icon name="plus" size={16} /> Open inbox
      </button>
    </div>
  );
}
