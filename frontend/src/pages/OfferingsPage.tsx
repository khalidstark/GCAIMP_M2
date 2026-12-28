import { useState, type FormEvent } from 'react';
import { component5Api, problemOf, ROLES, type ApiProblem, type Session } from '../api/component5';
import { gcaimpApi } from '../api/gcaimp';
import { BookSpine } from '../components/objects/BookSpine';
import { Notice, type NoticeState } from '../components/Notice';
import { useLoad } from '../lib/useLoad';

interface OfferingsPageProps {
  session: Session;
}

function failure(error: unknown): NoticeState {
  return { kind: 'error', problem: problemOf(error) };
}

export function OfferingsPage({ session }: OfferingsPageProps) {
  const isAdmin = session.roles.includes(ROLES.admin);
  const isInstructor = session.roles.includes(ROLES.instructor);
  const isTa = session.roles.includes(ROLES.ta);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [chosenSemester, setSelectedSemester] = useState<string | null>(null);
  const [taSemester, setTaSemester] = useState('');

  const semesters = useLoad(gcaimpApi.getSemesters, []);
  // Opens on the semester that is running today; without one, the member picks.
  const today = new Date().toISOString().slice(0, 10);
  const running = (semesters.data ?? []).find((s) => String(s.StartDate).slice(0, 10) <= today && today <= String(s.EndDate).slice(0, 10));
  const selectedSemester = chosenSemester ?? (running ? String(running.SemesterID) : '');
  const faculties = useLoad(() => component5Api.faculties(), [], isAdmin);
  const courses = useLoad(gcaimpApi.getOfferingCourses, [], isAdmin);
  const instructors = useLoad(gcaimpApi.getOfferingInstructors, [], isAdmin);
  const teachingAssistants = useLoad(gcaimpApi.getOfferingTeachingAssistants, [], isAdmin);
  const existingOfferings = useLoad(() => gcaimpApi.listOfferings(), [], isAdmin);
  const instructorOfferings = useLoad(
    () => gcaimpApi.getMyInstructorOfferings(Number(selectedSemester)),
    [selectedSemester],
    isInstructor && selectedSemester !== '',
  );
  const taOfferings = useLoad(
    () => gcaimpApi.getMyTeachingAssistantOfferings(taSemester ? Number(taSemester) : undefined),
    [taSemester],
    isTa,
  );

  const selectedSemesterRow = (semesters.data ?? []).find((s) => String(s.SemesterID) === selectedSemester);
  const selectedSemesterLabel = selectedSemesterRow
    ? `${String(selectedSemesterRow.Name)} ${String(selectedSemesterRow.AcademicYear)}`
    : '';

  const lookupError: ApiProblem | null =
    semesters.error
    ?? (isAdmin
      ? (faculties.error ?? courses.error ?? instructors.error ?? teachingAssistants.error ?? existingOfferings.error)
      : null);

  return (
    <div className="page-stack">
      {lookupError && <Notice notice={{ kind: 'error', problem: lookupError }} />}
      <Notice notice={notice} onClose={() => setNotice(null)} />

      {isInstructor && (
        <section className="general-card">
          <div className="general-card-heading">
            <div>
              <h2>My course offerings</h2>
            </div>
          </div>
          <label className="general-inline-form">
            Semester
            <select value={selectedSemester} onChange={(event) => setSelectedSemester(event.target.value)}>
              <option value="">Select a semester</option>
              {(semesters.data ?? []).map((semester) => (
                <option key={String(semester.SemesterID)} value={String(semester.SemesterID)}>
                  {String(semester.Name)} {String(semester.AcademicYear)}
                </option>
              ))}
            </select>
          </label>
          {selectedSemester && (
            <div className="general-table-wrap gx">
              {instructorOfferings.loading ? <p role="status">Loading offerings…</p> : (
                <table className="general-table">
                  <thead>
                    <tr>
                      <th>Course</th><th>Section</th><th>Semester</th><th>Mode</th><th>Students</th><th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(instructorOfferings.data ?? []).map((row, index) => (
                      <tr key={`${String(row.CourseCode)}-${String(row.SectionID)}-${index}`}>
                        <td><div className="crs"><BookSpine courseCode={String(row.CourseCode)} /><span>{`${String(row.CourseCode)} — ${String(row.CourseTitle)}`}</span></div></td>
                        <td>{String(row.SectionID)}</td>
                        <td>{String(row.Semester ?? (selectedSemesterLabel || '—'))}</td>
                        <td>{String(row.DeliveryMode ?? '—')}</td>
                        <td>{String(row.EnrolledCount ?? '—')}</td>
                        <td>{String(row.Status ?? '—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {instructorOfferings.error && (
                <Notice notice={{ kind: 'error', problem: instructorOfferings.error }} />
              )}
              {!instructorOfferings.loading && !instructorOfferings.error && (instructorOfferings.data?.length ?? 0) === 0 && (
                <p>No offerings found for this semester.</p>
              )}
            </div>
          )}
        </section>
      )}

      {isTa && (
        <section className="general-card">
          <div className="general-card-heading">
            <div>
              <h2>Supported course offerings</h2>
            </div>
          </div>
          <label className="general-inline-form">
            Semester
            <select value={taSemester} onChange={(event) => setTaSemester(event.target.value)} aria-label="Supported semester">
              <option value="">All semesters</option>
              {(semesters.data ?? []).map((semester) => (
                <option key={String(semester.SemesterID)} value={String(semester.SemesterID)}>
                  {String(semester.Name)} {String(semester.AcademicYear)}
                </option>
              ))}
            </select>
          </label>
          <div className="general-table-wrap gx">
            {taOfferings.loading ? <p role="status">Loading supported offerings…</p> : (
              <table className="general-table">
                <thead>
                  <tr>
                    <th>Course</th><th>Section</th><th>Semester</th><th>Instructor</th>
                  </tr>
                </thead>
                <tbody>
                  {(taOfferings.data ?? []).map((row, index) => (
                    <tr key={`${String(row.CourseCode)}-${String(row.SectionID)}-${index}`}>
                      <td><div className="crs"><BookSpine courseCode={String(row.CourseCode)} /><span>{`${String(row.CourseCode)} — ${String(row.CourseTitle)}`}</span></div></td>
                      <td>{String(row.SectionID)}</td>
                      <td>{String(row.Semester ?? '—')}</td>
                      <td>{String(row.InstructorName ?? '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {taOfferings.error && (
              <Notice notice={{ kind: 'error', problem: taOfferings.error }} />
            )}
            {!taOfferings.loading && !taOfferings.error && (taOfferings.data?.length ?? 0) === 0 && (
              <p>No supported offerings found.</p>
            )}
          </div>
        </section>
      )}

      {isAdmin && (
        <>
          <ProgramCourseForms
            faculties={faculties.data ?? []}
            onCourseCreated={courses.reload}
            notice={(text) => setNotice({ kind: 'success', text })}
            onError={(error) => setNotice(failure(error))}
          />
          <OfferingForms
            semesters={semesters.data ?? []}
            courses={courses.data ?? []}
            instructors={instructors.data ?? []}
            teachingAssistants={teachingAssistants.data ?? []}
            existingOfferings={existingOfferings.data ?? []}
            onSemesterCreated={semesters.reload}
            onOfferingCreated={existingOfferings.reload}
            onSuccess={(text) => setNotice({ kind: 'success', text })}
            onError={(error) => setNotice(failure(error))}
          />
        </>
      )}
    </div>
  );
}
function ProgramCourseForms({
  faculties,
  onCourseCreated,
  notice,
  onError,
}: {
  faculties: Record<string, unknown>[];
  onCourseCreated: () => void;
  notice: (text: string) => void;
  onError: (error: unknown) => void;
}) {
  const [program, setProgram] = useState({ name: '', degreeLevel: '', totalCreditHours: '', standardDuration: '', description: '', facultyID: '' });
  const [course, setCourse] = useState({ courseCode: '', title: '', description: '', creditHours: '', level: '', courseType: 'Core', defaultStudySemester: '', requiredForProgram: '', electivePool: '', minSelectionRule: '' });
  const [submitting, setSubmitting] = useState(false);

  async function submitProgramForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      await gcaimpApi.addProgram({
        name: program.name.trim(),
        degreeLevel: program.degreeLevel.trim() || null,
        totalCreditHours: program.totalCreditHours ? Number(program.totalCreditHours) : null,
        standardDuration: program.standardDuration.trim() || null,
        description: program.description.trim() || null,
        facultyID: Number(program.facultyID),
      });
      setProgram({ name: '', degreeLevel: '', totalCreditHours: '', standardDuration: '', description: '', facultyID: '' });
      notice('Program added successfully.');
    } catch (error) {
      onError(error);
    } finally {
      setSubmitting(false);
    }
  }

  async function submitCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      await gcaimpApi.addCourse({
        courseCode: course.courseCode.trim(),
        title: course.title.trim(),
        description: course.description.trim() || null,
        creditHours: Number(course.creditHours),
        level: course.level.trim() || null,
        courseType: course.courseType,
        defaultStudySemester: course.defaultStudySemester ? Number(course.defaultStudySemester) : null,
        requiredForProgram: course.requiredForProgram.trim() || null,
        electivePool: course.electivePool.trim() || null,
        minSelectionRule: course.minSelectionRule.trim() || null,
      });
      setCourse({ courseCode: '', title: '', description: '', creditHours: '', level: '', courseType: 'Core', defaultStudySemester: '', requiredForProgram: '', electivePool: '', minSelectionRule: '' });
      onCourseCreated();
      notice('Course added successfully.');
    } catch (error) {
      onError(error);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="general-card">
      <div className="general-card-heading"><h2>Academic structure</h2></div>
      <div className="general-form-grid">
        <form className="general-form" onSubmit={submitProgramForm}>
          <h3>Add program</h3>
          <label>Program name<input required maxLength={150} value={program.name} onChange={(e) => setProgram({ ...program, name: e.target.value })} /></label>
          <label>Faculty<select required value={program.facultyID} onChange={(e) => setProgram({ ...program, facultyID: e.target.value })}><option value="">Select faculty</option>{faculties.map((f) => <option key={String(f.FacultyID)} value={String(f.FacultyID)}>{String(f.Name)}</option>)}</select></label>
          <label>Degree level<input value={program.degreeLevel} onChange={(e) => setProgram({ ...program, degreeLevel: e.target.value })} /></label>
          <label>Total credit hours<input type="number" min="1" value={program.totalCreditHours} onChange={(e) => setProgram({ ...program, totalCreditHours: e.target.value })} /></label>
          <label>Standard duration<input value={program.standardDuration} onChange={(e) => setProgram({ ...program, standardDuration: e.target.value })} /></label>
          <label>Description<textarea value={program.description} onChange={(e) => setProgram({ ...program, description: e.target.value })} /></label>
          <button className="btn btn-primary" type="submit" disabled={submitting}>Add program</button>
        </form>
        <form className="general-form" onSubmit={submitCourse}>
          <h3>Add course</h3>
          <label>Course code<input required maxLength={20} value={course.courseCode} onChange={(e) => setCourse({ ...course, courseCode: e.target.value })} /></label>
          <label>Title<input required maxLength={150} value={course.title} onChange={(e) => setCourse({ ...course, title: e.target.value })} /></label>
          <label>Credit hours<input required type="number" min="1" value={course.creditHours} onChange={(e) => setCourse({ ...course, creditHours: e.target.value })} /></label>
          <label>Course type<select value={course.courseType} onChange={(e) => setCourse({ ...course, courseType: e.target.value })}><option>Core</option><option>Elective</option></select></label>
          {course.courseType === 'Core' ? (
            <>
              <label>Default study semester<input type="number" min="1" value={course.defaultStudySemester} onChange={(e) => setCourse({ ...course, defaultStudySemester: e.target.value })} /></label>
              <label>Required for program<input value={course.requiredForProgram} onChange={(e) => setCourse({ ...course, requiredForProgram: e.target.value })} /></label>
            </>
          ) : (
            <>
              <label>Elective pool<input value={course.electivePool} onChange={(e) => setCourse({ ...course, electivePool: e.target.value })} /></label>
              <label>Minimum selection rule<input value={course.minSelectionRule} onChange={(e) => setCourse({ ...course, minSelectionRule: e.target.value })} /></label>
            </>
          )}
          <label>Level<input value={course.level} onChange={(e) => setCourse({ ...course, level: e.target.value })} /></label>
          <label>Description<textarea value={course.description} onChange={(e) => setCourse({ ...course, description: e.target.value })} /></label>
          <button className="btn btn-primary" type="submit" disabled={submitting}>Add course</button>
        </form>
      </div>
    </div>
  );
}

function OfferingForms({
  semesters,
  courses,
  instructors,
  teachingAssistants,
  existingOfferings,
  onSemesterCreated,
  onOfferingCreated,
  onSuccess,
  onError,
}: {
  semesters: Record<string, unknown>[];
  courses: Record<string, unknown>[];
  instructors: Record<string, unknown>[];
  teachingAssistants: Record<string, unknown>[];
  existingOfferings: Record<string, unknown>[];
  onSemesterCreated: () => void;
  onOfferingCreated: () => void;
  onSuccess: (text: string) => void;
  onError: (error: unknown) => void;
}) {
  const [semester, setSemester] = useState({ name: '', academicYear: '', startDate: '', endDate: '' });
  const [offering, setOffering] = useState({ courseCode: '', semesterID: '', sectionID: '', deliveryMode: 'In-Person', enrolledCount: '', instructorID: '' });
  const [assignment, setAssignment] = useState({ courseCode: '', semesterID: '', sectionID: '', taid: '' });
  const [submitting, setSubmitting] = useState(false);

  const offeringsForTaSemester = assignment.semesterID
    ? existingOfferings.filter((o) => String(o.SemesterID) === assignment.semesterID)
    : existingOfferings;
  const selectedOfferingKey = assignment.courseCode && assignment.sectionID
    ? `${assignment.courseCode}|${assignment.sectionID}`
    : '';

  async function submit(action: () => Promise<unknown>, success: string) {
    setSubmitting(true);
    try {
      await action();
      onSuccess(success);
    } catch (error) {
      onError(error);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="general-card">
      <div className="general-card-heading"><h2>Course offerings</h2></div>
      <div className="general-form-grid">
        <form className="general-form" onSubmit={(event) => {
          event.preventDefault();
          void submit(() => gcaimpApi.addSemester({
            name: semester.name.trim(),
            academicYear: semester.academicYear.trim(),
            startDate: semester.startDate,
            endDate: semester.endDate,
          }).then(() => {
            setSemester({ name: '', academicYear: '', startDate: '', endDate: '' });
            onSemesterCreated();
          }),
          'Semester added successfully.');
        }}>
          <h3>Add semester</h3>
          <label>Name<input required value={semester.name} onChange={(e) => setSemester({ ...semester, name: e.target.value })} /></label>
          <label>Academic year<input required value={semester.academicYear} onChange={(e) => setSemester({ ...semester, academicYear: e.target.value })} /></label>
          <label>Start date<input required type="date" value={semester.startDate} onChange={(e) => setSemester({ ...semester, startDate: e.target.value })} /></label>
          <label>End date<input required type="date" value={semester.endDate} onChange={(e) => setSemester({ ...semester, endDate: e.target.value })} /></label>
          <button className="btn btn-primary" type="submit" disabled={submitting}>Add semester</button>
        </form>

        <form className="general-form" onSubmit={(event) => {
          event.preventDefault();
          void submit(() => gcaimpApi.createOffering({
            courseCode: offering.courseCode,
            semesterID: Number(offering.semesterID),
            sectionID: offering.sectionID.trim(),
            deliveryMode: offering.deliveryMode,
            enrolledCount: Number(offering.enrolledCount),
            instructorID: Number(offering.instructorID),
          }).then(() => {
            setOffering({ courseCode: '', semesterID: '', sectionID: '', deliveryMode: 'In-Person', enrolledCount: '', instructorID: '' });
            onOfferingCreated();
          }),
          'Course offering created successfully.');
        }}>
          <h3>Create offering</h3>
          <label>Course<select required value={offering.courseCode} onChange={(e) => setOffering({ ...offering, courseCode: e.target.value })}><option value="">Select course</option>{courses.map((c) => <option key={String(c.CourseCode)} value={String(c.CourseCode)}>{String(c.CourseCode)} — {String(c.Title)}</option>)}</select></label>
          <label>Semester<select required value={offering.semesterID} onChange={(e) => setOffering({ ...offering, semesterID: e.target.value })}><option value="">Select semester</option>{semesters.map((s) => <option key={String(s.SemesterID)} value={String(s.SemesterID)}>{String(s.Name)} {String(s.AcademicYear)}</option>)}</select></label>
          <label>Section<input required maxLength={20} value={offering.sectionID} onChange={(e) => setOffering({ ...offering, sectionID: e.target.value })} /></label>
          <label>Delivery mode<select value={offering.deliveryMode} onChange={(e) => setOffering({ ...offering, deliveryMode: e.target.value })}><option>In-Person</option><option>Hybrid</option><option>Online</option></select></label>
          <label>Enrolled count<input required type="number" min="0" value={offering.enrolledCount} onChange={(e) => setOffering({ ...offering, enrolledCount: e.target.value })} /></label>
          <label>Instructor<select required value={offering.instructorID} onChange={(e) => setOffering({ ...offering, instructorID: e.target.value })}><option value="">Select instructor</option>{instructors.map((i) => <option key={String(i.MemberID)} value={String(i.MemberID)}>{String(i.FullName)}</option>)}</select></label>
          <button className="btn btn-primary" type="submit" disabled={submitting}>Create offering</button>
        </form>

        <form className="general-form" onSubmit={(event) => {
          event.preventDefault();
          void submit(() => gcaimpApi.assignTeachingAssistant({
            courseCode: assignment.courseCode,
            semesterID: Number(assignment.semesterID),
            sectionID: assignment.sectionID.trim(),
            taid: Number(assignment.taid),
          }).then(() => setAssignment({ courseCode: '', semesterID: '', sectionID: '', taid: '' })),
          'Teaching Assistant assigned successfully.');
        }}>
          <h3>Assign Teaching Assistant</h3>
          <label>
            Semester
            <select
              required
              value={assignment.semesterID}
              onChange={(e) => setAssignment({ ...assignment, semesterID: e.target.value, courseCode: '', sectionID: '' })}
            >
              <option value="">Select semester</option>
              {semesters.map((s) => <option key={String(s.SemesterID)} value={String(s.SemesterID)}>{String(s.Name)} {String(s.AcademicYear)}</option>)}
            </select>
          </label>
          <label>
            Course offering
            <select
              required
              value={selectedOfferingKey}
              disabled={offeringsForTaSemester.length === 0}
              onChange={(e) => {
                const [courseCode = '', sectionID = ''] = e.target.value.split('|');
                const matched = existingOfferings.find(
                  (o) => String(o.CourseCode) === courseCode && String(o.SectionID) === sectionID
                    && (!assignment.semesterID || String(o.SemesterID) === assignment.semesterID),
                );
                setAssignment((current) => ({
                  ...current,
                  courseCode,
                  sectionID,
                  semesterID: current.semesterID || (matched ? String(matched.SemesterID) : ''),
                }));
              }}
            >
              <option value="">{offeringsForTaSemester.length === 0 ? 'No offerings in this semester' : 'Select offering'}</option>
              {offeringsForTaSemester.map((o, idx) => (
                <option
                  key={`${String(o.CourseCode)}-${String(o.SemesterID)}-${String(o.SectionID)}-${idx}`}
                  value={`${String(o.CourseCode)}|${String(o.SectionID)}`}
                >
                  {String(o.CourseCode)} — {String(o.CourseTitle)} · Sec {String(o.SectionID)} ({String(o.InstructorName)})
                </option>
              ))}
            </select>
          </label>
          <label>Teaching Assistant<select required value={assignment.taid} onChange={(e) => setAssignment({ ...assignment, taid: e.target.value })}><option value="">Select Teaching Assistant</option>{teachingAssistants.map((ta) => <option key={String(ta.MemberID)} value={String(ta.MemberID)}>{String(ta.FullName)}</option>)}</select></label>
          <button className="btn btn-primary" type="submit" disabled={submitting || offeringsForTaSemester.length === 0}>Assign Teaching Assistant</button>
        </form>
      </div>
    </div>
  );
}
