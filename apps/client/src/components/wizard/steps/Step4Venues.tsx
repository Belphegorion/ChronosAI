import React, { useState, useEffect, useCallback } from 'react';
import { DoorOpen, Plus, Trash2, Upload, Loader2, Ban, Shield } from 'lucide-react';
import { Button } from '../../ui/button';
import {
  fetchVenueTypes,
  createVenueTypeApi,
  fetchVenues,
  createVenueApi,
  updateVenueApi,
  deleteVenueApi,
} from '../../../lib/api';
import { useWizardAutosave } from '../../../hooks/useWizardAutosave';
import { CsvImportModal } from '../CsvImportModal';

export interface Step4VenuesProps {
  days?: number[];
  slotsPerDay?: number;
  onValidityChange?: (isValid: boolean, reason?: string) => void;
  onAutosaveStatusChange?: (status: any, lastSavedAt?: Date | null) => void;
}

export const Step4Venues: React.FC<Step4VenuesProps> = ({
  days = [1, 2, 3, 4, 5],
  slotsPerDay = 7,
  onValidityChange,
  onAutosaveStatusChange,
}) => {
  const [venueTypes, setVenueTypes] = useState<any[]>([]);
  const [venues, setVenues] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Modals & form state
  const [showCsvModal, setShowCsvModal] = useState<boolean>(false);
  const [showAddType, setShowAddType] = useState<boolean>(false);
  const [showAddVenue, setShowAddVenue] = useState<boolean>(false);
  const [togglingVenueId, setTogglingVenueId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Venue Type form
  const [newType, setNewType] = useState({ name: '', code: '', isSpecialized: false });

  // Venue form
  const [newVenue, setNewVenue] = useState<{
    code: string;
    name: string;
    building: string;
    floor: number;
    capacity: number;
    venueTypeId: string;
    isSpare: boolean;
    equipmentTags: string;
    unavailableSlots: Array<{ day: number; slot: number }>;
  }>({
    code: '',
    name: '',
    building: 'Main Block',
    floor: 1,
    capacity: 60,
    venueTypeId: '',
    isSpare: false,
    equipmentTags: 'PROJECTOR, WHITEBOARD',
    unavailableSlots: [],
  });

  const { status, lastSavedAt } = useWizardAutosave({
    stepIndex: 4,
    data: { venuesCount: venues.length },
  });

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [vTypes, vList] = await Promise.all([
        fetchVenueTypes().catch(() => []),
        fetchVenues().catch(() => []),
      ]);
      setVenueTypes(vTypes);
      setVenues(vList);

      if (vTypes.length > 0) {
        setNewVenue((p) => (p.venueTypeId ? p : { ...p, venueTypeId: vTypes[0]._id || vTypes[0].id }));
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    onAutosaveStatusChange?.(status, lastSavedAt);
  }, [status, lastSavedAt, onAutosaveStatusChange]);

  // Validation: at least 1 venue type and 1 venue
  useEffect(() => {
    const hasType = venueTypes.length >= 1;
    const hasVenue = venues.length >= 1;
    const hasPrimaryVenue = venues.some((v) => !v.isSpare);

    let reason = '';
    if (!hasType) reason = 'Define at least one facility/venue type';
    else if (!hasVenue) reason = 'Add at least one classroom or specialized facility';
    else if (!hasPrimaryVenue) reason = 'Designate at least one primary classroom or facility (spare venues cannot be the sole venue)';

    const isValid = hasType && hasVenue && hasPrimaryVenue;
    onValidityChange?.(isValid, reason);
  }, [venueTypes, venues, onValidityChange]);

  const handleAddVenueType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newType.name || !newType.code) return;
    try {
      await createVenueTypeApi(newType);
      setNewType({ name: '', code: '', isSpecialized: false });
      setShowAddType(false);
      loadAll();
    } catch (err: any) {
      alert(err.message || 'Failed to add venue type');
    }
  };

  const handleAddVenue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVenue.code || !newVenue.name || !newVenue.venueTypeId || !newVenue.capacity) return;
    setActionError(null);
    try {
      const tags = newVenue.equipmentTags
        .split(',')
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean);

      await createVenueApi({
        code: newVenue.code,
        name: newVenue.name,
        building: newVenue.building,
        floor: newVenue.floor,
        capacity: newVenue.capacity,
        venueTypeId: newVenue.venueTypeId,
        isSpare: newVenue.isSpare,
        equipmentTags: tags,
        unavailableSlots: newVenue.unavailableSlots,
      });

      setNewVenue((p) => ({
        ...p,
        code: '',
        name: '',
        isSpare: false,
        unavailableSlots: [],
      }));
      setShowAddVenue(false);
      loadAll();
    } catch (err: any) {
      setActionError(err.message || 'Failed to add venue');
    }
  };

  const handleToggleSpare = async (venue: any) => {
    const id = venue._id || venue.id;
    setActionError(null);
    setTogglingVenueId(id);
    try {
      await updateVenueApi(id, { isSpare: !venue.isSpare });
      await loadAll();
    } catch (err: any) {
      setActionError(err.message || 'Failed to update venue spare designation');
    } finally {
      setTogglingVenueId(null);
    }
  };

  const toggleUnavailableSlot = (day: number, slot: number) => {
    setNewVenue((prev) => {
      const exists = prev.unavailableSlots.some((s) => s.day === day && s.slot === slot);
      const nextSlots = exists
        ? prev.unavailableSlots.filter((s) => !(s.day === day && s.slot === slot))
        : [...prev.unavailableSlots, { day, slot }];
      return { ...prev, unavailableSlots: nextSlots };
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Step Header */}
      <div className="border-b border-hairline pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-primary tracking-tight">
            Venues, Laboratories & Specialized Facilities
          </h2>
          <p className="text-xs text-secondary mt-1">
            Configure classrooms, computer labs, and engineering workshops with seating capacity and maintenance blackout calendars.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowCsvModal(true)}
            className="min-h-[44px] sm:min-h-[36px] text-xs font-semibold"
          >
            <Upload className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
            <span>Upload Venues CSV</span>
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="py-12 flex flex-col items-center justify-center text-secondary gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-primary" aria-hidden="true" />
          <span className="text-xs font-mono">Loading venue inventory...</span>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Section 1: Venue Types */}
          <div className="border border-hairline rounded-xl bg-surface p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-primary tracking-tight">
                  Facility & Venue Types ({venueTypes.length})
                </h3>
                <p className="text-xs text-secondary mt-0.5">
                  Categorizes spaces (e.g. Computer Lab, Lecture Hall) for curriculum mapping.
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setShowAddType(!showAddType)}
                className="min-h-[44px] sm:min-h-[32px] px-2 shrink-0 text-xs font-semibold text-primary hover:text-muted hover:bg-transparent border-transparent flex items-center gap-1"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Type</span>
              </Button>
            </div>

            {/* Add Type Form */}
            {showAddType && (
              <form onSubmit={handleAddVenueType} className="p-3.5 rounded-lg border border-hairline bg-elevated/40 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div>
                  <label htmlFor="venue-type-name" className="text-[11px] text-muted block mb-1">Type Name *</label>
                  <input
                    id="venue-type-name"
                    type="text"
                    required
                    placeholder="e.g. Computer Lab"
                    value={newType.name}
                    onChange={(e) => setNewType((p) => ({ ...p, name: e.target.value }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                  />
                </div>
                <div>
                  <label htmlFor="venue-type-code" className="text-[11px] text-muted block mb-1">Code *</label>
                  <input
                    id="venue-type-code"
                    type="text"
                    required
                    placeholder="e.g. COMPUTER_LAB"
                    value={newType.code}
                    onChange={(e) => setNewType((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary uppercase"
                  />
                </div>
                <div className="flex items-center gap-2 min-h-[44px] sm:min-h-[38px]">
                  <input
                    id="is-spec"
                    type="checkbox"
                    checked={newType.isSpecialized}
                    onChange={(e) => setNewType((p) => ({ ...p, isSpecialized: e.target.checked }))}
                    className="h-4 w-4 rounded border-hairline text-primary"
                  />
                  <label htmlFor="is-spec" className="text-xs text-secondary select-none cursor-pointer">
                    Specialized Facility
                  </label>
                </div>
                <Button
                  type="submit"
                  className="min-h-[44px] sm:min-h-[38px] px-3 font-semibold text-xs"
                >
                  Save Type
                </Button>
              </form>
            )}

            {/* Venue Types Chips */}
            <div className="flex flex-wrap gap-2">
              {venueTypes.map((vt) => (
                <div
                  key={vt._id || vt.id}
                  className="px-3 py-1.5 rounded-lg border border-hairline bg-elevated/40 flex items-center gap-2 text-xs"
                >
                  <span className="font-mono font-bold text-primary">{vt.code}</span>
                  <span className="text-secondary">{vt.name}</span>
                  {vt.isSpecialized && (
                    <span className="text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-primary text-surface">
                      Specialized
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Section 2: Venues Inventory */}
          <div className="border border-hairline rounded-md bg-surface p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <DoorOpen className="h-4 w-4 text-primary" aria-hidden="true" />
                <h3 className="text-sm font-bold text-primary tracking-tight">
                  Venues & Facilities ({venues.length})
                </h3>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono bg-elevated text-secondary border border-hairline">
                  {venues.filter((v) => !v.isSpare).length} Primary
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/25">
                  <Shield className="h-3 w-3" aria-hidden="true" />
                  {venues.filter((v) => Boolean(v.isSpare)).length} Spare
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setActionError(null);
                    setNewVenue((p) => ({ ...p, isSpare: false }));
                    setShowAddVenue(!showAddVenue || newVenue.isSpare);
                  }}
                  disabled={venueTypes.length === 0}
                  className="min-h-[44px] sm:min-h-[36px] px-2.5 text-xs font-semibold text-primary hover:text-muted hover:bg-elevated/40 border-transparent flex items-center gap-1 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Venue</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setActionError(null);
                    setNewVenue((p) => ({ ...p, isSpare: true }));
                    setShowAddVenue(true);
                  }}
                  disabled={venueTypes.length === 0}
                  className="min-h-[44px] sm:min-h-[36px] px-2.5 text-xs font-semibold border-amber-500/30 text-amber-800 dark:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 flex items-center gap-1 disabled:opacity-40"
                >
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Spare Venue</span>
                </Button>
              </div>
            </div>

            {actionError && (
              <div
                role="alert"
                className="p-3 rounded-md border border-red-500/30 bg-red-500/10 text-xs font-mono text-red-700 dark:text-red-300"
              >
                {actionError}
              </div>
            )}

            {/* Add Venue Modal / Card */}
            {showAddVenue && (
              <form onSubmit={handleAddVenue} className="p-4 rounded-md border border-hairline bg-elevated/30 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="venue-code-input" className="text-2xs text-muted block mb-1">Venue Code *</label>
                    <input
                      id="venue-code-input"
                      type="text"
                      required
                      placeholder="LH-101"
                      value={newVenue.code}
                      onChange={(e) => setNewVenue((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-base sm:text-xs font-mono text-primary"
                    />
                  </div>
                  <div>
                    <label htmlFor="venue-name-input" className="text-2xs text-muted block mb-1">Venue Name *</label>
                    <input
                      id="venue-name-input"
                      type="text"
                      required
                      placeholder="Alan Turing Auditorium"
                      value={newVenue.name}
                      onChange={(e) => setNewVenue((p) => ({ ...p, name: e.target.value }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-base sm:text-xs text-primary"
                    />
                  </div>
                  <div>
                    <label htmlFor="venue-type-select" className="text-[11px] text-muted block mb-1">Facility Type *</label>
                    <select
                      id="venue-type-select"
                      value={newVenue.venueTypeId}
                      onChange={(e) => setNewVenue((p) => ({ ...p, venueTypeId: e.target.value }))}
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
                    <label htmlFor="venue-building-input" className="text-[11px] text-muted block mb-1">Building</label>
                    <input
                      id="venue-building-input"
                      type="text"
                      placeholder="Aryabhata Block"
                      value={newVenue.building}
                      onChange={(e) => setNewVenue((p) => ({ ...p, building: e.target.value }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                    />
                  </div>
                  <div>
                    <label htmlFor="venue-capacity-input" className="text-[11px] text-muted block mb-1">Seating Capacity *</label>
                    <input
                      id="venue-capacity-input"
                      type="number"
                      min={10}
                      required
                      value={Number.isFinite(newVenue.capacity) ? newVenue.capacity : ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setNewVenue((p) => ({
                          ...p,
                          capacity: raw === '' ? ('' as unknown as number) : parseInt(raw, 10) || 10,
                        }));
                      }}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs font-mono text-primary"
                    />
                  </div>
                  <div>
                    <label htmlFor="venue-tags-input" className="text-[11px] text-muted block mb-1">Equipment Tags (comma separated)</label>
                    <input
                      id="venue-tags-input"
                      type="text"
                      placeholder="PROJECTOR, SMART_BOARD"
                      value={newVenue.equipmentTags}
                      onChange={(e) => setNewVenue((p) => ({ ...p, equipmentTags: e.target.value }))}
                      className="w-full min-h-[44px] sm:min-h-[38px] px-2.5 rounded border border-hairline bg-surface text-xs text-primary"
                    />
                  </div>
                </div>

                {/* Spare / Overflow Venue Designation */}
                <div className="rounded-md border border-hairline bg-surface p-3 flex items-start gap-3">
                  <input
                    id="venue-is-spare-checkbox"
                    type="checkbox"
                    checked={newVenue.isSpare}
                    onChange={(e) => setNewVenue((p) => ({ ...p, isSpare: e.target.checked }))}
                    className="mt-0.5 h-4 w-4 rounded border-hairline accent-amber-600 focus-visible:outline-2 focus-visible:outline-offset-2"
                  />
                  <div className="space-y-0.5">
                    <label htmlFor="venue-is-spare-checkbox" className="text-xs font-semibold text-primary cursor-pointer flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                      <span>Designate as Spare / Overflow / Backup Venue</span>
                    </label>
                    <p className="text-[11px] text-muted leading-relaxed">
                      Reserved under normal schedules and automatically prioritized when primary venues go under maintenance or overflow.
                    </p>
                  </div>
                </div>

                {/* Click-to-Block Maintenance Slots Mini Grid */}
                <div className="space-y-2 pt-2 border-t border-hairline">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-semibold text-primary block">
                        Maintenance Blackout Windows (Click cell to block/unblock)
                      </span>
                      <span className="text-[11px] text-muted">
                        Blocked slots will never be scheduled by solver for this venue.
                      </span>
                    </div>
                    <span className="text-[11px] font-mono text-red-600 dark:text-red-400 font-semibold">
                      {newVenue.unavailableSlots.length} Blocked Slots
                    </span>
                  </div>

                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="Venue Maintenance Schedule Grid"
                    className="overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                  >
                    <div
                      className="grid gap-1 border border-hairline p-2 rounded-lg bg-surface min-w-[340px]"
                      style={{ gridTemplateColumns: `60px repeat(${days.length}, minmax(0, 1fr))` }}
                    >
                      <div className="text-[10px] font-mono text-muted text-center py-1">Slot</div>
                      {days.map((d) => (
                        <div key={d} className="text-[10px] font-mono font-bold text-muted text-center py-1">
                          Day {d}
                        </div>
                      ))}

                      {Array.from({ length: slotsPerDay }, (_, slotIdx) => (
                        <React.Fragment key={`row-${slotIdx}`}>
                          <div className="text-[10px] font-mono text-muted flex items-center justify-center bg-elevated/40 rounded">
                            P{slotIdx + 1}
                          </div>
                          {days.map((d) => {
                            const isBlocked = newVenue.unavailableSlots.some(
                              (s) => s.day === d && s.slot === slotIdx
                            );
                            return (
                              <Button
                                key={`cell-${d}-${slotIdx}`}
                                type="button"
                                variant="outline"
                                onClick={() => toggleUnavailableSlot(d, slotIdx)}
                                aria-label={`Toggle maintenance slot Day ${d} Period ${slotIdx + 1}`}
                                className={`min-h-[44px] sm:min-h-[32px] rounded text-[10px] font-mono font-semibold transition-colors flex items-center justify-center ${
                                  isBlocked
                                    ? 'bg-red-500/20 text-red-600 dark:text-red-400 border border-red-500/30'
                                    : 'bg-elevated/30 hover:bg-elevated text-faint hover:text-secondary'
                                }`}
                              >
                                {isBlocked ? <Ban className="h-3 w-3" aria-hidden="true" /> : 'Free'}
                              </Button>
                            );
                          })}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowAddVenue(false)}
                    className="min-h-[44px] sm:min-h-[38px] px-3 text-xs font-semibold"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="min-h-[44px] sm:min-h-[38px] px-4 font-semibold text-xs"
                  >
                    Save Venue
                  </Button>
                </div>
              </form>
            )}

            {/* Venues Table */}
            {venues.length === 0 ? (
              <p className="text-xs text-muted font-mono p-3 rounded bg-elevated/20 text-center">
                Zero venues created. Add classrooms or upload a CSV to proceed.
              </p>
            ) : (
              <div>
                {/* Desktop Table View */}
                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Physical Venues Table"
                  className="hidden md:block overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
                >
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-hairline font-mono text-[11px] text-muted">
                        <th className="py-2 px-3">Code</th>
                        <th className="py-2 px-3">Venue Name</th>
                        <th className="py-2 px-3">Role</th>
                        <th className="py-2 px-3">Building / Floor</th>
                        <th className="py-2 px-3">Capacity</th>
                        <th className="py-2 px-3">Equipment</th>
                        <th className="py-2 px-3">Maintenance</th>
                        <th className="py-2 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {venues.map((v) => {
                        const venueId = v._id || v.id;
                        const isToggling = togglingVenueId === venueId;
                        const isSpare = Boolean(v.isSpare);
                        return (
                          <tr key={venueId} className="hover:bg-elevated/20">
                            <td className="py-2.5 px-3 font-mono font-bold text-primary">{v.code}</td>
                            <td className="py-2.5 px-3 font-medium text-secondary">{v.name}</td>
                            <td className="py-2.5 px-3">
                              <button
                                type="button"
                                disabled={isToggling}
                                onClick={() => handleToggleSpare(v)}
                                aria-pressed={isSpare}
                                aria-label={`Toggle spare status for ${v.code} (currently ${isSpare ? 'Spare / Backup' : 'Primary'})`}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded text-[11px] font-mono font-semibold border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
                                  isSpare
                                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30 hover:bg-amber-500/25'
                                    : 'bg-elevated text-secondary border-hairline hover:bg-elevated/80'
                                }`}
                              >
                                {isSpare && <Shield className="h-3 w-3" aria-hidden="true" />}
                                <span>{isToggling ? 'Updating...' : isSpare ? 'Spare / Backup' : 'Primary'}</span>
                              </button>
                            </td>
                            <td className="py-2.5 px-3 text-muted">
                              {v.building || 'Main'} • Fl {v.floor || 1}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-primary">{v.capacity} Seats</td>
                            <td className="py-2.5 px-3 text-muted">
                              {(v.equipmentTags || []).join(', ') || 'Standard'}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-xs">
                              {v.unavailableSlots && v.unavailableSlots.length > 0 ? (
                                <span className="text-red-600 dark:text-red-400">
                                  {v.unavailableSlots.length} slots
                                </span>
                              ) : (
                                <span className="text-muted">None</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={async () => {
                                  await deleteVenueApi(venueId);
                                  loadAll();
                                }}
                                aria-label={`Delete venue ${v.code}`}
                                className="text-muted hover:text-red-600 hover:bg-red-500/10 border-transparent min-h-[44px] min-w-[44px] inline-flex items-center justify-center"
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
                  {venues.map((v) => {
                    const venueId = v._id || v.id;
                    const isToggling = togglingVenueId === venueId;
                    const isSpare = Boolean(v.isSpare);
                    return (
                      <div
                        key={venueId}
                        className="p-3 rounded-lg border border-hairline bg-surface flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-bold text-primary bg-elevated px-1.5 py-0.5 rounded border border-hairline">
                              {v.code}
                            </span>
                            <span className="font-medium text-secondary truncate">{v.name}</span>
                            {isSpare && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30">
                                <Shield className="h-2.5 w-2.5" aria-hidden="true" />
                                Spare / Backup
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-muted font-mono">
                            {v.building || 'Main'} • Fl {v.floor || 1} • {v.capacity} Seats
                            {v.unavailableSlots && v.unavailableSlots.length > 0 && (
                              <span className="text-red-600 dark:text-red-400 ml-2">
                                ({v.unavailableSlots.length} blocked)
                              </span>
                            )}
                          </p>
                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => handleToggleSpare(v)}
                            aria-pressed={isSpare}
                            aria-label={`Toggle spare status for ${v.code} (currently ${isSpare ? 'Spare / Backup' : 'Primary'})`}
                            className="min-h-[44px] px-3 rounded border border-hairline bg-elevated/60 hover:bg-elevated text-xs font-mono font-semibold text-primary inline-flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2"
                          >
                            {isToggling ? 'Updating...' : isSpare ? 'Set as Primary' : 'Mark as Spare'}
                          </button>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={async () => {
                            await deleteVenueApi(venueId);
                            loadAll();
                          }}
                          aria-label={`Delete venue ${v.code}`}
                          className="text-muted hover:text-red-600 hover:bg-red-500/10 border-transparent shrink-0 min-h-[44px] min-w-[44px]"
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

      {/* CSV Import Modal */}
      <CsvImportModal
        entityType="venues"
        isOpen={showCsvModal}
        onClose={() => setShowCsvModal(false)}
        onSuccess={() => loadAll()}
      />
    </div>
  );
};
