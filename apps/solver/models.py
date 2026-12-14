"""
Asquare (A²) - Parameterized Solver Pydantic Models
Type schemas for the Google OR-Tools CP-SAT discrete optimization microservice.
"""

from typing import List, Optional, Dict, Any, Union
from pydantic import BaseModel, Field, model_validator


class TimeBreak(BaseModel):
    afterSlot: int = Field(..., description="Break occurs after this 1-indexed period index")
    minutes: Optional[int] = Field(default=60, description="Duration of break in minutes")
    durationMinutes: Optional[int] = Field(default=None, description="Alias for minutes")
    label: Optional[str] = Field(default="Break", description="Descriptive break label")

    @model_validator(mode="after")
    def unify_minutes(self):
        if self.durationMinutes is not None and self.minutes == 60:
            self.minutes = self.durationMinutes
        return self


class TimeConfig(BaseModel):
    days: List[int] = Field(..., description="Active academic day indices, e.g. [1, 2, 3, 4, 5]")
    dayStart: Optional[str] = Field(default="09:00", description="Start time in HH:mm")
    slotMinutes: Optional[int] = Field(default=60, description="Duration per slot in minutes")
    slotsPerDay: int = Field(..., ge=1, le=16, description="Number of periods per day")
    breaks: List[TimeBreak] = Field(default_factory=list, description="Configured break boundaries")


class UnavailableSlot(BaseModel):
    day: int
    slot: int


class Cohort(BaseModel):
    id: str
    code: str
    headcount: int = Field(gt=0)
    baseVenueId: Optional[str] = None


class StudentGroup(BaseModel):
    id: str
    cohortId: str
    code: str
    headcount: int = Field(gt=0)


class Educator(BaseModel):
    id: str
    name: str
    code: Optional[str] = None
    employeeCode: Optional[str] = None
    maxHoursPerDay: int = Field(default=8, ge=1)
    maxHoursPerWeek: int = Field(default=40, ge=1)
    unavailableSlots: List[UnavailableSlot] = Field(default_factory=list)
    preferredSlots: List[UnavailableSlot] = Field(default_factory=list)

    @model_validator(mode="after")
    def resolve_code(self):
        if not self.code and self.employeeCode:
            self.code = self.employeeCode
        elif not self.employeeCode and self.code:
            self.employeeCode = self.code
        elif not self.code and not self.employeeCode:
            self.code = self.id
            self.employeeCode = self.id
        return self


class Venue(BaseModel):
    id: str
    code: str
    capacity: int = Field(gt=0)
    venueTypeId: str
    isSpare: bool = False
    unavailableSlots: List[UnavailableSlot] = Field(default_factory=list)


class Course(BaseModel):
    id: str
    code: str
    name: Optional[str] = None
    type: Optional[str] = "THEORY"
    requiredVenueTypeId: Optional[str] = None


class CourseOffering(BaseModel):
    id: str
    courseId: Optional[str] = None
    courseCode: Optional[str] = None
    courseName: Optional[str] = None
    cohortId: str
    studentGroupId: Optional[str] = None
    educatorId: str
    electiveBasketId: Optional[str] = None
    sessionsPerWeek: int = Field(default=1, ge=1)
    sessionDurationSlots: int = Field(default=1, ge=1)
    requiredVenueTypeId: str
    pinnedVenueId: Optional[str] = None


class ElectiveBasket(BaseModel):
    id: str
    code: str
    courseIds: Optional[List[str]] = Field(default_factory=list)
    offeringIds: Optional[List[str]] = Field(default_factory=list)
    cohortIds: Optional[List[str]] = Field(default_factory=list)


class HODRule(BaseModel):
    id: str
    ruleType: str = Field(..., description="CONTIGUOUS_BLOCK | TEMPORAL_BLACKOUT | WEEKLY_QUOTA | DAILY_DISPERSION")
    courseOfferingId: Optional[str] = None
    offeringId: Optional[str] = None
    educatorId: Optional[str] = None
    targetDay: Optional[int] = None
    targetSlot: Optional[int] = None
    targetDuration: Optional[int] = None
    quotaCount: Optional[int] = None
    isHard: bool = True
    weight: float = 100.0
    active: Optional[bool] = True

    @model_validator(mode="after")
    def resolve_offering_id(self):
        if not self.offeringId and self.courseOfferingId:
            self.offeringId = self.courseOfferingId
        elif not self.courseOfferingId and self.offeringId:
            self.courseOfferingId = self.offeringId
        return self


class SoftWeights(BaseModel):
    minimizeEducatorGaps: float = 80.0
    balanceDailyLoad: float = 60.0
    honorPreferences: float = 40.0


class SolveOptions(BaseModel):
    timeLimitSeconds: int = Field(default=30, ge=1)
    searchWorkers: Optional[int] = Field(default=4, ge=1, le=32)
    randomSeed: Optional[int] = 42
    relativeGapLimit: Optional[float] = Field(default=0.0, ge=0.0, le=1.0)
    logSearchProgress: Optional[bool] = False
    maxMemoryMb: Optional[int] = Field(default=1536, ge=128, le=16384)
    incrementalMode: Optional[bool] = False
    stabilityWeight: Optional[float] = Field(default=20.0, ge=0.0)


class HintSession(BaseModel):
    courseOfferingId: str
    venueId: Optional[str] = None
    dayOfWeek: Optional[int] = None
    day: Optional[int] = None
    startSlotIndex: Optional[int] = None
    slot: Optional[int] = None
    durationSlots: Optional[int] = None
    duration: Optional[int] = None

    @model_validator(mode="after")
    def unify_coords(self):
        if self.dayOfWeek is None and self.day is not None:
            self.dayOfWeek = self.day
        elif self.day is None and self.dayOfWeek is not None:
            self.day = self.dayOfWeek
        if self.startSlotIndex is None and self.slot is not None:
            self.startSlotIndex = self.slot
        elif self.slot is None and self.startSlotIndex is not None:
            self.slot = self.startSlotIndex
        if self.durationSlots is None and self.duration is not None:
            self.durationSlots = self.duration
        elif self.duration is None and self.durationSlots is not None:
            self.duration = self.durationSlots
        return self


class SolveRequestPayload(BaseModel):
    institutionId: Optional[str] = "default-institution"
    timetableId: Optional[str] = None
    jobId: Optional[str] = None
    academicYear: Optional[str] = "2026-2027"
    term: Optional[str] = "ODD"
    timeConfig: TimeConfig
    cohorts: List[Cohort]
    studentGroups: List[StudentGroup] = Field(default_factory=list)
    educators: List[Educator]
    venues: List[Venue]
    courses: Optional[List[Course]] = Field(default_factory=list)
    offerings: List[CourseOffering]
    electiveBaskets: Optional[List[ElectiveBasket]] = Field(default_factory=list)
    hodRules: Optional[List[HODRule]] = Field(default_factory=list)
    dynamicRules: Optional[List[HODRule]] = Field(default_factory=list)
    softWeights: Optional[SoftWeights] = None
    softConstraintWeights: Optional[Dict[str, Any]] = None
    solveOptions: Optional[SolveOptions] = None
    timeLimitSeconds: Optional[int] = None
    warmStartSessions: Optional[List[HintSession]] = Field(default_factory=list)
    fixedSessions: Optional[List[HintSession]] = Field(default_factory=list)

    @model_validator(mode="after")
    def unify_rules_and_options(self):
        # Unify dynamicRules and hodRules
        if self.dynamicRules and not self.hodRules:
            self.hodRules = self.dynamicRules
        elif self.hodRules and not self.dynamicRules:
            self.dynamicRules = self.hodRules

        # Unify softConstraintWeights
        if self.softConstraintWeights and not self.softWeights:
            self.softWeights = SoftWeights(
                minimizeEducatorGaps=float(self.softConstraintWeights.get("minimizeEducatorGaps", 80.0)),
                balanceDailyLoad=float(self.softConstraintWeights.get("balanceDailyLoad", 60.0)),
                honorPreferences=float(
                    self.softConstraintWeights.get("honorEducatorPreferences",
                        self.softConstraintWeights.get("honorPreferences", 40.0))
                ),
            )
        elif not self.softWeights:
            self.softWeights = SoftWeights()

        # Unify timeLimitSeconds
        if self.timeLimitSeconds and not self.solveOptions:
            self.solveOptions = SolveOptions(timeLimitSeconds=self.timeLimitSeconds)
        elif not self.solveOptions:
            self.solveOptions = SolveOptions()
        elif self.timeLimitSeconds:
            self.solveOptions.timeLimitSeconds = self.timeLimitSeconds

        return self


class SolveResultSession(BaseModel):
    courseOfferingId: str
    courseId: Optional[str] = None
    educatorId: str
    venueId: str
    cohortId: str
    studentGroupId: Optional[str] = None
    dayOfWeek: int
    day: int
    startSlotIndex: int
    slot: int
    durationSlots: int
    duration: int
    sessionType: str = "LECTURE"


class SolverMetrics(BaseModel):
    status: str
    solveTimeMs: float
    firstSolutionTimeMs: Optional[float] = None
    objectiveValue: float = 0.0
    gapPercent: float = 0.0
    bestBound: Optional[float] = None
    buildTimeMs: Optional[float] = None
    numVariables: Optional[int] = None
    numConstraints: Optional[int] = None
    retainedFromWarmStart: Optional[int] = None
    peakMemoryMb: Optional[float] = None


class SolveResult(BaseModel):
    status: str  # "OPTIMAL" | "FEASIBLE" | "INFEASIBLE" | "TIMEOUT" | "UNKNOWN" | "MODEL_INVALID" | "CANCELLED"
    solveTimeMs: float
    objectiveValue: float = 0.0
    gapPercent: float = 0.0
    sessions: List[SolveResultSession] = Field(default_factory=list)
    metrics: Optional[SolverMetrics] = None
    musExplanation: Optional[str] = None
    conflictingRuleIds: Optional[List[str]] = None
    musCoreRuleIds: Optional[List[str]] = None
    diagnostics: Optional[Dict[str, Any]] = None


class SolveJobStatusResponse(BaseModel):
    jobId: str
    status: str  # "QUEUED" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED" | "TIMED_OUT"
    progress: int = 0
    phase: str = "queued"
    createdAt: float
    startedAt: Optional[float] = None
    completedAt: Optional[float] = None
    result: Optional[SolveResult] = None
    error: Optional[str] = None
