import { z } from 'zod';
import { DateKeySchema } from './calendar.js';

export const SandwichModeSchema = z.enum([
  'NONE',
  'ENCLOSED_ONLY',
  'ENCLOSED_AND_ADJACENT',
]);
export type SandwichMode = z.infer<typeof SandwichModeSchema>;

export const LeaveDurationModeSchema = z.enum([
  'FULL_DAY',
  'HALF_DAY',
  'PERIOD_WISE',
]);
export type LeaveDurationMode = z.infer<typeof LeaveDurationModeSchema>;

export const HalfDaySessionSchema = z.enum(['FIRST_HALF', 'SECOND_HALF']);
export type HalfDaySession = z.infer<typeof HalfDaySessionSchema>;

export const LeaveCategorySchema = z.enum([
  'CASUAL',
  'MEDICAL',
  'EARNED',
  'DUTY',
  'SPECIAL_CASUAL',
  'RESTRICTED_HOLIDAY',
  'COMP_OFF',
  'PARENTAL',
  'UNPAID',
  'OTHER',
]);
export type LeaveCategory = z.infer<typeof LeaveCategorySchema>;

export const LeaveAccrualModeSchema = z.enum([
  'FIXED_ANNUAL',
  'MONTHLY_PRO_RATA',
  'ON_DEMAND_EARNED',
]);
export type LeaveAccrualMode = z.infer<typeof LeaveAccrualModeSchema>;

export const SubstitutionWeightsSchema = z.object({
  sameDepartment: z.number().min(0).max(200).default(30),
  qualifiedCourse: z.number().min(0).max(200).default(40),
  cohortFamiliarity: z.number().min(0).max(200).default(20),
  lowDailyLoad: z.number().min(0).max(100).default(5),
  equityPenaltyPerSub: z.number().min(0).max(100).default(12),
  consecutivePenalty: z.number().min(0).max(100).default(15),
  unavailableSlotPenalty: z.number().min(0).max(200).default(20),
});
export type SubstitutionWeights = z.infer<typeof SubstitutionWeightsSchema>;

export const InstitutionLeaveSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  requireSubstituteBeforeApproval: z.boolean().default(false),
  allowTeacherPeerProposal: z.boolean().default(true),
  peerAcceptanceRequired: z.boolean().default(false),
  maxSubstitutionsPerEducatorPerWeek: z.number().int().min(1).max(30).default(4),
  maxConsecutiveHoursAfterSub: z.number().int().min(2).max(10).default(3),
  hodLeaveApproverRole: z.literal('ADMIN').default('ADMIN'),
  fallbackApproverUserId: z.string().optional(),
  multiTierThresholdDays: z.number().min(0).max(60).default(5),
  halfDaySplitSlot: z.number().int().min(1).max(15).optional(),
  substitutionWeights: SubstitutionWeightsSchema.default({
    sameDepartment: 30,
    qualifiedCourse: 40,
    cohortFamiliarity: 20,
    lowDailyLoad: 5,
    equityPenaltyPerSub: 12,
    consecutivePenalty: 15,
    unavailableSlotPenalty: 20,
  }),
});
export type InstitutionLeaveSettings = z.infer<typeof InstitutionLeaveSettingsSchema>;

export function cloneDefaultInstitutionLeaveSettings(): InstitutionLeaveSettings {
  return {
    enabled: true,
    requireSubstituteBeforeApproval: false,
    allowTeacherPeerProposal: true,
    peerAcceptanceRequired: false,
    maxSubstitutionsPerEducatorPerWeek: 4,
    maxConsecutiveHoursAfterSub: 3,
    hodLeaveApproverRole: 'ADMIN',
    multiTierThresholdDays: 5,
    substitutionWeights: {
      sameDepartment: 30,
      qualifiedCourse: 40,
      cohortFamiliarity: 20,
      lowDailyLoad: 5,
      equityPenaltyPerSub: 12,
      consecutivePenalty: 15,
      unavailableSlotPenalty: 20,
    },
  };
}

export const LeaveApproverRoleSchema = z.enum(['HOD', 'ADMIN']);
export type LeaveApproverRole = z.infer<typeof LeaveApproverRoleSchema>;

export const LeavePolicyConfigSchema = z.object({
  _id: z.string().optional(),
  id: z.string().optional(),
  institutionId: z.string().optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(24)
    .regex(/^[A-Za-z0-9_]+$/, 'Leave code must be uppercase alphanumeric or underscore')
    .transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  category: LeaveCategorySchema.default('CASUAL'),
  isActive: z.boolean().default(true),
  isPaid: z.boolean().default(true),
  annualQuotaDays: z.number().min(0).max(365).default(8),
  isUncapped: z.boolean().default(false),
  accrualMode: LeaveAccrualModeSchema.default('FIXED_ANNUAL'),
  allowCarryForward: z.boolean().default(false),
  maxCarryForwardDays: z.number().min(0).max(365).default(0),
  maxAccumulationDays: z.number().min(0).max(365).default(300),
  allowHalfDay: z.boolean().default(true),
  allowPeriodWise: z.boolean().default(false),
  sandwichMode: SandwichModeSchema.default('NONE'),
  includeHalfWorkingDayAs: z.enum(['HALF', 'FULL']).default('FULL'),
  minNoticeDays: z.number().int().min(0).max(90).default(0),
  allowRetroactive: z.boolean().default(false),
  maxRetroactiveDays: z.number().int().min(0).max(60).default(3),
  maxConsecutiveDays: z.number().int().min(1).max(365).optional(),
  requiresDocument: z.boolean().default(false),
  requireDocumentAfterDays: z.number().min(0).max(60).optional(),
  requiresMatchingRestrictedHoliday: z.boolean().default(false),
  multiTierThresholdDaysOverride: z.number().min(0).max(60).optional(),
  approvalChain: z.array(LeaveApproverRoleSchema).min(1).max(2).default(['HOD']),
  allowCombineWithCodes: z.array(z.string().trim().toUpperCase()).default([]),
  eligibleEmploymentTypes: z.array(z.enum(['PERMANENT', 'CONTRACT', 'VISITING', 'ADJUNCT'])).default([]),
  sortOrder: z.number().int().min(0).max(1000).default(10),
});
export type LeavePolicyConfig = z.infer<typeof LeavePolicyConfigSchema>;

export const UpsertLeavePoliciesRequestSchema = z.object({
  leaveSettings: InstitutionLeaveSettingsSchema.optional(),
  policies: z.array(LeavePolicyConfigSchema).min(1, 'At least one leave policy is required'),
});
export type UpsertLeavePoliciesRequest = z.infer<typeof UpsertLeavePoliciesRequestSchema>;

export const PeriodSelectionSchema = z.object({
  dateKey: DateKeySchema,
  periods: z.array(z.number().int().min(0).max(15)).min(1),
});
export type PeriodSelection = z.infer<typeof PeriodSelectionSchema>;

export const LeavePreviewRequestSchema = z.object({
  leaveCode: z.string().trim().min(2).max(24).transform((v) => v.toUpperCase()),
  fromDateKey: DateKeySchema,
  toDateKey: DateKeySchema,
  durationMode: LeaveDurationModeSchema.default('FULL_DAY'),
  halfDaySession: HalfDaySessionSchema.optional(),
  periodSelections: z.array(PeriodSelectionSchema).optional(),
  proposedSubstituteEducatorId: z.string().optional(),
});
export type LeavePreviewRequest = z.infer<typeof LeavePreviewRequestSchema>;

export const CreateLeaveRequestSchema = LeavePreviewRequestSchema.extend({
  reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(1000),
  contactDuringLeave: z.string().trim().max(120).optional(),
  attachmentIds: z.array(z.string().trim().min(1)).max(5).default([]),
  idempotencyKey: z.string().trim().min(8).max(80).optional(),
});
export type CreateLeaveRequest = z.infer<typeof CreateLeaveRequestSchema>;

export const CancelLeaveRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  returnDateKey: DateKeySchema.optional(),
});
export type CancelLeaveRequest = z.infer<typeof CancelLeaveRequestSchema>;

export const LeaveRequestStatusSchema = z.enum([
  'PENDING_PEER',
  'PENDING_HOD',
  'PENDING_ADMIN',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'WITHDRAWN',
]);
export type LeaveRequestStatus = z.infer<typeof LeaveRequestStatusSchema>;

export const PeerAcceptanceStatusSchema = z.enum([
  'NOT_APPLICABLE',
  'PENDING_PEER',
  'ACCEPTED',
  'DECLINED',
]);
export type PeerAcceptanceStatus = z.infer<typeof PeerAcceptanceStatusSchema>;

export const DecideLeaveRequestSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  remarks: z.string().trim().max(500).optional(),
  inlineSubstitutions: z
    .array(
      z.object({
        dateKey: DateKeySchema,
        sessionId: z.string().min(1),
        substituteEducatorId: z.string().min(1),
        overrideSoftConstraint: z.boolean().optional(),
      })
    )
    .optional(),
});
export type DecideLeaveRequest = z.infer<typeof DecideLeaveRequestSchema>;

export const PeerRespondRequestSchema = z.object({
  decision: z.enum(['ACCEPT', 'DECLINE']),
  note: z.string().trim().max(300).optional(),
});
export type PeerRespondRequest = z.infer<typeof PeerRespondRequestSchema>;

export const AdjustLeaveBalanceRequestSchema = z.object({
  academicYearId: z.string().min(1).optional(),
  leaveCode: z.string().trim().min(2).max(24).transform((v) => v.toUpperCase()),
  adjustmentDelta: z.number().min(-365).max(365),
  reason: z.string().trim().min(3).max(300),
});
export type AdjustLeaveBalanceRequest = z.infer<typeof AdjustLeaveBalanceRequestSchema>;

export const SubstitutionStatusSchema = z.enum([
  'UNASSIGNED',
  'PROPOSED',
  'ASSIGNED',
  'DECLINED',
  'CANCELLED',
  'COMPLETED',
]);
export type SubstitutionStatus = z.infer<typeof SubstitutionStatusSchema>;

export const AssignSubstitutionRequestSchema = z.object({
  assignmentId: z.string().min(1),
  substituteEducatorId: z.string().min(1),
  overrideSoftConstraint: z.boolean().default(false),
  notes: z.string().trim().max(300).optional(),
});
export type AssignSubstitutionRequest = z.infer<typeof AssignSubstitutionRequestSchema>;

export const PushProviderSchema = z.enum(['FCM', 'EXPO', 'APNS']);
export type PushProvider = z.infer<typeof PushProviderSchema>;

export const RegisterPushTokenRequestSchema = z
  .object({
    deviceId: z.string().trim().min(6).max(64),
    deviceName: z.string().trim().min(1).max(100).default('Mobile Device'),
    platform: z.enum(['android', 'ios']),
    provider: PushProviderSchema.default('FCM'),
    pushToken: z.string().trim().min(16).max(512),
    appVersion: z.string().trim().max(32).optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.platform === 'ios' &&
      val.provider === 'FCM' &&
      /^[0-9a-f]{64}$/i.test(val.pushToken)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['provider'],
        message:
          'Raw APNs hex device tokens on iOS cannot use provider FCM; use EXPO or APNS.',
      });
    }
  });
export type RegisterPushTokenRequest = z.infer<typeof RegisterPushTokenRequestSchema>;

export const NotificationTypeSchema = z.enum([
  'LEAVE_SUBMITTED',
  'LEAVE_APPROVED',
  'LEAVE_REJECTED',
  'LEAVE_CANCELLED',
  'LEAVE_RECALCULATED',
  'PEER_SUB_REQUEST',
  'PEER_SUB_RESPONSE',
  'SUBSTITUTION_ASSIGNED',
  'SUBSTITUTION_CANCELLED',
  'SCHEDULE_DISRUPTION',
  'ACCOUNT_DELETION_REQUESTED',
]);
export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const MarkNotificationsReadSchema = z.object({
  ids: z.array(z.string().min(1)).optional(),
  markAll: z.boolean().optional(),
});
export type MarkNotificationsRead = z.infer<typeof MarkNotificationsReadSchema>;

export const AccountDeletionRequestSchema = z.object({
  password: z.string().min(1, 'Current password is required to confirm account deletion'),
  reason: z.string().trim().max(500).optional(),
});
export type AccountDeletionRequest = z.infer<typeof AccountDeletionRequestSchema>;

export const IcsTokenRotateRequestSchema = z.object({
  enabled: z.boolean(),
  rotateToken: z.boolean().optional().default(true),
});
export type IcsTokenRotateRequest = z.infer<typeof IcsTokenRotateRequestSchema>;
