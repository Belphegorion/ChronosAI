import React, { useState, useEffect } from 'react';
import { Building, Award, Globe, Calendar, FileText } from 'lucide-react';
import { useWizardAutosave } from '../../../hooks/useWizardAutosave';
import { Button } from '@/components/ui/button';

export interface Signatory {
  name: string;
  title: string;
}

export interface Step1Data {
  name: string;
  code: string;
  academicYear: string;
  term: 'ODD' | 'EVEN' | 'ANNUAL' | 'SUMMER';
  timezone: string;
  address: string;
  signatories: [Signatory, Signatory, Signatory];
}

const DEFAULT_SIGNATORIES: [Signatory, Signatory, Signatory] = [
  { name: '', title: 'Timetable Incharge' },
  { name: '', title: 'Head of Department' },
  { name: '', title: 'Dean of Academic Affairs' },
];

const COMMON_TIMEZONES = [
  'Asia/Kolkata (UTC+5:30)',
  'UTC',
  'America/New_York (UTC-5:00)',
  'America/Chicago (UTC-6:00)',
  'America/Los_Angeles (UTC-8:00)',
  'Europe/London (UTC+0:00)',
  'Europe/Berlin (UTC+1:00)',
  'Asia/Dubai (UTC+4:00)',
  'Asia/Singapore (UTC+8:00)',
  'Asia/Tokyo (UTC+9:00)',
  'Australia/Sydney (UTC+10:00)',
];

export interface Step1ProfileProps {
  initialData?: Partial<Step1Data>;
  onValidityChange?: (isValid: boolean, reason?: string) => void;
  onAutosaveStatusChange?: (status: any, lastSavedAt?: Date | null) => void;
}

export const Step1Profile: React.FC<Step1ProfileProps> = ({
  initialData,
  onValidityChange,
  onAutosaveStatusChange,
}) => {
  const [formData, setFormData] = useState<Step1Data>(() => ({
    name: initialData?.name || '',
    code: initialData?.code || '',
    academicYear: initialData?.academicYear || '2026-2027',
    term: initialData?.term || 'ODD',
    timezone: initialData?.timezone || 'Asia/Kolkata (UTC+5:30)',
    address: initialData?.address || '',
    signatories: (initialData?.signatories && initialData.signatories.length === 3
      ? initialData.signatories
      : DEFAULT_SIGNATORIES) as [Signatory, Signatory, Signatory],
  }));

  const { status, lastSavedAt, getStoredDraft } = useWizardAutosave({
    stepIndex: 1,
    data: { institution: formData },
  });

  // Rehydrate draft if present in localStorage
  useEffect(() => {
    const draft = getStoredDraft();
    if (draft && draft.institution) {
      setFormData((prev) => ({
        ...prev,
        ...draft.institution,
      }));
    }
  }, [getStoredDraft]);

  useEffect(() => {
    onAutosaveStatusChange?.(status, lastSavedAt);
  }, [status, lastSavedAt, onAutosaveStatusChange]);

  // Validation logic: name, code (2-8 chars), academicYear, >= 2 signatories with non-empty name
  useEffect(() => {
    const isNameValid = formData.name.trim().length >= 2;
    const isCodeValid = /^[a-zA-Z0-9_-]{2,10}$/.test(formData.code.trim());
    const isYearValid = formData.academicYear.trim().length >= 4;
    const validSignatoriesCount = formData.signatories.filter((s) => s.name.trim().length >= 2).length;
    const isSignatoriesValid = validSignatoriesCount >= 2;

    let reason = '';
    if (!isNameValid) reason = 'Institution name must be at least 2 characters';
    else if (!isCodeValid) reason = 'Institution code must be 2-10 alphanumeric characters';
    else if (!isYearValid) reason = 'Academic year is required';
    else if (!isSignatoriesValid) reason = 'At least 2 official signatories are required for wall charts';

    const isValid = isNameValid && isCodeValid && isYearValid && isSignatoriesValid;
    onValidityChange?.(isValid, reason);
  }, [formData, onValidityChange]);

  const updateSignatory = (index: 0 | 1 | 2, field: 'name' | 'title', val: string) => {
    setFormData((prev) => {
      const nextSigs = [...prev.signatories] as [Signatory, Signatory, Signatory];
      nextSigs[index] = { ...nextSigs[index], [field]: val };
      return { ...prev, signatories: nextSigs };
    });
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      {/* Step Header */}
      <div className="border-b border-hairline pb-4">
        <h2 className="text-lg sm:text-xl font-bold text-primary tracking-tight">
          Institutional Profile & Attestation
        </h2>
        <p className="text-xs text-secondary mt-1">
          Establishes campus identity, academic calendar metadata, and authorized signatories for official publication wall charts.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Institution Name */}
        <div className="space-y-1.5 md:col-span-2">
          <label htmlFor="inst-name" className="text-xs font-semibold text-primary flex items-center gap-1.5">
            <Building className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span>Institution Name *</span>
          </label>
          <input
            id="inst-name"
            type="text"
            required
            placeholder="e.g. Apex Institute of Technology"
            value={formData.name}
            onChange={(e) => setFormData((p) => ({ ...p, name: e.target.value }))}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-hairline bg-surface text-primary text-xs focus:ring-2 focus:ring-primary focus:outline-hidden"
          />
        </div>

        {/* Institution Code */}
        <div className="space-y-1.5">
          <label htmlFor="inst-code" className="text-xs font-semibold text-primary flex items-center gap-1.5">
            <span className="font-mono text-muted text-xs">#</span>
            <span>Institution Code * (2–8 characters)</span>
          </label>
          <input
            id="inst-code"
            type="text"
            required
            maxLength={10}
            placeholder="e.g. AIT"
            value={formData.code}
            onChange={(e) => setFormData((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-hairline bg-surface text-primary font-mono text-xs uppercase focus:ring-2 focus:ring-primary focus:outline-hidden"
          />
        </div>

        {/* Academic Year */}
        <div className="space-y-1.5">
          <label htmlFor="inst-year" className="text-xs font-semibold text-primary flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span>Academic Year *</span>
          </label>
          <select
            id="inst-year"
            value={formData.academicYear}
            onChange={(e) => setFormData((p) => ({ ...p, academicYear: e.target.value }))}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-hairline bg-surface text-primary text-xs focus:ring-2 focus:ring-primary focus:outline-hidden"
          >
            <option value="2026-2027">2026–2027</option>
            <option value="2025-2026">2025–2026</option>
            <option value="2024-2025">2024–2025</option>
            <option value="2027-2028">2027–2028</option>
          </select>
        </div>

        {/* Term / Semester Segmented Pill */}
        <div className="space-y-1.5 md:col-span-2">
          <label className="text-xs font-semibold text-primary">Academic Term *</label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['ODD', 'EVEN', 'ANNUAL', 'SUMMER'] as const).map((t) => (
              <Button
                key={t}
                type="button"
                variant={formData.term === t ? 'default' : 'outline'}
                size="sm"
                onClick={() => setFormData((p) => ({ ...p, term: t }))}
                className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors flex items-center justify-center ${
                  formData.term === t
                    ? 'border-primary bg-primary text-surface shadow-2xs'
                    : 'border-hairline bg-surface text-secondary hover:bg-elevated'
                }`}
              >
                {t} TERM
              </Button>
            ))}
          </div>
        </div>

        {/* Timezone */}
        <div className="space-y-1.5 md:col-span-2">
          <label htmlFor="inst-tz" className="text-xs font-semibold text-primary flex items-center gap-1.5">
            <Globe className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span>Campus Timezone</span>
          </label>
          <select
            id="inst-tz"
            value={formData.timezone}
            onChange={(e) => setFormData((p) => ({ ...p, timezone: e.target.value }))}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-lg border border-hairline bg-surface text-primary text-xs focus:ring-2 focus:ring-primary focus:outline-hidden"
          >
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        {/* Physical Address */}
        <div className="space-y-1.5 md:col-span-2">
          <label htmlFor="inst-address" className="text-xs font-semibold text-primary flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 text-muted" aria-hidden="true" />
            <span>Campus Address (Optional)</span>
          </label>
          <textarea
            id="inst-address"
            rows={2}
            placeholder="Aryabhata Academic Complex, Knowledge City, Bangalore"
            value={formData.address}
            onChange={(e) => setFormData((p) => ({ ...p, address: e.target.value }))}
            className="w-full px-3.5 py-2 rounded-lg border border-hairline bg-surface text-primary text-xs focus:ring-2 focus:ring-primary focus:outline-hidden"
          />
        </div>
      </div>

      {/* Official Signatories Section */}
      <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-4">
        <div className="flex items-center space-x-2">
          <Award className="h-4 w-4 text-primary" aria-hidden="true" />
          <h3 className="text-xs sm:text-sm font-bold text-primary tracking-tight">
            Official Publication Signatories (A4 Wall Chart Attestation)
          </h3>
        </div>
        <p className="text-xs text-secondary">
          Enter at least 2 signatories whose names and titles will be rendered in the official attestation block of exported PDF charts.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          {([0, 1, 2] as const).map((idx) => (
            <div key={idx} className="p-3.5 rounded-lg border border-hairline bg-elevated/30 space-y-2">
              <span className="text-[10px] font-mono font-bold text-muted uppercase">
                Signatory #{idx + 1}
              </span>
              <div>
                <label htmlFor={`sig-title-${idx}`} className="text-[11px] text-muted block mb-1">
                  Title
                </label>
                <input
                  id={`sig-title-${idx}`}
                  type="text"
                  value={formData.signatories[idx]?.title || ''}
                  onChange={(e) => updateSignatory(idx, 'title', e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-md border border-hairline bg-surface text-xs text-primary font-medium focus:ring-2 focus:ring-primary focus:outline-hidden"
                />
              </div>
              <div>
                <label htmlFor={`sig-name-${idx}`} className="text-[11px] text-muted block mb-1">
                  Full Name *
                </label>
                <input
                  id={`sig-name-${idx}`}
                  type="text"
                  placeholder="e.g. Dr. A. Rao"
                  value={formData.signatories[idx]?.name || ''}
                  onChange={(e) => updateSignatory(idx, 'name', e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 py-1.5 rounded-md border border-hairline bg-surface text-xs text-primary focus:ring-2 focus:ring-primary focus:outline-hidden"
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
