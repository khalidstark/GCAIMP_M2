import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  component5Api,
  problemOf,
  ROLES,
  type ApiProblem,
  type MemberProfile,
  type MemberSummary,
  type Session,
} from '../api/component5';
import { Notice, type NoticeState } from '../components/Notice';
import { SqlDataPanel } from '../components/SqlDataPanel';
import { gcaimpApi } from '../api/gcaimp';
import { faceStoreKey, type FaceKey } from '../components/personal/faces';
import { writeStore } from '../lib/store';
import { reducedMotion } from '../lib/motion';
import { useLoad } from '../lib/useLoad';
import type { TabKey } from '../App';
import { CopyButton, IdCard, MemberPhoto } from '../components/objects/IdCard';
import { CardStack } from './members/CardStack';
import { WorkStrip } from './members/WorkStrip';

interface MembersPageProps {
  session: Session;
  onSessionChange: (session: Session) => void;
  /** Opens this member's details straight away. */
  initialMember?: number | null;
  onNavigate?: (tab: TabKey, view?: string) => void;
}

const EMPTY_MEMBER = {
  fullName: '',
  universityIDNo: '',
  email: '',
  phone: '',
  academicRank: '',
  employmentStatus: '',
  facultyID: '',
  password: '',
};

function Info({ label, value }: { label: string; value: string | number | null | undefined }) {
  if (!value) return null;
  return (
    <div className="general-info-item">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function ProfileSection({
  session,
  profile,
  onSessionChange,
  onProfileUpdated,
}: {
  session: Session;
  profile: MemberProfile | null;
  onSessionChange: (session: Session) => void;
  onProfileUpdated: () => void;
}) {
  const [notice, setNotice] = useState<NoticeState>(null);
  const [uploading, setUploading] = useState(false);

  async function uploadPicture(file: File | undefined) {
    if (!file) return;
    setNotice(null);
    const extension = file.name.split('.').pop()?.toLowerCase();
    if (!extension || !['jpg', 'jpeg', 'png', 'webp'].includes(extension)) {
      setNotice({
        kind: 'error',
        problem: {
          message: 'Profile picture not uploaded.',
          reason: 'This image format is not supported.',
          steps: 'Choose a .jpg, .jpeg, .png, or .webp image up to 2 MB.',
        },
      });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setNotice({
        kind: 'error',
        problem: {
          message: 'Profile picture not uploaded.',
          reason: 'The selected image is larger than 2 MB.',
          steps: 'Resize or compress the image, then choose it again.',
        },
      });
      return;
    }

    setUploading(true);
    try {
      const result = await component5Api.uploadProfilePicture(file);
      onSessionChange({ ...session, profilePictureUrl: result.profilePictureUrl });
      onProfileUpdated();
      setNotice({ kind: 'success', text: 'Your profile picture was updated.' });
    } catch (error) {
      setNotice({ kind: 'error', problem: problemOf(error) });
    } finally {
      setUploading(false);
    }
  }

  /** The drawing is saved as a normal picture, and remembered here so it stays alive on this device. */
  async function saveFace(drawing: Promise<File>, face: FaceKey) {
    setNotice(null);
    setUploading(true);
    try {
      const result = await component5Api.uploadProfilePicture(await drawing);
      writeStore(faceStoreKey(session.universityIdNo), { face, url: result.profilePictureUrl });
      onSessionChange({ ...session, profilePictureUrl: result.profilePictureUrl });
      onProfileUpdated();
    } catch (error) {
      setNotice({ kind: 'error', problem: problemOf(error) });
    } finally {
      setUploading(false);
    }
  }

  return (
    <section aria-label="My profile">
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <CardStack
        member={{ ...(profile ?? session), profilePictureUrl: session.profilePictureUrl ?? profile?.profilePictureUrl ?? null }}
        uploading={uploading}
        onUpload={(file) => void uploadPicture(file)}
        onFace={(file, face) => void saveFace(file, face)}
      />
    </section>
  );
}

function AddMemberForm({
  onCreated,
}: {
  onCreated: (text: string) => void;
}) {
  const [form, setForm] = useState(EMPTY_MEMBER);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(null);
  const faculties = useLoad(() => component5Api.faculties(), []);

  function update(field: keyof typeof EMPTY_MEMBER, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setSubmitting(true);
    try {
      const result = await component5Api.addMember({
        fullName: form.fullName.trim(),
        universityIDNo: form.universityIDNo.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || null,
        academicRank: form.academicRank.trim() || null,
        employmentStatus: form.employmentStatus || null,
        accountStatus: 'Active',
        facultyID: form.facultyID ? Number(form.facultyID) : null,
        password: form.password,
      });
      setForm(EMPTY_MEMBER);
      onCreated(`${result.message} Share the entered password with ${form.fullName.trim()} securely.`);
    } catch (error) {
      setNotice({ kind: 'error', problem: problemOf(error) });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="general-form general-form-grid" onSubmit={submit}>
      <label>
        Full name
        <input required maxLength={150} value={form.fullName} onChange={(event) => update('fullName', event.target.value)} />
      </label>
      <label>
        University ID
        <input required maxLength={50} value={form.universityIDNo} onChange={(event) => update('universityIDNo', event.target.value)} />
      </label>
      <label>
        Email
        <input type="email" required maxLength={150} value={form.email} onChange={(event) => update('email', event.target.value)} />
      </label>
      <label>
        Initial password
        <input type="password" autoComplete="new-password" minLength={6} maxLength={200} required value={form.password} onChange={(event) => update('password', event.target.value)} />
      </label>
      <label>
        Phone <span className="muted">(optional)</span>
        <input type="tel" maxLength={50} value={form.phone} onChange={(event) => update('phone', event.target.value)} />
      </label>
      <label>
        Academic rank <span className="muted">(optional)</span>
        <input maxLength={50} value={form.academicRank} onChange={(event) => update('academicRank', event.target.value)} />
      </label>
      <label>
        Employment status
        <select value={form.employmentStatus} onChange={(event) => update('employmentStatus', event.target.value)}>
          <option value="">Not specified</option>
          <option>Full-Time</option>
          <option>Part-Time</option>
          <option>Visiting</option>
        </select>
      </label>
      <label>
        Faculty
        <select value={form.facultyID} onChange={(event) => update('facultyID', event.target.value)}>
          <option value="">No faculty</option>
          {(faculties.data ?? []).map((faculty) => <option key={faculty.FacultyID} value={faculty.FacultyID}>{faculty.Name}</option>)}
        </select>
      </label>
      {faculties.error && (
        <p className="general-form-error" role="alert">
          {faculties.error.message} Why: {faculties.error.reason} How to fix: {faculties.error.steps}
        </p>
      )}
      <button className="btn btn-primary" type="submit" disabled={submitting}>
        {submitting ? 'Creating account…' : 'Create academic member'}
      </button>
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </form>
  );
}

function MemberDetails({
  member,
  instructors,
  faculties,
  onUpdated,
}: {
  member: MemberProfile;
  instructors: { MemberID: number; FullName: string }[];
  faculties: { FacultyID: number; Name: string }[];
  onUpdated: (message: string) => void;
}) {
  const [notice, setNotice] = useState<NoticeState>(null);
  const [status, setStatus] = useState(member.accountStatus);
  const [researchArea, setResearchArea] = useState('');
  const [officeLocation, setOfficeLocation] = useState('');
  const [teachingLoad, setTeachingLoad] = useState('');
  const [assistantLevel, setAssistantLevel] = useState('');
  const [supervisorID, setSupervisorID] = useState('');
  const [deanFacultyID, setDeanFacultyID] = useState('');
  const [deanScope, setDeanScope] = useState('');
  const [managementTitle, setManagementTitle] = useState('');
  const [decisionLevel, setDecisionLevel] = useState('');
  const [governanceScope, setGovernanceScope] = useState('');
  const [reviewDomain, setReviewDomain] = useState('');
  const [reviewLevel, setReviewLevel] = useState('');
  const [committee, setCommittee] = useState('');
  const [busy, setBusy] = useState(false);

  async function runAction(action: () => Promise<{ message: string }>) {
    setBusy(true);
    setNotice(null);
    try {
      const result = await action();
      onUpdated(result.message);
    } catch (error) {
      setNotice({ kind: 'error', problem: problemOf(error) });
    } finally {
      setBusy(false);
    }
  }

  const hasInstructor = member.roles.includes(ROLES.instructor);
  const hasTa = member.roles.includes(ROLES.ta);
  const hasManagement = member.roles.includes(ROLES.management);
  const hasReviewer = member.roles.includes(ROLES.reviewer);
  const opt = (value: string) => value.trim() || null;

  return (
    <div className="general-member-detail">
      <div className="general-card-heading">
        <div>
          <h3>{member.fullName}</h3>
        </div>
        <span className={`general-status status-${member.accountStatus.toLowerCase()}`}>{member.accountStatus}</span>
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <dl className="general-info-grid">
        <Info label="Roles" value={member.roles.join(', ')} />
        <Info label="Admin level" value={member.adminLevel} />
        <Info label="Access scopes" value={member.accessScopes.join(', ')} />
        <Info label="Dean of faculties" value={member.deanOfFaculties.join(', ')} />
      </dl>

      <div className="general-admin-actions">
        <form
          className="general-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void runAction(() => component5Api.updateAccountStatus(member.memberId, status));
          }}
        >
          <label>
            Account status
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option>Active</option>
              <option>Suspended</option>
              <option>Deactivated</option>
            </select>
          </label>
          <button className="btn btn-secondary" type="submit" disabled={busy || status === member.accountStatus}>Update status</button>
        </form>

        {!hasInstructor && (
          <form
            className="general-inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void runAction(() => component5Api.assignInstructor(member.memberId, {
                researchArea: researchArea.trim() || null,
                officeLocation: officeLocation.trim() || null,
                teachingLoad: teachingLoad ? Number(teachingLoad) : null,
              }));
            }}
          >
            <h4>Register as Academic Instructor</h4>
            <label>Research area <input value={researchArea} onChange={(event) => setResearchArea(event.target.value)} /></label>
            <label>Office location <input value={officeLocation} onChange={(event) => setOfficeLocation(event.target.value)} /></label>
            <label>Teaching load <input type="number" min={0} max={100} value={teachingLoad} onChange={(event) => setTeachingLoad(event.target.value)} /></label>
            <button className="btn btn-secondary" type="submit" disabled={busy}>Assign instructor role</button>
          </form>
        )}

        {!hasTa && (() => {
          const eligibleSupervisors = instructors.filter((instructor) => instructor.MemberID !== member.memberId);
          return (
            <form
              className="general-inline-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (!supervisorID) {
                  setNotice({
                    kind: 'error',
                    problem: {
                      message: 'Teaching Assistant role not assigned.',
                      reason: 'An Academic Instructor supervisor is required.',
                      steps: 'Choose an instructor other than this member.',
                    },
                  });
                  return;
                }
                void runAction(() => component5Api.assignTa(member.memberId, {
                  assistantLevel: assistantLevel.trim() || null,
                  supervisorID: Number(supervisorID),
                }));
              }}
            >
              <h4>Register as Teaching Assistant</h4>
              <label>
                Assistant level <span className="muted">(optional)</span>
                <input value={assistantLevel} onChange={(event) => setAssistantLevel(event.target.value)} />
              </label>
              <label>
                Instructor supervisor
                <select required value={supervisorID} onChange={(event) => setSupervisorID(event.target.value)}>
                  <option value="">Choose an instructor…</option>
                  {eligibleSupervisors.map((instructor) => (
                    <option key={instructor.MemberID} value={instructor.MemberID}>{instructor.FullName}</option>
                  ))}
                </select>
              </label>
              <button className="btn btn-secondary" type="submit" disabled={busy || eligibleSupervisors.length === 0}>Assign TA role</button>
              {eligibleSupervisors.length === 0 && <p className="muted">Add another Academic Instructor before assigning a TA supervisor.</p>}
            </form>
          );
        })()}

        <form
          className="general-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void runAction(() => component5Api.assignDean(member.memberId, {
              facultyID: Number(deanFacultyID),
              approvalAuthorityScope: opt(deanScope),
            }));
          }}
        >
          <h4>{member.deanOfFaculties.length ? 'Move dean to another faculty' : 'Make Dean of a faculty'}</h4>
          <label>
            Faculty
            <select required value={deanFacultyID} onChange={(event) => setDeanFacultyID(event.target.value)}>
              <option value="">Choose a faculty…</option>
              {faculties.map((faculty) => <option key={faculty.FacultyID} value={faculty.FacultyID}>{faculty.Name}</option>)}
            </select>
          </label>
          <label>Approval scope <span className="muted">(optional)</span> <input value={deanScope} onChange={(event) => setDeanScope(event.target.value)} /></label>
          <button className="btn btn-secondary" type="submit" disabled={busy || !deanFacultyID}>Assign dean role</button>
        </form>

        {!hasManagement && (
          <form
            className="general-inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void runAction(() => component5Api.assignManagement(member.memberId, {
                managementTitle: opt(managementTitle),
                decisionAuthorityLevel: opt(decisionLevel),
                governanceScope: opt(governanceScope),
              }));
            }}
          >
            <h4>Add to University Management</h4>
            <label>Title <input value={managementTitle} onChange={(event) => setManagementTitle(event.target.value)} /></label>
            <label>Decision authority <input value={decisionLevel} onChange={(event) => setDecisionLevel(event.target.value)} /></label>
            <label>Governance scope <input value={governanceScope} onChange={(event) => setGovernanceScope(event.target.value)} /></label>
            <button className="btn btn-secondary" type="submit" disabled={busy}>Assign management role</button>
          </form>
        )}

        {!hasReviewer && (
          <form
            className="general-inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              void runAction(() => component5Api.assignReviewer(member.memberId, {
                reviewDomain: opt(reviewDomain),
                reviewAuthorityLevel: opt(reviewLevel),
                committeeMembership: opt(committee),
              }));
            }}
          >
            <h4>Make Curriculum Reviewer</h4>
            <label>Review domain <input value={reviewDomain} onChange={(event) => setReviewDomain(event.target.value)} /></label>
            <label>Authority level <input value={reviewLevel} onChange={(event) => setReviewLevel(event.target.value)} /></label>
            <label>Committee <span className="muted">(optional)</span> <input value={committee} onChange={(event) => setCommittee(event.target.value)} /></label>
            <button className="btn btn-secondary" type="submit" disabled={busy}>Assign reviewer role</button>
          </form>
        )}
      </div>
    </div>
  );
}

export function MembersPage({ session, onSessionChange, initialMember = null, onNavigate }: MembersPageProps) {
  const isAdmin = session.roles.includes(ROLES.admin);
  const [selectedId, setSelectedId] = useState<number | null>(initialMember);
  const [query, setQuery] = useState('');
  const directory = useRef<HTMLElement>(null);
  const [adminTab, setAdminTab] = useState<'directory' | 'add'>('directory');
  const [notice, setNotice] = useState<NoticeState>(null);
  const profile = useLoad(() => component5Api.myProfile(), [session.memberId]);
  const members = useLoad(() => component5Api.members(), [], isAdmin);
  const instructors = useLoad(() => component5Api.instructors(), [], isAdmin);
  const facultyList = useLoad(() => component5Api.faculties(), [], isAdmin);
  const selectedMember = useLoad(
    () => component5Api.member(selectedId ?? 0),
    [selectedId],
    isAdmin && selectedId !== null,
  );

  function handleMemberChange(message: string) {
    setNotice({ kind: 'success', text: message });
    members.reload();
    instructors.reload();
    selectedMember.reload();
    if (selectedId === session.memberId) {
      profile.reload();
      void component5Api.me().then(onSessionChange).catch(() => undefined);
    }
  }

  // Arriving for one member: go straight to them, past the cards.
  useEffect(() => {
    if (initialMember !== null) directory.current?.scrollIntoView?.({ block: 'start' });
  }, [initialMember]);

  function open(id: number) {
    setAdminTab('directory');
    setSelectedId(id);
    directory.current?.scrollIntoView?.({ block: 'start', behavior: reducedMotion() ? 'instant' : 'smooth' });
  }

  const words = query.trim().toLowerCase();
  const matches = (members.data ?? []).filter((m) =>
    [m.fullName, m.universityIdNo, m.email, m.facultyName ?? '', m.accountStatus, ...m.roles].join(' ').toLowerCase().includes(words));

  const loadErrors: ApiProblem[] = [
    ...(profile.error ? [profile.error] : []),
    ...(isAdmin && members.error ? [members.error] : []),
    ...(isAdmin && instructors.error ? [instructors.error] : []),
    ...(isAdmin && selectedMember.error ? [selectedMember.error] : []),
  ];

  return (
    <div className="general-page">

      {loadErrors.map((problem, index) => (
        <div className="notice notice-error" role="alert" key={`${problem.message}-${index}`}>
          <div>
            <strong>{problem.message}</strong>
            <p><span className="notice-label">Why:</span> {problem.reason}</p>
            {problem.steps && <p><span className="notice-label">How to fix:</span> {problem.steps}</p>}
          </div>
        </div>
      ))}
      <Notice notice={notice} onClose={() => setNotice(null)} />

      <ProfileSection
        session={session}
        profile={profile.data}
        onSessionChange={onSessionChange}
        onProfileUpdated={profile.reload}
      />

      <WorkStrip session={session} onNavigate={(tab, view) => (tab === 'members' && view ? open(Number(view)) : onNavigate?.(tab, view))} />

      {isAdmin && (
        <section ref={directory} aria-labelledby="all-members">
          <div className="page-title">
            <h2 id="all-members">All members</h2>
            <div className="directory-tools">
              {adminTab === 'directory' && selectedId === null && (
                <input className="pill-field" type="search" placeholder="Name, ID or role" aria-label="Find a member" value={query} onChange={(event) => setQuery(event.target.value)} />
              )}
              <div className="general-tab-list" role="tablist" aria-label="Member administration">
                <button type="button" role="tab" aria-selected={adminTab === 'directory'} onClick={() => setAdminTab('directory')}>Directory</button>
                <button type="button" role="tab" aria-selected={adminTab === 'add'} onClick={() => setAdminTab('add')}>Add member</button>
              </div>
            </div>
          </div>

          {adminTab === 'add' && (
            <div className="general-card">
              <AddMemberForm onCreated={(text) => {
                setNotice({ kind: 'success', text });
                members.reload();
                setAdminTab('directory');
              }} />
            </div>
          )}

          {adminTab === 'directory' && selectedId !== null && (
            <div className="general-card">
              <button className="btn btn-ghost" type="button" onClick={() => setSelectedId(null)}>Back to the list</button>
              {!selectedMember.data && selectedMember.loading && <p className="muted">Loading member details…</p>}
              {selectedMember.data && selectedMember.data.memberId === selectedId && (
                <div className="member-open">
                  <div className="gx card-side"><IdCard member={selectedMember.data} /></div>
                  <MemberDetails
                    key={selectedMember.data.memberId}
                    member={selectedMember.data}
                    instructors={instructors.data ?? []}
                    faculties={facultyList.data ?? []}
                    onUpdated={handleMemberChange}
                  />
                </div>
              )}
            </div>
          )}

          {adminTab === 'directory' && selectedId === null && (
            <div className="gx">
              <div className="lstage people">
                {members.loading && !members.data && <p className="none">Loading members…</p>}
                {members.data && matches.length === 0 && <p className="none">No member matches.</p>}
                {matches.length > 0 && (
                  <table>
                    <thead><tr><th>Name</th><th className="wide">ID</th><th className="wide">Role</th><th className="wide">Faculty</th><th>Account</th></tr></thead>
                    <tbody>
                      {matches.map((member: MemberSummary) => (
                        <tr key={member.memberId} className={member.accountStatus === 'Active' ? '' : 'sus'}>
                          <td>
                            <div className="pers">
                              <MemberPhoto name={member.fullName} idNo={member.universityIdNo} url={member.profilePictureUrl} />
                              <div>
                                <button type="button" className="nm" onClick={() => open(member.memberId)}>{member.fullName}</button>
                                <small>{member.roles[0] ?? 'No role'}</small>
                              </div>
                            </div>
                          </td>
                          <td className="wide num">{member.universityIdNo}<CopyButton value={member.universityIdNo} /></td>
                          <td className="wide">{member.roles.join(', ') || 'No role'}</td>
                          <td className="wide">{member.facultyName ?? '—'}</td>
                          <td><span className={member.accountStatus === 'Active' ? 'chip green' : 'chip red'}>{member.accountStatus}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {isAdmin && (
        <SqlDataPanel
          title="Faculty Member Statistics"
          endpointLabel="GET /api/members/faculty-stats → dbo.GetFacultyMemberStats()"
          loader={gcaimpApi.getFacultyMemberStats}
        />
      )}
    </div>
  );
}
