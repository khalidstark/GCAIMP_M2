import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { component3Api } from '../../api/component3';
import { problemOf, type ApiProblem } from '../../api/component5';
import { outcomesApi } from '../../api/outcomes';
import { SkillMap } from '../objects/SkillMap';
import type {
  AssessmentBelowTargetDto,
  AttainmentTrendDto,
  CorrectiveActionEffectDto,
  CurriculumMapEntryDto,
  MappingStatus,
  OutcomeMappingDto,
  PloAttainmentDto,
  PloDto,
  ProgramLookupRow,
  ReviewMappingStatus,
  SemesterLookupRow,
} from '../../types/outcomes';

interface SharedCallbacks {
  onSuccess: (text: string) => void;
  onError: (problem: ApiProblem) => void;
}

function statusClass(status: string): string {
  return `status status-${status.toLowerCase().replace(/\s+/g, '-')}`;
}

export function ReviewerMappingsMapPanel({ onSuccess, onError }: SharedCallbacks) {
  const [programs, setPrograms] = useState<ProgramLookupRow[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<MappingStatus | ''>('');
  const [courseFilter, setCourseFilter] = useState<string>('');

  const [mappings, setMappings] = useState<OutcomeMappingDto[]>([]);
  const [curriculumMap, setCurriculumMap] = useState<CurriculumMapEntryDto[]>([]);
  const [plos, setPlos] = useState<PloDto[]>([]);
  const [pending, setPending] = useState<OutcomeMappingDto[]>([]);
  const [titles, setTitles] = useState<Map<string, string>>(new Map());
  const [flashId, setFlashId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    outcomesApi
      .getPrograms()
      .then((rows) => {
        setPrograms(rows);
        if (rows[0]) {
          setSelectedProgramId(String(rows[0].ProgramID));
        }
      })
      .catch((err) => onError(problemOf(err)));
    component3Api
      .courses()
      .then((rows) => setTitles(new Map(rows.map((row) => [row.CourseCode, row.Title]))))
      .catch((err) => onError(problemOf(err)));
  }, [onError]);

  const loadMappings = useCallback(() => {
    const pid = selectedProgramId ? Number(selectedProgramId) : undefined;
    outcomesApi
      .getMappings({
        programId: pid,
        courseCode: courseFilter.trim() || undefined,
        status: statusFilter,
      })
      .then(setMappings)
      .catch((err) => onError(problemOf(err)));
  }, [selectedProgramId, courseFilter, statusFilter, onError]);

  const loadProgramOverview = useCallback(() => {
    const pid = Number(selectedProgramId);
    if (!pid) {
      setCurriculumMap([]);
      setPlos([]);
      setPending([]);
      return;
    }

    Promise.all([
      outcomesApi.getProgramCurriculumMap(pid),
      outcomesApi.getProgramPlos(pid),
      outcomesApi.getMappings({ programId: pid, status: 'Pending' }),
    ])
      .then(([mapRows, ploRows, pendingRows]) => {
        setCurriculumMap(mapRows);
        setPlos(ploRows);
        setPending(pendingRows);
      })
      .catch((err) => onError(problemOf(err)));
  }, [selectedProgramId, onError]);

  useEffect(() => {
    loadMappings();
  }, [loadMappings]);

  useEffect(() => {
    loadProgramOverview();
  }, [loadProgramOverview]);

  async function handleReview(mappingId: number, decision: ReviewMappingStatus) {
    setBusyId(mappingId);
    try {
      const updated = await outcomesApi.reviewMapping(mappingId, decision);
      setFlashId(mappingId);
      onSuccess(
        `Mapping #${updated.mappingID} (${updated.courseCode} ${updated.iloCode} → ${updated.ploCode}) marked as ${updated.mappingStatus}.`,
      );
      loadMappings();
      loadProgramOverview();
    } catch (err) {
      onError(problemOf(err));
    } finally {
      setBusyId(null);
    }
  }

  const activeProgramName = programs.find((p) => String(p.ProgramID) === selectedProgramId)?.Name ?? 'Program';

  return (
    <div className="page-stack">
      <section className="panel map-panel">
        <div className="panel-header">
          <h3>Curriculum map</h3>
          <label className="pill-select">
            <span className="muted small">Program</span>
            <select value={selectedProgramId} onChange={(e) => setSelectedProgramId(e.target.value)} aria-label="Map of program">
              {programs.map((p) => <option key={p.ProgramID} value={String(p.ProgramID)}>{p.Name}</option>)}
            </select>
          </label>
        </div>
        {plos.length === 0
          ? <p className="empty">{activeProgramName} has no learning outcomes yet.</p>
          : <SkillMap key={selectedProgramId} plos={plos} entries={curriculumMap} titles={titles} pending={pending} busyId={busyId} onReview={(id, decision) => void handleReview(id, decision)} />}
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h3>Outcome Mapping Review Queue</h3>
          </div>
          <span className="row-count">{mappings.length} mappings</span>
        </div>

        <div className="filter-bar">
          <label>
            Program
            <select value={selectedProgramId} onChange={(e) => setSelectedProgramId(e.target.value)}>
              {programs.map((p) => (
                <option key={p.ProgramID} value={String(p.ProgramID)}>
                  {p.Name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as MappingStatus | '')}
            >
              <option value="">All statuses</option>
              <option value="Pending">Pending</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
          </label>
          <label>
            Course Code
            <input
              placeholder="Filter e.g. CSEN501"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
            />
          </label>
        </div>

        <div style={{ marginTop: '1rem' }}>
          {mappings.length === 0 ? (
            <p className="empty">No outcome mappings match the current filters.</p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Course &amp; ILO</th>
                    <th>PLO</th>
                    <th>Coverage</th>
                    <th>Assessment Point</th>
                    <th>Status</th>
                    <th>Review</th>
                  </tr>
                </thead>
                <tbody>
                  {mappings.map((m) => (
                    <tr key={m.mappingID} className={m.mappingID === flashId ? 'flash' : ''}>
                      <td>#{m.mappingID}</td>
                      <td className="statement-cell">
                        <strong>{m.courseCode} · {m.iloCode}</strong>
                        <span className="subnote">{m.iloStatement}</span>
                      </td>
                      <td className="statement-cell">
                        <strong>{m.ploCode}</strong>
                        <span className="subnote">{m.ploStatement}</span>
                      </td>
                      <td>{m.coverageLevel}</td>
                      <td>{m.isAssessmentPoint ? <span className="badge-point">Yes</span> : 'No'}</td>
                      <td><span className={statusClass(m.mappingStatus)}>{m.mappingStatus}</span></td>
                      <td>
                        <div className="action-row">
                          <button
                            type="button"
                            className="btn btn-approve btn-sm"
                            disabled={busyId === m.mappingID || m.mappingStatus === 'Approved'}
                            onClick={() => void handleReview(m.mappingID, 'Approved')}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn-reject btn-sm"
                            disabled={busyId === m.mappingID || m.mappingStatus === 'Rejected'}
                            onClick={() => void handleReview(m.mappingID, 'Rejected')}
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

    </div>
  );
}

export function ReviewerAttainmentPanel({ onError }: { onError: (problem: ApiProblem) => void }) {
  const [programs, setPrograms] = useState<ProgramLookupRow[]>([]);
  const [semesters, setSemesters] = useState<SemesterLookupRow[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<string>('');
  const [selectedSemesterId, setSelectedSemesterId] = useState<string>('');
  const [plos, setPlos] = useState<PloDto[]>([]);
  const [selectedPloCode, setSelectedPloCode] = useState<string>('');

  const [attainmentRows, setAttainmentRows] = useState<PloAttainmentDto[]>([]);
  const [belowTargetRows, setBelowTargetRows] = useState<AssessmentBelowTargetDto[]>([]);
  const [trendRows, setTrendRows] = useState<AttainmentTrendDto[]>([]);

  const [effectTarget, setEffectTarget] = useState<{ courseCode: string; iloCode: string } | null>(null);
  const [effectRows, setEffectRows] = useState<CorrectiveActionEffectDto[]>([]);

  useEffect(() => {
    Promise.all([outcomesApi.getPrograms(), outcomesApi.getSemesters()])
      .then(([programRows, semesterRows]) => {
        setPrograms(programRows);
        setSemesters(semesterRows);
        if (programRows[0]) {
          setSelectedProgramId(String(programRows[0].ProgramID));
        }
        const currentSem = semesterRows.find((s) => s.IsCurrent === 1) ?? semesterRows[0];
        if (currentSem) {
          setSelectedSemesterId(String(currentSem.SemesterID));
        }
      })
      .catch((err) => onError(problemOf(err)));
  }, [onError]);

  useEffect(() => {
    const pid = Number(selectedProgramId);
    if (!pid) {
      setPlos([]);
      setTrendRows([]);
      return;
    }

    setSelectedPloCode('');
    Promise.all([outcomesApi.getProgramPlos(pid), outcomesApi.getAttainmentTrend(pid)])
      .then(([ploRows, trend]) => {
        setPlos(ploRows);
        setTrendRows(trend);
      })
      .catch((err) => onError(problemOf(err)));
  }, [selectedProgramId, onError]);

  useEffect(() => {
    const pid = Number(selectedProgramId);
    const sid = Number(selectedSemesterId);
    if (!pid || !sid) {
      setAttainmentRows([]);
      setBelowTargetRows([]);
      return;
    }

    Promise.all([
      outcomesApi.getPloAttainment(pid, sid, selectedPloCode || undefined),
      outcomesApi.getAssessmentsBelowTarget(pid, sid),
    ])
      .then(([attainment, belowTarget]) => {
        setAttainmentRows(attainment);
        setBelowTargetRows(belowTarget);
      })
      .catch((err) => onError(problemOf(err)));
  }, [selectedProgramId, selectedSemesterId, selectedPloCode, onError]);

  useEffect(() => {
    if (!effectTarget) {
      setEffectRows([]);
      return;
    }
    outcomesApi
      .trackCorrectiveActionEffect(effectTarget.courseCode, effectTarget.iloCode)
      .then(setEffectRows)
      .catch((err) => onError(problemOf(err)));
  }, [effectTarget, onError]);

  const activeProgramName = programs.find((p) => String(p.ProgramID) === selectedProgramId)?.Name ?? 'Program';

  return (
    <div className="page-stack">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h3>PLO Attainment Rate by Semester</h3>
            <span className="subnote">Percentage of linked outcome assessments meeting target thresholds in the selected semester.</span>
          </div>
          <span className="row-count">{attainmentRows.length} PLOs</span>
        </div>

        <div className="filter-bar">
          <label>
            Program
            <select value={selectedProgramId} onChange={(e) => setSelectedProgramId(e.target.value)}>
              {programs.map((p) => (
                <option key={p.ProgramID} value={String(p.ProgramID)}>
                  {p.Name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Semester
            <select value={selectedSemesterId} onChange={(e) => setSelectedSemesterId(e.target.value)}>
              {semesters.map((s) => (
                <option key={s.SemesterID} value={String(s.SemesterID)}>
                  {s.Label}
                </option>
              ))}
            </select>
          </label>
          <label>
            PLO Filter
            <select value={selectedPloCode} onChange={(e) => setSelectedPloCode(e.target.value)}>
              <option value="">All PLOs</option>
              {plos.map((p) => (
                <option key={p.ploCode} value={p.ploCode}>
                  {p.ploCode}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div style={{ marginTop: '1rem' }}>
          {attainmentRows.length === 0 ? (
            <p className="empty">Select a program and semester to inspect PLO attainment rates.</p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>PLO</th>
                    <th>Category</th>
                    <th>Statement</th>
                    <th>Attainment Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {attainmentRows.map((row) => (
                    <tr key={row.ploCode}>
                      <td><strong>{row.ploCode}</strong></td>
                      <td>{row.category ?? '—'}</td>
                      <td className="statement-cell">{row.statement}</td>
                      <td>
                        {row.attainmentRate === null ? (
                          <span className="muted small">No assessments</span>
                        ) : (
                          <div className="attainment-cell">
                            <span className="meter">
                              <span style={{ '--w': `${Math.min(100, Math.max(0, row.attainmentRate))}%` } as CSSProperties} />
                            </span>
                            <span className="attainment-pct">{row.attainmentRate.toFixed(1)}%</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h3>Assessments Below Target — {activeProgramName}</h3>
            <span className="subnote">Below-target assessments in the selected semester and their corrective actions.</span>
          </div>
          <span className="row-count">{belowTargetRows.length} below target</span>
        </div>

        {belowTargetRows.length === 0 ? (
          <p className="empty">No assessments fell below target in the selected semester.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Course / ILO</th>
                  <th>PLO</th>
                  <th>Section</th>
                  <th>Instrument</th>
                  <th className="num">Attained / Target</th>
                  <th>Corrective Action</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {belowTargetRows.map((row) => (
                  <tr key={row.assessmentID}>
                    <td>#{row.assessmentID}</td>
                    <td>
                      <strong>{row.courseCode} · {row.iloCode}</strong>
                      <span className="subnote">{row.courseTitle}</span>
                    </td>
                    <td><strong>{row.ploCode}</strong></td>
                    <td>{row.sectionID}</td>
                    <td>{row.instrument}</td>
                    <td className="num">
                      <strong>{row.attainedValue}</strong> / {row.targetThreshold}
                    </td>
                    <td className="statement-cell">{row.correctiveAction ?? <span className="muted">Pending</span>}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setEffectTarget({ courseCode: row.courseCode, iloCode: row.iloCode })}
                      >
                        Track Effect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {effectTarget && (
        <section className="panel panel-accent">
          <div className="panel-header">
            <div>
              <h3>ILO Corrective Action Effect: {effectTarget.courseCode} · {effectTarget.iloCode}</h3>
              <span className="subnote">Assessment progression across semesters for the selected ILO.</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEffectTarget(null)}>
              Close
            </button>
          </div>
          {effectRows.length === 0 ? (
            <p className="empty">No historical assessments found.</p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Semester</th>
                    <th>Section</th>
                    <th>Instrument</th>
                    <th className="num">Target</th>
                    <th className="num">Attained</th>
                    <th>Result</th>
                    <th>Corrective Action</th>
                  </tr>
                </thead>
                <tbody>
                  {effectRows.map((row, idx) => (
                    <tr key={`${row.semesterID}-${row.sectionID}-${idx}`}>
                      <td>{row.semester}</td>
                      <td>{row.sectionID}</td>
                      <td>{row.instrument}</td>
                      <td className="num">{row.targetThreshold}</td>
                      <td className="num">{row.attainedValue}</td>
                      <td><span className={statusClass(row.result)}>{row.result}</span></td>
                      <td>{row.correctiveAction ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h3>Semester-over-Semester Attainment Trend — {activeProgramName}</h3>
            <span className="subnote">Overall proportion of target-met assessments across semesters.</span>
          </div>
          <span className="row-count">{trendRows.length} semesters</span>
        </div>

        {trendRows.length === 0 ? (
          <p className="empty">No assessment trend data available for {activeProgramName} yet.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Semester</th>
                  <th className="num">Total Assessments</th>
                  <th className="num">Met Target</th>
                  <th>Met Percentage</th>
                </tr>
              </thead>
              <tbody>
                {trendRows.map((t) => (
                  <tr key={t.semesterID}>
                    <td><strong>{t.semester}</strong></td>
                    <td className="num">{t.totalAssessments}</td>
                    <td className="num">{t.metAssessments}</td>
                    <td>
                      <div className="attainment-cell">
                        <span className="meter">
                          <span style={{ '--w': `${Math.min(100, Math.max(0, t.metPercentage))}%` } as CSSProperties} />
                        </span>
                        <span className="attainment-pct">{t.metPercentage.toFixed(1)}%</span>
                      </div>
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
