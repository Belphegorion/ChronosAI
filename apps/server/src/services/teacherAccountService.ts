import crypto from 'node:crypto';
import { Types } from 'mongoose';
import {
  TeacherPasswordSchema,
  type TeacherAccountMode,
  type TeacherAccountProvisionEntry,
  validateTeacherPasswordContext,
} from '@chronosai/shared-types';
import {
  Department,
  Educator,
  Institution,
  RefreshToken,
  User,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { recordAuditLog } from '../utils/auditLogger.js';
import {
  generateSecureToken,
  hashPassword,
  hashToken,
} from '../utils/crypto.js';
import { verifyEmail } from '../utils/verifyEmail.js';
import { extractWorkbook } from './importPipeline/extractors.js';
import { invalidateUserSessionState } from './sessionAuthCacheService.js';

const SAFE_TEMP_CHARS_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const SAFE_TEMP_CHARS_LOWER = 'abcdefghijkmnopqrstuvwxyz';
const SAFE_TEMP_CHARS_DIGITS = '23456789';
const SAFE_TEMP_CHARS_ALL = `${SAFE_TEMP_CHARS_UPPER}${SAFE_TEMP_CHARS_LOWER}${SAFE_TEMP_CHARS_DIGITS}!@#$-_`;

export function generateTempTeacherPassword(length = 14): string {
  const targetLen = Math.max(12, length);
  const chars: string[] = [
    SAFE_TEMP_CHARS_UPPER[crypto.randomInt(SAFE_TEMP_CHARS_UPPER.length)],
    SAFE_TEMP_CHARS_LOWER[crypto.randomInt(SAFE_TEMP_CHARS_LOWER.length)],
    SAFE_TEMP_CHARS_DIGITS[crypto.randomInt(SAFE_TEMP_CHARS_DIGITS.length)],
    '!@#$-_'[crypto.randomInt(6)],
  ];
  while (chars.length < targetLen) {
    chars.push(SAFE_TEMP_CHARS_ALL[crypto.randomInt(SAFE_TEMP_CHARS_ALL.length)]);
  }
  // Fisher-Yates shuffle via CSPRNG
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

export function csvEscape(value: string | number | undefined | null): string {
  const raw = value === undefined || value === null ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export interface OneTimeCredentialRecord {
  educatorId: string;
  employeeCode: string;
  name: string;
  email: string;
  accountMode: 'GENERATE_TEMP' | 'INVITE_LINK' | 'ADMIN_SET';
  tempPassword?: string;
  debugInviteToken?: string;
}

export function buildOneTimeCredentialsCsv(records: OneTimeCredentialRecord[]): string {
  const header = 'EmployeeCode,Name,Email,AccountMode,OneTimePassword,MustChangeOnFirstLogin';
  const rows = records.map((r) =>
    [
      csvEscape(r.employeeCode),
      csvEscape(r.name),
      csvEscape(r.email),
      csvEscape(r.accountMode),
      csvEscape(r.tempPassword || (r.accountMode === 'INVITE_LINK' ? 'Invite link issued' : 'Set by Admin')),
      csvEscape('YES'),
    ].join(',')
  );
  return `\uFEFF${[header, ...rows].join('\n')}`;
}

export interface TeacherAccountView {
  educatorId: string;
  employeeCode: string;
  name: string;
  email?: string;
  departmentId: string;
  departmentName?: string;
  maxHoursPerDay: number;
  maxHoursPerWeek: number;
  user?: {
    id: string;
    email: string;
    role: string;
    status: string;
    mustChangePassword: boolean;
    lastLoginAt?: Date;
  } | null;
}

export async function listTeacherAccounts(
  institutionId: string,
  departmentScopeId?: string
): Promise<TeacherAccountView[]> {
  return TenantContext.run(institutionId, async () => {
    const edFilter: Record<string, any> = {};
    if (departmentScopeId) {
      edFilter.departmentId = new Types.ObjectId(departmentScopeId);
    }

    const [educators, departments, users] = await Promise.all([
      Educator.find(edFilter).sort({ name: 1 }).lean(),
      Department.find({}).select('name code').lean(),
      User.find({})
        .select('email role status mustChangePassword lastLoginAt educatorId')
        .lean(),
    ]);

    const deptById = new Map(departments.map((d) => [d._id.toString(), d.name]));
    const userById = new Map(users.map((u) => [u._id.toString(), u]));
    const userByEducatorId = new Map<string, any>();
    for (const u of users) {
      if (u.educatorId) userByEducatorId.set(u.educatorId.toString(), u);
    }

    return educators.map((ed) => {
      const linked =
        (ed.userId ? userById.get(ed.userId.toString()) : undefined) ||
        userByEducatorId.get(ed._id.toString()) ||
        null;

      return {
        educatorId: ed._id.toString(),
        employeeCode: ed.employeeCode,
        name: ed.name,
        email: ed.email || undefined,
        departmentId: ed.departmentId.toString(),
        departmentName: deptById.get(ed.departmentId.toString()),
        maxHoursPerDay: ed.maxHoursPerDay,
        maxHoursPerWeek: ed.maxHoursPerWeek,
        user: linked
          ? {
              id: linked._id.toString(),
              email: linked.email,
              role: linked.role,
              status: linked.status || 'ACTIVE',
              mustChangePassword: Boolean(linked.mustChangePassword),
              lastLoginAt: linked.lastLoginAt,
            }
          : null,
      };
    });
  });
}

function httpError(status: number, title: string, detail: string): Error {
  const err: any = new Error(detail);
  err.status = status;
  err.title = title;
  err.type = `https://chronosai.internal/errors/${status}`;
  return err;
}

export async function provisionTeachersBulk(
  institutionId: string,
  actorUserId: string,
  entries: TeacherAccountProvisionEntry[],
  options: {
    skipAccounts: boolean;
    departmentScopeId?: string;
    isProduction?: boolean;
    exposeDebugTokens?: boolean;
    enableDnsMxCheck?: boolean;
    ipAddress?: string;
    userAgent?: string;
  }
): Promise<{
  educators: TeacherAccountView[];
  credentials: OneTimeCredentialRecord[];
  oneTimeCsvContent?: string;
  summary: {
    totalProcessed: number;
    scheduleOnlyCount: number;
    accountsCreatedCount: number;
    skippedAccounts: boolean;
  };
}> {
  return TenantContext.run(institutionId, async () => {
    const inst = await Institution.findById(institutionId).lean();
    if (!inst) {
      throw httpError(404, 'Institution Not Found', 'Active institution was not found.');
    }

    const existingEducators = await Educator.find({}).lean();
    const existingCodes = new Set(existingEducators.map((e) => e.employeeCode.toUpperCase()));

    let autoIdx = existingEducators.length + 1;
    const nextCode = (requested?: string): string => {
      if (requested && requested.trim()) {
        return requested.trim().toUpperCase();
      }
      while (existingCodes.has(`FAC-${String(autoIdx).padStart(3, '0')}`)) {
        autoIdx++;
      }
      const code = `FAC-${String(autoIdx).padStart(3, '0')}`;
      existingCodes.add(code);
      autoIdx++;
      return code;
    };

    const credentials: OneTimeCredentialRecord[] = [];
    const processedIds: string[] = [];
    let scheduleOnlyCount = 0;
    let accountsCreatedCount = 0;

    for (const entry of entries) {
      if (options.departmentScopeId && entry.departmentId !== options.departmentScopeId) {
        throw httpError(
          403,
          'Department Scope Violation',
          `HOD cannot provision educator '${entry.name}' in another department.`
        );
      }

      const effectiveMode: TeacherAccountMode = options.skipAccounts ? 'NONE' : entry.accountMode;
      const cleanEmail = entry.email?.trim().toLowerCase() || undefined;

      if (effectiveMode !== 'NONE' && !cleanEmail) {
        throw httpError(
          422,
          'Email Required for Login Account',
          `Educator '${entry.name}' requires an email address when accountMode is '${effectiveMode}'. Choose Schedule-Only (NONE) or provide an email.`
        );
      }

      // Resolve or create Educator
      let educatorDoc = entry.educatorId
        ? await Educator.findById(entry.educatorId)
        : entry.employeeCode
          ? await Educator.findOne({ employeeCode: entry.employeeCode.trim().toUpperCase() })
          : null;

      if (!educatorDoc) {
        const empCode = nextCode(entry.employeeCode);
        educatorDoc = await Educator.create({
          institutionId: new Types.ObjectId(institutionId),
          departmentId: new Types.ObjectId(entry.departmentId),
          employeeCode: empCode,
          name: entry.name.trim(),
          ...(cleanEmail ? { email: cleanEmail } : {}),
          maxHoursPerDay: entry.maxHoursPerDay,
          maxHoursPerWeek: entry.maxHoursPerWeek,
        });
      } else {
        if (options.departmentScopeId && educatorDoc.departmentId.toString() !== options.departmentScopeId) {
          throw httpError(
            403,
            'Department Scope Violation',
            `Cannot modify educator '${educatorDoc.name}' outside your department.`
          );
        }
        educatorDoc.name = entry.name.trim();
        educatorDoc.departmentId = new Types.ObjectId(entry.departmentId);
        educatorDoc.maxHoursPerDay = entry.maxHoursPerDay;
        educatorDoc.maxHoursPerWeek = entry.maxHoursPerWeek;
        if (cleanEmail) {
          educatorDoc.email = cleanEmail;
        }
        await educatorDoc.save();
      }

      processedIds.push(educatorDoc._id.toString());

      if (effectiveMode === 'NONE') {
        scheduleOnlyCount++;
        continue;
      }

      // Verify deliverable / non-disposable email when creating login account
      const emailCheck = await verifyEmail(cleanEmail!, {
        enableDnsMxCheck: options.enableDnsMxCheck,
      });
      if (!emailCheck.valid) {
        throw httpError(
          422,
          'Email Verification Failed',
          `Invalid email for '${entry.name}': ${emailCheck.reason}`
        );
      }
      const normalizedEmail = emailCheck.normalizedEmail;

      // Ensure no collision with another user globally
      const existingUserByEmail = await User.findOne({ email: normalizedEmail })
        .setOptions({ skipTenantScoping: true })
        .lean();

      if (
        existingUserByEmail &&
        existingUserByEmail.educatorId?.toString() !== educatorDoc._id.toString()
      ) {
        throw httpError(
          409,
          'Duplicate Account Email',
          `Email '${normalizedEmail}' is already linked to another user account.`
        );
      }

      let linkedUser = await User.findOne({ educatorId: educatorDoc._id });
      let plainTempPw: string | undefined;
      let rawInviteToken: string | undefined;
      let pwHash = '';
      let mustChangePassword = false;
      let status: 'ACTIVE' | 'INVITED' = 'ACTIVE';

      if (effectiveMode === 'GENERATE_TEMP') {
        plainTempPw = generateTempTeacherPassword(14);
        pwHash = await hashPassword(plainTempPw);
        mustChangePassword = true;
        status = 'ACTIVE';
      } else if (effectiveMode === 'INVITE_LINK') {
        rawInviteToken = generateSecureToken(32);
        const unguessable = `${generateSecureToken(16)}!Aa1`;
        pwHash = await hashPassword(unguessable);
        mustChangePassword = false;
        status = 'INVITED';
      } else if (effectiveMode === 'ADMIN_SET') {
        const pw = entry.password ?? '';
        const pwParsed = TeacherPasswordSchema.safeParse(pw);
        if (!pwParsed.success) {
          throw httpError(
            422,
            'Password Policy Violation',
            pwParsed.error.issues[0]?.message || 'Password violates NIST SP 800-63B policy.'
          );
        }
        const ctxRes = validateTeacherPasswordContext(pw, {
          name: entry.name,
          email: normalizedEmail,
          institutionCode: inst.code,
        });
        if (!ctxRes.valid) {
          throw httpError(422, 'Password Context Violation', ctxRes.reasons[0]);
        }
        pwHash = await hashPassword(pw);
        mustChangePassword = true;
        status = 'ACTIVE';
      }

      if (!linkedUser) {
        linkedUser = await User.create({
          institutionId: new Types.ObjectId(institutionId),
          email: normalizedEmail,
          name: educatorDoc.name,
          role: 'TEACHER',
          departmentId: educatorDoc.departmentId,
          educatorId: educatorDoc._id,
          status,
          mustChangePassword,
          passwordHash: pwHash,
          emailVerified: false,
          invitedBy: new Types.ObjectId(actorUserId),
          invitedAt: new Date(),
          ...(rawInviteToken
            ? {
                passwordResetToken: hashToken(rawInviteToken),
                passwordResetExpires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
              }
            : {}),
        });
      } else {
        linkedUser.email = normalizedEmail;
        linkedUser.name = educatorDoc.name;
        linkedUser.departmentId = educatorDoc.departmentId;
        linkedUser.passwordHash = pwHash;
        linkedUser.mustChangePassword = mustChangePassword;
        linkedUser.status = status;
        linkedUser.failedLoginAttempts = 0;
        linkedUser.lockedUntil = undefined;
        if (rawInviteToken) {
          linkedUser.passwordResetToken = hashToken(rawInviteToken);
          linkedUser.passwordResetExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
        } else {
          linkedUser.passwordResetToken = undefined;
          linkedUser.passwordResetExpires = undefined;
        }
        await linkedUser.save();
      }

      educatorDoc.userId = linkedUser._id;
      educatorDoc.email = normalizedEmail;
      await educatorDoc.save();

      accountsCreatedCount++;

      credentials.push({
        educatorId: educatorDoc._id.toString(),
        employeeCode: educatorDoc.employeeCode,
        name: educatorDoc.name,
        email: normalizedEmail,
        accountMode: effectiveMode,
        ...(plainTempPw ? { tempPassword: plainTempPw } : {}),
        ...(rawInviteToken && options.exposeDebugTokens ? { debugInviteToken: rawInviteToken } : {}),
      });

      await recordAuditLog({
        institutionId,
        userId: actorUserId,
        action: 'TEACHER_ACCOUNT_CREATED',
        resourceType: 'User',
        resourceId: linkedUser._id.toString(),
        diff: {
          educatorId: educatorDoc._id.toString(),
          employeeCode: educatorDoc.employeeCode,
          accountMode: effectiveMode,
          status,
        },
        ipAddress: options.ipAddress,
        userAgent: options.userAgent,
      });
    }

    const allAccounts = await listTeacherAccounts(institutionId, options.departmentScopeId);
    const idSet = new Set(processedIds);
    const tempRecords = credentials.filter((c) => c.accountMode === 'GENERATE_TEMP');
    const oneTimeCsvContent =
      tempRecords.length > 0 ? buildOneTimeCredentialsCsv(tempRecords) : undefined;

    return {
      educators: allAccounts.filter((a) => idSet.has(a.educatorId)),
      credentials,
      ...(oneTimeCsvContent ? { oneTimeCsvContent } : {}),
      summary: {
        totalProcessed: entries.length,
        scheduleOnlyCount,
        accountsCreatedCount,
        skippedAccounts: options.skipAccounts,
      },
    };
  });
}

export async function resetTeacherAccountPassword(
  institutionId: string,
  actorUserId: string,
  educatorId: string,
  mode: 'GENERATE_TEMP' | 'INVITE_LINK' | 'ADMIN_SET',
  newPassword?: string,
  options: {
    departmentScopeId?: string;
    isProduction?: boolean;
    exposeDebugTokens?: boolean;
    redisUrl?: string;
    ipAddress?: string;
    userAgent?: string;
  } = {}
): Promise<OneTimeCredentialRecord> {
  return TenantContext.run(institutionId, async () => {
    const [inst, educator] = await Promise.all([
      Institution.findById(institutionId).lean(),
      Educator.findById(educatorId),
    ]);
    if (!educator) {
      throw httpError(404, 'Educator Not Found', `Educator '${educatorId}' was not found.`);
    }
    if (options.departmentScopeId && educator.departmentId.toString() !== options.departmentScopeId) {
      throw httpError(403, 'Forbidden', 'HOD cannot reset passwords outside their department.');
    }

    const user =
      (educator.userId ? await User.findById(educator.userId) : null) ||
      (await User.findOne({ educatorId: educator._id }));

    if (!user) {
      throw httpError(
        404,
        'Teacher Account Not Provisioned',
        `Educator '${educator.name}' is currently Schedule-Only without a login account. Provision an account first.`
      );
    }

    let plainTempPw: string | undefined;
    let rawInviteToken: string | undefined;

    if (mode === 'GENERATE_TEMP') {
      plainTempPw = generateTempTeacherPassword(14);
      user.passwordHash = await hashPassword(plainTempPw);
      user.mustChangePassword = true;
      user.status = 'ACTIVE';
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
    } else if (mode === 'INVITE_LINK') {
      rawInviteToken = generateSecureToken(32);
      user.passwordHash = await hashPassword(`${generateSecureToken(16)}!Aa1`);
      user.mustChangePassword = false;
      user.status = 'INVITED';
      user.passwordResetToken = hashToken(rawInviteToken);
      user.passwordResetExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    } else if (mode === 'ADMIN_SET') {
      const pw = newPassword ?? '';
      const parsed = TeacherPasswordSchema.safeParse(pw);
      if (!parsed.success) {
        throw httpError(
          422,
          'Password Policy Violation',
          parsed.error.issues[0]?.message || 'Password violates NIST SP 800-63B policy.'
        );
      }
      const ctxRes = validateTeacherPasswordContext(pw, {
        name: educator.name,
        email: user.email,
        institutionCode: inst?.code,
      });
      if (!ctxRes.valid) {
        throw httpError(422, 'Password Context Violation', ctxRes.reasons[0]);
      }
      user.passwordHash = await hashPassword(pw);
      user.mustChangePassword = true;
      user.status = 'ACTIVE';
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
    }

    user.failedLoginAttempts = 0;
    user.lockedUntil = undefined;
    user.passwordChangedAt = new Date();
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    await user.save();

    await RefreshToken.updateMany(
      { userId: user._id },
      { $set: { revokedAt: new Date() } }
    ).setOptions({ skipTenantScoping: true });
    await invalidateUserSessionState(
      user._id.toString(),
      { tokenVersion: user.tokenVersion, status: user.status || 'ACTIVE' },
      options.redisUrl
    );

    await recordAuditLog({
      institutionId,
      userId: actorUserId,
      action: 'TEACHER_PASSWORD_RESET',
      resourceType: 'User',
      resourceId: user._id.toString(),
      diff: { educatorId: educator._id.toString(), mode },
      ipAddress: options.ipAddress,
      userAgent: options.userAgent,
    });

    return {
      educatorId: educator._id.toString(),
      employeeCode: educator.employeeCode,
      name: educator.name,
      email: user.email,
      accountMode: mode,
      ...(plainTempPw ? { tempPassword: plainTempPw } : {}),
      ...(rawInviteToken && options.exposeDebugTokens ? { debugInviteToken: rawInviteToken } : {}),
    };
  });
}

export async function updateTeacherAccountStatus(
  institutionId: string,
  actorUserId: string,
  educatorId: string,
  nextStatus: 'ACTIVE' | 'SUSPENDED' | 'DISABLED',
  options: {
    departmentScopeId?: string;
    redisUrl?: string;
    ipAddress?: string;
    userAgent?: string;
  } = {}
): Promise<TeacherAccountView> {
  return TenantContext.run(institutionId, async () => {
    const educator = await Educator.findById(educatorId);
    if (!educator) {
      throw httpError(404, 'Educator Not Found', `Educator '${educatorId}' was not found.`);
    }
    if (options.departmentScopeId && educator.departmentId.toString() !== options.departmentScopeId) {
      throw httpError(403, 'Forbidden', 'HOD cannot manage teacher accounts outside their department.');
    }

    const user =
      (educator.userId ? await User.findById(educator.userId) : null) ||
      (await User.findOne({ educatorId: educator._id }));

    if (!user) {
      throw httpError(404, 'Account Not Found', 'This educator does not have a login account.');
    }

    const previousStatus = user.status;
    user.status = nextStatus;
    if (nextStatus === 'ACTIVE') {
      user.failedLoginAttempts = 0;
      user.lockedUntil = undefined;
    } else {
      user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      await RefreshToken.updateMany(
        { userId: user._id },
        { $set: { revokedAt: new Date() } }
      ).setOptions({ skipTenantScoping: true });
    }
    await user.save();
    await invalidateUserSessionState(
      user._id.toString(),
      { tokenVersion: user.tokenVersion ?? 0, status: user.status },
      options.redisUrl
    );

    await recordAuditLog({
      institutionId,
      userId: actorUserId,
      action: 'USER_ROLE_CHANGED',
      resourceType: 'User',
      resourceId: user._id.toString(),
      diff: { educatorId: educator._id.toString(), previousStatus, nextStatus },
      ipAddress: options.ipAddress,
      userAgent: options.userAgent,
    });

    const accounts = await listTeacherAccounts(institutionId, options.departmentScopeId);
    const updated = accounts.find((a) => a.educatorId === educator._id.toString());
    if (!updated) throw httpError(404, 'Not Found', 'Teacher account view missing after update.');
    return updated;
  });
}

/**
 * Parses CSV or XLSX file buffer STRICTLY IN MEMORY to extract teacher rows (no temp file written).
 */
export async function parseBulkTeachersSpreadsheetInMemory(
  institutionId: string,
  buffer: Buffer,
  filename: string,
  defaultDepartmentId?: string
): Promise<TeacherAccountProvisionEntry[]> {
  return TenantContext.run(institutionId, async () => {
    const workbook = await extractWorkbook(buffer, filename);
    const sheet = workbook.sheets[0];
    if (!sheet || sheet.rows.length < 2) {
      throw httpError(422, 'Empty Spreadsheet', 'Spreadsheet must include a header row and at least one teacher row.');
    }

    const departments = await Department.find({}).lean();
    const deptByCode = new Map<string, string>();
    for (const d of departments) {
      deptByCode.set(d.code.trim().toLowerCase(), d._id.toString());
      deptByCode.set(d.name.trim().toLowerCase(), d._id.toString());
    }
    const fallbackDeptId = defaultDepartmentId || departments[0]?._id?.toString();
    if (!fallbackDeptId) {
      throw httpError(422, 'Department Missing', 'Create at least one academic department before importing educators.');
    }

    const header = sheet.rows[0].map((c) => c.rawText.trim().toLowerCase());
    const findCol = (...needles: string[]) =>
      header.findIndex((h) => needles.some((n) => h === n || h.includes(n)));

    const idxCode = findCol('employeecode', 'code', 'empid', 'id');
    const idxName = findCol('name', 'faculty', 'teacher', 'educator');
    const idxEmail = findCol('email', 'mail');
    const idxDept = findCol('department', 'dept');
    const idxMode = findCol('accountmode', 'mode', 'account');
    const idxPassword = findCol('password', 'passphrase');
    const idxMaxDay = findCol('maxhoursperday', 'maxday', 'dailyhours');
    const idxMaxWeek = findCol('maxhoursperweek', 'maxweek', 'weeklyhours');

    if (idxName === -1) {
      throw httpError(422, 'Missing Name Column', 'Uploaded CSV/XLSX must include a "Name" column.');
    }

    const rows: TeacherAccountProvisionEntry[] = [];
    for (let r = 1; r < sheet.rows.length; r++) {
      const row = sheet.rows[r];
      const name = row[idxName]?.rawText?.trim() || '';
      if (!name) continue;

      const empCode = idxCode !== -1 ? row[idxCode]?.rawText?.trim() : undefined;
      const rawEmail = idxEmail !== -1 ? row[idxEmail]?.rawText?.trim().toLowerCase() : undefined;
      const rawDept = idxDept !== -1 ? row[idxDept]?.rawText?.trim().toLowerCase() : '';
      const deptId = (rawDept && deptByCode.get(rawDept)) || fallbackDeptId;

      const rawPassword = idxPassword !== -1 ? row[idxPassword]?.rawText : undefined;
      const rawMode = (idxMode !== -1 ? row[idxMode]?.rawText?.trim().toUpperCase() : '') as TeacherAccountMode | '';

      let accountMode: TeacherAccountMode = 'NONE';
      if (rawMode && ['NONE', 'GENERATE_TEMP', 'INVITE_LINK', 'ADMIN_SET'].includes(rawMode)) {
        accountMode = rawMode;
      } else if (rawPassword && rawPassword.length > 0) {
        accountMode = 'ADMIN_SET';
      } else if (rawEmail) {
        accountMode = 'GENERATE_TEMP';
      }

      const maxDayRaw = idxMaxDay !== -1 ? parseInt(row[idxMaxDay]?.rawText || '', 10) : NaN;
      const maxWeekRaw = idxMaxWeek !== -1 ? parseInt(row[idxMaxWeek]?.rawText || '', 10) : NaN;

      rows.push({
        employeeCode: empCode || undefined,
        name,
        departmentId: deptId,
        email: rawEmail || undefined,
        maxHoursPerDay: !Number.isNaN(maxDayRaw) && maxDayRaw >= 1 && maxDayRaw <= 16 ? maxDayRaw : 4,
        maxHoursPerWeek: !Number.isNaN(maxWeekRaw) && maxWeekRaw >= 1 && maxWeekRaw <= 80 ? maxWeekRaw : 18,
        accountMode,
        ...(rawPassword ? { password: rawPassword } : {}),
      });
    }

    if (rows.length === 0) {
      throw httpError(422, 'No Valid Rows', 'No teacher rows with names were found in uploaded file.');
    }
    return rows;
  });
}
