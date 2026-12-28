import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { problemOf, type ApiProblem } from '../../api/component5';
import { outcomesApi } from '../../api/outcomes';
import { Cylinders } from '../objects/Cylinders';
import type {
  CorrectiveActionEffectDto,
  CourseIloDto,
  CourseSummaryDto,
  CoverageLevel,
  InstructorOfferingDto,
  OfferingAssessmentDto,
  OutcomeMappingDto,
  PloDto,
  ProgramLookupRow,
  SemesterLookupRow,
  UnmetAssessmentDto,
} from '../../types/outcomes';

interface SharedCallbacks {
  onSuccess: (text: string) => void;
  onError: (problem: ApiProblem) => void;
}

const COVERAGE_LEVELS: CoverageLevel[] = ['Introduced', 'Reinforced', 'Mastered'];
const COGNITIVE_LEVELS = ['Remember', 'Understand', 'Apply', 'Analyze', 'Evaluate', 'Create'];

function statusClass(status: string): string {
  return `status status-${status.toLowerCase().replace(/\s+/g, '-')}`;
}

function offeringKey(o: InstructorOfferingDto): string {
  return `${o.courseCode}::${o.semesterID}::${o.sectionID}`;
}

export function InstructorIloMappingPanel({
  initialCourseCode,
  onSuccess,
  onError,
}: SharedCallbacks & { initialCourseCode?: string }) {
  const [courses, setCourses] = useState<CourseSummaryDto[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<string>('');
  const [ilos, setIlos] = useState<CourseIloDto[]>([]);
  const [programs, setPrograms] = useState<ProgramLookupRow[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<string>('');
  const [plos, setPlos] = useState<PloDto[]>([]);
  const [mappings, setMappings] = useState<OutcomeMappingDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [newIlo, setNewIlo] = useState({ iloCode: '', statement: '', cognitiveLevel: 'Apply' });
  const [editingIloCode, setEditingIloCode] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ statement: '', cognitiveLevel: '' });

  const [mapForm, setMapForm] = useState<{
    iloCode: string;
    ploCode: string;
    coverageLevel: CoverageLevel;
    isAssessmentPoint: boolean;
  }>({
    iloCode: '',
    ploCode: '',
    coverageLevel: 'Introduced',
    isAssessmentPoint: false,
  });

  useEffect(() => {
    let active = true;
    Promise.all([outcomesApi.getMyCourses(), outcomesApi.getPrograms()])
      .then(([courseRows, programRows]) => {
        if (!active) return;
        setCourses(courseRows);
        setPrograms(programRows);

        const defaultCourse =
          initialCourseCode && courseRows.some((c) => c.courseCode === initialCourseCode)
            ? initialCourseCode
            : (courseRows[0]?.courseCode ?? '');
        setSelectedCourse(defaultCourse);
        if (programRows[0]) {
          setSelectedProgramId(String(programRows[0].ProgramID));
        }
      })
      .catch((err) => onError(problemOf(err)))
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [initialCourseCode, onError]);

  const loadCourseDetails = useCallback(
    async (courseCode: string) => {
      if (!courseCode) {
        setIlos([]);
        setMappings([]);
        return;
      }
      try {
        const [iloRows, mappingRows] = await Promise.all([
          outcomesApi.getCourseIlos(courseCode),
          outcomesApi.getMappings({ courseCode }),
        ]);
        setIlos(iloRows);
        setMappings(mappingRows);
        setMapForm((prev) => ({
          ...prev,
          iloCode: iloRows.some((i) => i.iloCode === prev.iloCode) ? prev.iloCode : (iloRows[0]?.iloCode ?? ''),
        }));
      } catch (err) {
        onError(problemOf(err));
      }
    },
    [onError],
  );

  useEffect(() => {
    void loadCourseDetails(selectedCourse);
  }, [selectedCourse, loadCourseDetails]);

  useEffect(() => {
    const pid = Number(selectedProgramId);
    if (!pid) {
      setPlos([]);
      return;
    }
    outcomesApi
      .getProgramPlos(pid)
      .then((rows) => {
        setPlos(rows);
        setMapForm((prev) => ({
          ...prev,
          ploCode: rows.some((p) => p.ploCode === prev.ploCode) ? prev.ploCode : (rows[0]?.ploCode ?? ''),
        }));
      })
      .catch((err) => onError(problemOf(err)));
  }, [selectedProgramId, onError]);

  async function handleAddIlo(event: FormEvent) {
    event.preventDefault();
    if (!selectedCourse) {
      onError({
        message: 'Adding ILO failed.',
        reason: 'No course is selected.',
        steps: 'Select one of your courses before adding an ILO.',
      });
      return;
    }

    setBusy(true);
    try {
      const created = await outcomesApi.addIlo(selectedCourse, {
        iloCode: newIlo.iloCode.trim(),
        statement: newIlo.statement.trim(),
        cognitiveLevel: newIlo.cognitiveLevel.trim() || null,
      });
      setNewIlo({ iloCode: '', statement: '', cognitiveLevel: 'Apply' });
      onSuccess(`Added ${created.iloCode} to ${selectedCourse}.`);
      await loadCourseDetails(selectedCourse);
    } catch (err) {
      onError(problemOf(err));
    } finally {
      setBusy(false);
    }
  }

  function startEditIlo(ilo: CourseIloDto) {
    setEditingIloCode(ilo.iloCode);
    setEditForm({ statement: ilo.statement, cognitiveLevel: ilo.cognitiveLevel ?? '' });
  }

  async function saveEditIlo(iloCode: string) {
    if (!selectedCourse) return;
    setBusy(true);
    try {
      await outcomesApi.updateIlo(selectedCourse, iloCode, {
        statement: editForm.statement.trim() || null,
        cognitiveLevel: editForm.cognitiveLevel.trim() || null,
      });
      setEditingIloCode(null);
      onSuccess(`Updated ${iloCode} on ${selectedCourse}.`);
      await loadCourseDetails(selectedCourse);
    } catch (err) {
      onError(problemOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleMapIlo(event: FormEvent) {
    event.preventDefault();
    const programID = Number(selectedProgramId);
    if (!selectedCourse || !mapForm.iloCode || !programID || !mapForm.ploCode) {
      onError({
        message: 'Outcome mapping failed.',
        reason: 'Course, ILO, Program, and PLO must all be selected.',
        steps: 'Choose an ILO from your course and a target Program PLO, then submit again.',
      });
      return;
    }

    setBusy(true);
    try {
      const created = await outcomesApi.mapIloToPlo({
        courseCode: selectedCourse,
        iloCode: mapForm.iloCode,
        programID,
        ploCode: mapForm.ploCode,
        coverageLevel: mapForm.coverageLevel,
        isAssessmentPoint: mapForm.isAssessmentPoint,
      });
      onSuccess(
        `Mapped ${created.courseCode} ${created.iloCode} to ${created.programName} ${created.ploCode} (Status: ${created.mappingStatus}).`,
      );
      await loadCourseDetails(selectedCourse);
    } catch (err) {
      onError(problemOf(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <section className="panel">
        <p className="muted">Loading your courses and programs…</p>
      </section>
    );
  }

  if (courses.length === 0) {
    return (
      <section className="panel">
        <h3>My Courses</h3>
        <p className="empty">You are not currently assigned as the instructor of any course offering.</p>
      </section>
    );
  }

  const activeCourse = courses.find((c) => c.courseCode === selectedCourse);

  return (
    <div className="page-stack">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h3>Course Intended Learning Outcomes (ILOs)</h3>
            <span className="subnote">
              {activeCourse ? `${activeCourse.courseCode} — ${activeCourse.title} (${activeCourse.creditHours} cr)` : 'Select a course you teach'}
            </span>
          </div>
          <label className="inline-select">
            Course
            <select value={selectedCourse} onChange={(e) => setSelectedCourse(e.target.value)}>
              {courses.map((c) => (
                <option key={c.courseCode} value={c.courseCode}>
                  {c.courseCode} — {c.title}
                </option>
              ))}
            </select>
          </label>
        </div>

        {ilos.length === 0 ? (
          <p className="empty">No ILOs defined for {selectedCourse} yet. Add the first one below.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>ILO Code</th>
                  <th>Statement</th>
                  <th>Cognitive Level</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {ilos.map((ilo) => {
                  const isEditing = editingIloCode === ilo.iloCode;
                  return (
                    <tr key={ilo.iloCode}>
                      <td><strong>{ilo.iloCode}</strong></td>
                      <td className="statement-cell">
                        {isEditing ? (
                          <div className="inline-editor">
                            <textarea
                              rows={2}
                              value={editForm.statement}
                              onChange={(e) => setEditForm({ ...editForm, statement: e.target.value })}
                              aria-label="ILO Statement"
                            />
                          </div>
                        ) : (
                          ilo.statement
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <div className="inline-editor">
                            <input
                              value={editForm.cognitiveLevel}
                              onChange={(e) => setEditForm({ ...editForm, cognitiveLevel: e.target.value })}
                              placeholder="e.g. Apply"
                              aria-label="Cognitive Level"
                            />
                          </div>
                        ) : (
                          ilo.cognitiveLevel ?? '—'
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <div className="action-row">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={busy}
                              onClick={() => void saveEditIlo(ilo.iloCode)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={busy}
                              onClick={() => setEditingIloCode(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => startEditIlo(ilo)}
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <form className="form-grid" onSubmit={handleAddIlo}>
          <label>
            New ILO Code
            <input
              placeholder="e.g. ILO4"
              maxLength={20}
              value={newIlo.iloCode}
              onChange={(e) => setNewIlo({ ...newIlo, iloCode: e.target.value })}
              required
            />
          </label>
          <label>
            Cognitive Level
            <select
              value={newIlo.cognitiveLevel}
              onChange={(e) => setNewIlo({ ...newIlo, cognitiveLevel: e.target.value })}
            >
              {COGNITIVE_LEVELS.map((lvl) => (
                <option key={lvl} value={lvl}>{lvl}</option>
              ))}
            </select>
          </label>
          <label className="span-all">
            ILO Statement
            <input
              placeholder="Describe what students will be able to do"
              maxLength={1000}
              value={newIlo.statement}
              onChange={(e) => setNewIlo({ ...newIlo, statement: e.target.value })}
              required
            />
          </label>
          <div className="span-all form-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Add ILO to {selectedCourse}
            </button>
          </div>
        </form>
      </section>

      <section className="panel">
        <h3>Map Course ILO to Program Learning Outcome (PLO)</h3>
        {ilos.length === 0 ? (
          <p className="empty">Add at least one ILO to {selectedCourse} above before creating a PLO mapping.</p>
        ) : (
          <form className="form-grid" onSubmit={handleMapIlo}>
            <label>
              Course ILO
              <select
                value={mapForm.iloCode}
                onChange={(e) => setMapForm({ ...mapForm, iloCode: e.target.value })}
              >
                {ilos.map((ilo) => (
                  <option key={ilo.iloCode} value={ilo.iloCode}>
                    {ilo.iloCode} — {ilo.statement.slice(0, 60)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Program
              <select
                value={selectedProgramId}
                onChange={(e) => setSelectedProgramId(e.target.value)}
              >
                {programs.map((p) => (
                  <option key={p.ProgramID} value={String(p.ProgramID)}>
                    {p.Name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Program PLO
              <select
                value={mapForm.ploCode}
                onChange={(e) => setMapForm({ ...mapForm, ploCode: e.target.value })}
              >
                {plos.length === 0 && <option value="">No PLOs defined</option>}
                {plos.map((p) => (
                  <option key={p.ploCode} value={p.ploCode}>
                    {p.ploCode} — {p.statement.slice(0, 60)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Coverage Level
              <select
                value={mapForm.coverageLevel}
                onChange={(e) => setMapForm({ ...mapForm, coverageLevel: e.target.value as CoverageLevel })}
              >
                {COVERAGE_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>{lvl}</option>
                ))}
              </select>
            </label>
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={mapForm.isAssessmentPoint}
                onChange={(e) => setMapForm({ ...mapForm, isAssessmentPoint: e.target.checked })}
              />
              Assessment point for program evaluation
            </label>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={busy || plos.length === 0}>
                Submit Mapping
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <h3>Existing Mappings for {selectedCourse}</h3>
          <span className="row-count">{mappings.length} mappings</span>
        </div>
        {mappings.length === 0 ? (
          <p className="empty">No outcome mappings recorded for {selectedCourse} yet.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>ILO</th>
                  <th>Program</th>
                  <th>PLO</th>
                  <th>Coverage</th>
                  <th>Assessment Point</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {mappings.map((m) => (
                  <tr key={m.mappingID}>
                    <td>#{m.mappingID}</td>
                    <td>
                      <strong>{m.iloCode}</strong>
                      <span className="subnote">{m.iloStatement}</span>
                    </td>
                    <td>{m.programName}</td>
                    <td>
                      <strong>{m.ploCode}</strong>
                      <span className="subnote">{m.ploStatement}</span>
                    </td>
                    <td>{m.coverageLevel}</td>
                    <td>{m.isAssessmentPoint ? <span className="badge-point">Yes</span> : 'No'}</td>
                    <td><span className={statusClass(m.mappingStatus)}>{m.mappingStatus}</span></td>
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

function ActionNote({ busy, onSave }: { busy: boolean; onSave: (text: string) => Promise<void> }) {
  const [text, setText] = useState('');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void onSave(text);
      }}
    >
      <label>
        What will change next time?
        <textarea value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <button type="submit" className="btn btn-primary sm" disabled={busy || !text.trim()}>Save the action</button>
    </form>
  );
}

export function InstructorAssessmentsPanel({
  onNavigateToMapping,
  onSuccess,
  onError,
}: SharedCallbacks & { onNavigateToMapping: (courseCode: string) => void }) {
  const [semesters, setSemesters] = useState<SemesterLookupRow[]>([]);
  const [semesterFilter, setSemesterFilter] = useState<string>('');
  const [offerings, setOfferings] = useState<InstructorOfferingDto[]>([]);
  const [selectedOfferingKey, setSelectedOfferingKey] = useState<string>('');
  const [offeringAssessments, setOfferingAssessments] = useState<OfferingAssessmentDto[]>([]);
  const [courseIlos, setCourseIlos] = useState<CourseIloDto[]>([]);
  const [courseMappings, setCourseMappings] = useState<OutcomeMappingDto[]>([]);
  const [unmetAssessments, setUnmetAssessments] = useState<UnmetAssessmentDto[]>([]);

  const [editingAssessmentId, setEditingAssessmentId] = useState<number | null>(null);
  const [correctiveDraft, setCorrectiveDraft] = useState<string>('');

  const [effectTarget, setEffectTarget] = useState<{ courseCode: string; iloCode: string }>({
    courseCode: '',
    iloCode: '',
  });
  const [effectRows, setEffectRows] = useState<CorrectiveActionEffectDto[]>([]);
  const [busy, setBusy] = useState(false);

  const [recordForm, setRecordForm] = useState({
    iloCode: '',
    mappingID: '',
    instrument: '',
    description: '',
    targetThreshold: '70',
    attainedValue: '',
    sampleSize: '',
    analysisNotes: '',
  });

  const selectedOffering = offerings.find((o) => offeringKey(o) === selectedOfferingKey) ?? null;

  const loadUnmet = useCallback(() => {
    outcomesApi
      .getUnmetAssessments()
      .then(setUnmetAssessments)
      .catch((err) => onError(problemOf(err)));
  }, [onError]);

  useEffect(() => {
    outcomesApi
      .getSemesters()
      .then(setSemesters)
      .catch((err) => onError(problemOf(err)));
    loadUnmet();
  }, [onError, loadUnmet]);

  useEffect(() => {
    const semId = semesterFilter ? Number(semesterFilter) : undefined;
    outcomesApi
      .getMyOfferings(semId)
      .then((rows) => {
        setOfferings(rows);
        setSelectedOfferingKey((prev) =>
          rows.some((o) => offeringKey(o) === prev) ? prev : (rows[0] ? offeringKey(rows[0]) : ''),
        );
      })
      .catch((err) => onError(problemOf(err)));
  }, [semesterFilter, onError]);

  const loadOfferingContext = useCallback(
    async (offering: InstructorOfferingDto | null) => {
      if (!offering) {
        setOfferingAssessments([]);
        setCourseIlos([]);
        setCourseMappings([]);
        return;
      }

      try {
        const [assessments, ilos, mappings] = await Promise.all([
          outcomesApi.getOfferingAssessments(offering.courseCode, offering.semesterID, offering.sectionID),
          outcomesApi.getCourseIlos(offering.courseCode),
          outcomesApi.getMappings({ courseCode: offering.courseCode }),
        ]);
        setOfferingAssessments(assessments);
        setCourseIlos(ilos);
        setCourseMappings(mappings);

        setRecordForm((prev) => {
          const nextIlo = ilos.some((i) => i.iloCode === prev.iloCode) ? prev.iloCode : (ilos[0]?.iloCode ?? '');
          const matchingMappings = mappings.filter((m) => m.iloCode === nextIlo);
          const nextMappingId = matchingMappings.some((m) => String(m.mappingID) === prev.mappingID)
            ? prev.mappingID
            : (matchingMappings[0] ? String(matchingMappings[0].mappingID) : '');
          return { ...prev, iloCode: nextIlo, mappingID: nextMappingId };
        });

        setEffectTarget((prev) =>
          prev.courseCode === offering.courseCode && prev.iloCode
            ? prev
            : { courseCode: offering.courseCode, iloCode: ilos[0]?.iloCode ?? '' },
        );
      } catch (err) {
        onError(problemOf(err));
      }
    },
    [onError],
  );

  useEffect(() => {
    void loadOfferingContext(selectedOffering);
  }, [selectedOffering, loadOfferingContext]);

  const loadEffect = useCallback(
    (courseCode: string, iloCode: string) => {
      if (!courseCode || !iloCode) {
        setEffectRows([]);
        return;
      }
      outcomesApi
        .trackCorrectiveActionEffect(courseCode, iloCode)
        .then(setEffectRows)
        .catch((err) => onError(problemOf(err)));
    },
    [onError],
  );

  useEffect(() => {
    loadEffect(effectTarget.courseCode, effectTarget.iloCode);
  }, [effectTarget, loadEffect]);

  const iloMappings = courseMappings.filter((m) => m.iloCode === recordForm.iloCode);

  function handleRecordIloChange(iloCode: string) {
    const matching = courseMappings.filter((m) => m.iloCode === iloCode);
    setRecordForm({
      ...recordForm,
      iloCode,
      mappingID: matching[0] ? String(matching[0].mappingID) : '',
    });
  }

  async function handleRecordAssessment(event: FormEvent) {
    event.preventDefault();
    if (!selectedOffering) {
      onError({
        message: 'Assessment not recorded.',
        reason: 'No course offering is selected.',
        steps: 'Choose one of your course offerings first.',
      });
      return;
    }

    const mappingID = Number(recordForm.mappingID);
    if (!recordForm.iloCode || !mappingID) {
      onError({
        message: 'Assessment not recorded.',
        reason: 'An ILO and an outcome mapping are required.',
        steps: 'Select an ILO that has an outcome mapping, or map the ILO to a PLO first.',
      });
      return;
    }

    setBusy(true);
    try {
      const recorded = await outcomesApi.recordAssessment({
        courseCode: selectedOffering.courseCode,
        iloCode: recordForm.iloCode,
        semesterID: selectedOffering.semesterID,
        sectionID: selectedOffering.sectionID,
        mappingID,
        instrument: recordForm.instrument.trim(),
        description: recordForm.description.trim() || null,
        targetThreshold: Number(recordForm.targetThreshold),
        attainedValue: Number(recordForm.attainedValue),
        sampleSize: recordForm.sampleSize ? Number(recordForm.sampleSize) : null,
        analysisNotes: recordForm.analysisNotes.trim() || null,
      });

      setRecordForm((prev) => ({
        ...prev,
        instrument: '',
        description: '',
        attainedValue: '',
        sampleSize: '',
        analysisNotes: '',
      }));

      onSuccess(
        `${recorded.message} (${recorded.courseCode} ${recorded.iloCode}: ${recorded.attainedValue} vs target ${recorded.targetThreshold})`,
      );
      await loadOfferingContext(selectedOffering);
      loadUnmet();
      if (effectTarget.courseCode === selectedOffering.courseCode && effectTarget.iloCode === recordForm.iloCode) {
        loadEffect(effectTarget.courseCode, effectTarget.iloCode);
      }
    } catch (err) {
      onError(problemOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCorrectiveAction(assessmentId: number, text = correctiveDraft) {
    if (!text.trim()) {
      onError({
        message: 'Corrective action not saved.',
        reason: 'The corrective action text is empty.',
        steps: 'Describe the corrective action you plan to take and save again.',
      });
      return;
    }

    setBusy(true);
    try {
      const res = await outcomesApi.addCorrectiveAction(assessmentId, text.trim());
      setEditingAssessmentId(null);
      setCorrectiveDraft('');
      onSuccess(res.message);
      loadUnmet();
      if (effectTarget.courseCode && effectTarget.iloCode) {
        loadEffect(effectTarget.courseCode, effectTarget.iloCode);
      }
    } catch (err) {
      onError(problemOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-stack">
      <section className="panel">
        <div className="panel-header">
          <div>
            <h3>Results of my offerings</h3>
          </div>
        </div>

        <div className="filter-bar">
          <label>
            Semester
            <select value={semesterFilter} onChange={(e) => setSemesterFilter(e.target.value)}>
              <option value="">All semesters</option>
              {semesters.map((s) => (
                <option key={s.SemesterID} value={String(s.SemesterID)}>
                  {s.Label}
                </option>
              ))}
            </select>
          </label>
          <label>
            My Offering
            <select
              value={selectedOfferingKey}
              onChange={(e) => setSelectedOfferingKey(e.target.value)}
            >
              {offerings.length === 0 && <option value="">No offerings found</option>}
              {offerings.map((o) => (
                <option key={offeringKey(o)} value={offeringKey(o)}>
                  {o.courseCode} ({o.sectionID}) — {o.semester}
                </option>
              ))}
            </select>
          </label>
        </div>

        {selectedOffering && (
          <div style={{ marginTop: '1rem' }}>
            {offeringAssessments.length === 0 ? (
              <p className="empty">
                No assessments recorded yet for {selectedOffering.courseCode} section {selectedOffering.sectionID} ({selectedOffering.semester}).
              </p>
            ) : (
              <Cylinders
                key={selectedOfferingKey}
                measures={offeringAssessments.map((a) => ({
                  id: a.assessmentID,
                  code: a.iloCode,
                  statement: courseIlos.find((ilo) => ilo.iloCode === a.iloCode)?.statement ?? a.iloCode,
                  instrument: a.instrument,
                  target: a.targetThreshold,
                  attained: a.attainedValue,
                }))}
              >
                {(measure) => {
                  const unmet = unmetAssessments.find((item) => item.assessmentID === measure.id);
                  if (!unmet) return null;
                  if (unmet.correctiveAction) return <div className="act"><small>Corrective action</small>{unmet.correctiveAction}</div>;
                  return <ActionNote busy={busy} onSave={(text) => handleSaveCorrectiveAction(measure.id, text)} />;
                }}
              </Cylinders>
            )}
          </div>
        )}
      </section>

      {selectedOffering && (
        <section className="panel">
          <h3>Record Outcome Assessment ({selectedOffering.courseCode} · {selectedOffering.sectionID})</h3>
          {courseIlos.length === 0 ? (
            <div className="callout-warn">
              <span>This course does not have any ILOs defined yet.</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onNavigateToMapping(selectedOffering.courseCode)}
              >
                Add ILOs &amp; Mappings →
              </button>
            </div>
          ) : (
            <form className="form-grid" onSubmit={handleRecordAssessment}>
              <label>
                Course ILO
                <select value={recordForm.iloCode} onChange={(e) => handleRecordIloChange(e.target.value)}>
                  {courseIlos.map((ilo) => (
                    <option key={ilo.iloCode} value={ilo.iloCode}>
                      {ilo.iloCode} — {ilo.statement.slice(0, 50)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Linked Outcome Mapping
                <select
                  value={recordForm.mappingID}
                  onChange={(e) => setRecordForm({ ...recordForm, mappingID: e.target.value })}
                >
                  {iloMappings.length === 0 && <option value="">No mapping for {recordForm.iloCode}</option>}
                  {iloMappings.map((m) => (
                    <option key={m.mappingID} value={String(m.mappingID)}>
                      #{m.mappingID} · {m.programName} {m.ploCode} ({m.mappingStatus})
                    </option>
                  ))}
                </select>
              </label>

              {iloMappings.length === 0 && (
                <div className="span-all callout-warn">
                  <span>
                    {selectedOffering.courseCode} {recordForm.iloCode} must be mapped to a PLO before recording an assessment.
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onNavigateToMapping(selectedOffering.courseCode)}
                  >
                    Map this ILO to a PLO →
                  </button>
                </div>
              )}

              <label>
                Instrument
                <input
                  placeholder="e.g. Midterm Q2"
                  maxLength={150}
                  value={recordForm.instrument}
                  onChange={(e) => setRecordForm({ ...recordForm, instrument: e.target.value })}
                  required
                />
              </label>
              <label>
                Target Threshold
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={recordForm.targetThreshold}
                  onChange={(e) => setRecordForm({ ...recordForm, targetThreshold: e.target.value })}
                  required
                />
              </label>
              <label>
                Attained Value
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={recordForm.attainedValue}
                  onChange={(e) => setRecordForm({ ...recordForm, attainedValue: e.target.value })}
                  required
                />
              </label>
              <label>
                Sample Size (optional)
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={recordForm.sampleSize}
                  onChange={(e) => setRecordForm({ ...recordForm, sampleSize: e.target.value })}
                />
              </label>
              <label className="span-all">
                Description (optional)
                <input
                  maxLength={1000}
                  placeholder="Assessment details or rubric context"
                  value={recordForm.description}
                  onChange={(e) => setRecordForm({ ...recordForm, description: e.target.value })}
                />
              </label>
              <label className="span-all">
                Analysis Notes (optional)
                <input
                  maxLength={1000}
                  placeholder="Observations on student performance"
                  value={recordForm.analysisNotes}
                  onChange={(e) => setRecordForm({ ...recordForm, analysisNotes: e.target.value })}
                />
              </label>
              <div className="span-all form-actions">
                <button type="submit" className="btn btn-primary" disabled={busy || iloMappings.length === 0}>
                  Record Assessment
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="panel">
        <div className="panel-header">
          <div>
            <h3>Assessments Below Target (Unmet)</h3>
          </div>
          <span className="row-count">{unmetAssessments.length} unmet</span>
        </div>

        {unmetAssessments.length === 0 ? (
          <p className="empty">All of your recorded assessments currently meet their target thresholds.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Course / ILO</th>
                  <th>Offering</th>
                  <th>Instrument</th>
                  <th className="num">Attained / Target</th>
                  <th>Corrective Action</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {unmetAssessments.map((item) => {
                  const isEditing = editingAssessmentId === item.assessmentID;
                  return (
                    <tr key={item.assessmentID}>
                      <td>#{item.assessmentID}</td>
                      <td className="statement-cell">
                        <strong>{item.courseCode} · {item.iloCode}</strong>
                        <span className="subnote">{item.iloStatement}</span>
                      </td>
                      <td>{item.semester} · {item.sectionID}</td>
                      <td>{item.instrument}</td>
                      <td className="num">
                        <strong>{item.attainedValue}</strong> / {item.targetThreshold}
                      </td>
                      <td className="statement-cell">
                        {isEditing ? (
                          <div className="inline-editor">
                            <textarea
                              rows={2}
                              value={correctiveDraft}
                              onChange={(e) => setCorrectiveDraft(e.target.value)}
                              placeholder="Describe corrective action"
                              aria-label="Corrective Action"
                            />
                            <div className="action-row">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => void handleSaveCorrectiveAction(item.assessmentID)}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                disabled={busy}
                                onClick={() => setEditingAssessmentId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          item.correctiveAction ?? <span className="muted">Pending action</span>
                        )}
                      </td>
                      <td>
                        <div className="action-row">
                          {!isEditing && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => {
                                setEditingAssessmentId(item.assessmentID);
                                setCorrectiveDraft(item.correctiveAction ?? '');
                              }}
                            >
                              {item.correctiveAction ? 'Edit Action' : 'Add Action'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setEffectTarget({ courseCode: item.courseCode, iloCode: item.iloCode })}
                          >
                            Track Effect
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {effectTarget.courseCode && effectTarget.iloCode && (
        <section className="panel">
          <div className="panel-header">
            <div>
              <h3>Corrective Action Effect Tracker: {effectTarget.courseCode} · {effectTarget.iloCode}</h3>
              <span className="subnote">Chronological assessment history showing whether interventions improved attainment.</span>
            </div>
            <span className="row-count">{effectRows.length} records</span>
          </div>

          {effectRows.length === 0 ? (
            <p className="empty">No historical assessments found for {effectTarget.courseCode} {effectTarget.iloCode}.</p>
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
    </div>
  );
}
