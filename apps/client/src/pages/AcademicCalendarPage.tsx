import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar as CalendarIcon,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { cloneDefaultTimeConfig, computeSlotTimeWindow } from '@chronosai/shared-types';
import { Navbar } from '../components/Navbar';
import { TimetableGrid } from '../components/TimetableGrid';
import type { Cohort, ConflictAuditReport, Session } from '../types/timetable';
import {
  activateAcademicYearApi,
  autoArrangeExamTimetableApi,
  commitCalendarEventsImportApi,
  createAcademicYearApi,
  createCalendarEventApi,
  createExamTimetableApi,
  createTermApi,
  deleteAcademicYearApi,
  deleteCalendarEventApi,
  deleteExamTimetableApi,
  deleteTermApi,
  downloadProtectedBinaryApi,
  fetchCohorts,
  fetchCourses,
  fetchDepartments,
  fetchEducators,
  fetchVenues,
  getAcademicYearsApi,
  getCalendarEventsApi,
  getCalendarRangeApi,
  getExamTimetablesApi,
  getHolidayPacksApi,
  getTeachingSummaryApi,
  getTermsApi,
  previewCalendarEventsImportApi,
  previewHolidaySuggestionsApi,
  publishExamTimetableApi,
} from '../lib/api';

type MainTab = 'year' | 'week' | 'compliance' | 'exams';

const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const BADGE_STYLE: Record<
  string,
  { code: string; label: string; bg: string; text: string; border: string }
> = {
  WORKING_FULL: {
    code: 'W',
    label: 'Working Full Day',
    bg: 'bg-emerald-500/12 dark:bg-emerald-500/20',
    text: 'text-emerald-800 dark:text-emerald-200',
    border: 'border-emerald-500/30',
  },
  WORKING_HALF: {
    code: '½',
    label: 'Half Working Day',
    bg: 'bg-amber-500/15 dark:bg-amber-500/22',
    text: 'text-amber-900 dark:text-amber-200',
    border: 'border-amber-500/35',
  },
  WEEKLY_OFF: {
    code: 'O',
    label: 'Weekly Off',
    bg: 'bg-elevated/80',
    text: 'text-muted',
    border: 'border-hairline',
  },
  ALTERNATING_OFF: {
    code: 'O',
    label: 'Alternating Off (e.g. 2nd/4th Sat)',
    bg: 'bg-slate-200/70 dark:bg-slate-800/70',
    text: 'text-slate-700 dark:text-slate-300',
    border: 'border-slate-400/30',
  },
  HOLIDAY: {
    code: 'H',
    label: 'Gazetted Holiday',
    bg: 'bg-rose-500/15 dark:bg-rose-500/25',
    text: 'text-rose-800 dark:text-rose-200',
    border: 'border-rose-500/40',
  },
  RESTRICTED_HOLIDAY: {
    code: 'R',
    label: 'Restricted / Optional Holiday',
    bg: 'bg-orange-500/15 dark:bg-orange-500/22',
    text: 'text-orange-800 dark:text-orange-200',
    border: 'border-orange-500/35',
  },
  VACATION: {
    code: 'V',
    label: 'Vacation Break',
    bg: 'bg-cyan-500/15 dark:bg-cyan-500/22',
    text: 'text-cyan-800 dark:text-cyan-200',
    border: 'border-cyan-500/35',
  },
  EXAM: {
    code: 'E',
    label: 'Examination Day',
    bg: 'bg-indigo-500/15 dark:bg-indigo-500/25',
    text: 'text-indigo-800 dark:text-indigo-200',
    border: 'border-indigo-500/40',
  },
  INSTITUTE_EVENT: {
    code: 'I',
    label: 'Institute Event',
    bg: 'bg-sky-500/15 dark:bg-sky-500/22',
    text: 'text-sky-800 dark:text-sky-200',
    border: 'border-sky-500/35',
  },
  COMPENSATORY: {
    code: 'C',
    label: 'Compensatory Working Day',
    bg: 'bg-teal-500/18 dark:bg-teal-500/25',
    text: 'text-teal-900 dark:text-teal-200',
    border: 'border-teal-500/45',
  },
};

function computeSlotTiming(timeConfig: any, slot: number, duration: number): string {
  const win = computeSlotTimeWindow(timeConfig || cloneDefaultTimeConfig(), slot, duration);
  return `${win.startTime} - ${win.endTime}`;
}

function getMondayOfDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = dt.getUTCDay() === 0 ? 7 : dt.getUTCDay();
  dt.setUTCDate(dt.getUTCDate() - (wd - 1));
  return dt.toISOString().slice(0, 10);
}

function addDaysKey(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export const AcademicCalendarPage: React.FC = () => {
  const [activeTab, setActiveTab] = useState<MainTab>('year');
  const [loading, setLoading] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Core Calendar State
  const [years, setYears] = useState<any[]>([]);
  const [selectedYearId, setSelectedYearId] = useState<string>('');
  const [terms, setTerms] = useState<any[]>([]);
  const [selectedTermId, setSelectedTermId] = useState<string>('');
  const [events, setEvents] = useState<any[]>([]);
  const [projection, setProjection] = useState<any | null>(null);
  const [compliance, setCompliance] = useState<any | null>(null);
  const [examTimetables, setExamTimetables] = useState<any[]>([]);

  // Reference lists for filtering & exam scheduling
  const [cohorts, setCohorts] = useState<any[]>([]);
  const [educators, setEducators] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [courses, setCourses] = useState<any[]>([]);
  const [venues, setVenues] = useState<any[]>([]);

  // Filters & Selections
  const [filterCohortId, setFilterCohortId] = useState('');
  const [filterEducatorId, setFilterEducatorId] = useState('');
  const [filterDepartmentId, setFilterDepartmentId] = useState('');
  const [filterEventType, setFilterEventType] = useState('');
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [weekStartKey, setWeekStartKey] = useState<string>('2026-08-03');
  const [weekDisplayMode, setWeekDisplayMode] = useState<'CARDS' | 'GRID'>('CARDS');

  // Modals
  const [showYearModal, setShowYearModal] = useState(false);
  const [showTermModal, setShowTermModal] = useState(false);
  const [showEventModal, setShowEventModal] = useState(false);
  const [showSuggestModal, setShowSuggestModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showExamModal, setShowExamModal] = useState(false);

  // Modal Form States
  const [yearForm, setYearForm] = useState({
    name: '2026-2027',
    startDateKey: '2026-07-01',
    endDateKey: '2027-06-30',
    minTeachingDays: 180,
    status: 'ACTIVE' as const,
  });
  const [termForm, setTermForm] = useState({
    name: 'Odd Semester 2026',
    code: 'ODD26',
    type: 'ODD' as const,
    startDateKey: '2026-07-15',
    endDateKey: '2026-12-15',
    minTeachingDays: 90,
    minTeachingWeeks: 15,
  });
  const [eventForm, setEventForm] = useState({
    title: '',
    type: 'HOLIDAY' as any,
    startDateKey: '2026-08-15',
    endDateKey: '2026-08-15',
    scope: 'INSTITUTE' as any,
    scopeId: '',
    affectsTeaching: true,
    followDayOfWeek: 1,
    description: '',
    recurrenceFreq: 'NONE' as 'NONE' | 'WEEKLY' | 'MONTHLY_NTH_WEEKDAY' | 'YEARLY_FIXED',
  });

  // Suggestion & Import states
  const [packs, setPacks] = useState<any[]>([]);
  const [selectedPack, setSelectedPack] = useState('IN_NATIONAL');
  const [suggestionRows, setSuggestionRows] = useState<any[]>([]);
  const [selectedSuggestionKeys, setSelectedSuggestionKeys] = useState<Set<string>>(new Set());
  const [importPreview, setImportPreview] = useState<any | null>(null);
  const [importBusy, setImportBusy] = useState(false);

  // Exam Auto-Arrange / Create Form
  const [examForm, setExamForm] = useState({
    mode: 'AUTO' as 'AUTO' | 'MANUAL',
    name: 'Mid-Semester Examination',
    examType: 'MID_SEM' as any,
    startDateKey: '2026-10-12',
    endDateKey: '2026-10-20',
    selectedCohortIds: [] as string[],
    shiftLabel: 'Morning Shift',
    shiftStart: '10:00',
    shiftEnd: '13:00',
    maxExamsPerCohortPerDay: 1,
    excludeHolidays: true,
    suspendRegularClasses: true,
    blackoutVenues: true,
    blackoutEducators: false,
    manualCourseId: '',
    manualDateKey: '2026-10-12',
    manualVenueId: '',
    manualInvigilatorId: '',
  });
  const [selectedExamId, setSelectedExamId] = useState<string>('');

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  }, []);

  const selectedYear = useMemo(
    () => years.find((y) => y._id === selectedYearId) || years[0] || null,
    [years, selectedYearId]
  );

  const selectedTerm = useMemo(
    () => terms.find((t) => t._id === selectedTermId) || null,
    [terms, selectedTermId]
  );

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const [yRes, cRes, eRes, dRes, crRes, vRes, pRes] = await Promise.all([
        getAcademicYearsApi(),
        fetchCohorts().catch(() => []),
        fetchEducators().catch(() => []),
        fetchDepartments().catch(() => []),
        fetchCourses().catch(() => []),
        fetchVenues().catch(() => []),
        getHolidayPacksApi().catch(() => ({ data: [] })),
      ]);
      const loadedYears = yRes.data || [];
      setYears(loadedYears);
      setCohorts(Array.isArray(cRes) ? cRes : []);
      setEducators(Array.isArray(eRes) ? eRes : []);
      setDepartments(Array.isArray(dRes) ? dRes : []);
      setCourses(Array.isArray(crRes) ? crRes : []);
      setVenues(Array.isArray(vRes) ? vRes : []);
      setPacks(pRes.data || []);

      if (loadedYears.length > 0 && !selectedYearId) {
        const active = loadedYears.find((y: any) => y.status === 'ACTIVE') || loadedYears[0];
        setSelectedYearId(active._id);
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to load academic calendar');
    } finally {
      setLoading(false);
    }
  }, [selectedYearId]);

  useEffect(() => {
    loadBootstrap();
  }, [loadBootstrap]);

  const loadYearDetails = useCallback(async () => {
    if (!selectedYear) {
      setProjection(null);
      setCompliance(null);
      setTerms([]);
      setEvents([]);
      setExamTimetables([]);
      return;
    }

    setErrorBanner(null);
    try {
      const from = selectedTerm?.startDateKey || selectedYear.startDateKey;
      const to = selectedTerm?.endDateKey || selectedYear.endDateKey;

      const [tRes, evRes, projRes, compRes, exRes] = await Promise.all([
        getTermsApi(selectedYear._id),
        getCalendarEventsApi({ academicYearId: selectedYear._id }),
        getCalendarRangeApi({
          from,
          to,
          academicYearId: selectedYear._id,
          termId: selectedTermId || undefined,
          cohortId: filterCohortId || undefined,
          educatorId: filterEducatorId || undefined,
          departmentId: filterDepartmentId || undefined,
          includeSessions: true,
        }),
        getTeachingSummaryApi({
          academicYearId: selectedYear._id,
          termId: selectedTermId || undefined,
          from,
          to,
          cohortId: filterCohortId || undefined,
          educatorId: filterEducatorId || undefined,
          departmentId: filterDepartmentId || undefined,
        }),
        getExamTimetablesApi(selectedYear._id),
      ]);

      setTerms(tRes.data || []);
      setEvents(evRes.data || []);
      setProjection(projRes.data);
      setCompliance(compRes.data);
      setExamTimetables(exRes.data || []);

      if (exRes.data?.length && !exRes.data.some((x: any) => x._id === selectedExamId)) {
        setSelectedExamId(exRes.data[0]._id);
      }

      if (projRes.data?.days?.length > 0) {
        if (!selectedDateKey || selectedDateKey < from || selectedDateKey > to) {
          setSelectedDateKey(projRes.data.days[0].dateKey);
          setWeekStartKey(getMondayOfDateKey(projRes.data.days[0].dateKey));
        }
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to project academic calendar');
    }
  }, [
    selectedYear,
    selectedTerm,
    selectedTermId,
    filterCohortId,
    filterEducatorId,
    filterDepartmentId,
    selectedDateKey,
    selectedExamId,
  ]);

  useEffect(() => {
    loadYearDetails();
  }, [loadYearDetails]);

  // Organize projection days into month buckets for the 12-Month Year Heatmap
  const monthsData = useMemo(() => {
    if (!projection?.days) return [];
    const byMonth = new Map<string, any[]>();
    for (const d of projection.days) {
      const ym = d.dateKey.slice(0, 7);
      const list = byMonth.get(ym) || [];
      list.push(d);
      byMonth.set(ym, list);
    }
    return Array.from(byMonth.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([ym, days]) => {
        const [yr, mo] = ym.split('-').map(Number);
        return {
          ym,
          label: `${MONTH_NAMES[mo - 1] || ym} ${yr}`,
          days,
          offset: (days[0]?.isoWeekday || 1) - 1,
        };
      });
  }, [projection]);

  const dayByKey = useMemo(() => {
    const map = new Map<string, any>();
    for (const d of projection?.days || []) {
      map.set(d.dateKey, d);
    }
    return map;
  }, [projection]);

  const selectedDay = selectedDateKey ? dayByKey.get(selectedDateKey) || null : null;

  const weekDays = useMemo(() => {
    const keys: string[] = [];
    for (let i = 0; i < 7; i++) {
      keys.push(addDaysKey(weekStartKey, i));
    }
    return keys.map((k) => dayByKey.get(k) || { dateKey: k, missing: true, sessions: [], events: [], examSessions: [] });
  }, [weekStartKey, dayByKey]);

  const activeExamDoc = useMemo(
    () => examTimetables.find((e) => e._id === selectedExamId) || examTimetables[0] || null,
    [examTimetables, selectedExamId]
  );

  // Handlers
  const handleCreateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await createAcademicYearApi(yearForm);
      setShowYearModal(false);
      await loadBootstrap();
      setSelectedYearId(res.data._id);
      showToast(`Created academic year ${res.data.name}`);
    } catch (err: any) {
      setErrorBanner(err.message || 'Could not create academic year');
    }
  };

  const handleCreateTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedYear) return;
    try {
      const res = await createTermApi({
        academicYearId: selectedYear._id,
        ...termForm,
      });
      setShowTermModal(false);
      setSelectedTermId(res.data._id);
      await loadYearDetails();
      showToast(`Added term ${res.data.name}`);
    } catch (err: any) {
      setErrorBanner(err.message || 'Could not create term');
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedYear) return;
    try {
      await createCalendarEventApi({
        academicYearId: selectedYear._id,
        termId: selectedTermId || undefined,
        title: eventForm.title.trim(),
        description: eventForm.description.trim() || undefined,
        type: eventForm.type,
        startDateKey: eventForm.startDateKey,
        endDateKey: eventForm.endDateKey || eventForm.startDateKey,
        affectsTeaching:
          eventForm.type === 'RESTRICTED_HOLIDAY' ? false : eventForm.affectsTeaching,
        scope: eventForm.scope,
        scopeIds: eventForm.scope !== 'INSTITUTE' && eventForm.scopeId ? [eventForm.scopeId] : [],
        recurrence:
          eventForm.recurrenceFreq === 'NONE'
            ? undefined
            : { freq: eventForm.recurrenceFreq, interval: 1 },
        overrideConfig:
          eventForm.type === 'COMPENSATORY_DAY' || eventForm.type === 'WORKING_DAY_OVERRIDE'
            ? { followDayOfWeek: Number(eventForm.followDayOfWeek) || 1 }
            : undefined,
      });
      setShowEventModal(false);
      setEventForm((prev) => ({ ...prev, title: '', description: '' }));
      await loadYearDetails();
      showToast('Calendar updated (only affected dates recalculated)');
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to save calendar event');
    }
  };

  const handleQuickCompensatory = async (dateKey: string, followDayOfWeek: number) => {
    if (!selectedYear) return;
    try {
      await createCalendarEventApi({
        academicYearId: selectedYear._id,
        termId: selectedTermId || undefined,
        title: `Compensatory Classes (${WEEKDAY_LABELS[followDayOfWeek] || 'Monday'} Schedule)`,
        type: 'COMPENSATORY_DAY',
        startDateKey: dateKey,
        endDateKey: dateKey,
        affectsTeaching: true,
        scope: 'INSTITUTE',
        overrideConfig: { followDayOfWeek },
      });
      await loadYearDetails();
      showToast(`Scheduled compensatory day on ${dateKey}`);
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to add compensatory day');
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    try {
      await deleteCalendarEventApi(eventId);
      await loadYearDetails();
      showToast('Calendar event removed');
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to delete calendar event');
    }
  };

  const handleFetchSuggestions = async (packCode = selectedPack) => {
    if (!selectedYear) return;
    try {
      const res = await previewHolidaySuggestionsApi({
        packCode,
        startDateKey: selectedYear.startDateKey,
        endDateKey: selectedYear.endDateKey,
      });
      const cands = res.data.candidates || [];
      setSuggestionRows(cands);
      setSelectedSuggestionKeys(
        new Set(cands.filter((c: any) => !c.alreadyExists).map((c: any) => c.key))
      );
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to preview holiday suggestions');
    }
  };

  const handleApplySuggestions = async () => {
    if (!selectedYear) return;
    const chosen = suggestionRows.filter((c) => selectedSuggestionKeys.has(c.key) && !c.alreadyExists);
    if (chosen.length === 0) {
      setShowSuggestModal(false);
      return;
    }
    try {
      const res = await commitCalendarEventsImportApi({
        academicYearId: selectedYear._id,
        source: 'SUGGESTED',
        skipDuplicates: true,
        items: chosen.map((c) => ({
          title: c.title,
          type: c.type,
          startDateKey: c.startDateKey,
          endDateKey: c.endDateKey,
          scope: 'INSTITUTE',
          isLunarTentative: c.isLunarTentative,
          description: c.description,
        })),
      });
      setShowSuggestModal(false);
      await loadYearDetails();
      showToast(`Confirmed and added ${res.data.insertedCount} holidays`);
    } catch (err: any) {
      setErrorBanner(err.message || 'Could not apply selected holidays');
    }
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportBusy(true);
    try {
      const res = await previewCalendarEventsImportApi(file);
      setImportPreview(res.data);
    } catch (err: any) {
      setErrorBanner(err.message || 'Import file could not be parsed');
    } finally {
      setImportBusy(false);
    }
  };

  const handleCommitImport = async () => {
    if (!selectedYear || !importPreview) return;
    const validItems = (importPreview.items || []).filter((i: any) => i.valid);
    if (validItems.length === 0) return;
    try {
      const res = await commitCalendarEventsImportApi({
        academicYearId: selectedYear._id,
        termId: selectedTermId || undefined,
        source: 'IMPORT',
        skipDuplicates: true,
        items: validItems,
      });
      setShowImportModal(false);
      setImportPreview(null);
      await loadYearDetails();
      showToast(`Imported ${res.data.insertedCount} calendar events (${res.data.skippedDuplicates} duplicates skipped)`);
    } catch (err: any) {
      setErrorBanner(err.message || 'Calendar import failed');
    }
  };

  const handleCreateOrAutoExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedYear) return;
    try {
      if (examForm.mode === 'AUTO') {
        const targetCohorts =
          examForm.selectedCohortIds.length > 0
            ? examForm.selectedCohortIds
            : cohorts.map((c) => c._id);
        if (targetCohorts.length === 0) {
          setErrorBanner('Create at least one cohort before auto-arranging exams');
          return;
        }
        const res = await autoArrangeExamTimetableApi({
          academicYearId: selectedYear._id,
          termId: selectedTermId || undefined,
          name: examForm.name.trim(),
          examType: examForm.examType,
          startDateKey: examForm.startDateKey,
          endDateKey: examForm.endDateKey,
          cohortIds: targetCohorts,
          shifts: [
            {
              label: examForm.shiftLabel,
              startTime: examForm.shiftStart,
              endTime: examForm.shiftEnd,
            },
          ],
          maxExamsPerCohortPerDay: examForm.maxExamsPerCohortPerDay,
          excludeHolidays: examForm.excludeHolidays,
          suspendRegularClasses: examForm.suspendRegularClasses,
          blackoutVenues: examForm.blackoutVenues,
          blackoutEducators: examForm.blackoutEducators,
        });
        setSelectedExamId(res.data._id);
        setShowExamModal(false);
        await loadYearDetails();
        showToast(
          `Auto-arranged ${res.data.entries?.length || 0} exam papers${res.unplacedCourses?.length ? ` (${res.unplacedCourses.length} unplaced)` : ''}`
        );
      } else {
        const chosenCourse = courses.find((c) => c._id === examForm.manualCourseId) || courses[0];
        const targetCohorts =
          examForm.selectedCohortIds.length > 0
            ? examForm.selectedCohortIds
            : cohorts.slice(0, 1).map((c) => c._id);
        if (!chosenCourse || targetCohorts.length === 0) {
          setErrorBanner('Select at least one course and one cohort');
          return;
        }
        const res = await createExamTimetableApi({
          academicYearId: selectedYear._id,
          termId: selectedTermId || undefined,
          name: examForm.name.trim(),
          examType: examForm.examType,
          startDateKey: examForm.startDateKey,
          endDateKey: examForm.endDateKey,
          suspendRegularClasses: examForm.suspendRegularClasses,
          blackoutVenues: examForm.blackoutVenues,
          blackoutEducators: examForm.blackoutEducators,
          entries: [
            {
              dateKey: examForm.manualDateKey,
              startTime: examForm.shiftStart,
              endTime: examForm.shiftEnd,
              shiftLabel: examForm.shiftLabel,
              courseId: chosenCourse._id,
              courseCode: chosenCourse.code,
              courseName: chosenCourse.name,
              cohortIds: targetCohorts,
              venueIds: examForm.manualVenueId ? [examForm.manualVenueId] : [],
              invigilatorIds: examForm.manualInvigilatorId ? [examForm.manualInvigilatorId] : [],
              examType: examForm.examType,
            },
          ],
        });
        setSelectedExamId(res.data._id);
        setShowExamModal(false);
        await loadYearDetails();
        showToast('Saved exam timetable draft');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Exam scheduling failed');
    }
  };

  const handlePublishExam = async (id: string) => {
    try {
      await publishExamTimetableApi(id);
      await loadYearDetails();
      showToast('Exam timetable published and synced with academic calendar');
    } catch (err: any) {
      setErrorBanner(err.message || 'Exam timetable could not be published');
    }
  };

  const handleDeleteExam = async (id: string) => {
    try {
      await deleteExamTimetableApi(id);
      await loadYearDetails();
      showToast('Exam timetable deleted');
    } catch (err: any) {
      setErrorBanner(err.message || 'Failed to delete exam timetable');
    }
  };

  const exportQuerySuffix = useMemo(() => {
    if (!selectedYear) return '';
    const qs = new URLSearchParams({
      from: selectedTerm?.startDateKey || selectedYear.startDateKey,
      to: selectedTerm?.endDateKey || selectedYear.endDateKey,
      academicYearId: selectedYear._id,
    });
    if (selectedTermId) qs.set('termId', selectedTermId);
    if (filterCohortId) qs.set('cohortId', filterCohortId);
    if (filterEducatorId) qs.set('educatorId', filterEducatorId);
    if (filterDepartmentId) qs.set('departmentId', filterDepartmentId);
    return qs.toString();
  }, [selectedYear, selectedTerm, selectedTermId, filterCohortId, filterEducatorId, filterDepartmentId]);

  return (
    <div className="min-h-screen bg-canvas text-primary flex flex-col">
      <Navbar />

      <main id="main-content" tabIndex={-1} className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Top Header */}
        <header className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-hairline pb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center border border-primary/20">
                <CalendarIcon className="w-5 h-5" aria-hidden="true" />
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-primary">
                Academic Calendar & Exam Timetable
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-secondary mt-1">
              Manage academic terms, holidays, alternating Saturdays, teaching compliance, and exam schedules without altering your base timetable unless requested.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowEventModal(true)}
              disabled={!selectedYear}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-2 hover:opacity-90 disabled:opacity-40 transition-opacity"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Event
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSuggestModal(true);
                handleFetchSuggestions(selectedPack);
              }}
              disabled={!selectedYear}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-hairline bg-surface text-xs font-semibold text-primary hover:bg-elevated flex items-center gap-2 disabled:opacity-40"
            >
              <Sparkles className="w-4 h-4 text-amber-500" aria-hidden="true" />
              Suggest Holidays
            </button>
            <button
              type="button"
              onClick={() => setShowImportModal(true)}
              disabled={!selectedYear}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-hairline bg-surface text-xs font-semibold text-primary hover:bg-elevated flex items-center gap-2 disabled:opacity-40"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              Import CSV / ICS
            </button>
            {selectedYear && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    downloadProtectedBinaryApi(
                      `/api/v1/exports/calendar/pdf?${exportQuerySuffix}`,
                      `calendar_${selectedYear.name}.pdf`
                    ).catch((err) => setErrorBanner(err.message))
                  }
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-hairline bg-surface text-xs font-mono font-semibold text-primary hover:bg-elevated flex items-center gap-1.5"
                  aria-label="Export Academic Calendar as PDF"
                >
                  <FileText className="w-4 h-4" aria-hidden="true" />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadProtectedBinaryApi(
                      `/api/v1/exports/calendar/xlsx?${exportQuerySuffix}`,
                      `calendar_${selectedYear.name}.xlsx`
                    ).catch((err) => setErrorBanner(err.message))
                  }
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-hairline bg-surface text-xs font-mono font-semibold text-primary hover:bg-elevated flex items-center gap-1.5"
                  aria-label="Export Academic Calendar as Excel"
                >
                  <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                  XLSX
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadProtectedBinaryApi(
                      `/api/v1/exports/calendar/ics?${exportQuerySuffix}`,
                      `calendar_${selectedYear.name}.ics`
                    ).catch((err) => setErrorBanner(err.message))
                  }
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-hairline bg-surface text-xs font-mono font-semibold text-primary hover:bg-elevated flex items-center gap-1.5"
                  aria-label="Export Academic Calendar as ICS"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  ICS
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Feedback Banners */}
        {errorBanner && (
          <div
            role="alert"
            className="p-3.5 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3 text-xs font-medium"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              aria-label="Dismiss error"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-rose-500/20"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {toastMsg && (
          <div
            role="status"
            className="p-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 flex items-center gap-2 text-xs font-semibold"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{toastMsg}</span>
          </div>
        )}

        {/* Academic Year, Term & Scope Filter Controls */}
        <section
          aria-label="Calendar Year and Scope Filters"
          className="rounded-xl border border-hairline bg-surface p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="cal-year-select" className="text-xs font-semibold text-secondary">
                Academic Year
              </label>
              <button
                type="button"
                onClick={() => setShowYearModal(true)}
                className="text-xs font-semibold text-primary hover:underline px-1.5 py-1"
              >
                + New Year
              </button>
            </div>
            <div className="flex gap-1.5">
              <select
                id="cal-year-select"
                value={selectedYear?._id || ''}
                onChange={(e) => {
                  setSelectedYearId(e.target.value);
                  setSelectedTermId('');
                }}
                className="flex-1 min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-medium text-primary"
              >
                {years.length === 0 && <option value="">No academic years</option>}
                {years.map((y) => (
                  <option key={y._id} value={y._id}>
                    {y.name} ({y.status})
                  </option>
                ))}
              </select>
              {selectedYear && selectedYear.status !== 'ACTIVE' && (
                <button
                  type="button"
                  onClick={() =>
                    activateAcademicYearApi(selectedYear._id)
                      .then(() => loadBootstrap())
                      .then(() => showToast(`${selectedYear.name} set as ACTIVE`))
                      .catch((e) => setErrorBanner(e.message))
                  }
                  className="min-h-[44px] px-2.5 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-primary hover:bg-surface"
                  title="Activate this academic year"
                >
                  Activate
                </button>
              )}
              {selectedYear && selectedYear.status !== 'ACTIVE' && (
                <button
                  type="button"
                  aria-label="Delete draft academic year"
                  onClick={() =>
                    deleteAcademicYearApi(selectedYear._id)
                      .then(() => {
                        setSelectedYearId('');
                        return loadBootstrap();
                      })
                      .catch((e) => setErrorBanner(e.message))
                  }
                  className="min-h-[44px] min-w-[44px] rounded-lg border border-hairline bg-elevated text-rose-600 flex items-center justify-center hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="cal-term-select" className="text-xs font-semibold text-secondary">
                Semester / Term
              </label>
              <button
                type="button"
                disabled={!selectedYear}
                onClick={() => setShowTermModal(true)}
                className="text-xs font-semibold text-primary hover:underline px-1.5 py-1 disabled:opacity-40"
              >
                + Add Term
              </button>
            </div>
            <div className="flex gap-1.5">
              <select
                id="cal-term-select"
                value={selectedTermId}
                onChange={(e) => setSelectedTermId(e.target.value)}
                className="flex-1 min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-medium text-primary"
              >
                <option value="">Full Academic Year</option>
                {terms.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({t.startDateKey} to {t.endDateKey})
                  </option>
                ))}
              </select>
              {selectedTerm && (
                <button
                  type="button"
                  aria-label="Delete selected term"
                  onClick={() =>
                    deleteTermApi(selectedTerm._id)
                      .then(() => {
                        setSelectedTermId('');
                        return loadYearDetails();
                      })
                      .catch((e) => setErrorBanner(e.message))
                  }
                  className="min-h-[44px] min-w-[44px] rounded-lg border border-hairline bg-elevated text-rose-600 flex items-center justify-center hover:bg-rose-500/10"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="cal-dept-filter" className="block text-xs font-semibold text-secondary py-1">
              Department Filter
            </label>
            <select
              id="cal-dept-filter"
              value={filterDepartmentId}
              onChange={(e) => setFilterDepartmentId(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-medium text-primary"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.code}: {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="cal-cohort-filter" className="block text-xs font-semibold text-secondary py-1">
              Class / Cohort Filter
            </label>
            <select
              id="cal-cohort-filter"
              value={filterCohortId}
              onChange={(e) => setFilterCohortId(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-medium text-primary"
            >
              <option value="">All Classes</option>
              {cohorts.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.code}: {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="cal-educator-filter" className="block text-xs font-semibold text-secondary py-1">
              Faculty Filter
            </label>
            <select
              id="cal-educator-filter"
              value={filterEducatorId}
              onChange={(e) => setFilterEducatorId(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-medium text-primary"
            >
              <option value="">All Faculty</option>
              {educators.map((ed) => (
                <option key={ed._id} value={ed._id}>
                  {ed.name} ({ed.employeeCode})
                </option>
              ))}
            </select>
          </div>
        </section>

        {/* Empty State if no Academic Year exists yet */}
        {!loading && years.length === 0 ? (
          <div className="rounded-xl border border-dashed border-hairline bg-surface p-10 text-center space-y-4">
            <CalendarCheck className="w-10 h-10 mx-auto text-muted" aria-hidden="true" />
            <div className="space-y-1 max-w-md mx-auto">
              <h2 className="text-lg font-bold text-primary">Create Your First Academic Year</h2>
              <p className="text-xs sm:text-sm text-secondary">
                Define academic year dates, holidays, half-day or 2nd &amp; 4th Saturday off policies, and exam timetables to track live teaching compliance.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowYearModal(true)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-semibold inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              Create Academic Year
            </button>
          </div>
        ) : (
          <>
            {/* Navigation Tabs */}
            <nav
              role="tablist"
              aria-label="Academic calendar views"
              className="flex flex-wrap items-center gap-2 border-b border-hairline pb-3"
            >
              {(
                [
                  { id: 'year', label: 'Year Overview', icon: CalendarIcon },
                  { id: 'week', label: 'Week Timetable', icon: BookOpen },
                  { id: 'compliance', label: 'Teaching Compliance', icon: CheckCircle2 },
                  { id: 'exams', label: 'Exam Timetable & Datesheet', icon: GraduationCap },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(tab.id)}
                    className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors ${
                      active
                        ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                        : 'bg-surface text-secondary border-hairline hover:text-primary hover:bg-elevated'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            {/* TAB 1: YEAR OVERVIEW + DAY DRAWER */}
            {activeTab === 'year' && (
              <div className="space-y-5">
                {/* Color-blind-safe Legend */}
                <div
                  aria-label="Calendar Day Type Legend"
                  className="rounded-xl border border-hairline bg-surface p-3 flex flex-wrap items-center gap-2.5 text-xs"
                >
                  {Object.entries(BADGE_STYLE).map(([key, st]) => (
                    <span
                      key={key}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium ${st.bg} ${st.text} ${st.border}`}
                    >
                      <span className="font-mono font-bold">{st.code}</span>
                      <span>{st.label}</span>
                    </span>
                  ))}
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  {/* 12-Month Grid */}
                  <div className="xl:col-span-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {monthsData.map((month) => (
                      <section
                        key={month.ym}
                        aria-label={month.label}
                        className="rounded-xl border border-hairline bg-surface p-3.5 space-y-2.5"
                      >
                        <h2 className="text-xs font-bold text-primary tracking-tight flex items-center justify-between">
                          <span>{month.label}</span>
                          <span className="font-mono text-[11px] text-muted">
                            {month.days.filter((d) => d.isWorkingDay).length} work days
                          </span>
                        </h2>

                        <div className="grid grid-cols-7 gap-1 text-center">
                          {WEEKDAY_SHORT.map((wd) => (
                            <span key={wd} className="text-[10px] font-mono text-muted pb-1">
                              {wd[0]}
                            </span>
                          ))}

                          {Array.from({ length: month.offset }).map((_, i) => (
                            <span key={`empty-${i}`} aria-hidden="true" />
                          ))}

                          {month.days.map((day) => {
                            const style = BADGE_STYLE[day.classification] || BADGE_STYLE.WORKING_FULL;
                            const isSelected = selectedDateKey === day.dateKey;
                            const dayNum = Number(day.dateKey.slice(8, 10));
                            return (
                              <button
                                key={day.dateKey}
                                type="button"
                                onClick={() => {
                                  setSelectedDateKey(day.dateKey);
                                  setWeekStartKey(getMondayOfDateKey(day.dateKey));
                                }}
                                aria-label={`${day.dateKey} ${WEEKDAY_LABELS[day.isoWeekday]}: ${style.label}${day.events?.length ? `, ${day.events.map((e: any) => e.title).join(', ')}` : ''}`}
                                aria-pressed={isSelected}
                                className={`min-h-[38px] min-w-[34px] rounded-lg border text-[11px] flex flex-col items-center justify-center leading-tight transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${style.bg} ${style.text} ${style.border} ${
                                  isSelected ? 'ring-2 ring-primary font-bold scale-[1.03]' : 'hover:opacity-85'
                                }`}
                              >
                                <span className="font-mono">{dayNum}</span>
                                <span className="text-[9px] font-mono font-bold opacity-85">
                                  {style.code}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    ))}
                  </div>

                  {/* Sticky Day Inspector Drawer */}
                  <aside
                    aria-label="Selected Day Details"
                    className="xl:col-span-4 rounded-xl border border-hairline bg-surface p-4 sm:p-5 space-y-4 xl:sticky xl:top-20"
                  >
                    {selectedDay ? (
                      <>
                        <div className="flex items-start justify-between gap-2 border-b border-hairline pb-3">
                          <div>
                            <p className="text-xs font-mono text-muted">
                              {WEEKDAY_LABELS[selectedDay.isoWeekday]}
                              {selectedDay.dayOrderIndex ? ` | Day Order ${selectedDay.dayOrderIndex}` : ''}
                            </p>
                            <h2 className="text-base font-bold text-primary font-mono">
                              {selectedDay.dateKey}
                            </h2>
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${
                              (BADGE_STYLE[selectedDay.classification] || BADGE_STYLE.WORKING_FULL).bg
                            } ${(BADGE_STYLE[selectedDay.classification] || BADGE_STYLE.WORKING_FULL).text} ${
                              (BADGE_STYLE[selectedDay.classification] || BADGE_STYLE.WORKING_FULL).border
                            }`}
                          >
                            {BADGE_STYLE[selectedDay.classification]?.label || selectedDay.classification}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                          <div className="p-2.5 rounded-lg bg-elevated border border-hairline">
                            <span className="text-muted block text-[10px]">Teaching Weight</span>
                            <span className="font-bold text-primary">{selectedDay.teachingWeight} day</span>
                          </div>
                          <div className="p-2.5 rounded-lg bg-elevated border border-hairline">
                            <span className="text-muted block text-[10px]">Max Periods</span>
                            <span className="font-bold text-primary">
                              {selectedDay.isWorkingDay ? `${selectedDay.maxSlotCount} slots` : '0 (Suspended)'}
                            </span>
                          </div>
                        </div>

                        {/* Quick Actions */}
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEventForm((prev) => ({
                                ...prev,
                                startDateKey: selectedDay.dateKey,
                                endDateKey: selectedDay.dateKey,
                                type: 'HOLIDAY',
                              }));
                              setShowEventModal(true);
                            }}
                            className="min-h-[44px] flex-1 px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs font-semibold text-primary hover:bg-surface"
                          >
                            + Mark Event / Holiday
                          </button>
                          {!selectedDay.isWorkingDay && (
                            <button
                              type="button"
                              onClick={() => handleQuickCompensatory(selectedDay.dateKey, 1)}
                              className="min-h-[44px] flex-1 px-3 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700"
                            >
                              Run Monday Classes Here
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setWeekStartKey(getMondayOfDateKey(selectedDay.dateKey));
                              setActiveTab('week');
                            }}
                            className="min-h-[44px] w-full px-3 py-2 rounded-lg border border-primary/30 text-xs font-semibold text-primary hover:bg-primary/5"
                          >
                            Open Week Timetable Drill-Down
                          </button>
                        </div>

                        {/* Events on Date */}
                        <div className="space-y-2">
                          <h3 className="text-xs font-bold text-secondary uppercase tracking-wider">
                            Calendar Events ({selectedDay.events?.length || 0})
                          </h3>
                          {selectedDay.events?.length === 0 ? (
                            <p className="text-xs text-muted">No special events on this date.</p>
                          ) : (
                            <ul className="space-y-1.5">
                              {selectedDay.events.map((ev: any) => (
                                <li
                                  key={ev.id}
                                  className="p-2.5 rounded-lg border border-hairline bg-elevated/60 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div>
                                    <p className="font-semibold text-primary">{ev.title}</p>
                                    <p className="text-[11px] font-mono text-muted">
                                      {ev.type} | Scope: {ev.scope}
                                      {ev.isLunarTentative ? ' | Lunar Tentative' : ''}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    aria-label={`Delete event ${ev.title}`}
                                    onClick={() => handleDeleteEvent(ev.id)}
                                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-500/10"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>

                        {/* Exam Sessions */}
                        {selectedDay.examSessions?.length > 0 && (
                          <div className="space-y-2">
                            <h3 className="text-xs font-bold text-indigo-700 dark:text-indigo-300 uppercase tracking-wider">
                              Scheduled Exams ({selectedDay.examSessions.length})
                            </h3>
                            <ul className="space-y-1.5">
                              {selectedDay.examSessions.map((ex: any) => (
                                <li
                                  key={ex.entryId}
                                  className="p-2.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-xs"
                                >
                                  <p className="font-semibold text-primary">
                                    {ex.courseCode}: {ex.courseName}
                                  </p>
                                  <p className="font-mono text-[11px] text-secondary">
                                    {ex.startTime} - {ex.endTime} | Cohorts: {ex.cohortCodes?.join(', ')} | Halls: {ex.venueCodes?.join(', ') || 'TBA'}
                                  </p>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Active & Cancelled Classes */}
                        <div className="space-y-2">
                          <h3 className="text-xs font-bold text-secondary uppercase tracking-wider">
                            Scheduled Classes ({selectedDay.sessions?.length || 0})
                          </h3>
                          {selectedDay.sessions?.length === 0 ? (
                            <p className="text-xs text-muted">No classes running on this date.</p>
                          ) : (
                            <ul className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                              {selectedDay.sessions.map((s: any) => {
                                const isSub =
                                  s.status === 'SUBSTITUTED' ||
                                  s.coverageStatus === 'COVERED_BY_SUBSTITUTE' ||
                                  s.coverageStatus === 'SUBSTITUTING';
                                return (
                                  <li
                                    key={s.id}
                                    className="p-2 rounded-lg border border-hairline bg-elevated/40 text-xs flex justify-between gap-2"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <p className="font-semibold text-primary">
                                          {s.courseCode} ({s.cohortCode})
                                        </p>
                                        {isSub && (
                                          <span className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                            <RefreshCw className="w-2.5 h-2.5" aria-hidden="true" />
                                            Substituted
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-muted">
                                        {s.educatorName} | Room {s.venueCode}
                                      </p>
                                    </div>
                                    <span className="font-mono text-[11px] text-secondary shrink-0">
                                      {computeSlotTiming(projection?.timeConfig, s.slot, s.duration)}
                                    </span>
                                  </li>
                                );
                              })}
                            </ul>
                          )}

                          {selectedDay.cancelledSessions?.length > 0 && (() => {
                            const covered = selectedDay.cancelledSessions.filter(
                              (c: any) => c.coverageStatus === 'COVERED_BY_SUBSTITUTE'
                            );
                            const uncovered = selectedDay.cancelledSessions.filter(
                              (c: any) => c.coverageStatus === 'ON_LEAVE_UNCOVERED'
                            );
                            const suspended = selectedDay.cancelledSessions.filter(
                              (c: any) =>
                                c.coverageStatus !== 'COVERED_BY_SUBSTITUTE' &&
                                c.coverageStatus !== 'ON_LEAVE_UNCOVERED'
                            );
                            return (
                              <div className="space-y-1 text-[11px] font-medium">
                                {covered.length > 0 && (
                                  <p className="text-emerald-700 dark:text-emerald-300">
                                    {covered.length} class(es) covered by substitute (
                                    {covered
                                      .map((c: any) => c.substituteEducatorName || 'Substitute')
                                      .join(', ')}
                                    ).
                                  </p>
                                )}
                                {uncovered.length > 0 && (
                                  <p className="text-amber-700 dark:text-amber-300">
                                    {uncovered.length} class(es) on approved leave (awaiting substitute).
                                  </p>
                                )}
                                {suspended.length > 0 && (
                                  <p className="text-rose-600 dark:text-rose-400">
                                    {suspended.length} regular class(es) suspended / clipped on this date.
                                  </p>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-muted">Click any date on the calendar to inspect classes and events.</p>
                    )}
                  </aside>
                </div>

                {/* All Events Filterable Table */}
                <section className="rounded-xl border border-hairline bg-surface p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-primary">
                      Events Ledger ({events.length})
                    </h2>
                    <select
                      aria-label="Filter events by type"
                      value={filterEventType}
                      onChange={(e) => setFilterEventType(e.target.value)}
                      className="min-h-[44px] px-3 py-1.5 rounded-lg border border-hairline bg-elevated text-xs text-primary"
                    >
                      <option value="">All Event Types</option>
                      <option value="HOLIDAY">Holiday</option>
                      <option value="RESTRICTED_HOLIDAY">Restricted Holiday</option>
                      <option value="EXAM">Examination</option>
                      <option value="VACATION">Vacation</option>
                      <option value="INSTITUTE_EVENT">Institute Event</option>
                      <option value="COMPENSATORY_DAY">Compensatory Day</option>
                    </select>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-hairline text-muted font-mono">
                          <th className="py-2 pr-3">Dates</th>
                          <th className="py-2 pr-3">Title</th>
                          <th className="py-2 pr-3">Type</th>
                          <th className="py-2 pr-3">Scope</th>
                          <th className="py-2 pr-3">Impact</th>
                          <th className="py-2 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline/70">
                        {events
                          .filter((e) => !filterEventType || e.type === filterEventType)
                          .map((ev) => (
                            <tr key={ev._id} className="hover:bg-elevated/30">
                              <td className="py-2 pr-3 font-mono whitespace-nowrap">
                                {ev.startDateKey === ev.endDateKey
                                  ? ev.startDateKey
                                  : `${ev.startDateKey} to ${ev.endDateKey}`}
                              </td>
                              <td className="py-2 pr-3 font-semibold text-primary">
                                {ev.title}
                                {ev.isLunarTentative && (
                                  <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                    Lunar Tentative
                                  </span>
                                )}
                              </td>
                              <td className="py-2 pr-3 font-mono">{ev.type}</td>
                              <td className="py-2 pr-3 font-mono">{ev.scope}</td>
                              <td className="py-2 pr-3">
                                {ev.affectsTeaching === false ? 'Informational' : 'Updates Teaching'}
                              </td>
                              <td className="py-2 text-right">
                                <button
                                  type="button"
                                  aria-label={`Remove ${ev.title}`}
                                  onClick={() => handleDeleteEvent(ev._id)}
                                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-rose-600 hover:bg-rose-500/10"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}

            {/* TAB 2: WEEK DATED TIMETABLE DRILL-DOWN */}
            {activeTab === 'week' && (
              <section className="rounded-xl border border-hairline bg-surface p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-primary">
                      Dated Weekly Timetable ({weekStartKey} to {addDaysKey(weekStartKey, 6)})
                    </h2>
                    <p className="text-xs text-muted">
                      Reflects live holidays, 2nd/4th Saturday offs, half-day slot caps, compensatory substitutions, Day-Orders, and published exams.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-xl border border-hairline bg-elevated p-0.5">
                      <button
                        type="button"
                        onClick={() => setWeekDisplayMode('CARDS')}
                        className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-lg text-xs font-semibold ${
                          weekDisplayMode === 'CARDS'
                            ? 'bg-canvas text-primary shadow-xs'
                            : 'text-secondary'
                        }`}
                      >
                        Dated Cards
                      </button>
                      <button
                        type="button"
                        onClick={() => setWeekDisplayMode('GRID')}
                        className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-lg text-xs font-semibold ${
                          weekDisplayMode === 'GRID'
                            ? 'bg-canvas text-primary shadow-xs'
                            : 'text-secondary'
                        }`}
                      >
                        Timetable Grid
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWeekStartKey(addDaysKey(weekStartKey, -7))}
                      aria-label="Previous week"
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-hairline bg-elevated flex items-center justify-center hover:bg-surface"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <input
                      type="date"
                      aria-label="Jump to week containing date"
                      value={weekStartKey}
                      onChange={(e) => {
                        if (e.target.value) setWeekStartKey(getMondayOfDateKey(e.target.value));
                      }}
                      className="min-h-[44px] px-3 py-1.5 rounded-xl border border-hairline bg-elevated font-mono text-xs text-primary"
                    />
                    <button
                      type="button"
                      onClick={() => setWeekStartKey(addDaysKey(weekStartKey, 7))}
                      aria-label="Next week"
                      className="min-h-[44px] min-w-[44px] rounded-xl border border-hairline bg-elevated flex items-center justify-center hover:bg-surface"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {weekDisplayMode === 'GRID' ? (
                  (() => {
                    const mappedCohorts: Cohort[] = cohorts.map((c: any) => ({
                      id: c._id || c.id,
                      code: c.code,
                      name: c.name,
                      department: c.departmentId?.name || c.department || 'General',
                      semester: c.semester ?? 1,
                      academicYear: String(c.academicYear ?? '1'),
                      studentCount: c.headcount ?? 60,
                      advisor: c.departmentId?.name ? `${c.departmentId.name} Faculty` : 'Department Coordinator',
                      roomAnchor: venues[0]?.code || 'Campus Grid',
                    }));
                    const activeCohortObj: Cohort =
                      mappedCohorts.find((c) => c.id === filterCohortId) ||
                      mappedCohorts[0] || {
                        id: 'all',
                        code: 'CAMPUS',
                        name: 'Campus Weekly View',
                        department: 'All',
                        semester: 1,
                        academicYear: '1',
                        studentCount: 60,
                        advisor: 'Department Coordinator',
                        roomAnchor: venues[0]?.code || 'Campus Grid',
                      };
                    const gridSessions: Session[] = weekDays.flatMap((d) =>
                      (d.sessions || []).map((s: any) => ({
                        id: s.id,
                        courseCode: s.courseCode || 'CRS',
                        courseName: s.courseName || 'Course',
                        educatorId: s.educatorId,
                        educatorName: s.educatorName || 'Faculty',
                        venueId: s.venueCode || s.venueId || 'RM',
                        venueName: s.venueName || s.venueCode || 'Room',
                        cohortId: s.cohortId,
                        cohortName: s.cohortName || s.cohortCode || '',
                        day: d.isoWeekday,
                        startSlot: s.slot ?? 0,
                        duration: s.duration ?? 1,
                        sessionType: s.sessionType || 'LECTURE',
                        isSubstituted:
                          s.status === 'SUBSTITUTED' ||
                          s.coverageStatus === 'COVERED_BY_SUBSTITUTE' ||
                          s.coverageStatus === 'SUBSTITUTING',
                        coverageStatus: s.coverageStatus,
                      }))
                    );
                    const baseDays: number[] = Array.isArray(projection?.timeConfig?.days)
                      ? [...projection.timeConfig.days]
                      : [1, 2, 3, 4, 5];
                    const activeWeekDays = Array.from(
                      new Set([
                        ...baseDays,
                        ...weekDays
                          .filter((wd) => (wd.sessions?.length || 0) > 0 || wd.isCompensatory)
                          .map((wd) => wd.isoWeekday),
                      ])
                    ).sort((a, b) => a - b);
                    const effectiveGridTimeConfig = projection?.timeConfig
                      ? { ...projection.timeConfig, days: activeWeekDays }
                      : undefined;
                    const emptyAudit: ConflictAuditReport = {
                      hasClash: false,
                      violations: [],
                      evaluatedAt: new Date().toISOString(),
                    };
                    return (
                      <TimetableGrid
                        perspective={filterEducatorId ? 'EDUCATOR' : 'COHORT'}
                        activeCohort={activeCohortObj}
                        cohorts={mappedCohorts.length ? mappedCohorts : [activeCohortObj]}
                        sessions={gridSessions}
                        auditReport={emptyAudit}
                        timeConfig={effectiveGridTimeConfig}
                        allEducators={educators.map((e: any) => ({
                          id: e._id || e.id,
                          name: e.name,
                          employeeCode: e.employeeCode,
                        }))}
                        allVenues={venues.map((v: any) => ({
                          id: v._id || v.id,
                          name: v.name,
                          code: v.code,
                          capacity: v.capacity,
                        }))}
                      />
                    );
                  })()
                ) : (
                <div className="overflow-x-auto pb-2">
                  <div className="min-w-[820px] grid grid-cols-7 gap-2.5">
                    {weekDays.map((day, idx) => {
                      const style =
                        BADGE_STYLE[day.classification] || BADGE_STYLE.WEEKLY_OFF;
                      return (
                        <div
                          key={day.dateKey}
                          className="rounded-xl border border-hairline bg-elevated/30 flex flex-col min-h-[260px]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDateKey(day.dateKey);
                              setActiveTab('year');
                            }}
                            className={`p-2.5 border-b border-hairline text-left rounded-t-xl ${style.bg} ${style.text}`}
                          >
                            <div className="flex items-center justify-between text-[11px] font-mono font-bold">
                              <span>{WEEKDAY_SHORT[idx]}</span>
                              <span>{style.code}</span>
                            </div>
                            <div className="font-mono text-xs font-bold mt-0.5">
                              {day.dateKey}
                            </div>
                            <div className="text-[10px] truncate mt-0.5">
                              {day.dayOrderIndex ? `Day Order ${day.dayOrderIndex} | ` : ''}
                              {day.effectiveTemplateDay &&
                              day.isCompensatory
                                ? `Runs ${WEEKDAY_SHORT[day.effectiveTemplateDay - 1]}`
                                : style.label}
                            </div>
                          </button>

                          <div className="p-2 space-y-2 flex-1">
                            {day.events?.map((ev: any) => (
                              <div
                                key={ev.id}
                                className="p-1.5 rounded-md bg-surface border border-hairline text-[11px] font-medium text-primary"
                              >
                                {ev.title}
                              </div>
                            ))}

                            {day.examSessions?.map((ex: any) => (
                              <div
                                key={ex.entryId}
                                className="p-2 rounded-lg bg-indigo-500/15 border border-indigo-500/35 text-[11px]"
                              >
                                <p className="font-bold text-indigo-900 dark:text-indigo-200">
                                  EXAM: {ex.courseCode}
                                </p>
                                <p className="font-mono text-[10px] text-secondary">
                                  {ex.startTime}-{ex.endTime} ({ex.venueCodes?.join(',') || 'Hall'})
                                </p>
                              </div>
                            ))}

                            {day.sessions?.length > 0 ? (
                              day.sessions.map((s: any) => {
                                const isSub =
                                  s.status === 'SUBSTITUTED' ||
                                  s.coverageStatus === 'COVERED_BY_SUBSTITUTE' ||
                                  s.coverageStatus === 'SUBSTITUTING';
                                return (
                                  <div
                                    key={s.id}
                                    className="p-2 rounded-lg bg-surface border border-hairline text-[11px] space-y-0.5"
                                  >
                                    <div className="flex items-center justify-between font-mono text-[10px] text-muted">
                                      <span>{computeSlotTiming(projection?.timeConfig, s.slot, s.duration)}</span>
                                      <span>{s.venueCode}</span>
                                    </div>
                                    <div className="flex items-center justify-between gap-1">
                                      <p className="font-bold text-primary truncate">
                                        {s.courseCode} ({s.cohortCode})
                                      </p>
                                      {isSub && (
                                        <span className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 shrink-0">
                                          <RefreshCw className="w-2.5 h-2.5" aria-hidden="true" />
                                          Substituted
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[10px] text-secondary truncate">
                                      {s.educatorName}
                                    </p>
                                  </div>
                                );
                              })
                            ) : (
                              !day.examSessions?.length && (
                                <div className="space-y-1.5">
                                  {day.cancelledSessions?.length ? (
                                    day.cancelledSessions.map((c: any) => {
                                      const isCovered = c.coverageStatus === 'COVERED_BY_SUBSTITUTE';
                                      const isUncovered = c.coverageStatus === 'ON_LEAVE_UNCOVERED';
                                      return (
                                        <div
                                          key={c.id}
                                          className={`p-2 rounded-lg border text-[10px] space-y-0.5 ${
                                            isCovered
                                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                                              : isUncovered
                                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
                                              : 'bg-surface border-hairline text-muted'
                                          }`}
                                        >
                                          <div className="flex items-center justify-between gap-1 font-bold">
                                            <span className="truncate">
                                              {c.courseCode} ({c.cohortCode})
                                            </span>
                                            <span className="shrink-0 font-mono text-[9px] uppercase">
                                              {isCovered ? 'Covered' : isUncovered ? 'On Leave' : 'Cancelled'}
                                            </span>
                                          </div>
                                          <p className="truncate">
                                            {isCovered
                                              ? `Covered by ${c.substituteEducatorName || 'Substitute'}`
                                              : isUncovered
                                              ? 'On leave (awaiting sub)'
                                              : c.cancellationReason || 'Class suspended'}
                                          </p>
                                        </div>
                                      );
                                    })
                                  ) : (
                                    <p className="text-[11px] text-muted italic p-1">
                                      No classes
                                    </p>
                                  )}
                                </div>
                              )
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                )}
              </section>
            )}

            {/* TAB 3: TEACHING COMPLIANCE & COMPENSATORY MAKE-UP */}
            {activeTab === 'compliance' && compliance && (
              <div className="space-y-6">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="text-xs text-muted">Effective Teaching Days</p>
                    <p className="text-2xl font-bold font-mono text-primary mt-1">
                      {compliance.dayCounts.effectiveTeachingDays}{' '}
                      <span className="text-xs font-normal text-muted">
                        / {compliance.dayCounts.minTeachingDaysRequired} req
                      </span>
                    </p>
                    <p className="text-[11px] text-secondary mt-1">
                      Half-day weight: {compliance.halfDayTeachingWeight}x
                    </p>
                  </div>

                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="text-xs text-muted">Compliance Status</p>
                    <p
                      className={`text-lg font-bold mt-1 ${
                        compliance.dayCounts.compliant
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {compliance.dayCounts.compliant
                        ? 'Compliant'
                        : `Shortfall: ${compliance.dayCounts.shortfallDays} days`}
                    </p>
                    <p className="text-[11px] font-mono text-muted mt-1">
                      Full: {compliance.dayCounts.fullWorkingDays} | Half: {compliance.dayCounts.halfWorkingDays}
                    </p>
                  </div>

                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="text-xs text-muted">Holidays &amp; Exams</p>
                    <p className="text-2xl font-bold font-mono text-primary mt-1">
                      {compliance.dayCounts.holidayDays + compliance.dayCounts.vacationDays}{' '}
                      <span className="text-xs font-normal text-muted">
                        hols | {compliance.dayCounts.examDays} exam
                      </span>
                    </p>
                    <p className="text-[11px] font-mono text-muted mt-1">
                      Alt-Sat Off: {compliance.dayCounts.alternatingOffDays}
                    </p>
                  </div>

                  <div className="rounded-xl border border-hairline bg-surface p-4">
                    <p className="text-xs text-muted">Compensatory Added</p>
                    <p className="text-2xl font-bold font-mono text-teal-700 dark:text-teal-300 mt-1">
                      {compliance.dayCounts.compensatoryDays} days
                    </p>
                    <button
                      type="button"
                      onClick={() => (window.location.href = '/app')}
                      className="mt-1 text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      Re-optimize Base Timetable
                    </button>
                  </div>
                </div>

                {/* Compensatory Make-up Suggestions */}
                <section className="rounded-xl border border-hairline bg-surface p-4 sm:p-5 space-y-3">
                  <div>
                    <h2 className="text-sm font-bold text-primary">
                      Suggested Compensatory Make-Up Days
                    </h2>
                    <p className="text-xs text-muted">
                      Ranked alternating off Saturdays and non-working days available to recover hours lost to holidays.
                    </p>
                  </div>

                  {compliance.compensatorySuggestions?.length === 0 ? (
                    <p className="text-xs text-muted">No unused candidate dates available in this range.</p>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {compliance.compensatorySuggestions.map((cand: any) => (
                        <div
                          key={cand.dateKey}
                          className="p-3 rounded-xl border border-hairline bg-elevated/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div>
                            <p className="font-mono text-xs font-bold text-primary">
                              {cand.dateKey} ({WEEKDAY_LABELS[cand.isoWeekday]})
                            </p>
                            <p className="text-xs text-secondary mt-0.5">{cand.reason}</p>
                            <p className="text-[11px] font-mono text-muted mt-0.5">
                              Est. +{cand.estimatedRecoveredSessions} sessions
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleQuickCompensatory(cand.dateKey, cand.suggestedFollowDayOfWeek)
                            }
                            className="min-h-[44px] px-3.5 py-2 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 shrink-0"
                          >
                            Apply {WEEKDAY_SHORT[cand.suggestedFollowDayOfWeek - 1]} Schedule
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Cohort & Course Hours Breakdown */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  <section className="rounded-xl border border-hairline bg-surface p-4 space-y-3 overflow-x-auto">
                    <h2 className="text-sm font-bold text-primary">Hours by Class / Cohort</h2>
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-hairline text-muted font-mono">
                          <th className="py-2 pr-2">Cohort</th>
                          <th className="py-2 pr-2">Required</th>
                          <th className="py-2 pr-2">Projected</th>
                          <th className="py-2 pr-2">Lost</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline/70">
                        {compliance.cohorts?.map((row: any) => (
                          <tr key={row.cohortId}>
                            <td className="py-2 pr-2 font-semibold">{row.cohortCode}</td>
                            <td className="py-2 pr-2 font-mono">{row.requiredHours}h</td>
                            <td className="py-2 pr-2 font-mono">{row.scheduledHours}h</td>
                            <td className="py-2 pr-2 font-mono text-rose-600">{row.lostHours}h</td>
                            <td className="py-2 font-mono">
                              {row.compliant ? 'OK' : `-${row.shortfallHours}h`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>

                  <section className="rounded-xl border border-hairline bg-surface p-4 space-y-3 overflow-x-auto">
                    <h2 className="text-sm font-bold text-primary">Hours by Subject / Course</h2>
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-hairline text-muted font-mono">
                          <th className="py-2 pr-2">Subject</th>
                          <th className="py-2 pr-2">Required</th>
                          <th className="py-2 pr-2">Projected</th>
                          <th className="py-2 pr-2">Lost</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-hairline/70">
                        {compliance.courses?.map((row: any) => (
                          <tr key={row.courseId}>
                            <td className="py-2 pr-2 font-semibold">{row.courseCode}</td>
                            <td className="py-2 pr-2 font-mono">{row.requiredHours}h</td>
                            <td className="py-2 pr-2 font-mono">{row.projectedHours}h</td>
                            <td className="py-2 pr-2 font-mono text-rose-600">{row.lostHours}h</td>
                            <td className="py-2 font-mono">
                              {row.compliant ? 'OK' : `-${row.shortfallHours}h`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                </div>
              </div>
            )}

            {/* TAB 4: EXAM TIMETABLE & DATESHEET */}
            {activeTab === 'exams' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-hairline bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-primary">
                      Examination Datesheets ({examTimetables.length})
                    </h2>
                    <p className="text-xs text-muted">
                      Auto-arrange clash-free exam schedules, suspend conflicting regular classes automatically on publish, and export datesheets.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowExamModal(true)}
                    disabled={!selectedYear}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-semibold flex items-center gap-2 shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    New Exam Timetable
                  </button>
                </div>

                {examTimetables.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-hairline bg-surface p-8 text-center text-xs text-muted">
                    No exam timetables created for this academic year yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-4 space-y-2.5">
                      {examTimetables.map((ex) => (
                        <div
                          key={ex._id}
                          className={`rounded-xl border p-3.5 space-y-2 transition-colors ${
                            activeExamDoc?._id === ex._id
                              ? 'border-primary bg-primary/5'
                              : 'border-hairline bg-surface'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedExamId(ex._id)}
                            className="w-full text-left"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-bold text-primary">{ex.name}</span>
                              <span
                                className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                                  ex.status === 'PUBLISHED'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                                }`}
                              >
                                {ex.status}
                              </span>
                            </div>
                            <p className="text-xs font-mono text-muted mt-1">
                              {ex.examType} | {ex.startDateKey} to {ex.endDateKey} | {ex.entries?.length || 0} papers
                            </p>
                          </button>

                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {ex.status !== 'PUBLISHED' && (
                              <button
                                type="button"
                                onClick={() => handlePublishExam(ex._id)}
                                className="min-h-[44px] flex-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                              >
                                Publish &amp; Sync Calendar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                downloadProtectedBinaryApi(
                                  `/api/v1/exports/exam-timetable/pdf?examTimetableId=${ex._id}`,
                                  `${ex.name}_datesheet.pdf`
                                ).catch((err) => setErrorBanner(err.message))
                              }
                              className="min-h-[44px] px-3 py-1.5 rounded-lg border border-hairline bg-elevated text-xs font-mono font-semibold"
                            >
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                downloadProtectedBinaryApi(
                                  `/api/v1/exports/exam-timetable/xlsx?examTimetableId=${ex._id}`,
                                  `${ex.name}_datesheet.xlsx`
                                ).catch((err) => setErrorBanner(err.message))
                              }
                              className="min-h-[44px] px-3 py-1.5 rounded-lg border border-hairline bg-elevated text-xs font-mono font-semibold"
                            >
                              XLSX
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete exam timetable ${ex.name}`}
                              onClick={() => handleDeleteExam(ex._id)}
                              className="min-h-[44px] min-w-[44px] rounded-lg border border-hairline bg-elevated text-rose-600 flex items-center justify-center hover:bg-rose-500/10"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="lg:col-span-8 rounded-xl border border-hairline bg-surface p-4 overflow-x-auto space-y-3">
                      {activeExamDoc && (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-bold text-primary">
                              {activeExamDoc.name} Papers ({activeExamDoc.entries?.length || 0})
                            </h3>
                            <p className="text-xs font-mono text-muted">
                              Regular classes: {activeExamDoc.suspendRegularClasses ? 'Suspended' : 'Running'} | Hall blackout: {activeExamDoc.blackoutVenues ? 'Yes' : 'No'}
                            </p>
                          </div>
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="border-b border-hairline text-muted font-mono">
                                <th className="py-2 pr-3">Date</th>
                                <th className="py-2 pr-3">Timing</th>
                                <th className="py-2 pr-3">Course</th>
                                <th className="py-2 pr-3">Cohorts</th>
                                <th className="py-2 pr-3">Venues</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-hairline/70">
                              {(activeExamDoc.entries || []).map((entry: any, i: number) => (
                                <tr key={entry._id || i}>
                                  <td className="py-2 pr-3 font-mono whitespace-nowrap">{entry.dateKey}</td>
                                  <td className="py-2 pr-3 font-mono whitespace-nowrap">
                                    {entry.startTime} - {entry.endTime}
                                  </td>
                                  <td className="py-2 pr-3 font-semibold">
                                    {entry.courseCode} ({entry.courseName})
                                  </td>
                                  <td className="py-2 pr-3 font-mono">
                                    {(entry.cohortIds || [])
                                      .map((id: string) => cohorts.find((c) => c._id === id)?.code || id)
                                      .join(', ')}
                                  </td>
                                  <td className="py-2 pr-3 font-mono">
                                    {(entry.venueIds || [])
                                      .map((id: string) => venues.find((v) => v._id === id)?.code || id)
                                      .join(', ') || 'TBA'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {/* MODAL: Create Academic Year */}
      {showYearModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Academic Year"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateYear}
            className="w-full max-w-md rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-primary">New Academic Year</h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowYearModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-elevated"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <label className="block">
                <span className="font-semibold text-secondary block mb-1">Academic Year Label</span>
                <input
                  required
                  value={yearForm.name}
                  onChange={(e) => setYearForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="2026-2027"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-primary"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Start Date</span>
                  <input
                    required
                    type="date"
                    value={yearForm.startDateKey}
                    onChange={(e) => setYearForm((p) => ({ ...p, startDateKey: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">End Date</span>
                  <input
                    required
                    type="date"
                    value={yearForm.endDateKey}
                    onChange={(e) => setYearForm((p) => ({ ...p, endDateKey: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
              </div>
              <label className="block">
                <span className="font-semibold text-secondary block mb-1">
                  Minimum Teaching Days Required
                </span>
                <input
                  required
                  type="number"
                  min={1}
                  max={366}
                  value={yearForm.minTeachingDays}
                  onChange={(e) =>
                    setYearForm((p) => ({ ...p, minTeachingDays: Number(e.target.value) || 180 }))
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowYearModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-hairline text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Save Academic Year
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Create Term */}
      {showTermModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Term"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateTerm}
            className="w-full max-w-md rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-primary">Add Term / Semester</h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowTermModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-elevated"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Term Name</span>
                  <input
                    required
                    value={termForm.name}
                    onChange={(e) => setTermForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-primary"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Code</span>
                  <input
                    required
                    value={termForm.code}
                    onChange={(e) => setTermForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Start Date</span>
                  <input
                    required
                    type="date"
                    value={termForm.startDateKey}
                    onChange={(e) => setTermForm((p) => ({ ...p, startDateKey: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">End Date</span>
                  <input
                    required
                    type="date"
                    value={termForm.endDateKey}
                    onChange={(e) => setTermForm((p) => ({ ...p, endDateKey: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Min Teaching Days</span>
                  <input
                    required
                    type="number"
                    min={1}
                    value={termForm.minTeachingDays}
                    onChange={(e) =>
                      setTermForm((p) => ({ ...p, minTeachingDays: Number(e.target.value) || 90 }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Min Weeks</span>
                  <input
                    required
                    type="number"
                    min={1}
                    value={termForm.minTeachingWeeks}
                    onChange={(e) =>
                      setTermForm((p) => ({ ...p, minTeachingWeeks: Number(e.target.value) || 15 }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowTermModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-hairline text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Save Term
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Add Calendar Event */}
      {showEventModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add Calendar Event"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateEvent}
            className="w-full max-w-lg rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-primary">Add Calendar Event</h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowEventModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-elevated"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <label className="block">
                <span className="font-semibold text-secondary block mb-1">Event Title</span>
                <input
                  required
                  value={eventForm.title}
                  onChange={(e) => setEventForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="e.g. Diwali Break or Make-up Monday"
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-primary"
                />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Event Type</span>
                  <select
                    value={eventForm.type}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      const autoAffectsTeaching = ![
                        'COMPENSATORY_DAY',
                        'WORKING_DAY_OVERRIDE',
                        'RESTRICTED_HOLIDAY',
                      ].includes(nextType);
                      setEventForm((p) => ({
                        ...p,
                        type: nextType,
                        affectsTeaching: autoAffectsTeaching,
                      }));
                    }}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-primary"
                  >
                    <option value="HOLIDAY">Gazetted Holiday</option>
                    <option value="RESTRICTED_HOLIDAY">Restricted Holiday (Classes Continue)</option>
                    <option value="VACATION">Vacation Break</option>
                    <option value="EXAM">Examination Window</option>
                    <option value="INSTITUTE_EVENT">Institute Event / Convocation</option>
                    <option value="COMPENSATORY_DAY">Compensatory Working Day</option>
                    <option value="WORKING_DAY_OVERRIDE">Working Day Override</option>
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Scope</span>
                  <select
                    value={eventForm.scope}
                    onChange={(e) => setEventForm((p) => ({ ...p, scope: e.target.value, scopeId: '' }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-primary"
                  >
                    <option value="INSTITUTE">Entire Institute</option>
                    <option value="DEPARTMENT">Specific Department</option>
                    <option value="COHORT">Specific Class / Cohort</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Start Date</span>
                  <input
                    required
                    type="date"
                    value={eventForm.startDateKey}
                    onChange={(e) => setEventForm((p) => ({ ...p, startDateKey: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">End Date</span>
                  <input
                    required
                    type="date"
                    value={eventForm.endDateKey}
                    onChange={(e) => setEventForm((p) => ({ ...p, endDateKey: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
              </div>

              {(eventForm.type === 'COMPENSATORY_DAY' || eventForm.type === 'WORKING_DAY_OVERRIDE') && (
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">
                    Follow Weekday Timetable Of:
                  </span>
                  <select
                    value={eventForm.followDayOfWeek}
                    onChange={(e) =>
                      setEventForm((p) => ({ ...p, followDayOfWeek: Number(e.target.value) }))
                    }
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-primary"
                  >
                    {[1, 2, 3, 4, 5, 6].map((d) => (
                      <option key={d} value={d}>
                        {WEEKDAY_LABELS[d]}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="flex items-center gap-2 min-h-[44px]">
                <input
                  type="checkbox"
                  checked={eventForm.affectsTeaching}
                  onChange={(e) =>
                    setEventForm((p) => ({ ...p, affectsTeaching: e.target.checked }))
                  }
                  className="w-4 h-4 accent-primary"
                />
                <span className="text-secondary font-medium">
                  Suspend regular timetable classes during this event
                </span>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowEventModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-hairline text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Save Event
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: Regional Holiday Suggestions */}
      {showSuggestModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Regional Holiday Suggestions"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xl max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-primary">Review Regional Holiday Suggestions</h2>
                <p className="text-xs text-muted">
                  Suggestions are never saved silently. Review and confirm dates you wish to apply.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowSuggestModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-elevated"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="Select holiday region pack"
                value={selectedPack}
                onChange={(e) => {
                  setSelectedPack(e.target.value);
                  handleFetchSuggestions(e.target.value);
                }}
                className="flex-1 min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-xs text-primary"
              >
                {packs.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 overflow-y-auto border border-hairline rounded-xl divide-y divide-hairline/70">
              {suggestionRows.map((row) => {
                const checked = selectedSuggestionKeys.has(row.key);
                return (
                  <label
                    key={row.key}
                    className={`flex items-center justify-between gap-3 p-3 text-xs cursor-pointer hover:bg-elevated/40 ${
                      row.alreadyExists ? 'opacity-50' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        disabled={row.alreadyExists}
                        checked={checked}
                        onChange={() => {
                          setSelectedSuggestionKeys((prev) => {
                            const next = new Set(prev);
                            if (next.has(row.key)) next.delete(row.key);
                            else next.add(row.key);
                            return next;
                          });
                        }}
                        className="w-4 h-4 accent-primary"
                      />
                      <div>
                        <p className="font-semibold text-primary">
                          {row.title}
                          {row.isLunarTentative && (
                            <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-800 dark:text-amber-300">
                              Tentative Lunar Date
                            </span>
                          )}
                        </p>
                        {row.description && <p className="text-[11px] text-muted">{row.description}</p>}
                      </div>
                    </div>
                    <span className="font-mono text-secondary shrink-0">
                      {row.alreadyExists ? 'Already Added' : row.startDateKey}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSuggestModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-hairline text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApplySuggestions}
                className="min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                Confirm &amp; Add Selected ({selectedSuggestionKeys.size})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Bulk Import CSV / XLSX / ICS */}
      {showImportModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Import Calendar Events"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xl max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-primary">Bulk Import Holidays &amp; Events</h2>
                <p className="text-xs text-muted">
                  Supports .csv, .xlsx, and .ics calendar feeds with validation preview before saving.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowImportModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-elevated"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="file"
              accept=".csv,.xlsx,.ics"
              aria-label="Select calendar file"
              onChange={handleImportFileChange}
              className="block w-full text-xs text-secondary file:mr-4 file:min-h-[44px] file:px-4 file:rounded-xl file:border file:border-hairline file:bg-elevated file:text-xs file:font-semibold file:text-primary"
            />

            {importBusy && <p className="text-xs text-muted">Parsing file...</p>}

            {importPreview && (
              <div className="flex-1 overflow-y-auto space-y-3">
                <p className="text-xs font-mono text-secondary">
                  Format: {importPreview.format} | Valid: {importPreview.validRows}/{importPreview.totalRows} | Duplicates: {importPreview.duplicateRows}
                </p>
                <div className="border border-hairline rounded-xl divide-y divide-hairline/70">
                  {importPreview.items.map((item: any) => (
                    <div key={item.rowNumber} className="p-2.5 text-xs flex justify-between gap-2">
                      <div>
                        <p className="font-semibold text-primary">{item.title}</p>
                        <p className="text-[11px] font-mono text-muted">
                          {item.startDateKey} to {item.endDateKey} | {item.type}
                        </p>
                        {item.error && <p className="text-[11px] text-rose-600">{item.error}</p>}
                      </div>
                      <span className="font-mono text-[11px]">
                        {!item.valid ? 'ERROR' : item.duplicateExisting ? 'DUPLICATE' : 'READY'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-hairline text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!importPreview || importPreview.validRows === 0}
                onClick={handleCommitImport}
                className="min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-40"
              >
                Commit Valid Events
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Exam Timetable Auto-Arrange / Manual */}
      {showExamModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Exam Timetable"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleCreateOrAutoExam}
            className="w-full max-w-xl rounded-2xl border border-hairline bg-surface p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-primary">Create Exam Timetable</h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowExamModal(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg hover:bg-elevated"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['AUTO', 'MANUAL'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setExamForm((p) => ({ ...p, mode: m }))}
                  className={`min-h-[44px] rounded-xl border text-xs font-semibold ${
                    examForm.mode === m
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-elevated text-secondary border-hairline'
                  }`}
                >
                  {m === 'AUTO' ? 'Auto-Arrange Clash-Free' : 'Manual Single Paper Draft'}
                </button>
              ))}
            </div>

            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Exam Title</span>
                  <input
                    required
                    value={examForm.name}
                    onChange={(e) => setExamForm((p) => ({ ...p, name: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-primary"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Exam Type</span>
                  <select
                    value={examForm.examType}
                    onChange={(e) => setExamForm((p) => ({ ...p, examType: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated text-primary"
                  >
                    <option value="MID_SEM">Mid-Semester</option>
                    <option value="END_SEM">End-Semester</option>
                    <option value="PRACTICAL">Practical / Lab</option>
                    <option value="INTERNAL">Internal Test</option>
                    <option value="REMEDIAL">Remedial</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Window Start</span>
                  <input
                    required
                    type="date"
                    value={examForm.startDateKey}
                    onChange={(e) => setExamForm((p) => ({ ...p, startDateKey: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Window End</span>
                  <input
                    required
                    type="date"
                    value={examForm.endDateKey}
                    onChange={(e) => setExamForm((p) => ({ ...p, endDateKey: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Shift Start</span>
                  <input
                    required
                    type="time"
                    value={examForm.shiftStart}
                    onChange={(e) => setExamForm((p) => ({ ...p, shiftStart: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-secondary block mb-1">Shift End</span>
                  <input
                    required
                    type="time"
                    value={examForm.shiftEnd}
                    onChange={(e) => setExamForm((p) => ({ ...p, shiftEnd: e.target.value }))}
                    className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-elevated font-mono text-primary"
                  />
                </label>
              </div>

              <div>
                <span className="font-semibold text-secondary block mb-1.5">
                  Target Classes / Cohorts (leave all unchecked to include every cohort)
                </span>
                <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto p-2 rounded-lg border border-hairline bg-elevated">
                  {cohorts.map((c) => {
                    const picked = examForm.selectedCohortIds.includes(c._id);
                    return (
                      <button
                        key={c._id}
                        type="button"
                        onClick={() =>
                          setExamForm((p) => ({
                            ...p,
                            selectedCohortIds: picked
                              ? p.selectedCohortIds.filter((id) => id !== c._id)
                              : [...p.selectedCohortIds, c._id],
                          }))
                        }
                        className={`min-h-[36px] px-2.5 py-1 rounded-md border font-mono text-[11px] ${
                          picked
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-surface text-secondary border-hairline'
                        }`}
                      >
                        {c.code}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5 pt-1">
                <label className="flex items-center gap-2 min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={examForm.suspendRegularClasses}
                    onChange={(e) =>
                      setExamForm((p) => ({ ...p, suspendRegularClasses: e.target.checked }))
                    }
                    className="w-4 h-4 accent-primary"
                  />
                  <span>Suspend regular classes across targeted cohorts during exam window</span>
                </label>
                <label className="flex items-center gap-2 min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={examForm.blackoutVenues}
                    onChange={(e) =>
                      setExamForm((p) => ({ ...p, blackoutVenues: e.target.checked }))
                    }
                    className="w-4 h-4 accent-primary"
                  />
                  <span>Blackout assigned exam halls from overlapping classes</span>
                </label>
                <label className="flex items-center gap-2 min-h-[36px]">
                  <input
                    type="checkbox"
                    checked={examForm.blackoutEducators}
                    onChange={(e) =>
                      setExamForm((p) => ({ ...p, blackoutEducators: e.target.checked }))
                    }
                    className="w-4 h-4 accent-primary"
                  />
                  <span>Blackout invigilators from simultaneous teaching duty</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowExamModal(false)}
                className="min-h-[44px] px-4 rounded-xl border border-hairline text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-primary text-primary-foreground text-xs font-semibold"
              >
                {examForm.mode === 'AUTO' ? 'Generate Clash-Free Datesheet' : 'Create Draft'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
