import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { buildXlsxBuffer, readXlsxWorkbook } from '../src/utils/xlsxCodec.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

describe('BE-09 & BE-10: Hardened XLSX Codec & Production Compose Secret Guards', () => {
  it('round-trips worksheets, merges, types, embedded images, and XML special chars without ExcelJS', () => {
    const pngStub = Buffer.from('89504e470d0a1a0a', 'hex');
    const buf = buildXlsxBuffer(
      [
        {
          name: 'Master: Schedule/2026',
          rows: [
            [{ value: 'Asquare & <Admin> "Timetable"', style: 'title' }],
            [
              { value: 'Day', style: 'header' },
              { value: 'Periods', style: 'header' },
              { value: 'Active', style: 'header' },
            ],
            [
              { value: 'Monday', style: 'cell' },
              { value: 4, style: 'cell' },
              { value: true, style: 'cell' },
            ],
          ],
          merges: ['A1:C1'],
          freezeRows: 2,
          image: { buffer: pngStub, col: 0, row: 0, widthPx: 56, heightPx: 34 },
        },
        {
          name: 'Second Sheet',
          rows: [['Col1', 'Col2'], ['Alpha', false]],
        },
      ],
      { creator: 'Asquare (A²) Test' }
    );

    const parsed = readXlsxWorkbook(buf);
    expect(parsed.worksheets).toHaveLength(2);
    expect(parsed.worksheets[0].name).toBe('Master  Schedule 2026');
    expect(parsed.worksheets[0].merges).toEqual(['A1:C1']);
    expect(parsed.worksheets[0].rows.get(1)?.get(1)).toBe('Asquare & <Admin> "Timetable"');
    expect(parsed.worksheets[0].rows.get(3)?.get(1)).toBe('Monday');
    expect(parsed.worksheets[0].rows.get(3)?.get(2)).toBe(4);
    expect(parsed.worksheets[0].rows.get(3)?.get(3)).toBe(true);
    expect(parsed.worksheets[1].rows.get(2)?.get(2)).toBe(false);
  });

  it('rejects XXE XML payloads, encrypted OLE2 files, and excessive ZIP entries', () => {
    const xxeZip = zipSync({
      'xl/workbook.xml': strToU8(
        '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><workbook><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>'
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'
      ),
      'xl/worksheets/sheet1.xml': strToU8('<?xml version="1.0"?><worksheet><sheetData/></worksheet>'),
    });
    expect(() => readXlsxWorkbook(Buffer.from(xxeZip))).toThrow(/Unsafe XML/i);

    const oleHeader = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
    expect(() => readXlsxWorkbook(oleHeader)).toThrow(/encrypted/i);

    const manyEntries: Record<string, Uint8Array> = {};
    for (let i = 0; i < 505; i++) {
      manyEntries[`entry_${i}.txt`] = strToU8('x');
    }
    const bombZip = zipSync(manyEntries);
    expect(() => readXlsxWorkbook(Buffer.from(bombZip))).toThrow(/maximum/i);
  });

  it('parses Excel date serial styles and rich-text shared strings accurately', () => {
    const richZip = zipSync({
      'xl/workbook.xml': strToU8(
        '<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Events" sheetId="1" r:id="rId1"/></sheets></workbook>'
      ),
      'xl/_rels/workbook.xml.rels': strToU8(
        '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'
      ),
      'xl/sharedStrings.xml': strToU8(
        '<?xml version="1.0"?><sst><si><r><t>Founder </t></r><r><t>Day</t></r><rPh><t>IGNORED</t></rPh></si></sst>'
      ),
      'xl/styles.xml': strToU8(
        '<?xml version="1.0"?><styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>'
      ),
      'xl/worksheets/sheet1.xml': strToU8(
        '<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"><v>46250</v></c></row></sheetData></worksheet>'
      ),
    });

    const parsed = readXlsxWorkbook(Buffer.from(richZip));
    expect(parsed.worksheets[0].rows.get(1)?.get(1)).toBe('Founder Day');
    const dt = parsed.worksheets[0].rows.get(1)?.get(2);
    expect(dt).toBeInstanceOf(Date);
    expect((dt as Date).toISOString().slice(0, 10)).toBe('2026-08-16');
  });

  it('keeps exceljs removed from @chronosai/server and enforces fail-closed JWT secrets in docker-compose.prod.yml', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'apps', 'server', 'package.json'), 'utf8')
    );
    expect(pkg.dependencies.exceljs).toBeUndefined();
    expect(pkg.dependencies.fflate).toBeDefined();

    const prodCompose = fs.readFileSync(path.join(repoRoot, 'docker-compose.prod.yml'), 'utf8');
    expect(prodCompose).not.toContain('prod_access_secret_chronosai');
    expect(prodCompose).not.toContain('prod_refresh_secret_chronosai');
    expect(prodCompose).toContain('${JWT_ACCESS_SECRET:?');
    expect(prodCompose).toContain('${JWT_REFRESH_SECRET:?');
  });
});
