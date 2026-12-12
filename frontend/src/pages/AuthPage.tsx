import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import { component5Api, problemOf, type ApiProblem, type Session } from '../api/component5';
import { CurriculumNetwork } from '../components/CurriculumNetwork';
import { Icon } from '../components/Icon';
import { Notice, type NoticeState } from '../components/Notice';

/** GIU is a German university in Egypt, so the welcome speaks German, Arabic and English. */
const GREETINGS = [
  { text: 'Willkommen.', lang: 'de', name: 'Deutsch' },
  { text: 'أهلاً بك.', lang: 'ar', name: 'العربية' },
  { text: 'Welcome.', lang: 'en', name: 'English' },
];

const TICKER = ['ILO → PLO mapping', 'Dean approvals', 'Accreditation reviews', 'Curriculum versions', 'Innovation initiatives', 'Tool adoption', 'Training sessions', 'Live notifications'];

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
  const [greeting, setGreeting] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [shake, setShake] = useState(0);
  const stage = useRef<HTMLElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setGreeting((g) => (g + 1) % GREETINGS.length), 2800);
    return () => window.clearInterval(timer);
  }, []);

  /** Gentle parallax: the map and the glow lean towards the pointer. */
  function lean(event: PointerEvent<HTMLElement>) {
    const el = stage.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    el.style.setProperty('--mx', String(((event.clientX - box.left) / box.width - 0.5) * 2));
    el.style.setProperty('--my', String(((event.clientY - box.top) / box.height - 0.5) * 2));
  }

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
        setShake((n) => n + 1);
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
      setShake((n) => n + 1);
    } finally {
      setSubmitting(false);
    }
  }

  function updateRegistration(field: keyof typeof EMPTY_REGISTRATION, value: string) {
    setRegistration((current) => ({ ...current, [field]: value }));
  }

  const word = GREETINGS[greeting];

  return (
    <main className="auth" onPointerMove={lean}>
      <div className="auth-intro" aria-hidden="true"><i /><i /><i /></div>

      <section className="auth-stage" ref={stage} aria-hidden="true">
        <div className="auth-glow" />
        <div className="auth-brand">
          <span className="brand-mark"><i /><i /></span>
          <span>
            <strong>GCAIMP</strong>
            <small>German International University</small>
          </span>
        </div>

        <div className="auth-net"><CurriculumNetwork /></div>

        <div className="auth-hello">
          <p className="auth-word" key={greeting} lang={word.lang} dir={word.lang === 'ar' ? 'rtl' : 'ltr'}>{word.text}</p>
          <p className="auth-langs">
            {GREETINGS.map((g, i) => <span key={g.lang} className={i === greeting ? 'on' : ''}>{g.name}</span>)}
          </p>
          <p className="auth-tagline">Curriculum, outcomes and innovation at GIU, in one calm place.</p>
        </div>

        <div className="auth-ticker">
          <div>{[...TICKER, ...TICKER].map((t, i) => <span key={i}>{t}</span>)}</div>
        </div>
        <div className="auth-flag"><i /><i /><i /></div>
      </section>

      <section className="auth-panel">
        <section className={`auth-card mode-${mode}`} key={`${mode}-${shake}`} data-shake={shake > 0 ? 'yes' : 'no'} aria-labelledby="auth-heading">
          <p className="eyebrow">GIU Curriculum &amp; Academic Innovation Management Platform</p>
          <h1 id="auth-heading">{mode === 'login' ? 'Welcome back' : 'Register a System Admin'}</h1>
          <p className="muted">
            {mode === 'login'
              ? 'Sign in with your academic member account.'
              : 'Create the first or an additional System Admin account.'}
          </p>
          <Notice notice={notice} onClose={() => setNotice(null)} />

          <form className="general-form auth-form" onSubmit={submit}>
            {mode === 'login' ? (
              <>
                <label className="auth-field">
                  Email
                  <input type="email" autoComplete="email" required value={email} placeholder="name@giu-uni.de" onChange={(event) => setEmail(event.target.value)} />
                </label>
                <div className="auth-secret">
                  <label className="auth-field">
                    Password
                    <input type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
                  </label>
                  <button
                    type="button"
                    className={showPassword ? 'auth-eye on' : 'auth-eye'}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                      <circle cx="12" cy="12" r="3" />
                      <path className="auth-eye-slash" d="M4 4l16 16" />
                    </svg>
                  </button>
                </div>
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

            <button className={submitting ? 'btn btn-primary auth-submit busy' : 'btn btn-primary auth-submit'} type="submit" disabled={submitting}>
              <span className="auth-submit-label">{submitting ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create System Admin account'}</span>
              {submitting ? <span className="spinner" aria-hidden="true" /> : <span className="auth-submit-icon" aria-hidden="true"><Icon name="arrow" size={18} /></span>}
            </button>
          </form>

          <button
            className="general-link-button auth-switch"
            type="button"
            onClick={() => {
              setNotice(null);
              setShake(0);
              setMode((current) => current === 'login' ? 'register' : 'login');
            }}
          >
            {mode === 'login' ? 'Register a System Admin account' : 'Back to sign in'}
          </button>
        </section>
      </section>
    </main>
  );
}
