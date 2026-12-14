import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export type XlsxCellValue = string | number | boolean | Date | null;

export interface ParsedXlsxSheet {
  name: string;
  rowCount: number;
  columnCount: number;
  merges: string[];
  rows: Map<number, Map<number, XlsxCellValue>>;
}

export interface ParsedXlsxWorkbook {
  worksheets: ParsedXlsxSheet[];
}

export type XlsxStyleName = 'default' | 'bold' | 'title' | 'header' | 'cell';

export interface XlsxCellInput {
  value: string | number | boolean | null | undefined;
  style?: XlsxStyleName;
}

export type XlsxRowCellInput =
  | XlsxCellInput
  | string
  | number
  | boolean
  | null
  | undefined;

export interface XlsxEmbeddedImage {
  buffer: Buffer;
  col: number;
  row: number;
  widthPx: number;
  heightPx: number;
}

export interface XlsxSheetInput {
  name: string;
  rows: XlsxRowCellInput[][];
  merges?: string[];
  freezeRows?: number;
  colWidths?: number[];
  rowHeights?: Record<number, number>;
  image?: XlsxEmbeddedImage;
}

const MAX_ZIP_ENTRIES = 500;
const MAX_ENTRY_BYTES = 25 * 1024 * 1024; // 25 MiB per XML entry
const MAX_TOTAL_BYTES = 50 * 1024 * 1024; // 50 MiB total inflated archive

const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

function escapeXml(raw: string): string {
  // Strip XML 1.0 invalid control characters while preserving \t, \n, \r
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  return cleaned
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(raw: string): string {
  return raw.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (_match, entity: string) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const codePoint = entity.startsWith('#x')
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
        if (!Number.isFinite(codePoint) || codePoint <= 0 || codePoint > 0x10ffff) {
          return '';
        }
        return String.fromCodePoint(codePoint);
      }
    }
  });
}

function assertNoXxe(xml: string, entryName: string): void {
  if (/<!ENTITY\b/i.test(xml) || /<!DOCTYPE\b/i.test(xml)) {
    throw new Error(`Unsafe XML declaration detected in '${entryName}'`);
  }
}

function parseAttributes(attrText: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = attrRegex.exec(attrText)) !== null) {
    attrs[m[1]] = unescapeXml(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

export function colIndexToLetters(colZeroIdx: number): string {
  let n = colZeroIdx + 1;
  let label = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

function parseCellCoord(ref: string): { row0: number; col0: number } | null {
  const m = /^([A-Za-z]{1,4})(\d{1,7})$/.exec(ref.trim());
  if (!m) return null;
  let col1 = 0;
  const letters = m[1].toUpperCase();
  for (let i = 0; i < letters.length; i++) {
    col1 = col1 * 26 + (letters.charCodeAt(i) - 64);
  }
  const row1 = Number.parseInt(m[2], 10);
  if (row1 < 1 || col1 < 1) return null;
  return { row0: row1 - 1, col0: col1 - 1 };
}

function excelSerialToUtcDate(serial: number): Date {
  // Excel 1900 date system (with 1900 leap-year bug offset 25569 days from 1970-01-01)
  const utcMs = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(utcMs);
}

function isDateNumberFormat(numFmtId: number, formatCode?: string): boolean {
  if ((numFmtId >= 14 && numFmtId <= 22) || (numFmtId >= 45 && numFmtId <= 47)) {
    return true;
  }
  if (!formatCode) return false;
  // Remove quoted literals and color brackets [Red]
  const stripped = formatCode
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '');
  return /[ymdhis]/i.test(stripped) && !/#|0\.00/.test(stripped);
}

function parseStylesDateFlags(stylesXml?: string): boolean[] {
  if (!stylesXml) return [];
  assertNoXxe(stylesXml, 'xl/styles.xml');

  const customFormats = new Map<number, string>();
  const numFmtRegex = /<numFmt\b([^>]*?)\/?\s*>/g;
  let m: RegExpExecArray | null;
  while ((m = numFmtRegex.exec(stylesXml)) !== null) {
    const attrs = parseAttributes(m[1]);
    const id = Number.parseInt(attrs.numFmtId || '', 10);
    if (Number.isFinite(id) && attrs.formatCode) {
      customFormats.set(id, attrs.formatCode);
    }
  }

  const cellXfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml);
  if (!cellXfsMatch) return [];

  const flags: boolean[] = [];
  const xfRegex = /<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g;
  let xfMatch: RegExpExecArray | null;
  while ((xfMatch = xfRegex.exec(cellXfsMatch[1])) !== null) {
    const attrs = parseAttributes(xfMatch[1]);
    const numFmtId = Number.parseInt(attrs.numFmtId || '0', 10);
    const applyNumberFormat = attrs.applyNumberFormat !== '0';
    const customCode = customFormats.get(numFmtId);
    flags.push(applyNumberFormat && isDateNumberFormat(numFmtId, customCode));
  }
  return flags;
}

function extractTextRunsFromXml(fragment: string): string {
  // Strip phonetic guide runs (<rPh>...</rPh>) so Japanese/CJK ruby annotations don't pollute cell text
  const withoutPhonetic = fragment.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  const parts: string[] = [];
  const tRegex = /<t(?:\s+[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s+[^>]*)?\/>/g;
  let m: RegExpExecArray | null;
  while ((m = tRegex.exec(withoutPhonetic)) !== null) {
    parts.push(unescapeXml(m[1] ?? ''));
  }
  return parts.join('');
}

function parseSharedStrings(sstXml?: string): string[] {
  if (!sstXml) return [];
  assertNoXxe(sstXml, 'xl/sharedStrings.xml');
  const strings: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = siRegex.exec(sstXml)) !== null) {
    strings.push(extractTextRunsFromXml(m[1] ?? ''));
  }
  return strings;
}

function normalizeZipPath(target: string): string {
  const cleaned = target.replace(/\\/g, '/').replace(/^\/+/, '');
  return cleaned.startsWith('xl/') ? cleaned : `xl/${cleaned}`;
}

function resolveWorkbookSheetPaths(
  files: Record<string, Uint8Array>
): Array<{ name: string; path: string }> {
  const workbookBytes = files['xl/workbook.xml'];
  if (!workbookBytes) {
    throw new Error('Missing xl/workbook.xml');
  }
  const workbookXml = strFromU8(workbookBytes);
  assertNoXxe(workbookXml, 'xl/workbook.xml');

  const relMap = new Map<string, string>();
  const relBytes = files['xl/_rels/workbook.xml.rels'];
  if (relBytes) {
    const relXml = strFromU8(relBytes);
    assertNoXxe(relXml, 'xl/_rels/workbook.xml.rels');
    const relRegex = /<Relationship\b([^>]*?)\/?\s*>/g;
    let m: RegExpExecArray | null;
    while ((m = relRegex.exec(relXml)) !== null) {
      const attrs = parseAttributes(m[1]);
      if (attrs.Id && attrs.Target) {
        relMap.set(attrs.Id, normalizeZipPath(attrs.Target));
      }
    }
  }

  const sheets: Array<{ name: string; path: string }> = [];
  const sheetRegex = /<sheet\b([^>]*?)\/?\s*>/g;
  let m: RegExpExecArray | null;
  let index = 1;
  while ((m = sheetRegex.exec(workbookXml)) !== null) {
    const attrs = parseAttributes(m[1]);
    const name = attrs.name || `Sheet${index}`;
    const rid = attrs['r:id'] || attrs['id'];
    const targetPath = (rid && relMap.get(rid)) || `xl/worksheets/sheet${index}.xml`;
    sheets.push({ name, path: targetPath });
    index++;
  }
  return sheets;
}

function parseWorksheetXml(
  sheetName: string,
  xml: string,
  sharedStrings: string[],
  dateXfFlags: boolean[]
): ParsedXlsxSheet {
  assertNoXxe(xml, sheetName);

  const merges: string[] = [];
  const mergeRegex = /<mergeCell\b([^>]*?)\/?\s*>/g;
  let mergeMatch: RegExpExecArray | null;
  while ((mergeMatch = mergeRegex.exec(xml)) !== null) {
    const attrs = parseAttributes(mergeMatch[1]);
    if (attrs.ref) {
      merges.push(attrs.ref);
    }
  }

  const rows = new Map<number, Map<number, XlsxCellValue>>();
  let maxRow1 = 0;
  let maxCol1 = 0;

  const sheetDataMatch = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml);
  const sheetDataBody = sheetDataMatch ? sheetDataMatch[1] : '';

  const rowRegex = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;
  let implicitRow1 = 0;

  while ((rowMatch = rowRegex.exec(sheetDataBody)) !== null) {
    const rowAttrs = parseAttributes(rowMatch[1]);
    implicitRow1 += 1;
    const currentRow1 = rowAttrs.r ? Number.parseInt(rowAttrs.r, 10) : implicitRow1;
    if (Number.isFinite(currentRow1) && currentRow1 > implicitRow1) {
      implicitRow1 = currentRow1;
    }

    const rowBody = rowMatch[2];
    const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    let implicitCol1 = 0;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const cellAttrs = parseAttributes(cellMatch[1]);
      const cellInner = cellMatch[2] ?? '';
      implicitCol1 += 1;

      let row1 = currentRow1;
      let col1 = implicitCol1;
      if (cellAttrs.r) {
        const parsedCoord = parseCellCoord(cellAttrs.r);
        if (parsedCoord) {
          row1 = parsedCoord.row0 + 1;
          col1 = parsedCoord.col0 + 1;
          implicitCol1 = col1;
        }
      }

      const cellType = cellAttrs.t || 'n';
      const styleIdx = cellAttrs.s ? Number.parseInt(cellAttrs.s, 10) : -1;
      const isDateStyle = styleIdx >= 0 && Boolean(dateXfFlags[styleIdx]);

      let value: XlsxCellValue = null;
      if (cellType === 'inlineStr') {
        const isMatch = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(cellInner);
        value = isMatch ? extractTextRunsFromXml(isMatch[1]) : '';
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cellInner);
        const rawV = vMatch ? unescapeXml(vMatch[1]) : undefined;
        if (rawV !== undefined) {
          if (cellType === 's') {
            const idx = Number.parseInt(rawV, 10);
            value = Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length
              ? sharedStrings[idx]
              : '';
          } else if (cellType === 'str') {
            value = rawV;
          } else if (cellType === 'b') {
            value = rawV === '1' || rawV.toLowerCase() === 'true';
          } else if (cellType === 'e') {
            value = null;
          } else if (cellType === 'd') {
            const d = new Date(rawV);
            value = Number.isNaN(d.getTime()) ? rawV : d;
          } else {
            const num = Number(rawV);
            if (!Number.isNaN(num)) {
              value = isDateStyle ? excelSerialToUtcDate(num) : num;
            } else {
              value = rawV;
            }
          }
        }
      }

      if (value !== null) {
        let rowMap = rows.get(row1);
        if (!rowMap) {
          rowMap = new Map<number, XlsxCellValue>();
          rows.set(row1, rowMap);
        }
        rowMap.set(col1, value);
        if (row1 > maxRow1) maxRow1 = row1;
        if (col1 > maxCol1) maxCol1 = col1;
      }
    }
  }

  return {
    name: sheetName,
    rowCount: maxRow1,
    columnCount: maxCol1,
    merges,
    rows,
  };
}

export function readXlsxWorkbook(buffer: Buffer): ParsedXlsxWorkbook {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    throw new Error('Invalid or empty .xlsx file');
  }

  if (buffer.subarray(0, 8).equals(OLE2_MAGIC)) {
    throw new Error('Workbook is encrypted/password-protected (OLE2 container).');
  }

  let entryCount = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength), {
      filter(file) {
        entryCount += 1;
        if (entryCount > MAX_ZIP_ENTRIES) {
          throw new Error(`Workbook ZIP archive exceeds maximum ${MAX_ZIP_ENTRIES} entries.`);
        }
        if (file.originalSize > MAX_ENTRY_BYTES) {
          throw new Error(`Workbook entry '${file.name}' exceeds size limit.`);
        }
        return true;
      },
    });
  } catch (err: any) {
    throw new Error(err?.message || 'Corrupted .xlsx ZIP archive');
  }

  let totalBytes = 0;
  for (const [name, data] of Object.entries(files)) {
    totalBytes += data.byteLength;
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new Error('Workbook decompressed payload exceeds maximum size limit.');
    }
    if (name === 'EncryptionInfo' || name === 'EncryptedPackage') {
      throw new Error('Workbook is encrypted/password-protected.');
    }
  }

  const sharedStrings = parseSharedStrings(
    files['xl/sharedStrings.xml'] ? strFromU8(files['xl/sharedStrings.xml']) : undefined
  );
  const dateXfFlags = parseStylesDateFlags(
    files['xl/styles.xml'] ? strFromU8(files['xl/styles.xml']) : undefined
  );

  const sheetDefs = resolveWorkbookSheetPaths(files);
  const worksheets: ParsedXlsxSheet[] = [];
  for (const sheetDef of sheetDefs) {
    const sheetBytes = files[sheetDef.path];
    if (!sheetBytes) continue;
    worksheets.push(
      parseWorksheetXml(sheetDef.name, strFromU8(sheetBytes), sharedStrings, dateXfFlags)
    );
  }

  return { worksheets };
}

const STYLE_INDEX: Record<XlsxStyleName, number> = {
  default: 0,
  bold: 1,
  title: 2,
  header: 3,
  cell: 4,
};

function sanitizeSheetName(raw: string, usedNames: Set<string>): string {
  const cleaned = (raw || 'Sheet')
    .replace(/[\\/?*[\]:]/g, ' ')
    .trim()
    .slice(0, 31) || 'Sheet';
  let candidate = cleaned;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = `${cleaned.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="4">
    <font><sz val="10"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><name val="Arial"/></font>
    <font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF2563EB"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="medium"><color rgb="FF1D4ED8"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="middle"/></xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="middle"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
  </cellXfs>
</styleSheet>`;
}

export function buildXlsxBuffer(
  sheets: XlsxSheetInput[],
  options: { creator?: string } = {}
): Buffer {
  const sharedStrings: string[] = [];
  const sharedStringIndex = new Map<string, number>();

  const internString = (text: string): number => {
    const existing = sharedStringIndex.get(text);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(text);
    sharedStringIndex.set(text, idx);
    return idx;
  };

  const usedNames = new Set<string>();
  const zipEntries: Record<string, Uint8Array> = {};
  const sheetMeta: Array<{ name: string; relId: string; sheetId: number }> = [];
  const imageRels: Array<{ sheetIdx1: number; imagePath: string; drawingIdx1: number }> = [];

  sheets.forEach((sheet, idx) => {
    const sheetIdx1 = idx + 1;
    const safeName = sanitizeSheetName(sheet.name, usedNames);
    sheetMeta.push({ name: safeName, relId: `rId${sheetIdx1}`, sheetId: sheetIdx1 });

    // Compute auto column widths when colWidths not supplied
    const maxCols = sheet.rows.reduce((m, row) => Math.max(m, row.length), 0);
    const colWidths: number[] = [];
    for (let c = 0; c < maxCols; c++) {
      if (sheet.colWidths && sheet.colWidths[c] !== undefined) {
        colWidths.push(sheet.colWidths[c]);
        continue;
      }
      let maxLen = 12;
      for (let r = 0; r < sheet.rows.length; r++) {
        const rawCell = sheet.rows[r]?.[c];
        const val =
          rawCell !== null && typeof rawCell === 'object' ? rawCell.value : rawCell;
        if (val !== null && val !== undefined) {
          const len = String(val).length;
          if (len > maxLen) maxLen = len;
        }
      }
      colWidths.push(Math.min(42, maxLen + 3));
    }

    const parts: string[] = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    ];

    if (sheet.freezeRows && sheet.freezeRows > 0) {
      const topLeftRef = `A${sheet.freezeRows + 1}`;
      parts.push(
        `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${sheet.freezeRows}" topLeftCell="${topLeftRef}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      );
    }

    if (colWidths.length > 0) {
      parts.push('<cols>');
      colWidths.forEach((w, cIdx) => {
        const col1 = cIdx + 1;
        parts.push(`<col min="${col1}" max="${col1}" width="${w}" customWidth="1"/>`);
      });
      parts.push('</cols>');
    }

    parts.push('<sheetData>');
    sheet.rows.forEach((rowCells, rIdx) => {
      const row1 = rIdx + 1;
      const customHt = sheet.rowHeights?.[row1];
      const htAttr = customHt ? ` ht="${customHt}" customHeight="1"` : '';
      const cellXmls: string[] = [];

      rowCells.forEach((rawCell, cIdx) => {
        if (rawCell === undefined) return;
        const isObj = rawCell !== null && typeof rawCell === 'object';
        const val = isObj ? rawCell.value : rawCell;
        const styleName = isObj && rawCell.style ? rawCell.style : 'default';
        const styleId = STYLE_INDEX[styleName] ?? 0;

        if ((val === null || val === undefined) && styleId === 0) {
          return;
        }

        const ref = `${colIndexToLetters(cIdx)}${row1}`;
        const sAttr = styleId > 0 ? ` s="${styleId}"` : '';

        if (val === null || val === undefined) {
          cellXmls.push(`<c r="${ref}"${sAttr}/>`);
        } else if (typeof val === 'number' && Number.isFinite(val)) {
          cellXmls.push(`<c r="${ref}"${sAttr}><v>${val}</v></c>`);
        } else if (typeof val === 'boolean') {
          cellXmls.push(`<c r="${ref}"${sAttr} t="b"><v>${val ? 1 : 0}</v></c>`);
        } else {
          const strIdx = internString(String(val));
          cellXmls.push(`<c r="${ref}"${sAttr} t="s"><v>${strIdx}</v></c>`);
        }
      });

      parts.push(`<row r="${row1}"${htAttr}>${cellXmls.join('')}</row>`);
    });
    parts.push('</sheetData>');

    if (sheet.merges && sheet.merges.length > 0) {
      parts.push(`<mergeCells count="${sheet.merges.length}">`);
      for (const ref of sheet.merges) {
        parts.push(`<mergeCell ref="${escapeXml(ref)}"/>`);
      }
      parts.push('</mergeCells>');
    }

    if (sheet.image && sheet.image.buffer.length > 0) {
      const drawingIdx1 = imageRels.length + 1;
      const imagePath = `xl/media/image${drawingIdx1}.png`;
      imageRels.push({ sheetIdx1, imagePath, drawingIdx1 });

      zipEntries[imagePath] = new Uint8Array(
        sheet.image.buffer.buffer,
        sheet.image.buffer.byteOffset,
        sheet.image.buffer.byteLength
      );

      // 1 pixel ~ 9525 EMUs
      const cx = Math.round(sheet.image.widthPx * 9525);
      const cy = Math.round(sheet.image.heightPx * 9525);
      zipEntries[`xl/drawings/drawing${drawingIdx1}.xml`] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <xdr:oneCellAnchor>
    <xdr:from><xdr:col>${sheet.image.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${sheet.image.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>
    <xdr:ext cx="${cx}" cy="${cy}"/>
    <xdr:pic>
      <xdr:nvPicPr><xdr:cNvPr id="${drawingIdx1}" name="Logo${drawingIdx1}"/><xdr:cNvPicPr/></xdr:nvPicPr>
      <xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
      <xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
    </xdr:pic>
    <xdr:clientData/>
  </xdr:oneCellAnchor>
</xdr:wsDr>`
      );

      zipEntries[`xl/drawings/_rels/drawing${drawingIdx1}.xml.rels`] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${drawingIdx1}.png"/>
</Relationships>`
      );

      zipEntries[`xl/worksheets/_rels/sheet${sheetIdx1}.xml.rels`] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${drawingIdx1}.xml"/>
</Relationships>`
      );

      parts.push('<drawing r:id="rId1"/>');
    }

    parts.push('</worksheet>');
    zipEntries[`xl/worksheets/sheet${sheetIdx1}.xml`] = strToU8(parts.join(''));
  });

  const sstItems = sharedStrings.map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('');
  zipEntries['xl/sharedStrings.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${sstItems}</sst>`
  );

  zipEntries['xl/styles.xml'] = strToU8(buildStylesXml());

  const stylesRelId = `rId${sheetMeta.length + 1}`;
  const sstRelId = `rId${sheetMeta.length + 2}`;

  const sheetXmlTags = sheetMeta
    .map((s) => `<sheet name="${escapeXml(s.name)}" sheetId="${s.sheetId}" r:id="${s.relId}"/>`)
    .join('');
  zipEntries['xl/workbook.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetXmlTags}</sheets>
</workbook>`
  );

  const relTags = [
    ...sheetMeta.map(
      (s, i) =>
        `<Relationship Id="${s.relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    ),
    `<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    `<Relationship Id="${sstRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
  ].join('');
  zipEntries['xl/_rels/workbook.xml.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relTags}</Relationships>`
  );

  const nowIso = new Date().toISOString();
  const creator = escapeXml(options.creator || 'Asquare (A²)');
  zipEntries['docProps/core.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:creator>${creator}</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>
</cp:coreProperties>`
  );

  zipEntries['_rels/.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`
  );

  const sheetOverrides = sheetMeta
    .map(
      (_s, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');
  const drawingOverrides = imageRels
    .map(
      (r) =>
        `<Override PartName="/xl/drawings/drawing${r.drawingIdx1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`
    )
    .join('');
  const pngDefault = imageRels.length > 0 ? '<Default Extension="png" ContentType="image/png"/>' : '';

  zipEntries['[Content_Types].xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${pngDefault}
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${sheetOverrides}
  ${drawingOverrides}
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-officedocument.core-properties+xml"/>
</Types>`
  );

  const compressed = zipSync(zipEntries, { level: 6 });
  return Buffer.from(compressed.buffer, compressed.byteOffset, compressed.byteLength);
}
