import React, { useState, useEffect, useCallback } from 'react';
import { BookOpen, Plus, Trash2, Upload, Loader2, Sparkles } from 'lucide-react';
import { Button } from '../../ui/button';
import {
  fetchCourses,
  createCourseApi,
  deleteCourseApi,
  fetchOfferings,
  createOfferingApi,
  deleteOfferingApi,
  fetchCohorts,
  fetchEducators,
  fetchVenueTypes,
  fetchDepartments,
  fetchStudentGroups,
} from '../../../lib/api';
import { useWizardAutosave } from '../../../hooks/useWizardAutosave';
import { FeasibilityMeter } from '../FeasibilityMeter';
import { CsvImportModal, SupportedEntityType } from '../CsvImportModal';

export interface Step6OfferingsProps {
  onValidityChange?: (isValid: boolean, reason?: string) => void;
  onAutosaveStatusChange?: (status: any, lastSavedAt?: Date | null) => void;
}

export const Step6Offerings: React.FC<Step6OfferingsProps> = ({
  onValidityChange,
  onAutosaveStatusChange,
}) => {
  const [courses, setCourses] = useState<any[]>([]);
  const [offerings, setOfferings] = useState<any[]>([]);
  const [cohorts, setCohorts] = useState<any[]>([]);
  const [educators, setEducators] = useState<any[]>([]);
  const [venueTypes, setVenueTypes] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [studentGroups, setStudentGroups] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Feasibility state
  const [isFeasible, setIsFeasible] = useState<boolean>(true);
  const [feasibilityDeficitCount, setFeasibilityDeficitCount] = useState<number>(0);
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0);

  // Modals & forms
  const [showCsvModal, setShowCsvModal] = useState<boolean>(false);
  const [csvEntityType, setCsvEntityType] = useState<SupportedEntityType>('offerings');
  const [showAddCourse, setShowAddCourse] = useState<boolean>(false);
  const [showAddOffering, setShowAddOffering] = useState<boolean>(false);

  // New Course state
  const [newCourse, setNewCourse] = useState<{
    code: string;
    name: string;
    departmentId: string;
    type: 'THEORY' | 'LAB' | 'TUTORIAL' | 'ELECTIVE';
    lectureHours: number;
    tutorialHours: number;
    practicalHours: number;
    requiredVenueTypeId: string;
  }>({
    code: '',
    name: '',
    departmentId: '',
    type: 'THEORY',
    lectureHours: 3,
    tutorialHours: 1,
    practicalHours: 0,
    requiredVenueTypeId: '',
  });

  // New Offering state
  const [newOffering, setNewOffering] = useState<{
    courseId: string;
    cohortId: string;
    studentGroupId: string;
    educatorId: string;
    requiredVenueTypeId: string;
    sessionsPerWeek: number;
    sessionDurationSlots: number;
    electiveBasket: string;
  }>({
    courseId: '',
    cohortId: '',
    studentGroupId: '',
    educatorId: '',
    requiredVenueTypeId: '',
    sessionsPerWeek: 4,
    sessionDurationSlots: 1,
    electiveBasket: '',
  });

  const { status, lastSavedAt } = useWizardAutosave({
    stepIndex: 6,
    data: { offeringsCount: offerings.length },
  });

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [crs, offs, cohs, edus, vts, depts, groups] = await Promise.all([
        fetchCourses().catch(() => []),
        fetchOfferings().catch(() => []),
        fetchCohorts().catch(() => []),
        fetchEducators().catch(() => []),
        fetchVenueTypes().catch(() => []),
        fetchDepartments().catch(() => []),
        fetchStudentGroups().catch(() => []),
      ]);
      setCourses(crs);
      setOfferings(offs);
      setCohorts(cohs);
      setEducators(edus);
      setVenueTypes(vts);
      setDepartments(depts);
      setStudentGroups(groups);

      if (depts.length > 0 && !newCourse.departmentId) {
        setNewCourse((p) => ({ ...p, departmentId: depts[0]._id || depts[0].id }));
      }
      if (vts.length > 0 && !newCourse.requiredVenueTypeId) {
        setNewCourse((p) => ({ ...p, requiredVenueTypeId: vts[0]._id || vts[0].id }));
      }
      if (crs.length > 0 && !newOffering.courseId) {
        setNewOffering((p) => ({ ...p, courseId: crs[0]._id || crs[0].id }));
      }
      if (cohs.length > 0 && !newOffering.cohortId) {
        setNewOffering((p) => ({ ...p, cohortId: cohs[0]._id || cohs[0].id }));
      }
      if (edus.length > 0 && !newOffering.educatorId) {
        setNewOffering((p) => ({ ...p, educatorId: edus[0]._id || edus[0].id }));
      }
      if (vts.length > 0 && !newOffering.requiredVenueTypeId) {
        setNewOffering((p) => ({ ...p, requiredVenueTypeId: vts[0]._id || vts[0].id }));
      }
    } finally {
      setIsLoading(false);
    }
  }, [
    newCourse.departmentId,
    newCourse.requiredVenueTypeId,
    newOffering.courseId,
    newOffering.cohortId,
    newOffering.educatorId,
    newOffering.requiredVenueTypeId,
  ]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    onAutosaveStatusChange?.(status, lastSavedAt);
  }, [status, lastSavedAt, onAutosaveStatusChange]);

  // Validation logic: at least 1 course, 1 offering, and NO structural feasibility deficits!
  useEffect(() => {
    const hasCourses = courses.length >= 1;
    const hasOfferings = offerings.length >= 1;

    let reason = '';
    if (!hasCourses) {
      reason = 'Add at least one course to the catalog';
    } else if (!hasOfferings) {
      reason = 'Create at least one course delivery allocation (offering)';
    } else if (!isFeasible || feasibilityDeficitCount > 0) {
      reason = 'Pre-solve feasibility deficit detected. Resolve oversubscribed slots or hours to continue.';
    }

    const isValid = hasCourses && hasOfferings && isFeasible && feasibilityDeficitCount === 0;
    onValidityChange?.(isValid, reason);
  }, [courses, offerings, isFeasible, feasibilityDeficitCount, onValidityChange]);

  const handleAddCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCourse.code || !newCourse.name || !newCourse.departmentId) return;
    try {
      await createCourseApi({
        code: newCourse.code,
        name: newCourse.name,
        departmentId: newCourse.departmentId,
        type: newCourse.type,
        lectureHours: newCourse.lectureHours,
        tutorialHours: newCourse.tutorialHours,
        practicalHours: newCourse.practicalHours,
        requiredVenueTypeId: newCourse.requiredVenueTypeId || undefined,
      });

      setNewCourse((p) => ({ ...p, code: '', name: '' }));
      setShowAddCourse(false);
      await loadAll();
    } catch (err: any) {
      alert(err.message || 'Failed to add course');
    }
  };

  const handleAddOffering = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !newOffering.courseId ||
      !newOffering.cohortId ||
      !newOffering.educatorId ||
      !newOffering.requiredVenueTypeId
    ) {
      alert('Please fill all required offering fields');
      return;
    }

    try {
      await createOfferingApi({
        courseId: newOffering.courseId,
        cohortId: newOffering.cohortId,
        studentGroupId: newOffering.studentGroupId || undefined,
        educatorId: newOffering.educatorId,
        requiredVenueTypeId: newOffering.requiredVenueTypeId,
        sessionsPerWeek: newOffering.sessionsPerWeek,
        sessionDurationSlots: newOffering.sessionDurationSlots,
      });

      setShowAddOffering(false);
      await loadAll();
      setRefreshTrigger((n) => n + 1);
    } catch (err: any) {
      alert(err.message || 'Failed to add offering');
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Step Header */}
      <div className="border-b border-hairline pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-primary tracking-tight">
            Courses, Offerings & Curricular Allocation
          </h2>
          <p className="text-xs text-secondary mt-1">
            Map Course Catalog × Cohorts × Educators × Venues with multi-slot continuous blocks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setCsvEntityType('courses');
              setShowCsvModal(true);
            }}
            className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold"
          >
            <Upload className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
            <span>Courses CSV</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setCsvEntityType('offerings');
              setShowCsvModal(true);
            }}
            className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold"
          >
            <Upload className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
            <span>Offerings CSV</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 flex flex-col items-center justify-center text-secondary gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          <span className="text-xs font-mono">Loading curricular models...</span>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Section 1: Course Catalog */}
          <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center space-x-2">
                <BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-bold text-primary tracking-tight">
                  Course Catalog ({courses.length})
                </h3>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowAddCourse(!showAddCourse)}
                disabled={departments.length === 0}
                className="min-h-[44px] sm:min-h-[32px] px-2 text-xs font-semibold text-primary hover:text-muted hover:bg-transparent border-transparent flex items-center gap-1 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Course</span>
              </Button>
            </div>

            {/* Add Course Form */}
            {showAddCourse && (
              <form onSubmit={handleAddCourse} className="p-4 rounded-xl border border-hairline bg-elevated/30 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="course-code-input" className="text-[11px] text-muted block mb-1">Course Code *</label>
                    <input
                      id="course-code-input"
                      type="text"
                      required
                      placeholder="CS301"
                      value={newCourse.code}
                      onChange={(e) => setNewCourse((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary uppercase"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="course-title-input" className="text-[11px] text-muted block mb-1">Course Title *</label>
                    <input
                      id="course-title-input"
                      type="text"
                      required
                      placeholder="Design & Analysis of Algorithms"
                      value={newCourse.name}
                      onChange={(e) => setNewCourse((p) => ({ ...p, name: e.target.value }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                    />
                  </div>
                  <div>
                    <label htmlFor="course-type-select" className="text-[11px] text-muted block mb-1">Course Type *</label>
                    <select
                      id="course-type-select"
                      value={newCourse.type}
                      onChange={(e) => setNewCourse((p) => ({ ...p, type: e.target.value as any }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs text-primary font-mono"
                    >
                      <option value="THEORY">THEORY</option>
                      <option value="LAB">LAB</option>
                      <option value="TUTORIAL">TUTORIAL</option>
                      <option value="ELECTIVE">ELECTIVE</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="course-dept-select" className="text-[11px] text-muted block mb-1">Department *</label>
                    <select
                      id="course-dept-select"
                      value={newCourse.departmentId}
                      onChange={(e) => setNewCourse((p) => ({ ...p, departmentId: e.target.value }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs text-primary"
                    >
                      {departments.map((d) => (
                        <option key={d._id || d.id} value={d._id || d.id}>
                          {d.code} - {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="course-venue-type-select" className="text-[11px] text-muted block mb-1">Required Facility</label>
                    <select
                      id="course-venue-type-select"
                      value={newCourse.requiredVenueTypeId}
                      onChange={(e) => setNewCourse((p) => ({ ...p, requiredVenueTypeId: e.target.value }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs text-primary font-mono"
                    >
                      {venueTypes.map((vt) => (
                        <option key={vt._id || vt.id} value={vt._id || vt.id}>
                          {vt.name} ({vt.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    <div>
                      <label htmlFor="course-lec-input" className="text-[10px] text-muted block mb-1">Lec (L)</label>
                      <input
                        id="course-lec-input"
                        type="number"
                        min={0}
                        value={newCourse.lectureHours}
                        onChange={(e) => setNewCourse((p) => ({ ...p, lectureHours: parseInt(e.target.value, 10) }))}
                        className="w-full min-h-[44px] sm:min-h-[38px] px-1 text-center rounded border border-hairline bg-surface text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="course-tut-input" className="text-[10px] text-muted block mb-1">Tut (T)</label>
                      <input
                        id="course-tut-input"
                        type="number"
                        min={0}
                        value={newCourse.tutorialHours}
                        onChange={(e) => setNewCourse((p) => ({ ...p, tutorialHours: parseInt(e.target.value, 10) }))}
                        className="w-full min-h-[44px] sm:min-h-[38px] px-1 text-center rounded border border-hairline bg-surface text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label htmlFor="course-prac-input" className="text-[10px] text-muted block mb-1">Lab (P)</label>
                      <input
                        id="course-prac-input"
                        type="number"
                        min={0}
                        value={newCourse.practicalHours}
                        onChange={(e) => setNewCourse((p) => ({ ...p, practicalHours: parseInt(e.target.value, 10) }))}
                        className="w-full min-h-[44px] sm:min-h-[38px] px-1 text-center rounded border border-hairline bg-surface text-xs font-mono"
                      />
                    </div>
                  </div>
                  <div className="flex items-end">
                    <Button
                      type="submit"
                      className="w-full min-h-[44px] sm:min-h-[38px] px-4 font-semibold text-xs"
                    >
                      Save Course
                    </Button>
                  </div>
                </div>
              </form>
            )}

            {/* Courses Table */}
            {courses.length === 0 ? (
              <p className="text-xs text-muted font-mono p-3 rounded bg-elevated/20 text-center">
                Zero courses defined. Add courses or upload a CSV.
              </p>
            ) : (
              <div>
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Course Catalog Table"
                  className="hidden md:block overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-hairline font-mono text-[11px] text-muted">
                        <th className="py-2 px-3">Code</th>
                        <th className="py-2 px-3">Title</th>
                        <th className="py-2 px-3">Type</th>
                        <th className="py-2 px-3">L-T-P</th>
                        <th className="py-2 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {courses.map((c) => (
                        <tr key={c._id || c.id} className="hover:bg-elevated/20">
                          <td className="py-2.5 px-3 font-mono font-bold text-primary">{c.code}</td>
                          <td className="py-2.5 px-3 font-medium text-secondary">{c.name}</td>
                          <td className="py-2.5 px-3 font-mono text-xs">
                            <span className="px-1.5 py-0.5 rounded bg-elevated text-secondary border border-hairline">
                              {c.type}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-muted">
                            {c.lectureHours || 0}-{c.tutorialHours || 0}-{c.practicalHours || 0}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={async () => {
                                await deleteCourseApi(c._id || c.id);
                                loadAll();
                              }}
                              aria-label={`Delete course ${c.code}`}
                              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-red-600 hover:bg-red-500/10 border-transparent"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden space-y-2.5">
                  {courses.map((c) => (
                    <div
                      key={c._id || c.id}
                      className="p-3 rounded-lg border border-hairline bg-surface flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-primary bg-elevated px-1.5 py-0.5 rounded border border-hairline">
                            {c.code}
                          </span>
                          <span className="font-medium text-secondary truncate">{c.name}</span>
                        </div>
                        <p className="text-[11px] text-muted font-mono">
                          {c.type} • {c.lectureHours || 0}-{c.tutorialHours || 0}-{c.practicalHours || 0} (L-T-P)
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={async () => {
                          await deleteCourseApi(c._id || c.id);
                          loadAll();
                        }}
                        aria-label={`Delete course ${c.code}`}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-red-600 hover:bg-red-500/10 border-transparent shrink-0"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Course Offerings Builder */}
          <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-bold text-primary tracking-tight">
                  Course Offerings (Curricular Delivery Allocations) ({offerings.length})
                </h3>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowAddOffering(!showAddOffering)}
                disabled={courses.length === 0 || cohorts.length === 0 || educators.length === 0}
                className="min-h-[44px] sm:min-h-[32px] px-2 shrink-0 text-xs font-semibold text-primary hover:text-muted hover:bg-transparent border-transparent flex items-center gap-1 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Create Allocation</span>
              </Button>
            </div>

            {/* Add Offering Form */}
            {showAddOffering && (
              <form onSubmit={handleAddOffering} className="p-4 rounded-xl border border-hairline bg-elevated/30 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                  <div>
                    <label htmlFor="offering-course-select" className="text-[11px] text-muted block mb-1">Course *</label>
                    <select
                      id="offering-course-select"
                      value={newOffering.courseId}
                      onChange={(e) => {
                        const cid = e.target.value;
                        const c = courses.find((course) => (course._id || course.id) === cid);
                        setNewOffering((prev) => ({
                          ...prev,
                          courseId: cid,
                          requiredVenueTypeId: c?.requiredVenueTypeId || prev.requiredVenueTypeId,
                        }));
                      }}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                    >
                      {courses.map((c) => (
                        <option key={c._id || c.id} value={c._id || c.id}>
                          {c.code} - {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="offering-cohort-select" className="text-[11px] text-muted block mb-1">Student Cohort *</label>
                    <select
                      id="offering-cohort-select"
                      value={newOffering.cohortId}
                      onChange={(e) => setNewOffering((p) => ({ ...p, cohortId: e.target.value, studentGroupId: '' }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                    >
                      {cohorts.map((coh) => (
                        <option key={coh._id || coh.id} value={coh._id || coh.id}>
                          {coh.code} ({coh.headcount} students)
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="offering-group-select" className="text-[11px] text-muted block mb-1">Practical Group (Optional)</label>
                    <select
                      id="offering-group-select"
                      value={newOffering.studentGroupId}
                      onChange={(e) => setNewOffering((p) => ({ ...p, studentGroupId: e.target.value }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                    >
                      <option value="">Entire Cohort</option>
                      {studentGroups
                        .filter((g) => {
                          const cId = g.cohortId?._id || g.cohortId;
                          return !newOffering.cohortId || cId === newOffering.cohortId;
                        })
                        .map((g) => (
                          <option key={g._id || g.id} value={g._id || g.id}>
                            {g.name} ({g.code})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="offering-edu-select" className="text-[11px] text-muted block mb-1">Educator *</label>
                    <select
                      id="offering-edu-select"
                      value={newOffering.educatorId}
                      onChange={(e) => setNewOffering((p) => ({ ...p, educatorId: e.target.value }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs text-primary"
                    >
                      {educators.map((edu) => (
                        <option key={edu._id || edu.id} value={edu._id || edu.id}>
                          {edu.name} ({edu.employeeCode})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="offering-venue-type-select" className="text-[11px] text-muted block mb-1">Required Facility Type *</label>
                    <select
                      id="offering-venue-type-select"
                      value={newOffering.requiredVenueTypeId}
                      onChange={(e) => setNewOffering((p) => ({ ...p, requiredVenueTypeId: e.target.value }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                    >
                      {venueTypes.map((vt) => (
                        <option key={vt._id || vt.id} value={vt._id || vt.id}>
                          {vt.name} ({vt.code})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label htmlFor="offering-sessions-count" className="text-[11px] text-muted block mb-1">Sessions Per Week *</label>
                    <input
                      id="offering-sessions-count"
                      type="number"
                      min={1}
                      max={12}
                      value={newOffering.sessionsPerWeek}
                      onChange={(e) => setNewOffering((p) => ({ ...p, sessionsPerWeek: parseInt(e.target.value, 10) }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-3 rounded border border-hairline bg-surface text-xs font-mono"
                    />
                  </div>

                  {/* Duration Stepper */}
                  <div>
                    <label className="text-[11px] text-muted block mb-1">Duration Stepper (Slots)</label>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      {[1, 2, 3].map((dur) => (
                        <Button
                          key={dur}
                          type="button"
                          variant={newOffering.sessionDurationSlots === dur ? 'default' : 'outline'}
                          size="sm"
                          onClick={() => setNewOffering((p) => ({ ...p, sessionDurationSlots: dur }))}
                          className="min-h-[44px] sm:min-h-[36px] font-mono font-bold text-xs"
                        >
                          {dur} {dur === 1 ? 'Slot' : dur === 2 ? 'Slots (Lab)' : 'Studio'}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowAddOffering(false)}
                      className="min-h-[44px] sm:min-h-[38px] px-3 text-xs font-semibold"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      className="min-h-[44px] sm:min-h-[38px] px-4 font-semibold text-xs"
                    >
                      Save Allocation
                    </Button>
                  </div>
                </div>
              </form>
            )}

            {/* Offerings Table */}
            {offerings.length === 0 ? (
              <p className="text-xs text-muted font-mono p-3 rounded bg-elevated/20 text-center">
                Zero course delivery allocations created. Add allocations or upload a CSV to proceed.
              </p>
            ) : (
              <div>
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Delivery Allocations Table"
                  className="hidden md:block overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-hairline font-mono text-[11px] text-muted">
                        <th className="py-2 px-3">Course</th>
                        <th className="py-2 px-3">Cohort / Group</th>
                        <th className="py-2 px-3">Educator</th>
                        <th className="py-2 px-3">Sessions / Wk</th>
                        <th className="py-2 px-3">Duration</th>
                        <th className="py-2 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {offerings.map((off) => {
                        const c = courses.find((crs) => (crs._id || crs.id) === (off.courseId?._id || off.courseId));
                        const coh = cohorts.find((ch) => (ch._id || ch.id) === (off.cohortId?._id || off.cohortId));
                        const edu = educators.find((ed) => (ed._id || ed.id) === (off.educatorId?._id || off.educatorId));
                        const grp = studentGroups.find((g) => (g._id || g.id) === (off.studentGroupId?._id || off.studentGroupId));

                        return (
                          <tr key={off._id || off.id} className="hover:bg-elevated/20">
                            <td className="py-2.5 px-3 font-mono font-bold text-primary">
                              {c ? c.code : off.courseCode || 'Course'}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-secondary">
                              <div>{coh ? coh.code : off.cohortCode || 'Cohort'}</div>
                              {grp && (
                                <span className="text-[10px] text-muted font-mono block">
                                  Group: {grp.code} ({grp.headcount}s)
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-secondary">
                              {edu ? edu.name : off.educatorName || 'Educator'}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-primary font-semibold">
                              {off.sessionsPerWeek} sessions
                            </td>
                            <td className="py-2.5 px-3 font-mono text-muted">
                              {off.sessionDurationSlots === 1
                                ? '1 Slot (Standard)'
                                : `${off.sessionDurationSlots} Slots (Block)`}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={async () => {
                                  await deleteOfferingApi(off._id || off.id);
                                  await loadAll();
                                  setRefreshTrigger((n) => n + 1);
                                }}
                                aria-label="Delete course offering"
                                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-red-600 hover:bg-red-500/10 border-transparent"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="md:hidden space-y-2.5">
                  {offerings.map((off) => {
                    const c = courses.find((crs) => (crs._id || crs.id) === (off.courseId?._id || off.courseId));
                    const coh = cohorts.find((ch) => (ch._id || ch.id) === (off.cohortId?._id || off.cohortId));
                    const edu = educators.find((ed) => (ed._id || ed.id) === (off.educatorId?._id || off.educatorId));
                    const grp = studentGroups.find((g) => (g._id || g.id) === (off.studentGroupId?._id || off.studentGroupId));

                    return (
                      <div
                        key={off._id || off.id}
                        className="p-3 rounded-lg border border-hairline bg-surface flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-primary bg-elevated px-1.5 py-0.5 rounded border border-hairline">
                              {c ? c.code : off.courseCode || 'Course'}
                            </span>
                            <span className="font-medium text-secondary truncate">
                              {coh ? coh.code : off.cohortCode || 'Cohort'}
                              {grp && ` (${grp.code})`}
                            </span>
                          </div>
                          <p className="text-[11px] text-muted font-mono truncate">
                            {edu ? edu.name : off.educatorName || 'Educator'} • {off.sessionsPerWeek} sess/wk (
                            {off.sessionDurationSlots === 1 ? '1 slot' : `${off.sessionDurationSlots} slots`}
                            )
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={async () => {
                            await deleteOfferingApi(off._id || off.id);
                            await loadAll();
                            setRefreshTrigger((n) => n + 1);
                          }}
                          aria-label="Delete course offering"
                          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-red-600 hover:bg-red-500/10 border-transparent shrink-0"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Embedded Live Feasibility Meter */}
          <FeasibilityMeter
            refreshTrigger={refreshTrigger}
            onEvaluated={(feasible, count) => {
              setIsFeasible(feasible);
              setFeasibilityDeficitCount(count);
            }}
          />
        </div>
      )}

      {/* Reusable CSV Modal */}
      <CsvImportModal
        entityType={csvEntityType}
        isOpen={showCsvModal}
        onClose={() => setShowCsvModal(false)}
        onSuccess={() => {
          loadAll();
          setRefreshTrigger((n) => n + 1);
        }}
      />
    </div>
  );
};
