/**
 * Robust CSV parser supporting quotes, commas within quotes, CRLF/LF, and empty lines.
 */
export function parseCSV(content: string): { headers: string[]; rows: { line: number; data: Record<string, string> }[] } {
  // Strip UTF-8 or UTF-16 Byte Order Mark (BOM) if present
  let cleanContent = content;
  if (cleanContent.charCodeAt(0) === 0xfeff || cleanContent.charCodeAt(0) === 0xfffe) {
    cleanContent = cleanContent.slice(1);
  }

  const lines: string[] = [];
  let currentLine = '';
  let insideQuotes = false;

  for (let i = 0; i < cleanContent.length; i++) {
    const char = cleanContent[i];
    const nextChar = cleanContent[i + 1];

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        currentLine += '"';
        i++; // skip escaped quote
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if ((char === '\r' && nextChar === '\n') || char === '\n' || char === '\r') {
      if (insideQuotes) {
        currentLine += char;
      } else {
        if (char === '\r' && nextChar === '\n') {
          i++; // skip \n of \r\n
        }
        lines.push(currentLine);
        currentLine = '';
      }
    } else {
      currentLine += char;
    }
  }

  if (currentLine.length > 0 || insideQuotes) {
    lines.push(currentLine);
  }

  // Filter out empty lines
  const nonEmptyLines = lines
    .map((line, idx) => ({ lineNum: idx + 1, text: line.trim() }))
    .filter((l) => l.text.length > 0);

  if (nonEmptyLines.length === 0) {
    return { headers: [], rows: [] };
  }

  // Parse header line
  const rawHeaders = splitCSVLine(nonEmptyLines[0].text);
  const headers = rawHeaders.map((h) => h.trim());

  const rows: { line: number; data: Record<string, string> }[] = [];

  for (let i = 1; i < nonEmptyLines.length; i++) {
    const { lineNum, text } = nonEmptyLines[i];
    const values = splitCSVLine(text);
    const rowObj: Record<string, string> = Object.create(null);

    headers.forEach((h, idx) => {
      const lower = h.toLowerCase();
      if (lower === '__proto__' || lower === 'constructor' || lower === 'prototype') return;
      rowObj[h] = (values[idx] ?? '').trim();
    });

    rows.push({ line: lineNum, data: rowObj });
  }

  return { headers, rows };
}

function splitCSVLine(line: string): string[] {
  const result: string[] = [];
  let currentVal = '';
  let insideQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const nextChar = line[i + 1];

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        currentVal += '"';
        i++;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (char === ',' && !insideQuotes) {
      result.push(currentVal);
      currentVal = '';
    } else {
      currentVal += char;
    }
  }

  result.push(currentVal);
  return result;
}
