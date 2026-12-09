import {
  addDaysToDateKey,
  cloneDefaultTimeConfig,
  computeSlotTimeWindow,
  getTodayDateKeyInTimeZone,
} from '@chronosai/shared-types';
import { Educator, ExamTimetable, Institution } from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { hashToken } from '../utils/crypto.js';
import { resolveDateRange } from './calendarProjectionService.js';

function escapeIcsText(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function formatIcsLocalDateTime(dateKey: string, hhmm: string): string {
  const cleanDate = dateKey.replace(/-/g, '');
  const [h, m] = hhmm.split(':');
  return `${cleanDate}T${h.padStart(2, '0')}${m.padStart(2, '0')}00`;
}

function formatIcsUtcStamp(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Generates an RFC 5545 VCALENDAR stream from a hashed subscription token.
 * PRIVACY INVARIANT: Strictly omits leave types, reasons, and private remarks from VEVENT summaries/descriptions.
 */
export async function generateTeacherIcsByToken(
  rawToken: string,
  redisUrl?: string
): Promise<{ ics: string; institutionId: string; educatorName: string } | null> {
  if (!rawToken || rawToken.trim().length < 16) return null;

  const tokenHash = hashToken(rawToken.trim());
  const educator = await Educator.findOne({
    icsFeedTokenHash: tokenHash,
    icsFeedEnabled: true,
  })
    .setOptions({ skipTenantScoping: true })
    .lean();

  if (!educator) return null;

  const institutionId = educator.institutionId.toString();
  const educatorId = educator._id.toString();

  return TenantContext.run(institutionId, async () => {
    const inst = await Institution.findById(institutionId)
      .select('name code timezone timeConfig')
      .lean();
    const tz = inst?.timezone || 'Asia/Kolkata';
    const timeConfig = inst?.timeConfig || cloneDefaultTimeConfig();
    const todayKey = getTodayDateKeyInTimeZone(tz);
    const fromKey = addDaysToDateKey(todayKey, -14);
    const toKey = addDaysToDateKey(todayKey, 90);

    const [projection, exams] = await Promise.all([
      resolveDateRange(institutionId, {
        from: fromKey,
        to: toKey,
        educatorId,
        includeSessions: true,
        redisUrl,
      }),
      ExamTimetable.find({
        status: 'PUBLISHED',
        startDateKey: { $lte: toKey },
        endDateKey: { $gte: fromKey },
      }).lean(),
    ]);

    const dtStamp = formatIcsUtcStamp();
    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ChronosAI//Teacher Schedule//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcsText(`${inst?.code || 'ChronosAI'} — ${educator.name}`)}`,
      `X-WR-TIMEZONE:${escapeIcsText(tz)}`,
      'X-PUBLISHED-TTL:PT1H',
    ];

    for (const day of projection.days) {
      // All-day non-working marker (holidays/vacations/exams)
      if (!day.isWorkingDay && ['HOLIDAY', 'RESTRICTED_HOLIDAY', 'VACATION'].includes(day.classification)) {
        const nextDay = addDaysToDateKey(day.dateKey, 1).replace(/-/g, '');
        const evTitle = day.events[0]?.title || day.classification.replace(/_/g, ' ');
        lines.push(
          'BEGIN:VEVENT',
          `UID:holiday-${day.dateKey}-${educatorId}@chronosai`,
          `DTSTAMP:${dtStamp}`,
          `DTSTART;VALUE=DATE:${day.dateKey.replace(/-/g, '')}`,
          `DTEND;VALUE=DATE:${nextDay}`,
          `SUMMARY:${escapeIcsText(evTitle)}`,
          'TRANSP:TRANSPARENT',
          'END:VEVENT'
        );
      }

      for (const s of day.sessions) {
        const win = computeSlotTimeWindow(timeConfig, s.slot, s.duration);
        const isSub = s.coverageStatus === 'SUBSTITUTING';
        const summary = isSub
          ? `[SUB] ${s.courseCode} (${s.cohortCode})`
          : `${s.courseCode} · ${s.cohortCode}`;
        const desc = isSub
          ? `Substitute session covering ${s.coveringForEducatorName || 'colleague'} · ${s.courseName}`
          : `${s.courseName} (${s.sessionType})`;

        lines.push(
          'BEGIN:VEVENT',
          `UID:${s.id}-${educatorId}@chronosai`,
          `DTSTAMP:${dtStamp}`,
          `DTSTART;TZID=${escapeIcsText(tz)}:${formatIcsLocalDateTime(day.dateKey, win.startTime)}`,
          `DTEND;TZID=${escapeIcsText(tz)}:${formatIcsLocalDateTime(day.dateKey, win.endTime)}`,
          `SUMMARY:${escapeIcsText(summary)}`,
          `LOCATION:${escapeIcsText(`${s.venueCode} - ${s.venueName}`)}`,
          `DESCRIPTION:${escapeIcsText(desc)}`,
          'END:VEVENT'
        );
      }

      // Redacted covered/unavailable notice without ever leaking leave reason or leave code
      for (const cs of day.cancelledSessions) {
        if (cs.coverageStatus === 'COVERED_BY_SUBSTITUTE' || cs.coverageStatus === 'ON_LEAVE_UNCOVERED') {
          const win = computeSlotTimeWindow(timeConfig, cs.slot, cs.duration);
          lines.push(
            'BEGIN:VEVENT',
            `UID:cov-${cs.id}-${educatorId}@chronosai`,
            `DTSTAMP:${dtStamp}`,
            `DTSTART;TZID=${escapeIcsText(tz)}:${formatIcsLocalDateTime(day.dateKey, win.startTime)}`,
            `DTEND;TZID=${escapeIcsText(tz)}:${formatIcsLocalDateTime(day.dateKey, win.endTime)}`,
            `SUMMARY:${escapeIcsText(`[Session Reassigned] ${cs.courseCode} (${cs.cohortCode})`)}`,
            `LOCATION:${escapeIcsText(cs.venueCode)}`,
            'STATUS:CANCELLED',
            'END:VEVENT'
          );
        }
      }
    }

    // Add exam invigilation duties
    for (const ex of exams) {
      for (const entry of ex.entries || []) {
        if (
          entry.dateKey >= fromKey &&
          entry.dateKey <= toKey &&
          Array.isArray(entry.invigilatorIds) &&
          entry.invigilatorIds.some((id: any) => id?.toString() === educatorId)
        ) {
          lines.push(
            'BEGIN:VEVENT',
            `UID:exam-${ex._id.toString()}-${entry._id?.toString() || entry.dateKey}-${educatorId}@chronosai`,
            `DTSTAMP:${dtStamp}`,
            `DTSTART;TZID=${escapeIcsText(tz)}:${formatIcsLocalDateTime(entry.dateKey, entry.startTime)}`,
            `DTEND;TZID=${escapeIcsText(tz)}:${formatIcsLocalDateTime(entry.dateKey, entry.endTime)}`,
            `SUMMARY:${escapeIcsText(`[Invigilation] ${entry.courseCode} · ${ex.name}`)}`,
            `DESCRIPTION:${escapeIcsText(`${entry.courseName} (${entry.examType || ex.examType})`)}`,
            'END:VEVENT'
          );
        }
      }
    }

    lines.push('END:VCALENDAR');
    return {
      ics: `${lines.join('\r\n')}\r\n`,
      institutionId,
      educatorName: educator.name,
    };
  });
}
