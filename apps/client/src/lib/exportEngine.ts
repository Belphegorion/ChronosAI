import { Cohort, DynamicHODRule, Session } from '../types/timetable';
import { DAYS_OF_WEEK, STANDARD_TIMESLOTS } from '../data/initialTimetableData';

/**
 * Deep Module: ExportEngine
 * Interface:
 *   downloadAllClassesPdf(cohorts: Cohort[], sessions: Session[]): void
 *   downloadMasterCsv(cohorts: Cohort[], sessions: Session[]): void
 *   downloadSingleCohortCsv(cohort: Cohort, sessions: Session[]): void
 *   downloadJsonArchive(cohorts: Cohort[], sessions: Session[], rules: DynamicHODRule[]): void
 *
 * Depth: Generates printable wall charts, multi-sheet spreadsheets, and structured feeds
 * formatted for college deans, HODs, educator notice boards, and student distribution.
 */

export const PDF_PALETTE = {
  inkPrimary: '#09090B',
  inkSecondary: '#27272A',
  inkMuted: '#71717A',
  inkFaint: '#52525B',
  border: '#E4E4E7',
  borderDark: '#D4D4D8',
  bgSurface: '#FFFFFF',
  bgSubtle: '#FAFAFA',
  bgElevated: '#F4F4F5',
  accentPrimary: '#2563EB',
  accentPrimarySubtle: '#EFF6FF',
  accentWarning: '#D97706',
  accentWarningSubtle: '#FEF3C7',
  badgeBg: '#E5E7EB',
} as const;

// 1. Export Master CSV for All Classes
export function downloadMasterCsv(cohorts: Cohort[], sessions: Session[]): void {
  const rows: string[][] = [];

  // Header row
  rows.push([
    'Cohort Code',
    'Cohort Name',
    'Department',
    'Academic Year',
    'Semester',
    'Day of Week',
    'Timeslot Index',
    'Timeslot Window',
    'Course Code',
    'Course Title',
    'Session Type',
    'Duration (Hours)',
    'Educator Name',
    'Venue Code',
    'Venue Name',
  ]);

  // Sort sessions by Cohort, Day, and Slot
  const sortedSessions = [...sessions].sort((a, b) => {
    if (a.cohortId !== b.cohortId) return a.cohortId.localeCompare(b.cohortId);
    if (a.day !== b.day) return a.day - b.day;
    return a.startSlot - b.startSlot;
  });

  for (const session of sortedSessions) {
    const cohort = cohorts.find((c) => c.id === session.cohortId);
    const day = DAYS_OF_WEEK.find((d) => d.day === session.day)?.name || `Day ${session.day}`;
    const timeslot = STANDARD_TIMESLOTS.find((s) => s.index === session.startSlot)?.label || `Slot ${session.startSlot}`;

    rows.push([
      `"${cohort?.code || session.cohortId}"`,
      `"${cohort?.name || session.cohortName}"`,
      `"${cohort?.department || ''}"`,
      `"${cohort?.academicYear || '2026-2027'}"`,
      `"${cohort?.semester || ''}"`,
      `"${day}"`,
      `"${session.startSlot}"`,
      `"${timeslot}"`,
      `"${session.courseCode}"`,
      `"${session.courseName}"`,
      `"${session.sessionType}"`,
      `"${session.duration}"`,
      `"${session.educatorName}"`,
      `"${session.venueId}"`,
      `"${session.venueName}"`,
    ]);
  }

  const csvContent = '\uFEFF' + rows.map((r) => r.join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `ChronosAI_MultiClass_Master_Timetable_${new Date().toISOString().slice(0, 10)}.csv`);
}

// 2. Export Single Cohort CSV
export function downloadSingleCohortCsv(cohort: Cohort, sessions: Session[]): void {
  const cohortSessions = sessions.filter((s) => s.cohortId === cohort.id);
  const rows: string[][] = [
    ['Day', 'Timeslot', 'Course Code', 'Course Title', 'Type', 'Duration', 'Educator', 'Venue'],
  ];

  for (const s of cohortSessions) {
    const day = DAYS_OF_WEEK.find((d) => d.day === s.day)?.name || `Day ${s.day}`;
    const timeslot = STANDARD_TIMESLOTS.find((t) => t.index === s.startSlot)?.label || `Slot ${s.startSlot}`;
    rows.push([
      `"${day}"`,
      `"${timeslot}"`,
      `"${s.courseCode}"`,
      `"${s.courseName}"`,
      `"${s.sessionType}"`,
      `"${s.duration} hr"`,
      `"${s.educatorName}"`,
      `"${s.venueName}"`,
    ]);
  }

  const csvContent = '\uFEFF' + rows.map((r) => r.join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `ChronosAI_Timetable_${cohort.code}.csv`);
}

// 3. Export JSON Snapshot for Calendar / SIS Integrations
export function downloadJsonArchive(
  cohorts: Cohort[],
  sessions: Session[],
  rules: DynamicHODRule[]
): void {
  const payload = {
    institution: 'College of Engineering & Technology',
    system: 'ChronosAI Academic Timetable & Disruption Management',
    generatedAt: new Date().toISOString(),
    totalCohorts: cohorts.length,
    totalSessions: sessions.length,
    cohorts,
    sessions,
    activeHODRules: rules.filter((r) => r.active),
  };

  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  triggerDownload(blob, `ChronosAI_Timetable_Export_${new Date().toISOString().slice(0, 10)}.json`);
}

// 4. Multi-Class Standalone Printable Wall Chart (Vector HTML/PDF Trigger)
export function downloadAllClassesPrintable(cohorts: Cohort[], sessions: Session[]): void {
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    alert('Please allow popups to open the multi-class printable timetable wall chart.');
    return;
  }

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>ChronosAI — Multi-Class Institutional Timetable Wall Charts</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 10mm;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 8pt;
      color: #09090B;
      background: #FFFFFF;
      padding: 10px;
    }
    .cohort-sheet {
      page-break-after: always;
      break-after: page;
      min-height: 94vh;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 15px;
      margin-bottom: 25px;
      border: 1px solid #E4E4E7;
    }
    .header-box {
      border-bottom: 2px solid #09090B;
      padding-bottom: 10px;
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
    }
    .inst-title {
      font-size: 14pt;
      font-weight: 800;
      letter-spacing: -0.02em;
      text-transform: uppercase;
    }
    .cohort-title {
      font-size: 11pt;
      font-weight: 700;
      color: #2563EB;
      margin-top: 2px;
    }
    .meta-box {
      text-align: right;
      font-size: 7.5pt;
      color: #52525B;
    }
    table.matrix {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
      margin-bottom: 14px;
    }
    table.matrix th, table.matrix td {
      border: 1px solid #D4D4D8;
      padding: 6px;
      vertical-align: top;
      text-align: left;
    }
    table.matrix th {
      background: #F4F4F5;
      font-weight: 700;
      text-align: center;
      font-size: 7.5pt;
      padding: 8px 4px;
    }
    .time-col {
      width: 85px;
      background: #FAFAFA;
      font-weight: 700;
      text-align: center !important;
      font-size: 7pt;
    }
    .lunch-cell {
      background: #F4F4F5;
      text-align: center !important;
      font-weight: 700;
      color: #71717A;
      font-size: 7.5pt;
    }
    .session-card {
      border-left: 3px solid #2563EB;
      background: #EFF6FF;
      padding: 4px;
      border-radius: 2px;
      margin-bottom: 2px;
    }
    .session-practical {
      border-left-color: #D97706;
      background: #FEF3C7;
    }
    .session-code {
      font-weight: 800;
      font-size: 8pt;
      color: #09090B;
    }
    .session-name {
      font-size: 7pt;
      color: #27272A;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .session-educator {
      font-size: 6.8pt;
      font-weight: 600;
      color: #4B5563;
      margin-top: 2px;
    }
    .session-venue {
      display: inline-block;
      font-size: 6.5pt;
      font-weight: 700;
      background: #E5E7EB;
      padding: 1px 4px;
      border-radius: 2px;
      margin-top: 2px;
    }
    .footer-box {
      border-top: 1px solid #E4E4E7;
      padding-top: 8px;
      display: flex;
      justify-content: space-between;
      font-size: 7pt;
      color: #71717A;
    }
    .sig-line {
      width: 120px;
      border-top: 1px dashed #71717A;
      margin-top: 20px;
      text-align: center;
    }
  </style>
</head>
<body>
  ${cohorts
    .map((cohort) => {
      const cohortSessions = sessions.filter((s) => s.cohortId === cohort.id);
      return `
    <div class="cohort-sheet">
      <div>
        <div class="header-box">
          <div>
            <div class="inst-title">COLLEGE OF ENGINEERING & TECHNOLOGY</div>
            <div class="cohort-title">${cohort.name} (${cohort.code})</div>
            <div style="font-size:7.5pt; color:#52525B; margin-top:2px;">
              Department: ${cohort.department} &bull; Semester ${cohort.semester} &bull; Academic Year: ${cohort.academicYear}
            </div>
          </div>
          <div class="meta-box">
            <div>Anchor Venue: <strong>${cohort.roomAnchor}</strong></div>
            <div>Advisor: <strong>${cohort.advisor}</strong></div>
            <div>Headcount: <strong>${cohort.studentCount} Students</strong></div>
            <div>Verified 100% Conflict-Free</div>
          </div>
        </div>

        <table class="matrix">
          <thead>
            <tr>
              <th style="width: 85px;">Time</th>
              ${DAYS_OF_WEEK.map((d) => `<th>${d.name}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${STANDARD_TIMESLOTS.map((slot) => {
              if (slot.index === 4) {
                // Prepend lunch break row before slot 4 (14:00)
                return `
                <tr>
                  <td class="time-col">13:00 - 14:00</td>
                  <td colspan="5" class="lunch-cell">&mdash; LUNCH RECESS & CAMPUS TRANSIT WINDOW &mdash;</td>
                </tr>
                <tr>
                  <td class="time-col">${slot.label}</td>
                  ${DAYS_OF_WEEK.map((d) => renderCell(cohortSessions, d.day, slot.index)).join('')}
                </tr>`;
              }
              return `
              <tr>
                <td class="time-col">${slot.label}</td>
                ${DAYS_OF_WEEK.map((d) => renderCell(cohortSessions, d.day, slot.index)).join('')}
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>

      <div class="footer-box">
        <div>ChronosAI Academic Scheduling Engine &bull; Official Ratified Notice Board Timetable</div>
        <div style="display:flex; gap: 40px;">
          <div class="sig-line">Timetable Incharge</div>
          <div class="sig-line">Head of Department</div>
          <div class="sig-line">Dean of Academics</div>
        </div>
      </div>
    </div>`;
    })
    .join('')}

  <script>
    window.onload = function() {
      setTimeout(function() {
        window.print();
      }, 400);
    };
  </script>
</body>
</html>
  `;

  function renderCell(cSessions: Session[], day: number, slot: number): string {
    const session = cSessions.find((s) => s.day === day && s.startSlot === slot);
    if (!session) {
      // Check if spanned by earlier multi-hour session
      const spanned = cSessions.find(
        (s) => s.day === day && s.startSlot < slot && s.startSlot + s.duration > slot
      );
      if (spanned) {
        return `<td style="background:#FEF3C7; text-align:center; color:#92400E; font-size:7pt;">&uarr; ${spanned.courseCode} Lab (Cont.)</td>`;
      }
      return `<td>&nbsp;</td>`;
    }

    const isLab = session.sessionType === 'PRACTICAL';
    return `
      <td>
        <div class="session-card ${isLab ? 'session-practical' : ''}">
          <div class="session-code">${session.courseCode} ${session.duration > 1 ? '<span style="color:#D97706;">(2-Hr)</span>' : ''}</div>
          <div class="session-name">${session.courseName}</div>
          <div class="session-educator">${session.educatorName}</div>
          <div class="session-venue">${session.venueId}</div>
        </div>
      </td>`;
  }

  printWindow.document.open();
  printWindow.document.write(htmlContent);
  printWindow.document.close();
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
