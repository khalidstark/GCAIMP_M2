import { useEffect, useState, type FormEvent } from 'react';
import { component5Api, problemOf, type ApiProblem, type Session } from '../api/component5';
import { Notice, type NoticeState } from '../components/Notice';

interface AuthPageProps {
  onAuthenticated: (session: Session) => void;
}

const EMPTY_REGISTRATION = {
  fullName: '',
  universityIDNo: '',
  email: '',
  password: '',
  confirmPassword: '',
  phone: '',
  academicRank: '',
  employmentStatus: '',
  facultyID: '',
  adminLevel: 'Standard',
};

export function AuthPage({ onAuthenticated }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [registration, setRegistration] = useState(EMPTY_REGISTRATION);
  const [faculties, setFaculties] = useState<{ FacultyID: number; Name: string }[]>([]);
  const [notice, setNotice] = useState<NoticeState>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (mode !== 'register') return;
    component5Api.faculties().then(setFaculties).catch((error: unknown) => {
      setNotice({ kind: 'error', problem: problemOf(error) });
    });
  }, [mode]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        onAuthenticated(await component5Api.login({ email, password }));
        return;
      }

      if (registration.password !== registration.confirmPassword) {
        setNotice({
          kind: 'error',
          problem: {
            message: 'Account not created.',
            reason: 'The passwords do not match.',
            steps: 'Enter the same password in both password fields.',
          },
        });
        return;
      }

      const session = await component5Api.registerAdmin({
        fullName: registration.fullName.trim(),
        universityIDNo: registration.universityIDNo.trim(),
        email: registration.email.trim(),
        password: registration.password,
        phone: registration.phone.trim() || null,
        academicRank: registration.academicRank.trim() || null,
        employmentStatus: registration.employmentStatus || null,
        facultyID: registration.facultyID ? Number(registration.facultyID) : null,
        adminLevel: registration.adminLevel,
      });
      onAuthenticated(session);
    } catch (error) {
      const problem: ApiProblem = problemOf(error);
      setNotice({ kind: 'error', problem });
    } finally {
      setSubmitting(false);
    }
  }

  function updateRegistration(field: keyof typeof EMPTY_REGISTRATION, value: string) {
    setRegistration((current) => ({ ...current, [field]: value }));
  }

  return (
    <main className="general-auth-page">
      <section className="general-auth-card" aria-labelledby="auth-heading">
        <p className="eyebrow">GIU Curriculum &amp; Academic Innovation Management Platform</p>
        <h1 id="auth-heading">{mode === 'login' ? 'Welcome back' : 'Register a System Admin'}</h1>
        <p className="muted">
          {mode === 'login'
            ? 'Sign in with your academic member account.'
            : 'Create the first or an additional System Admin account.'}
        </p>
        <Notice notice={notice} onClose={() => setNotice(null)} />

        <form className="general-form" onSubmit={submit}>
          {mode === 'login' ? (
            <>
              <label>
                Email
                <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
              <label>
                Password
                <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
              </label>
            </>
          ) : (
            <>
              <label>
                Full name
                <input required maxLength={150} value={registration.fullName} onChange={(event) => updateRegistration('fullName', event.target.value)} />
              </label>
              <label>
                University ID
                <input required maxLength={50} value={registration.universityIDNo} onChange={(event) => updateRegistration('universityIDNo', event.target.value)} />
              </label>
              <label>
                Email
                <input type="email" autoComplete="email" required maxLength={150} value={registration.email} onChange={(event) => updateRegistration('email', event.target.value)} />
              </label>
              <label>
                Password
                <input type="password" autoComplete="new-password" minLength={6} maxLength={200} required value={registration.password} onChange={(event) => updateRegistration('password', event.target.value)} />
              </label>
              <label>
                Confirm password
                <input type="password" autoComplete="new-password" minLength={6} required value={registration.confirmPassword} onChange={(event) => updateRegistration('confirmPassword', event.target.value)} />
              </label>
              <label>
                Phone <span className="muted">(optional)</span>
                <input type="tel" maxLength={50} value={registration.phone} onChange={(event) => updateRegistration('phone', event.target.value)} />
              </label>
              <label>
                Academic rank <span className="muted">(optional)</span>
                <input maxLength={50} value={registration.academicRank} onChange={(event) => updateRegistration('academicRank', event.target.value)} />
              </label>
              <label>
                Employment status
                <select value={registration.employmentStatus} onChange={(event) => updateRegistration('employmentStatus', event.target.value)}>
                  <option value="">Not specified</option>
                  <option>Full-Time</option>
                  <option>Part-Time</option>
                  <option>Visiting</option>
                </select>
              </label>
              <label>
                Faculty <span className="muted">(optional)</span>
                <select value={registration.facultyID} onChange={(event) => updateRegistration('facultyID', event.target.value)}>
                  <option value="">No faculty</option>
                  {faculties.map((faculty) => <option key={faculty.FacultyID} value={faculty.FacultyID}>{faculty.Name}</option>)}
                </select>
              </label>
              <label>
                Admin level
                <select value={registration.adminLevel} onChange={(event) => updateRegistration('adminLevel', event.target.value)}>
                  <option>Standard</option>
                  <option>Super</option>
                </select>
              </label>
            </>
          )}

          <button className="btn btn-primary" type="submit" disabled={submitting}>
            {submitting ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create System Admin account'}
          </button>
        </form>

        <button
          className="general-link-button"
          type="button"
          onClick={() => {
            setNotice(null);
            setMode((current) => current === 'login' ? 'register' : 'login');
          }}
        >
          {mode === 'login' ? 'Register a System Admin account' : 'Back to sign in'}
        </button>
      </section>
    </main>
  );
}
