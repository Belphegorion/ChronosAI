import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import {
  CalendarEventScopeSchema,
  CalendarEventTypeSchema,
  type CalendarEventScope,
  type CalendarEventType,
} from '@chronosai/shared-types';
import { CalendarEvent, AcademicYear } from '../models/index.js';
import { TenantContext } from '../tenancy/tenantContext.js';
import { parseCSV } from '../utils/csvParser.js';
import { addDaysToDateKey, formatUtcDateToKey } from '../utils/dateKeys.js';
import { invalidateTenantCalendarCache } from './calendarCacheService.js';

export interface CalendarImportRowPreview {
  rowNumber: number;
  title: string;
  type: CalendarEventType;
  startDateKey: string;
  endDateKey: string;
  scope: CalendarEventScope;
  affectsTeaching: boolean;
  description?: string;
  isLunarTentative: boolean;
  duplicateExisting: boolean;
  valid: boolean;
  error?: string;
}

export interface CalendarImportPreviewResult {
  format: 'CSV' | 'XLSX' | 'ICS';
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRows: number;
  items: CalendarImportRowPreview[];
}

const VALID_TYPES: ReadonlySet<string> = new Set(CalendarEventTypeSchema.options);
const VALID_SCOPES: ReadonlySet<string> = new Set(CalendarEventScopeSchema.options);

function normalizeDateString(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return formatUtcDateToKey(raw);
  }
  const s = String(raw ?? '').trim();
  if (!s) return null;

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s;
  }
  // YYYYMMDD (ICS)
  const ymdCompact = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ymdCompact) {
    return `${ymdCompact[1]}-${ymdCompact[2]}-${ymdCompact[3]}`;
  }
  // DD/MM/YYYY or DD-MM-YYYY (common in India/UK)
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return formatUtcDateToKey(parsed);
  }
  return null;
}

function normalizeEventType(raw: unknown, title = ''): CalendarEventType {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (VALID_TYPES.has(cleaned)) return cleaned as CalendarEventType;
  if (cleaned.includes('RESTRICTED') || cleaned.includes('OPTIONAL')) return 'RESTRICTED_HOLIDAY';
  if (cleaned.includes('EXAM') || title.toLowerCase().includes('exam')) return 'EXAM';
  if (cleaned.includes('VACATION') || cleaned.includes('BREAK') || title.toLowerCase().includes('vacation')) {
    return 'VACATION';
  }
  if (cleaned.includes('COMPENSAT') || cleaned.includes('MAKEUP')) return 'COMPENSATORY_DAY';
  if (cleaned.includes('WORK') || cleaned.includes('OVERRIDE')) return 'WORKING_DAY_OVERRIDE';
  if (cleaned.includes('EVENT') || cleaned.includes('FEST') || cleaned.includes('CONVOCATION')) {
    return 'INSTITUTE_EVENT';
  }
  return 'HOLIDAY';
}

function normalizeScope(raw: unknown): CalendarEventScope {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  if (VALID_SCOPES.has(cleaned)) return cleaned as CalendarEventScope;
  return 'INSTITUTE';
}

function parseBoolDefault(raw: unknown, defaultValue: boolean): boolean {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return defaultValue;
  if (['true', 'yes', '1', 'y'].includes(s)) return true;
  if (['false', 'no', '0', 'n'].includes(s)) return false;
  return defaultValue;
}

function defaultAffectsTeaching(type: CalendarEventType): boolean {
  if (type === 'RESTRICTED_HOLIDAY' || type === 'INSTITUTE_EVENT') return false;
  return true;
}

function decodeTextBuffer(buf: Buffer): string {
  // Handle UTF-16LE / UTF-16BE BOM or UTF-8
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le');
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf8');
  }
  return buf.toString('utf8');
}

function parseIcsEvents(text: string): Array<Record<string, unknown>> {
  // RFC 5545 unfolding: CRLF or LF followed by single space or tab
  const unfolded = text.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const events: Array<Record<string, unknown>> = [];
  let inEvent = false;
  let current: {
    summary?: string;
    description?: string;
    categories?: string;
    dtstartRaw?: string;
    dtstartDateOnly?: boolean;
    dtendRaw?: string;
    dtendDateOnly?: boolean;
  } = {};

  const unescapeIcs = (v: string) =>
    v.replace(/\\n/gi, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\').trim();

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line === 'BEGIN:VEVENT') {
      inEvent = true;
      current = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      if (inEvent && current.summary && current.dtstartRaw) {
        const startDateKey = normalizeDateString(current.dtstartRaw);
        let endDateKey = current.dtendRaw ? normalizeDateString(current.dtendRaw) : startDateKey;
        // RFC 5545 §3.6.1: VALUE=DATE DTEND is exclusive; convert to inclusive endDateKey
        if (startDateKey && endDateKey && current.dtendDateOnly && endDateKey > startDateKey) {
          const inclusiveEnd = addDaysToDateKey(endDateKey, -1);
          endDateKey = inclusiveEnd >= startDateKey ? inclusiveEnd : startDateKey;
        }
        events.push({
          title: current.summary,
          startDate: startDateKey || current.dtstartRaw,
          endDate: endDateKey || startDateKey || current.dtstartRaw,
          type: current.categories || current.summary,
          description: current.description,
        });
      }
      inEvent = false;
      current = {};
      continue;
    }
    if (!inEvent) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx < 0) continue;
    const propPart = line.slice(0, colonIdx).toUpperCase();
    const valPart = line.slice(colonIdx + 1);
    const propName = propPart.split(';')[0];

    if (propName === 'SUMMARY') current.summary = unescapeIcs(valPart);
    else if (propName === 'DESCRIPTION') current.description = unescapeIcs(valPart);
    else if (propName === 'CATEGORIES') current.categories = unescapeIcs(valPart);
    else if (propName === 'DTSTART') {
      current.dtstartRaw = valPart.trim();
      current.dtstartDateOnly = propPart.includes('VALUE=DATE') || /^\d{8}$/.test(valPart.trim());
    } else if (propName === 'DTEND') {
      current.dtendRaw = valPart.trim();
      current.dtendDateOnly = propPart.includes('VALUE=DATE') || /^\d{8}$/.test(valPart.trim());
    }
  }

  return events;
}

async function parseXlsxEvents(buffer: Buffer): Promise<Array<Record<string, unknown>>> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as any);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const rows: Array<Record<string, unknown>> = [];
  const headers: string[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowIdx) => {
    const vals = row.values as unknown[];
    if (rowIdx === 1) {
      for (let i = 1; i < vals.length; i++) {
        headers.push(String(vals[i] ?? '').trim());
      }
      return;
    }
    const obj: Record<string, unknown> = {};
    for (let i = 1; i <= headers.length; i++) {
      const h = headers[i - 1];
      if (!h) continue;
      let cellVal = vals[i];
      if (cellVal && typeof cellVal === 'object' && 'result' in (cellVal as any)) {
        cellVal = (cellVal as any).result;
      } else if (cellVal && typeof cellVal === 'object' && 'text' in (cellVal as any)) {
        cellVal = (cellVal as any).text;
      }
      obj[h] = cellVal;
    }
    rows.push(obj);
  });
  return rows;
}

function getField(row: Record<string, unknown>, candidates: string[]): unknown {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const match = keys.find(
      (k) => k.trim().toLowerCase().replace(/[\s_-]+/g, '') === cand.toLowerCase()
    );
    if (match && row[match] !== undefined && row[match] !== null && String(row[match]).trim() !== '') {
      return row[match];
    }
  }
  return undefined;
}

export async function previewCalendarEventsImport(
  institutionId: string,
  file: { buffer: Buffer; originalname: string; mimetype?: string }
): Promise<CalendarImportPreviewResult> {
  const lowerName = (file.originalname || '').toLowerCase();
  const textSample = decodeTextBuffer(file.buffer);
  let format: 'CSV' | 'XLSX' | 'ICS' = 'CSV';
  let rawRows: Array<Record<string, unknown>> = [];

  if (lowerName.endsWith('.ics') || textSample.includes('BEGIN:VCALENDAR')) {
    format = 'ICS';
    rawRows = parseIcsEvents(textSample);
  } else if (
    lowerName.endsWith('.xlsx') ||
    (file.buffer.length >= 2 && file.buffer[0] === 0x50 && file.buffer[1] === 0x4b)
  ) {
    format = 'XLSX';
    rawRows = await parseXlsxEvents(file.buffer);
  } else {
    format = 'CSV';
    const parsed = parseCSV(textSample);
    rawRows = parsed.rows.map((r) => r.data);
  }

  return TenantContext.run(institutionId, async () => {
    const existing = await CalendarEvent.find({ institutionId })
      .select('title startDateKey endDateKey')
      .lean();
    const existingSet = new Set(
      existing.map((e) => `${e.startDateKey}|${e.title.trim().toLowerCase()}`)
    );

    const items: CalendarImportRowPreview[] = rawRows.map((row, idx) => {
      const rowNumber = idx + 1;
      const titleRaw = getField(row, ['title', 'name', 'event', 'holiday', 'summary']);
      const title = String(titleRaw ?? '').trim();
      const startRaw = getField(row, ['startdate', 'startdatekey', 'date', 'from', 'dtstart']);
      const endRaw = getField(row, ['enddate', 'enddatekey', 'to', 'dtend']) ?? startRaw;
      const typeRaw = getField(row, ['type', 'category', 'eventtype', 'kind']);
      const scopeRaw = getField(row, ['scope', 'level']);
      const affectsRaw = getField(row, ['affectsteaching', 'cancelsclasses', 'holiday']);
      const descRaw = getField(row, ['description', 'notes', 'remarks']);
      const lunarRaw = getField(row, ['islunartentative', 'tentative', 'lunar']);

      const startDateKey = normalizeDateString(startRaw);
      const endDateKey = normalizeDateString(endRaw) || startDateKey;
      const type = normalizeEventType(typeRaw, title);
      const scope = normalizeScope(scopeRaw);
      const affectsTeaching = parseBoolDefault(affectsRaw, defaultAffectsTeaching(type));

      let error: string | undefined;
      if (title.length < 2) {
        error = 'Missing or too-short event title (min 2 chars)';
      } else if (!startDateKey || !endDateKey) {
        error = 'Invalid or missing startDate / endDate (expected YYYY-MM-DD)';
      } else if (startDateKey > endDateKey) {
        error = `startDate (${startDateKey}) is after endDate (${endDateKey})`;
      }

      const duplicateExisting = Boolean(
        title && startDateKey && existingSet.has(`${startDateKey}|${title.toLowerCase()}`)
      );

      return {
        rowNumber,
        title: title || `Untitled Event ${rowNumber}`,
        type,
        startDateKey: startDateKey || '',
        endDateKey: endDateKey || '',
        scope,
        affectsTeaching,
        description: descRaw ? String(descRaw).trim().slice(0, 500) : undefined,
        isLunarTentative: parseBoolDefault(lunarRaw, false),
        duplicateExisting,
        valid: !error,
        error,
      };
    });

    const validRows = items.filter((i) => i.valid).length;
    const duplicateRows = items.filter((i) => i.duplicateExisting).length;

    return {
      format,
      totalRows: items.length,
      validRows,
      invalidRows: items.length - validRows,
      duplicateRows,
      items,
    };
  });
}

export async function commitCalendarEventsImport(
  institutionId: string,
  userId: string,
  params: {
    academicYearId?: string;
    termId?: string;
    source?: 'IMPORT' | 'SUGGESTED';
    skipDuplicates?: boolean;
    items: Array<{
      title: string;
      type: CalendarEventType;
      startDateKey: string;
      endDateKey: string;
      scope?: CalendarEventScope;
      scopeIds?: string[];
      affectsTeaching?: boolean;
      description?: string;
      isLunarTentative?: boolean;
    }>;
    redisUrl?: string;
  }
): Promise<{ importBatchId: string; insertedCount: number; skippedDuplicates: number }> {
  return TenantContext.run(institutionId, async () => {
    let yearId = params.academicYearId;
    if (!yearId) {
      const activeYear =
        (await AcademicYear.findOne({ institutionId, status: 'ACTIVE' }).lean()) ||
        (await AcademicYear.findOne({ institutionId }).sort({ startDateKey: -1 }).lean());
      if (!activeYear) {
        throw new Error('No AcademicYear found for institution; create an academic year first');
      }
      yearId = activeYear._id.toString();
    }

    const existing = await CalendarEvent.find({ institutionId, academicYearId: yearId })
      .select('title startDateKey')
      .lean();
    const existingSet = new Set(
      existing.map((e) => `${e.startDateKey}|${e.title.trim().toLowerCase()}`)
    );

    const importBatchId = crypto.randomUUID();
    const docsToInsert: Array<Record<string, unknown>> = [];
    let skippedDuplicates = 0;

    for (const item of params.items) {
      const key = `${item.startDateKey}|${item.title.trim().toLowerCase()}`;
      if (params.skipDuplicates !== false && existingSet.has(key)) {
        skippedDuplicates += 1;
        continue;
      }
      existingSet.add(key);

      docsToInsert.push({
        institutionId,
        academicYearId: yearId,
        termId: params.termId || undefined,
        title: item.title.trim(),
        description: item.description,
        type: item.type,
        startDateKey: item.startDateKey,
        endDateKey: item.endDateKey,
        affectsTeaching: item.affectsTeaching ?? defaultAffectsTeaching(item.type),
        scope: item.scope || 'INSTITUTE',
        scopeIds: item.scopeIds || [],
        source: params.source || 'IMPORT',
        confirmationStatus: 'CONFIRMED',
        isLunarTentative: Boolean(item.isLunarTentative),
        importBatchId,
        createdBy: userId,
      });
    }

    if (docsToInsert.length > 0) {
      await CalendarEvent.insertMany(docsToInsert);
      await invalidateTenantCalendarCache(institutionId, params.redisUrl);
    }

    return {
      importBatchId,
      insertedCount: docsToInsert.length,
      skippedDuplicates,
    };
  });
}
