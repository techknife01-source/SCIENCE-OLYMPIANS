import { useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  AcademicClass,
  AiFeatureFlags,
  AiUsageSummary,
  AuditLogItem,
  Chapter,
  NoticeItem,
  StudyMaterial,
  Subject,
  UserAccount,
} from '../shared/types';
import { apiFetch, downloadProtectedFile } from '../utils/api';

interface AdminDashboardData {
  kpis: {
    totalStudents: number;
    totalTeachers: number;
    pendingTeachers: number;
    totalQuestions: number;
    totalExams: number;
    totalAttempts: number;
    securityAlerts: number;
  };
  users: UserAccount[];
  classes: AcademicClass[];
  subjects: Subject[];
  chapters: Chapter[];
  notices: NoticeItem[];
  materials: StudyMaterial[];
  auditLogs: AuditLogItem[];
  securityEvents: Array<{
    id: string;
    examTitle: string;
    studentName: string;
    eventType: string;
    details: string;
    createdAt: string;
  }>;
  settings: Record<string, string>;
  supportMessages: Array<{
    id: string;
    name: string;
    email: string;
    subject: string;
    message: string;
    createdAt: string;
  }>;
  subjectActivity: Array<{ subject: string; attempts: number; questions: number }>;
  aiFeatures: AiFeatureFlags;
  aiUsage: AiUsageSummary;
}

interface AdminDashboardProps {
  user: UserAccount;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onGoHome: () => void;
  onLogout: () => void;
}

export function AdminDashboard({
  user,
  theme,
  onToggleTheme,
  onGoHome,
  onLogout,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<'overview' | 'users' | 'content' | 'ai' | 'security' | 'settings'>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [userSearch, setUserSearch] = useState('');
  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    password: '',
    role: 'student' as 'student' | 'teacher',
    classId: 'c10',
    schoolName: '',
  });

  const [newNotice, setNewNotice] = useState({
    title: '',
    category: 'exam' as 'exam' | 'result' | 'scholarship' | 'general',
    content: '',
    pinned: true,
  });

  const [newMaterial, setNewMaterial] = useState({
    title: '',
    description: '',
    classId: 'c10',
    subjectId: 'phy',
    materialType: 'pdf' as 'pdf' | 'video' | 'notes',
    accessTier: 'free' as 'free' | 'premium',
    resourceUrl: '',
  });

  const [newSubject, setNewSubject] = useState({ name: '', code: '', description: '' });
  const [settingsForm, setSettingsForm] = useState<Record<string, string>>({});

  async function loadAdmin() {
    setLoading(true);
    try {
      const res = await apiFetch<AdminDashboardData>('/api/admin/dashboard');
      setData(res);
      setSettingsForm(res.settings);
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAdmin();
  }, []);

  async function handleUserAction(id: string, patch: { status?: string }) {
    try {
      await apiFetch(`/api/admin/users/${id}`, { method: 'PATCH', body: patch });
      setBanner({ type: 'ok', text: 'User account updated.' });
      await loadAdmin();
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    }
  }

  async function handleDeleteUser(id: string) {
    try {
      await apiFetch(`/api/admin/users/${id}`, { method: 'DELETE' });
      setBanner({ type: 'ok', text: 'User deleted.' });
      await loadAdmin();
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/users', { method: 'POST', body: newUser });
      setBanner({ type: 'ok', text: 'Account created.' });
      setNewUser({ name: '', email: '', password: '', role: 'student', classId: 'c10', schoolName: '' });
      await loadAdmin();
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    }
  }

  async function handleCreateNotice(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/notices', { method: 'POST', body: newNotice });
      setBanner({ type: 'ok', text: 'Notice published.' });
      setNewNotice({ title: '', category: 'exam', content: '', pinned: true });
      await loadAdmin();
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    }
  }

  async function handleCreateMaterial(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/materials', { method: 'POST', body: newMaterial });
      setBanner({ type: 'ok', text: 'Study material added.' });
      setNewMaterial({
        title: '',
        description: '',
        classId: 'c10',
        subjectId: 'phy',
        materialType: 'pdf',
        accessTier: 'free',
        resourceUrl: '',
      });
      await loadAdmin();
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    }
  }

  async function handleCreateSubject(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/subjects', { method: 'POST', body: newSubject });
      setBanner({ type: 'ok', text: 'Subject created.' });
      setNewSubject({ name: '', code: '', description: '' });
      await loadAdmin();
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', { method: 'PUT', body: settingsForm });
      setBanner({ type: 'ok', text: 'System settings saved.' });
      await loadAdmin();
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    }
  }

  async function handleToggleAiFeature(settingKey: string, enabled: boolean) {
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: { [settingKey]: enabled ? 'true' : 'false' },
      });
      setBanner({ type: 'ok', text: 'AI feature control updated.' });
      await loadAdmin();
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    }
  }

  async function handleSaveAiQuota(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PUT',
        body: { ai_daily_user_quota: String(settingsForm.ai_daily_user_quota || '30') },
      });
      setBanner({ type: 'ok', text: 'AI daily user quota updated.' });
      await loadAdmin();
    } catch (err: any) {
      setBanner({ type: 'err', text: err.message });
    }
  }

  const navItems = [
    { id: 'overview', label: 'Analytics Overview', icon: LayoutDashboard },
    { id: 'users', label: 'Users & Approvals', icon: Users },
    { id: 'content', label: 'Content & Catalog', icon: BookOpen },
    { id: 'ai', label: 'AI Governance', icon: Sparkles },
    { id: 'security', label: 'Security & Audit Logs', icon: ShieldCheck },
    { id: 'settings', label: 'Settings & Backups', icon: Settings },
  ] as const;

  const filteredUsers = (data?.users ?? []).filter(
    (u) =>
      !userSearch.trim() ||
      u.name.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.email.toLowerCase().includes(userSearch.toLowerCase())
  );

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex">
      <aside
        className={`hidden lg:flex lg:sticky lg:top-0 lg:h-screen shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-all duration-200 ${
          sidebarCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          {!sidebarCollapsed && <span className="font-display font-bold text-base truncate">Admin Console</span>}
          <button
            type="button"
            aria-label="Toggle sidebar"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                  tab === item.id
                    ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
          <button
            type="button"
            onClick={onGoHome}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Home className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Public Website</span>}
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open mobile navigation"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-800 shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-bold truncate">{user.name}</p>
              <p className="text-xs text-slate-500 truncate">Platform Administrator · {user.email}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden px-2.5 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-800 rounded-lg"
            >
              Logout
            </button>
          </div>
        </header>

        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 lg:hidden flex">
            <div className="w-64 bg-white dark:bg-slate-900 h-full p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-4 border-b border-slate-200 dark:border-slate-800">
                  <span className="font-bold">Admin Console</span>
                  <button type="button" aria-label="Close mobile navigation" onClick={() => setMobileNavOpen(false)}>
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <nav className="mt-4 space-y-1">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setTab(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium ${
                          tab === item.id
                            ? 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>
              <div className="space-y-1 border-t border-slate-200 dark:border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={onGoHome}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Home className="w-4 h-4" />
                  <span>Public Website</span>
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-sm text-rose-600 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
            <div className="flex-1" onClick={() => setMobileNavOpen(false)} />
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1280px] w-full mx-auto space-y-6">
          {banner && (
            <div
              className={`p-3.5 rounded-xl border text-sm flex items-center justify-between ${
                banner.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
              }`}
            >
              <span>{banner.text}</span>
              <button type="button" onClick={() => setBanner(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {loading || !data ? (
            <p className="text-sm text-slate-500">Loading administrator console...</p>
          ) : (
            <>
              {/* OVERVIEW */}
              {tab === 'overview' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Students</p>
                      <p className="text-2xl font-bold tabular-nums">{data.kpis.totalStudents}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Teachers</p>
                      <p className="text-2xl font-bold tabular-nums">{data.kpis.totalTeachers}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Pending Approvals</p>
                      <p className="text-2xl font-bold tabular-nums text-amber-600">
                        {data.kpis.pendingTeachers}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Questions</p>
                      <p className="text-2xl font-bold tabular-nums">{data.kpis.totalQuestions}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Examinations</p>
                      <p className="text-2xl font-bold tabular-nums">{data.kpis.totalExams}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Total Attempts</p>
                      <p className="text-2xl font-bold tabular-nums">{data.kpis.totalAttempts}</p>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                    <h2 className="text-base font-bold mb-4">Platform Activity by Subject</h2>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.subjectActivity}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                          <XAxis dataKey="subject" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Bar dataKey="questions" name="Questions" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
                          <Bar dataKey="attempts" name="Exam Attempts" fill="#7c3aed" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              )}

              {/* USERS & APPROVALS */}
              {tab === 'users' && (
                <div className="space-y-6">
                  <form
                    onSubmit={handleCreateUser}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
                  >
                    <h2 className="text-base font-bold">Create Student or Teacher Account</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                      <input
                        required
                        type="text"
                        placeholder="Full name"
                        value={newUser.name}
                        onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        required
                        type="email"
                        placeholder="Email"
                        value={newUser.email}
                        onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        required
                        minLength={8}
                        type="password"
                        placeholder="Password (min 8)"
                        value={newUser.password}
                        onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <select
                        aria-label="Account role"
                        value={newUser.role}
                        onChange={(e) =>
                          setNewUser({ ...newUser, role: e.target.value as 'student' | 'teacher' })
                        }
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="student">Student</option>
                        <option value="teacher">Teacher</option>
                      </select>
                      <select
                        aria-label="Class"
                        value={newUser.classId}
                        onChange={(e) => setNewUser({ ...newUser, classId: e.target.value })}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        {data.classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg"
                      >
                        Create User
                      </button>
                    </div>
                  </form>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="text-base font-bold">All Platform Accounts</h2>
                      <input
                        type="search"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                        placeholder="Search by name or email..."
                        className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-64"
                      />
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                            <th className="py-2 pr-3">Name & Email</th>
                            <th className="py-2 px-3">Role</th>
                            <th className="py-2 px-3">Status</th>
                            <th className="py-2 px-3">Class / Info</th>
                            <th className="py-2 pl-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredUsers.map((u) => (
                            <tr key={u.id}>
                              <td className="py-3 pr-3">
                                <p className="font-medium">{u.name}</p>
                                <p className="text-xs text-slate-500">{u.email}</p>
                              </td>
                              <td className="py-3 px-3 text-xs uppercase font-semibold">{u.role}</td>
                              <td className="py-3 px-3 text-xs font-semibold">
                                <span
                                  className={
                                    u.status === 'active'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : u.status === 'pending'
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : 'text-rose-700 dark:text-rose-400'
                                  }
                                >
                                  {u.status.toUpperCase()}
                                </span>
                              </td>
                              <td className="py-3 px-3 text-xs text-slate-500">
                                {u.className || u.qualification || u.schoolName || '—'}
                              </td>
                              <td className="py-3 pl-3 text-right space-x-2 whitespace-nowrap">
                                {u.status !== 'active' && (
                                  <button
                                    type="button"
                                    onClick={() => handleUserAction(u.id, { status: 'active' })}
                                    className="px-2.5 py-1 text-xs font-semibold text-emerald-700 border border-emerald-300 rounded-md"
                                  >
                                    {u.status === 'pending' ? 'Approve' : 'Activate'}
                                  </button>
                                )}
                                {u.status === 'active' && u.id !== user.id && (
                                  <button
                                    type="button"
                                    onClick={() => handleUserAction(u.id, { status: 'suspended' })}
                                    className="px-2.5 py-1 text-xs font-semibold text-amber-700 border border-amber-300 rounded-md"
                                  >
                                    Suspend
                                  </button>
                                )}
                                {u.id !== user.id && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteUser(u.id)}
                                    className="px-2.5 py-1 text-xs font-semibold text-rose-700 border border-rose-300 rounded-md"
                                  >
                                    Delete
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* CONTENT: SUBJECTS, NOTICES, MATERIALS */}
              {tab === 'content' && (
                <div className="space-y-6">
                  {/* Subjects */}
                  <form
                    onSubmit={handleCreateSubject}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
                  >
                    <h2 className="text-base font-bold">Manage Subjects ({data.subjects.length})</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <input
                        required
                        placeholder="Subject Name (e.g. Earth Science)"
                        value={newSubject.name}
                        onChange={(e) => setNewSubject({ ...newSubject, name: e.target.value })}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        required
                        placeholder="Code (e.g. GEO)"
                        value={newSubject.code}
                        onChange={(e) => setNewSubject({ ...newSubject, code: e.target.value })}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        placeholder="Description"
                        value={newSubject.description}
                        onChange={(e) => setNewSubject({ ...newSubject, description: e.target.value })}
                        className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg">
                        Add Subject
                      </button>
                    </div>
                  </form>

                  {/* Notices */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <form
                      onSubmit={handleCreateNotice}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
                    >
                      <h2 className="text-base font-bold">Publish Official Notice</h2>
                      <input
                        required
                        placeholder="Notice Title"
                        value={newNotice.title}
                        onChange={(e) => setNewNotice({ ...newNotice, title: e.target.value })}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <select
                        aria-label="Notice category"
                        value={newNotice.category}
                        onChange={(e) =>
                          setNewNotice({ ...newNotice, category: e.target.value as any })
                        }
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="exam">Examination</option>
                        <option value="result">Result</option>
                        <option value="scholarship">Scholarship</option>
                        <option value="general">General</option>
                      </select>
                      <textarea
                        required
                        rows={3}
                        placeholder="Notice announcement details..."
                        value={newNotice.content}
                        onChange={(e) => setNewNotice({ ...newNotice, content: e.target.value })}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg">
                        Publish Notice
                      </button>

                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        {data.notices.map((n) => (
                          <div key={n.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-medium">{n.title}</span>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/notices/${n.id}`, { method: 'DELETE' });
                                await loadAdmin();
                              }}
                              className="text-rose-600 shrink-0"
                            >
                              Delete
                            </button>
                          </div>
                        ))}
                      </div>
                    </form>

                    {/* Study Materials */}
                    <form
                      onSubmit={handleCreateMaterial}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
                    >
                      <h2 className="text-base font-bold">Publish Study Material</h2>
                      <input
                        required
                        placeholder="Material Title"
                        value={newMaterial.title}
                        onChange={(e) => setNewMaterial({ ...newMaterial, title: e.target.value })}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          aria-label="Material subject"
                          value={newMaterial.subjectId}
                          onChange={(e) => setNewMaterial({ ...newMaterial, subjectId: e.target.value })}
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {data.subjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label="Access tier"
                          value={newMaterial.accessTier}
                          onChange={(e) =>
                            setNewMaterial({ ...newMaterial, accessTier: e.target.value as 'free' | 'premium' })
                          }
                          className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="free">Free Access</option>
                          <option value="premium">Premium (Signed-in)</option>
                        </select>
                      </div>
                      <textarea
                        required
                        rows={2}
                        placeholder="Description and learning objectives..."
                        value={newMaterial.description}
                        onChange={(e) => setNewMaterial({ ...newMaterial, description: e.target.value })}
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg">
                        Add Study Material
                      </button>

                      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        {data.materials.map((m) => (
                          <div key={m.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-medium">
                              {m.title} ({m.accessTier})
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiFetch(`/api/admin/materials/${m.id}`, { method: 'DELETE' });
                                await loadAdmin();
                              }}
                              className="text-rose-600 shrink-0"
                            >
                              Delete
                            </button>
                          </div>
                        ))}
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {/* AI GOVERNANCE & COST MONITORING */}
              {tab === 'ai' && (
                <div className="space-y-6">
                  {/* Usage & Cost KPIs */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Total AI Requests</p>
                      <p className="text-2xl font-bold tabular-nums">{data.aiUsage.totalCalls}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Successful Calls</p>
                      <p className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {data.aiUsage.successfulCalls}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Total Tokens Consumed</p>
                      <p className="text-2xl font-bold tabular-nums">
                        {(data.aiUsage.totalInputTokens + data.aiUsage.totalOutputTokens).toLocaleString()}
                      </p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                      <p className="text-xs text-slate-500">Estimated Cost (USD)</p>
                      <p className="text-2xl font-bold tabular-nums text-violet-700 dark:text-violet-400">
                        ${data.aiUsage.totalEstimatedCostUsd.toFixed(4)}
                      </p>
                    </div>
                  </div>

                  {/* Feature Toggles + Daily Quota */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                      <div>
                        <h2 className="text-base font-bold">Gemini AI Feature Switches</h2>
                        <p className="text-xs text-slate-500">
                          Enable or disable individual AI capabilities across Student and Teacher portals in real time.
                        </p>
                      </div>

                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {[
                          {
                            key: 'ai_feature_question_gen',
                            enabled: data.aiFeatures.question_gen,
                            title: 'AI Question Generator (Teachers)',
                            desc: 'Drafts structured 4-option MCQs requiring teacher approval.',
                          },
                          {
                            key: 'ai_feature_tutor',
                            enabled: data.aiFeatures.tutor,
                            title: 'AI Science Tutor (Students)',
                            desc: 'Multi-turn grade-appropriate science concept tutor chatbot.',
                          },
                          {
                            key: 'ai_feature_explanation',
                            enabled: data.aiFeatures.explanation,
                            title: 'AI Explanation System (Post-Publication)',
                            desc: 'Step-by-step question explanations available only after results publish.',
                          },
                          {
                            key: 'ai_feature_analyzer',
                            enabled: data.aiFeatures.analyzer,
                            title: 'AI Performance Analyzer',
                            desc: 'Identifies weak chapters and study plans from real database results.',
                          },
                          {
                            key: 'ai_feature_practice',
                            enabled: data.aiFeatures.practice,
                            title: 'AI Practice Generator',
                            desc: 'Personalized non-graded practice quizzes based on student weak areas.',
                          },
                        ].map((item) => (
                          <div key={item.key} className="py-3 flex items-center justify-between gap-4">
                            <div>
                              <p className="text-sm font-semibold">{item.title}</p>
                              <p className="text-xs text-slate-500">{item.desc}</p>
                            </div>
                            <button
                              type="button"
                              aria-label={`Toggle ${item.title}`}
                              onClick={() => handleToggleAiFeature(item.key, !item.enabled)}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors shrink-0 ${
                                item.enabled
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {item.enabled ? 'Enabled' : 'Disabled'}
                            </button>
                          </div>
                        ))}
                      </div>

                      <form onSubmit={handleSaveAiQuota} className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-3">
                        <div>
                          <label className="block text-xs font-medium mb-1">
                            Daily AI Quota Per User (requests / 24h)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={500}
                            value={settingsForm.ai_daily_user_quota || String(data.aiFeatures.dailyUserQuota)}
                            onChange={(e) =>
                              setSettingsForm({ ...settingsForm, ai_daily_user_quota: e.target.value })
                            }
                            className="w-32 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                          />
                        </div>
                        <button
                          type="submit"
                          className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                        >
                          Update Quota
                        </button>
                      </form>
                    </div>

                    <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col">
                      <h2 className="text-base font-bold mb-3">AI Calls by Feature</h2>
                      {data.aiUsage.byFeature.length === 0 ? (
                        <p className="text-sm text-slate-500 my-auto text-center py-12">
                          No Gemini API usage recorded yet.
                        </p>
                      ) : (
                        <div className="h-64">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={data.aiUsage.byFeature}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                              <XAxis dataKey="feature" tick={{ fontSize: 11 }} />
                              <YAxis tick={{ fontSize: 11 }} />
                              <Tooltip />
                              <Bar dataKey="calls" name="Requests" fill="#7c3aed" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Detailed AI Usage & Cost Logs */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                    <h2 className="text-base font-bold mb-3">Recent AI API Telemetry & Cost Log</h2>
                    {data.aiUsage.recentLogs.length === 0 ? (
                      <p className="text-sm text-slate-500">No AI invocations logged yet.</p>
                    ) : (
                      <div className="overflow-x-auto max-h-80">
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                              <th className="py-2 pr-3">Time</th>
                              <th className="py-2 px-3">User</th>
                              <th className="py-2 px-3">Feature</th>
                              <th className="py-2 px-3 text-right">Tokens (In/Out)</th>
                              <th className="py-2 px-3 text-right">Est. Cost</th>
                              <th className="py-2 px-3 text-right">Latency</th>
                              <th className="py-2 pl-3">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {data.aiUsage.recentLogs.map((log) => (
                              <tr key={log.id}>
                                <td className="py-2 pr-3 font-mono tabular-nums whitespace-nowrap">
                                  {new Date(log.createdAt).toLocaleString()}
                                </td>
                                <td className="py-2 px-3">
                                  {log.userEmail} ({log.userRole})
                                </td>
                                <td className="py-2 px-3 font-mono">{log.feature}</td>
                                <td className="py-2 px-3 text-right tabular-nums">
                                  {log.inputTokens} / {log.outputTokens}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums font-mono">
                                  ${log.estimatedCostUsd.toFixed(5)}
                                </td>
                                <td className="py-2 px-3 text-right tabular-nums">{log.latencyMs}ms</td>
                                <td className="py-2 pl-3">
                                  <span
                                    className={`font-semibold uppercase ${
                                      log.status === 'success'
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-rose-700 dark:text-rose-400'
                                    }`}
                                  >
                                    {log.status}
                                  </span>
                                  {log.errorMessage && (
                                    <p className="text-slate-500 max-w-xs truncate">{log.errorMessage}</p>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SECURITY & AUDIT LOGS */}
              {tab === 'security' && (
                <div className="space-y-6">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                    <h2 className="text-base font-bold mb-3">Platform Security Audit Logs</h2>
                    <div className="overflow-x-auto max-h-80">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <th className="py-2 pr-3">Timestamp</th>
                            <th className="py-2 px-3">Actor</th>
                            <th className="py-2 px-3">Action</th>
                            <th className="py-2 px-3">Details</th>
                            <th className="py-2 pl-3">IP</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {data.auditLogs.map((l) => (
                            <tr key={l.id}>
                              <td className="py-2 pr-3 font-mono tabular-nums whitespace-nowrap">
                                {new Date(l.createdAt).toLocaleString()}
                              </td>
                              <td className="py-2 px-3">{l.actorEmail || 'anonymous'}</td>
                              <td className="py-2 px-3 font-mono font-semibold text-blue-700 dark:text-blue-400">
                                {l.action}
                              </td>
                              <td className="py-2 px-3">{l.details || l.targetType}</td>
                              <td className="py-2 pl-3 font-mono">{l.ipAddress}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
                    <h2 className="text-base font-bold mb-3">Examination Proctoring Events</h2>
                    {data.securityEvents.length === 0 ? (
                      <p className="text-sm text-slate-500">No exam security events recorded yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {data.securityEvents.map((se) => (
                          <div key={se.id} className="py-2.5 flex items-center justify-between gap-4">
                            <div>
                              <span className="font-semibold">{se.studentName}</span> · {se.examTitle} ·{' '}
                              <span className="font-mono text-amber-700 dark:text-amber-400">
                                {se.eventType}
                              </span>
                              <p className="text-slate-500">{se.details}</p>
                            </div>
                            <span className="font-mono tabular-nums text-slate-400 shrink-0">
                              {new Date(se.createdAt).toLocaleString()}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SETTINGS & BACKUPS */}
              {tab === 'settings' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <form
                    onSubmit={handleSaveSettings}
                    className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
                  >
                    <h2 className="text-base font-bold">System Configuration</h2>
                    <div>
                      <label className="block text-xs font-medium mb-1">Announcement Banner</label>
                      <input
                        type="text"
                        value={settingsForm.announcement_banner || ''}
                        onChange={(e) =>
                          setSettingsForm({ ...settingsForm, announcement_banner: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium mb-1">Student Registration</label>
                        <select
                          value={settingsForm.allow_student_registration || 'true'}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              allow_student_registration: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="true">Open</option>
                          <option value="false">Closed</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Teacher Applications</label>
                        <select
                          value={settingsForm.allow_teacher_registration || 'true'}
                          onChange={(e) =>
                            setSettingsForm({
                              ...settingsForm,
                              allow_teacher_registration: e.target.value,
                            })
                          }
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="true">Open (Admin Approval)</option>
                          <option value="false">Closed</option>
                        </select>
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-xl"
                    >
                      Save Settings
                    </button>
                  </form>

                  <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                    <div className="flex items-center gap-2">
                      <Database className="w-5 h-5 text-violet-700 dark:text-violet-400" />
                      <h2 className="text-base font-bold">Database Backup & Inquiries</h2>
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      Export a complete JSON snapshot of academic taxonomy, question banks, exams, notices, and settings for off-site archival.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        downloadProtectedFile('/api/admin/backup', 'science_olympians_backup.json')
                      }
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-violet-700 hover:bg-violet-800 rounded-xl"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download JSON Backup</span>
                    </button>

                    <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
                      <p className="text-xs font-bold">Recent Support Messages ({data.supportMessages.length})</p>
                      {data.supportMessages.slice(0, 4).map((m) => (
                        <div key={m.id} className="text-xs p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                          <p className="font-semibold">{m.subject}</p>
                          <p className="text-slate-500">{m.name} ({m.email})</p>
                          <p className="mt-1">{m.message}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
