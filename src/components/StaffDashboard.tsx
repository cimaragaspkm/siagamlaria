import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  linkWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  MailCheck,
  MapPin,
  MessageCircle,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  LAB_RESULT_LABELS,
  PLASMODIUM_LABELS,
  REPORT_STATUS_LABELS,
  STRATA_META,
  TRAVEL_PURPOSE_LABELS,
  type EndemicityLevel,
  type LabResult,
  type MalariaRegion,
  type PlasmodiumType,
  type PublicSettings,
  type RegionOverrideDoc,
  type RegionScope,
  type ReportStatus,
  type ScreeningReport,
  type StaffMember,
} from '../types/malaria';
import { INITIAL_ADMIN_EMAIL, auth, googleProvider, isInitialAdmin } from '../lib/firebase';
import {
  addStaffMember,
  checkIsRegisteredStaff,
  deleteRegionOverride,
  deleteScreeningReport,
  deleteStaffMember,
  fetchStaffList,
  savePublicSettings,
  subscribeReports,
  toggleStaffActive,
  updateReportFollowUp,
  upsertRegionOverride,
} from '../lib/firestoreService';
import {
  buildStaffToCitizenWaUrl,
  exportReportsCsv,
  formatApiNumber,
  formatIndonesianDate,
  formatTimestamp,
} from '../lib/malariaUtils';

interface StaffDashboardProps {
  authReady: boolean;
  user: User | null;
  regions: MalariaRegion[];
  overrides: RegionOverrideDoc[];
  settings: PublicSettings;
  onSettingsUpdated: (next: PublicSettings) => void;
  onOverridesChanged: () => Promise<void>;
}

type StaffTab = 'laporan' | 'zona' | 'pengaturan';
type AuthMode = 'login' | 'register' | 'reset';

function mapFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Login Email & Password belum diaktifkan di Firebase Console. Aktifkan di Authentication → Sign-in method → Email/Password.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau password salah. Periksa kembali atau gunakan Lupa Password.';
    case 'auth/email-already-in-use':
      return 'Email sudah terdaftar. Silakan pilih tab Masuk, atau gunakan Lupa Password untuk membuat password khusus.';
    case 'auth/weak-password':
      return 'Password terlalu lemah. Gunakan minimal 6 karakter.';
    case 'auth/invalid-email':
      return 'Format alamat email tidak valid.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan. Tunggu beberapa saat lalu coba kembali.';
    case 'auth/requires-recent-login':
      return 'Demi keamanan, silakan keluar lalu masuk kembali sebelum mengubah password.';
    case 'auth/provider-already-linked':
      return 'Email ini sudah memiliki password. Silakan isi untuk memperbarui password.';
    default:
      return 'Proses masuk gagal. Pastikan koneksi internet aktif dan coba kembali.';
  }
}

export function StaffDashboard({
  authReady,
  user,
  regions,
  overrides,
  settings,
  onSettingsUpdated,
  onOverridesChanged,
}: StaffDashboardProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginConfirmPassword, setLoginConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [verifyTick, setVerifyTick] = useState(0);
  const [checkingVerify, setCheckingVerify] = useState(false);

  const [checkingRole, setCheckingRole] = useState(false);
  const [isStaffMember, setIsStaffMember] = useState(false);

  // Custom password management (inside Settings tab)
  const [newAccountPassword, setNewAccountPassword] = useState('');
  const [confirmAccountPassword, setConfirmAccountPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState('');
  const [passwordError, setPasswordError] = useState('');

  const emailVerified = Boolean(user?.emailVerified || verifyTick > 0 && auth.currentUser?.emailVerified);
  const isAdminUser = isInitialAdmin(user?.email, emailVerified);
  const hasAccess = isAdminUser || isStaffMember;

  const [activeTab, setActiveTab] = useState<StaffTab>('laporan');

  // Reports state
  const [reports, setReports] = useState<ScreeningReport[]>([]);
  const [loadingReports, setLoadingReports] = useState(false);
  const [reportsError, setReportsError] = useState('');
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'semua' | ReportStatus>('semua');
  const [zoneFilter, setZoneFilter] = useState<'semua' | EndemicityLevel>('semua');

  // Selected report modal state
  const [selectedReport, setSelectedReport] = useState<ScreeningReport | null>(null);
  const [editStatus, setEditStatus] = useState<ReportStatus>('menunggu');
  const [editSchedule, setEditSchedule] = useState('');
  const [editLab, setEditLab] = useState<LabResult>('belum');
  const [editPlasmodium, setEditPlasmodium] = useState<PlasmodiumType>('tidak_ada');
  const [editStaffNotes, setEditStaffNotes] = useState('');
  const [savingFollowUp, setSavingFollowUp] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState('');

  // Region override editor state
  const [ovId, setOvId] = useState('');
  const [ovName, setOvName] = useState('');
  const [ovParent, setOvParent] = useState('');
  const [ovCountry, setOvCountry] = useState('Indonesia');
  const [ovScope, setOvScope] = useState<RegionScope>('indonesia');
  const [ovLevel, setOvLevel] = useState<Exclude<EndemicityLevel, 'tidak_diketahui'>>('tinggi');
  const [ovApi, setOvApi] = useState('0');
  const [ovLat, setOvLat] = useState('-2.5');
  const [ovLng, setOvLng] = useState('118.0');
  const [ovSource, setOvSource] = useState('Dinkes / SISMAL');
  const [ovNotes, setOvNotes] = useState('');
  const [savingOv, setSavingOv] = useState(false);

  // Settings & staff state
  const [setName, setSetName] = useState(settings.puskesmasName);
  const [setAddress, setSetAddress] = useState(settings.address);
  const [setHours, setSetHours] = useState(settings.serviceHours);
  const [setWa, setSetWa] = useState(settings.whatsappNumber);
  const [setHotline, setSetHotline] = useState(settings.hotlineNote);
  const [savingSettings, setSavingSettings] = useState(false);

  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffName, setNewStaffName] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);

  const [telegramConfigured, setTelegramConfigured] = useState<boolean | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(''), 3200);
  };

  // Sync settings form when settings load
  useEffect(() => {
    setSetName(settings.puskesmasName);
    setSetAddress(settings.address);
    setSetHours(settings.serviceHours);
    setSetWa(settings.whatsappNumber);
    setSetHotline(settings.hotlineNote);
  }, [settings]);

  // Verify staff role for non-admin signed-in users
  useEffect(() => {
    let active = true;
    if (!authReady || !user) {
      setIsStaffMember(false);
      setCheckingRole(false);
      return;
    }
    if (isAdminUser) {
      setIsStaffMember(true);
      setCheckingRole(false);
      return;
    }
    if (!user.email || !emailVerified) {
      setIsStaffMember(false);
      setCheckingRole(false);
      return;
    }
    setCheckingRole(true);
    checkIsRegisteredStaff(user.email)
      .then((ok) => {
        if (active) setIsStaffMember(ok);
      })
      .finally(() => {
        if (active) setCheckingRole(false);
      });
    return () => {
      active = false;
    };
  }, [authReady, user, isAdminUser, emailVerified, verifyTick]);

  // Subscribe to screening reports only after authReady + verified staff/admin access
  useEffect(() => {
    if (!authReady || !user || !hasAccess) {
      setReports([]);
      return;
    }
    setLoadingReports(true);
    setReportsError('');
    const unsub = subscribeReports(
      (data) => {
        setReports(data);
        setLoadingReports(false);
      },
      (err) => {
        setLoadingReports(false);
        setReportsError(
          err.message.includes('Missing or insufficient permissions')
            ? 'Akses laporan ditolak. Pastikan email Anda terdaftar sebagai petugas aktif.'
            : 'Gagal memuat laporan skrining.',
        );
      },
    );
    return () => unsub();
  }, [authReady, user, hasAccess]);

  // Load staff list & Telegram server status when admin opens Settings
  useEffect(() => {
    if (!isAdminUser || activeTab !== 'pengaturan') return;
    fetchStaffList()
      .then(setStaffList)
      .catch((err) => console.error('Load staff list error:', err));

    fetch('/api/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { telegramConfigured?: boolean } | null) => {
        setTelegramConfigured(json ? Boolean(json.telegramConfigured) : null);
      })
      .catch(() => setTelegramConfigured(null));
  }, [isAdminUser, activeTab]);

  const handleEmailAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');

    const email = loginEmail.trim();
    if (!email) {
      setAuthError('Mohon masukkan alamat email.');
      return;
    }

    setSigningIn(true);
    try {
      if (authMode === 'reset') {
        await sendPasswordResetEmail(auth, email);
        setAuthNotice(
          `Link atur/reset password telah dikirim ke ${email}. Cek kotak masuk atau folder spam Anda.`,
        );
        return;
      }

      if (loginPassword.length < 6) {
        setAuthError('Password minimal 6 karakter.');
        return;
      }

      if (authMode === 'register') {
        if (loginPassword !== loginConfirmPassword) {
          setAuthError('Konfirmasi password tidak sama.');
          return;
        }
        const cred = await createUserWithEmailAndPassword(auth, email, loginPassword);
        await sendEmailVerification(cred.user);
        setAuthNotice(
          `Akun berhasil dibuat! Link verifikasi telah dikirim ke ${email}. Silakan klik link tersebut agar akses petugas aktif.`,
        );
        setLoginPassword('');
        setLoginConfirmPassword('');
        return;
      }

      await signInWithEmailAndPassword(auth, email, loginPassword);
      setLoginPassword('');
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthNotice('');
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(mapFirebaseAuthError(err));
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    setAuthError('');
    setAuthNotice('');
    setCheckingVerify(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setAuthNotice('Link verifikasi baru telah dikirim. Periksa kotak masuk atau folder spam email Anda.');
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setCheckingVerify(false);
    }
  };

  const handleCheckVerified = async () => {
    if (!auth.currentUser) return;
    setAuthError('');
    setAuthNotice('');
    setCheckingVerify(true);
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      if (auth.currentUser.emailVerified) {
        setVerifyTick((t) => t + 1);
      } else {
        setAuthError('Email belum terverifikasi. Pastikan Anda sudah mengklik link di email terlebih dahulu.');
      }
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setCheckingVerify(false);
    }
  };

  const handleSaveCustomPassword = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordMessage('');
    if (!auth.currentUser || !auth.currentUser.email) return;
    if (newAccountPassword.length < 6) {
      setPasswordError('Password khusus minimal 6 karakter.');
      return;
    }
    if (newAccountPassword !== confirmAccountPassword) {
      setPasswordError('Konfirmasi password tidak cocok.');
      return;
    }

    setSavingPassword(true);
    try {
      const hasPasswordProvider = auth.currentUser.providerData.some(
        (p) => p.providerId === 'password',
      );
      if (hasPasswordProvider) {
        await updatePassword(auth.currentUser, newAccountPassword);
      } else {
        const credential = EmailAuthProvider.credential(
          auth.currentUser.email,
          newAccountPassword,
        );
        await linkWithCredential(auth.currentUser, credential);
      }
      setNewAccountPassword('');
      setConfirmAccountPassword('');
      setPasswordMessage(
        'Password khusus berhasil disimpan! Mulai sekarang Anda bisa masuk memakai email dan password ini tanpa perlu Google.',
      );
    } catch (err) {
      setPasswordError(mapFirebaseAuthError(err));
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setSelectedReport(null);
    setActiveTab('laporan');
    setAuthError('');
    setAuthNotice('');
    setVerifyTick(0);
  };

  const openReport = (r: ScreeningReport) => {
    setSelectedReport(r);
    setEditStatus(r.status);
    setEditSchedule(r.scheduledDate);
    setEditLab(r.labResult);
    setEditPlasmodium(r.plasmodiumType);
    setEditStaffNotes(r.staffNotes);
    setConfirmDeleteId(null);
  };

  const handleSaveFollowUp = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedReport || !user?.email) return;
    setSavingFollowUp(true);
    try {
      await updateReportFollowUp(
        selectedReport.id,
        {
          status: editStatus,
          scheduledDate: editSchedule,
          labResult: editLab,
          plasmodiumType:
            editLab === 'positif_rdt' || editLab === 'positif_mikroskopis'
              ? editPlasmodium
              : 'tidak_ada',
          staffNotes: editStaffNotes,
        },
        user.email,
      );
      showToast(`Tindak lanjut ${selectedReport.referenceCode} berhasil disimpan.`);
      setSelectedReport(null);
    } catch (err) {
      console.error('Save follow-up error:', err);
      showToast('Gagal menyimpan tindak lanjut. Periksa hak akses atau status laporan.');
    } finally {
      setSavingFollowUp(false);
    }
  };

  const handleDeleteReport = async (reportId: string) => {
    try {
      await deleteScreeningReport(reportId);
      setConfirmDeleteId(null);
      setSelectedReport(null);
      showToast('Laporan berhasil dihapus.');
    } catch (err) {
      console.error('Delete report error:', err);
      showToast('Gagal menghapus laporan.');
    }
  };

  const handleSaveOverride = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.email || !ovName.trim()) return;
    setSavingOv(true);
    try {
      const targetId =
        ovId.trim() ||
        `${ovScope === 'indonesia' ? 'id' : 'gl'}-${ovName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      await upsertRegionOverride(
        targetId,
        {
          name: ovName,
          parentRegion: ovParent || (ovScope === 'indonesia' ? 'Indonesia' : 'Luar Negeri'),
          country: ovCountry || (ovScope === 'indonesia' ? 'Indonesia' : ovName),
          scope: ovScope,
          level: ovLevel,
          api: Number(ovApi) || 0,
          lat: Number(ovLat) || 0,
          lng: Number(ovLng) || 0,
          notes: ovNotes,
          source: ovSource,
        },
        user.email,
      );
      await onOverridesChanged();
      showToast(`Status zona "${ovName}" berhasil diperbarui di peta.`);
      setOvId('');
      setOvName('');
      setOvParent('');
      setOvNotes('');
    } catch (err) {
      console.error('Save override error:', err);
      showToast('Gagal menyimpan pembaruan zona.');
    } finally {
      setSavingOv(false);
    }
  };

  const loadRegionIntoEditor = (reg: MalariaRegion) => {
    setOvId(reg.id);
    setOvName(reg.name);
    setOvParent(reg.parentRegion);
    setOvCountry(reg.country);
    setOvScope(reg.scope);
    setOvLevel(reg.level);
    setOvApi(String(reg.api));
    setOvLat(String(reg.lat));
    setOvLng(String(reg.lng));
    setOvSource(reg.source);
    setOvNotes(reg.notes);
  };

  const handleDeleteOverride = async (id: string) => {
    try {
      await deleteRegionOverride(id);
      await onOverridesChanged();
      showToast('Pembaruan zona dihapus (kembali ke data acuan awal).');
    } catch (err) {
      console.error('Delete override error:', err);
      showToast('Gagal menghapus pembaruan zona.');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setSavingSettings(true);
    try {
      await savePublicSettings(
        {
          puskesmasName: setName,
          address: setAddress,
          serviceHours: setHours,
          whatsappNumber: setWa,
          hotlineNote: setHotline,
        },
        user.email,
      );
      onSettingsUpdated({
        puskesmasName: setName.trim(),
        address: setAddress.trim(),
        serviceHours: setHours.trim(),
        whatsappNumber: setWa.trim(),
        hotlineNote: setHotline.trim(),
        updatedByEmail: user.email,
      });
      showToast('Pengaturan Puskesmas berhasil disimpan.');
    } catch (err) {
      console.error('Save settings error:', err);
      showToast('Gagal menyimpan pengaturan.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddStaff = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.email || !newStaffEmail.trim() || !newStaffName.trim()) return;
    setSavingStaff(true);
    try {
      await addStaffMember(newStaffEmail, newStaffName, user.email);
      const updated = await fetchStaffList();
      setStaffList(updated);
      setNewStaffEmail('');
      setNewStaffName('');
      showToast('Petugas berhasil ditambahkan.');
    } catch (err) {
      console.error('Add staff error:', err);
      showToast('Gagal menambahkan petugas. Pastikan format email benar.');
    } finally {
      setSavingStaff(false);
    }
  };

  const handleToggleStaff = async (member: StaffMember) => {
    try {
      await toggleStaffActive(member.id, member.name, !member.active);
      setStaffList((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, active: !m.active } : m)),
      );
      showToast(member.active ? 'Akses petugas dinonaktifkan.' : 'Akses petugas diaktifkan.');
    } catch (err) {
      console.error('Toggle staff error:', err);
      showToast('Gagal mengubah status petugas.');
    }
  };

  const handleDeleteStaff = async (id: string) => {
    try {
      await deleteStaffMember(id);
      setStaffList((prev) => prev.filter((m) => m.id !== id));
      showToast('Petugas dihapus dari daftar akses.');
    } catch (err) {
      console.error('Delete staff error:', err);
      showToast('Gagal menghapus petugas.');
    }
  };

  const filteredReports = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter !== 'semua' && r.status !== statusFilter) return false;
      if (zoneFilter !== 'semua' && r.endemicityLevel !== zoneFilter) return false;
      if (q) {
        const hay = `${r.referenceCode} ${r.fullName} ${r.phone} ${r.originName} ${r.originCountry} ${r.currentAddress}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, searchText, statusFilter, zoneFilter]);

  const kpis = useMemo(() => {
    const total = reports.length;
    const waiting = reports.filter((r) => r.status === 'menunggu').length;
    const highPriority = reports.filter(
      (r) => r.priority === 'tinggi' && r.status !== 'selesai',
    ).length;
    const positive = reports.filter(
      (r) => r.labResult === 'positif_rdt' || r.labResult === 'positif_mikroskopis',
    ).length;
    return { total, waiting, highPriority, positive };
  }, [reports]);

  // Loading auth state
  if (!authReady || checkingRole) {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 text-center text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3 text-teal-700" />
        <p className="text-sm">Memeriksa sesi petugas Puskesmas...</p>
      </div>
    );
  }

  // Unauthenticated view: Email & Password primary (with optional Google fallback)
  if (!user) {
    return (
      <div className="max-w-md mx-auto px-4 py-12 sm:py-16">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="text-center space-y-1.5">
            <div className="w-12 h-12 rounded-full bg-teal-50 text-teal-800 flex items-center justify-center mx-auto mb-3">
              <Lock className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">Dashboard Petugas Puskesmas</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Masuk dengan email bebas dan password khusus Anda untuk menindaklanjuti laporan
              skrining warga.
            </p>
          </div>

          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthError('');
                setAuthNotice('');
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                authMode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('register');
                setAuthError('');
                setAuthNotice('');
              }}
              className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                authMode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daftar Akun
            </button>
          </div>

          <form onSubmit={handleEmailAuthSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="staff-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Email Petugas
              </label>
              <input
                id="staff-email"
                type="email"
                required
                autoComplete="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="nama@instansi.go.id atau email lain"
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
              />
            </div>

            {authMode !== 'reset' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="staff-password" className="text-xs font-semibold text-slate-700">
                    Password Khusus
                  </label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('reset');
                        setAuthError('');
                        setAuthNotice('');
                      }}
                      className="text-[11px] font-medium text-teal-800 hover:underline cursor-pointer"
                    >
                      Lupa / Atur Password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="staff-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full h-11 pl-3.5 pr-10 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {authMode === 'register' && (
              <div>
                <label
                  htmlFor="staff-confirm-password"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Ulangi Password
                </label>
                <input
                  id="staff-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={loginConfirmPassword}
                  onChange={(e) => setLoginConfirmPassword(e.target.value)}
                  placeholder="Ketik ulang password yang sama"
                  className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15"
                />
              </div>
            )}

            {authError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 leading-relaxed">
                {authError}
              </p>
            )}

            {authNotice && (
              <p className="text-xs text-teal-900 bg-teal-50 border border-teal-200 rounded-lg p-3 leading-relaxed">
                {authNotice}
              </p>
            )}

            <button
              type="submit"
              disabled={signingIn}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {signingIn && <Loader2 className="w-4 h-4 animate-spin" />}
              {authMode === 'login'
                ? 'Masuk ke Dashboard'
                : authMode === 'register'
                  ? 'Buat Akun Baru'
                  : 'Kirim Link Atur Password'}
            </button>

            {authMode === 'reset' && (
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError('');
                  setAuthNotice('');
                }}
                className="w-full py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Kembali ke Halaman Masuk
              </button>
            )}
          </form>

          <div className="pt-3 border-t border-slate-100 space-y-2.5 text-center">
            <button
              type="button"
              disabled={signingIn}
              onClick={handleGoogleSignIn}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5 text-slate-500" />
              Alternatif: Masuk dengan Google
            </button>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Password disimpan terpisah dari password email Anda. Akun baru wajib verifikasi email
              1 kali demi keamanan data warga.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Signed in via Email/Password, but email verification not yet completed
  if (!emailVerified) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14 sm:py-20">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-full bg-sky-50 text-sky-700 flex items-center justify-center mx-auto">
            <MailCheck className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-900">Verifikasi Email 1 Kali</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Demi mencegah pemalsuan email petugas, silakan buka kotak masuk{' '}
              <strong className="text-slate-900">{user.email}</strong> (cek juga folder Spam) lalu
              klik link verifikasi yang dikirim sistem.
            </p>
          </div>
          {authError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
              {authError}
            </p>
          )}
          {authNotice && (
            <p className="text-xs text-teal-900 bg-teal-50 border border-teal-200 rounded-lg p-3">
              {authNotice}
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              disabled={checkingVerify}
              onClick={handleCheckVerified}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {checkingVerify ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              Saya Sudah Verifikasi
            </button>
            <button
              type="button"
              disabled={checkingVerify}
              onClick={handleResendVerification}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              Kirim Ulang Link
            </button>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            Keluar &amp; Ganti Akun
          </button>
        </div>
      </div>
    );
  }

  // Signed in, but not yet registered as staff or admin
  if (!hasAccess) {
    return (
      <div className="max-w-lg mx-auto px-4 py-14 sm:py-20">
        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto">
            <Users className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-900">Akses Petugas Belum Aktif</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Anda masuk sebagai <strong className="text-slate-900">{user.email}</strong>, namun email
              tersebut belum ditambahkan ke daftar petugas {settings.puskesmasName}.
            </p>
            <p className="text-xs text-slate-500">
              Hubungi admin (<span className="font-mono">{INITIAL_ADMIN_EMAIL}</span>) untuk
              mendaftarkan email Anda di menu <strong>Pengaturan → Daftar Petugas</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Keluar &amp; Ganti Akun
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-teal-800">
            {settings.puskesmasName} · {isAdminUser ? 'Admin Utama' : 'Petugas Surveilans'}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Panel Tindak Lanjut Skrining Malaria
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">{user.email}</p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => exportReportsCsv(filteredReports)}
            disabled={filteredReports.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Ekspor CSV
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>
      </div>

      {/* Inline Toast */}
      {toastMsg && (
        <div className="p-3 rounded-lg bg-teal-50 border border-teal-200 text-xs font-medium text-teal-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" />
          {toastMsg}
        </div>
      )}

      {/* Segmented Navigation Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit overflow-x-auto max-w-full">
        <button
          type="button"
          onClick={() => setActiveTab('laporan')}
          className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'laporan'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Laporan Skrining
        </button>
        {isAdminUser && (
          <>
            <button
              type="button"
              onClick={() => setActiveTab('zona')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'zona'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Kelola Zona Endemis
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pengaturan')}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'pengaturan'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pengaturan &amp; Hosting
            </button>
          </>
        )}
      </div>

      {/* ================= TAB 1: LAPORAN SKRINING ================= */}
      {activeTab === 'laporan' && (
        <div className="space-y-5">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Total Laporan</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {kpis.total}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Menunggu Konfirmasi</p>
              <p className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-1">
                {kpis.waiting}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Prioritas Tinggi Aktif</p>
              <p className="font-mono text-2xl font-bold text-red-700 tabular-nums mt-1">
                {kpis.highPriority}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Hasil Positif</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {kpis.positive}
              </p>
            </div>
          </div>

          {/* Filter Toolbar */}
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Cari nama, kode laporan, asal daerah, atau nomor HP..."
                className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'semua' | ReportStatus)}
              aria-label="Filter status"
              className="h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600"
            >
              <option value="semua">Semua Status</option>
              <option value="menunggu">Menunggu Konfirmasi</option>
              <option value="terjadwal">Terjadwal Periksa</option>
              <option value="selesai">Selesai</option>
            </select>
            <select
              value={zoneFilter}
              onChange={(e) => setZoneFilter(e.target.value as 'semua' | EndemicityLevel)}
              aria-label="Filter zona"
              className="h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600"
            >
              <option value="semua">Semua Zona</option>
              <option value="tinggi">Zona Merah (Tinggi)</option>
              <option value="sedang">Zona Kuning (Sedang)</option>
              <option value="rendah">Zona Hijau (Rendah)</option>
              <option value="bebas">Bebas Malaria</option>
              <option value="tidak_diketahui">Perlu Verifikasi</option>
            </select>
          </div>

          {reportsError && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {reportsError}
            </div>
          )}

          {/* High-Density Data Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
            {loadingReports ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
                ))}
              </div>
            ) : filteredReports.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-800">Belum ada laporan skrining</p>
                <p className="text-xs text-slate-500">
                  Laporan dari warga yang mengisi formulir Lapor Mandiri akan tampil secara otomatis
                  di sini tanpa perlu memuat ulang halaman.
                </p>
              </div>
            ) : (
              <table className="w-full text-left text-sm min-w-[780px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="py-3 px-4">Kode</th>
                    <th className="py-3 px-4">Pelapor</th>
                    <th className="py-3 px-4">Daerah Asal</th>
                    <th className="py-3 px-4">Zona</th>
                    <th className="py-3 px-4">Prioritas</th>
                    <th className="py-3 px-4">Status / Hasil Lab</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredReports.map((r) => {
                    const strata = STRATA_META[r.endemicityLevel];
                    return (
                      <tr
                        key={r.id}
                        onClick={() => openReport(r)}
                        className="hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4 font-mono text-xs font-medium text-slate-700 tabular-nums whitespace-nowrap">
                          {r.referenceCode}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{r.fullName}</p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {r.age} th · {r.phone}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="text-slate-900">{r.originName}</p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {r.originCountry} · Tiba {formatIndonesianDate(r.arrivalDate)}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap" style={{ color: strata.color }}>
                          {strata.label}
                        </td>
                        <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                          <span
                            className={
                              r.priority === 'tinggi'
                                ? 'text-red-700'
                                : r.priority === 'sedang'
                                  ? 'text-amber-700'
                                  : 'text-emerald-700'
                            }
                          >
                            {r.priority === 'tinggi'
                              ? 'Tinggi'
                              : r.priority === 'sedang'
                                ? 'Sedang'
                                : 'Rendah'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <p className="text-xs font-medium text-slate-900">
                            {REPORT_STATUS_LABELS[r.status]}
                          </p>
                          <p className="text-xs text-slate-500">
                            {LAB_RESULT_LABELS[r.labResult]}
                            {r.scheduledDate ? ` · ${formatIndonesianDate(r.scheduledDate)}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openReport(r);
                            }}
                            className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                          >
                            Tindak Lanjut
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 2: KELOLA ZONA ENDEMIS (ADMIN) ================= */}
      {activeTab === 'zona' && isAdminUser && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveOverride}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <MapPin className="w-4 h-4 text-teal-700" />
              <h2 className="text-base font-bold text-slate-900">
                {ovId ? 'Perbarui Status Zona' : 'Tambah / Ubah Zona Endemis'}
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Kabupaten/Kota / Negara
                </label>
                <input
                  type="text"
                  required
                  value={ovName}
                  onChange={(e) => setOvName(e.target.value)}
                  placeholder="Mis. Kab. Pangandaran atau Ghana"
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lingkup</label>
                <select
                  value={ovScope}
                  onChange={(e) => {
                    const next = e.target.value as RegionScope;
                    setOvScope(next);
                    if (next === 'indonesia') setOvCountry('Indonesia');
                  }}
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="indonesia">Indonesia</option>
                  <option value="luar_negeri">Luar Negeri</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Strata Endemisitas
                </label>
                <select
                  value={ovLevel}
                  onChange={(e) =>
                    setOvLevel(e.target.value as Exclude<EndemicityLevel, 'tidak_diketahui'>)
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="tinggi">Tinggi (Merah, API &gt; 5)</option>
                  <option value="sedang">Sedang (Kuning, 1–5)</option>
                  <option value="rendah">Rendah (Hijau, &lt; 1)</option>
                  <option value="bebas">Bebas Malaria (Eliminasi)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Provinsi / Kawasan
                </label>
                <input
                  type="text"
                  value={ovParent}
                  onChange={(e) => setOvParent(e.target.value)}
                  placeholder="Mis. Jawa Barat"
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Negara</label>
                <input
                  type="text"
                  required
                  value={ovCountry}
                  onChange={(e) => setOvCountry(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  API / 1.000 Penduduk
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  max={5000}
                  value={ovApi}
                  onChange={(e) => setOvApi(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sumber Data</label>
                <input
                  type="text"
                  value={ovSource}
                  onChange={(e) => setOvSource(e.target.value)}
                  placeholder="SISMAL / Dinkes 2025"
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Latitude (Lintang)
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min={-90}
                  max={90}
                  value={ovLat}
                  onChange={(e) => setOvLat(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Longitude (Bujur)
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min={-180}
                  max={180}
                  value={ovLng}
                  onChange={(e) => setOvLng(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg tabular-nums"
                />
              </div>

              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={ovNotes}
                  onChange={(e) => setOvNotes(e.target.value)}
                  placeholder="Catatan epidemiologi atau status sertifikasi eliminasi..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="submit"
                disabled={savingOv}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {savingOv ? 'Menyimpan...' : 'Simpan ke Peta'}
              </button>
              {ovId && (
                <button
                  type="button"
                  onClick={() => {
                    setOvId('');
                    setOvName('');
                    setOvParent('');
                    setOvNotes('');
                  }}
                  className="px-3 py-2.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
              )}
            </div>
          </form>

          <div className="lg:col-span-7 space-y-5">
            {/* Active Overrides */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Pembaruan Admin Aktif ({overrides.length})
                </h3>
              </div>
              {overrides.length === 0 ? (
                <p className="p-5 text-xs text-slate-500">
                  Belum ada pembaruan kustom. Saat ini peta memakai data acuan awal Kemenkes RI &amp;
                  WHO GHO. Pilih wilayah di bawah untuk mengubah statusnya.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {overrides.map((ov) => (
                    <div
                      key={ov.id}
                      className="px-4 py-3 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{ov.name}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {STRATA_META[ov.level].label} · API {formatApiNumber(ov.api)} · {ov.source}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteOverride(ov.id)}
                        className="text-xs text-red-700 hover:underline shrink-0 cursor-pointer"
                      >
                        Hapus
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Quick Edit Existing Regions */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-slate-50 border-b border-slate-200">
                <h3 className="text-sm font-bold text-slate-900">
                  Pilih Wilayah untuk Diubah ({regions.length} titik)
                </h3>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                {regions.map((reg) => {
                  const meta = STRATA_META[reg.level];
                  return (
                    <div
                      key={reg.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{reg.name}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {reg.parentRegion} · {meta.label} · {formatApiNumber(reg.api)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => loadRegionIntoEditor(reg)}
                        className="text-xs font-semibold text-teal-800 hover:underline shrink-0 cursor-pointer"
                      >
                        Ubah
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: PENGATURAN & HOSTING GRATIS (ADMIN) ================= */}
      {activeTab === 'pengaturan' && isAdminUser && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Puskesmas Settings */}
          <form
            onSubmit={handleSaveSettings}
            className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <Settings className="w-4 h-4 text-teal-700" />
              <h2 className="text-base font-bold text-slate-900">
                Profil Puskesmas &amp; WhatsApp Petugas
              </h2>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Puskesmas / Instansi
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={setName}
                onChange={(e) => setSetName(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat</label>
              <input
                type="text"
                maxLength={300}
                value={setAddress}
                onChange={(e) => setSetAddress(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Jam Layanan Pemeriksaan
              </label>
              <input
                type="text"
                maxLength={160}
                value={setHours}
                onChange={(e) => setSetHours(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nomor WhatsApp Petugas (Gratis via wa.me)
              </label>
              <input
                type="tel"
                maxLength={24}
                value={setWa}
                onChange={(e) => setSetWa(e.target.value)}
                placeholder="Mis. 081234567890 atau 6281234567890"
                className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg tabular-nums"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Setelah warga mengisi form, tombol WhatsApp akan otomatis membuka chat ke nomor ini
                tanpa biaya API.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pesan Informasi Layanan
              </label>
              <textarea
                rows={2}
                maxLength={300}
                value={setHotline}
                onChange={(e) => setSetHotline(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </form>

          {/* Right column: Custom Password, Staff Access, Telegram Info, Free Hosting */}
          <div className="lg:col-span-6 space-y-5">
            {/* Custom Password Setup (separates app password from Google password) */}
            <form
              onSubmit={handleSaveCustomPassword}
              className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5"
            >
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <KeyRound className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-bold text-slate-900">
                  Atur / Ubah Password Khusus Login
                </h2>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Buat password khusus untuk <strong>{user.email}</strong> agar berbeda dari password
                email/Google Anda. Setelah disimpan, Anda dapat masuk hanya memakai email &amp;
                password ini.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newAccountPassword}
                  onChange={(e) => setNewAccountPassword(e.target.value)}
                  placeholder="Password baru (min. 6)"
                  className="h-10 px-3 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmAccountPassword}
                  onChange={(e) => setConfirmAccountPassword(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="h-10 px-3 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              {passwordError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                  {passwordError}
                </p>
              )}
              {passwordMessage && (
                <p className="text-xs text-teal-900 bg-teal-50 border border-teal-200 rounded-lg p-2.5">
                  {passwordMessage}
                </p>
              )}
              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {savingPassword ? 'Menyimpan...' : 'Simpan Password Khusus'}
              </button>
            </form>

            {/* Staff Management */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <UserPlus className="w-4 h-4 text-teal-700" />
                <h2 className="text-base font-bold text-slate-900">Daftar Petugas Puskesmas</h2>
              </div>

              <form onSubmit={handleAddStaff} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="email"
                  required
                  value={newStaffEmail}
                  onChange={(e) => setNewStaffEmail(e.target.value)}
                  placeholder="email.petugas@gmail.com"
                  className="sm:col-span-5 h-10 px-3 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  required
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  placeholder="Nama petugas"
                  className="sm:col-span-4 h-10 px-3 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={savingStaff}
                  className="sm:col-span-3 h-10 px-3 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                >
                  Tambah
                </button>
              </form>

              <div className="divide-y divide-slate-100 text-sm">
                <div className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-slate-900">Admin Utama</p>
                    <p className="text-xs font-mono text-slate-500">{INITIAL_ADMIN_EMAIL}</p>
                  </div>
                  <span className="text-xs font-semibold text-teal-800">Tetap Aktif</span>
                </div>
                {staffList.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 truncate">{m.name}</p>
                      <p className="text-xs font-mono text-slate-500 truncate">{m.email}</p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-xs">
                      <button
                        type="button"
                        onClick={() => handleToggleStaff(m)}
                        className={`font-semibold cursor-pointer hover:underline ${
                          m.active ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {m.active ? 'Aktif' : 'Nonaktif'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteStaff(m.id)}
                        aria-label={`Hapus ${m.name}`}
                        className="text-red-600 hover:text-red-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Telegram Bot Setup Status (No secret inputs in UI!) */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-slate-900">
                  Notifikasi Otomatis Telegram Bot (Opsional &amp; Gratis)
                </h2>
                <span
                  className={`text-xs font-semibold ${
                    telegramConfigured ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {telegramConfigured === null
                    ? 'Mode Statis'
                    : telegramConfigured
                      ? 'Terhubung'
                      : 'Belum Diatur'}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Untuk alasan keamanan, token bot tidak pernah disimpan di halaman web. Buat bot gratis
                melalui <strong>@BotFather</strong> di Telegram, lalu masukkan{' '}
                <code className="font-mono bg-slate-100 px-1 rounded">TELEGRAM_BOT_TOKEN</code> dan{' '}
                <code className="font-mono bg-slate-100 px-1 rounded">TELEGRAM_CHAT_ID</code> pada
                pengaturan Secrets/Environment server hosting Anda.
              </p>
            </div>

            {/* Free Hosting Reference */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h2 className="text-sm font-bold text-slate-900">
                Pilihan Hosting Gratis Seumur Hidup
              </h2>
              <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
                <li>
                  <strong className="text-slate-900">1. Cloudflare Pages (Paling Direkomendasikan):</strong>{' '}
                  Gratis selamanya, <em>bandwidth</em> tanpa batas, HTTPS otomatis, terhubung ke
                  GitHub, dan mendukung *Functions* untuk notifikasi Telegram Bot aman.
                </li>
                <li>
                  <strong className="text-slate-900">2. GitHub Pages:</strong> Gratis selamanya untuk
                  repositori publik. Mendukung seluruh fitur peta OpenStreetMap, WHO API, Firebase
                  Firestore, dan tombol WhatsApp <code className="font-mono">wa.me</code> (tanpa
                  server Telegram).
                </li>
                <li>
                  <strong className="text-slate-900">3. Firebase Hosting (Spark):</strong> Gratis di
                  satu ekosistem yang sama dengan database Firestore aplikasi ini.
                </li>
                <li>
                  <strong className="text-slate-900">4. Vercel / Netlify:</strong> Paket gratis cocok
                  untuk penggunaan non-komersial Puskesmas dengan deploy otomatis dari GitHub.
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ================= REPORT DETAIL & FOLLOW-UP MODAL ================= */}
      {selectedReport && (
        <div
          className="fixed inset-0 z-[1000] bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setSelectedReport(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-100">
              <div>
                <p className="font-mono text-xs font-semibold text-teal-800">
                  {selectedReport.referenceCode}
                </p>
                <h2 className="text-xl font-bold text-slate-900 mt-0.5">
                  {selectedReport.fullName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Dilaporkan {formatTimestamp(selectedReport.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                aria-label="Tutup detail"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Citizen Details */}
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-sm border-b border-slate-100 pb-4">
              <div>
                <dt className="text-xs text-slate-500">Usia / Jenis Kelamin</dt>
                <dd className="font-medium text-slate-900 tabular-nums">
                  {selectedReport.age} tahun · {selectedReport.gender}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Nomor WhatsApp</dt>
                <dd className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {selectedReport.phone}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Alamat Domisili</dt>
                <dd className="text-slate-800">{selectedReport.currentAddress}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Daerah Asal</dt>
                <dd className="font-medium text-slate-900">
                  {selectedReport.originName} ({selectedReport.originCountry})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Zona &amp; Nilai API</dt>
                <dd
                  className="font-semibold"
                  style={{ color: STRATA_META[selectedReport.endemicityLevel].color }}
                >
                  {STRATA_META[selectedReport.endemicityLevel].label} · {selectedReport.apiValue}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Tanggal Tiba / Lama Tinggal</dt>
                <dd className="text-slate-800 tabular-nums">
                  {formatIndonesianDate(selectedReport.arrivalDate)}
                  {selectedReport.stayDuration ? ` (${selectedReport.stayDuration})` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Tujuan Perjalanan</dt>
                <dd className="text-slate-800">
                  {TRAVEL_PURPOSE_LABELS[selectedReport.travelPurpose]}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Gejala Klinis</dt>
                <dd className="text-slate-900 font-medium">
                  {selectedReport.symptoms.join(', ')}
                  {selectedReport.previousMalaria ? ' · Riwayat malaria sebelumnya' : ''}
                  {selectedReport.tookProphylaxis ? ' · Minum profilaksis' : ''}
                </dd>
              </div>
              {selectedReport.additionalNotes && (
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500">Catatan Pelapor</dt>
                  <dd className="text-slate-700">{selectedReport.additionalNotes}</dd>
                </div>
              )}
            </dl>

            {/* Follow-up Form */}
            {selectedReport.status === 'selesai' && !isAdminUser ? (
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                Laporan ini telah berstatus <strong>Selesai Ditangani</strong> oleh{' '}
                {selectedReport.handledByEmail || 'petugas'}. Hanya Admin yang dapat mengubah laporan
                yang sudah ditutup.
              </div>
            ) : (
              <form onSubmit={handleSaveFollowUp} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Status Tindak Lanjut
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as ReportStatus)}
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="menunggu">Menunggu Konfirmasi</option>
                      <option value="terjadwal">Terjadwal Periksa</option>
                      <option value="selesai">Selesai Ditangani</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Jadwal Pemeriksaan di Puskesmas
                    </label>
                    <input
                      type="date"
                      value={editSchedule}
                      onChange={(e) => setEditSchedule(e.target.value)}
                      className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Hasil Lab (RDT / Mikroskopis)
                    </label>
                    <select
                      value={editLab}
                      onChange={(e) => setEditLab(e.target.value as LabResult)}
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      {Object.entries(LAB_RESULT_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Spesies Plasmodium
                    </label>
                    <select
                      value={editPlasmodium}
                      disabled={editLab !== 'positif_rdt' && editLab !== 'positif_mikroskopis'}
                      onChange={(e) => setEditPlasmodium(e.target.value as PlasmodiumType)}
                      className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-400"
                    >
                      {Object.entries(PLASMODIUM_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Catatan Petugas / Pengobatan ACT / Cross-Notification
                  </label>
                  <textarea
                    rows={2}
                    maxLength={600}
                    value={editStaffNotes}
                    onChange={(e) => setEditStaffNotes(e.target.value)}
                    placeholder="Contoh: Diberikan RDT hasil negatif, edukasi kelambu & pantau demam 30 hari."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {(() => {
                      const waUrl = buildStaffToCitizenWaUrl(settings, {
                        ...selectedReport,
                        scheduledDate: editSchedule,
                        staffNotes: editStaffNotes,
                      });
                      return waUrl ? (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                        >
                          <MessageCircle className="w-4 h-4" />
                          Hubungi via WhatsApp
                        </a>
                      ) : null;
                    })()}

                    {isAdminUser &&
                      (confirmDeleteId === selectedReport.id ? (
                        <div className="inline-flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => handleDeleteReport(selectedReport.id)}
                            className="px-2.5 py-2 font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 cursor-pointer"
                          >
                            Ya, Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-2 text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(selectedReport.id)}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Hapus
                        </button>
                      ))}
                  </div>

                  <button
                    type="submit"
                    disabled={savingFollowUp}
                    className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
                  >
                    {savingFollowUp ? 'Menyimpan...' : 'Simpan Tindak Lanjut'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
