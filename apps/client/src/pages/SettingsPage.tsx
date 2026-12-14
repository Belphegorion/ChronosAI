import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import {
  fetchInstitution,
  updateInstitutionApi,
  fetchDepartments,
  fetchPrograms,
  fetchCohorts,
  fetchVenues,
  fetchVenueTypes,
  createVenueApi,
  updateVenueApi,
  deleteVenueApi,
  fetchEducators,
  fetchUsers,
  inviteUserApi,
  listTeacherAccountsApi,
  provisionTeachersApi,
  resetTeacherPasswordApi,
  updateTeacherStatusApi,
} from '../lib/api';
import { MiniTimeGridPreview, BreakConfig } from '../components/wizard/MiniTimeGridPreview';
import { WorkingWeekEditor } from '../components/WorkingWeekEditor';
import { PasswordStrengthMeter } from '../components/PasswordStrengthMeter';
import {
  cloneDefaultWorkingWeekConfig,
  normalizeWorkingWeekConfig,
  type WorkingWeekConfig,
} from '@chronosai/shared-types';
import { Button } from '@/components/ui/button';
import {
  Shield,
  ShieldCheck,
  ArrowLeft,
  Building,
  Clock,
  GraduationCap,
  DoorOpen,
  Users,
  MailPlus,
  CalendarClock,
  CheckCircle2,
  AlertCircle,
  Save,
  Plus,
  Trash2,
  Loader2,
  KeyRound,
  Download,
  Upload,
  Sun,
  Moon,
  Monitor,
} from 'lucide-react';
import { LeavePoliciesSettingsTab } from '../components/LeavePoliciesSettingsTab';

export type SettingsTabId =
  | 'profile'
  | 'time_structure'
  | 'academic_units'
  | 'venues'
  | 'educators'
  | 'leave_policies'
  | 'user_invitations';

const DAYS_META = [
  { day: 1, label: 'Monday', short: 'Mon' },
  { day: 2, label: 'Tuesday', short: 'Tue' },
  { day: 3, label: 'Wednesday', short: 'Wed' },
  { day: 4, label: 'Thursday', short: 'Thu' },
  { day: 5, label: 'Friday', short: 'Fri' },
  { day: 6, label: 'Saturday', short: 'Sat' },
  { day: 7, label: 'Sunday', short: 'Sun' },
];

export const SettingsPage: React.FC = () => {
  const { user, institution: authInstitution, updateInstitution } = useAuth();
  const { theme, setTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<SettingsTabId>('profile');

  // Institution State
  const [institution, setInstitution] = useState<any>(authInstitution || {});
  const [instName, setInstName] = useState(authInstitution?.name || '');
  const [instCode, setInstCode] = useState(authInstitution?.code || '');
  const [logoUrl, setLogoUrl] = useState(authInstitution?.logoUrl || '');
  const [logoError, setLogoError] = useState<string | null>(null);
  const [academicYear, setAcademicYear] = useState('2025-2026');
  const [term, setTerm] = useState('Semester 1');
  const [timezone, setTimezone] = useState('UTC+05:30 (Asia/Kolkata)');
  const [address, setAddress] = useState('');

  // Time Structure State
  const [operatingDays, setOperatingDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [workingWeekConfig, setWorkingWeekConfig] = useState<WorkingWeekConfig>(() =>
    cloneDefaultWorkingWeekConfig([1, 2, 3, 4, 5])
  );
  const [dayStart, setDayStart] = useState('09:00');
  const [slotMinutes, setSlotMinutes] = useState(60);
  const [slotsPerDay, setSlotsPerDay] = useState(7);
  const [breaks, setBreaks] = useState<BreakConfig[]>([
    { afterSlot: 4, minutes: 60, label: 'Lunch Recess' },
  ]);

  // Academic Entities State
  const [departments, setDepartments] = useState<any[]>([]);
  const [programs, setPrograms] = useState<any[]>([]);
  const [cohorts, setCohorts] = useState<any[]>([]);
  const [venues, setVenues] = useState<any[]>([]);
  const [venueTypes, setVenueTypes] = useState<any[]>([]);
  const [educators, setEducators] = useState<any[]>([]);
  const [teacherAccounts, setTeacherAccounts] = useState<any[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);

  // Teacher Account Management Modals
  const [accountActionEdu, setAccountActionEdu] = useState<any | null>(null);
  const [accountActionType, setAccountActionType] = useState<'PROVISION' | 'RESET'>('PROVISION');
  const [accountActionMode, setAccountActionMode] = useState<'GENERATE_TEMP' | 'INVITE_LINK' | 'ADMIN_SET'>('GENERATE_TEMP');
  const [accountActionEmail, setAccountActionEmail] = useState('');
  const [accountActionPw, setAccountActionPw] = useState('');
  const [oneTimeReveal, setOneTimeReveal] = useState<{ credentials: any[]; csvContent?: string } | null>(null);

  // User Invite Form State
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<'ADMIN' | 'HOD' | 'COORDINATOR' | 'TEACHER' | 'VIEWER'>('COORDINATOR');
  const [inviteDepartmentId, setInviteDepartmentId] = useState('');
  const [inviteSuccessNotice, setInviteSuccessNotice] = useState<string | null>(null);
  const [inviteDebugToken, setInviteDebugToken] = useState<string | null>(null);

  // Venue Management State
  const [showAddSettingsVenue, setShowAddSettingsVenue] = useState(false);
  const [isCreatingVenue, setIsCreatingVenue] = useState(false);
  const [togglingVenueId, setTogglingVenueId] = useState<string | null>(null);
  const [newSettingsVenue, setNewSettingsVenue] = useState<{
    code: string;
    name: string;
    building: string;
    floor: number;
    capacity: number;
    venueTypeId: string;
    isSpare: boolean;
    equipmentTags: string;
  }>({
    code: '',
    name: '',
    building: 'Main Block',
    floor: 1,
    capacity: 60,
    venueTypeId: '',
    isSpare: false,
    equipmentTags: 'PROJECTOR, WHITEBOARD',
  });

  // Status & Feedback
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Load All Institutional Settings
  useEffect(() => {
    let mounted = true;

    async function loadData() {
      setIsLoading(true);
      try {
        const [
          instRes,
          deptRes,
          progRes,
          cohortRes,
          venueRes,
          vtRes,
          eduRes,
          usersRes,
          teacherAcctsRes,
        ] = await Promise.allSettled([
          fetchInstitution(),
          fetchDepartments(),
          fetchPrograms(),
          fetchCohorts(),
          fetchVenues(),
          fetchVenueTypes(),
          fetchEducators(),
          fetchUsers(),
          listTeacherAccountsApi(),
        ]);

        if (!mounted) return;

        if (instRes.status === 'fulfilled' && instRes.value) {
          const inst = instRes.value;
          setInstitution(inst);
          setInstName(inst.name || '');
          setInstCode(inst.code || '');
          setLogoUrl(inst.logoUrl || '');
          setAcademicYear(inst.academicYear || '2025-2026');
          setTerm(inst.term || 'Semester 1');
          setTimezone(inst.timezone || 'UTC+05:30 (Asia/Kolkata)');
          setAddress(inst.address || '');

          if (inst.timeConfig) {
            const loadedDays = inst.timeConfig.days || [1, 2, 3, 4, 5];
            const loadedSlots = inst.timeConfig.slotsPerDay || 7;
            setOperatingDays(loadedDays);
            setDayStart(inst.timeConfig.dayStart || '09:00');
            setSlotMinutes(inst.timeConfig.slotMinutes || 60);
            setSlotsPerDay(loadedSlots);
            setBreaks(inst.timeConfig.breaks || []);
            setWorkingWeekConfig(
              normalizeWorkingWeekConfig(inst.workingWeekConfig, loadedDays, loadedSlots)
            );
          }
        }

        if (deptRes.status === 'fulfilled' && Array.isArray(deptRes.value)) setDepartments(deptRes.value);
        if (progRes.status === 'fulfilled' && Array.isArray(progRes.value)) setPrograms(progRes.value);
        if (cohortRes.status === 'fulfilled' && Array.isArray(cohortRes.value)) setCohorts(cohortRes.value);
        if (venueRes.status === 'fulfilled' && Array.isArray(venueRes.value)) setVenues(venueRes.value);
        if (vtRes.status === 'fulfilled' && Array.isArray(vtRes.value)) {
          setVenueTypes(vtRes.value);
          if (vtRes.value.length > 0) {
            setNewSettingsVenue((prev) =>
              prev.venueTypeId ? prev : { ...prev, venueTypeId: vtRes.value[0]._id || vtRes.value[0].id }
            );
          }
        }
        if (eduRes.status === 'fulfilled' && Array.isArray(eduRes.value)) setEducators(eduRes.value);
        if (usersRes.status === 'fulfilled' && Array.isArray(usersRes.value)) setUsersList(usersRes.value);
        if (teacherAcctsRes.status === 'fulfilled' && Array.isArray(teacherAcctsRes.value?.educators)) {
          setTeacherAccounts(teacherAcctsRes.value.educators);
        }
      } catch (err) {
        console.warn('Failed to load settings data:', err);
      } finally {
        if (mounted) setIsLoading(false);
      }
    }

    loadData();

    return () => {
      mounted = false;
    };
  }, []);

  const handleCreateSettingsVenue = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenTypeId = newSettingsVenue.venueTypeId || venueTypes[0]?._id || venueTypes[0]?.id;
    if (!newSettingsVenue.code || !newSettingsVenue.name || !chosenTypeId) return;
    setIsCreatingVenue(true);
    setFeedback(null);
    try {
      const tags = newSettingsVenue.equipmentTags
        .split(',')
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean);
      const created = await createVenueApi({
        code: newSettingsVenue.code,
        name: newSettingsVenue.name,
        building: newSettingsVenue.building,
        floor: newSettingsVenue.floor,
        capacity: newSettingsVenue.capacity,
        venueTypeId: chosenTypeId,
        isSpare: newSettingsVenue.isSpare,
        equipmentTags: tags,
      });
      setVenues((prev) => [
        ...prev,
        created || {
          _id: `tmp_${Date.now()}`,
          code: newSettingsVenue.code,
          name: newSettingsVenue.name,
          building: newSettingsVenue.building,
          floor: newSettingsVenue.floor,
          capacity: newSettingsVenue.capacity,
          venueTypeId: chosenTypeId,
          isSpare: newSettingsVenue.isSpare,
        },
      ]);
      setFeedback({
        type: 'success',
        message: `${newSettingsVenue.isSpare ? 'Spare venue' : 'Venue'} ${newSettingsVenue.code} added successfully.`,
      });
      setNewSettingsVenue((prev) => ({
        ...prev,
        code: '',
        name: '',
        isSpare: false,
      }));
      setShowAddSettingsVenue(false);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to create venue.' });
    } finally {
      setIsCreatingVenue(false);
    }
  };

  const handleToggleSettingsVenueSpare = async (venue: any) => {
    const id = venue._id || venue.id;
    const nextSpare = !venue.isSpare;
    setTogglingVenueId(id);
    setFeedback(null);
    try {
      const updated = await updateVenueApi(id, { isSpare: nextSpare });
      setVenues((prev) =>
        prev.map((item) =>
          (item._id || item.id) === id ? { ...item, ...(updated || {}), isSpare: nextSpare } : item
        )
      );
      setFeedback({
        type: 'success',
        message: `Venue ${venue.code} updated to ${nextSpare ? 'Spare / Backup' : 'Primary'} status.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to update venue spare status.' });
    } finally {
      setTogglingVenueId(null);
    }
  };

  const handleDeleteSettingsVenue = async (venue: any) => {
    const id = venue._id || venue.id;
    setFeedback(null);
    try {
      await deleteVenueApi(id);
      setVenues((prev) => prev.filter((item) => (item._id || item.id) !== id));
      setFeedback({ type: 'success', message: `Venue ${venue.code} removed.` });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to delete venue.' });
    }
  };

  // Logo Handlers
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLogoError(null);

    const validTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/svg+xml'];
    if (!validTypes.includes(file.type)) {
      setLogoError('Only PNG, JPG, or SVG image files are supported.');
      return;
    }

    const maxBytes = 2 * 1024 * 1024;
    if (file.size > maxBytes) {
      setLogoError('File size exceeds the 2MB limit. Please upload a smaller image.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      setLogoUrl(result);
    };
    reader.onerror = () => {
      setLogoError('Failed to read image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveLogo = () => {
    setLogoUrl('');
    setLogoError(null);
  };

  // Save Profile Details
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setFeedback(null);

    try {
      const updated = await updateInstitutionApi({
        name: instName,
        code: instCode,
        academicYear,
        term,
        timezone,
        address,
        logoUrl,
      });
      setInstitution(updated);
      if (updateInstitution) {
        updateInstitution(updated);
      }
      setFeedback({ type: 'success', message: 'Institution profile saved successfully.' });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.problem?.detail || err?.message || 'Failed to update institution profile.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Save Time Structure
  const handleSaveTimeStructure = async () => {
    setIsSaving(true);
    setFeedback(null);

    try {
      const updatedTimeConfig = {
        days: operatingDays,
        dayStart,
        slotMinutes: Number(slotMinutes),
        slotsPerDay: Number(slotsPerDay),
        breaks,
      };

      const updated = await updateInstitutionApi({
        timeConfig: updatedTimeConfig,
        workingWeekConfig: normalizeWorkingWeekConfig(
          workingWeekConfig,
          operatingDays,
          Number(slotsPerDay)
        ),
      });

      setInstitution(updated);
      if (updateInstitution) {
        updateInstitution(updated);
      }
      setFeedback({ type: 'success', message: 'Time grid structure and campus breaks saved successfully.' });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.problem?.detail || err?.message || 'Failed to update time structure.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Toggle Day
  const handleToggleDay = (dayNum: number) => {
    setOperatingDays((prev) => {
      let nextDays: number[];
      if (prev.includes(dayNum)) {
        if (prev.length <= 1) return prev; // Keep at least 1 day
        nextDays = prev.filter((d) => d !== dayNum).sort();
      } else {
        nextDays = [...prev, dayNum].sort();
      }
      setWorkingWeekConfig((ww) =>
        normalizeWorkingWeekConfig(
          {
            ...ww,
            workingDays: nextDays,
            daySchedules: (ww.daySchedules || []).map((s) =>
              s.day === dayNum
                ? { day: dayNum, mode: nextDays.includes(dayNum) ? 'FULL_DAY' : 'HOLIDAY' }
                : s
            ),
          },
          nextDays,
          slotsPerDay
        )
      );
      return nextDays;
    });
  };

  // Add Break
  const handleAddBreak = () => {
    setBreaks((prev) => [
      ...prev,
      { afterSlot: Math.min(2, slotsPerDay), minutes: 15, label: 'Short Break' },
    ]);
  };

  // Remove Break
  const handleRemoveBreak = (idx: number) => {
    setBreaks((prev) => prev.filter((_, i) => i !== idx));
  };

  // Update Break
  const handleUpdateBreak = (idx: number, patch: Partial<BreakConfig>) => {
    setBreaks((prev) =>
      prev.map((b, i) => (i === idx ? { ...b, ...patch } : b))
    );
  };

  // Invite User Submit
  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail || !inviteName) return;

    setIsSaving(true);
    setInviteSuccessNotice(null);
    setInviteDebugToken(null);
    setFeedback(null);

    try {
      const res = await inviteUserApi({
        email: inviteEmail.trim(),
        name: inviteName.trim(),
        role: inviteRole,
        departmentId: inviteDepartmentId || undefined,
      });

      setInviteSuccessNotice(`Invitation sent to ${inviteEmail}.`);
      if (res.inviteToken || res.activationUrl || (res as any).debugInviteToken) {
        setInviteDebugToken(res.activationUrl || res.inviteToken || (res as any).debugInviteToken);
      }

      // Add to local list
      if (res.user) {
        const deptObj = departments.find((d) => d._id === inviteDepartmentId || d.id === inviteDepartmentId);
        setUsersList((prev) => [
          {
            ...res.user,
            departmentName: deptObj?.name,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      }

      setInviteEmail('');
      setInviteName('');
      setInviteDepartmentId('');
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.problem?.detail || err?.message || 'Failed to dispatch user invitation.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const tabs: Array<{ id: SettingsTabId; label: string; icon: React.FC<any> }> = [
    { id: 'profile', label: 'Profile', icon: Building },
    { id: 'time_structure', label: 'Time Structure', icon: Clock },
    { id: 'academic_units', label: 'Academic Units', icon: GraduationCap },
    { id: 'venues', label: 'Venues', icon: DoorOpen },
    { id: 'educators', label: 'Educators', icon: Users },
    { id: 'leave_policies', label: 'Leave Policies', icon: CalendarClock },
    { id: 'user_invitations', label: 'User Invitations', icon: MailPlus },
  ];

  return (
    <div className="min-h-screen min-h-[100dvh] bg-canvas text-primary flex flex-col transition-colors duration-150">
      {/* Top Header */}
      <header className="border-b border-hairline bg-surface/95 backdrop-blur-md px-4 sm:px-6 lg:px-8 min-h-14 py-2 flex items-center justify-between gap-2 sticky top-0 z-30">
        <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
          <Link
            to="/app"
            className="shrink-0 whitespace-nowrap flex items-center space-x-1.5 text-xs font-semibold text-secondary hover:text-primary transition-colors min-h-[44px] sm:min-h-[36px]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Workspace</span>
          </Link>
          <span className="text-muted shrink-0">/</span>
          <span className="text-xs font-bold text-primary truncate min-w-0">
            {institution?.name || 'Institutional Settings'}
          </span>
        </div>
        <div className="shrink-0 whitespace-nowrap flex items-center space-x-3 text-xs font-mono text-muted">
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => {
              const modes: ThemeMode[] = ['light', 'dark', 'system'];
              setTheme(modes[(modes.indexOf(theme) + 1) % modes.length]);
            }}
            aria-label={`Toggle theme: currently ${theme}. Click to switch.`}
            title={`Current theme: ${theme}. Click to switch.`}
            className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px]"
          >
            {theme === 'light' && <Sun className="h-4 w-4 text-amber-500" aria-hidden="true" />}
            {theme === 'dark' && <Moon className="h-4 w-4 text-zinc-300" aria-hidden="true" />}
            {theme === 'system' && <Monitor className="h-4 w-4 text-secondary" aria-hidden="true" />}
          </Button>
          <div className="flex items-center space-x-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500" aria-hidden="true" />
            <span>Role: <strong className="text-primary">{user?.role || 'ADMIN'}</strong></span>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main id="main-content" tabIndex={-1} className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-8 pb-[max(5rem,calc(4rem+env(safe-area-inset-bottom,0px)))] sm:pb-[max(6rem,calc(5rem+env(safe-area-inset-bottom,0px)))] space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-primary">
            Settings &amp; Institutional Governance
          </h1>
          <p className="text-xs text-secondary mt-1">
            Configure campus operating hours, time structures, academic registries, and RBAC user permissions.
          </p>
        </div>

        {/* Dynamic Feedback Banner */}
        {feedback && (
          <div
            role="alert"
            aria-live="polite"
            className={`rounded-lg border p-3 text-xs flex items-center space-x-2.5 ${
              feedback.type === 'success'
                ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold'
                : 'border-red-500/20 bg-red-500/10 text-red-600 dark:text-red-400 font-semibold'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Accessible Segmented Tabs */}
        <div
          role="tablist"
          aria-label="Settings Categories"
          className="flex flex-wrap items-center rounded-lg border border-hairline bg-elevated p-1 gap-1"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <Button
                key={tab.id}
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={isSelected}
                aria-controls={`panel-${tab.id}`}
                variant={isSelected ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => {
                  setActiveTab(tab.id);
                  setFeedback(null);
                }}
                className={`min-h-[44px] sm:min-h-[36px] inline-flex items-center space-x-2 rounded-md px-3.5 py-1.5 text-xs whitespace-nowrap transition-colors ${
                  isSelected
                    ? 'bg-canvas text-primary font-bold shadow-xs border border-hairline'
                    : 'text-secondary hover:text-primary font-semibold border-transparent'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-secondary" aria-hidden="true" />
                <span>{tab.label}</span>
              </Button>
            );
          })}
        </div>

        {/* Tab Loading Skeleton */}
        {isLoading && (
          <div className="py-16 flex flex-col items-center justify-center space-y-3">
            <Loader2 className="h-8 w-8 animate-spin text-muted" aria-hidden="true" />
            <p className="text-xs font-mono text-secondary">Loading configuration parameters...</p>
          </div>
        )}

        {!isLoading && (
          <>
            {/* ---------------------------------------------------- */}
            {/* Tab 1: Profile */}
            {/* ---------------------------------------------------- */}
            {activeTab === 'profile' && (
              <section
                id="panel-profile"
                role="tabpanel"
                aria-labelledby="tab-profile"
                className="rounded-xl border border-hairline bg-surface p-5 sm:p-6 shadow-sm space-y-6"
              >
                <div className="border-b border-hairline pb-4">
                  <h2 className="text-base font-bold text-primary">Institution Profile</h2>
                  <p className="text-xs text-secondary mt-0.5">
                    Primary institutional identification, academic calendar, and regional parameters.
                  </p>
                </div>

                <form onSubmit={handleSaveProfile} className="space-y-4 max-w-2xl">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="inst-name" className="block text-xs font-semibold text-secondary mb-1">
                        Institution Name *
                      </label>
                      <input
                        id="inst-name"
                        type="text"
                        required
                        value={instName}
                        onChange={(e) => setInstName(e.target.value)}
                        className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                        placeholder="e.g. Apex Institute of Technology"
                      />
                    </div>

                    <div>
                      <label htmlFor="inst-code" className="block text-xs font-semibold text-secondary mb-1">
                        Institution Code *
                      </label>
                      <input
                        id="inst-code"
                        type="text"
                        required
                        value={instCode}
                        onChange={(e) => setInstCode(e.target.value)}
                        className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs font-mono text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 uppercase"
                        placeholder="e.g. AIT"
                      />
                    </div>

                    <div>
                      <label htmlFor="academic-year" className="block text-xs font-semibold text-secondary mb-1">
                        Academic Year
                      </label>
                      <input
                        id="academic-year"
                        type="text"
                        value={academicYear}
                        onChange={(e) => setAcademicYear(e.target.value)}
                        className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                        placeholder="e.g. 2025-2026"
                      />
                    </div>

                    <div>
                      <label htmlFor="academic-term" className="block text-xs font-semibold text-secondary mb-1">
                        Current Term / Semester
                      </label>
                      <input
                        id="academic-term"
                        type="text"
                        value={term}
                        onChange={(e) => setTerm(e.target.value)}
                        className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                        placeholder="e.g. Semester 1 (Autumn)"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="timezone" className="block text-xs font-semibold text-secondary mb-1">
                      Timezone
                    </label>
                    <input
                      id="timezone"
                      type="text"
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                      placeholder="e.g. UTC+05:30 (Asia/Kolkata)"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-secondary mb-1">
                      Official College Logo
                    </label>
                    <p className="text-[11px] text-muted mb-2">
                      Upload PNG, JPG, or SVG (Max 2MB). Displayed on timetable header and official PDF wall charts.
                    </p>
                    <div className="flex items-center gap-4">
                      <div className="h-16 w-16 rounded-lg border border-hairline bg-elevated flex items-center justify-center overflow-hidden shrink-0">
                        {logoUrl ? (
                          <img src={logoUrl} alt="College Logo Preview" className="h-full w-full object-contain p-1" />
                        ) : (
                          <Building className="h-7 w-7 text-muted" aria-hidden="true" />
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <label
                            htmlFor="logo-file-input"
                            className="cursor-pointer inline-flex min-h-[44px] sm:min-h-[34px] items-center justify-center rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs font-semibold text-primary hover:bg-surface transition-colors"
                          >
                            {logoUrl ? 'Change Logo' : 'Upload Logo'}
                          </label>
                          <input
                            id="logo-file-input"
                            type="file"
                            accept="image/png,image/jpeg,image/jpg,image/svg+xml"
                            onChange={handleLogoUpload}
                            className="sr-only"
                          />
                          {logoUrl && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={handleRemoveLogo}
                              className="min-h-[44px] sm:min-h-[34px] text-xs text-red-600 dark:text-red-400 hover:text-red-700 hover:bg-red-500/10 px-2.5 py-1"
                            >
                              Remove Logo
                            </Button>
                          )}
                        </div>
                        {logoError && (
                          <p className="text-xs text-red-600 dark:text-red-400 font-medium">{logoError}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="address" className="block text-xs font-semibold text-secondary mb-1">
                      Campus Address / Location
                    </label>
                    <textarea
                      id="address"
                      rows={2}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="w-full rounded-md border border-hairline bg-elevated px-3 py-2 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                      placeholder="e.g. 100 Innovation Boulevard, Tech City, Karnataka"
                    />
                  </div>

                  <div className="pt-2">
                    <Button
                      type="submit"
                      loading={isSaving}
                      size="sm"
                      className="min-h-[44px] sm:min-h-[36px] inline-flex items-center space-x-2 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-90 transition-opacity shadow-sm"
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isSaving ? 'Saving Changes...' : 'Save Profile Changes'}</span>
                    </Button>
                  </div>
                </form>
              </section>
            )}

            {/* ---------------------------------------------------- */}
            {/* Tab 2: Time Structure & MiniTimeGridPreview */}
            {/* ---------------------------------------------------- */}
            {activeTab === 'time_structure' && (
              <section
                id="panel-time_structure"
                role="tabpanel"
                aria-labelledby="tab-time_structure"
                className="space-y-6"
              >
                <div className="rounded-xl border border-hairline bg-surface p-5 sm:p-6 shadow-sm space-y-6">
                  <div className="border-b border-hairline pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-primary">Time Grid &amp; Recesses</h2>
                      <p className="text-xs text-secondary mt-0.5">
                        Define teaching days, session slot duration, start hour, and mandatory campus breaks.
                      </p>
                    </div>
                    <Button
                      type="button"
                      onClick={handleSaveTimeStructure}
                      loading={isSaving}
                      size="sm"
                      className="min-h-[44px] sm:min-h-[36px] self-start sm:self-auto inline-flex items-center space-x-2 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-90 transition-opacity shadow-sm"
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isSaving ? 'Saving Grid...' : 'Save Time Structure'}</span>
                    </Button>
                  </div>

                  {/* Grid Parameters Form */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="day-start" className="block text-xs font-semibold text-secondary mb-1">
                        Campus Day Start Time
                      </label>
                      <input
                        id="day-start"
                        type="time"
                        value={dayStart}
                        onChange={(e) => setDayStart(e.target.value)}
                        className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 font-mono"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="slot-minutes" className="block text-xs font-semibold text-secondary">
                          Period Duration (Minutes)
                        </label>
                        <span className="text-[11px] font-mono text-muted">{slotMinutes}m</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mb-2">
                        {[30, 45, 50, 60, 75, 90].map((mins) => (
                          <Button
                            key={mins}
                            type="button"
                            variant={slotMinutes === mins ? 'default' : 'outline'}
                            size="xs"
                            onClick={() => setSlotMinutes(mins)}
                            className={`min-h-[44px] min-w-[44px] sm:min-h-[28px] sm:min-w-0 px-2.5 sm:px-2 py-1 sm:py-0.5 text-xs font-mono h-auto ${
                              slotMinutes === mins
                                ? 'bg-primary text-primary-foreground font-bold'
                                : 'text-secondary hover:text-primary bg-elevated border-hairline'
                            }`}
                          >
                            {mins}m
                          </Button>
                        ))}
                      </div>
                      <input
                        id="slot-minutes"
                        type="number"
                        min={15}
                        max={180}
                        step={5}
                        value={slotMinutes}
                        onChange={(e) => setSlotMinutes(Number(e.target.value))}
                        className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 font-mono"
                      />
                    </div>

                    <div>
                      <label htmlFor="slots-per-day" className="block text-xs font-semibold text-secondary mb-1">
                        Daily Teaching Sessions
                      </label>
                      <input
                        id="slots-per-day"
                        type="number"
                        min={4}
                        max={12}
                        value={slotsPerDay}
                        onChange={(e) => setSlotsPerDay(Number(e.target.value))}
                        className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 font-mono"
                      />
                    </div>
                  </div>

                  {/* Operating Days Selector */}
                  <div>
                    <label className="block text-xs font-semibold text-secondary mb-2">
                      Campus Operating Days
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {DAYS_META.map((d) => {
                        const isActive = operatingDays.includes(d.day);
                        return (
                          <Button
                            key={d.day}
                            type="button"
                            variant={isActive ? 'default' : 'outline'}
                            size="sm"
                            onClick={() => handleToggleDay(d.day)}
                            aria-pressed={isActive}
                            className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                              isActive
                                ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                                : 'border-hairline bg-elevated text-secondary hover:text-primary hover:border-strong'
                            }`}
                          >
                            <span>{d.label}</span>
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Breaks & Recesses Editor */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-xs font-semibold text-secondary">
                        Campus Break Recesses
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleAddBreak}
                        className="inline-flex items-center space-x-1 text-xs font-semibold text-primary hover:underline min-h-[44px] sm:min-h-[32px] px-2"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Add Break Interval</span>
                      </Button>
                    </div>

                    <div className="space-y-2">
                      {breaks.map((b, idx) => (
                        <div
                          key={idx}
                          className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg border border-hairline bg-elevated"
                        >
                          <div className="flex-1 min-w-[120px]">
                            <input
                              type="text"
                              value={b.label}
                              onChange={(e) => handleUpdateBreak(idx, { label: e.target.value })}
                              placeholder="Break label"
                              aria-label={`Break ${idx + 1} label`}
                              className="w-full min-h-[44px] sm:min-h-[32px] rounded border border-hairline bg-canvas px-2.5 py-1 text-xs text-primary focus:outline-none"
                            />
                          </div>
                          <div className="w-32">
                            <select
                              value={b.afterSlot}
                              onChange={(e) => handleUpdateBreak(idx, { afterSlot: Number(e.target.value) })}
                              aria-label={`Break ${idx + 1} placement`}
                              className="w-full min-h-[44px] sm:min-h-[32px] rounded border border-hairline bg-canvas px-2 py-1 text-xs text-primary focus:outline-none"
                            >
                              <option value={0}>Before Session 1</option>
                              {Array.from({ length: slotsPerDay }).map((_, s) => (
                                <option key={s + 1} value={s + 1}>
                                  After Session {s + 1}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="w-24">
                            <input
                              type="number"
                              min={5}
                              max={120}
                              step={5}
                              value={b.minutes}
                              onChange={(e) => handleUpdateBreak(idx, { minutes: Number(e.target.value) })}
                              aria-label={`Break ${idx + 1} minutes`}
                              className="w-full min-h-[44px] sm:min-h-[32px] rounded border border-hairline bg-canvas px-2 py-1 text-xs font-mono text-primary focus:outline-none"
                              placeholder="Mins"
                            />
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => handleRemoveBreak(idx)}
                            aria-label={`Remove ${b.label}`}
                            className="min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] p-1.5 rounded hover:bg-surface text-secondary hover:text-red-600 dark:hover:text-red-400 transition-colors border-transparent"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Half-Day / Full-Day / Alternating Saturday Working Week Policy */}
                <WorkingWeekEditor
                  value={workingWeekConfig}
                  slotsPerDay={slotsPerDay}
                  onChange={(nextWw) => {
                    setWorkingWeekConfig(nextWw);
                    setOperatingDays(nextWw.workingDays);
                  }}
                />

                {/* Live MiniTimeGridPreview Component */}
                <div className="rounded-xl border border-hairline bg-surface p-5 sm:p-6 shadow-sm space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-hairline pb-3">
                    <h3 className="text-sm font-bold text-primary flex items-center space-x-2">
                      <Clock className="h-4 w-4 text-muted" aria-hidden="true" />
                      <span>Live Time Structure Preview</span>
                    </h3>
                    <span className="text-[11px] font-mono text-muted">
                      {operatingDays.length} Teaching Days &bull; {slotsPerDay} Sessions/Day
                    </span>
                  </div>
                  <MiniTimeGridPreview
                    days={operatingDays}
                    dayStart={dayStart}
                    slotMinutes={slotMinutes}
                    slotsPerDay={slotsPerDay}
                    breaks={breaks}
                    workingWeekConfig={workingWeekConfig}
                  />
                </div>
              </section>
            )}

            {/* ---------------------------------------------------- */}
            {/* Tab 3: Academic Units */}
            {/* ---------------------------------------------------- */}
            {activeTab === 'academic_units' && (
              <section
                id="panel-academic_units"
                role="tabpanel"
                aria-labelledby="tab-academic_units"
                className="space-y-6"
              >
                {/* Metric Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="rounded-xl border border-hairline bg-surface p-4 shadow-sm">
                    <div className="text-xs font-semibold text-muted uppercase tracking-wider">Departments</div>
                    <div className="text-2xl font-black text-primary mt-1 font-mono">{departments.length}</div>
                    <div className="text-[11px] text-secondary mt-1">Academic faculties</div>
                  </div>
                  <div className="rounded-xl border border-hairline bg-surface p-4 shadow-sm">
                    <div className="text-xs font-semibold text-muted uppercase tracking-wider">Programs</div>
                    <div className="text-2xl font-black text-primary mt-1 font-mono">{programs.length}</div>
                    <div className="text-[11px] text-secondary mt-1">Degree curriculums</div>
                  </div>
                  <div className="rounded-xl border border-hairline bg-surface p-4 shadow-sm">
                    <div className="text-xs font-semibold text-muted uppercase tracking-wider">Student Cohorts</div>
                    <div className="text-2xl font-black text-primary mt-1 font-mono">{cohorts.length}</div>
                    <div className="text-[11px] text-secondary mt-1">Sections &amp; class rosters</div>
                  </div>
                </div>

                {/* Cohorts List Table */}
                <div className="rounded-xl border border-hairline bg-surface p-5 shadow-sm space-y-4">
                  <h3 className="text-sm font-bold text-primary">Class Cohorts</h3>
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="Class Cohorts Table"
                    className="overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                  >
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-hairline text-muted font-semibold">
                          <th className="py-2.5 px-3">Code</th>
                          <th className="py-2.5 px-3">Name</th>
                          <th className="py-2.5 px-3">Semester</th>
                          <th className="py-2.5 px-3">Headcount</th>
                          <th className="py-2.5 px-3">Advisor</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {cohorts.map((c) => (
                          <tr key={c._id || c.id || c.code} className="hover:bg-elevated/40">
                            <td className="py-2 px-3 font-mono font-bold text-primary">{c.code}</td>
                            <td className="py-2 px-3 text-secondary">{c.name}</td>
                            <td className="py-2 px-3 font-mono text-muted">Sem {c.semester || 1}</td>
                            <td className="py-2 px-3 font-mono text-secondary">{c.headcount || 60} students</td>
                            <td className="py-2 px-3 text-muted">{c.advisorName || '-'}</td>
                          </tr>
                        ))}
                        {cohorts.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-4 text-center text-muted">
                              No cohorts configured yet. Complete the onboarding wizard to populate units.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}

            {/* ---------------------------------------------------- */}
            {/* Tab 4: Venues */}
            {/* ---------------------------------------------------- */}
            {activeTab === 'venues' && (
              <section
                id="panel-venues"
                role="tabpanel"
                aria-labelledby="tab-venues"
                className="space-y-6"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="rounded-xl border border-hairline bg-surface p-4 shadow-sm">
                    <div className="text-xs font-semibold text-muted uppercase tracking-wider">Total Venues</div>
                    <div className="text-2xl font-black text-primary mt-1 font-mono">{venues.length}</div>
                    <div className="text-[11px] text-secondary mt-1">Venues, lecture halls, and laboratories</div>
                  </div>
                  <div className="rounded-xl border border-amber-500/25 bg-surface p-4 shadow-sm">
                    <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Spare / Backup Venues</span>
                    </div>
                    <div className="text-2xl font-black text-primary mt-1 font-mono">
                      {venues.filter((v) => Boolean(v.isSpare)).length}
                    </div>
                    <div className="text-[11px] text-secondary mt-1">
                      Reserved for maintenance &amp; disruption recovery
                    </div>
                  </div>
                  <div className="rounded-xl border border-hairline bg-surface p-4 shadow-sm">
                    <div className="text-xs font-semibold text-muted uppercase tracking-wider">Venue Categories</div>
                    <div className="text-2xl font-black text-primary mt-1 font-mono">{venueTypes.length}</div>
                    <div className="text-[11px] text-secondary mt-1">Venue classification types</div>
                  </div>
                </div>

                <div className="rounded-xl border border-hairline bg-surface p-5 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-primary">Physical Venues &amp; Auditoriums</h3>
                      <p className="text-xs text-muted mt-0.5">
                        Toggle any venue between Primary scheduling capacity and Spare / Backup overflow reserve.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={venueTypes.length === 0}
                        onClick={() => {
                          setNewSettingsVenue((prev) => ({ ...prev, isSpare: false }));
                          setShowAddSettingsVenue((prev) => (newSettingsVenue.isSpare ? true : !prev));
                        }}
                        className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Add Venue</span>
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={venueTypes.length === 0}
                        onClick={() => {
                          setNewSettingsVenue((prev) => ({ ...prev, isSpare: true }));
                          setShowAddSettingsVenue(true);
                        }}
                        className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold border-amber-500/30 text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 flex items-center gap-1.5"
                      >
                        <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Add Spare Venue</span>
                      </Button>
                    </div>
                  </div>

                  {showAddSettingsVenue && (
                    <form
                      onSubmit={handleCreateSettingsVenue}
                      className="p-4 rounded-lg border border-hairline bg-elevated/30 space-y-4"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label htmlFor="settings-venue-code" className="text-xs text-muted block mb-1">
                            Venue Code *
                          </label>
                          <input
                            id="settings-venue-code"
                            type="text"
                            required
                            placeholder="ROOM-SPARE"
                            value={newSettingsVenue.code}
                            onChange={(e) =>
                              setNewSettingsVenue((p) => ({ ...p, code: e.target.value.toUpperCase() }))
                            }
                            className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                          />
                        </div>
                        <div>
                          <label htmlFor="settings-venue-name" className="text-xs text-muted block mb-1">
                            Venue Name *
                          </label>
                          <input
                            id="settings-venue-name"
                            type="text"
                            required
                            placeholder="Overflow Seminar Hall"
                            value={newSettingsVenue.name}
                            onChange={(e) => setNewSettingsVenue((p) => ({ ...p, name: e.target.value }))}
                            className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                          />
                        </div>
                        <div>
                          <label htmlFor="settings-venue-type" className="text-xs text-muted block mb-1">
                            Facility Type *
                          </label>
                          <select
                            id="settings-venue-type"
                            value={newSettingsVenue.venueTypeId || venueTypes[0]?._id || venueTypes[0]?.id || ''}
                            onChange={(e) =>
                              setNewSettingsVenue((p) => ({ ...p, venueTypeId: e.target.value }))
                            }
                            className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs text-primary"
                          >
                            {venueTypes.map((vt) => (
                              <option key={vt._id || vt.id} value={vt._id || vt.id}>
                                {vt.name} ({vt.code})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="settings-venue-building" className="text-xs text-muted block mb-1">
                            Building
                          </label>
                          <input
                            id="settings-venue-building"
                            type="text"
                            value={newSettingsVenue.building}
                            onChange={(e) =>
                              setNewSettingsVenue((p) => ({ ...p, building: e.target.value }))
                            }
                            className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                          />
                        </div>
                        <div>
                          <label htmlFor="settings-venue-capacity" className="text-xs text-muted block mb-1">
                            Capacity *
                          </label>
                          <input
                            id="settings-venue-capacity"
                            type="number"
                            min={10}
                            required
                            value={newSettingsVenue.capacity}
                            onChange={(e) =>
                              setNewSettingsVenue((p) => ({
                                ...p,
                                capacity: parseInt(e.target.value, 10) || 60,
                              }))
                            }
                            className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                          />
                        </div>
                        <div>
                          <label htmlFor="settings-venue-tags" className="text-xs text-muted block mb-1">
                            Equipment Tags
                          </label>
                          <input
                            id="settings-venue-tags"
                            type="text"
                            value={newSettingsVenue.equipmentTags}
                            onChange={(e) =>
                              setNewSettingsVenue((p) => ({ ...p, equipmentTags: e.target.value }))
                            }
                            className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                          />
                        </div>
                      </div>

                      <div className="rounded-md border border-hairline bg-surface p-3 flex items-start gap-3">
                        <input
                          id="settings-venue-is-spare"
                          type="checkbox"
                          checked={newSettingsVenue.isSpare}
                          onChange={(e) =>
                            setNewSettingsVenue((p) => ({ ...p, isSpare: e.target.checked }))
                          }
                          className="mt-0.5 h-4 w-4 rounded border-hairline accent-amber-600 focus-visible:outline-2 focus-visible:outline-offset-2"
                        />
                        <div className="space-y-0.5">
                          <label
                            htmlFor="settings-venue-is-spare"
                            className="text-xs font-semibold text-primary cursor-pointer"
                          >
                            Designate as Spare / Overflow / Backup Venue
                          </label>
                          <p className="text-[11px] text-muted">
                            Held in reserve during normal timetable generation and prioritized during maintenance relocation.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setShowAddSettingsVenue(false)}
                          className="min-h-[44px] sm:min-h-[38px] px-3 text-xs font-semibold"
                        >
                          Cancel
                        </Button>
                        <Button
                          type="submit"
                          disabled={isCreatingVenue}
                          className="min-h-[44px] sm:min-h-[38px] px-4 text-xs font-semibold"
                        >
                          {isCreatingVenue ? 'Saving...' : 'Save Venue'}
                        </Button>
                      </div>
                    </form>
                  )}

                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="Physical Venues and Auditoriums Table"
                    className="overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                  >
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-hairline text-muted font-semibold">
                          <th className="py-2.5 px-3">Code</th>
                          <th className="py-2.5 px-3">Name</th>
                          <th className="py-2.5 px-3">Role</th>
                          <th className="py-2.5 px-3">Building / Floor</th>
                          <th className="py-2.5 px-3">Capacity</th>
                          <th className="py-2.5 px-3">Type</th>
                          <th className="py-2.5 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {venues.map((v) => {
                          const venueId = v._id || v.id;
                          const vt = venueTypes.find(
                            (t) => t._id === v.venueTypeId || t.id === v.venueTypeId
                          );
                          const isSpare = Boolean(v.isSpare);
                          const isToggling = togglingVenueId === venueId;
                          return (
                            <tr key={venueId || v.code} className="hover:bg-elevated/40">
                              <td className="py-2 px-3 font-mono font-bold text-primary">{v.code}</td>
                              <td className="py-2 px-3 text-secondary">{v.name}</td>
                              <td className="py-2 px-3">
                                <button
                                  type="button"
                                  disabled={isToggling || !venueId}
                                  onClick={() => handleToggleSettingsVenueSpare(v)}
                                  aria-pressed={isSpare}
                                  aria-label={`Toggle spare status for ${v.code} (currently ${isSpare ? 'Spare / Backup' : 'Primary'})`}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[44px] sm:min-h-[36px] rounded text-[11px] font-mono font-semibold border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
                                    isSpare
                                      ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/25'
                                      : 'bg-elevated text-secondary border-hairline hover:bg-elevated/80'
                                  }`}
                                >
                                  {isSpare && <Shield className="h-3 w-3" aria-hidden="true" />}
                                  <span>{isToggling ? 'Updating...' : isSpare ? 'Spare / Backup' : 'Primary'}</span>
                                </button>
                              </td>
                              <td className="py-2 px-3 text-muted">
                                {v.building || 'Main Block'} (Floor {v.floor ?? 1})
                              </td>
                              <td className="py-2 px-3 font-mono text-secondary">{v.capacity || 60} seats</td>
                              <td className="py-2 px-3 text-muted">{vt?.name || 'Venue'}</td>
                              <td className="py-2 px-3 text-right">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={!venueId}
                                  onClick={() => handleDeleteSettingsVenue(v)}
                                  aria-label={`Delete venue ${v.code}`}
                                  className="text-secondary hover:text-red-600 hover:bg-red-500/10 border-transparent min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                        {venues.length === 0 && (
                          <tr>
                            <td colSpan={7} className="py-4 text-center text-muted">
                              No venues registered yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}

            {/* ---------------------------------------------------- */}
            {/* Tab 5: Educators & Teacher Accounts */}
            {/* ---------------------------------------------------- */}
            {activeTab === 'educators' && (
              <section
                id="panel-educators"
                role="tabpanel"
                aria-labelledby="tab-educators"
                className="space-y-6"
              >
                <div className="rounded-xl border border-hairline bg-surface p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-muted uppercase tracking-wider">Educator Roster &amp; Login Accounts</div>
                    <div className="text-2xl font-black text-primary mt-1 font-mono">{educators.length}</div>
                    <p className="text-xs text-secondary mt-0.5">
                      Educators without login accounts stay Schedule-Only. Provision, reset NIST passphrases, or suspend access anytime.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Link
                      to="/app/import"
                      className="min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-primary inline-flex items-center gap-1.5"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Import Baseline Timetable</span>
                    </Link>
                    <Button
                      type="button"
                      size="sm"
                      disabled={educators.length === 0 || isSaving}
                      onClick={async () => {
                        const candidates = (teacherAccounts.length ? teacherAccounts : educators).filter(
                          (item: any) => !item.user && item.email
                        );
                        if (candidates.length === 0) {
                          setFeedback({
                            type: 'error',
                            message: 'No schedule-only educators with email addresses found. Add an email via Provision button on any row.',
                          });
                          return;
                        }
                        setIsSaving(true);
                        try {
                          const res = await provisionTeachersApi({
                            skipAccounts: false,
                            teachers: candidates.map((c: any) => ({
                              educatorId: c.educatorId || c._id || c.id,
                              employeeCode: c.employeeCode,
                              name: c.name,
                              departmentId: c.departmentId,
                              email: c.email,
                              maxHoursPerDay: c.maxHoursPerDay ?? 4,
                              maxHoursPerWeek: c.maxHoursPerWeek ?? 18,
                              accountMode: 'GENERATE_TEMP',
                            })),
                          });
                          const refreshed = await listTeacherAccountsApi().catch(() => ({ educators: [] }));
                          setTeacherAccounts(refreshed.educators || []);
                          if (res.credentials.length > 0) {
                            setOneTimeReveal({ credentials: res.credentials, csvContent: res.oneTimeCsvContent });
                          }
                          setFeedback({
                            type: 'success',
                            message: `Provisioned ${res.summary.accountsCreatedCount} teacher login account(s).`,
                          });
                        } catch (err: any) {
                          setFeedback({
                            type: 'error',
                            message: err?.problem?.detail || err?.message || 'Batch provisioning failed.',
                          });
                        } finally {
                          setIsSaving(false);
                        }
                      }}
                      className="min-h-[44px] sm:min-h-[36px] text-xs font-bold"
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Batch Provision Logins</span>
                    </Button>
                  </div>
                </div>

                {oneTimeReveal && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-amber-900 dark:text-amber-200">
                          One-Time Credentials Created (Save Now — Not Stored Plaintext)
                        </h3>
                      </div>
                      <div className="flex items-center gap-2">
                        {oneTimeReveal.csvContent && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              const blob = new Blob([oneTimeReveal.csvContent!], { type: 'text/csv;charset=utf-8;' });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = 'teacher-credentials-onetime.csv';
                              document.body.appendChild(a);
                              a.click();
                              a.remove();
                              setTimeout(() => URL.revokeObjectURL(url), 1000);
                            }}
                            className="min-h-[44px] sm:min-h-[32px] text-xs"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Download CSV</span>
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setOneTimeReveal(null)}
                          className="min-h-[44px] sm:min-h-[32px] text-xs"
                        >
                          Dismiss
                        </Button>
                      </div>
                    </div>
                    <div className="overflow-x-auto bg-surface rounded-lg border border-hairline">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-hairline font-mono text-[11px] text-muted">
                            <th className="py-2 px-3">Teacher</th>
                            <th className="py-2 px-3">Email</th>
                            <th className="py-2 px-3">Credential</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-hairline">
                          {oneTimeReveal.credentials.map((c) => (
                            <tr key={c.educatorId}>
                              <td className="py-2 px-3 font-semibold">{c.name}</td>
                              <td className="py-2 px-3 font-mono">{c.email}</td>
                              <td className="py-2 px-3 font-mono font-bold">
                                {c.tempPassword || c.debugInviteToken || 'Set by Admin'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-hairline bg-surface p-5 shadow-sm space-y-4">
                  <h3 className="text-sm font-bold text-primary">Educators &amp; Workload Capacity</h3>
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="Educators and Workload Capacity Table"
                    className="overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                  >
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-hairline text-muted font-semibold">
                          <th className="py-2.5 px-3">Employee Code</th>
                          <th className="py-2.5 px-3">Name</th>
                          <th className="py-2.5 px-3">Email</th>
                          <th className="py-2.5 px-3">Account Status</th>
                          <th className="py-2.5 px-3">Max Hours / Day</th>
                          <th className="py-2.5 px-3">Max Hours / Wk</th>
                          <th className="py-2.5 px-3 text-right">Account Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {educators.map((e) => {
                          const edId = e._id || e.id;
                          const acct = teacherAccounts.find((ta) => ta.educatorId === edId);
                          const linkedUser = acct?.user;
                          return (
                            <tr key={edId || e.employeeCode} className="hover:bg-elevated/40">
                              <td className="py-2 px-3 font-mono font-bold text-primary">{e.employeeCode}</td>
                              <td className="py-2 px-3 text-secondary font-medium">{e.name}</td>
                              <td className="py-2 px-3 text-muted font-mono">{linkedUser?.email || e.email || 'Schedule-Only'}</td>
                              <td className="py-2 px-3">
                                {linkedUser ? (
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                                      linkedUser.status === 'ACTIVE'
                                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                        : linkedUser.status === 'SUSPENDED' || linkedUser.status === 'DISABLED'
                                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                          : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                                    }`}
                                  >
                                    {linkedUser.status}
                                    {linkedUser.mustChangePassword ? ' (Rotate PW)' : ''}
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded border border-hairline bg-elevated font-mono text-[10px] text-muted">
                                    SCHEDULE-ONLY
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono text-secondary">{e.maxHoursPerDay ?? 4} hrs</td>
                              <td className="py-2 px-3 font-mono text-secondary">{e.maxHoursPerWeek ?? 18} hrs</td>
                              <td className="py-2 px-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  {!linkedUser ? (
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      onClick={() => {
                                        setAccountActionEdu({ ...e, educatorId: edId });
                                        setAccountActionType('PROVISION');
                                        setAccountActionMode('GENERATE_TEMP');
                                        setAccountActionEmail(e.email || '');
                                        setAccountActionPw('');
                                      }}
                                      className="min-h-[44px] sm:min-h-[32px] text-[11px]"
                                    >
                                      Provision Account
                                    </Button>
                                  ) : (
                                    <>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                          setAccountActionEdu({ ...e, educatorId: edId, linkedUser });
                                          setAccountActionType('RESET');
                                          setAccountActionMode('GENERATE_TEMP');
                                          setAccountActionEmail(linkedUser.email || '');
                                          setAccountActionPw('');
                                        }}
                                        className="min-h-[44px] sm:min-h-[32px] text-[11px]"
                                      >
                                        Reset Password
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={async () => {
                                          const nextStatus =
                                            linkedUser.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
                                          await updateTeacherStatusApi(edId, nextStatus);
                                          const refreshed = await listTeacherAccountsApi().catch(() => ({
                                            educators: [],
                                          }));
                                          setTeacherAccounts(refreshed.educators || []);
                                          setFeedback({
                                            type: 'success',
                                            message: `${e.name} status updated to ${nextStatus}.`,
                                          });
                                        }}
                                        className="min-h-[44px] sm:min-h-[32px] text-[11px]"
                                      >
                                        {linkedUser.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                                      </Button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {educators.length === 0 && (
                          <tr>
                            <td colSpan={7} className="py-4 text-center text-muted">
                              No educators registered yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Provision / Reset Teacher Password Modal */}
                {accountActionEdu && (
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Teacher Account Action"
                    className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
                  >
                    <form
                      onSubmit={async (ev) => {
                        ev.preventDefault();
                        setIsSaving(true);
                        setFeedback(null);
                        try {
                          if (accountActionType === 'PROVISION') {
                            const res = await provisionTeachersApi({
                              skipAccounts: false,
                              teachers: [
                                {
                                  educatorId: accountActionEdu.educatorId,
                                  employeeCode: accountActionEdu.employeeCode,
                                  name: accountActionEdu.name,
                                  departmentId:
                                    accountActionEdu.departmentId ||
                                    departments[0]?._id ||
                                    departments[0]?.id,
                                  email: accountActionEmail.trim(),
                                  maxHoursPerDay: accountActionEdu.maxHoursPerDay ?? 4,
                                  maxHoursPerWeek: accountActionEdu.maxHoursPerWeek ?? 18,
                                  accountMode: accountActionMode,
                                  ...(accountActionMode === 'ADMIN_SET' ? { password: accountActionPw } : {}),
                                },
                              ],
                            });
                            if (res.credentials.length > 0) {
                              setOneTimeReveal({
                                credentials: res.credentials,
                                csvContent: res.oneTimeCsvContent,
                              });
                            }
                          } else {
                            const res = await resetTeacherPasswordApi(accountActionEdu.educatorId, {
                              mode: accountActionMode,
                              ...(accountActionMode === 'ADMIN_SET' ? { newPassword: accountActionPw } : {}),
                            });
                            setOneTimeReveal({ credentials: [res.credential] });
                          }
                          const refreshed = await listTeacherAccountsApi().catch(() => ({ educators: [] }));
                          setTeacherAccounts(refreshed.educators || []);
                          setAccountActionEdu(null);
                          setFeedback({
                            type: 'success',
                            message: `Updated teacher credentials for ${accountActionEdu.name}.`,
                          });
                        } catch (err: any) {
                          setFeedback({
                            type: 'error',
                            message: err?.problem?.detail || err?.message || 'Action failed.',
                          });
                        } finally {
                          setIsSaving(false);
                        }
                      }}
                      className="w-full max-w-md rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xl"
                    >
                      <h3 className="text-base font-bold text-primary">
                        {accountActionType === 'PROVISION' ? 'Create Teacher Login' : 'Reset Teacher Passphrase'} —{' '}
                        {accountActionEdu.name}
                      </h3>

                      {accountActionType === 'PROVISION' && (
                        <div>
                          <label className="block text-xs font-semibold text-secondary mb-1">
                            Teacher Email *
                          </label>
                          <input
                            type="email"
                            required
                            value={accountActionEmail}
                            onChange={(e) => setAccountActionEmail(e.target.value)}
                            className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-3 text-xs"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-semibold text-secondary mb-1">
                          Credential Mode
                        </label>
                        <select
                          value={accountActionMode}
                          onChange={(e) => setAccountActionMode(e.target.value as any)}
                          className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-3 text-xs"
                        >
                          <option value="GENERATE_TEMP">Generate One-Time Temporary Password</option>
                          <option value="INVITE_LINK">Send Self-Setup Invite Link</option>
                          <option value="ADMIN_SET">Set Initial Passphrase (NIST SP 800-63B)</option>
                        </select>
                      </div>

                      {accountActionMode === 'ADMIN_SET' && (
                        <div>
                          <label className="block text-xs font-semibold text-secondary mb-1">
                            Initial Passphrase (min 10 chars)
                          </label>
                          <input
                            type="password"
                            required
                            value={accountActionPw}
                            onChange={(e) => setAccountActionPw(e.target.value)}
                            className="w-full min-h-[44px] rounded-lg border border-hairline bg-elevated px-3 text-xs"
                          />
                          <PasswordStrengthMeter
                            password={accountActionPw}
                            context={{
                              name: accountActionEdu.name,
                              email: accountActionEmail,
                              institutionCode: instCode,
                            }}
                            className="mt-2"
                          />
                        </div>
                      )}

                      <div className="flex justify-end gap-2 pt-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setAccountActionEdu(null)}
                          className="min-h-[44px]"
                        >
                          Cancel
                        </Button>
                        <Button type="submit" loading={isSaving} className="min-h-[44px] font-bold">
                          Confirm
                        </Button>
                      </div>
                    </form>
                  </div>
                )}
              </section>
            )}

            {/* ---------------------------------------------------- */}
            {/* Tab 6: User Invitations & RBAC */}
            {/* ---------------------------------------------------- */}
            {activeTab === 'user_invitations' && (
              <section
                id="panel-user_invitations"
                role="tabpanel"
                aria-labelledby="tab-user_invitations"
                className="space-y-6"
              >
                {/* Invite Form Card */}
                <div className="rounded-xl border border-hairline bg-surface p-5 sm:p-6 shadow-sm space-y-5">
                  <div className="border-b border-hairline pb-4">
                    <h2 className="text-base font-bold text-primary flex items-center space-x-2">
                      <MailPlus className="h-4 w-4 text-muted" aria-hidden="true" />
                      <span>Issue Institutional Invitation</span>
                    </h2>
                    <p className="text-xs text-secondary mt-0.5">
                      Invite department chairs (HODs), timetable coordinators, and educator viewers with scoped access.
                    </p>
                  </div>

                  {inviteSuccessNotice && (
                    <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3 text-xs text-emerald-600 dark:text-emerald-400 font-semibold space-y-2">
                      <div className="flex items-center space-x-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{inviteSuccessNotice}</span>
                      </div>
                      {inviteDebugToken && (
                        <div className="font-mono text-[11px] bg-canvas/60 p-2 rounded border border-emerald-500/20 break-all select-all flex items-center justify-between">
                          <span>Token / Link: {inviteDebugToken}</span>
                        </div>
                      )}
                    </div>
                  )}

                  <form onSubmit={handleInviteUser} className="space-y-4 max-w-2xl">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="invite-name" className="block text-xs font-semibold text-secondary mb-1">
                          Full Name *
                        </label>
                        <input
                          id="invite-name"
                          type="text"
                          required
                          value={inviteName}
                          onChange={(e) => setInviteName(e.target.value)}
                          className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                          placeholder="e.g. Prof. Jane Doe"
                        />
                      </div>

                      <div>
                        <label htmlFor="invite-email" className="block text-xs font-semibold text-secondary mb-1">
                          Email Address *
                        </label>
                        <input
                          id="invite-email"
                          type="email"
                          required
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                          placeholder="e.g. j.doe@institution.edu"
                        />
                      </div>

                      <div>
                        <label htmlFor="invite-role" className="block text-xs font-semibold text-secondary mb-1">
                          Role &amp; Permission Tier
                        </label>
                        <select
                          id="invite-role"
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value as any)}
                          className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                        >
                          <option value="COORDINATOR">Coordinator (Edit Schedules &amp; Solve)</option>
                          <option value="HOD">HOD (Head of Department - Scoped Rules)</option>
                          <option value="TEACHER">Teacher (Read-Only Personal Portal)</option>
                          <option value="ADMIN">Administrator (Full Institutional Governance)</option>
                          <option value="VIEWER">Viewer (Read-Only Wall Charts)</option>
                        </select>
                      </div>

                      <div>
                        <label htmlFor="invite-dept" className="block text-xs font-semibold text-secondary mb-1">
                          Department Scope (Optional)
                        </label>
                        <select
                          id="invite-dept"
                          value={inviteDepartmentId}
                          onChange={(e) => setInviteDepartmentId(e.target.value)}
                          className="w-full min-h-[44px] sm:min-h-[38px] rounded-md border border-hairline bg-elevated px-3 py-1.5 text-xs text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
                        >
                          <option value="">All Departments (Campus-wide)</option>
                          {departments.map((d) => (
                            <option key={d._id || d.id} value={d._id || d.id}>
                              {d.name} ({d.code})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="pt-2">
                      <Button
                        type="submit"
                        loading={isSaving}
                        size="sm"
                        className="min-h-[44px] sm:min-h-[36px] inline-flex items-center space-x-2 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-90 transition-opacity shadow-sm"
                      >
                        <MailPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isSaving ? 'Dispatching Invitation...' : 'Send Invitation'}</span>
                      </Button>
                    </div>
                  </form>
                </div>

                {/* Registered / Invited Users Table */}
                <div className="rounded-xl border border-hairline bg-surface p-5 shadow-sm space-y-4">
                  <h3 className="text-sm font-bold text-primary">Institutional Users &amp; Invites</h3>
                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="Institutional Users and Invites Table"
                    className="overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                  >
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-hairline text-muted font-semibold">
                          <th className="py-2.5 px-3">Name</th>
                          <th className="py-2.5 px-3">Email</th>
                          <th className="py-2.5 px-3">Role</th>
                          <th className="py-2.5 px-3">Department</th>
                          <th className="py-2.5 px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline">
                        {usersList.map((u) => (
                          <tr key={u.id || u._id || u.email} className="hover:bg-elevated/40">
                            <td className="py-2 px-3 font-semibold text-primary">{u.name}</td>
                            <td className="py-2 px-3 font-mono text-secondary">{u.email}</td>
                            <td className="py-2 px-3">
                              <span className="rounded bg-elevated px-2 py-0.5 font-mono text-[10px] font-bold text-muted border border-hairline uppercase">
                                {u.role}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-muted">{u.departmentName || 'Campus-wide'}</td>
                            <td className="py-2 px-3">
                              {u.emailVerified ? (
                                <span className="inline-flex items-center space-x-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                  <span>Active</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center space-x-1 text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                                  <Clock className="h-3 w-3" aria-hidden="true" />
                                  <span>Invited</span>
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                        {usersList.length === 0 && (
                          <tr>
                            <td colSpan={5} className="py-4 text-center text-muted">
                              No additional users found.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            )}
            {activeTab === 'leave_policies' && (
              <LeavePoliciesSettingsTab usersList={usersList} />
            )}
            </>
        )}
      </main>
    </div>
  );
};
