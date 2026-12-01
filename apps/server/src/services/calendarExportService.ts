import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import {
  Cohort,
  Educator,
  ExamTimetable,
  Institution,
  Venue,
} from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { addDaysToDateKey } from '../utils/dateKeys.js';
import { resolveDateRange, isValidObjectId } from './calendarProjectionService.js';
import { evaluateTeachingCompliance } from './teachingComplianceService.js';

export interface CalendarExportParams {
  from?: string;
  to?: string;
  academicYearId?: string;
  termId?: string;
  timetableId?: string;
  cohortId?: string;
  educatorId?: string;
  departmentId?: string;
  redisUrl?: string;
}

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

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function computeSlotTimeRange(timeConfig: any, slotIdx: number, durationSlots: number): string {
  const [startH, startM] = String(timeConfig?.dayStart || '09:00').split(':').map(Number);
  const slotMin = Number(timeConfig?.slotMinutes || 60);
  const breaks: Array<{ afterSlot: number; minutes: number }> = timeConfig?.breaks || [];

  const getStartMinutes = (idx: number): number => {
    let total = startH * 60 + startM + idx * slotMin;
    for (const br of breaks) {
      if (idx >= br.afterSlot) {
        total += br.minutes;
      }
    }
    return total;
  };

  const s = getStartMinutes(slotIdx);
  const e = getStartMinutes(slotIdx + durationSlots);
  const fmt = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  return `${fmt(s)}-${fmt(e)}`;
}

async function resolveLogoPngBuffer(logoUrl?: string): Promise<Buffer | null> {
  if (!logoUrl || typeof logoUrl !== 'string') return null;
  const trimmed = logoUrl.trim();
  if (!trimmed) return null;

  try {
    let raw: Buffer | null = null;
    const dataUriMatch = trimmed.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
    if (dataUriMatch) {
      raw = Buffer.from(dataUriMatch[2], 'base64');
    } else if (/^https?:\/\//i.test(trimmed)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2500);
      try {
        const resp = await fetch(trimmed, { signal: controller.signal });
        if (resp.ok) {
          const arr = await resp.arrayBuffer();
          if (arr.byteLength <= 2 * 1024 * 1024) {
            raw = Buffer.from(arr);
          }
        }
      } finally {
        clearTimeout(timer);
      }
    }

    if (!raw || raw.length === 0) return null;

    const png = await sharp(raw)
      .png()
      .resize({ width: 120, height: 48, fit: 'inside', withoutEnlargement: true })
      .toBuffer();
    return png;
  } catch {
    return null;
  }
}

function collectPdfBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

function drawPdfHeader(
  doc: PDFKit.PDFDocument,
  inst: { name: string; code?: string; address?: string },
  logoPng: Buffer | null,
  title: string,
  subtitle: string
): number {
  const left = 36;
  const pageWidth = doc.page.width - 72;
  let textStartX = left;

  if (logoPng) {
    try {
      doc.image(logoPng, left, 30, { fit: [64, 42] });
      textStartX = left + 76;
    } catch {
      textStartX = left;
    }
  }

  doc
    .font('Helvetica-Bold')
    .fontSize(15)
    .fillColor('#111827')
    .text(inst.name || 'Institution', textStartX, 30, { width: pageWidth - (textStartX - left) });

  if (inst.code || inst.address) {
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#4B5563')
      .text([inst.code, inst.address].filter(Boolean).join(' • '), textStartX, doc.y + 1, {
        width: pageWidth - (textStartX - left),
      });
  }

  const ruleY = Math.max(doc.y + 8, 78);
  doc
    .moveTo(left, ruleY)
    .lineTo(left + pageWidth, ruleY)
    .strokeColor('#D1D5DB')
    .lineWidth(1)
    .stroke();

  doc
    .font('Helvetica-Bold')
    .fontSize(12)
    .fillColor('#0F172A')
    .text(title, left, ruleY + 10);

  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#475569')
    .text(subtitle, left, doc.y + 2);

  return doc.y + 12;
}

export async function buildYearCalendarPdf(
  institutionId: string,
  params: CalendarExportParams
): Promise<{ buffer: Buffer; filename: string }> {
  return TenantContext.run(institutionId, async () => {
    const inst = await Institution.findById(institutionId).lean();
    if (!inst) throw new Error('Institution not found');

    const [compliance, projection, logoPng] = await Promise.all([
      evaluateTeachingCompliance(institutionId, params),
      resolveDateRange(institutionId, {
        from: params.from || '2026-01-01',
        to: params.to || '2026-12-31',
        academicYearId: params.academicYearId,
        termId: params.termId,
        timetableId: params.timetableId,
        cohortId: params.cohortId,
        educatorId: params.educatorId,
        departmentId: params.departmentId,
        includeSessions: Boolean(params.cohortId || params.educatorId),
        redisUrl: params.redisUrl,
      }),
      resolveLogoPngBuffer(inst.logoUrl),
    ]);

    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 36,
      bufferPages: true,
    });

    const bufferPromise = collectPdfBuffer(doc);
    const subtitle = `Range: ${projection.from} to ${projection.to} | Working Days: ${compliance.dayCounts.effectiveTeachingDays}/${compliance.dayCounts.minTeachingDaysRequired} | Half-Day Weight: ${compliance.halfDayTeachingWeight}`;

    let y = drawPdfHeader(
      doc,
      { name: inst.name, code: inst.code, address: inst.address },
      logoPng,
      'Academic Year Calendar & Teaching Compliance Digest',
      subtitle
    );

    // Monthly Breakdown Table
    const monthBuckets = new Map<
      string,
      { full: number; half: number; holiday: number; exam: number; comp: number; weight: number }
    >();
    for (const day of projection.days) {
      const ym = day.dateKey.slice(0, 7);
      const cur = monthBuckets.get(ym) || { full: 0, half: 0, holiday: 0, exam: 0, comp: 0, weight: 0 };
      if (day.classification === 'WORKING_FULL') cur.full += 1;
      else if (day.classification === 'WORKING_HALF') cur.half += 1;
      else if (day.classification === 'HOLIDAY' || day.classification === 'VACATION') cur.holiday += 1;
      else if (day.classification === 'EXAM') cur.exam += 1;
      else if (day.classification === 'COMPENSATORY') cur.comp += 1;
      if (day.isWorkingDay) cur.weight += day.teachingWeight;
      monthBuckets.set(ym, cur);
    }

    doc.font('Helvetica-Bold').fontSize(10).fillColor('#1E293B').text('Monthly Teaching Breakdown', 36, y);
    y = doc.y + 6;

    const cols = [
      { label: 'Month', width: 140 },
      { label: 'Full Days', width: 80 },
      { label: 'Half Days', width: 80 },
      { label: 'Compensatory', width: 95 },
      { label: 'Holidays / Vac', width: 100 },
      { label: 'Exam Days', width: 80 },
      { label: 'Effective Days', width: 100 },
    ];

    const drawRow = (cells: string[], header = false) => {
      if (y > doc.page.height - 56) {
        doc.addPage();
        y = 40;
      }
      let x = 36;
      doc
        .rect(x, y, cols.reduce((s, c) => s + c.width, 0), 20)
        .fill(header ? '#F1F5F9' : '#FFFFFF');
      doc
        .font(header ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(8.5)
        .fillColor('#0F172A');
      cells.forEach((txt, idx) => {
        doc.text(txt, x + 6, y + 6, { width: cols[idx].width - 12 });
        x += cols[idx].width;
      });
      y += 20;
    };

    drawRow(cols.map((c) => c.label), true);
    for (const [ym, b] of Array.from(monthBuckets.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
      const [yr, mo] = ym.split('-').map(Number);
      drawRow([
        `${MONTH_NAMES[mo - 1] || ym} ${yr}`,
        String(b.full),
        String(b.half),
        String(b.comp),
        String(b.holiday),
        String(b.exam),
        b.weight.toFixed(1).replace(/\.0$/, ''),
      ]);
    }

    // Events Section
    const uniqueEvents = new Map<string, { title: string; type: string; dates: string[]; scope: string }>();
    for (const d of projection.days) {
      for (const e of d.events) {
        const entry = uniqueEvents.get(e.id) || { title: e.title, type: e.type, dates: [], scope: e.scope };
        entry.dates.push(d.dateKey);
        uniqueEvents.set(e.id, entry);
      }
    }

    if (uniqueEvents.size > 0) {
      y += 14;
      if (y > doc.page.height - 90) {
        doc.addPage();
        y = 40;
      }
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#1E293B').text('Scheduled Holidays, Exams & Calendar Events', 36, y);
      y = doc.y + 6;
      for (const ev of uniqueEvents.values()) {
        if (y > doc.page.height - 44) {
          doc.addPage();
          y = 40;
        }
        const sortedDates = [...ev.dates].sort();
        const span =
          sortedDates.length > 1
            ? `${sortedDates[0]} to ${sortedDates[sortedDates.length - 1]}`
            : sortedDates[0];
        doc
          .font('Helvetica')
          .fontSize(8.5)
          .fillColor('#334155')
          .text(`• [${ev.type}] ${span} — ${ev.title} (${ev.scope})`, 40, y);
        y += 14;
      }
    }

    // Dated Sessions Digest when filtered by cohort or educator
    if ((params.cohortId || params.educatorId) && projection.days.some((d) => d.sessions.length > 0)) {
      doc.addPage();
      y = drawPdfHeader(
        doc,
        { name: inst.name, code: inst.code, address: inst.address },
        logoPng,
        params.cohortId ? 'Dated Class Timetable' : 'Dated Faculty Teaching Schedule',
        `${projection.from} to ${projection.to}`
      );
      for (const d of projection.days) {
        if (d.sessions.length === 0 && d.cancelledSessions.length === 0) continue;
        if (y > doc.page.height - 70) {
          doc.addPage();
          y = 40;
        }
        doc
          .font('Helvetica-Bold')
          .fontSize(9)
          .fillColor('#0F172A')
          .text(`${d.dateKey} (${WEEKDAY_SHORT[d.isoWeekday - 1]}) — ${d.classification}`, 36, y);
        y += 14;
        for (const s of d.sessions) {
          if (y > doc.page.height - 40) {
            doc.addPage();
            y = 40;
          }
          const timing = computeSlotTimeRange(projection.timeConfig, s.slot, s.duration);
          doc
            .font('Helvetica')
            .fontSize(8.5)
            .fillColor('#334155')
            .text(
              `  ${timing} | ${s.courseCode} (${s.courseName}) | ${s.cohortCode} | ${s.educatorName} | ${s.venueCode} ${s.isCompensatory ? '[Compensatory]' : ''}`,
              44,
              y
            );
          y += 13;
        }
      }
    }

    doc.end();
    const buffer = await bufferPromise;
    return {
      buffer,
      filename: `${inst.code || 'chronos'}_academic_calendar_${projection.from}_${projection.to}.pdf`,
    };
  });
}

export async function buildYearCalendarXlsx(
  institutionId: string,
  params: CalendarExportParams
): Promise<{ buffer: Buffer; filename: string }> {
  return TenantContext.run(institutionId, async () => {
    const inst = await Institution.findById(institutionId).lean();
    if (!inst) throw new Error('Institution not found');

    const [compliance, projection, logoPng] = await Promise.all([
      evaluateTeachingCompliance(institutionId, params),
      resolveDateRange(institutionId, {
        from: params.from || '2026-01-01',
        to: params.to || '2026-12-31',
        academicYearId: params.academicYearId,
        termId: params.termId,
        timetableId: params.timetableId,
        cohortId: params.cohortId,
        educatorId: params.educatorId,
        departmentId: params.departmentId,
        includeSessions: true,
        redisUrl: params.redisUrl,
      }),
      resolveLogoPngBuffer(inst.logoUrl),
    ]);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'ChronosAI';
    wb.created = new Date();

    const overview = wb.addWorksheet('Calendar Overview');
    overview.getCell('B1').value = `${inst.name} — Academic Calendar`;
    overview.getCell('B1').font = { bold: true, size: 14 };
    overview.getCell('B2').value = `Period: ${projection.from} to ${projection.to} | Effective Teaching Days: ${compliance.dayCounts.effectiveTeachingDays} / ${compliance.dayCounts.minTeachingDaysRequired}`;
    if (logoPng) {
      const imageId = wb.addImage({ buffer: logoPng as any, extension: 'png' });
      overview.addImage(imageId, {
        tl: { col: 0, row: 0 },
        ext: { width: 56, height: 34 },
      });
    }

    overview.addRow([]);
    const headerRow = overview.addRow([
      'Date',
      'Weekday',
      'Term',
      'Classification',
      'Badge',
      'Working Day',
      'Teaching Weight',
      'Day Order',
      'Events',
    ]);
    headerRow.font = { bold: true };
    for (const day of projection.days) {
      overview.addRow([
        day.dateKey,
        WEEKDAY_SHORT[day.isoWeekday - 1] || day.isoWeekday,
        day.termName || '',
        day.classification,
        day.badgeCode,
        day.isWorkingDay ? 'YES' : 'NO',
        day.teachingWeight,
        day.dayOrderIndex ?? '',
        day.events.map((e) => `${e.title} (${e.type})`).join('; '),
      ]);
    }
    overview.columns.forEach((col) => {
      col.width = 18;
    });

    const complianceSheet = wb.addWorksheet('Teaching Compliance');
    complianceSheet.addRow(['Entity Type', 'Code', 'Name', 'Required Hours', 'Projected Hours', 'Lost Hours', 'Shortfall Hours', 'Compliant']);
    complianceSheet.getRow(1).font = { bold: true };
    for (const c of compliance.cohorts) {
      complianceSheet.addRow(['COHORT', c.cohortCode, c.cohortName, c.requiredHours, c.scheduledHours, c.lostHours, c.shortfallHours, c.compliant ? 'YES' : 'NO']);
    }
    for (const cr of compliance.courses) {
      complianceSheet.addRow(['COURSE', cr.courseCode, cr.courseName, cr.requiredHours, cr.projectedHours, cr.lostHours, cr.shortfallHours, cr.compliant ? 'YES' : 'NO']);
    }

    const sessionsSheet = wb.addWorksheet('Dated Schedule');
    sessionsSheet.addRow(['Date', 'Timing', 'Course Code', 'Course Name', 'Cohort', 'Educator', 'Venue', 'Type', 'Status']);
    sessionsSheet.getRow(1).font = { bold: true };
    for (const day of projection.days) {
      for (const s of day.sessions) {
        sessionsSheet.addRow([
          day.dateKey,
          computeSlotTimeRange(projection.timeConfig, s.slot, s.duration),
          s.courseCode,
          s.courseName,
          s.cohortCode,
          s.educatorName,
          s.venueCode,
          s.sessionType,
          s.status,
        ]);
      }
    }

    const raw = await wb.xlsx.writeBuffer();
    return {
      buffer: Buffer.isBuffer(raw) ? raw : Buffer.from(raw),
      filename: `${inst.code || 'chronos'}_calendar_${projection.from}_${projection.to}.xlsx`,
    };
  });
}

function escapeIcsText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

export async function buildYearCalendarIcs(
  institutionId: string,
  params: CalendarExportParams
): Promise<{ content: string; filename: string }> {
  return TenantContext.run(institutionId, async () => {
    const inst = await Institution.findById(institutionId).lean();
    if (!inst) throw new Error('Institution not found');

    const includeSessions = Boolean(params.cohortId || params.educatorId);
    const projection = await resolveDateRange(institutionId, {
      from: params.from || '2026-01-01',
      to: params.to || '2026-12-31',
      academicYearId: params.academicYearId,
      termId: params.termId,
      timetableId: params.timetableId,
      cohortId: params.cohortId,
      educatorId: params.educatorId,
      departmentId: params.departmentId,
      includeSessions,
      redisUrl: params.redisUrl,
    });

    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//ChronosAI//Academic Calendar 2.0//EN',
      'CALSCALE:GREGORIAN',
      `X-WR-CALNAME:${escapeIcsText(inst.name)} Academic Calendar`,
    ];

    const seenEvents = new Set<string>();
    const dtStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

    for (const day of projection.days) {
      for (const ev of day.events) {
        const key = `${ev.id}:${day.dateKey}`;
        if (seenEvents.has(key)) continue;
        seenEvents.add(key);

        const dtStart = day.dateKey.replace(/-/g, '');
        const dtEnd = addDaysToDateKey(day.dateKey, 1).replace(/-/g, '');
        lines.push(
          'BEGIN:VEVENT',
          `UID:event-${ev.id}-${dtStart}@chronosai.local`,
          `DTSTAMP:${dtStamp}`,
          `DTSTART;VALUE=DATE:${dtStart}`,
          `DTEND;VALUE=DATE:${dtEnd}`,
          `SUMMARY:${escapeIcsText(ev.title)}`,
          `CATEGORIES:${ev.type}`,
          `DESCRIPTION:${escapeIcsText(`Type: ${ev.type} | Scope: ${ev.scope}`)}`,
          'END:VEVENT'
        );
      }

      if (includeSessions) {
        for (const s of day.sessions) {
          const timing = computeSlotTimeRange(projection.timeConfig, s.slot, s.duration);
          const [startStr, endStr] = timing.split('-');
          const dCompact = day.dateKey.replace(/-/g, '');
          const sCompact = `${startStr.replace(':', '')}00`;
          const eCompact = `${endStr.replace(':', '')}00`;
          lines.push(
            'BEGIN:VEVENT',
            `UID:class-${s.id}-${dCompact}@chronosai.local`,
            `DTSTAMP:${dtStamp}`,
            `DTSTART:${dCompact}T${sCompact}`,
            `DTEND:${dCompact}T${eCompact}`,
            `SUMMARY:${escapeIcsText(`${s.courseCode}: ${s.courseName}`)}`,
            `LOCATION:${escapeIcsText(s.venueCode)}`,
            `DESCRIPTION:${escapeIcsText(`Cohort: ${s.cohortCode} | Faculty: ${s.educatorName}`)}`,
            'END:VEVENT'
          );
        }
      }
    }

    lines.push('END:VCALENDAR');
    return {
      content: `${lines.join('\r\n')}\r\n`,
      filename: `${inst.code || 'chronos'}_calendar_${projection.from}_${projection.to}.ics`,
    };
  });
}

export async function buildExamTimetablePdf(
  institutionId: string,
  examTimetableId: string
): Promise<{ buffer: Buffer; filename: string }> {
  return TenantContext.run(institutionId, async () => {
    if (!isValidObjectId(examTimetableId)) throw new Error('Invalid ExamTimetable ID');
    const [inst, examDoc, cohorts, venues, educators] = await Promise.all([
      Institution.findById(institutionId).lean(),
      ExamTimetable.findOne({ _id: examTimetableId, institutionId }).lean(),
      Cohort.find({ institutionId }).select('code name').lean(),
      Venue.find({ institutionId }).select('code name').lean(),
      Educator.find({ institutionId }).select('name employeeCode').lean(),
    ]);
    if (!inst) throw new Error('Institution not found');
    if (!examDoc) throw new Error('Exam timetable not found');

    const cohortMap = new Map(cohorts.map((c) => [c._id.toString(), c.code]));
    const venueMap = new Map(venues.map((v) => [v._id.toString(), v.code]));
    const educatorMap = new Map(educators.map((e) => [e._id.toString(), e.name]));
    const logoPng = await resolveLogoPngBuffer(inst.logoUrl);

    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true });
    const bufferPromise = collectPdfBuffer(doc);

    let y = drawPdfHeader(
      doc,
      { name: inst.name, code: inst.code, address: inst.address },
      logoPng,
      `Examination Datesheet — ${examDoc.name}`,
      `Type: ${examDoc.examType} | Window: ${examDoc.startDateKey} to ${examDoc.endDateKey} | Regular Classes Suspended: ${examDoc.suspendRegularClasses ? 'Yes' : 'No'}`
    );

    const cols = [
      { label: 'Date', width: 85 },
      { label: 'Time / Shift', width: 120 },
      { label: 'Course', width: 210 },
      { label: 'Cohorts', width: 120 },
      { label: 'Halls', width: 110 },
      { label: 'Invigilators', width: 125 },
    ];

    const drawRow = (cells: string[], header = false) => {
      if (y > doc.page.height - 56) {
        doc.addPage();
        y = 40;
      }
      let x = 36;
      doc
        .rect(x, y, cols.reduce((s, c) => s + c.width, 0), 22)
        .fill(header ? '#F1F5F9' : '#FFFFFF');
      doc
        .font(header ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(8)
        .fillColor('#0F172A');
      cells.forEach((txt, idx) => {
        doc.text(txt, x + 5, y + 6, { width: cols[idx].width - 10, ellipsis: true });
        x += cols[idx].width;
      });
      y += 22;
    };

    drawRow(cols.map((c) => c.label), true);
    const sortedEntries = [...(examDoc.entries || [])].sort(
      (a, b) => a.dateKey.localeCompare(b.dateKey) || a.startTime.localeCompare(b.startTime)
    );
    for (const e of sortedEntries) {
      drawRow([
        e.dateKey,
        `${e.startTime}-${e.endTime}${e.shiftLabel ? ` (${e.shiftLabel})` : ''}`,
        `${e.courseCode} — ${e.courseName}`,
        (e.cohortIds || []).map((id) => cohortMap.get(id.toString()) || id.toString()).join(', '),
        (e.venueIds || []).map((id) => venueMap.get(id.toString()) || id.toString()).join(', ') || 'TBA',
        (e.invigilatorIds || []).map((id) => educatorMap.get(id.toString()) || id.toString()).join(', ') || 'TBA',
      ]);
    }

    doc.end();
    const buffer = await bufferPromise;
    return {
      buffer,
      filename: `${inst.code || 'chronos'}_exam_datesheet_${examDoc.startDateKey}.pdf`,
    };
  });
}

export async function buildExamTimetableXlsx(
  institutionId: string,
  examTimetableId: string
): Promise<{ buffer: Buffer; filename: string }> {
  return TenantContext.run(institutionId, async () => {
    if (!isValidObjectId(examTimetableId)) throw new Error('Invalid ExamTimetable ID');
    const [inst, examDoc, cohorts, venues, educators] = await Promise.all([
      Institution.findById(institutionId).lean(),
      ExamTimetable.findOne({ _id: examTimetableId, institutionId }).lean(),
      Cohort.find({ institutionId }).select('code name').lean(),
      Venue.find({ institutionId }).select('code name').lean(),
      Educator.find({ institutionId }).select('name employeeCode').lean(),
    ]);
    if (!inst) throw new Error('Institution not found');
    if (!examDoc) throw new Error('Exam timetable not found');

    const cohortMap = new Map(cohorts.map((c) => [c._id.toString(), c.code]));
    const venueMap = new Map(venues.map((v) => [v._id.toString(), v.code]));
    const educatorMap = new Map(educators.map((e) => [e._id.toString(), e.name]));

    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Exam Datesheet');
    sheet.addRow([`${inst.name} — ${examDoc.name} (${examDoc.examType})`]).font = { bold: true, size: 13 };
    sheet.addRow([`Window: ${examDoc.startDateKey} to ${examDoc.endDateKey}`]);
    sheet.addRow([]);
    const hdr = sheet.addRow(['Date', 'Start', 'End', 'Shift', 'Course Code', 'Course Name', 'Cohorts', 'Venues', 'Invigilators', 'Notes']);
    hdr.font = { bold: true };

    const sortedEntries = [...(examDoc.entries || [])].sort(
      (a, b) => a.dateKey.localeCompare(b.dateKey) || a.startTime.localeCompare(b.startTime)
    );
    for (const e of sortedEntries) {
      sheet.addRow([
        e.dateKey,
        e.startTime,
        e.endTime,
        e.shiftLabel || '',
        e.courseCode,
        e.courseName,
        (e.cohortIds || []).map((id) => cohortMap.get(id.toString()) || id.toString()).join(', '),
        (e.venueIds || []).map((id) => venueMap.get(id.toString()) || id.toString()).join(', '),
        (e.invigilatorIds || []).map((id) => educatorMap.get(id.toString()) || id.toString()).join(', '),
        e.notes || '',
      ]);
    }
    sheet.columns.forEach((col) => {
      col.width = 18;
    });

    const raw = await wb.xlsx.writeBuffer();
    return {
      buffer: Buffer.isBuffer(raw) ? raw : Buffer.from(raw),
      filename: `${inst.code || 'chronos'}_exam_datesheet_${examDoc.startDateKey}.xlsx`,
    };
  });
}
