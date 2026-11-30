import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  Trash2,
  Upload,
  Sparkles,
  Loader2,
  Users,
  GraduationCap,
  Building,
} from 'lucide-react';
import {
  fetchDepartments,
  createDepartmentApi,
  deleteDepartmentApi,
  fetchPrograms,
  createProgramApi,
  deleteProgramApi,
  fetchCohorts,
  createCohortApi,
  deleteCohortApi,
  bulkGenerateCohortsApi,
  fetchStudentGroups,
  createStudentGroupApi,
  deleteStudentGroupApi,
} from '../../../lib/api';
import { useWizardAutosave } from '../../../hooks/useWizardAutosave';
import { CsvImportModal } from '../CsvImportModal';
import { Button } from '@/components/ui/button';

export interface Step3CohortsProps {
  onValidityChange?: (isValid: boolean, reason?: string) => void;
  onAutosaveStatusChange?: (status: any, lastSavedAt?: Date | null) => void;
}

export const Step3Cohorts: React.FC<Step3CohortsProps> = ({
  onValidityChange,
  onAutosaveStatusChange,
}) => {
  const [departments, setDepartments] = useState<any[]>([]);
  const [programs, setPrograms] = useState<any[]>([]);
  const [cohorts, setCohorts] = useState<any[]>([]);
  const [studentGroups, setStudentGroups] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Modals & form state
  const [showBulkModal, setShowBulkModal] = useState<boolean>(false);
  const [showCsvModal, setShowCsvModal] = useState<boolean>(false);
  const [showAddDept, setShowAddDept] = useState<boolean>(false);
  const [showAddProg, setShowAddProg] = useState<boolean>(false);
  const [showAddCohort, setShowAddCohort] = useState<boolean>(false);
  const [showAddGroup, setShowAddGroup] = useState<boolean>(false);

  // Department form state
  const [newDept, setNewDept] = useState({ name: '', code: '', hodName: '' });
  // Program form state
  const [newProg, setNewProg] = useState({ name: '', code: '', durationYears: 4, departmentId: '' });
  // Cohort form state
  const [newCohort, setNewCohort] = useState({
    code: '',
    name: '',
    departmentId: '',
    programId: '',
    academicYear: 1,
    semester: 1,
    section: 'A',
    headcount: 60,
  });
  // Student group form state
  const [newGroup, setNewGroup] = useState({ cohortId: '', code: '', name: '', headcount: 30 });

  // Bulk Generator State
  const [bulkData, setBulkData] = useState({
    departmentId: '',
    programId: '',
    academicYear: 3,
    semester: 5,
    startSection: 'A',
    endSection: 'D',
    headcount: 60,
  });
  const [isBulkGenerating, setIsBulkGenerating] = useState<boolean>(false);

  const { status, lastSavedAt } = useWizardAutosave({
    stepIndex: 3,
    data: { cohortsCount: cohorts.length },
  });

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [depts, progs, cohs, groups] = await Promise.all([
        fetchDepartments().catch(() => []),
        fetchPrograms().catch(() => []),
        fetchCohorts().catch(() => []),
        fetchStudentGroups().catch(() => []),
      ]);
      setDepartments(depts);
      setPrograms(progs);
      setCohorts(cohs);
      setStudentGroups(groups);

      if (depts.length > 0 && !newProg.departmentId) {
        setNewProg((p) => ({ ...p, departmentId: depts[0]._id || depts[0].id }));
        setBulkData((p) => ({ ...p, departmentId: depts[0]._id || depts[0].id }));
      }
      if (progs.length > 0 && !newCohort.programId) {
        setNewCohort((p) => ({
          ...p,
          departmentId: progs[0].departmentId,
          programId: progs[0]._id || progs[0].id,
        }));
        setBulkData((p) => ({ ...p, programId: progs[0]._id || progs[0].id }));
      }
      if (cohs.length > 0 && !newGroup.cohortId) {
        setNewGroup((p) => ({ ...p, cohortId: cohs[0]._id || cohs[0].id }));
      }
    } finally {
      setIsLoading(false);
    }
  }, [newProg.departmentId, newCohort.programId, newGroup.cohortId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    onAutosaveStatusChange?.(status, lastSavedAt);
  }, [status, lastSavedAt, onAutosaveStatusChange]);

  // Validation: at least 1 department, 1 program, and 1 cohort
  useEffect(() => {
    const hasDept = departments.length >= 1;
    const hasProg = programs.length >= 1;
    const hasCohort = cohorts.length >= 1;

    let reason = '';
    if (!hasDept) reason = 'Create at least one academic department';
    else if (!hasProg) reason = 'Create at least one degree program';
    else if (!hasCohort) reason = 'Create at least one student cohort';

    const isValid = hasDept && hasProg && hasCohort;
    onValidityChange?.(isValid, reason);
  }, [departments, programs, cohorts, onValidityChange]);

  // Handlers for Add Operations
  const handleAddDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDept.name || !newDept.code) return;
    try {
      await createDepartmentApi(newDept);
      setNewDept({ name: '', code: '', hodName: '' });
      setShowAddDept(false);
      loadAll();
    } catch (err: any) {
      alert(err.message || 'Failed to add department');
    }
  };

  const handleAddProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProg.name || !newProg.code || !newProg.departmentId) return;
    try {
      await createProgramApi(newProg);
      setNewProg((p) => ({ ...p, name: '', code: '' }));
      setShowAddProg(false);
      loadAll();
    } catch (err: any) {
      alert(err.message || 'Failed to add program');
    }
  };

  const handleAddCohort = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCohort.programId || !newCohort.section || !newCohort.headcount) return;
    const code = newCohort.code || `COHORT-${newCohort.academicYear}${newCohort.section}`;
    const name = newCohort.name || `Year ${newCohort.academicYear} Section ${newCohort.section}`;
    try {
      await createCohortApi({
        ...newCohort,
        code,
        name,
      });
      setNewCohort((p) => ({ ...p, code: '', name: '', section: 'A' }));
      setShowAddCohort(false);
      loadAll();
    } catch (err: any) {
      alert(err.message || 'Failed to add cohort');
    }
  };

  const handleAddGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroup.cohortId || !newGroup.code || !newGroup.headcount) return;
    try {
      await createStudentGroupApi(newGroup);
      setNewGroup((p) => ({ ...p, code: '', name: '' }));
      setShowAddGroup(false);
      loadAll();
    } catch (err: any) {
      alert(err.message || 'Failed to add student group');
    }
  };

  const handleBulkGenerate = async () => {
    if (!bulkData.departmentId || !bulkData.programId) {
      alert('Please select Department and Program');
      return;
    }
    setIsBulkGenerating(true);
    try {
      const startCharCode = bulkData.startSection.toUpperCase().charCodeAt(0);
      const endCharCode = bulkData.endSection.toUpperCase().charCodeAt(0);
      const sections: string[] = [];
      for (let c = startCharCode; c <= endCharCode; c++) {
        sections.push(String.fromCharCode(c));
      }

      await bulkGenerateCohortsApi({
        departmentId: bulkData.departmentId,
        programId: bulkData.programId,
        academicYear: bulkData.academicYear,
        semester: bulkData.semester,
        sections,
        headcount: bulkData.headcount,
      });

      setShowBulkModal(false);
      await loadAll();
    } catch (err: any) {
      alert(err.message || 'Failed to bulk generate cohorts');
    } finally {
      setIsBulkGenerating(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Step Header */}
      <div className="border-b border-hairline pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-primary tracking-tight">
            Academic Units, Programs & Student Cohorts
          </h2>
          <p className="text-xs text-secondary mt-1">
            Build your campus academic hierarchy: Departments -&gt; Degree Programs -&gt; Student Cohorts &amp; Lab Batches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            onClick={() => setShowBulkModal(true)}
            size="sm"
            className="min-h-[44px] px-3.5 py-2 rounded-lg bg-cta-bg text-cta-text hover:bg-cta-hover transition-colors font-semibold text-xs flex items-center gap-1.5 shadow-2xs border-transparent"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>Bulk Cohort Generator</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowCsvModal(true)}
            className="min-h-[44px] px-3 py-2 rounded-lg border border-hairline bg-surface hover:bg-elevated text-xs font-semibold text-primary transition-colors flex items-center gap-1.5 shadow-2xs"
          >
            <Upload className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
            <span>Upload CSV</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 flex flex-col items-center justify-center text-secondary gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          <span className="text-xs font-mono">Loading academic hierarchy...</span>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Section 1: Departments */}
          <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Building className="h-4 w-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-bold text-primary tracking-tight">
                  Departments ({departments.length})
                </h3>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowAddDept(!showAddDept)}
                className="min-h-[44px] sm:min-h-[32px] text-xs font-semibold text-primary hover:text-muted flex items-center gap-1 px-2 border-transparent"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Department</span>
              </Button>
            </div>

            {/* Add Dept Form */}
            {showAddDept && (
              <form onSubmit={handleAddDepartment} className="p-3.5 rounded-lg border border-hairline bg-elevated/40 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="dept-name-input" className="text-[11px] text-muted block mb-1">Name *</label>
                  <input
                    id="dept-name-input"
                    type="text"
                    required
                    placeholder="Computer Science"
                    value={newDept.name}
                    onChange={(e) => setNewDept((p) => ({ ...p, name: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                  />
                </div>
                <div>
                  <label htmlFor="dept-code-input" className="text-[11px] text-muted block mb-1">Code *</label>
                  <input
                    id="dept-code-input"
                    type="text"
                    required
                    placeholder="CSE"
                    value={newDept.code}
                    onChange={(e) => setNewDept((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  />
                </div>
                <div>
                  <label htmlFor="dept-hod-input" className="text-[11px] text-muted block mb-1">HOD Name</label>
                  <input
                    id="dept-hod-input"
                    type="text"
                    placeholder="Dr. Rao"
                    value={newDept.hodName}
                    onChange={(e) => setNewDept((p) => ({ ...p, hodName: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  className="min-h-[44px] sm:min-h-[38px] px-3 rounded bg-primary text-surface font-semibold text-xs border-primary"
                >
                  Save Department
                </Button>
              </form>
            )}

            {/* Departments Table */}
            {departments.length === 0 ? (
              <p className="text-xs text-muted font-mono p-3 rounded bg-elevated/20 text-center">
                Zero departments created. Add at least one department to proceed.
              </p>
            ) : (
              <div>
                {/* Desktop Table View */}
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Academic Departments Table"
                  className="hidden md:block overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-hairline font-mono text-[11px] text-muted">
                        <th className="py-2 px-3">Code</th>
                        <th className="py-2 px-3">Department Name</th>
                        <th className="py-2 px-3">Head of Department</th>
                        <th className="py-2 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {departments.map((dept) => (
                        <tr key={dept._id || dept.id} className="hover:bg-elevated/20">
                          <td className="py-2.5 px-3 font-mono font-bold text-primary">{dept.code}</td>
                          <td className="py-2.5 px-3 font-medium text-secondary">{dept.name}</td>
                          <td className="py-2.5 px-3 text-muted">{dept.hodName || '-'}</td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={async () => {
                                await deleteDepartmentApi(dept._id || dept.id);
                                loadAll();
                              }}
                              aria-label={`Delete department ${dept.code}`}
                              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-red-600 hover:bg-red-500/10 transition-colors border-transparent"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card Layout Fallback (<768px) */}
                <div className="md:hidden space-y-2.5">
                  {departments.map((dept) => (
                    <div
                      key={dept._id || dept.id}
                      className="p-3 rounded-lg border border-hairline bg-surface flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-primary bg-elevated px-1.5 py-0.5 rounded border border-hairline">
                            {dept.code}
                          </span>
                          <span className="font-medium text-secondary truncate">{dept.name}</span>
                        </div>
                        <p className="text-[11px] text-muted font-mono">
                          HOD: {dept.hodName || '-'}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={async () => {
                          await deleteDepartmentApi(dept._id || dept.id);
                          loadAll();
                        }}
                        aria-label={`Delete department ${dept.code}`}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-red-600 hover:bg-red-500/10 transition-colors shrink-0 border-transparent"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Section 2: Programs */}
          <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <GraduationCap className="h-4 w-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-bold text-primary tracking-tight">
                  Degree Programs ({programs.length})
                </h3>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowAddProg(!showAddProg)}
                disabled={departments.length === 0}
                className="min-h-[44px] sm:min-h-[32px] text-xs font-semibold text-primary hover:text-muted flex items-center gap-1 disabled:opacity-40 px-2 border-transparent"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Program</span>
              </Button>
            </div>

            {/* Add Program Form */}
            {showAddProg && (
              <form onSubmit={handleAddProgram} className="p-3.5 rounded-lg border border-hairline bg-elevated/40 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="prog-dept-select" className="text-[11px] text-muted block mb-1">Department *</label>
                  <select
                    id="prog-dept-select"
                    value={newProg.departmentId}
                    onChange={(e) => setNewProg((p) => ({ ...p, departmentId: e.target.value }))}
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
                  <label htmlFor="prog-name-input" className="text-[11px] text-muted block mb-1">Program Name *</label>
                  <input
                    id="prog-name-input"
                    type="text"
                    required
                    placeholder="B.Tech Computer Science"
                    value={newProg.name}
                    onChange={(e) => setNewProg((p) => ({ ...p, name: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                  />
                </div>
                <div>
                  <label htmlFor="prog-code-input" className="text-[11px] text-muted block mb-1">Code *</label>
                  <input
                    id="prog-code-input"
                    type="text"
                    required
                    placeholder="B.TECH-CSE"
                    value={newProg.code}
                    onChange={(e) => setNewProg((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  className="min-h-[44px] sm:min-h-[38px] px-3 rounded bg-primary text-surface font-semibold text-xs border-primary"
                >
                  Save Program
                </Button>
              </form>
            )}

            {/* Programs Table */}
            {programs.length === 0 ? (
              <p className="text-xs text-muted font-mono p-3 rounded bg-elevated/20 text-center">
                Zero degree programs defined. Add at least one program.
              </p>
            ) : (
              <div>
                {/* Desktop Table View */}
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Degree Programs Table"
                  className="hidden md:block overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-hairline font-mono text-[11px] text-muted">
                        <th className="py-2 px-3">Code</th>
                        <th className="py-2 px-3">Program Name</th>
                        <th className="py-2 px-3">Duration</th>
                        <th className="py-2 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {programs.map((prog) => (
                        <tr key={prog._id || prog.id} className="hover:bg-elevated/20">
                          <td className="py-2.5 px-3 font-mono font-bold text-primary">{prog.code}</td>
                          <td className="py-2.5 px-3 font-medium text-secondary">{prog.name}</td>
                          <td className="py-2.5 px-3 font-mono text-muted">{prog.durationYears || 4} Years</td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={async () => {
                                await deleteProgramApi(prog._id || prog.id);
                                loadAll();
                              }}
                              aria-label={`Delete program ${prog.code}`}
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

                {/* Mobile Card Layout Fallback (<768px) */}
                <div className="md:hidden space-y-2.5">
                  {programs.map((prog) => (
                    <div
                      key={prog._id || prog.id}
                      className="p-3 rounded-lg border border-hairline bg-surface flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-primary bg-elevated px-1.5 py-0.5 rounded border border-hairline">
                            {prog.code}
                          </span>
                          <span className="font-medium text-secondary truncate">{prog.name}</span>
                        </div>
                        <p className="text-[11px] text-muted font-mono">
                          Duration: {prog.durationYears || 4} Years
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={async () => {
                          await deleteProgramApi(prog._id || prog.id);
                          loadAll();
                        }}
                        aria-label={`Delete program ${prog.code}`}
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

          {/* Section 3: Student Cohorts */}
          <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Users className="h-4 w-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-bold text-primary tracking-tight">
                  Student Cohorts & Sections ({cohorts.length})
                </h3>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowAddCohort(!showAddCohort)}
                disabled={programs.length === 0}
                className="min-h-[44px] sm:min-h-[32px] px-2 text-xs font-semibold text-primary hover:text-muted hover:bg-transparent border-transparent flex items-center gap-1 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Single Cohort</span>
              </Button>
            </div>

            {/* Add Cohort Form */}
            {showAddCohort && (
              <form onSubmit={handleAddCohort} className="p-3.5 rounded-lg border border-hairline bg-elevated/40 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="cohort-prog-select" className="text-[11px] text-muted block mb-1">Program *</label>
                  <select
                    id="cohort-prog-select"
                    value={newCohort.programId}
                    onChange={(e) => {
                      const pid = e.target.value;
                      const prog = programs.find((p) => (p._id || p.id) === pid);
                      setNewCohort((prev) => ({
                        ...prev,
                        programId: pid,
                        departmentId: prog ? prog.departmentId : prev.departmentId,
                      }));
                    }}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs text-primary"
                  >
                    {programs.map((p) => (
                      <option key={p._id || p.id} value={p._id || p.id}>
                        {p.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cohort-sec-input" className="text-[11px] text-muted block mb-1">Section (e.g. A)</label>
                  <input
                    id="cohort-sec-input"
                    type="text"
                    required
                    value={newCohort.section}
                    onChange={(e) => setNewCohort((p) => ({ ...p, section: e.target.value.toUpperCase() }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  />
                </div>
                <div>
                  <label htmlFor="cohort-headcount-input" className="text-[11px] text-muted block mb-1">Headcount *</label>
                  <input
                    id="cohort-headcount-input"
                    type="number"
                    min={1}
                    required
                    value={newCohort.headcount}
                    onChange={(e) => setNewCohort((p) => ({ ...p, headcount: parseInt(e.target.value, 10) }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  />
                </div>
                <Button
                  type="submit"
                  className="min-h-[44px] sm:min-h-[38px] px-3 font-semibold text-xs"
                >
                  Save Cohort
                </Button>
              </form>
            )}

            {/* Cohorts Table */}
            {cohorts.length === 0 ? (
              <p className="text-xs text-muted font-mono p-3 rounded bg-elevated/20 text-center">
                Zero cohorts configured. Use &ldquo;Bulk Cohort Generator&rdquo; or upload a CSV to populate.
              </p>
            ) : (
              <div>
                {/* Desktop Table View */}
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Student Cohorts Table"
                  className="hidden md:block overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-hairline font-mono text-[11px] text-muted">
                        <th className="py-2 px-3">Cohort Code</th>
                        <th className="py-2 px-3">Cohort Name</th>
                        <th className="py-2 px-3">Academic Year / Sem</th>
                        <th className="py-2 px-3">Headcount</th>
                        <th className="py-2 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {cohorts.map((cohort) => (
                        <tr key={cohort._id || cohort.id} className="hover:bg-elevated/20">
                          <td className="py-2.5 px-3 font-mono font-bold text-primary">{cohort.code}</td>
                          <td className="py-2.5 px-3 font-medium text-secondary">{cohort.name}</td>
                          <td className="py-2.5 px-3 font-mono text-muted">
                            Year {cohort.academicYear} • Sem {cohort.semester}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-primary">{cohort.headcount} Students</td>
                          <td className="py-2.5 px-3 text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={async () => {
                                await deleteCohortApi(cohort._id || cohort.id);
                                loadAll();
                              }}
                              aria-label={`Delete cohort ${cohort.code}`}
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

                {/* Mobile Card Layout Fallback (<768px) */}
                <div className="md:hidden space-y-2.5">
                  {cohorts.map((cohort) => (
                    <div
                      key={cohort._id || cohort.id}
                      className="p-3 rounded-lg border border-hairline bg-surface flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-primary bg-elevated px-1.5 py-0.5 rounded border border-hairline">
                            {cohort.code}
                          </span>
                          <span className="font-medium text-secondary truncate">{cohort.name}</span>
                        </div>
                        <p className="text-[11px] text-muted font-mono">
                          Year {cohort.academicYear} • Sem {cohort.semester} • {cohort.headcount} Students
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={async () => {
                          await deleteCohortApi(cohort._id || cohort.id);
                          loadAll();
                        }}
                        aria-label={`Delete cohort ${cohort.code}`}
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

          {/* Section 4: Student Groups (Sub-Batches) */}
          <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Users className="h-4 w-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-bold text-primary tracking-tight">
                  Student Groups & Practical Batches ({studentGroups.length})
                </h3>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowAddGroup(!showAddGroup)}
                disabled={cohorts.length === 0}
                className="min-h-[44px] sm:min-h-[32px] px-2 text-xs font-semibold text-primary hover:text-muted hover:bg-transparent border-transparent flex items-center gap-1 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Subgroup</span>
              </Button>
            </div>

            {/* Add Group Form */}
            {showAddGroup && (
              <form onSubmit={handleAddGroup} className="p-3.5 rounded-lg border border-hairline bg-elevated/40 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="group-cohort-select" className="text-[11px] text-muted block mb-1">Parent Cohort *</label>
                  <select
                    id="group-cohort-select"
                    value={newGroup.cohortId}
                    onChange={(e) => setNewGroup((p) => ({ ...p, cohortId: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  >
                    {cohorts.map((c) => (
                      <option key={c._id || c.id} value={c._id || c.id}>
                        {c.code}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="group-code-input" className="text-[11px] text-muted block mb-1">Batch Code *</label>
                  <input
                    id="group-code-input"
                    type="text"
                    required
                    placeholder="Batch A1"
                    value={newGroup.code}
                    onChange={(e) => setNewGroup((p) => ({ ...p, code: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  />
                </div>
                <div>
                  <label htmlFor="group-headcount-input" className="text-[11px] text-muted block mb-1">Headcount *</label>
                  <input
                    id="group-headcount-input"
                    type="number"
                    min={1}
                    required
                    value={newGroup.headcount}
                    onChange={(e) => setNewGroup((p) => ({ ...p, headcount: parseInt(e.target.value, 10) }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                  />
                </div>
                <Button
                  type="submit"
                  className="min-h-[44px] sm:min-h-[38px] px-3 font-semibold text-xs"
                >
                  Save Group
                </Button>
              </form>
            )}

            {/* Student Groups Table */}
            {studentGroups.length === 0 ? (
              <p className="text-xs text-muted font-mono p-3 rounded bg-elevated/20 text-center">
                Zero practical sub-batches configured. Sub-batches allow dividing a cohort for laboratory sessions.
              </p>
            ) : (
              <div>
                {/* Desktop Table View */}
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Student Groups and Practical Batches Table"
                  className="hidden md:block overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-hairline font-mono text-[11px] text-muted">
                        <th className="py-2 px-3">Batch Code</th>
                        <th className="py-2 px-3">Parent Cohort</th>
                        <th className="py-2 px-3">Headcount</th>
                        <th className="py-2 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {studentGroups.map((g) => {
                        const coh = cohorts.find((c) => (c._id || c.id) === (g.cohortId?._id || g.cohortId));
                        return (
                          <tr key={g._id || g.id} className="hover:bg-elevated/20">
                            <td className="py-2.5 px-3 font-mono font-bold text-primary">{g.code}</td>
                            <td className="py-2.5 px-3 font-mono text-secondary">{coh ? coh.code : 'Cohort'}</td>
                            <td className="py-2.5 px-3 font-mono text-muted">{g.headcount} Students</td>
                            <td className="py-2.5 px-3 text-right">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={async () => {
                                  await deleteStudentGroupApi(g._id || g.id);
                                  loadAll();
                                }}
                                aria-label={`Delete student group ${g.code}`}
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

                {/* Mobile Card Layout Fallback (<768px) */}
                <div className="md:hidden space-y-2.5">
                  {studentGroups.map((g) => {
                    const coh = cohorts.find((c) => (c._id || c.id) === (g.cohortId?._id || g.cohortId));
                    return (
                      <div
                        key={g._id || g.id}
                        className="p-3 rounded-lg border border-hairline bg-surface flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-primary bg-elevated px-1.5 py-0.5 rounded border border-hairline">
                              {g.code}
                            </span>
                            <span className="text-secondary font-mono">
                              Cohort: {coh ? coh.code : 'Cohort'}
                            </span>
                          </div>
                          <p className="text-[11px] text-muted font-mono">
                            Headcount: {g.headcount} Students
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={async () => {
                            await deleteStudentGroupApi(g._id || g.id);
                            loadAll();
                          }}
                          aria-label={`Delete student group ${g.code}`}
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
        </div>
      )}

      {/* Bulk Cohort Generator Modal */}
      {showBulkModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-modal-title"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
        >
          <div
            data-lenis-prevent
            className="relative w-full max-w-lg bg-surface border border-hairline rounded-t-2xl sm:rounded-xl shadow-2xl p-5 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] max-h-[90dvh] overflow-y-auto space-y-4 sm:my-auto"
          >
            <div>
              <h3 id="bulk-modal-title" className="text-base font-bold text-primary flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>Bulk Cohort Rapid Generator</span>
              </h3>
              <p className="text-xs text-secondary mt-1">
                Generate uniform sections for an entire class intake in one action.
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label htmlFor="bulk-dept-select" className="font-semibold text-primary block mb-1">Department</label>
                <select
                  id="bulk-dept-select"
                  value={bulkData.departmentId}
                  onChange={(e) => setBulkData((p) => ({ ...p, departmentId: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-hairline bg-surface text-primary"
                >
                  {departments.map((d) => (
                    <option key={d._id || d.id} value={d._id || d.id}>
                      {d.code} - {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="bulk-prog-select" className="font-semibold text-primary block mb-1">Program</label>
                <select
                  id="bulk-prog-select"
                  value={bulkData.programId}
                  onChange={(e) => setBulkData((p) => ({ ...p, programId: e.target.value }))}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-hairline bg-surface text-primary"
                >
                  {programs.map((p) => (
                    <option key={p._id || p.id} value={p._id || p.id}>
                      {p.code} - {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="bulk-year-input" className="font-semibold text-primary block mb-1">Academic Year</label>
                  <input
                    id="bulk-year-input"
                    type="number"
                    min={1}
                    max={5}
                    value={bulkData.academicYear}
                    onChange={(e) => setBulkData((p) => ({ ...p, academicYear: parseInt(e.target.value, 10) }))}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-hairline bg-surface font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="bulk-sem-input" className="font-semibold text-primary block mb-1">Semester</label>
                  <input
                    id="bulk-sem-input"
                    type="number"
                    min={1}
                    max={10}
                    value={bulkData.semester}
                    onChange={(e) => setBulkData((p) => ({ ...p, semester: parseInt(e.target.value, 10) }))}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-hairline bg-surface font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="bulk-sec-start" className="font-semibold text-primary block mb-1">Start Section</label>
                  <input
                    id="bulk-sec-start"
                    type="text"
                    maxLength={1}
                    value={bulkData.startSection}
                    onChange={(e) => setBulkData((p) => ({ ...p, startSection: e.target.value.toUpperCase() }))}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-hairline bg-surface font-mono text-center"
                  />
                </div>
                <div>
                  <label htmlFor="bulk-sec-end" className="font-semibold text-primary block mb-1">End Section</label>
                  <input
                    id="bulk-sec-end"
                    type="text"
                    maxLength={1}
                    value={bulkData.endSection}
                    onChange={(e) => setBulkData((p) => ({ ...p, endSection: e.target.value.toUpperCase() }))}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-hairline bg-surface font-mono text-center"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label htmlFor="bulk-headcount-input" className="font-semibold text-primary block mb-1">Headcount/Sec</label>
                  <input
                    id="bulk-headcount-input"
                    type="number"
                    min={10}
                    value={bulkData.headcount}
                    onChange={(e) => setBulkData((p) => ({ ...p, headcount: parseInt(e.target.value, 10) }))}
                    className="w-full min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border border-hairline bg-surface font-mono text-center"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-hairline flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowBulkModal(false)}
                className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleBulkGenerate}
                loading={isBulkGenerating}
                className="min-h-[44px] sm:min-h-[36px] bg-cta-bg text-cta-text hover:bg-cta-hover border-transparent font-semibold text-xs"
              >
                Generate Sections ({bulkData.startSection} to {bulkData.endSection})
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      <CsvImportModal
        entityType="cohorts"
        isOpen={showCsvModal}
        onClose={() => setShowCsvModal(false)}
        onSuccess={() => loadAll()}
      />
    </div>
  );
};
