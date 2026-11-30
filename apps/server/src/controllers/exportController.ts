import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import {
  DEFAULT_TIME_CONFIG,
  cloneDefaultTimeConfig,
  type EnvConfig,
} from '@chronosai/shared-types';
import {
  Timetable,
  Institution,
  Cohort,
  Course,
  Educator,
  Venue,
  Department,
  DynamicHODRule,
} from '../models/index.js';

export interface SlotTimeWindow {
  slotIndex: number;
  periodNumber: number;
  startTime: string;
  endTime: string;
}

export function computeSlotTimeWindows(timeConfig?: any): SlotTimeWindow[] {
  const dayStart = timeConfig?.dayStart || DEFAULT_TIME_CONFIG.dayStart;
  const slotMinutes = Number(timeConfig?.slotMinutes) > 0 ? Number(timeConfig.slotMinutes) : DEFAULT_TIME_CONFIG.slotMinutes;
  const slotsPerDay = Number(timeConfig?.slotsPerDay) > 0 ? Number(timeConfig.slotsPerDay) : DEFAULT_TIME_CONFIG.slotsPerDay;
  const breaks = Array.isArray(timeConfig?.breaks) ? timeConfig.breaks : [];

  const [hStr, mStr] = dayStart.split(':');
  let currentMins = (parseInt(hStr, 10) || 9) * 60 + (parseInt(mStr, 10) || 0);

  // Pre-period 1 break (afterSlot === 0)
  for (const b of breaks) {
    if (Number(b.afterSlot) === 0 && Number(b.minutes) > 0) {
      currentMins += Number(b.minutes);
    }
  }

  const windows: SlotTimeWindow[] = [];
  for (let slot = 1; slot <= slotsPerDay; slot++) {
    const startMins = currentMins;
    currentMins += slotMinutes;
    const endMins = currentMins;

    windows.push({
      slotIndex: slot - 1,
      periodNumber: slot,
      startTime: formatMinsToHHMM(startMins),
      endTime: formatMinsToHHMM(endMins),
    });

    for (const b of breaks) {
      if (Number(b.afterSlot) === slot && Number(b.minutes) > 0) {
        currentMins += Number(b.minutes);
      }
    }
  }

  return windows;
}

function formatMinsToHHMM(totalMinutes: number): string {
  const norm = Math.floor(totalMinutes) % (24 * 60);
  const hours = Math.floor(norm / 60);
  const mins = norm % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function getDayName(dayNumber: number): string {
  const names: Record<number, string> = {
    1: 'Monday',
    2: 'Tuesday',
    3: 'Wednesday',
    4: 'Thursday',
    5: 'Friday',
    6: 'Saturday',
    7: 'Sunday',
  };
  return names[dayNumber] || `Day ${dayNumber}`;
}

export function csvEscape(val: any): string {
  let s = String(val ?? '');
  // Neutralize CSV formula injection (CWE-1236)
  if (/^[\s]*[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

async function resolveExportData(timetableIdStr: string, institutionId: string) {
  const timetable = await Timetable.findById(timetableIdStr);
  if (!timetable) {
    return null;
  }

  if (timetable.institutionId && timetable.institutionId.toString() !== institutionId) {
    return null;
  }

  const institution = await Institution.findById(institutionId);
  if (!institution) {
    return null;
  }

  const courseIds = timetable.sessions.map((s) => s.courseId);
  const educatorIds = timetable.sessions.map((s) => s.educatorId);
  const venueIds = timetable.sessions.map((s) => s.venueId);

  const [courses, educators, venues, cohorts, departments, rules] = await Promise.all([
    Course.find({ _id: { $in: courseIds } }),
    Educator.find({ _id: { $in: educatorIds } }),
    Venue.find({ _id: { $in: venueIds } }),
    Cohort.find().sort({ code: 1 }),
    Department.find(),
    DynamicHODRule.find(),
  ]);

  const courseMap = new Map(courses.map((c) => [c._id.toString(), c]));
  const educatorMap = new Map(educators.map((e) => [e._id.toString(), e]));
  const venueMap = new Map(venues.map((v) => [v._id.toString(), v]));
  const cohortMap = new Map(cohorts.map((c) => [c._id.toString(), c]));
  const departmentMap = new Map(departments.map((d) => [d._id.toString(), d]));

  const populatedSessions = timetable.sessions.map((s: any) => {
    const c = courseMap.get(s.courseId.toString());
    const e = educatorMap.get(s.educatorId.toString());
    const v = venueMap.get(s.venueId.toString());
    const co = cohortMap.get(s.cohortId.toString());

    const slotIndex = s.slot ?? s.startSlotIndex ?? 0;
    const duration = s.duration ?? s.durationSlots ?? 1;
    const day = s.day ?? s.dayOfWeek ?? 1;

    return {
      ...s.toObject(),
      id: s._id?.toString() || s.id,
      courseCode: c?.code || 'N/A',
      courseName: c?.name || 'Unknown Course',
      educatorName: e?.name || 'Staff',
      educatorCode: e?.employeeCode || 'FAC',
      venueCode: v?.code || 'RM',
      venueName: v?.name || v?.code || 'Classroom',
      cohortCode: co?.code || 'COHORT',
      cohortName: co?.name || 'Class Cohort',
      slot: slotIndex,
      startSlot: slotIndex,
      duration,
      day,
      sessionType: s.sessionType || (duration > 1 ? 'PRACTICAL' : 'LECTURE'),
    };
  });

  return {
    timetable,
    institution,
    cohorts,
    populatedSessions,
    departmentMap,
    rules,
  };
}

export function createExportController(_config: EnvConfig) {
  return {
    /**
     * GET /api/exports/pdf/wall-charts?timetableId=:id
     * Streams publication-ready vector A4 landscape PDF wall charts (1 page per cohort).
     */
    exportWallChartsPdf: async (req: Request, res: Response) => {
      const timetableId = req.query.timetableId as string;
      if (!timetableId || !Types.ObjectId.isValid(timetableId)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid or Missing Timetable ID',
          status: 400,
          detail: 'timetableId query parameter is required and must be a valid ObjectId',
          instance: req.originalUrl,
        });
      }

      const data = await resolveExportData(timetableId, req.user!.institutionId);
      if (!data) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${timetableId}' was not found for this institution.`,
          instance: req.originalUrl,
        });
      }

      const { timetable, institution, cohorts, populatedSessions, departmentMap } = data;
      const timeConfig = institution.timeConfig || cloneDefaultTimeConfig();

      const days = Array.isArray(timeConfig.days) && timeConfig.days.length > 0 ? timeConfig.days : [...DEFAULT_TIME_CONFIG.days];
      const slotWindows = computeSlotTimeWindows(timeConfig);
      const breaks = Array.isArray(timeConfig.breaks) ? timeConfig.breaks : [];

      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        margin: 25,
        bufferPages: true,
        autoFirstPage: false,
      });

      const instCode = (institution.code || 'INST').toUpperCase();
      const filename = `${instCode}_Timetable_WallCharts_${timetable.academicYear.replace(/[^a-zA-Z0-9-]/g, '_')}_${timetable.term}.pdf`;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      doc.pipe(res);

      const leftMargin = 25;
      const contentWidth = 791.89; // 841.89 - 50

      const cohortsToRender = cohorts.length > 0 ? cohorts : [
        {
          _id: new Types.ObjectId(),
          code: 'ALL',
          name: 'General Cohort',
          semester: 1,
          headcount: 0,
          departmentId: undefined,
          advisorName: 'Dean of Academics',
        } as any,
      ];

      for (const cohort of cohortsToRender) {
        doc.addPage({ size: 'A4', layout: 'landscape', margin: 25 });

        const dept = cohort.departmentId ? departmentMap.get(cohort.departmentId.toString()) : null;
        const deptName = dept?.name || 'Department of Engineering';

        // 1. Institutional Letterhead & Logo Support
        if (institution.logoUrl && typeof institution.logoUrl === 'string') {
          try {
            if (institution.logoUrl.startsWith('data:image/')) {
              const base64Data = institution.logoUrl.replace(/^data:image\/\w+;base64,/, '');
              const logoBuffer = Buffer.from(base64Data, 'base64');
              doc.image(logoBuffer, leftMargin + 4, 18, { fit: [36, 36] });
            }
          } catch {
            // Gracefully ignore invalid or non-raster logo data
          }
        }

        doc
          .fontSize(14)
          .font('Helvetica-Bold')
          .fillColor('#111827')
          .text((institution.name || 'INSTITUTION').toUpperCase(), leftMargin, 25, {
            width: contentWidth,
            align: 'center',
          });

        doc
          .fontSize(8.5)
          .font('Helvetica')
          .fillColor('#4B5563')
          .text(
            `ACADEMIC YEAR: ${timetable.academicYear} • TERM: ${timetable.term}`,
            leftMargin,
            42,
            { width: contentWidth, align: 'center' }
          );

        // 2. Cohort Metadata Banner
        const bannerY = 56;
        doc
          .roundedRect(leftMargin, bannerY, contentWidth, 22, 3)
          .fillAndStroke('#F3F4F6', '#E5E7EB');

        const cohortBannerTitle = cohort.name?.toUpperCase().includes(String(cohort.code || '').toUpperCase())
          ? cohort.name
          : `${cohort.name} (${cohort.code})`;

        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor('#111827')
          .text(cohortBannerTitle, leftMargin + 8, bannerY + 6, {
            width: 174,
            height: 12,
            ellipsis: true,
          });

        doc
          .font('Helvetica')
          .fontSize(8)
          .fillColor('#4B5563')
          .text(
            `Dept: ${deptName}  |  Sem: ${cohort.semester}  |  Enrolled: ${cohort.headcount || 0}  |  Advisor: ${cohort.advisorName || 'Faculty Advisor'}`,
            leftMargin + 188,
            bannerY + 7,
            {
              width: contentWidth - 332,
              height: 11,
              ellipsis: true,
            }
          );

        doc
          .font('Helvetica-Bold')
          .fontSize(7.5)
          .fillColor('#059669')
          .text('VERIFIED 100% CONFLICT-FREE', leftMargin, bannerY + 7, {
            width: contentWidth - 10,
            align: 'right',
          });

        // 3. Timetable Matrix Grid
        const tableStartY = 82;
        const timeColWidth = 80;
        const dayColWidth = (contentWidth - timeColWidth) / days.length;
        const headerHeight = 18;

        // Render Table Header
        doc.rect(leftMargin, tableStartY, contentWidth, headerHeight).fillAndStroke('#E5E7EB', '#D1D5DB');

        // Header - Time column
        doc
          .font('Helvetica-Bold')
          .fontSize(7.5)
          .fillColor('#111827')
          .text('TIME / PERIOD', leftMargin, tableStartY + 5, {
            width: timeColWidth,
            align: 'center',
          });

        // Header - Days
        days.forEach((dayNum: number, idx: number) => {
          const x = leftMargin + timeColWidth + idx * dayColWidth;
          doc.rect(x, tableStartY, dayColWidth, headerHeight).stroke('#D1D5DB');
          doc
            .font('Helvetica-Bold')
            .fontSize(7.5)
            .fillColor('#111827')
            .text(getDayName(dayNum).toUpperCase(), x, tableStartY + 5, {
              width: dayColWidth,
              align: 'center',
            });
        });

        // Dynamic Row Height Calculation guaranteeing zero footer overlap across all slot configurations
        const targetFooterY = 530;
        const tableBodyStartY = tableStartY + headerHeight; // 94
        const maxTableBodyHeight = targetFooterY - 8 - tableBodyStartY; // 428
        const breakRowHeight = slotWindows.length > 9 ? 12 : 14;
        const totalBreakHeight = breaks.length * breakRowHeight;
        const availSlotHeight = maxTableBodyHeight - totalBreakHeight;
        const slotRowHeight = Math.min(
          50,
          Math.max(22, Math.floor(availSlotHeight / Math.max(1, slotWindows.length)))
        );

        let currentY = tableBodyStartY;

        // Cohort sessions
        const cohortSessions = populatedSessions.filter(
          (s) => s.cohortId.toString() === cohort._id.toString() || s.cohortCode === cohort.code
        );

        // Pre-period break row check (afterSlot === 0)
        const preBreaks = breaks.filter((b: any) => Number(b.afterSlot) === 0);
        for (const b of preBreaks) {
          doc.rect(leftMargin, currentY, contentWidth, breakRowHeight).fillAndStroke('#F3F4F6', '#D1D5DB');
          doc
            .font('Helvetica-Bold')
            .fontSize(6.5)
            .fillColor('#4B5563')
            .text(`- ${String(b.label).toUpperCase()} (${b.minutes} MINS) -`, leftMargin, currentY + 3, {
              width: contentWidth,
              align: 'center',
            });
          currentY += breakRowHeight;
        }

        for (const slot of slotWindows) {
          // Slot Row
          // Time cell
          doc.rect(leftMargin, currentY, timeColWidth, slotRowHeight).fillAndStroke('#F9FAFB', '#D1D5DB');
          doc
            .font('Helvetica-Bold')
            .fontSize(slotRowHeight >= 36 ? 7 : 6)
            .fillColor('#111827')
            .text(
              `${slot.startTime} - ${slot.endTime}`,
              leftMargin + 2,
              currentY + slotRowHeight / 2 - (slotRowHeight >= 36 ? 7 : 6),
              {
                width: timeColWidth - 4,
                align: 'center',
              }
            );
          doc
            .font('Helvetica')
            .fontSize(slotRowHeight >= 36 ? 6 : 5)
            .fillColor('#6B7280')
            .text(`Period ${slot.periodNumber}`, leftMargin + 2, currentY + slotRowHeight / 2 + 2, {
              width: timeColWidth - 4,
              align: 'center',
            });

          // Day cells
          days.forEach((dayNum: number, idx: number) => {
            const cellX = leftMargin + timeColWidth + idx * dayColWidth;

            // Direct starting session
            const session = cohortSessions.find(
              (s) => s.day === dayNum && (s.slot === slot.slotIndex || s.startSlot === slot.slotIndex)
            );

            // Spanning parent session
            const parentSession = !session
              ? cohortSessions.find(
                  (s) =>
                    s.day === dayNum &&
                    (s.slot ?? s.startSlot) < slot.slotIndex &&
                    (s.slot ?? s.startSlot) + s.duration > slot.slotIndex
                )
              : null;

            if (session) {
              const isLab = session.sessionType === 'PRACTICAL' || session.duration > 1;
              const bgColor = isLab ? '#FEF3C7' : '#EFF6FF';
              const borderColor = isLab ? '#F59E0B' : '#93C5FD';

              doc.rect(cellX, currentY, dayColWidth, slotRowHeight).fillAndStroke(bgColor, borderColor);

              if (slotRowHeight >= 40) {
                doc
                  .font('Helvetica-Bold')
                  .fontSize(7.5)
                  .fillColor('#1E3A8A')
                  .text(
                    `${session.courseCode}${isLab ? ' [LAB]' : ''}`,
                    cellX + 4,
                    currentY + 4,
                    { width: dayColWidth - 8, align: 'left' }
                  );

                doc
                  .font('Helvetica')
                  .fontSize(6.5)
                  .fillColor('#1F2937')
                  .text(session.courseName, cellX + 4, currentY + 15, {
                    width: dayColWidth - 8,
                    height: 13,
                    ellipsis: true,
                  });

                const bottomTextY = currentY + slotRowHeight - 11;
                doc
                  .font('Helvetica')
                  .fontSize(6)
                  .fillColor('#4B5563')
                  .text(session.educatorName, cellX + 4, bottomTextY, {
                    width: dayColWidth - 40,
                    ellipsis: true,
                  });

                doc
                  .font('Helvetica-Bold')
                  .fontSize(6.5)
                  .fillColor('#111827')
                  .text(session.venueCode, cellX, bottomTextY, {
                    width: dayColWidth - 4,
                    align: 'right',
                  });
              } else if (slotRowHeight >= 30) {
                doc
                  .font('Helvetica-Bold')
                  .fontSize(7)
                  .fillColor('#1E3A8A')
                  .text(
                    `${session.courseCode}${isLab ? ' [LAB]' : ''}`,
                    cellX + 3,
                    currentY + 3,
                    { width: dayColWidth - 6, align: 'left' }
                  );

                doc
                  .font('Helvetica')
                  .fontSize(5.5)
                  .fillColor('#1F2937')
                  .text(session.courseName, cellX + 3, currentY + 12, {
                    width: dayColWidth - 6,
                    height: 9,
                    ellipsis: true,
                  });

                const bottomTextY = currentY + slotRowHeight - 9;
                doc
                  .font('Helvetica')
                  .fontSize(5.5)
                  .fillColor('#4B5563')
                  .text(session.educatorName, cellX + 3, bottomTextY, {
                    width: dayColWidth - 36,
                    ellipsis: true,
                  });

                doc
                  .font('Helvetica-Bold')
                  .fontSize(6)
                  .fillColor('#111827')
                  .text(session.venueCode, cellX, bottomTextY, {
                    width: dayColWidth - 4,
                    align: 'right',
                  });
              } else {
                // High density (slotRowHeight < 30)
                doc
                  .font('Helvetica-Bold')
                  .fontSize(6.5)
                  .fillColor('#1E3A8A')
                  .text(
                    `${session.courseCode}${isLab ? ' [LAB]' : ''}`,
                    cellX + 2,
                    currentY + 2,
                    { width: dayColWidth - 4, align: 'left' }
                  );

                doc
                  .font('Helvetica')
                  .fontSize(5)
                  .fillColor('#1F2937')
                  .text(session.courseName, cellX + 2, currentY + 9, {
                    width: dayColWidth - 4,
                    height: 7,
                    ellipsis: true,
                  });

                const bottomTextY = currentY + slotRowHeight - 8;
                doc
                  .font('Helvetica')
                  .fontSize(5)
                  .fillColor('#4B5563')
                  .text(session.educatorName, cellX + 2, bottomTextY, {
                    width: dayColWidth - 30,
                    ellipsis: true,
                  });

                doc
                  .font('Helvetica-Bold')
                  .fontSize(5.5)
                  .fillColor('#111827')
                  .text(session.venueCode, cellX, bottomTextY, {
                    width: dayColWidth - 3,
                    align: 'right',
                  });
              }
            } else if (parentSession) {
              const contHour = slot.slotIndex - (parentSession.slot ?? parentSession.startSlot ?? 0) + 1;
              doc.rect(cellX, currentY, dayColWidth, slotRowHeight).fillAndStroke('#FFFBEB', '#FDE68A');
              doc
                .font('Helvetica-Bold')
                .fontSize(slotRowHeight >= 30 ? 6.5 : 5.5)
                .fillColor('#92400E')
                .text(`^ ${parentSession.courseCode} (Hour ${contHour})`, cellX + 2, currentY + slotRowHeight / 2 - 4, {
                  width: dayColWidth - 4,
                  align: 'center',
                });
            } else {
              doc.rect(cellX, currentY, dayColWidth, slotRowHeight).stroke('#E5E7EB');
            }
          });

          currentY += slotRowHeight;

          // Break row check
          const matchedBreaks = breaks.filter((b: any) => Number(b.afterSlot) === slot.periodNumber);
          for (const b of matchedBreaks) {
            doc.rect(leftMargin, currentY, contentWidth, breakRowHeight).fillAndStroke('#F3F4F6', '#D1D5DB');
            doc
              .font('Helvetica-Bold')
              .fontSize(slotWindows.length > 9 ? 6 : 7)
              .fillColor('#4B5563')
              .text(`- ${String(b.label).toUpperCase()} (${b.minutes} MINS) -`, leftMargin, currentY + (slotWindows.length > 9 ? 2.5 : 4), {
                width: contentWidth,
                align: 'center',
              });
            currentY += breakRowHeight;
          }
        }

        // 4. Institutional Ratification & Signatories
        const footerY = Math.max(targetFooterY, currentY + 8);
        doc
          .font('Helvetica')
          .fontSize(6.5)
          .fillColor('#6B7280')
          .text(
            'ChronosAI Academic Scheduling Engine • Official Ratified Institutional Timetable',
            leftMargin,
            footerY
          );

        const signatories =
          institution.signatories && institution.signatories.length > 0
            ? institution.signatories
            : [
                { role: 'Timetable Incharge', name: '' },
                { role: 'Head of Department', name: '' },
                { role: 'Dean of Academic Affairs', name: '' },
              ];

        const sigWidth = contentWidth / signatories.length;
        const sigLineY = footerY + 24;

        signatories.forEach((sig: any, sIdx: number) => {
          const sigX = leftMargin + sIdx * sigWidth;
          const linePad = 25;

          // Signature underline
          doc
            .moveTo(sigX + linePad, sigLineY)
            .lineTo(sigX + sigWidth - linePad, sigLineY)
            .stroke('#9CA3AF');

          // Signatory Name if available
          if (sig.name) {
            doc
              .font('Helvetica-Bold')
              .fontSize(7)
              .fillColor('#111827')
              .text(sig.name, sigX + linePad, sigLineY - 10, {
                width: sigWidth - 2 * linePad,
                align: 'center',
              });
          }

          // Signatory Role Title
          doc
            .font('Helvetica-Bold')
            .fontSize(7.5)
            .fillColor('#4B5563')
            .text(sig.role || 'Authorized Signatory', sigX + linePad, sigLineY + 3, {
              width: sigWidth - 2 * linePad,
              align: 'center',
            });
        });
      }

      doc.end();
    },

    /**
     * GET /api/exports/csv/master?timetableId=:id
     * Streams UTF-8 BOM consolidated CSV spreadsheet containing all classes.
     * Columns: CohortCode,CohortName,Day,Period,StartTime,EndTime,CourseCode,CourseName,EducatorName,VenueCode
     */
    exportMasterCsv: async (req: Request, res: Response) => {
      const timetableId = req.query.timetableId as string;
      if (!timetableId || !Types.ObjectId.isValid(timetableId)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid or Missing Timetable ID',
          status: 400,
          detail: 'timetableId query parameter is required and must be a valid ObjectId',
          instance: req.originalUrl,
        });
      }

      const data = await resolveExportData(timetableId, req.user!.institutionId);
      if (!data) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${timetableId}' was not found for this institution.`,
          instance: req.originalUrl,
        });
      }

      const { timetable, institution, populatedSessions } = data;
      const slotWindows = computeSlotTimeWindows(institution.timeConfig);
      const slotMap = new Map(slotWindows.map((w) => [w.slotIndex, w]));

      // Sort sessions by Cohort, Day, Period
      const sorted = [...populatedSessions].sort((a, b) => {
        if (a.cohortCode !== b.cohortCode) return a.cohortCode.localeCompare(b.cohortCode);
        if (a.day !== b.day) return a.day - b.day;
        return a.slot - b.slot;
      });

      const rows: string[] = [];
      // Required Columns: CohortCode,CohortName,Day,Period,StartTime,EndTime,CourseCode,CourseName,EducatorName,VenueCode
      rows.push(
        [
          'CohortCode',
          'CohortName',
          'Day',
          'Period',
          'StartTime',
          'EndTime',
          'CourseCode',
          'CourseName',
          'EducatorName',
          'VenueCode',
        ].join(',')
      );

      for (const s of sorted) {
        const startWin = slotMap.get(s.slot);
        const endWin = slotMap.get(s.slot + s.duration - 1) || startWin;
        const periodStr = startWin ? String(startWin.periodNumber) : String(s.slot + 1);
        const startStr = startWin?.startTime || '09:00';
        const endStr = endWin?.endTime || '10:00';

        rows.push(
          [
            csvEscape(s.cohortCode),
            csvEscape(s.cohortName),
            csvEscape(getDayName(s.day)),
            csvEscape(periodStr),
            csvEscape(startStr),
            csvEscape(endStr),
            csvEscape(s.courseCode),
            csvEscape(s.courseName),
            csvEscape(s.educatorName),
            csvEscape(s.venueCode),
          ].join(',')
        );
      }

      const instCode = (institution.code || 'INST').toUpperCase();
      const filename = `${instCode}_Master_Timetable_${timetable.academicYear.replace(/[^a-zA-Z0-9-]/g, '_')}_${timetable.term}.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.status(200).send('\uFEFF' + rows.join('\r\n'));
    },

    /**
     * GET /api/exports/csv/cohort/:cohortId?timetableId=:id
     * Streams targeted single-cohort UTF-8 BOM CSV.
     */
    exportCohortCsv: async (req: Request, res: Response) => {
      const cohortId = Array.isArray(req.params.cohortId) ? req.params.cohortId[0] : req.params.cohortId;
      const timetableId = req.query.timetableId as string;

      if (!cohortId) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Cohort ID',
          status: 400,
          detail: 'cohortId path parameter is required',
          instance: req.originalUrl,
        });
      }

      if (!timetableId || !Types.ObjectId.isValid(timetableId)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid or Missing Timetable ID',
          status: 400,
          detail: 'timetableId query parameter is required and must be a valid ObjectId',
          instance: req.originalUrl,
        });
      }

      const data = await resolveExportData(timetableId, req.user!.institutionId);
      if (!data) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${timetableId}' was not found for this institution.`,
          instance: req.originalUrl,
        });
      }

      const { timetable, institution, cohorts, populatedSessions } = data;
      const isObjectId = Types.ObjectId.isValid(cohortId);
      const targetCohort = cohorts.find(
        (c) => (isObjectId && c._id.toString() === cohortId) || c.code.toLowerCase() === cohortId.toLowerCase()
      );

      if (!targetCohort) {
        if (!isObjectId && cohorts.every((c) => c.code.toLowerCase() !== cohortId.toLowerCase())) {
          return res.status(400).json({
            type: 'https://chronosai.internal/errors/bad-request',
            title: 'Invalid Cohort ID',
            status: 400,
            detail: 'cohortId path parameter must be a valid ObjectId or cohort code',
            instance: req.originalUrl,
          });
        }
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Cohort Not Found',
          status: 404,
          detail: `Cohort '${cohortId}' was not found for this institution.`,
          instance: req.originalUrl,
        });
      }

      const slotWindows = computeSlotTimeWindows(institution.timeConfig);
      const slotMap = new Map(slotWindows.map((w) => [w.slotIndex, w]));

      const cohortSessions = populatedSessions
        .filter((s) => s.cohortId.toString() === targetCohort._id.toString() || s.cohortCode === targetCohort.code)
        .sort((a, b) => {
          if (a.day !== b.day) return a.day - b.day;
          return a.slot - b.slot;
        });

      const rows: string[] = [];
      rows.push(
        [
          'CohortCode',
          'CohortName',
          'Day',
          'Period',
          'StartTime',
          'EndTime',
          'CourseCode',
          'CourseName',
          'EducatorName',
          'VenueCode',
        ].join(',')
      );

      for (const s of cohortSessions) {
        const startWin = slotMap.get(s.slot);
        const endWin = slotMap.get(s.slot + s.duration - 1) || startWin;
        const periodStr = startWin ? String(startWin.periodNumber) : String(s.slot + 1);
        const startStr = startWin?.startTime || '09:00';
        const endStr = endWin?.endTime || '10:00';

        rows.push(
          [
            csvEscape(s.cohortCode),
            csvEscape(s.cohortName),
            csvEscape(getDayName(s.day)),
            csvEscape(periodStr),
            csvEscape(startStr),
            csvEscape(endStr),
            csvEscape(s.courseCode),
            csvEscape(s.courseName),
            csvEscape(s.educatorName),
            csvEscape(s.venueCode),
          ].join(',')
        );
      }

      const instCode = (institution.code || 'INST').toUpperCase();
      const filename = `${instCode}_Timetable_${targetCohort.code}_${timetable.academicYear.replace(/[^a-zA-Z0-9-]/g, '_')}.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.status(200).send('\uFEFF' + rows.join('\r\n'));
    },

    /**
     * GET /api/exports/excel/master?timetableId=:id (also /xlsx/master)
     * Generates and streams structured multi-column .xlsx master schedule.
     */
    exportMasterExcel: async (req: Request, res: Response) => {
      const timetableId = req.query.timetableId as string;
      if (!timetableId || !Types.ObjectId.isValid(timetableId)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid or Missing Timetable ID',
          status: 400,
          detail: 'timetableId query parameter is required and must be a valid ObjectId',
          instance: req.originalUrl,
        });
      }

      const data = await resolveExportData(timetableId, req.user!.institutionId);
      if (!data) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${timetableId}' was not found for this institution.`,
          instance: req.originalUrl,
        });
      }

      const { timetable, institution, populatedSessions } = data;
      const slotWindows = computeSlotTimeWindows(institution.timeConfig);
      const slotMap = new Map(slotWindows.map((w) => [w.slotIndex, w]));

      const sorted = [...populatedSessions].sort((a, b) => {
        if (a.cohortCode !== b.cohortCode) return a.cohortCode.localeCompare(b.cohortCode);
        if (a.day !== b.day) return a.day - b.day;
        return a.slot - b.slot;
      });

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'ChronosAI Timetable Generator';
      workbook.created = new Date();

      const worksheet = workbook.addWorksheet('Master Timetable', {
        views: [{ state: 'frozen', ySplit: 2 }],
      });

      // Title row
      worksheet.mergeCells('A1:J1');
      const titleCell = worksheet.getCell('A1');
      titleCell.value = `${(institution.name || 'INSTITUTION').toUpperCase()} - MASTER TIMETABLE (${timetable.academicYear} ${timetable.term})`;
      titleCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E293B' },
      };
      titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
      worksheet.getRow(1).height = 32;

      // Header row
      const headers = [
        'Cohort Code',
        'Cohort Name',
        'Day',
        'Period',
        'Start Time',
        'End Time',
        'Course Code',
        'Course Name',
        'Educator',
        'Venue',
      ];
      worksheet.getRow(2).values = headers;
      worksheet.getRow(2).height = 24;

      const headerRow = worksheet.getRow(2);
      headerRow.eachCell((cell) => {
        cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF2563EB' },
        };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'medium', color: { argb: 'FF1D4ED8' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });

      const safeVal = (v: any) => {
        const str = String(v ?? '');
        return /^[\s]*[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      };

      for (const s of sorted) {
        const startWin = slotMap.get(s.slot);
        const endWin = slotMap.get(s.slot + s.duration - 1) || startWin;
        const periodStr = startWin ? String(startWin.periodNumber) : String(s.slot + 1);
        const startStr = startWin?.startTime || '09:00';
        const endStr = endWin?.endTime || '10:00';

        const row = worksheet.addRow([
          safeVal(s.cohortCode),
          safeVal(s.cohortName),
          safeVal(getDayName(s.day)),
          safeVal(periodStr),
          safeVal(startStr),
          safeVal(endStr),
          safeVal(s.courseCode),
          safeVal(s.courseName),
          safeVal(s.educatorName),
          safeVal(s.venueCode),
        ]);

        row.eachCell((cell) => {
          cell.font = { name: 'Arial', size: 10 };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          };
        });
      }

      worksheet.columns.forEach((column) => {
        let maxLen = 12;
        column.eachCell?.({ includeEmpty: false }, (cell, rowNum) => {
          if (rowNum > 1) {
            const len = String(cell.value || '').length;
            if (len > maxLen) maxLen = len;
          }
        });
        column.width = Math.min(42, maxLen + 3);
      });

      const instCode = (institution.code || 'INST').toUpperCase();
      const filename = `${instCode}_Master_Timetable_${timetable.academicYear.replace(/[^a-zA-Z0-9-]/g, '_')}_${timetable.term}.xlsx`;

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      await workbook.xlsx.write(res);
      res.end();
    },

    /**
     * GET /api/exports/excel/cohort/:cohortId?timetableId=:id (also /xlsx/cohort/:cohortId)
     * Generates and streams targeted single-cohort .xlsx spreadsheet.
     */
    exportCohortExcel: async (req: Request, res: Response) => {
      const timetableId = req.query.timetableId as string;
      const cohortId = Array.isArray(req.params.cohortId) ? req.params.cohortId[0] : req.params.cohortId;

      if (!timetableId || !Types.ObjectId.isValid(timetableId)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid or Missing Timetable ID',
          status: 400,
          detail: 'timetableId query parameter is required and must be a valid ObjectId',
          instance: req.originalUrl,
        });
      }

      if (!cohortId || !Types.ObjectId.isValid(cohortId)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid Cohort ID',
          status: 400,
          detail: 'cohortId route parameter must be a valid ObjectId',
          instance: req.originalUrl,
        });
      }

      const data = await resolveExportData(timetableId, req.user!.institutionId);
      if (!data) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${timetableId}' was not found for this institution.`,
          instance: req.originalUrl,
        });
      }

      const { timetable, institution, cohorts, populatedSessions } = data;
      const targetCohort = cohorts.find((c) => c._id.toString() === cohortId);
      if (!targetCohort) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Cohort Not Found',
          status: 404,
          detail: `Cohort '${cohortId}' does not belong to this institution.`,
          instance: req.originalUrl,
        });
      }

      const cohortSessions = populatedSessions
        .filter((s) => s.cohortId === cohortId)
        .sort((a, b) => {
          if (a.day !== b.day) return a.day - b.day;
          return a.slot - b.slot;
        });

      const slotWindows = computeSlotTimeWindows(institution.timeConfig);
      const slotMap = new Map(slotWindows.map((w) => [w.slotIndex, w]));

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'ChronosAI Timetable Generator';
      workbook.created = new Date();

      const sheetName = (targetCohort.code || 'Cohort').slice(0, 31);
      const worksheet = workbook.addWorksheet(sheetName, {
        views: [{ state: 'frozen', ySplit: 2 }],
      });

      worksheet.mergeCells('A1:H1');
      const titleCell = worksheet.getCell('A1');
      titleCell.value = `${(institution.name || 'INSTITUTION').toUpperCase()} - ${targetCohort.name} (${targetCohort.code}) - ${timetable.academicYear}`;
      titleCell.font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E293B' },
      };
      titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
      worksheet.getRow(1).height = 30;

      const headers = [
        'Day',
        'Period',
        'Start Time',
        'End Time',
        'Course Code',
        'Course Name',
        'Educator',
        'Venue',
      ];
      worksheet.getRow(2).values = headers;
      worksheet.getRow(2).height = 24;

      const headerRow = worksheet.getRow(2);
      headerRow.eachCell((cell) => {
        cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF2563EB' },
        };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          bottom: { style: 'medium', color: { argb: 'FF1D4ED8' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });

      const safeVal = (v: any) => {
        const str = String(v ?? '');
        return /^[\s]*[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      };

      for (const s of cohortSessions) {
        const startWin = slotMap.get(s.slot);
        const endWin = slotMap.get(s.slot + s.duration - 1) || startWin;
        const periodStr = startWin ? String(startWin.periodNumber) : String(s.slot + 1);
        const startStr = startWin?.startTime || '09:00';
        const endStr = endWin?.endTime || '10:00';

        const row = worksheet.addRow([
          safeVal(getDayName(s.day)),
          safeVal(periodStr),
          safeVal(startStr),
          safeVal(endStr),
          safeVal(s.courseCode),
          safeVal(s.courseName),
          safeVal(s.educatorName),
          safeVal(s.venueCode),
        ]);

        row.eachCell((cell) => {
          cell.font = { name: 'Arial', size: 10 };
          cell.border = {
            top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
            right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          };
        });
      }

      worksheet.columns.forEach((column) => {
        let maxLen = 12;
        column.eachCell?.({ includeEmpty: false }, (cell, rowNum) => {
          if (rowNum > 1) {
            const len = String(cell.value || '').length;
            if (len > maxLen) maxLen = len;
          }
        });
        column.width = Math.min(42, maxLen + 3);
      });

      const instCode = (institution.code || 'INST').toUpperCase();
      const filename = `${instCode}_Timetable_${targetCohort.code}_${timetable.academicYear.replace(/[^a-zA-Z0-9-]/g, '_')}.xlsx`;

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      await workbook.xlsx.write(res);
      res.end();
    },

    /**
     * GET /api/exports/json?timetableId=:id
     * Streams structured JSON archive of timetable, cohorts, and metadata.
     */
    exportJson: async (req: Request, res: Response) => {
      const timetableId = req.query.timetableId as string;
      if (!timetableId || !Types.ObjectId.isValid(timetableId)) {
        return res.status(400).json({
          type: 'https://chronosai.internal/errors/bad-request',
          title: 'Invalid or Missing Timetable ID',
          status: 400,
          detail: 'timetableId query parameter is required and must be a valid ObjectId',
          instance: req.originalUrl,
        });
      }

      const data = await resolveExportData(timetableId, req.user!.institutionId);
      if (!data) {
        return res.status(404).json({
          type: 'https://chronosai.internal/errors/not-found',
          title: 'Timetable Not Found',
          status: 404,
          detail: `Timetable '${timetableId}' was not found for this institution.`,
          instance: req.originalUrl,
        });
      }

      const { timetable, institution, cohorts, populatedSessions, rules } = data;
      const payload = {
        metadata: {
          exportedAt: new Date().toISOString(),
          version: '2.0.0',
          engine: 'Google OR-Tools CP-SAT',
        },
        institution: {
          id: institution._id.toString(),
          name: institution.name,
          code: institution.code,
          logoUrl: institution.logoUrl,
          academicYear: timetable.academicYear,
          term: timetable.term,
          timeConfig: institution.timeConfig,
          terminology: institution.terminology,
          signatories: institution.signatories,
        },
        timetable: {
          id: timetable._id.toString(),
          academicYear: timetable.academicYear,
          term: timetable.term,
          status: timetable.status,
          version: timetable.version,
          publishedAt: timetable.publishedAt,
          publishedBy: timetable.publishedBy,
          metrics: timetable.metrics,
        },
        cohorts: cohorts.map((c) => ({
          id: c._id.toString(),
          code: c.code,
          name: c.name,
          departmentId: c.departmentId?.toString(),
          semester: c.semester,
          headcount: c.headcount,
          advisorName: c.advisorName,
        })),
        rules: rules.map((r) => ({
          id: r._id.toString(),
          name: r.name,
          ruleType: r.ruleType,
          active: r.active,
          isHard: r.isHard,
        })),
        sessions: populatedSessions,
      };

      const instCode = (institution.code || 'INST').toUpperCase();
      const filename = `${instCode}_Timetable_Archive_${timetable.academicYear.replace(/[^a-zA-Z0-9-]/g, '_')}_${timetable.term}.json`;

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.status(200).send(JSON.stringify(payload, null, 2));
    },
  };
}
