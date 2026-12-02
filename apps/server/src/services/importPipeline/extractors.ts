import ExcelJS from 'exceljs';
import type {
  ImportExtractor,
  ParsedCell,
  ParsedMergeSpan,
  ParsedSheet,
  ParsedWorkbook,
} from './types.js';

export class UploadFormatError extends Error {
  public readonly status = 422;
  public readonly type = 'https://chronosai.internal/errors/unsupported-import-format';
  public readonly title = 'Unsupported or Unreadable Timetable File';

  constructor(message: string) {
    super(message);
    this.name = 'UploadFormatError';
  }
}

const MAX_SHEETS = 40;
const MAX_ROWS_PER_SHEET = 8000;
const MAX_COLS_PER_SHEET = 150;

export function toExcelColLabel(colZeroIdx: number): string {
  let n = colZeroIdx + 1;
  let label = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

export function makeCellRef(rowZeroIdx: number, colZeroIdx: number): string {
  return `${toExcelColLabel(colZeroIdx)}${rowZeroIdx + 1}`;
}

export function parseA1Ref(ref: string): { row: number; col: number } | null {
  const m = ref.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) {
    col = col * 26 + (ch.charCodeAt(0) - 64);
  }
  return { row: parseInt(m[2], 10) - 1, col: col - 1 };
}

/**
 * Neutralizes Excel/CSV formula injection prefixes (=, +, -, @, leading tab/CR)
 * while preserving ordinary negative numbers or normal timetable strings.
 */
export function sanitizeSpreadsheetString(raw: string): {
  text: string;
  formulaInjectionFlag: boolean;
} {
  const trimmed = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!trimmed) return { text: '', formulaInjectionFlag: false };

  const startsWithFormulaChar = /^[=+\-@\t]/.test(trimmed);
  const isSimpleNegativeNumber = /^-\d+(\.\d+)?$/.test(trimmed);
  if (startsWithFormulaChar && !isSimpleNegativeNumber) {
    // Strip leading dangerous formula characters so data stays readable and inert
    const neutralized = trimmed.replace(/^[=+\-@\t]+/, '').trim();
    return {
      text: neutralized || `[sanitized:${trimmed.slice(1)}]`,
      formulaInjectionFlag: true,
    };
  }
  return { text: trimmed, formulaInjectionFlag: false };
}

export function inspectUploadFormat(
  buffer: Buffer,
  originalFilename: string
): { format: 'XLSX' | 'CSV' | 'TSV'; encoding?: string } {
  if (!buffer || buffer.length === 0) {
    throw new UploadFormatError('Uploaded file is empty.');
  }

  const lowerName = originalFilename.toLowerCase();

  // Check OLE2 Compound Document signature (legacy binary .xls OR password-protected OOXML)
  if (
    buffer.length >= 4 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0
  ) {
    if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xlsm')) {
      throw new UploadFormatError(
        'This .xlsx file appears to be password-protected or encrypted. Remove workbook protection in Excel and re-upload.'
      );
    }
    throw new UploadFormatError(
      'Legacy binary .xls format is not supported for security and parsing reliability. Open the file in Excel/LibreOffice and "Save As" .xlsx or .csv.'
    );
  }

  // Reject PDF / Images / Executables explicitly
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF') {
    throw new UploadFormatError(
      'PDF timetable files are not supported in direct import yet. Export or copy your timetable into .xlsx or .csv (download a template for the fastest import).'
    );
  }
  if (
    (buffer.length >= 4 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47) ||
    (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
  ) {
    throw new UploadFormatError(
      'Image/scanned timetable files are not supported in direct import yet. Use an .xlsx or .csv timetable file.'
    );
  }
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    throw new UploadFormatError('Executable binary files are rejected.');
  }

  // Check ZIP/OOXML magic bytes (PK\x03\x04)
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')) {
      throw new UploadFormatError(
        'File extension is .csv/.tsv, but its binary contents are a ZIP/Excel archive. Rename to .xlsx or save as CSV.'
      );
    }
    return { format: 'XLSX' };
  }

  if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xlsm')) {
    throw new UploadFormatError(
      'File has an .xlsx extension but lacks valid OpenXML ZIP headers (it may be corrupted, renamed CSV, or encrypted).'
    );
  }

  // Detect text encoding (UTF-16LE, UTF-16BE, UTF-8 BOM, UTF-8, Windows-1252)
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { format: lowerName.endsWith('.tsv') ? 'TSV' : 'CSV', encoding: 'utf-16le' };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return { format: lowerName.endsWith('.tsv') ? 'TSV' : 'CSV', encoding: 'utf-16be' };
  }

  // Check for random binary non-text bytes (excluding UTF-16 which we checked above)
  const probe = buffer.subarray(0, Math.min(buffer.length, 4096));
  let nullCount = 0;
  for (let i = 0; i < probe.length; i++) {
    if (probe[i] === 0x00) nullCount++;
  }
  if (nullCount > 2) {
    throw new UploadFormatError(
      'Uploaded file contains binary data that is neither a valid .xlsx workbook nor a text .csv/.tsv file.'
    );
  }

  return { format: lowerName.endsWith('.tsv') ? 'TSV' : 'CSV', encoding: 'utf-8-or-win1252' };
}

export function decodeDelimitedBuffer(buffer: Buffer): { text: string; detectedEncoding: string } {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { text: buffer.subarray(2).toString('utf16le'), detectedEncoding: 'utf-16le' };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buffer.length - 2);
    for (let i = 2; i + 1 < buffer.length; i += 2) {
      swapped[i - 2] = buffer[i + 1];
      swapped[i - 1] = buffer[i];
    }
    return { text: swapped.toString('utf16le'), detectedEncoding: 'utf-16be' };
  }
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { text: buffer.subarray(3).toString('utf8'), detectedEncoding: 'utf-8-bom' };
  }

  try {
    const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
    return { text: utf8Decoder.decode(buffer), detectedEncoding: 'utf-8' };
  } catch {
    const win1252 = new TextDecoder('windows-1252');
    return { text: win1252.decode(buffer), detectedEncoding: 'windows-1252' };
  }
}

function detectDelimiter(text: string, hint: 'CSV' | 'TSV'): string {
  if (hint === 'TSV') return '\t';
  const sampleLines = text.split(/\r?\n/).slice(0, 8).filter((l) => l.trim().length > 0);
  const candidates = [',', '\t', ';'];
  let best = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    let counts = 0;
    for (const line of sampleLines) {
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') inQuotes = !inQuotes;
        else if (!inQuotes && line[i] === delim) counts++;
      }
    }
    if (counts > bestScore) {
      bestScore = counts;
      best = delim;
    }
  }
  return bestScore > 0 ? best : ',';
}

function parseDelimitedMatrix(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

function extractCellValue(rawVal: unknown): string {
  if (rawVal === null || rawVal === undefined) return '';
  if (rawVal instanceof Date) {
    const hh = String(rawVal.getUTCHours()).padStart(2, '0');
    const mm = String(rawVal.getUTCMinutes()).padStart(2, '0');
    if (rawVal.getUTCFullYear() <= 1900) {
      return `${hh}:${mm}`;
    }
    return rawVal.toISOString().slice(0, 10);
  }
  if (typeof rawVal === 'object') {
    const obj = rawVal as Record<string, any>;
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((part: any) => String(part?.text ?? '')).join('');
    }
    if ('result' in obj && obj.result !== undefined) {
      return extractCellValue(obj.result);
    }
    if ('text' in obj && obj.text !== undefined) {
      return String(obj.text);
    }
    if ('error' in obj) {
      return '';
    }
  }
  return String(rawVal);
}

export class CsvExtractor implements ImportExtractor {
  public readonly name = 'CsvExtractor';

  supports(format: 'XLSX' | 'CSV' | 'TSV'): boolean {
    return format === 'CSV' || format === 'TSV';
  }

  async extract(buffer: Buffer, filename: string): Promise<ParsedWorkbook> {
    const lower = filename.toLowerCase();
    const format: 'CSV' | 'TSV' = lower.endsWith('.tsv') ? 'TSV' : 'CSV';
    const { text, detectedEncoding } = decodeDelimitedBuffer(buffer);
    const delimiter = detectDelimiter(text, format);
    const matrix = parseDelimitedMatrix(text, delimiter);

    if (matrix.length === 0) {
      throw new UploadFormatError('The uploaded CSV/TSV file contains no readable rows.');
    }
    if (matrix.length > MAX_ROWS_PER_SHEET) {
      throw new UploadFormatError(`CSV exceeds maximum supported ${MAX_ROWS_PER_SHEET} rows.`);
    }

    const colCount = Math.min(
      MAX_COLS_PER_SHEET,
      matrix.reduce((max, r) => Math.max(max, r.length), 0)
    );

    const warnings: string[] = [];
    if (detectedEncoding === 'windows-1252') {
      warnings.push('Decoded CSV using Windows-1252 fallback encoding.');
    }

    const rows: ParsedCell[][] = matrix.map((r, rIdx) => {
      const cells: ParsedCell[] = [];
      for (let cIdx = 0; cIdx < colCount; cIdx++) {
        const { text: sanitized, formulaInjectionFlag } = sanitizeSpreadsheetString(r[cIdx] ?? '');
        cells.push({
          row: rIdx,
          col: cIdx,
          cellRef: makeCellRef(rIdx, cIdx),
          rawText: sanitized,
          formulaInjectionFlag,
          isMergedMaster: false,
          isMergedSlave: false,
          rowSpan: 1,
          colSpan: 1,
        });
      }
      return cells;
    });

    return {
      format,
      sheets: [
        {
          name: 'Sheet1',
          rowCount: rows.length,
          colCount,
          merges: [],
          rows,
        },
      ],
      warnings,
    };
  }
}

export class XlsxExtractor implements ImportExtractor {
  public readonly name = 'XlsxExtractor';

  supports(format: 'XLSX' | 'CSV' | 'TSV'): boolean {
    return format === 'XLSX';
  }

  async extract(buffer: Buffer): Promise<ParsedWorkbook> {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as any);
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.toLowerCase().includes('encrypt') || msg.toLowerCase().includes('password')) {
        throw new UploadFormatError(
          'Workbook is password-protected. Remove workbook protection and re-upload as .xlsx or .csv.'
        );
      }
      throw new UploadFormatError(`Could not parse .xlsx workbook: ${msg || 'corrupted archive'}`);
    }

    if (workbook.worksheets.length === 0) {
      throw new UploadFormatError('Workbook contains zero worksheets.');
    }
    if (workbook.worksheets.length > MAX_SHEETS) {
      throw new UploadFormatError(`Workbook exceeds maximum ${MAX_SHEETS} sheets.`);
    }

    const warnings: string[] = [];
    const sheets: ParsedSheet[] = [];

    for (const ws of workbook.worksheets) {
      const rawRowCount = Math.min(ws.rowCount || 0, MAX_ROWS_PER_SHEET);
      const rawColCount = Math.min(ws.columnCount || 0, MAX_COLS_PER_SHEET);
      if (ws.rowCount > MAX_ROWS_PER_SHEET) {
        warnings.push(`Sheet "${ws.name}" truncated at ${MAX_ROWS_PER_SHEET} rows.`);
      }
      if (rawRowCount === 0 || rawColCount === 0) continue;

      // Parse merge ranges (e.g. "B4:C4")
      const mergeRanges: ParsedMergeSpan[] = [];
      const masterByCoord = new Map<string, ParsedMergeSpan>();
      const slaveSet = new Set<string>();

      const merges = (ws.model?.merges || []) as string[];
      for (const rangeStr of merges) {
        const [startRef, endRef] = String(rangeStr).split(':');
        if (!startRef || !endRef) continue;
        const startPos = parseA1Ref(startRef);
        const endPos = parseA1Ref(endRef);
        if (!startPos || !endPos) continue;
        const span: ParsedMergeSpan = {
          startRow: startPos.row,
          startCol: startPos.col,
          endRow: Math.min(endPos.row, MAX_ROWS_PER_SHEET - 1),
          endCol: Math.min(endPos.col, MAX_COLS_PER_SHEET - 1),
          topLeftRef: startRef.toUpperCase(),
        };
        mergeRanges.push(span);
        masterByCoord.set(`${span.startRow}:${span.startCol}`, span);
        for (let rr = span.startRow; rr <= span.endRow; rr++) {
          for (let cc = span.startCol; cc <= span.endCol; cc++) {
            if (rr !== span.startRow || cc !== span.startCol) {
              slaveSet.add(`${rr}:${cc}`);
            }
          }
        }
      }

      const rows: ParsedCell[][] = [];
      for (let r = 0; r < rawRowCount; r++) {
        const wsRow = ws.getRow(r + 1);
        const rowCells: ParsedCell[] = [];
        for (let c = 0; c < rawColCount; c++) {
          const coordKey = `${r}:${c}`;
          const masterSpan = masterByCoord.get(coordKey);
          const isSlave = slaveSet.has(coordKey);
          const excelCell = wsRow.getCell(c + 1);
          const strVal = isSlave ? '' : extractCellValue(excelCell?.value);
          const { text: sanitized, formulaInjectionFlag } = sanitizeSpreadsheetString(strVal);

          rowCells.push({
            row: r,
            col: c,
            cellRef: makeCellRef(r, c),
            rawText: sanitized,
            formulaInjectionFlag,
            isMergedMaster: Boolean(masterSpan),
            isMergedSlave: isSlave,
            rowSpan: masterSpan ? masterSpan.endRow - masterSpan.startRow + 1 : 1,
            colSpan: masterSpan ? masterSpan.endCol - masterSpan.startCol + 1 : 1,
          });
        }
        rows.push(rowCells);
      }

      // Trim completely empty trailing rows
      while (rows.length > 0 && rows[rows.length - 1].every((cell) => !cell.rawText)) {
        rows.pop();
      }

      if (rows.length > 0) {
        sheets.push({
          name: ws.name,
          rowCount: rows.length,
          colCount: rawColCount,
          merges: mergeRanges,
          rows,
        });
      }
    }

    if (sheets.length === 0) {
      throw new UploadFormatError('Workbook worksheets contain no timetable data.');
    }

    return {
      format: 'XLSX',
      sheets,
      warnings,
    };
  }
}

const EXTRACTORS: ImportExtractor[] = [new XlsxExtractor(), new CsvExtractor()];

export async function extractWorkbook(
  buffer: Buffer,
  filename: string,
  _mimeType?: string
): Promise<ParsedWorkbook> {
  const { format } = inspectUploadFormat(buffer, filename);
  const extractor = EXTRACTORS.find((ex) => ex.supports(format));
  if (!extractor) {
    throw new UploadFormatError(`No extractor registered for format ${format}`);
  }
  return extractor.extract(buffer, filename);
}
