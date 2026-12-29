import { readSheet } from 'read-excel-file/node';
import { describe, expect, it } from 'vitest';
import { buildSyntheticXlsxBuffer } from '../../../e2e/helpers/buildSyntheticXlsx.mjs';
import {
  analyzeMappedRows,
  autoDetectColumns,
  chunkRows,
  isScientificNotation,
  parseCsvRows,
  stringifySpreadsheetCell,
} from '../../../frontend/src/lib/studentFileParser.js';
import { ALLOWED_DRIVE_HOSTS, parseAllowedDriveUrl } from '../../src/lib/driveUrl.js';
import { translateMissingSchemaError } from '../../src/lib/errors.js';
import {
  filterActiveAnnouncements,
  normalizeSiteContent,
  siteContentSchema,
} from '../../src/lib/siteContentSchema.js';

describe('F1 Student CSV & XLSX Parser (BOM, Devanagari, Excel Scientific Notation vs 21E045, 65-Row Synthetic Files)', () => {
  it('accepts valid alphanumeric rolls like 21E045 & CS24E01 while rejecting Excel scientific notation (1.23E+11)', () => {
    expect(isScientificNotation('21E045')).toBe(false);
    expect(isScientificNotation('22E109')).toBe(false);
    expect(isScientificNotation('CS24E01')).toBe(false);
    expect(isScientificNotation('1.23e11')).toBe(false); // no '+' sign
    expect(isScientificNotation('1.23E+11')).toBe(true);
    expect(isScientificNotation('1.23456e+12')).toBe(true);
    expect(isScientificNotation('9E+08')).toBe(true);
  });

  it('parses UTF-8 BOM CSV with Devanagari, 21E045, accented names, quoted commas, blank rows, duplicates, and rejects 1.23E+11', () => {
    const csvWithBom =
      '\uFEFFRoll No,Student Full Name,Academic Year,Division,Mentor\r\n' +
      ' cs 24 e01 ,आरव देशमुख,TE,A,Prof. Kulkarni\r\n' +
      ' 21e045 ,स्नेहा पाटील,BE,A,Prof. Joshi\r\n' +
      '\r\n' +
      '   ,   ,   ,   ,\r\n' +
      '24IT002,"García, José ""Pepe""",SE,B,Prof. Rao\r\n' +
      'cs24e01,Duplicate Student,TE,A,\r\n' +
      '1.23E+11,Excel Scientific Victim,FE,C,\r\n' +
      '123456.78,Decimal Cell Victim,FE,C,\r\n' +
      'AB,Too Short Roll,FE,A,\r\n';

    const matrix = parseCsvRows(csvWithBom);
    const headers = matrix[0];
    const dataRows = matrix.slice(1);
    const mapping = autoDetectColumns(headers);

    expect(mapping).toEqual({ rollCol: 0, nameCol: 1, yearCol: 2, sectionCol: 3 });

    const { validRows, invalidRows, duplicateRows } = analyzeMappedRows(
      headers,
      dataRows,
      mapping,
    );

    expect(validRows).toHaveLength(3);
    expect(validRows[0]).toEqual({
      roll_no: 'CS24E01',
      name: 'आरव देशमुख',
      year: 'TE',
      section: 'A',
      extra: { Mentor: 'Prof. Kulkarni' },
    });
    expect(validRows[1]).toEqual({
      roll_no: '21E045',
      name: 'स्नेहा पाटील',
      year: 'BE',
      section: 'A',
      extra: { Mentor: 'Prof. Joshi' },
    });
    expect(validRows[2]).toEqual({
      roll_no: '24IT002',
      name: 'García, José "Pepe"',
      year: 'SE',
      section: 'B',
      extra: { Mentor: 'Prof. Rao' },
    });

    expect(duplicateRows).toHaveLength(1);
    expect(duplicateRows[0].roll_no).toBe('CS24E01');

    expect(invalidRows).toHaveLength(3);
    expect(invalidRows[0].roll_no).toBe('1.23E+11');
    expect(invalidRows[0].reason).toMatch(/scientific notation/i);
    expect(invalidRows[1].reason).toMatch(/decimal/i);
    expect(invalidRows[2].reason).toMatch(/3–12 letters or digits/i);
  });

  it('parses a 65-row synthetic dataset identically across both CSV and XLSX formats', async () => {
    const headerRow = ['Roll Number', 'Student Name', 'Year', 'Section', 'Batch Note'];
    const synthetic65 = Array.from({ length: 65 }, (_, idx) => {
      const n = idx + 1;
      const roll = n === 45 ? '21E045' : `SYN26${String(n).padStart(3, '0')}`;
      return [roll, `Synthetic Student ${n}`, n % 2 === 0 ? 'TE' : 'SE', 'A', `Group-${(n % 4) + 1}`];
    });

    // 1. CSV
    const csvText = [headerRow, ...synthetic65].map((r) => r.join(',')).join('\r\n');
    const csvMatrix = parseCsvRows(csvText);
    const csvMapping = autoDetectColumns(csvMatrix[0]);
    const csvResult = analyzeMappedRows(csvMatrix[0], csvMatrix.slice(1), csvMapping);
    expect(csvResult.validRows).toHaveLength(65);
    expect(csvResult.invalidRows).toHaveLength(0);
    expect(csvResult.duplicateRows).toHaveLength(0);
    expect(csvResult.validRows[44].roll_no).toBe('21E045');

    // 2. XLSX
    const xlsxBuf = buildSyntheticXlsxBuffer([headerRow, ...synthetic65]);
    const rawRows = await readSheet(xlsxBuf, { parseNumber: (raw) => String(raw) });
    const xlsxMatrix = rawRows.map((r) => r.map((c) => stringifySpreadsheetCell(c)));
    const xlsxMapping = autoDetectColumns(xlsxMatrix[0]);
    const xlsxResult = analyzeMappedRows(xlsxMatrix[0], xlsxMatrix.slice(1), xlsxMapping);
    expect(xlsxResult.validRows).toEqual(csvResult.validRows);

    // 3. Multi-batch chunking check for 1,200 rows -> 3 batches (500, 500, 200)
    const rows1200 = Array.from({ length: 1200 }, (_, i) => ({ roll_no: `R${i}` }));
    const chunks = chunkRows(rows1200);
    expect(chunks.map((c) => c.length)).toEqual([500, 500, 200]);
  });

  it('parses synthetic .xlsx buffers preserving integer numeric rolls while flagging Excel scientific-notation numeric cells', async () => {
    const xlsxBuf = buildSyntheticXlsxBuffer([
      ['PRN', 'Candidate Name', 'Year', 'Batch', 'Elective'],
      [789012, 'अदिति कुलकर्णी', 'BE', 'A', 'Robotics'],
      [{ rawNumericXml: '1.23456E+11' }, 'Numeric Overflow Student', 'FE', 'B', 'AI'],
      ['004512', 'Leading Zero Text Roll', 'SE', 'A', 'Systems'],
    ]);

    const rawRows = await readSheet(xlsxBuf, { parseNumber: (raw) => String(raw) });
    const matrix = rawRows.map((r) => r.map((c) => stringifySpreadsheetCell(c)));
    const headers = matrix[0];
    const mapping = autoDetectColumns(headers);
    const { validRows, invalidRows } = analyzeMappedRows(headers, matrix.slice(1), mapping);

    expect(validRows).toHaveLength(2);
    expect(validRows[0]).toMatchObject({
      roll_no: '789012',
      name: 'अदिति कुलकर्णी',
      extra: { Elective: 'Robotics' },
    });
    expect(validRows[1]).toMatchObject({
      roll_no: '004512',
      name: 'Leading Zero Text Roll',
    });

    expect(invalidRows).toHaveLength(1);
    expect(invalidRows[0].roll_no).toBe('1.23456E+11');
    expect(invalidRows[0].reason).toMatch(/scientific notation/i);
  });
});

describe('Step 0.6 Missing Schema Translation -> 503 DATABASE_SCHEMA_OUTDATED', () => {
  it('maps missing functions, tables, and columns to 503 DATABASE_SCHEMA_OUTDATED with exact migration hint', () => {
    const err009 = translateMissingSchemaError({
      code: 'PGRST202',
      message: 'Could not find the function public.finalize_branch_import(p_branch_id, p_event_id) in the schema cache',
    });
    expect(err009).toBeTruthy();
    expect(err009.status).toBe(503);
    expect(err009.code).toBe('DATABASE_SCHEMA_OUTDATED');
    expect(err009.message).toContain('009_schema_status_and_import_sessions.sql');

    const err005 = translateMissingSchemaError({
      code: '42883',
      message: 'function public.get_branch_stats(integer) does not exist',
    });
    expect(err005.status).toBe(503);
    expect(err005.message).toContain('005_branch_student_data.sql');

    // Unrelated DB constraint error is NOT falsely translated
    expect(
      translateMissingSchemaError({ code: '23505', message: 'duplicate key value violates unique constraint' }),
    ).toBeNull();
  });
});

describe('F5 Google Drive URL Host Allow-List (driveUrl.js)', () => {
  it('allows only https://drive.google.com and https://docs.google.com and blocks prefix/protocol/credential spoofing', () => {
    expect(ALLOWED_DRIVE_HOSTS).toEqual(['drive.google.com', 'docs.google.com']);
    expect(parseAllowedDriveUrl('')).toEqual({ ok: true, value: null });
    expect(parseAllowedDriveUrl(null)).toEqual({ ok: true, value: null });
    expect(parseAllowedDriveUrl('https://drive.google.com/drive/folders/abc123').ok).toBe(true);
    expect(parseAllowedDriveUrl('https://docs.google.com/forms/d/xyz').ok).toBe(true);

    // Security rejections
    expect(parseAllowedDriveUrl('http://drive.google.com/drive/folders/abc').ok).toBe(false);
    expect(parseAllowedDriveUrl('https://drive.google.com.evil.example/abc').ok).toBe(false);
    expect(parseAllowedDriveUrl('https://evil.example/?u=https://drive.google.com').ok).toBe(false);
    expect(parseAllowedDriveUrl('https://admin:secret@drive.google.com/abc').ok).toBe(false);
    expect(parseAllowedDriveUrl('javascript:alert(1)').ok).toBe(false);
  });
});

describe('F6 Homepage Site Content Zod Schema & Announcement Windowing', () => {
  it('validates plain-text fields, enforces max counts & https-only links, and falls back safely on partial input', () => {
    const valid = siteContentSchema.safeParse({
      hero: { title: 'Goonj\u0007 Fest', subtitle: 'Cultural Night', buttonLabel: 'Register' },
      event: {
        name: 'Goonj',
        date: '2027-02-20',
        time: '5:00 PM',
        venue: 'Open Air Theatre',
        address: 'Campus Main Road',
        mapUrl: 'https://maps.google.com/?q=campus',
      },
      announcements: [{ text: 'Gates open at 4:30 PM', pinned: true, active: true }],
      timeline: [{ time: '05:00 PM', title: 'Inauguration', description: 'Lighting of the lamp' }],
      about: 'Annual cultural festival.\nEntry by QR pass.',
      contact: {
        phone: '+91-9000000000',
        email: 'committee@example.edu',
        instagramUrl: 'https://instagram.com/college_fest',
      },
      footerText: 'Organized by Student Cultural Committee',
    });
    expect(valid.success).toBe(true);
    expect(valid.data.hero.title).toBe('Goonj Fest');

    expect(
      siteContentSchema.safeParse({
        event: { mapUrl: 'http://maps.google.com/insecure' },
      }).success,
    ).toBe(false);
    expect(
      siteContentSchema.safeParse({
        contact: { instagramUrl: 'javascript:alert(1)' },
      }).success,
    ).toBe(false);

    expect(
      siteContentSchema.safeParse({
        announcements: Array.from({ length: 11 }, (_, i) => ({ text: `Ann ${i}` })),
      }).success,
    ).toBe(false);
    expect(
      siteContentSchema.safeParse({
        timeline: Array.from({ length: 21 }, (_, i) => ({ time: '10:00', title: `Item ${i}` })),
      }).success,
    ).toBe(false);

    const safe = normalizeSiteContent({});
    expect(safe.hero.title).toBe('Goonj');
    expect(safe.timeline).toEqual([]);

    const now = Date.parse('2027-02-20T12:00:00Z');
    const filtered = filterActiveAnnouncements(
      [
        { text: 'Normal active', pinned: false, active: true },
        { text: 'Pinned active', pinned: true, active: true },
        { text: 'Inactive', pinned: true, active: false },
        { text: 'Future', active: true, startsAt: '2027-02-21T00:00:00Z' },
        { text: 'Expired', active: true, endsAt: '2027-02-19T00:00:00Z' },
      ],
      now,
    );
    expect(filtered.map((a) => a.text)).toEqual(['Pinned active', 'Normal active']);
  });
});
