import { useState } from 'react';
import { ArrowLeft, Atom, GraduationCap, Shield, Users } from 'lucide-react';
import type { AcademicClass, UserAccount, UserRole } from '../shared/types';
import { apiFetch, setAuthToken } from '../utils/api';

interface AuthPortalProps {
  initialRole: UserRole;
  initialMode: 'login' | 'register';
  classes: AcademicClass[];
  adminClaimRequired: boolean;
  requireBootstrapPasscode: boolean;
  isDevMode: boolean;
  onAuthenticated: (user: UserAccount) => void;
  onBack: () => void;
}

export function AuthPortal({
  initialRole,
  initialMode,
  classes,
  adminClaimRequired,
  requireBootstrapPasscode,
  isDevMode,
  onAuthenticated,
  onBack,
}: AuthPortalProps) {
  const [role, setRole] = useState<UserRole>(initialRole);
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [classId, setClassId] = useState(classes[4]?.id || 'c10');
  const [schoolName, setSchoolName] = useState('');
  const [qualification, setQualification] = useState('');
  const [bootstrapPasscode, setBootstrapPasscode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  function switchRole(nextRole: UserRole) {
    setRole(nextRole);
    setError(null);
    setInfoMessage(null);
    if (nextRole === 'admin') {
      setMode('login');
    }
  }

  function fillDevDemo(targetRole: 'student' | 'teacher') {
    setError(null);
    setInfoMessage(null);
    setMode('login');
    if (targetRole === 'student') {
      setEmail('aarav.sharma@olympians.edu');
      setPassword('Student@2026');
    } else {
      setEmail('dr.meera.iyer@olympians.edu');
      setPassword('Teacher@2026');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setInfoMessage(null);

    try {
      if (role === 'admin' && adminClaimRequired) {
        const res = await apiFetch<{ token: string; user: UserAccount }>('/api/auth/admin-setup', {
          method: 'POST',
          body: {
            name,
            email,
            password,
            bootstrapPasscode: bootstrapPasscode || undefined,
          },
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
        return;
      }

      if (mode === 'register' && (role === 'student' || role === 'teacher')) {
        const res = await apiFetch<{
          token?: string;
          user?: UserAccount;
          pendingApproval?: boolean;
          message?: string;
        }>('/api/auth/register', {
          method: 'POST',
          body: {
            name,
            email,
            password,
            role,
            classId: role === 'student' ? classId : undefined,
            schoolName,
            qualification: role === 'teacher' ? qualification : undefined,
          },
        });
        if (res.pendingApproval) {
          setInfoMessage(
            res.message || 'Faculty application submitted and awaiting administrator approval.'
          );
          setMode('login');
          return;
        }
        if (res.token && res.user) {
          setAuthToken(res.token);
          onAuthenticated(res.user);
        }
        return;
      }

      const res = await apiFetch<{ token: string; user: UserAccount }>('/api/auth/login', {
        method: 'POST',
        body: { email, password, portalRole: role },
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-center py-10 px-4">
      <div className="max-w-md w-full mx-auto">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Science Olympians</span>
        </button>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8">
          <div className="flex items-center gap-2.5 mb-6">
            <span className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center">
              <Atom className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Science Olympians Portal
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Role-verified authentication
              </p>
            </div>
          </div>

          {/* Role Switcher */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 mb-6">
            <button
              type="button"
              onClick={() => switchRole('student')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                role === 'student'
                  ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Student</span>
            </button>
            <button
              type="button"
              onClick={() => switchRole('teacher')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                role === 'teacher'
                  ? 'bg-white dark:bg-slate-800 text-blue-700 dark:text-blue-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Teacher</span>
            </button>
            <button
              type="button"
              onClick={() => switchRole('admin')}
              className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                role === 'admin'
                  ? 'bg-white dark:bg-slate-800 text-violet-700 dark:text-violet-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Admin</span>
            </button>
          </div>

          {/* Login / Register Toggle for Student & Teacher */}
          {role !== 'admin' && (
            <div className="flex items-center justify-between mb-5 text-sm">
              <div className="flex gap-4">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`pb-1 font-semibold border-b-2 transition-colors ${
                    mode === 'login'
                      ? 'border-blue-700 text-blue-700 dark:text-blue-400'
                      : 'border-transparent text-slate-500'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`pb-1 font-semibold border-b-2 transition-colors ${
                    mode === 'register'
                      ? 'border-blue-700 text-blue-700 dark:text-blue-400'
                      : 'border-transparent text-slate-500'
                  }`}
                >
                  {role === 'student' ? 'Create Account' : 'Faculty Application'}
                </button>
              </div>

              {isDevMode && mode === 'login' && (
                <button
                  type="button"
                  onClick={() => fillDevDemo(role)}
                  className="text-xs font-medium text-violet-700 dark:text-violet-400 hover:underline"
                >
                  Fill Demo {role === 'student' ? 'Student' : 'Teacher'}
                </button>
              )}
            </div>
          )}

          {/* First-Run Admin Claim Notice */}
          {role === 'admin' && adminClaimRequired && (
            <div className="mb-5 p-3.5 rounded-xl bg-violet-50 dark:bg-violet-950/50 border border-violet-200 dark:border-violet-800 text-xs text-violet-900 dark:text-violet-200 leading-relaxed">
              <p className="font-semibold mb-1">First-Run Administrator Setup</p>
              <p>
                No administrator account exists yet. Create your primary administrator credentials below—this setup gate locks permanently once claimed.
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {(mode === 'register' || (role === 'admin' && adminClaimRequired)) && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter full name"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@olympians.edu"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={role === 'admin' && adminClaimRequired ? 10 : mode === 'register' ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={
                  role === 'admin' && adminClaimRequired
                    ? 'Minimum 10 characters'
                    : mode === 'register'
                      ? 'Minimum 8 characters'
                      : 'Enter password'
                }
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {role === 'admin' && adminClaimRequired && requireBootstrapPasscode && (
              <div>
                <label htmlFor="auth-passcode" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Admin Bootstrap Passcode
                </label>
                <input
                  id="auth-passcode"
                  type="password"
                  required
                  value={bootstrapPasscode}
                  onChange={(e) => setBootstrapPasscode(e.target.value)}
                  placeholder="Configured server passcode"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-violet-600"
                />
              </div>
            )}

            {mode === 'register' && role === 'student' && (
              <>
                <div>
                  <label htmlFor="auth-class" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Academic Class
                  </label>
                  <select
                    id="auth-class"
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="auth-school" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    School / Institution
                  </label>
                  <input
                    id="auth-school"
                    type="text"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder="Optional school name"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </>
            )}

            {mode === 'register' && role === 'teacher' && (
              <>
                <div>
                  <label htmlFor="auth-qual" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Academic Qualification
                  </label>
                  <input
                    id="auth-qual"
                    type="text"
                    required
                    value={qualification}
                    onChange={(e) => setQualification(e.target.value)}
                    placeholder="M.Sc. Physics / Ph.D. Chemistry"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="auth-tschool" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Institution / Coaching Wing
                  </label>
                  <input
                    id="auth-tschool"
                    type="text"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder="Institution name"
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs font-medium text-rose-800 dark:text-rose-200">
                {error}
              </div>
            )}
            {infoMessage && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                {infoMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-xl transition-colors"
            >
              {submitting
                ? 'Authenticating...'
                : role === 'admin' && adminClaimRequired
                  ? 'Claim Administrator Account'
                  : mode === 'register'
                    ? role === 'teacher'
                      ? 'Submit Faculty Application'
                      : 'Create Student Account'
                    : `Sign In as ${role.charAt(0).toUpperCase() + role.slice(1)}`}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
