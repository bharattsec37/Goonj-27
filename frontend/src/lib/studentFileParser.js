/**
 * frontend/src/lib/studentFileParser.js
 *
 * Client-side CSV + lazy XLSX student roll parser (SPEC F1 / R1 / R12):
 *   - Strips UTF-8 BOM, supports Devanagari & accented characters
 *   - RFC-4180 CSV parsing (quoted commas, newlines, escaped "" quotes, blank rows)
 *   - Lazy loads `read-excel-file` ONLY when an .xlsx file is selected
 *   - Rejects scientific notation (e.g. 1.23E+11) and non-integer float roll cells
 *   - Enforces <= 5,000 data rows per file and 500-row batch chunking
 */

export const MAX_FILE_ROWS = 5000;
export const IMPORT_BATCH_SIZE = 500;

/**
 * Matches Excel / CSV scientific-notation numbers such as "1.23E+11", "1.23e11", "123E+09", "9E-3"
 * without falsely flagging legitimate alphanumeric engineering roll numbers like "CS24E01" or "FE2026".
 */
export function isScientificNotation(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return false;
  return /^[+-]?\d+(?:\.\d+)?e[+-]\d+$/i.test(s) || /^[+-]?\d+\.\d+e\d+$/i.test(s);
}

/** R1 roll normalization: trim, strip all internal whitespace, uppercase. */
export function normalizeRoll(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

/**
 * RFC-4180 CSV parser returning an array of non-blank string[] rows.
 * Handles UTF-8 BOM (\uFEFF), CRLF/LF/CR, quoted fields, and "" escapes.
 */
export function parseCsvRows(inputText) {
  const text = String(inputText ?? '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      if (row.some((c) => String(c).trim() !== '')) {
        rows.push(row);
      }
      row = [];
    } else {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some((c) => String(c).trim() !== '')) {
    rows.push(row);
  }

  return rows;
}

/** Convert a raw XLSX cell value into a lossless display string while preserving scientific-notation markers. */
export function stringifySpreadsheetCell(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    // Large numbers >= 1e12 or non-integers risk precision loss or Excel scientific notation
    if (!Number.isInteger(val) || Math.abs(val) >= 1e12) {
      return val.toExponential();
    }
    return String(val);
  }
  return String(val);
}

/** Auto-detect column indices for roll_no, name, year, section from header labels. */
export function autoDetectColumns(headers) {
  const norm = headers.map((h) =>
    String(h ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim(),
  );

  const findIndex = (patterns, used) => {
    for (const pat of patterns) {
      const idx = norm.findIndex((h, i) => !used.has(i) && pat.test(h));
      if (idx >= 0) {
        used.add(idx);
        return idx;
      }
    }
    return -1;
  };

  const used = new Set();
  const rollIdx = findIndex(
    [
      /^(roll|roll no|roll number|rollno|student roll|prn|seat no|seat number|id no|enrollment no)$/,
      /\b(roll|prn|enrollment)\b/,
    ],
    used,
  );
  const nameIdx = findIndex(
    [
      /^(name|full name|student name|student full name|candidate name)$/,
      /\bname\b/,
    ],
    used,
  );
  const yearIdx = findIndex(
    [/^(year|academic year|class|study year|year of study|sem|semester)$/, /\byear\b/],
    used,
  );
  const sectionIdx = findIndex(
    [/^(section|sec|div|division|batch)$/, /\b(section|division|div)\b/],
    used,
  );

  return {
    rollCol: rollIdx,
    nameCol: nameIdx,
    yearCol: yearIdx,
    sectionCol: sectionIdx,
  };
}

/**
 * Parse a browser File (.csv or .xlsx) into { headers, dataRows } where row 0 is treated as headers.
 * Lazy-loads `read-excel-file` ONLY when an .xlsx file is chosen.
 */
export async function parseStudentSpreadsheetFile(file) {
  const lowerName = (file?.name || '').toLowerCase();
  let matrix;

  if (lowerName.endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/browser');
    const rawRows = await readSheet(file, { parseNumber: (raw) => String(raw) });
    matrix = rawRows
      .map((r) => r.map((cell) => stringifySpreadsheetCell(cell)))
      .filter((r) => r.some((c) => c.trim() !== ''));
  } else if (lowerName.endsWith('.csv') || file?.type === 'text/csv') {
    const text = await file.text();
    matrix = parseCsvRows(text);
  } else {
    throw new Error('Unsupported file format. Please choose a .csv or .xlsx file.');
  }

  if (!matrix || matrix.length === 0) {
    throw new Error('The selected file is empty.');
  }

  const headers = matrix[0].map((h, idx) => {
    const trimmed = String(h ?? '').trim();
    return trimmed || `Column ${idx + 1}`;
  });
  const dataRows = matrix.slice(1);

  if (dataRows.length === 0) {
    throw new Error('The file contains a header row only — no student rows found.');
  }
  if (dataRows.length > MAX_FILE_ROWS) {
    throw new Error(
      `File has ${dataRows.length} rows, exceeding the ${MAX_FILE_ROWS}-row per-file limit. Split it into smaller files.`,
    );
  }

  return {
    headers,
    dataRows,
    suggestedMapping: autoDetectColumns(headers),
  };
}

/**
 * Validate & transform mapped spreadsheet rows before sending batches to the server.
 * Unmapped columns with non-empty values are stored in `extra`.
 */
export function analyzeMappedRows(headers, dataRows, mapping) {
  const { rollCol, nameCol, yearCol = -1, sectionCol = -1 } = mapping;
  if (rollCol < 0 || nameCol < 0) {
    throw new Error('Both Roll Number and Student Name columns must be mapped.');
  }

  const mappedSet = new Set([rollCol, nameCol, yearCol, sectionCol].filter((i) => i >= 0));
  const seenRolls = new Map();
  const validRows = [];
  const invalidRows = [];
  const duplicateRows = [];

  dataRows.forEach((cells, idx) => {
    const lineNo = idx + 2; // 1-based accounting for header row
    const rawRoll = String(cells[rollCol] ?? '').trim();
    const rawName = String(cells[nameCol] ?? '')
      .trim()
      .replace(/\s+/g, ' ');
    const rawYear = yearCol >= 0 ? String(cells[yearCol] ?? '').trim() : '';
    const rawSection = sectionCol >= 0 ? String(cells[sectionCol] ?? '').trim() : '';

    if (!rawRoll && !rawName && !rawYear && !rawSection) {
      return; // skip blank row
    }

    if (!rawRoll) {
      invalidRows.push({ line: lineNo, roll_no: '(empty)', name: rawName, reason: 'Missing roll number' });
      return;
    }

    if (isScientificNotation(rawRoll)) {
      invalidRows.push({
        line: lineNo,
        roll_no: rawRoll,
        name: rawName,
        reason: 'Scientific notation detected (format Roll No column as Text before saving)',
      });
      return;
    }

    if (/^\d+\.\d+$/.test(rawRoll)) {
      invalidRows.push({
        line: lineNo,
        roll_no: rawRoll,
        name: rawName,
        reason: 'Decimal numeric value in Roll No column (format Roll No as Text)',
      });
      return;
    }

    const roll = normalizeRoll(rawRoll);
    if (roll.length < 3 || roll.length > 12 || !/^[A-Z0-9]+$/.test(roll)) {
      invalidRows.push({
        line: lineNo,
        roll_no: rawRoll,
        name: rawName,
        reason: 'Roll number must be 3–12 letters or digits (A–Z, 0–9)',
      });
      return;
    }

    if (!rawName) {
      invalidRows.push({
        line: lineNo,
        roll_no: roll,
        name: '',
        reason: 'Student name is required',
      });
      return;
    }

    if (rawName.length > 120) {
      invalidRows.push({
        line: lineNo,
        roll_no: roll,
        name: rawName.slice(0, 40) + '…',
        reason: 'Student name exceeds 120 characters',
      });
      return;
    }

    if (seenRolls.has(roll)) {
      duplicateRows.push({
        line: lineNo,
        roll_no: roll,
        name: rawName,
        firstLine: seenRolls.get(roll),
      });
      return;
    }
    seenRolls.set(roll, lineNo);

    const extra = {};
    headers.forEach((headerName, colIdx) => {
      if (mappedSet.has(colIdx)) return;
      const val = String(cells[colIdx] ?? '').trim();
      if (val !== '') {
        extra[headerName.slice(0, 80)] = val.slice(0, 300);
      }
    });

    validRows.push({
      roll_no: roll,
      name: rawName,
      year: rawYear ? rawYear.slice(0, 20) : null,
      section: rawSection ? rawSection.slice(0, 20) : null,
      extra,
    });
  });

  return {
    validRows,
    invalidRows,
    duplicateRows,
  };
}

/** Split an array into chunks of at most `size` items. */
export function chunkRows(rows, size = IMPORT_BATCH_SIZE) {
  const chunks = [];
  for (let i = 0; i < rows.length; i += size) {
    chunks.push(rows.slice(i, i + size));
  }
  return chunks;
}
