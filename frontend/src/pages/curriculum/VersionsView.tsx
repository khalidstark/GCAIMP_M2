import { useState } from 'react';
import { component3Api } from '../../api/component3';
import { problemOf } from '../../api/component5';
import { Notice, type NoticeState } from '../../components/Notice';
import { StatusChip } from '../../components/StatusChip';
import { formatDate } from '../../lib/format';
import { nextFilter } from '../../lib/listFilter';
import type { StatusTone } from '../../lib/proposalStatus';
import { useLoad } from '../../lib/useLoad';
import type { VersionChangeRow, VersionCourseRow, VersionRow, VersionStatus } from '../../types/component3';
import { ExpandableRow } from './ExpandableRow';
import { KpiRow, type KpiItem } from './KpiRow';
import { PageHead } from './PageHead';

const VERSION_TONE: Record<VersionStatus, StatusTone> = {
  Draft: 'amber',
  Active: 'green',
  Archived: 'grey',
};

const versionKey = (v: Pick<VersionRow, 'ProgramID' | 'VersionLabel' | 'AcademicYear'>) =>
  `${v.ProgramID}|${v.VersionLabel}|${v.AcademicYear}`;

export function VersionsView() {
  const versions = useLoad(() => component3Api.versions({ mineOnly: true }), []);
  const [filter, setFilter] = useState<string>('all');
  const [notice, setNotice] = useState<NoticeState>(null);

  const rows = versions.data ?? [];

  const activeByProgram = new Map<number, VersionRow>();
  for (const row of rows) if (row.Status === 'Active') activeByProgram.set(row.ProgramID, row);

  const counts = {
    Draft: rows.filter((r) => r.Status === 'Draft').length,
    Active: rows.filter((r) => r.Status === 'Active').length,
    Archived: rows.filter((r) => r.Status === 'Archived').length,
  };

  const items: KpiItem[] = [
    { key: 'Draft', label: 'Drafts to approve', value: counts.Draft, icon: 'clock', tone: 'amber', hint: 'Waiting for your approval' },
    { key: 'Active', label: 'Active', value: counts.Active, icon: 'check', tone: 'green', hint: 'One per program' },
    { key: 'Archived', label: 'Archived', value: counts.Archived, icon: 'layers', tone: 'lav', hint: 'Superseded versions' },
  ];

  const visible = rows.filter((r) => filter === 'all' || r.Status === filter);

  return (
    <div className="page-stack">
      <PageHead
        eyebrow="Curriculum · Versions"
        title="Curriculum versions"
        text="Approve a draft to make it the active curriculum. The previous active version is archived."
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />
      {versions.error && <Notice notice={{ kind: 'error', problem: versions.error }} onClose={() => undefined} />}

      <KpiRow items={items} total={rows.length} active={filter} onSelect={(key) => setFilter(nextFilter(filter, key))} />

      <section className="panel">
        <div className="panel-header">
          <h3>{filter === 'all' ? 'Versions in your faculty' : items.find((i) => i.key === filter)?.label}</h3>
          <span className="row-count">{visible.length} of {rows.length}</span>
        </div>

        {versions.loading && !versions.data && <p className="muted">Loading versions…</p>}
        {!versions.loading && rows.length === 0 && <p className="empty">No curriculum versions belong to your faculty.</p>}

        <div className="faculty-list">
          {visible.map((version, index) => (
            <ExpandableRow
              key={versionKey(version)}
              index={index}
              kicker={version.ProgramName}
              title={`${version.VersionLabel} · ${version.AcademicYear}`}
              meta={version.Status === 'Active' && version.ApprovalDate
                ? `Active since ${formatDate(version.ApprovalDate)} · ${version.EffectivePeriod}`
                : version.EffectivePeriod}
              trailing={<StatusChip label={version.Status} tone={VERSION_TONE[version.Status]} />}
            >
              <VersionDetail
                version={version}
                active={activeByProgram.get(version.ProgramID) ?? null}
                onNotice={setNotice}
                onApproved={() => versions.reload()}
              />
            </ExpandableRow>
          ))}
        </div>
      </section>
    </div>
  );
}

function VersionDetail({ version, active, onNotice, onApproved }: {
  version: VersionRow;
  active: VersionRow | null;
  onNotice: (notice: NoticeState) => void;
  onApproved: () => void;
}) {
  const isDraft = version.Status === 'Draft';
  // Only a draft is compared, and only against the program's active version.
  const baseline = isDraft ? active : null;

  const courses = useLoad(
    () => component3Api.versionCourses(version.ProgramID, { label: version.VersionLabel, year: version.AcademicYear }),
    [version.ProgramID, version.VersionLabel, version.AcademicYear],
  );

  const changes = useLoad(
    () =>
      baseline
        ? component3Api.compareVersions(
            version.ProgramID,
            { label: baseline.VersionLabel, year: baseline.AcademicYear },
            { label: version.VersionLabel, year: version.AcademicYear },
          )
        : Promise.resolve([] as VersionChangeRow[]),
    [version.ProgramID, version.VersionLabel, version.AcademicYear, baseline?.VersionLabel, baseline?.AcademicYear],
    baseline !== null,
  );

  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function approve() {
    setBusy(true);
    try {
      const result = await component3Api.approveVersion({
        programID: version.ProgramID,
        versionLabel: version.VersionLabel,
        academicYear: version.AcademicYear,
      });
      onNotice({ kind: 'success', text: result.message });
      setConfirming(false);
      onApproved();
    } catch (err) {
      onNotice({ kind: 'error', problem: problemOf(err) });
    } finally {
      setBusy(false);
    }
  }

  const groups = groupBySemester(courses.data ?? []);
  const consequence = active
    ? `This archives ${active.VersionLabel} · ${active.AcademicYear} and makes ${version.VersionLabel} · ${version.AcademicYear} the active curriculum.`
    : `No version is active yet, so nothing is archived. ${version.VersionLabel} · ${version.AcademicYear} becomes the active curriculum.`;

  return (
    <div className="version-detail">
      {courses.error && <Notice notice={{ kind: 'error', problem: courses.error }} onClose={() => undefined} />}

      <h4>Courses by study semester</h4>
      {groups.length === 0 && !courses.loading && <p className="muted small">This version has no courses yet.</p>}
      <div className="sem-grid">
        {groups.map(([semester, list]) => (
          <div key={semester} className="sem-card">
            <small>Semester {semester}</small>
            <ul>
              {list.map((c) => (
                <li key={c.CourseCode}>
                  <strong>{c.CourseCode}</strong> {c.Title}
                  {!c.IsMandatory && <span className="muted small"> · elective</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {baseline && (
        <>
          <h4>Compared with {baseline.VersionLabel} · {baseline.AcademicYear} (active)</h4>
          {changes.error && <Notice notice={{ kind: 'error', problem: changes.error }} onClose={() => undefined} />}
          {changes.data && changes.data.length === 0 && (
            <p className="muted small">No course changes against the active version.</p>
          )}
          <div className="diff-list">
            {changes.data?.map((change) => (
              <div key={`${change.ChangeType}-${change.CourseCode}`} className="diff-row">
                <span className="diff-chip" data-kind={change.ChangeType}>{change.ChangeType}</span>
                <strong>{change.CourseCode}</strong>
                <span className="muted small">{describeChange(change)}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {isDraft && !confirming && (
        <div className="form-actions detail-foot">
          <button type="button" className="btn btn-primary" onClick={() => setConfirming(true)}>
            Approve as active version
          </button>
        </div>
      )}

      {isDraft && confirming && (
        <div className="confirm-box" role="alertdialog" aria-label="Confirm approval">
          <p><strong>Approve this version?</strong> {consequence}</p>
          <div className="confirm-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)} disabled={busy}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={approve} disabled={busy}>
              {busy && <span className="spinner" aria-hidden="true" />}
              {busy ? 'Approving…' : 'Yes, approve'}
            </button>
          </div>
        </div>
      )}

      {!isDraft && (
        <p className="muted small detail-foot">
          {version.Status === 'Active' ? 'This is the active curriculum.' : 'This version was superseded and is read-only.'}
        </p>
      )}
    </div>
  );
}

function groupBySemester(courses: VersionCourseRow[]): [number, VersionCourseRow[]][] {
  const map = new Map<number, VersionCourseRow[]>();
  for (const course of courses) {
    const list = map.get(course.StudySemesterNo) ?? [];
    list.push(course);
    map.set(course.StudySemesterNo, list);
  }
  return [...map.entries()].sort(([a], [b]) => a - b);
}

function describeChange(change: VersionChangeRow): string {
  if (change.ChangeType === 'Added') return `added in semester ${change.NewStudySemester}`;
  if (change.ChangeType === 'Removed') return `removed (was semester ${change.OldStudySemester})`;
  return `moved from semester ${change.OldStudySemester} to ${change.NewStudySemester}`;
}
