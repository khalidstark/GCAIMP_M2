import { useState, type FormEvent } from 'react';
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
import { useLoad } from '../lib/useLoad';

interface MembersPageProps {
  session: Session;
  onSessionChange: (session: Session) => void;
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
  return (
    <div className="general-info-item">
      <dt>{label}</dt>
      <dd>{value || '—'}</dd>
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
  const [failedImgUrl, setFailedImgUrl] = useState<string | null>(null);
  const rawAvatarUrl = session.profilePictureUrl ?? profile?.profilePictureUrl ?? null;
  const avatarUrl = rawAvatarUrl && rawAvatarUrl !== failedImgUrl ? rawAvatarUrl : null;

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

  return (
    <section className="general-card">
      <div className="general-card-heading">
        <div>
          <h2>My profile</h2>
        </div>
      </div>
      <Notice notice={notice} onClose={() => setNotice(null)} />
      <div className="general-profile">
        <div className="general-profile-picture">
          {avatarUrl ? (
            <img src={avatarUrl} alt={`${session.fullName} profile`} onError={() => setFailedImgUrl(avatarUrl)} />
          ) : (
            <span aria-hidden="true">{session.fullName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span>
          )}
          <label className="btn btn-ghost">
            {uploading ? 'Uploading…' : 'Upload picture'}
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              disabled={uploading}
              onChange={(event) => {
                void uploadPicture(event.target.files?.[0]);
                event.currentTarget.value = '';
              }}
            />
          </label>
        </div>
        <dl className="general-info-grid">
          <Info label="Full name" value={profile?.fullName ?? session.fullName} />
          <Info label="University ID" value={profile?.universityIdNo ?? session.universityIdNo} />
          <Info label="Email" value={profile?.email ?? session.email} />
          <Info label="Phone" value={profile?.phone ?? session.phone} />
          <Info label="Academic rank" value={profile?.academicRank ?? session.academicRank} />
          <Info label="Employment status" value={profile?.employmentStatus ?? session.employmentStatus} />
          <Info label="Account status" value={profile?.accountStatus ?? session.accountStatus} />
          <Info label="Faculty" value={profile?.facultyName ?? session.facultyName} />
          <Info label="Roles" value={(profile?.roles ?? session.roles).join(', ')} />
          {profile?.adminLevel && <Info label="Admin level" value={profile.adminLevel} />}
          {!!profile?.accessScopes.length && <Info label="Access scopes" value={profile.accessScopes.join(', ')} />}
          {!!profile?.deanOfFaculties.length && <Info label="Dean of faculties" value={profile.deanOfFaculties.join(', ')} />}
        </dl>
      </div>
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
        <Info label="University ID" value={member.universityIdNo} />
        <Info label="Email" value={member.email} />
        <Info label="Phone" value={member.phone} />
        <Info label="Academic rank" value={member.academicRank} />
        <Info label="Employment status" value={member.employmentStatus} />
        <Info label="Faculty" value={member.facultyName} />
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

export function MembersPage({ session, onSessionChange }: MembersPageProps) {
  const isAdmin = session.roles.includes(ROLES.admin);
  const [selectedId, setSelectedId] = useState<number | null>(null);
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

      {isAdmin && (
        <section className="general-card">
          <div className="general-card-heading">
            <div>
              <h2>All members</h2>
            </div>
            <div className="general-tab-list" role="tablist" aria-label="Member administration">
              <button type="button" role="tab" aria-selected={adminTab === 'directory'} onClick={() => setAdminTab('directory')}>Directory</button>
              <button type="button" role="tab" aria-selected={adminTab === 'add'} onClick={() => setAdminTab('add')}>Add member</button>
            </div>
          </div>

          {adminTab === 'add' ? (
            <AddMemberForm onCreated={(text) => {
              setNotice({ kind: 'success', text });
              members.reload();
              setAdminTab('directory');
            }} />
          ) : (
            <div className="general-directory">
              <div className="general-member-list">
                <div className="general-list-heading">
                  <h3>Member directory</h3>
                  <button className="btn btn-ghost" type="button" onClick={members.reload} disabled={members.loading}>Refresh</button>
                </div>
                {members.loading && <p className="muted">Loading members…</p>}
                {!members.loading && members.data?.length === 0 && <p className="muted">No academic members found.</p>}
                {(members.data ?? []).map((member: MemberSummary) => (
                  <button
                    className={selectedId === member.memberId ? 'general-member-row selected' : 'general-member-row'}
                    key={member.memberId}
                    type="button"
                    onClick={() => setSelectedId(member.memberId)}
                  >
                    <span>
                      <strong>{member.fullName}</strong>
                      <small>{member.universityIdNo} · {member.email}</small>
                    </span>
                    <span className={`general-status status-${member.accountStatus.toLowerCase()}`}>{member.accountStatus}</span>
                  </button>
                ))}
              </div>
              <div className="general-detail-pane">
                {selectedId === null && <p className="muted">Pick someone from the list.</p>}
                {selectedMember.loading && <p className="muted">Loading member details…</p>}
                {selectedMember.data && (
                  <MemberDetails
                    key={selectedMember.data.memberId}
                    member={selectedMember.data}
                    instructors={instructors.data ?? []}
                    faculties={facultyList.data ?? []}
                    onUpdated={handleMemberChange}
                  />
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
