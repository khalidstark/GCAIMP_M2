import { useEffect, useState } from 'react';
import { component5Api, problemOf, ROLES, type Session } from '../api/component5';
import { Notice, type NoticeState } from '../components/Notice';
import type { SqlRow } from '../types/gcaimp';

function pct(value: unknown) {
  return value === null || value === undefined ? '—' : `${Math.round(Number(value))}%`;
}

export function DashboardsPage({ session }: { session: Session }) {
  const [semesters, setSemesters] = useState<SqlRow[]>([]);
  const [semesterId, setSemesterId] = useState<number | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);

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

  return (
    <div className="page-stack">
      <div className="page-head">
        <div>
          <p className="eyebrow">Dashboards &amp; reporting</p>
          <h2>{isManagement ? 'University overview' : `${session.facultyName ?? 'Faculty'} dashboard`}</h2>
        </div>
        <label className="inline-select">
          Semester
          <select value={semesterId ?? ''} onChange={(e) => setSemesterId(Number(e.target.value))}>
            {semesters.map((s) => (
              <option key={String(s.SemesterID)} value={String(s.SemesterID)}>{s.Label}</option>
            ))}
          </select>
        </label>
      </div>

      <Notice notice={notice} onClose={() => setNotice(null)} />

      {semesterId !== null && isDean && <FacultyDashboard semesterId={semesterId} />}
      {semesterId !== null && isManagement && <UniversityDashboard semesterId={semesterId} />}
      {isManagement && <ToolAdoption />}
    </div>
  );
}

function FacultyDashboard({ semesterId }: { semesterId: number }) {
  const [data, setData] = useState<SqlRow | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);

  useEffect(() => {
    component5Api
      .facultyDashboard(semesterId)
      .then((row) => { setData(row); setNotice(null); })
      .catch((err) => { setData(null); setNotice({ kind: 'error', problem: problemOf(err) }); });
  }, [semesterId]);

  return (
    <>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      {data && (
        <section className="kpi-grid">
          <Kpi label="Active initiatives" value={data.ActiveInitiatives} hint="Approved or in progress" />
          <Kpi label="Pending approvals" value={data.PendingApprovals} hint="Proposals and initiatives awaiting a decision" tone="warn" />
          <Kpi label="Overdue milestones" value={data.OverdueMilestones} hint="Past due and not completed" tone="bad" />
          <Kpi label="Assessments meeting target" value={pct(data.PctAssessmentsMetTarget)} hint="Share of ILO assessments" tone="good" />
        </section>
      )}
    </>
  );
}

function UniversityDashboard({ semesterId }: { semesterId: number }) {
  const [rows, setRows] = useState<SqlRow[]>([]);
  const [notice, setNotice] = useState<NoticeState>(null);

  useEffect(() => {
    component5Api
      .universityDashboard(semesterId)
      .then((data) => { setRows(data); setNotice(null); })
      .catch((err) => { setRows([]); setNotice({ kind: 'error', problem: problemOf(err) }); });
  }, [semesterId]);

  const sum = (key: string) => rows.reduce((total, r) => total + Number(r[key] ?? 0), 0);

  return (
    <>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <section className="kpi-grid">
        <Kpi label="Initiatives this semester" value={sum('TotalInitiatives')} />
        <Kpi label="Waiting for approval" value={sum('PendingApproval')} tone="warn" />
        <Kpi label="Escalated to you" value={sum('Escalated')} tone="bad" />
        <Kpi label="Approved or running" value={sum('Approved') + sum('InProgress')} tone="good" />
      </section>

      <section className="panel">
        <h3>Initiatives by faculty</h3>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Faculty</th>
                <th className="num">Draft</th>
                <th className="num">Pending</th>
                <th className="num">Returned</th>
                <th className="num">Escalated</th>
                <th className="num">Approved</th>
                <th className="num">In progress</th>
                <th className="num">Completed</th>
                <th className="num">Rejected</th>
                <th className="num">Approval rate</th>
                <th className="num">Feedback</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={String(r.FacultyID)}>
                  <td>{r.Faculty}</td>
                  <td className="num">{r.Draft}</td>
                  <td className="num">{r.PendingApproval}</td>
                  <td className="num">{r.Returned}</td>
                  <td className="num">{r.Escalated}</td>
                  <td className="num">{r.Approved}</td>
                  <td className="num">{r.InProgress}</td>
                  <td className="num">{r.Completed}</td>
                  <td className="num">{r.Rejected}</td>
                  <td className="num">{pct(r.ApprovalRate)}</td>
                  <td className="num">{r.AvgFeedbackRating === null ? '—' : `${Number(r.AvgFeedbackRating).toFixed(1)} / 5`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function ToolAdoption() {
  const [rows, setRows] = useState<SqlRow[]>([]);
  const [notice, setNotice] = useState<NoticeState>(null);

  useEffect(() => {
    component5Api.toolAdoption().then(setRows).catch((err) => setNotice({ kind: 'error', problem: problemOf(err) }));
  }, []);

  const most = Math.max(1, ...rows.map((r) => Number(r.NumberOfInitiatives)));

  return (
    <section className="panel">
      <h3>Tool adoption</h3>
      <p className="muted">How many initiatives use each tool, across how many faculties, and how many members are trained on it.</p>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Tool</th>
              <th>Status</th>
              <th>Initiatives</th>
              <th className="num">Faculties</th>
              <th className="num">Trained members</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r.ToolID)}>
                <td>{r.ToolName}</td>
                <td><span className={`status status-${String(r.Status).toLowerCase()}`}>{r.Status}</span></td>
                <td>
                  <div className="bar-cell">
                    <div className="bar" style={{ width: `${(Number(r.NumberOfInitiatives) / most) * 100}%` }} />
                    <span>{r.NumberOfInitiatives}</span>
                  </div>
                </td>
                <td className="num">{r.NumberOfFaculties}</td>
                <td className="num">{r.NumberOfTrainedMembers}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Kpi({ label, value, hint, tone }: { label: string; value: unknown; hint?: string; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <div className={`kpi ${tone ? `kpi-${tone}` : ''}`}>
      <span className="kpi-label">{label}</span>
      <strong className="kpi-value">{String(value ?? '—')}</strong>
      {hint && <span className="kpi-hint">{hint}</span>}
    </div>
  );
}
